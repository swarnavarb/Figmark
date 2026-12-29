"""Shapes for the treasure scene: small tools that build_reef.py models with.

A mesh is a dict of arrays: p (positions), n (normals), c (colour, 0-1 sRGB),
m (material number), s (how much the current moves it, 0-1), f (triangles).
"""
import numpy as np
from skimage.measure import marching_cubes
import fast_simplification

TAU = 2 * np.pi
SAND, ROCK, WOOD, CORAL, BRAIN, METAL, CLOTH, GLOSS, GLASS, SKIN = range(10)


# ---- noise ------------------------------------------------------------------

def _hash(i, j, k, seed):
    h = (i * 374761393 + j * 668265263 + k * 2147483647 + seed * 1274126177) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    return ((h ^ (h >> 16)) & 0xFFFF) / 65535.0


def noise(p, freq=1.0, seed=0):
    """Smooth value noise, -1 to 1."""
    q = np.asarray(p, float) * freq
    i = np.floor(q).astype(np.int64)
    f = q - i
    u = f * f * f * (f * (f * 6 - 15) + 10)
    out = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = ((u[..., 0] if dx else 1 - u[..., 0]) * (u[..., 1] if dy else 1 - u[..., 1])
                     * (u[..., 2] if dz else 1 - u[..., 2]))
                out = out + w * _hash(i[..., 0] + dx, i[..., 1] + dy, i[..., 2] + dz, seed)
    return out * 2 - 1


def fbm(p, freq=1.0, octaves=4, seed=0):
    total, amp, norm = 0, 1.0, 0
    for o in range(octaves):
        total = total + amp * noise(p, freq * 2 ** o, seed + o * 17)
        norm += amp
        amp *= 0.5
    return total / norm


# ---- meshes -----------------------------------------------------------------

def normals(p, f):
    fn = np.cross(p[f[:, 1]] - p[f[:, 0]], p[f[:, 2]] - p[f[:, 0]])
    n = np.zeros_like(p)
    for k in range(3):
        np.add.at(n, f[:, k], fn)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)


def mesh(p, f, color, mat, sway=0.0, n=None):
    p = np.asarray(p, float)
    f = np.asarray(f, int)
    c = np.broadcast_to(np.asarray(color, float), (len(p), 3)).copy()
    return dict(p=p, f=f, n=normals(p, f) if n is None else n, c=c, m=np.full(len(p), mat, int),
                s=np.broadcast_to(np.asarray(sway, float), (len(p),)).copy())


def join(parts):
    at, fs = 0, []
    for q in parts:
        fs.append(q['f'] + at)
        at += len(q['p'])
    out = {k: np.concatenate([q[k] for q in parts]) for k in ('p', 'n', 'c', 'm', 's')}
    out['f'] = np.concatenate(fs)
    return out


def rot(ax, deg):
    a = np.radians(deg)
    c, s = np.cos(a), np.sin(a)
    return {'x': np.array([[1, 0, 0], [0, c, -s], [0, s, c]]),
            'y': np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]]),
            'z': np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]])}[ax]


def move(q, at=(0, 0, 0), R=None, scale=1.0):
    q = dict(q)
    p, n = q['p'] * scale, q['n']
    if R is not None:
        p, n = p @ R.T, n @ R.T
    q['p'], q['n'] = p + np.asarray(at, float), n
    return q


def grid_faces(rows, cols, wrap=False):
    f = []
    for i in range(rows - 1):
        for j in range(cols if wrap else cols - 1):
            a, b = i * cols + j, i * cols + (j + 1) % cols
            f += [(a, a + cols, b), (b, a + cols, b + cols)]
    return np.array(f)


def tube(path, radii, color, mat, seg=7, sway=0.0, flat=1.0, cap=True):
    """A tube along a path; `flat` squashes it sideways into a blade."""
    path = np.asarray(path, float)
    radii = np.broadcast_to(np.asarray(radii, float), (len(path),))
    t = np.gradient(path, axis=0)
    t /= np.maximum(np.linalg.norm(t, axis=1, keepdims=True), 1e-9)
    ref = np.array([0.0, 0, 1]) if abs(t[0][2]) < 0.9 else np.array([1.0, 0, 0])
    p, col, sw = [], [], []
    color = np.broadcast_to(np.asarray(color, float), (len(path), 3))
    sway = np.broadcast_to(np.asarray(sway, float), (len(path),))
    u = np.cross(t[0], ref)
    u /= np.linalg.norm(u)
    a = np.arange(seg) / seg * TAU
    rings = list(range(len(path)))
    for i in rings:
        u = u - t[i] * (u @ t[i])
        u /= np.linalg.norm(u)
        v = np.cross(t[i], u)
        p.append(path[i] + radii[i] * (np.cos(a)[:, None] * u + np.sin(a)[:, None] * v * flat))
        col += [color[i]] * seg
        sw += [sway[i]] * seg
    p = np.concatenate(p)
    f = grid_faces(len(path), seg, wrap=True)[:, [0, 2, 1]]
    if cap:
        for i, flip in ((0, False), (len(path) - 1, True)):
            tip = path[i] + t[i] * radii[i] * (0.6 if flip else -0.6)
            p = np.vstack([p, tip])
            col.append(color[i])
            sw.append(sway[i])
            k = len(p) - 1
            ring = np.arange(seg) + i * seg
            tri = np.stack([ring, np.roll(ring, -1), np.full(seg, k)], 1)
            f = np.vstack([f, tri if flip else tri[:, [1, 0, 2]]])
    q = mesh(p, f, (1, 1, 1), mat)
    q['c'], q['s'] = np.array(col, float), np.array(sw, float)
    # Whichever way the winding came out, normals point off the path.
    mid = np.repeat(path, seg, 0)
    out = np.einsum('ij,ij->i', q['n'][:len(mid)], q['p'][:len(mid)] - mid)
    if out.mean() < 0:
        q['f'] = q['f'][:, [0, 2, 1]]
        q['n'] = -q['n']
    return q


def lathe(profile, color, mat, seg=20):
    """A profile of (radius, height) turned round the y axis."""
    pr = np.asarray(profile, float)
    a = np.arange(seg) / seg * TAU
    p = np.stack([np.outer(pr[:, 0], np.cos(a)), np.repeat(pr[:, 1:2], seg, 1), np.outer(pr[:, 0], np.sin(a))], -1).reshape(-1, 3)
    return mesh(p, grid_faces(len(pr), seg, wrap=True), color, mat)


def rbox(size, r=0.01, color=(1, 1, 1), mat=WOOD, div=2):
    """A box with rounded edges, `div` cuts to a side."""
    h = np.asarray(size, float) / 2
    r = min(r, h.min() * 0.98)
    ps, ns, fs, at = [], [], [], 0
    for ax in range(3):
        for sgn in (-1, 1):
            u, v = (ax + 1) % 3, (ax + 2) % 3
            def ticks(H):
                inner = np.linspace(-(H - r), H - r, div + 2)
                soft = [r * 0.4] if div else []                 # small pieces get a plain bevel
                return np.concatenate([[-H], [-H + q for q in soft], inner, [H - q for q in soft], [H]])
            tu, tv = ticks(h[u]), ticks(h[v])
            A, B = np.meshgrid(tu, tv, indexing='ij')
            q = np.zeros(A.shape + (3,))
            q[..., ax], q[..., u], q[..., v] = sgn * h[ax], A, B
            inner = np.clip(q, -(h - r), h - r)
            d = q - inner
            n = d / np.maximum(np.linalg.norm(d, axis=-1, keepdims=True), 1e-9)
            p = inner + n * r
            f = grid_faces(len(tu), len(tv))
            if sgn > 0:
                f = f[:, [0, 1, 2]]
            else:
                f = f[:, [0, 2, 1]]
            ps.append(p.reshape(-1, 3)); ns.append(n.reshape(-1, 3)); fs.append(f + at)
            at += p.shape[0] * p.shape[1]
    return mesh(np.concatenate(ps), np.concatenate(fs), color, mat, n=np.concatenate(ns))


def paint(q, fn):
    """Recolours a mesh by a function of where each point is."""
    q['c'] = np.clip(fn(q['p'], q['c']), 0, 1)
    return q


# ---- signed distances ---------------------------------------------------------

def ell(p, c, r):
    k = (p - np.asarray(c)) / np.asarray(r)
    d = np.linalg.norm(k, axis=-1)
    return (d - 1) * np.min(r)


def cone(p, a, b, ra, rb):
    """A capsule from a to b that changes thickness on the way."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    t = np.clip(((p - a) @ (b - a)) / ((b - a) @ (b - a)), 0, 1)
    return np.linalg.norm(p - (a + t[..., None] * (b - a)), axis=-1) - (ra + (rb - ra) * t)


def box(p, c, h, r=0.0, R=None):
    q = p - np.asarray(c)
    if R is not None:
        q = q @ R
    q = np.abs(q) - (np.asarray(h) - r)
    return np.linalg.norm(np.maximum(q, 0), axis=-1) + np.minimum(q.max(-1), 0) - r


def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


def smax(a, b, k):
    return -smin(-a, -b, k)


def solid(fn, lo, hi, step, color, mat, faces=None, sway=0.0):
    """The surface of a distance function, thinned to about `faces` triangles."""
    lo, hi = np.asarray(lo, float), np.asarray(hi, float)
    ax = [np.arange(l, h + step, step) for l, h in zip(lo, hi)]
    P = np.stack(np.meshgrid(*ax, indexing='ij'), -1)
    v, f, _, _ = marching_cubes(fn(P), 0.0, spacing=(step,) * 3)
    v = v + lo
    if faces and len(f) > faces:
        v, f = fast_simplification.simplify(v.astype(np.float32), f.astype(np.int32), target_count=faces)
        v = v.astype(float)
    # Normals from the function itself: smoother than the triangles are.
    e = step * 0.5
    g = np.stack([fn(v + np.eye(3)[k] * e) - fn(v - np.eye(3)[k] * e) for k in range(3)], -1)
    n = g / np.maximum(np.linalg.norm(g, axis=1, keepdims=True), 1e-9)
    if np.einsum('ij,ij->i', normals(v, f), n).mean() < 0:
        f = f[:, [0, 2, 1]]
    return mesh(v, f, color, mat, sway, n=n)
