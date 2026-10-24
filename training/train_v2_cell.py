# ===== ComBridge v2: body-centred features + augmentation (paste as ONE new cell, run it after the "selected 20 classes" cell) =====
import numpy as np, json, os
from sklearn.neural_network import MLPClassifier
from sklearn.metrics import accuracy_score

T2 = 12                                   # 48 frames -> 12 time bins
POSE = [0, 11, 12, 13, 14, 15, 16]        # nose, shoulders, elbows, wrists
rng = np.random.default_rng(42)

def to_V(X):  return X.reshape(len(X), 48, 75, 3)[..., :2].astype(np.float64)   # xy only (z is noisy live)

def feats2(V):
    """V: (N,48,75,2) raw MediaPipe image coords -> (N, T2*100) body-centred features."""
    N = len(V)
    mid = (V[:, :, 11] + V[:, :, 12]) / 2                                    # (N,48,2)
    sw = np.linalg.norm(V[:, :, 11] - V[:, :, 12], axis=-1)                  # (N,48)
    sw = np.maximum(np.median(np.where(sw > 0, sw, np.nan), axis=1), 0.05)    # per-sample shoulder width
    sw = np.nan_to_num(sw, nan=0.2)[:, None, None, None]
    pose = (V[:, :, POSE] - mid[:, :, None]) / sw                             # (N,48,7,2)
    out = [pose]
    flags = []
    for a, b in ((33, 54), (54, 75)):
        h = V[:, :, a:b]
        pres = (np.abs(h).sum((2, 3)) > 0)                                    # (N,48)
        rel = (h - mid[:, :, None]) / sw
        rel = np.where(pres[:, :, None, None], rel, 0.0)
        out.append(rel); flags.append(pres)
    F = np.concatenate([o.reshape(N, 48, -1) for o in out], axis=2)          # (N,48,98)
    P = np.stack(flags, axis=2).astype(np.float64)                            # (N,48,2)
    # bin 48 frames into T2 bins; hand coords averaged only over frames where the hand is present
    k = 48 // T2
    Fb = F.reshape(N, T2, k, -1); Pb = P.reshape(N, T2, k, 2)
    pose_b = Fb[..., :14].mean(2)
    hands = []
    for i, (s, e) in enumerate(((14, 56), (56, 98))):
        w = Pb[..., i:i+1]
        hands.append((Fb[..., s:e] * w).sum(2) / np.maximum(w.sum(2), 1))
    return np.concatenate([pose_b] + hands + [Pb.mean(2)], axis=2).reshape(N, -1)

def augment(V, n):
    """n random variants per sample: rotation, scale, shift, jitter, time shift. Missing hands stay missing."""
    outs = []
    for _ in range(n):
        A = V.copy(); N = len(A)
        pres = np.abs(A).sum(-1, keepdims=True) > 0
        mid = ((A[:, :, 11] + A[:, :, 12]) / 2)[:, :, None]
        th = rng.uniform(-0.17, 0.17, N)[:, None, None]                       # +/- 10 degrees
        c, s = np.cos(th), np.sin(th)
        x, y = A[..., 0] - mid[..., 0], A[..., 1] - mid[..., 1]
        sc = rng.uniform(0.85, 1.15, (N, 1, 1))
        A[..., 0] = (c * x - s * y) * sc + mid[..., 0] + rng.uniform(-0.1, 0.1, (N, 1, 1))
        A[..., 1] = (s * x + c * y) * sc + mid[..., 1] + rng.uniform(-0.1, 0.1, (N, 1, 1))
        A += rng.normal(0, 0.006, A.shape)                                     # landmark jitter
        A = np.where(pres, A, 0.0)
        sh = rng.integers(-4, 5, N)                                            # time shift +/- 4 frames
        for i in range(N):
            if sh[i]: A[i] = np.roll(A[i], sh[i], axis=0); A[i, :sh[i]] = A[i, sh[i]] if sh[i] > 0 else A[i, sh[i]]
        outs.append(A)
    return np.concatenate(outs)

Vtr, Vva, Vte = to_V(Xtr_s), to_V(Xva_s), to_V(Xte_s)
AUG = 30
Vtr_aug = np.concatenate([Vtr, augment(Vtr, AUG)])
ytr_aug = np.concatenate([ytr_s] * (AUG + 1))
Ftr2 = feats2(Vtr_aug)
mean2 = Ftr2.mean(0); scale2 = np.maximum(Ftr2.std(0), 0.05)               # floor stops tiny-variance features exploding
N2 = lambda F: (F - mean2) / scale2
print("train samples after augmentation:", Ftr2.shape)

mlp2 = MLPClassifier(hidden_layer_sizes=(256,), alpha=1e-2, max_iter=300, early_stopping=True,
                     validation_fraction=0.1, random_state=0)
mlp2.fit(N2(Ftr2), ytr_aug)
print("v2 MLP  val acc:", accuracy_score(yva_s, mlp2.predict(N2(feats2(Vva)))),
      "| test acc:", accuracy_score(yte_s, mlp2.predict(N2(feats2(Vte)))))

# Robustness: jitter only the landmarks that exist (like a real camera), plus small shift/scale
for jit in (0.0, 0.005, 0.01, 0.02):
    accs = []
    for _ in range(10):
        A = Vte.copy(); pres = np.abs(A).sum(-1, keepdims=True) > 0
        A = np.where(pres, A * rng.uniform(0.95, 1.05) + rng.uniform(-0.03, 0.03, 2) + rng.normal(0, jit, A.shape), 0.0)
        accs.append(accuracy_score(yte_s, mlp2.predict(N2(feats2(A)))))
    print(f"live-like jitter {jit:.3f} -> test acc {np.mean(accs):.3f}")

def full(a): return np.asarray(a, dtype=np.float64).tolist()
def r6(a):   return np.round(np.asarray(a, dtype=np.float64), 6).tolist()
model2 = {
    "version": 2, "labels": labels, "frames_in": 48, "T": T2, "pose_idx": POSE,
    "features": "xy only; centre=shoulder midpoint; unit=per-sample median shoulder width; "
                "per bin: 7 pose pts (14), left hand 21 pts (42), right hand 21 pts (42) masked-mean, 2 presence fractions",
    "mean": full(mean2), "scale": full(scale2),
    "W1": r6(mlp2.coefs_[0]), "b1": r6(mlp2.intercepts_[0]),
    "W2": r6(mlp2.coefs_[1]), "b2": r6(mlp2.intercepts_[1]), "activation": "relu",
}
path2 = os.path.join("/kaggle/working" if os.path.isdir("/kaggle/working") else ".", "nsl_model_v2.json")
json.dump(model2, open(path2, "w"), separators=(",", ":"))
Fte2 = feats2(Vte); M = json.load(open(path2))
h = np.maximum(((Fte2 - np.array(M["mean"])) / np.array(M["scale"])) @ np.array(M["W1"]) + np.array(M["b1"]), 0)
agree = ((h @ np.array(M["W2"]) + np.array(M["b2"])).argmax(1) == mlp2.predict(N2(Fte2))).mean()
print("wrote", path2, f"{os.path.getsize(path2)/1e6:.2f} MB | export match: {agree}")
