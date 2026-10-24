# ComBridge v3: transformer pre-trained on Google ISLR (ASL, 21 signers), fine-tuned on NSL-212.
import os, glob, json, time, math, sys
import numpy as np, pandas as pd, torch, torch.nn as nn, torch.nn.functional as F
from concurrent.futures import ProcessPoolExecutor

OUT = "/kaggle/working" if os.path.isdir("/kaggle/working") else "./out"
os.makedirs(OUT, exist_ok=True)
L = 48
DEV = "cuda" if torch.cuda.is_available() else "cpu"
T0 = time.time()
def log(*a): print(f"[{time.time()-T0:7.1f}s]", *a, flush=True)

def find(pattern):
    hits = glob.glob(f"/kaggle/input/**/{pattern}", recursive=True) or glob.glob(f"./data/**/{pattern}", recursive=True)
    return hits[0] if hits else None

ISLR_CSV = find("asl-signs/train.csv") or find("train.csv")
NSL_NPZ = find("nsl_212_arrays.npz")
NSL_META = find("dataset_metadata.json")
log("device", DEV, "| ISLR", ISLR_CSV, "| NSL", NSL_NPZ)

# ---------------- data ----------------
OFF = {"pose": 0, "left_hand": 33, "right_hand": 54}
def load_seq(path):
    df = pd.read_parquet(path, columns=["frame", "type", "landmark_index", "x", "y"])
    df = df[df["type"] != "face"]
    frames = np.sort(df["frame"].unique())
    fi = np.searchsorted(frames, df["frame"].values)
    li = df["type"].map(OFF).values + df["landmark_index"].values
    a = np.zeros((len(frames), 75, 2), np.float32)
    a[fi, li, 0] = df["x"].values; a[fi, li, 1] = df["y"].values
    a = np.nan_to_num(a, nan=0.0)
    hand = np.abs(a[:, 33:]).sum((1, 2)) > 0
    if hand.any():
        idx = np.where(hand)[0]; a = a[idx[0]: idx[-1] + 1]
    return resample(a)

def resample(a):
    t = np.linspace(0, len(a) - 1, L).round().astype(int)
    return a[t]

def load_islr(limit=None):
    base = os.path.dirname(ISLR_CSV)
    df = pd.read_csv(ISLR_CSV)
    if limit: df = df.sample(limit, random_state=0)
    paths = [os.path.join(base, p) for p in df["path"]]
    signs = json.load(open(os.path.join(base, "sign_to_prediction_index_map.json")))
    with ProcessPoolExecutor(os.cpu_count() or 4) as ex:
        X = np.stack(list(ex.map(load_seq, paths, chunksize=64))).astype(np.float16)
    y = df["sign"].map(signs).values.astype(np.int64)
    names = [k for k, v in sorted(signs.items(), key=lambda kv: kv[1])]
    return X, y, df["participant_id"].values, names

def load_nsl():
    d = np.load(NSL_NPZ)
    cm = json.load(open(NSL_META))["class_mapping"]
    names = [cm[str(i)] for i in range(len(cm))]
    f = lambda X: X.reshape(len(X), 48, 75, 3)[..., :2].astype(np.float16)
    return {k: (f(d["X_" + k]), d["y_" + k].astype(np.int64)) for k in ("train", "val", "test")}, names

# ---------------- model (features live inside the model, so the browser only sends raw landmarks) ----------------
PIDX = [0, 11, 12, 13, 14, 15, 16]
FLIP_POSE = [0, 4, 5, 6, 1, 2, 3, 8, 7, 10, 9, 12, 11, 14, 13, 16, 15, 18, 17, 20, 19, 22, 21, 24, 23, 26, 25, 28, 27, 30, 29, 32, 31]
FLIP_IDX = torch.tensor(FLIP_POSE + list(range(54, 75)) + list(range(33, 54)))
NFEAT = 14 + 42 * 4 + 2 + 98

class Feats(nn.Module):
    def forward(self, x):                                  # x: (B, 48, 75, 2) raw MediaPipe image coords, 0 = missing
        ls, rs = x[:, :, 11], x[:, :, 12]
        mid = (ls + rs) / 2
        sw = torch.sqrt(((ls - rs) ** 2).sum(-1))
        valid = (sw > 0).float()
        n = valid.sum(1)
        swm = (sw * valid).sum(1) / n.clamp(min=1)
        swm = torch.where(n > 0, swm.clamp(min=0.05), torch.full_like(swm, 0.2))
        s = swm[:, None, None, None]; m = mid[:, :, None, :]
        pose = ((x[:, :, PIDX] - m) / s).flatten(2)
        parts, rels, pres = [pose], [], []
        for a in (33, 54):
            h = x[:, :, a:a + 21]
            p = (h.abs().sum((-1, -2)) > 0).float()
            pp = p[..., None, None]
            rel = (h - m) / s * pp
            hs = torch.sqrt(((h[:, :, 9] - h[:, :, 0]) ** 2).sum(-1)).clamp(min=1e-3)[..., None, None]
            shape = (h - h[:, :, 0:1]) / hs * pp
            parts += [rel.flatten(2), shape.flatten(2)]; rels.append(rel.flatten(2)); pres.append(p)
        base = torch.cat([pose] + rels, -1)
        vel = torch.cat([torch.zeros_like(base[:, :1]), base[:, 1:] - base[:, :-1]], 1)
        return torch.cat(parts + [torch.stack(pres, -1), vel], -1)

class Net(nn.Module):
    def __init__(self, n_islr, n_nsl, d=192, layers=3):
        super().__init__()
        self.f = Feats()
        self.inp = nn.Sequential(nn.Linear(NFEAT, d), nn.LayerNorm(d), nn.GELU(), nn.Linear(d, d))
        self.pos = nn.Parameter(torch.zeros(1, L, d))
        layer = nn.TransformerEncoderLayer(d, 4, d * 2, 0.1, batch_first=True, norm_first=True, activation="gelu")
        self.enc = nn.TransformerEncoder(layer, layers, enable_nested_tensor=False)
        self.norm = nn.LayerNorm(d); self.drop = nn.Dropout(0.3)
        self.head_islr = nn.Linear(d, n_islr); self.head_nsl = nn.Linear(d, n_nsl)
    def embed(self, x):
        h = self.inp(self.f(x)) + self.pos
        return self.norm(self.enc(h).mean(1))
    def forward(self, x, head="nsl"):
        e = self.embed(x)
        return (self.head_nsl if head == "nsl" else self.head_islr)(self.drop(e)), F.normalize(e, dim=-1)

class Export(nn.Module):
    def __init__(self, net): super().__init__(); self.net = net
    def forward(self, landmarks):
        e = self.net.embed(landmarks)
        return torch.softmax(self.net.head_nsl(e), -1), F.normalize(e, dim=-1)

# ---------------- augmentation (GPU, batched) ----------------
def augment(x):
    B = x.shape[0]; dev = x.device
    x = x.float().clone()
    flip = torch.rand(B, device=dev) < 0.5
    xf = x[:, :, FLIP_IDX.to(dev)]
    xf[..., 0] = torch.where(xf[..., 0] != 0, 1 - xf[..., 0], xf[..., 0])
    x = torch.where(flip[:, None, None, None], xf, x)
    mask = (x.abs().sum(-1, keepdim=True) > 0).float()
    c = ((x[:, :, 11] + x[:, :, 12]) / 2).mean(1)[:, None, None, :]
    th = (torch.rand(B, device=dev) - 0.5) * 0.5
    sc = torch.exp((torch.rand(B, device=dev) - 0.5) * 0.4)
    asp = torch.exp((torch.rand(B, device=dev) - 0.5) * 0.9)          # aspect-ratio jitter (phones vs webcams)
    sx, sy = sc * asp.sqrt(), sc / asp.sqrt()
    ct, st = torch.cos(th), torch.sin(th)
    px, py = x[..., 0] - c[..., 0], x[..., 1] - c[..., 1]
    nx = (ct[:, None, None] * px - st[:, None, None] * py) * sx[:, None, None]
    ny = (st[:, None, None] * px + ct[:, None, None] * py) * sy[:, None, None]
    sh = (torch.rand(B, 1, 1, 2, device=dev) - 0.5) * 0.2
    x = torch.stack([nx, ny], -1) + c + sh
    x = (x + torch.randn_like(x) * 0.004) * mask
    # temporal crop / speed change
    a = torch.rand(B, device=dev) * 0.15; b = 1 - torch.rand(B, device=dev) * 0.15
    t = (a[:, None] + (b - a)[:, None] * torch.linspace(0, 1, L, device=dev)[None]) * (L - 1)
    t = t.round().long().clamp(0, L - 1)
    x = torch.gather(x, 1, t[:, :, None, None].expand(-1, -1, 75, 2))
    # detector misses: drop a hand in random frames
    miss = (torch.rand(B, L, 2, device=dev) < 0.08 * (torch.rand(B, 1, 1, device=dev) < 0.5))
    x[:, :, 33:54] *= (~miss[:, :, 0])[..., None, None]
    x[:, :, 54:75] *= (~miss[:, :, 1])[..., None, None]
    return x

# ---------------- training helpers ----------------
def batches(n, bs, shuffle=True):
    idx = torch.randperm(n) if shuffle else torch.arange(n)
    for i in range(0, n, bs): yield idx[i:i + bs]

@torch.no_grad()
def accuracy(net, X, y, head, bs=1024):
    net.eval(); ok = 0
    for i in range(0, len(X), bs):
        lo, _ = net(X[i:i + bs].float(), head); ok += (lo.argmax(1) == y[i:i + bs]).sum().item()
    net.train(); return ok / max(len(X), 1)

def run(smoke=False):
    tag = "SMOKE" if smoke else "FULL"
    log(f"===== {tag} run =====")
    Xi, yi, pid, islr_names = load_islr(600 if smoke else None)
    log("ISLR loaded", Xi.shape, "signs", len(islr_names), "signers", len(np.unique(pid)))
    nsl, nsl_names = load_nsl()
    hold = np.unique(pid)[:2] if smoke else np.sort(np.unique(pid))[-3:]
    vmask = np.isin(pid, hold)
    to = lambda a: torch.tensor(a, device=DEV)
    Xtr, ytr, Xva, yva = to(Xi[~vmask]), to(yi[~vmask]), to(Xi[vmask]), to(yi[vmask])
    log("pretrain", len(Xtr), "| held-out signers", list(hold), len(Xva))

    net = Net(len(islr_names), len(nsl_names)).to(DEV)
    log("params", sum(p.numel() for p in net.parameters()))
    EP = 1 if smoke else 45; BS = 256
    steps = EP * math.ceil(len(Xtr) / BS)
    opt = torch.optim.AdamW(net.parameters(), lr=1e-3, weight_decay=0.05)
    sch = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=1e-3, total_steps=steps, pct_start=0.1)
    scaler = torch.amp.GradScaler(enabled=DEV == "cuda")
    for ep in range(EP):
        for b in batches(len(Xtr), BS):
            with torch.autocast(DEV, enabled=DEV == "cuda"):
                lo, _ = net(augment(Xtr[b]), "islr")
                loss = F.cross_entropy(lo, ytr[b], label_smoothing=0.1)
            opt.zero_grad(); scaler.scale(loss).backward(); scaler.unscale_(opt)
            nn.utils.clip_grad_norm_(net.parameters(), 1.0); scaler.step(opt); scaler.update(); sch.step()
        if ep % 5 == 4 or ep == EP - 1:
            log(f"pretrain ep {ep+1}/{EP} loss {loss.item():.3f} | ASL accuracy on UNSEEN signers {accuracy(net, Xva, yva, 'islr'):.3f}")
    asl_unseen = accuracy(net, Xva, yva, "islr")

    # ---- fine-tune on NSL (keep ASL batches mixed in so the model doesn't forget how varied signers look) ----
    norm = lambda s: s.lower().replace(" ", "").replace("_", "")
    imap = {norm(n): i for i, n in enumerate(islr_names)}
    overlap = {i: imap[norm(n)] for i, n in enumerate(nsl_names) if norm(n) in imap}
    log("NSL words that also exist in the ASL set:", len(overlap), [nsl_names[i] for i in overlap][:40])
    Xn = np.concatenate([nsl["train"][0], nsl["val"][0]]); yn = np.concatenate([nsl["train"][1], nsl["val"][1]])
    # add ASL clips of overlapping words as extra (multi-signer) examples of the NSL word, from training signers only
    inv = {v: k for k, v in overlap.items()}
    om = np.isin(yi, list(inv)) & ~vmask
    Xo, yo = Xi[om], np.array([inv[v] for v in yi[om]], dtype=np.int64)
    Xn_t, yn_t = to(np.concatenate([Xn, Xo])), to(np.concatenate([yn, yo]))
    w = torch.ones(len(yn_t), device=DEV); w[len(yn):] = 0.5
    log("fine-tune set: NSL", len(Xn), "+ overlapping ASL", len(Xo))
    Xte, yte = to(nsl["test"][0]), to(nsl["test"][1])
    vo = np.isin(yi, list(inv)) & vmask
    Xvo, yvo = to(Xi[vo]), to(np.array([inv[v] for v in yi[vo]], dtype=np.int64))

    FT = 30 if smoke else 3000
    opt = torch.optim.AdamW([{"params": net.head_nsl.parameters(), "lr": 2e-3},
                             {"params": [p for n_, p in net.named_parameters() if not n_.startswith("head_nsl")], "lr": 3e-4}], weight_decay=0.05)
    sch = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=[2e-3, 3e-4], total_steps=FT, pct_start=0.1)
    for step in range(FT):
        b = torch.randint(0, len(Xn_t), (128,), device=DEV)
        bi = torch.randint(0, len(Xtr), (128,), device=DEV)
        with torch.autocast(DEV, enabled=DEV == "cuda"):
            lo, _ = net(augment(Xn_t[b]), "nsl")
            l1 = (F.cross_entropy(lo, yn_t[b], label_smoothing=0.1, reduction="none") * w[b]).mean()
            lo2, _ = net(augment(Xtr[bi]), "islr")
            loss = l1 + 0.3 * F.cross_entropy(lo2, ytr[bi], label_smoothing=0.1)
        opt.zero_grad(); scaler.scale(loss).backward(); scaler.unscale_(opt)
        nn.utils.clip_grad_norm_(net.parameters(), 1.0); scaler.step(opt); scaler.update(); sch.step()
        if step % 500 == 499 or step == FT - 1:
            log(f"finetune {step+1}/{FT} loss {loss.item():.3f} | NSL test {accuracy(net, Xte, yte, 'nsl'):.3f}"
                f" | overlap words on UNSEEN signers {accuracy(net, Xvo, yvo, 'nsl') if len(Xvo) else float('nan'):.3f}")

    # ---- calibration for "none of these": NSL-head confidence on NSL clips vs on ASL clips of non-NSL words ----
    net.eval()
    with torch.no_grad():
        pn = torch.softmax(net(Xte.float(), "nsl")[0], -1).max(1).values.cpu().numpy()
        neg = ~np.isin(yi[vmask], list(inv))
        xneg = Xva[torch.tensor(neg, device=DEV)][:2000]
        pz = torch.softmax(net(xneg.float(), "nsl")[0], -1).max(1).values.cpu().numpy() if len(xneg) else np.array([0.0])
    thr = float(np.quantile(pz, 0.9)) if len(pz) > 1 else 0.5
    log(f"confidence: NSL clips median {np.median(pn):.2f} | non-NSL signs median {np.median(pz):.2f} | suggested reject threshold {thr:.2f}"
        f" (keeps {np.mean(pn >= thr):.0%} of NSL clips)")

    out = OUT if not smoke else os.path.join(OUT, "smoke")
    os.makedirs(out, exist_ok=True)
    try: torch.backends.mha.set_fastpath_enabled(False)
    except Exception: pass
    ex = Export(net.float().cpu()).eval()
    dummy = torch.zeros(1, L, 75, 2); dummy[:, :, :, :] = 0.5
    path = os.path.join(out, "combridge_v3.onnx")
    try:
        torch.onnx.export(ex, (dummy,), path, input_names=["landmarks"], output_names=["probs", "embedding"],
                          dynamic_axes={"landmarks": {0: "batch"}, "probs": {0: "batch"}, "embedding": {0: "batch"}},
                          opset_version=17, dynamo=False)
    except TypeError:
        torch.onnx.export(ex, (dummy,), path, input_names=["landmarks"], output_names=["probs", "embedding"],
                          dynamic_axes={"landmarks": {0: "batch"}, "probs": {0: "batch"}, "embedding": {0: "batch"}}, opset_version=17)
    log("exported", path, f"{os.path.getsize(path)/1e6:.2f} MB")
    try:
        import onnxruntime as ort
        s = ort.InferenceSession(path)
        xt = nsl["test"][0][:8].astype(np.float32)
        po = s.run(None, {"landmarks": xt})[0]
        with torch.no_grad(): pt = ex(torch.tensor(xt))[0].numpy()
        log("onnx vs torch max diff", float(np.abs(po - pt).max()))
    except Exception as e:
        log("onnxruntime check skipped:", e)
    torch.save(net.state_dict(), os.path.join(out, "combridge_v3.pt"))
    meta = {"version": 3, "frames": L, "input": "landmarks float32 [batch,48,75,2]: raw MediaPipe x,y in 0..1; points 0-32 pose, 33-53 left hand, 54-74 right hand; 0 = missing",
            "labels": nsl_names, "asl_accuracy_unseen_signers": round(asl_unseen, 4),
            "reject_threshold": round(thr, 3), "overlap_words": [nsl_names[i] for i in overlap], "embedding_dim": 192}
    json.dump(meta, open(os.path.join(out, "combridge_v3_meta.json"), "w"), indent=1)
    log("wrote meta", meta["asl_accuracy_unseen_signers"], meta["reject_threshold"])

if True:
    run(smoke=True)
    run(smoke=False)
    log("ALL DONE")
