# ComBridge v4 — sign classifier trained from scratch.
# Data (commercial-safe only): Google ISLR "asl-signs" (CC BY 4.0, 21 signers, 250 signs) + NSL-212 (CC0).
# Lessons applied from v1–v3:
#   * NSL-212 has ~1 signer per word -> its test split is not a generalisation measure. Honest numbers come from
#     ASL signers held out of training. We report both, clearly labelled.
#   * The app sends a fixed 2 s window (idle frames before/after the sign). v3 was trained on trimmed clips.
#     v4 trims to the hands-visible span INSIDE the model (so the app needs no change) and trains with idle padding.
#   * "None of these": v4 has a real 'other' class (ASL signs outside NSL + idle clips). probs[212] sum < 1.
#   * Same ONNX contract as v3: input landmarks [B,48,75,2] raw MediaPipe x,y (0 = missing; pose 0-32, left hand
#     33-53, right hand 54-74) -> probs [B,212], embedding [B,192] (L2-normalised, for Teach mode).
import os, sys, json, glob, time, math, random
import numpy as np, pandas as pd
import torch, torch.nn as nn, torch.nn.functional as F

SMOKE = "--smoke" in sys.argv
SEED = 42
random.seed(SEED); np.random.seed(SEED); torch.manual_seed(SEED)
DEV = "cuda" if torch.cuda.is_available() else "cpu"
L = 48            # frames the model sees
TMAX = 96         # max frames stored per ISLR clip
OUT = "/kaggle/working" if os.path.isdir("/kaggle/working") and not SMOKE else os.path.abspath("smoke_out")
os.makedirs(OUT, exist_ok=True)
T0 = time.time()
LOG = []
def log(*a):
    s = f"[{time.time() - T0:7.0f}s] " + " ".join(str(x) for x in a)
    print(s, flush=True); LOG.append(s)

def find(pattern):
    roots = [os.environ.get("CB_DATA", "/kaggle/input")]
    for r in roots:
        for depth in range(0, 4):               # shallow first: a recursive glob over 94k parquet files is slow
            g = glob.glob(os.path.join(r, *(["*"] * depth), pattern))
            if g:
                return sorted(g)[0]
    raise FileNotFoundError(f"missing input file: {pattern} (attach the dataset)")

# ------------------------------------------------------------------ data: NSL-212
def load_nsl():
    npz = find("nsl_212_arrays.npz"); base = os.path.dirname(npz)
    d = np.load(npz)
    cm = json.load(open(os.path.join(base, "dataset_metadata.json")))["class_mapping"]
    names = [cm[str(i)] if str(i) in cm else cm[i] for i in range(len(cm))]
    f = lambda X: np.nan_to_num(X.reshape(len(X), L, 75, 3)[..., :2].astype(np.float32)).astype(np.float16)
    sp = {k: (f(d["X_" + k]), d["y_" + k].astype(np.int64)) for k in ("train", "val", "test")}
    # mark augmented rows if the pkl says so (we only use originals for evaluation)
    for k in ("train",):
        try:
            df = pd.read_pickle(os.path.join(base, k + ".pkl"))
            col = [c for c in df.columns if "aug" in c.lower()]
            if col and len(df) == len(sp[k][1]):
                log("NSL", k, "augmentation column:", col[0], df[col[0]].astype(str).value_counts().head(5).to_dict())
        except Exception as e:
            log("NSL pkl read skipped:", e)
    return sp, names

# ------------------------------------------------------------------ data: Google ISLR
TYPE_BASE = {"pose": 0, "left_hand": 33, "right_hand": 54}
def read_islr(path):
    df = pd.read_parquet(path, columns=["frame", "type", "landmark_index", "x", "y"])
    df = df[df["type"] != "face"]
    fr = df["frame"].to_numpy()
    uf = np.unique(fr)
    T = len(uf)
    a = np.zeros((T, 75, 2), np.float32)
    fi = np.searchsorted(uf, fr)
    li = df["type"].map(TYPE_BASE).to_numpy() + df["landmark_index"].to_numpy()
    a[fi, li, 0] = df["x"].to_numpy(); a[fi, li, 1] = df["y"].to_numpy()
    a = np.nan_to_num(a)
    if T > TMAX:
        a = a[np.linspace(0, T - 1, TMAX).round().astype(int)]; T = TMAX
    out = np.zeros((TMAX, 75, 2), np.float16); out[:T] = a
    return out, T

def load_islr():
    csv = find("asl-signs/train.csv") if not SMOKE else find("train.csv")
    base = os.path.dirname(csv)
    t = pd.read_csv(csv)
    if SMOKE:
        t = t.head(400)
    smap = json.load(open(os.path.join(base, "sign_to_prediction_index_map.json")))
    names = [None] * len(smap)
    for k, v in smap.items(): names[v] = k
    paths = [os.path.join(base, p) for p in t["path"]]
    from multiprocessing import Pool
    X = np.zeros((len(paths), TMAX, 75, 2), np.float16); Ln = np.zeros(len(paths), np.int64)
    with Pool(4) as pool:
        for i, (a, n) in enumerate(pool.imap(read_islr, paths, chunksize=64)):
            X[i] = a; Ln[i] = n
            if i % 20000 == 0: log("ISLR loaded", i, "/", len(paths))
    y = t["sign"].map(smap).to_numpy().astype(np.int64)
    pid = t["participant_id"].to_numpy()
    return X, Ln, y, pid, names

# ------------------------------------------------------------------ in-model preprocessing (exported to ONNX)
POSE_FLIP = [0, 4, 5, 6, 1, 2, 3, 8, 7, 10, 9, 12, 11, 14, 13, 16, 15, 18, 17, 20, 19, 22, 21, 24, 23, 26, 25, 28, 27, 30, 29, 32, 31]
FLIP_IDX = POSE_FLIP + list(range(54, 75)) + list(range(33, 54))
PIDX = [0, 2, 5, 9, 10, 11, 12, 13, 14, 15, 16]     # nose, eyes, mouth corners, shoulders, elbows, wrists

class Prep(nn.Module):
    """raw (B,48,75,2) -> canonical, trimmed (B,48,75,2). All ops ONNX-exportable."""
    def __init__(self, margin=0, min_hand=6):
        super().__init__()
        self.register_buffer("flip_idx", torch.tensor(FLIP_IDX), persistent=False)
        self.margin, self.min_hand = margin, min_hand
    def forward(self, x):
        B, T = x.shape[0], x.shape[1]
        pres = (x.abs().sum(-1) > 0).float()                      # (B,T,75)
        # 1) dominant hand -> right: mirror if the left hand is seen more than the right
        lh, rh = pres[:, :, 33:54].amax(-1).sum(1), pres[:, :, 54:75].amax(-1).sum(1)
        flip = (lh > rh)[:, None, None, None]
        xf = x[:, :, self.flip_idx] * torch.tensor([-1.0, 1.0], device=x.device)
        x = torch.where(flip, xf, x)
        # 2) trim to the span where any hand is visible (+margin), then resample back to T frames
        hp = (x[:, :, 33:75].abs().sum((-1, -2)) > 0).float()        # (B,T)
        n = hp.sum(1)
        ar = torch.arange(T, device=x.device, dtype=x.dtype)[None]
        first = torch.where(hp > 0, ar, torch.full_like(ar, T)).amin(1)
        last = torch.where(hp > 0, ar, torch.full_like(ar, -1)).amax(1)
        ok = n >= self.min_hand
        s0 = torch.where(ok, (first - self.margin).clamp(min=0), torch.zeros_like(first))
        s1 = torch.where(ok, (last + self.margin).clamp(max=T - 1), torch.full_like(last, T - 1))
        lin = torch.linspace(0, 1, T, device=x.device, dtype=x.dtype)[None]
        pos = s0[:, None] + (s1 - s0)[:, None] * lin                # (B,T) float source index
        i0 = pos.floor().clamp(0, T - 1); i1 = (i0 + 1).clamp(max=T - 1); w = (pos - i0)[..., None, None]
        g = lambda idx: torch.gather(x, 1, idx.long()[:, :, None, None].expand(-1, -1, 75, 2))
        a, b = g(i0), g(i1)
        ma = (a.abs().sum(-1, keepdim=True) > 0); mb = (b.abs().sum(-1, keepdim=True) > 0)
        lerp = a * (1 - w) + b * w
        near = torch.where(w < 0.5, a, b)
        return torch.where(ma & mb, lerp, near)

NFEAT = len(PIDX) * 2 + 2 * (42 + 42) + 2 + (len(PIDX) * 2 + 84)

class Feats(nn.Module):
    def forward(self, x):                                       # canonical (B,T,75,2)
        pres = (x.abs().sum(-1) > 0).float()
        ls, rs = x[:, :, 11], x[:, :, 12]
        sv = pres[:, :, 11] * pres[:, :, 12]                     # shoulders both visible
        n = sv.sum(1).clamp(min=1)
        mid = (((ls + rs) / 2) * sv[..., None]).sum(1) / n[:, None]                     # clip-level centre (B,2)
        sw = (torch.sqrt(((ls - rs) ** 2).sum(-1) + 1e-8) * sv).sum(1) / n             # clip-level shoulder width
        has = sv.sum(1) > 0
        # fallback when no pose: centre/scale from hands
        hm = pres[:, :, 33:75]
        hcnt = hm.sum((1, 2)).clamp(min=1)
        hmid = (x[:, :, 33:75] * hm[..., None]).sum((1, 2)) / hcnt[:, None]
        mid = torch.where(has[:, None], mid, hmid)
        sw = torch.where(has, sw.clamp(min=0.04), torch.full_like(sw, 0.2))
        m, s = mid[:, None, None, :], sw[:, None, None, None]
        pose = ((x[:, :, PIDX] - m) / s) * pres[:, :, PIDX, None]
        parts, glob_ = [pose.flatten(2)], [pose.flatten(2)]
        pr = []
        for a0 in (33, 54):
            h = x[:, :, a0:a0 + 21]
            p = pres[:, :, a0:a0 + 21].amax(-1)                   # (B,T)
            pp = p[..., None, None]
            rel = (h - m) / s * pp
            hs = torch.sqrt(((h[:, :, 9] - h[:, :, 0]) ** 2).sum(-1) + 1e-8).clamp(min=1e-3)[..., None, None]
            shape = (h - h[:, :, 0:1]) / hs * pp
            parts += [rel.flatten(2), shape.flatten(2)]; glob_.append(rel.flatten(2)); pr.append(p)
        g = torch.cat(glob_, -1)
        vel = torch.cat([torch.zeros_like(g[:, :1]), g[:, 1:] - g[:, :-1]], 1)
        f = torch.cat(parts + [torch.stack(pr, -1), vel], -1)
        return f.clamp(-10, 10)

class ConvBlock(nn.Module):
    def __init__(self, d, k=15, drop=0.2):
        super().__init__()
        self.ln = nn.LayerNorm(d); self.up = nn.Linear(d, 2 * d)
        self.dw = nn.Conv1d(2 * d, 2 * d, k, padding=k // 2, groups=2 * d)
        self.bn = nn.BatchNorm1d(2 * d); self.down = nn.Linear(2 * d, d); self.drop = nn.Dropout(drop)
    def forward(self, x):
        h = F.silu(self.up(self.ln(x))).transpose(1, 2)
        h = F.silu(self.bn(self.dw(h))).transpose(1, 2)
        return x + self.drop(self.down(h))

class Net(nn.Module):
    def __init__(self, n_asl, n_nsl, d=192, emb=192):
        super().__init__()
        self.prep, self.f = Prep(), Feats()
        self.stem = nn.Sequential(nn.Linear(NFEAT, d), nn.LayerNorm(d), nn.GELU(), nn.Linear(d, d))
        self.pos = nn.Parameter(torch.zeros(1, L, d))
        tl = lambda: nn.TransformerEncoderLayer(d, 4, 2 * d, 0.2, batch_first=True, norm_first=True, activation="gelu")
        self.blocks = nn.ModuleList([ConvBlock(d), ConvBlock(d), tl(), ConvBlock(d), ConvBlock(d), tl()])
        self.norm = nn.LayerNorm(d)
        self.emb = nn.Linear(d, emb)
        self.drop = nn.Dropout(0.4)
        self.head_asl = nn.Linear(emb, n_asl)
        self.head_nsl = nn.Linear(emb, n_nsl + 1)          # last = "other / none of these"
    def embed(self, x, prepped=False):
        if not prepped: x = self.prep(x)
        h = self.stem(self.f(x)) + self.pos
        for b in self.blocks: h = b(h)
        return self.emb(self.norm(h).mean(1))
    def forward(self, x, head="nsl", prepped=False):
        e = self.embed(x, prepped)
        hd = self.head_nsl if head == "nsl" else self.head_asl
        return hd(self.drop(e)), e

class Export(nn.Module):
    def __init__(self, net): super().__init__(); self.net = net
    def forward(self, landmarks):
        e = self.net.embed(landmarks)
        p = torch.softmax(self.net.head_nsl(e), -1)
        return p[:, :-1], F.normalize(e, dim=-1)

# ------------------------------------------------------------------ GPU augmentation + temporal sampling
FLIP_T = torch.tensor(FLIP_IDX)
def sample_time(X, Ln, idle_p=0.5):
    """X (B,TM,75,2) padded clips, Ln lengths -> (B,48,75,2) with random crop, speed warp, idle padding."""
    B, TM = X.shape[:2]; dev = X.device
    Ln = Ln.float().clamp(min=1)
    pre = torch.where(torch.rand(B, device=dev) < idle_p, torch.rand(B, device=dev) * 0.6 * Ln, torch.zeros(B, device=dev))
    post = torch.where(torch.rand(B, device=dev) < idle_p, torch.rand(B, device=dev) * 0.6 * Ln, torch.zeros(B, device=dev))
    a = torch.rand(B, device=dev) * 0.1 * Ln; b = torch.rand(B, device=dev) * 0.1 * Ln
    total = Ln + pre + post
    gam = torch.exp((torch.rand(B, device=dev) - 0.5) * 0.6)
    u = torch.linspace(0, 1, L, device=dev)[None] ** gam[:, None]
    v = (a[:, None] + (total - 1 - a - b).clamp(min=0)[:, None] * u) - pre[:, None]     # source frame index (float)
    inside = (v >= 0) & (v <= Ln[:, None] - 1)
    vc = torch.minimum(v.clamp(min=0), Ln[:, None] - 1)
    i0 = vc.floor(); i1 = torch.minimum(i0 + 1, Ln[:, None] - 1); w = (vc - i0)[..., None, None]
    g = lambda idx: torch.gather(X, 1, idx.long()[:, :, None, None].expand(-1, -1, 75, 2))
    A, Bf = g(i0).float(), g(i1).float()
    ma = A.abs().sum(-1, keepdim=True) > 0; mb = Bf.abs().sum(-1, keepdim=True) > 0
    out = torch.where(ma & mb, A * (1 - w) + Bf * w, torch.where(w < 0.5, A, Bf))
    # idle frames: body stays (frozen nearest frame), hands usually gone; sometimes hands held still
    hold = (torch.rand(B, device=dev) < 0.3)[:, None, None, None]
    idle = out.clone(); idle[:, :, 33:75] = torch.where(hold, idle[:, :, 33:75], torch.zeros_like(idle[:, :, 33:75]))
    idle = idle + torch.randn_like(idle) * 0.002 * (idle.abs().sum(-1, keepdim=True) > 0)
    return torch.where(inside[:, :, None, None], out, idle)

def augment(x):
    B = x.shape[0]; dev = x.device
    x = x.float()
    mask = (x.abs().sum(-1, keepdim=True) > 0).float()
    flip = (torch.rand(B, device=dev) < 0.5)[:, None, None, None]
    x = torch.where(flip, x[:, :, FLIP_T.to(dev)] * torch.tensor([-1.0, 1.0], device=dev) + torch.tensor([1.0, 0.0], device=dev) * x[:, :, FLIP_T.to(dev)].ne(0).any(-1, keepdim=True), x)
    mask = (x.abs().sum(-1, keepdim=True) > 0).float()
    c = (x * mask).sum((1, 2), keepdim=True) / mask.sum((1, 2), keepdim=True).clamp(min=1)
    th = (torch.rand(B, device=dev) - 0.5) * 0.5
    sc = torch.exp((torch.rand(B, device=dev) - 0.5) * 0.5)
    asp = torch.exp((torch.rand(B, device=dev) - 0.5) * 0.9)
    sx, sy = (sc * asp.sqrt())[:, None, None], (sc / asp.sqrt())[:, None, None]
    shear = ((torch.rand(B, device=dev) - 0.5) * 0.3)[:, None, None]
    ct, st = torch.cos(th)[:, None, None], torch.sin(th)[:, None, None]
    px, py = x[..., 0] - c[..., 0], x[..., 1] - c[..., 1]
    px = px + shear * py
    nx = (ct * px - st * py) * sx; ny = (st * px + ct * py) * sy
    x = torch.stack([nx, ny], -1) + c + (torch.rand(B, 1, 1, 2, device=dev) - 0.5) * 0.3
    x = x + torch.randn_like(x) * 0.004
    # random hand dropouts per frame (detector misses) and occasional whole-pose dropout
    drop = (torch.rand(B, x.shape[1], 2, device=dev) < 0.08)
    keep = torch.ones(B, x.shape[1], 75, 1, device=dev)
    keep[:, :, 33:54] *= (~drop[..., 0:1]).float()[:, :, None]; keep[:, :, 54:75] *= (~drop[..., 1:2]).float()[:, :, None]
    return x * mask * keep

def idle_clips(Xsrc, Lsrc, n, dev):
    """'Nothing signed' clips: a person's pose with hands absent, resting or wandering slightly."""
    idx = torch.randint(0, len(Xsrc), (n,), device=dev)
    fr = torch.gather(Xsrc[idx], 1, torch.zeros(n, 1, 75, 2, device=dev, dtype=torch.long)).float()  # first frame
    out = fr.expand(-1, L, -1, -1).clone()
    mode = torch.rand(n, device=dev)
    nohand = (mode < 0.5)[:, None, None, None]
    out[:, :, 33:75] = torch.where(nohand, torch.zeros_like(out[:, :, 33:75]), out[:, :, 33:75])
    wander = torch.cumsum(torch.randn(n, L, 1, 2, device=dev) * 0.004, 1)
    m = (out.abs().sum(-1, keepdim=True) > 0).float()
    return (out + wander * (mode > 0.8).float()[:, None, None, None] + torch.randn_like(out) * 0.002) * m

# ------------------------------------------------------------------ main
def main():
    log("device", DEV, "smoke", SMOKE)
    nsl, nsl_names = load_nsl()
    Xi, Li, yi, pid, asl_names = load_islr()
    log("NSL", {k: v[0].shape for k, v in nsl.items()}, "| ISLR", Xi.shape, "signers", len(np.unique(pid)))
    xt = nsl["test"][0].astype(np.float32)
    for nm_, sl in (("pose", slice(0, 33)), ("lhand", slice(33, 54)), ("rhand", slice(54, 75))):
        a = xt[:, :, sl]; nz = np.abs(a).sum(-1) > 0
        log(f"NSL {nm_}: present {nz.mean():.2f}, x {a[..., 0][nz].min():.2f}..{a[..., 0][nz].max():.2f}, y {a[..., 1][nz].min():.2f}..{a[..., 1][nz].max():.2f}" if nz.any() else f"NSL {nm_}: never present")
    log("NSL hand-visible fraction by frame:", np.round((np.abs(xt[:, :, 33:]).sum((-1, -2)) > 0).mean(0), 2).tolist())
    log("ISLR frames per clip pct 5/50/95:", np.percentile(Li, [5, 50, 95]).tolist())

    norm = lambda s: "".join(ch for ch in s.lower() if ch.isalnum())
    syn = {"thankyou": ["thankyou"], "mother": ["mom"], "father": ["dad"], "television": ["tv"], "toilet": ["potty"],
           "goodbye": ["byebye"], "telephone": ["callonphone"], "grandmother": ["grandma"], "grandfather": ["grandpa"]}
    aidx = {norm(n): i for i, n in enumerate(asl_names)}
    overlap = {}
    for i, n in enumerate(nsl_names):
        k = norm(n)
        cands = [k] + syn.get(k, [])
        for c in cands:
            if c in aidx: overlap[i] = aidx[c]; break
    inv = {v: k for k, v in overlap.items()}
    log("NSL words with ASL multi-signer data:", len(overlap), [nsl_names[i] for i in overlap])

    # signer-held-out split: 2 calibration signers + 3 test signers
    sig = np.sort(np.unique(pid))
    k_cal, k_test = (1, 1) if SMOKE else (2, 3)
    test_s = sig[-k_test:]                     # identical to v3's held-out signers -> numbers directly comparable
    rest = sig[:-k_test].copy(); rng = np.random.default_rng(SEED); rng.shuffle(rest)
    cal_s = rest[:k_cal]
    tr = ~np.isin(pid, np.concatenate([cal_s, test_s])); ca = np.isin(pid, cal_s); te = np.isin(pid, test_s)
    log("held-out signers: calibration", cal_s.tolist(), "test", test_s.tolist(), "| train clips", tr.sum(), "cal", ca.sum(), "test", te.sum())

    tt = lambda a: torch.tensor(a, device=DEV)
    XA, LA, YA = tt(Xi[tr]), tt(Li[tr]), tt(yi[tr])
    # NSL head training pool: NSL clips (train+val), ASL clips of overlapping words (mapped), ASL non-overlap -> other
    Xn = np.concatenate([nsl["train"][0], nsl["val"][0]]); yn = np.concatenate([nsl["train"][1], nsl["val"][1]])
    XN = tt(Xn); YN = tt(yn); LN = torch.full((len(Xn),), L, device=DEV)
    om = tr & np.isin(yi, list(inv)); nm = tr & ~np.isin(yi, list(inv))
    XO, LO, YO = tt(Xi[om]), tt(Li[om]), tt(np.array([inv[v] for v in yi[om]], np.int64))
    XZ, LZ = tt(Xi[nm]), tt(Li[nm])
    OTHER = len(nsl_names)
    log("NSL-head pool: NSL", len(Xn), "| overlap ASL", len(YO), "| other ASL", len(LZ))

    net = Net(len(asl_names), len(nsl_names)).to(DEV)
    log("params", sum(p.numel() for p in net.parameters()) / 1e6, "M")
    ema = torch.optim.swa_utils.AveragedModel(net, multi_avg_fn=torch.optim.swa_utils.get_ema_multi_avg_fn(0.999))
    STEPS = 40 if SMOKE else int(os.environ.get("CB_STEPS", 24000))
    BA, BN_ = (16, 16) if SMOKE else (192, 128)
    opt = torch.optim.AdamW(net.parameters(), lr=1e-3, weight_decay=0.05)
    sch = torch.optim.lr_scheduler.OneCycleLR(opt, max_lr=1e-3, total_steps=STEPS, pct_start=0.06)
    scaler = torch.cuda.amp.GradScaler(enabled=DEV == "cuda")

    def nsl_batch(n):
        n1 = int(n * 0.5); n2 = int(n * 0.3); n3 = n - n1 - n2
        # NSL clips: class-balanced
        cls = torch.randint(0, len(nsl_names), (n1,), device=DEV)
        b1 = nsl_cls_idx[cls, torch.randint(0, 10**6, (n1,), device=DEV) % nsl_cls_cnt[cls]]
        b2 = torch.randint(0, len(YO), (n2,), device=DEV) if len(YO) else None
        n3a = n3 // 2
        b3 = torch.randint(0, len(LZ), (n3a,), device=DEV)
        xs = [sample_time(XN[b1], LN[b1], 0.5)]; ys = [YN[b1]]; ws = [torch.ones(n1, device=DEV)]
        if b2 is not None:
            xs.append(sample_time(XO[b2], LO[b2], 0.5)); ys.append(YO[b2]); ws.append(torch.full((n2,), 0.7, device=DEV))
        xs.append(sample_time(XZ[b3], LZ[b3], 0.5)); ys.append(torch.full((n3a,), OTHER, device=DEV)); ws.append(torch.full((n3a,), 0.5, device=DEV))
        xs.append(idle_clips(XA, LA, n3 - n3a, DEV)); ys.append(torch.full((n3 - n3a,), OTHER, device=DEV)); ws.append(torch.full((n3 - n3a,), 0.5, device=DEV))
        return augment(torch.cat(xs)), torch.cat(ys), torch.cat(ws)

    # class index table for fast balanced NSL sampling
    cnt = np.bincount(yn, minlength=len(nsl_names)); mx = max(cnt.max(), 1)
    tab = np.zeros((len(nsl_names), mx), np.int64)
    for c in range(len(nsl_names)):
        ix = np.nonzero(yn == c)[0]
        if len(ix): tab[c, :len(ix)] = ix
    nsl_cls_idx, nsl_cls_cnt = tt(tab), tt(np.maximum(cnt, 1))

    @torch.no_grad()
    def predict(model, X, head="nsl", bs=512):
        model.eval(); P = []
        for i in range(0, len(X), bs):
            P.append(torch.softmax(model(X[i:i + bs].float(), head)[0].float(), -1))
        return torch.cat(P) if P else torch.zeros(0)

    def fixed48(X, Ln, idle=0.0, seed=0):
        g = torch.Generator(device="cpu").manual_seed(seed)
        out = []
        for i in range(0, len(X), 1024):
            x, l = X[i:i + 1024], Ln[i:i + 1024]
            l = l.float()
            pre = (torch.rand(len(x), generator=g) * idle * 2).to(DEV) * l if idle else torch.zeros(len(x), device=DEV)
            post = (torch.rand(len(x), generator=g) * idle * 2).to(DEV) * l if idle else torch.zeros(len(x), device=DEV)
            total = l + pre + post
            v = (total - 1)[:, None] * torch.linspace(0, 1, L, device=DEV)[None] - pre[:, None]
            inside = (v >= 0) & (v <= l[:, None] - 1)
            vc = torch.minimum(v.clamp(min=0), l[:, None] - 1); i0 = vc.floor(); i1 = torch.minimum(i0 + 1, l[:, None] - 1); w = (vc - i0)[..., None, None]
            gg = lambda idx: torch.gather(x, 1, idx.long()[:, :, None, None].expand(-1, -1, 75, 2)).float()
            A, Bf = gg(i0), gg(i1)
            ma = A.abs().sum(-1, keepdim=True) > 0; mb = Bf.abs().sum(-1, keepdim=True) > 0
            o = torch.where(ma & mb, A * (1 - w) + Bf * w, torch.where(w < 0.5, A, Bf))
            idl = o.clone(); idl[:, :, 33:75] = 0
            out.append(torch.where(inside[:, :, None, None], o, idl))
        return torch.cat(out)

    # held-out evaluation sets (fixed, no augmentation). "idle" = simulated app window with idle frames around the sign
    ev = {}
    for name, msk in (("cal", ca), ("test", te)):
        X, Ln_, y = tt(Xi[msk]), tt(Li[msk]), yi[msk]
        ev[name] = dict(clean=fixed48(X, Ln_), idle=fixed48(X, Ln_, 0.35, 1), y=y)
    nt_x = tt(nsl["test"][0]); nt_y = nsl["test"][1]
    nt_idle = fixed48(nt_x, torch.full((len(nt_y),), L, device=DEV), 0.35, 2)

    def report(model, tag, split="test"):
        r = {}
        if True:
            e = ev[split]; y = e["y"]; ov = np.isin(y, list(inv))
            for cond in ("clean", "idle"):
                pa = predict(model, e[cond], "asl").argmax(1).cpu().numpy()
                r[f"asl_{cond}"] = float((pa == y).mean())
                if ov.any():
                    pn = predict(model, e[cond][tt(ov)], "nsl")[:, :-1].argmax(1).cpu().numpy()
                    r[f"overlap_{cond}"] = float((pn == np.array([inv[v] for v in y[ov]])).mean())
        if split != "test":
            log(tag, json.dumps({k: round(v, 4) for k, v in r.items()}))
            return r
        r["nsl_test_clean"] = float((predict(model, nt_x, "nsl")[:, :-1].argmax(1).cpu().numpy() == nt_y).mean())
        r["nsl_test_idle"] = float((predict(model, nt_idle, "nsl")[:, :-1].argmax(1).cpu().numpy() == nt_y).mean())
        log(tag, json.dumps({k: round(v, 4) for k, v in r.items()}))
        return r

    log("training", STEPS, "steps")
    best = [-1, 0, None]
    net.train()
    for step in range(STEPS):
        net.train()
        ba = torch.randint(0, len(YA), (BA,), device=DEV)
        xa = augment(sample_time(XA[ba], LA[ba], 0.4)); ya = YA[ba]
        xn, yn_, wn = nsl_batch(BN_)
        with torch.autocast("cuda", enabled=DEV == "cuda"):
            la, _ = net(xa, "asl")
            ln, _ = net(xn, "nsl")
            loss = F.cross_entropy(la, ya, label_smoothing=0.1) + \
                   (F.cross_entropy(ln, yn_, label_smoothing=0.1, reduction="none") * wn).sum() / wn.sum()
        opt.zero_grad(set_to_none=True)
        scaler.scale(loss).backward(); scaler.unscale_(opt)
        nn.utils.clip_grad_norm_(net.parameters(), 1.0)
        scaler.step(opt); scaler.update(); sch.step(); ema.update_parameters(net)
        if step % 2000 == 1999 or step == STEPS - 1:
            log(f"step {step + 1}/{STEPS} loss {loss.item():.3f} lr {sch.get_last_lr()[0]:.2e}")
            rc = report(ema.module, f"  calibration signers @{step + 1}", "cal")
            score = rc["asl_idle"] + rc.get("overlap_idle", 0)
            if score > best[0]:
                best[0] = score; best[1] = step + 1
                best[2] = {k: v.detach().clone() for k, v in ema.module.state_dict().items()}

    model = ema.module
    if best[2] is not None:
        model.load_state_dict(best[2]); log("selected checkpoint from step", best[1], "(best on calibration signers)")
    # recompute BatchNorm stats for the EMA copy on training data
    model.train()
    with torch.no_grad():
        for m in model.modules():
            if isinstance(m, nn.BatchNorm1d): m.reset_running_stats(); m.momentum = None
        for _ in range(5 if SMOKE else 100):
            ba = torch.randint(0, len(YA), (BA,), device=DEV)
            model(augment(sample_time(XA[ba], LA[ba], 0.4)), "asl")
            xn, _, _ = nsl_batch(BN_); model(xn, "nsl")
    final = report(model, "FINAL (EMA)")

    # ---- reject threshold, calibrated on the calibration signers (not the test signers)
    def conf(X):
        p = predict(model, X, "nsl")[:, :-1]
        return p.max(1).values.cpu().numpy(), p.argmax(1).cpu().numpy()
    e = ev["cal"]; y = e["y"]; ov = np.isin(y, list(inv))
    pos_c, pos_p = conf(e["idle"][tt(ov)]) if ov.any() else (np.array([0.9]), None)
    pos_ok = pos_p == np.array([inv[v] for v in y[ov]]) if ov.any() else np.array([True])
    neg_c, _ = conf(e["idle"][tt(~ov)])
    idl_c, _ = conf(idle_clips(XA, LA, 2000 if not SMOKE else 20, DEV))
    cands = np.linspace(0.05, 0.95, 91)
    def rates(t):
        keep = float((pos_c[pos_ok] >= t).mean()) if pos_ok.any() else 1.0
        rej = float(np.concatenate([neg_c < t, idl_c < t]).mean())
        return keep, rej
    ok_t = [t for t in cands if rates(t)[0] >= 0.90]
    thr = float(max(ok_t)) if ok_t else 0.3
    keep, rej = rates(thr)
    log(f"reject threshold {thr:.2f}: keeps {keep:.0%} of correct NSL-word signs, rejects {rej:.0%} of other signs / idle (calibration signers)")
    # same threshold on test signers
    e = ev["test"]; y = e["y"]; ov = np.isin(y, list(inv))
    tc, tp = conf(e["idle"][tt(ov)]) if ov.any() else (np.array([1.0]), None)
    tok = tp == np.array([inv[v] for v in y[ov]]) if ov.any() else np.array([True])
    nc, _ = conf(e["idle"][tt(~ov)])
    t_keep = float((tc[tok] >= thr).mean()) if tok.any() else float("nan")
    t_rej = float((nc < thr).mean())
    log(f"on TEST signers: keeps {t_keep:.0%} of correct NSL-word signs, rejects {t_rej:.0%} of non-NSL signs")

    # per-word accuracy on overlap words (test signers, idle condition)
    per = {}
    if ov.any():
        yy = np.array([inv[v] for v in y[ov]])
        for c in np.unique(yy):
            per[nsl_names[c]] = round(float((tp[yy == c] == c).mean()), 3)
    log("per-word accuracy, NSL words with ASL data, unseen signers:", json.dumps(dict(sorted(per.items(), key=lambda kv: kv[1]))))

    # ---- export
    model = model.float().cpu().eval()
    ex = Export(model).eval()
    dummy = torch.zeros(2, L, 75, 2) + 0.5
    path = os.path.join(OUT, "combridge_v4.onnx")
    kw = dict(input_names=["landmarks"], output_names=["probs", "embedding"],
              dynamic_axes={"landmarks": {0: "batch"}, "probs": {0: "batch"}, "embedding": {0: "batch"}}, opset_version=17)
    try:
        torch.onnx.export(ex, (dummy,), path, dynamo=False, **kw)
    except TypeError:
        torch.onnx.export(ex, (dummy,), path, **kw)
    size = os.path.getsize(path) / 1e6
    # parity check torch vs onnxruntime on real clips (clean + idle + empty + odd inputs)
    chk = torch.cat([ev["test"]["clean"][:64].cpu(), ev["test"]["idle"][:64].cpu(), nt_x[:32].float().cpu(),
                     torch.zeros(2, L, 75, 2), torch.zeros(2, L, 75, 2).index_fill_(2, torch.arange(33), 0.5)])
    with torch.no_grad():
        tpb, teb = ex(chk)
    diff = None
    try:
        try:
            import onnxruntime  # noqa
        except ImportError:
            import subprocess; subprocess.run([sys.executable, "-m", "pip", "install", "-q", "onnxruntime"], timeout=300)
        import onnxruntime as ort
        s = ort.InferenceSession(path, providers=["CPUExecutionProvider"])
        op, oe = s.run(None, {"landmarks": chk.numpy()})
        diff = float(max(np.abs(op - tpb.numpy()).max(), np.abs(oe - teb.numpy()).max()))
        assert np.isfinite(op).all() and np.isfinite(oe).all()
    except Exception as ex_:
        log("onnxruntime parity check skipped:", ex_)
    log(f"exported {path} ({size:.2f} MB), onnx-vs-torch max diff {diff}")

    meta = {
        "version": 4, "compare_with_v3": "test signers are the same 3 held out by v3 (v3: ASL 75.3%, overlap words ~89%)", "frames": L,
        "input": "landmarks [batch,48,75,2]: raw MediaPipe x,y image coords, 0 = missing; pose 0-32, left hand 33-53, right hand 54-74",
        "outputs": "probs [batch,212] (sum < 1: the remainder is the built-in 'none of these' class), embedding [batch,192] L2-normalised",
        "labels": nsl_names,
        "reject_threshold": round(thr, 3),
        "overlap_words": [nsl_names[i] for i in overlap],
        "embedding_dim": 192,
        "asl_accuracy_unseen_signers": round(final.get("asl_clean", float("nan")), 4),
        "eval_unseen_signers": {k: round(v, 4) for k, v in final.items()},
        "reject_on_test_signers": {"keeps_correct": round(t_keep, 3), "rejects_other": round(t_rej, 3)},
        "per_word_unseen_signers": per,
        "trained_on": {"google_islr_clips": int(tr.sum()), "google_islr_signers": int(len(np.unique(pid[tr]))),
                        "nsl212_clips": int(len(Xn)), "nsl212_signers_per_word": "about 1",
                        "heldout_signers_calibration": [int(s) for s in cal_s], "heldout_signers_test": [int(s) for s in test_s]},
        "notes": "Trims idle frames internally (hands-visible span) and mirrors left-handed signing. "
                 "nsl_test numbers are NOT generalisation: NSL-212 test clips come from the same signer as training.",
        "licences": {"google_islr": "CC BY 4.0", "nsl212": "CC0"},
    }
    json.dump(meta, open(os.path.join(OUT, "combridge_v4_meta.json"), "w"), indent=1)
    open(os.path.join(OUT, "train_log.txt"), "w").write("\n".join(LOG))
    log("DONE")

if __name__ == "__main__":
    main()
