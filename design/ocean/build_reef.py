"""Models Discover's treasure scene (design/ocean/scene/) and bakes its shading.

Everything in it is made here, so there is no artwork to license: the seabed,
the wreck, the reef, the chest, its keeper, the diver and the fish. Each is
kept at one level of detail, the full one. How much open water each point can
see (ambient occlusion) and whether the sun reaches it are traced and stored
with it, so the phone does not work them out.

    pip install numpy scikit-image embreex trimesh fast-simplification
    python3 design/ocean/build_reef.py /tmp/reef.raw
    node design/ocean/pack.mjs /tmp/reef.raw design/ocean/scene

One unit is 100 CSS pixels at the depth the diver swims at. x is across the
band from its middle, y up from the middle of the frame, z towards the reader.
"""
import json
import struct
import sys

import numpy as np
import trimesh
from trimesh.ray.ray_pyembree import RayMeshIntersector

from sculpt import *

rng = np.random.default_rng(7)
SUN = np.array([-0.42, 0.86, 0.30])
SUN /= np.linalg.norm(SUN)
CHEST_AT = (0.34, -1.99, 0.30)


# ---- the seabed -------------------------------------------------------------

def ground(x, z):
    q = np.stack([x, np.zeros_like(x), z], -1)
    h = -2.12 + 0.16 * fbm(q, 0.45, 3, 3) + 0.05 * fbm(q, 1.7, 3, 9)
    h = h + 0.30 * np.clip((-z - 3.5) / 8, 0, 1) ** 1.3
    for cx, cz, r, d in ((0.34, 0.30, 0.55, -0.02), (-1.6, -1.9, 1.5, 0.10), (3.9, -1.2, 1.1, 0.16), (-4.6, -0.8, 1.2, 0.14)):
        h = h + d * np.exp(-((x - cx) ** 2 + (z - cz) ** 2) / r ** 2)
    return h


def on(x, z, sink=0.02):
    return np.array([x, float(ground(np.array([x]), np.array([z]))[0]) - sink, z])


GX = np.linspace(-10, 10, 161)
GZ = 1.9 - 13.0 * np.linspace(0, 1, 81) ** 1.7


def seabed():
    Z, X = np.meshgrid(GZ, GX, indexing='ij')
    p = np.stack([X, ground(X, Z), Z], -1).reshape(-1, 3)
    return mesh(p, grid_faces(len(GZ), len(GX))[:, [0, 2, 1]], (0.80, 0.70, 0.52), SAND)


# ---- rocks ------------------------------------------------------------------

def rock(size, seed, faces=700, squash=(1, 0.7, 0.9)):
    sq = np.array(squash)

    def d(p):
        base = np.linalg.norm(p / sq, axis=-1) - 1
        cells = np.abs(noise(p + seed, 1.6, seed))
        return (base + 0.30 * fbm(p + seed * 3.1, 1.2, 4, seed) - 0.16 * cells + 0.10) * 0.6
    q = solid(d, (-1.5,) * 3, (1.5,) * 3, 0.085, (0.42, 0.42, 0.40), ROCK, faces)

    def tint(p, c):
        # Weed and pink crust where the light reaches, bare stone under it.
        up = np.clip(q['n'][:, 1], 0, 1)[:, None]
        weed = np.clip(fbm(p + seed, 2.3, 3, seed + 5) * 1.6 + 0.35, 0, 1)[:, None] * up
        crust = np.clip(fbm(p - seed, 3.1, 3, seed + 8) * 2.2 - 0.25, 0, 1)[:, None]
        c = c * (1 - weed) + np.array([0.34, 0.42, 0.24]) * weed
        return c * (1 - crust * 0.8) + np.array([0.62, 0.34, 0.42]) * crust * 0.8
    return move(paint(q, tint), scale=size)


# ---- the reef ---------------------------------------------------------------

def sea_fan(height, seed, color):
    """A gorgonian: branches that grow towards open water in one flat sheet, by space colonisation."""
    r = np.random.default_rng(seed)
    want = []
    while len(want) < 1100:
        x, y = r.uniform(-0.62, 0.62), r.uniform(0.16, 1.05)
        if (x / 0.60) ** 2 + ((y - 0.58) / 0.47) ** 2 < 1 + 0.1 * np.sin(9 * np.arctan2(y - .58, x)):
            want.append((x, y))
    want = np.array(want)
    pts, parent = [np.array([0.0, 0.0])], [-1]
    for _ in range(5):
        pts.append(pts[-1] + np.array([0.004, 0.035]))
        parent.append(len(pts) - 2)
    step = 0.024
    alive = np.ones(len(want), bool)
    for _ in range(90):
        P = np.array(pts)
        if not alive.any():
            break
        d = np.linalg.norm(want[alive][:, None] - P[None], axis=-1)
        near = d.argmin(1)
        pull = {}
        for a, i in zip(want[alive], near):
            pull.setdefault(i, []).append((a - P[i]) / max(np.linalg.norm(a - P[i]), 1e-6))
        for i, v in pull.items():
            v = np.mean(v, 0) + r.normal(0, 0.10, 2)
            new = P[i] + step * v / max(np.linalg.norm(v), 1e-6)
            if np.min(np.linalg.norm(np.array(pts) - new, axis=1)) > step * 0.55:
                pts.append(new)
                parent.append(i)
        d = np.linalg.norm(want[:, None] - np.array(pts)[None], axis=-1).min(1)
        alive &= d > 0.024
    kids = [[] for _ in pts]
    for i, q in enumerate(parent):
        if q >= 0:
            kids[q].append(i)
    load = np.ones(len(pts))
    for i in range(len(pts) - 1, 0, -1):
        load[parent[i]] += load[i]
    radius = 0.0042 * load ** 0.36
    P = np.array(pts)
    bulge = lambda q: np.array([q[0], q[1], 0.10 * np.sin(q[0] * 3.1 + seed) * q[1] + 0.03 * np.sin(q[1] * 7)])
    parts, todo = [], [(0, None)]
    while todo:
        i, before = todo.pop()
        line = ([before] if before is not None else []) + [i]
        while kids[i]:
            k = sorted(kids[i], key=lambda q: -load[q])
            todo += [(q, i) for q in k[1:]]
            i = k[0]
            line.append(i)
        if len(line) < 2:
            continue
        path = np.array([bulge(P[q]) for q in line])
        h = np.array([P[q][1] for q in line])
        rad = np.array([radius[q] for q in line])
        rad[0] = min(rad[0], rad[1] * 1.2)
        shade = np.array(color) * (0.78 + 0.34 * h[:, None])
        parts.append(tube(path, rad, shade, CORAL, seg=3, sway=np.clip(h, 0, 1) ** 1.5 * 0.55))
    return move(join(parts), scale=height)


def staghorn(height, seed, color, tip):
    r = np.random.default_rng(seed)
    parts = []

    def grow(at, way, rad, depth):
        n = r.integers(4, 6)
        path, rr = [at], [rad]
        for i in range(n):
            way = way + r.normal(0, 0.16, 3) + np.array([0, 0.13, 0])
            way /= np.linalg.norm(way)
            at = at + way * 0.062
            path.append(at)
            rr.append(rad * (1 - 0.32 * (i + 1) / n))
        path, rr = np.array(path), np.array(rr)
        last = depth == 0
        t = np.linspace(0, 1, len(path))[:, None] ** 2.2 if last else np.zeros((len(path), 1))
        parts.append(tube(path, rr, np.array(color) * (1 - t) + np.array(tip) * t, CORAL, seg=7))
        if last:
            return
        for k in range(r.integers(2, 4)):
            side = r.normal(0, 1, 3)
            side -= way * (side @ way)
            side /= np.linalg.norm(side)
            grow(at, way * 0.72 + side * 0.72, rr[-1] * 0.94, depth - 1)
            if r.random() < 0.6:
                j = r.integers(1, len(path) - 1)
                grow(path[j], way * 0.4 + side * -0.9, rr[j] * 0.7, 0)
    for k in range(4):
        a = k / 4 * TAU + r.uniform(0, 1)
        grow(np.array([np.cos(a) * 0.05, 0, np.sin(a) * 0.05]), np.array([np.cos(a) * 0.6, 1, np.sin(a) * 0.6]), 0.040, 2)
    return move(join(parts), scale=height)


def brain(r, seed, color):
    def d(p):
        return (np.linalg.norm(p / np.array([1, 0.78, 0.95]), axis=-1) - 1 + 0.07 * fbm(p + seed, 1.3, 2, seed)) * 0.7
    q = solid(d, (-1.2, -0.25, -1.2), (1.2, 1.1, 1.2), 0.07, color, BRAIN, 900)
    return move(q, scale=r)


def sponge(height, seed, color):
    r = np.random.default_rng(seed)
    parts = []
    for k in range(6):
        a, d = k / 6 * TAU + r.uniform(-.3, .3), r.uniform(0.05, 0.17)
        h, w = r.uniform(0.5, 1.0), r.uniform(0.075, 0.10)
        prof = [(w * 0.62, 0), (w * 0.8, h * 0.25), (w, h * 0.6), (w * 1.05, h * 0.9), (w * 1.12, h * 0.98),
                (w * 1.02, h * 1.01), (w * 0.78, h * 0.97), (w * 0.62, h * 0.8), (w * 0.5, h * 0.5)]
        t = lathe(prof, color, CORAL, 14)
        inner = np.repeat(np.arange(len(prof)) >= 6, 14)
        t['c'][inner] *= 0.45
        t['p'] += 0.012 * noise(t['p'] + seed + k, 14, seed)[:, None] * t['n']
        parts.append(move(t, (np.cos(a) * d, 0, np.sin(a) * d), rot('z', -np.cos(a) * 14) @ rot('x', np.sin(a) * 14)))
    return move(join(parts), scale=height)


def anemone(size, seed, color, tip):
    r = np.random.default_rng(seed)
    parts = [move(lathe([(0.20, 0), (0.17, 0.12), (0.22, 0.24), (0.16, 0.27), (0.01, 0.26)], np.array(color) * 0.7, CORAL, 14))]
    for k in range(46):
        a, d = k * 2.399, 0.22 * np.sqrt((k + 0.5) / 46)
        out = np.array([np.cos(a), 0, np.sin(a)])
        t = np.linspace(0, 1, 6)[:, None]
        lean = 0.25 + d * 2.6
        path = np.array([0, 0.25, 0]) + out * d + t * (out * lean * 0.30 + np.array([0, 0.34, 0])) + t ** 2 * np.array([0, -0.09 * lean, 0]) + t * r.normal(0, 0.02, 3)
        col = np.array(color) * (1 - t) + np.array(tip) * t
        parts.append(tube(path, np.linspace(0.021, 0.014, 6), col, SKIN, seg=5, sway=t[:, 0] * 0.45))
    return move(join(parts), scale=size)


def kelp(height, seed, color, blades=9):
    r = np.random.default_rng(seed)
    parts = []
    for k in range(blades):
        h = r.uniform(0.6, 1.0)
        n = 11
        t = np.linspace(0, 1, n)
        lean, ph = r.uniform(-0.30, 0.30), r.uniform(0, 6)
        path = np.stack([r.uniform(-.06, .06) + lean * t ** 1.6 + 0.055 * np.sin(t * 7 + ph) * t, t * h,
                         r.uniform(-.06, .06) + 0.05 * np.sin(t * 5 + ph) * t], 1)
        w = 0.0185 * np.sin(np.pi * np.clip(t * 0.93 + 0.07, 0, 1)) ** 0.55 * (1 + 0.16 * np.sin(t * 34 + ph))
        col = np.array(color) * (0.62 + 0.6 * t[:, None])
        parts.append(move(tube(path, w, col, SKIN, seg=4, sway=t ** 1.5 * h, flat=0.10), (r.uniform(-.05, .05), 0, r.uniform(-.05, .05)), rot('y', r.uniform(-60, 60))))
    return move(join(parts), scale=height)


# ---- the wreck --------------------------------------------------------------

def wreck():
    """The bow half of a small trader, planked over ribs, on her side and coming apart."""
    r = np.random.default_rng(12)
    L, parts = 3.1, []

    def shell(u, v):
        """u: stern to bow, 0-1. v: keel to rail, 0-1. The port side; starboard mirrors it."""
        beam = 0.52 * (1 - np.clip((u - 0.45) / 0.55, 0, 1) ** 2.4) * (0.86 + 0.14 * np.clip(u / 0.3, 0, 1))
        deep = 0.86 + 0.24 * np.clip((u - 0.35) / 0.65, 0, 1) ** 2
        a = v ** 0.86 * np.pi / 2
        return np.stack([(u - 0.5) * L + 0.20 * v * u ** 3, deep * (1 - np.cos(a)) ** 0.82, beam * np.sin(a) ** 0.72], -1)

    wood = lambda k=1.0: np.array([0.40, 0.29, 0.20]) * k * r.uniform(0.75, 1.2)
    strakes = 9
    for side in (1, -1):
        for s in range(strakes):
            v0, v1 = (s + 0.06) / strakes, (s + 1.02) / strakes
            u = 0.0
            while u < 0.99:
                run = min(r.uniform(0.16, 0.34), 0.995 - u)
                u0, u1 = u + 0.002, u + run - 0.002
                u += run
                # The stern is gone, and there are holes where she struck.
                torn = u0 < 0.12 + 0.07 * np.sin(s * 2.1) or (s >= 7 and r.random() < 0.35)
                hole = side > 0 and 0.42 < (u0 + u1) / 2 < 0.62 and 3 <= s <= 5
                if torn or hole or r.random() < 0.08:
                    continue
                n = 7
                U = np.linspace(u0, u1, n)
                sag = r.normal(0, 0.007)
                edge = []
                for v in (v0, v1):
                    p = shell(U, np.full(n, v))
                    p[:, 2] *= side
                    p[:, 2] += side * (0.012 if v == v0 else 0.0) + sag * np.sin(np.linspace(0, np.pi, n))
                    edge.append(p)
                lo, hi = edge
                inw = np.array([0, 0.25, -side], float) * 0.026
                P = np.stack([lo, hi, hi + inw, lo + inw], 1)
                f = grid_faces(n, 4, wrap=True)
                q = np.vstack([P.reshape(-1, 3)])
                caps = np.array([[0, 1, 2], [0, 2, 3], [(n - 1) * 4, (n - 1) * 4 + 2, (n - 1) * 4 + 1], [(n - 1) * 4, (n - 1) * 4 + 3, (n - 1) * 4 + 2]])
                f = np.vstack([f, caps])
                flat = q[f].reshape(-1, 3)        # flat-shaded: planks have edges
                k = mesh(flat, np.arange(len(flat)).reshape(-1, 3), wood(), WOOD)
                mid = flat.mean(0)
                if np.einsum('ij,ij->i', k['n'], flat - mid).mean() < 0:
                    k['f'], k['n'] = k['f'][:, [0, 2, 1]], -k['n']
                parts.append(k)
        for u in np.linspace(0.04, 0.95, 13):
            top = r.uniform(0.55, 1.12) if u < 0.2 else r.uniform(0.98, 1.10)
            v = np.linspace(0.02, 1, 9) * top
            p = shell(np.full(9, u), np.clip(v, 0, 1))
            p[:, 1] += np.clip(v - 1, 0, 1) * 1.0
            p[:, 2] = (p[:, 2] - 0.045) * side
            parts.append(tube(p, 0.024, wood(0.8), WOOD, seg=5))
    keel = np.array([shell(np.array([u]), np.array([0.0]))[0] for u in np.linspace(0, 1, 10)])
    parts.append(tube(keel, 0.045, wood(0.8), WOOD, seg=6))
    stem = np.array([[L / 2 - 0.02, 0, 0], [L / 2 + 0.10, 0.45, 0], [L / 2 + 0.20, 0.95, 0], [L / 2 + 0.34, 1.30, 0]])
    parts.append(tube(stem, [0.05, 0.05, 0.045, 0.035], wood(0.85), WOOD, seg=6))
    parts.append(tube([[L / 2 - 0.2, 1.08, 0], [L / 2 + 0.4, 1.32, 0], [L / 2 + 0.95, 1.50, 0]], [0.042, 0.036, 0.022], wood(), WOOD, seg=7))
    # Deck beams, and the mast snapped a little above them.
    for u in np.linspace(0.3, 0.88, 7):
        e = shell(np.array([u]), np.array([0.93]))[0]
        parts.append(tube([[e[0], e[1] - 0.05, -e[2] * 0.95], [e[0], e[1] - 0.02, 0], [e[0], e[1] - 0.05, e[2] * 0.95]], 0.024, wood(0.8), WOOD, seg=5))
    parts.append(tube([[0.1, 0.1, 0], [0.06, 0.9, 0.0], [0.0, 1.62, 0.02], [-0.02, 1.86, 0.03]], [0.062, 0.058, 0.052, 0.030], wood(), WOOD, seg=8))
    parts.append(tube([[-0.62, 1.30, 0.10], [0.0, 1.50, 0.07], [0.66, 1.62, 0.04]], [0.022, 0.032, 0.02], wood(), WOOD, seg=6))
    for a, b in (((0.0, 1.55, 0.02), (1.70, 1.28, 0)), ((0.62, 1.60, 0.04), (0.95, 1.02, 0.4)), ((-0.55, 1.32, 0.1), (-0.35, 0.80, 0.5))):
        t = np.linspace(0, 1, 9)[:, None]
        rope = np.array(a) * (1 - t) + np.array(b) * t - np.array([0, 0.16, 0]) * np.sin(t * np.pi)
        parts.append(tube(rope, 0.008, (0.34, 0.32, 0.24), CLOTH, seg=4, sway=np.sin(t[:, 0] * np.pi) * 0.25))
    q = join(parts)

    def age(p, c):
        up = np.clip(q['n'][:, 1], 0, 1)[:, None]
        weed = np.clip(fbm(p, 2.4, 4, 21) * 1.9 + 0.10, 0, 1)[:, None] * (0.35 + 0.65 * up)
        crust = np.clip(fbm(p, 5.0, 3, 31) * 2.6 - 0.75, 0, 1)[:, None]
        c = c * (1 - weed * 0.8) + np.array([0.26, 0.34, 0.20]) * weed * 0.8
        return c * (1 - crust) + np.array([0.66, 0.60, 0.52]) * crust
    return paint(q, age)


# ---- the chest and what is in it ----------------------------------------------

CW, CD, CH = 0.62, 0.40, 0.27
GOLD, BRASS = (1.0, 0.76, 0.33), (0.66, 0.50, 0.29)


def studs(points, r, color, way='z'):
    out = []
    for p in points:
        s = lathe([(r, 0), (r * 0.92, r * 0.35), (r * 0.55, r * 0.62), (0.0005, r * 0.72)], color, METAL, 7)
        out.append(move(s, p, {'z': rot('x', 90), 'y': np.eye(3), 'x': rot('z', -90)}[way]))
    return out


def chest_box():
    r = np.random.default_rng(3)
    parts = []
    oak = lambda: np.array([0.47, 0.28, 0.15]) * r.uniform(0.78, 1.16)
    rows, t = 3, 0.032
    h = CH / rows
    for i in range(rows):
        y = (i + 0.5) * h
        for z, d in ((CD / 2 - t / 2, 1), (-CD / 2 + t / 2, -1)):
            parts.append(move(rbox((CW - 0.01, h - 0.005, t), 0.007, oak(), WOOD, 1), (r.uniform(-.002, .002), y, z)))
        for x in (CW / 2 - t / 2, -CW / 2 + t / 2):
            parts.append(move(rbox((t, h - 0.005, CD - t * 2), 0.007, oak(), WOOD, 1), (x, y, 0)))
    parts.append(move(rbox((CW - 0.02, 0.03, CD - 0.02), 0.006, oak(), WOOD, 0), (0, 0.016, 0)))
    for x in (-0.205, 0.205):
        parts.append(move(rbox((0.052, CH + 0.012, 0.012), 0.005, BRASS, METAL, 1), (x, CH / 2, CD / 2 + 0.004)))
        parts += studs([(x, y, CD / 2 + 0.010) for y in (0.035, 0.10, 0.17, 0.235)], 0.0095, BRASS)
    for sx in (-1, 1):
        for sz in (-1, 1):
            parts.append(move(rbox((0.05, CH + 0.012, 0.012), 0.005, BRASS, METAL, 0), (sx * (CW / 2 - 0.022), CH / 2, sz * (CD / 2 + 0.004))))
            parts.append(move(rbox((0.012, CH + 0.012, 0.05), 0.005, BRASS, METAL, 0), (sx * (CW / 2 + 0.004), CH / 2, sz * (CD / 2 - 0.022))))
        # The ring on each end, hanging from its plate.
        a = np.linspace(0, TAU, 15)
        parts.append(move(rbox((0.012, 0.06, 0.07), 0.005, BRASS, METAL, 0), (sx * (CW / 2 + 0.005), 0.175, 0)))
        parts.append(tube(np.stack([np.full(15, sx * (CW / 2 + 0.018)), 0.135 + 0.044 * np.cos(a), 0.044 * np.sin(a)], 1), 0.0075, BRASS, METAL, 6, cap=False))
    for y in (0.012, CH - 0.006):
        parts.append(move(rbox((CW + 0.012, 0.026, 0.010), 0.004, BRASS, METAL, 1), (0, y, CD / 2 + 0.003)))
    parts.append(move(rbox((0.088, 0.10, 0.018), 0.008, (0.72, 0.56, 0.32), METAL, 1), (0, CH - 0.065, CD / 2 + 0.008)))
    parts.append(move(rbox((0.014, 0.034, 0.006), 0.002, (0.05, 0.04, 0.03), CLOTH, 0), (0, CH - 0.074, CD / 2 + 0.017)))
    parts += studs([(sx * 0.032, y, CD / 2 + 0.017) for sx in (-1, 1) for y in (CH - 0.028, CH - 0.102)], 0.007, BRASS)
    return join(parts)


def chest_lid():
    """Hinged at the origin along its back edge; the lid lies over +z when shut."""
    r = np.random.default_rng(5)
    parts, staves, rise = [], 7, 0.135
    R = ((CD / 2) ** 2 + rise ** 2) / (2 * rise)
    A = np.arcsin(min(CD / 2 / R, 1))
    arc = lambda a, k=0.0: np.array([0, rise - R + (R + k) * np.cos(a), CD / 2 + (R + k) * np.sin(a)])
    for i in range(staves):
        a = -A + (i + 0.5) / staves * 2 * A
        w = 2 * R * np.sin(A / staves) + 0.003
        col = np.array([0.50, 0.30, 0.16]) * r.uniform(0.78, 1.16)
        parts.append(move(rbox((CW - 0.006, 0.030, w), 0.007, col, WOOD, 1), arc(a, -0.013), rot('x', np.degrees(a))))
    a = np.linspace(-A, A, 9)
    for sx in (-1, 1):
        end = np.array([[sx * (CW / 2 - 0.02), 0, CD / 2]] + [arc(q, -0.02) * [0, 1, 1] + [sx * (CW / 2 - 0.02), 0, 0] for q in a])
        f = np.array([[0, k, k + 1] if sx < 0 else [0, k + 1, k] for k in range(1, 9)])
        both = np.vstack([f, f[:, [0, 2, 1]] + len(end)])
        parts.append(mesh(np.vstack([end, end - [sx * 0.018, 0, 0]]), both, (0.42, 0.25, 0.14), WOOD))
    for x, w in ((-0.205, 0.052), (0.205, 0.052), (-CW / 2 + 0.018, 0.04), (CW / 2 - 0.018, 0.04)):
        for i in range(8):
            q = -A + (i + 0.5) / 8 * 2 * A
            parts.append(move(rbox((w, 0.011, 2 * R * np.sin(A / 8) + 0.006), 0.004, BRASS, METAL, 0), arc(q, 0.006) + [x, 0, 0], rot('x', np.degrees(q))))
        for q in np.linspace(-A * 0.86, A * 0.86, 5):
            s = studs([(0, 0, 0)], 0.0095, BRASS, 'y')[0]
            parts.append(move(s, arc(q, 0.012) + [x, 0, 0], rot('x', np.degrees(q))))
    for z in (0.004, CD - 0.004):
        parts.append(move(rbox((CW + 0.012, 0.024, 0.012), 0.004, BRASS, METAL, 1), (0, 0.010, z)))
    parts.append(move(rbox((0.05, 0.075, 0.012), 0.005, (0.72, 0.56, 0.32), METAL, 1), (0, -0.018, CD + 0.018)))
    return join(parts)


def coin(r=0.036, seg=18, lean=False):
    if lean:                                                 # in the heap: a rim and two faces
        return lathe([(0.0005, 0.0040), (r * 0.80, 0.0036), (r * 0.90, 0.0060), (r, 0.0036), (r, -0.0036), (r * 0.90, -0.0060), (0.0005, -0.0040)], GOLD, METAL, seg)
    q = lathe([(0.0005, 0.0040), (r * 0.42, 0.0052), (r * 0.60, 0.0036), (r * 0.80, 0.0036), (r * 0.86, 0.0060), (r * 0.96, 0.0060), (r, 0.0040),
               (r, -0.0040), (r * 0.96, -0.0060), (r * 0.86, -0.0060), (r * 0.80, -0.0036), (0.0005, -0.0036)], GOLD, METAL, seg)
    return q


def hoard():
    r = np.random.default_rng(9)
    parts = []
    for k in range(84):
        x, z = r.uniform(-1, 1) * (CW / 2 - 0.075), r.uniform(-1, 1) * (CD / 2 - 0.07)
        dome = 0.075 * (1 - (x / (CW / 2)) ** 2) * (1 - (z / (CD / 2)) ** 2)
        y = CH - 0.075 + dome + r.uniform(-0.016, 0.012)
        tilt = rot('y', r.uniform(0, 360)) @ rot('x', r.normal(0, 26)) @ rot('z', r.normal(0, 22))
        c = coin(r.uniform(0.030, 0.040), 11, lean=True)
        c['c'] *= r.uniform(0.82, 1.05)
        parts.append(move(c, (x, y, z), tilt))
    for col, x, z in (((0.75, 0.05, 0.10), -0.13, 0.09), ((0.05, 0.55, 0.32), 0.10, 0.10), ((0.12, 0.25, 0.80), 0.18, -0.02), ((0.72, 0.06, 0.12), -0.02, 0.02)):
        g = lathe([(0.0005, -0.018), (0.020, 0.004), (0.014, 0.014), (0.0005, 0.015)], col, GLASS, 7)
        parts.append(move(g, (x, CH - 0.012, z), rot('z', r.uniform(-40, 40)) @ rot('x', r.uniform(-20, 40))))
    a = np.linspace(0, 1, 26)
    for x, y, z in np.stack([-0.20 + 0.26 * a, CH - 0.022 + 0.03 * np.sin(a * 5) * (1 - a), 0.11 + 0.035 * np.sin(a * 9)], 1):
        parts.append(move(lathe([(0.0005, -0.0095), (0.0082, -0.0048), (0.0095, 0), (0.0082, 0.0048), (0.0005, 0.0095)], (0.95, 0.92, 0.86), GLOSS, 7), (x, y, z)))
    cup = lathe([(0.034, 0), (0.030, 0.006), (0.009, 0.012), (0.007, 0.045), (0.012, 0.052), (0.034, 0.075), (0.040, 0.115), (0.037, 0.115), (0.030, 0.078), (0.0005, 0.060)], GOLD, METAL, 16)
    parts.append(move(cup, (-0.19, CH - 0.055, -0.05), rot('z', 24) @ rot('x', 10)))
    return join(parts)


# ---- its keeper ---------------------------------------------------------------

def octopus():
    """The head and mantle. Its arms are bent live (design/ocean/scene/keeper.ts). Origin where the arms meet; it looks along -x and towards the reader."""
    def d(p):
        sac = ell(p, (0.055, 0.155, 0), (0.088, 0.105, 0.080))
        head = ell(p, (-0.012, 0.055, 0), (0.062, 0.058, 0.062))
        v = smin(sac, head, 0.05)
        for s in (1, -1):
            v = smin(v, ell(p, (-0.040, 0.092, s * 0.047), (0.027, 0.026, 0.024)), 0.022)
        v = smin(v, ell(p, (0, 0.012, 0), (0.060, 0.030, 0.060)), 0.03)
        return v - 0.0035 * noise(p, 42, 4) - 0.004 * noise(p, 21, 6)
    q = solid(d, (-0.13, -0.04, -0.13), (0.18, 0.29, 0.13), 0.0095, (0.80, 0.33, 0.20), SKIN, 2600)

    def skin(p, c):
        k = np.clip(fbm(p, 16, 3, 2) * 1.5 + 0.45, 0, 1)[:, None]
        pale = np.clip(-(p[:, 1:2] - 0.05) * 11, 0, 1)
        c = np.array([0.52, 0.07, 0.10]) * (1 - k) + np.array([0.90, 0.30, 0.20]) * k
        return c * (1 - pale * 0.6) + np.array([0.98, 0.80, 0.66]) * pale * 0.6
    parts = [paint(q, skin)]
    for s in (1, -1):
        e = solid(lambda p: np.linalg.norm(p, axis=-1) - 0.0175, (-.03,) * 3, (.03,) * 3, 0.005, (0.95, 0.78, 0.36), GLOSS, 260)
        e['c'][(np.abs(e['p'][:, 1] + 0.001) < 0.0052) & (e['p'][:, 2] * s > 0)] = (0.02, 0.02, 0.02)
        parts.append(move(e, (-0.047, 0.097, s * 0.058), rot('y', s * 24)))
    return join(parts)


# ---- the diver ------------------------------------------------------------------

def diver():
    """Prone, swimming towards -x, back up. In metres. `s` runs 0 at the hip to 1 at the fin's tip, for the kick."""
    B = 0.0125
    ORANGE, NAVY, BLACK = np.array([0.93, 0.36, 0.10]), np.array([0.10, 0.13, 0.19]), np.array([0.055, 0.06, 0.07])
    SH, EL, HA = (-0.45, 0.0, 0.185), (-0.71, -0.165, 0.245), (-1.03, -0.185, 0.175)
    SF, EF, HF = (-0.45, 0.0, -0.185), (-0.68, -0.17, -0.24), (-0.95, -0.12, -0.17)

    def torso(p):
        q = p * np.array([1, 1.12, 0.86])
        v = cone(q, (-0.42, 0.005, 0), (-0.12, 0.005, 0), 0.160, 0.128)
        v = smin(v, cone(q, (-0.12, 0.005, 0), (0.08, -0.01, 0), 0.128, 0.138), 0.06)
        v = smin(v, cone(p, (-0.50, 0.03, 0), (-0.72, 0.075, 0), 0.075, 0.062), 0.07)
        for s in (1, -1):
            v = smin(v, np.linalg.norm(p - np.array([-0.44, 0.005, s * 0.165]), axis=-1) - 0.082, 0.06)
        return v

    def arms(p):
        v = 9
        for a, e, h in ((SH, EL, HA), (SF, EF, HF)):
            arm = smin(cone(p, a, e, 0.066, 0.050), cone(p, e, h, 0.050, 0.034), 0.02)
            v = np.minimum(v, arm)
        return v

    def legs(p):
        v = 9
        for s in (1, -1):
            leg = cone(p, (0.08, -0.02, s * 0.088), (0.50, -0.045, s * 0.098), 0.092, 0.062)
            calf = cone(p, (0.50, -0.045, s * 0.098), (0.94, -0.02, s * 0.098), 0.060, 0.040)
            calf = smin(calf, ell(p, (0.64, -0.055, s * 0.098), (0.15, 0.058, 0.055)), 0.03)
            v = np.minimum(v, smin(leg, calf, 0.03))
        return v

    def folds(p):
        near = lambda c, r: np.exp(-(((p - np.asarray(c)) ** 2).sum(-1)) / r ** 2)
        k = sum(near(c, 0.11) for c in ((*SH,), (*EL,), (*SF,), (*EF,), (0.10, -0.02, .09), (0.10, -0.02, -.09), (0.50, -.045, .098), (0.50, -.045, -.098), (-0.1, 0, 0.12)))
        return 0.0065 * k * np.sin(p[..., 0] * 95 + 9 * noise(p, 7, 3)) + 0.002 * noise(p, 26, 8)

    suit = solid(lambda p: smin(smin(torso(p), arms(p), 0.035), legs(p), 0.045) + folds(p), (-1.10, -0.28, -0.34), (1.02, 0.24, 0.34), B, ORANGE, CLOTH, 8600)

    def dress(p, c):
        x, y, z = p.T
        leg, arm = x > 0.12, (arms(p) < 0.02) & (torso(p) > 0.02)
        navy = np.where(leg, (y < -0.045 + 0.02 * np.sin(x * 5)) | (x > 0.60), np.where(arm, y < np.interp(x, [-1.03, -0.71, -0.45], [-0.18, -0.165, -0.02]), y < -0.035))
        c = np.where(navy[:, None], NAVY, ORANGE)
        for a, b in ((0.47, 0.53),):                       # knee pads
            c = np.where(((x > a - .03) & (x < b + .03) & (y < -0.06))[:, None], BLACK, c)
        glove = (np.linalg.norm(p - np.array(HA), axis=1) < 0.10) | (np.linalg.norm(p - np.array(HF), axis=1) < 0.10)
        return np.where((glove | ((x < -0.66) & (y > 0.0)))[:, None], BLACK * 1.25, c)
    parts = [paint(suit, dress)]

    hood = solid(lambda p: smin(ell(p, (-0.80, 0.115, 0), (0.112, 0.108, 0.090)), cone(p, (-0.70, 0.08, 0), (-0.62, 0.055, 0), 0.070, 0.076), 0.04), (-0.96, -0.05, -0.13), (-0.56, 0.26, 0.13), B, BLACK * 1.2, CLOTH, 900)
    parts.append(hood)
    face = solid(lambda p: ell(p, (-0.868, 0.082, 0), (0.070, 0.086, 0.079)), (-0.95, -0.01, -0.09), (-0.79, 0.18, 0.09), B, (0.82, 0.58, 0.45), SKIN, 300)
    parts.append(face)
    # Mask: a soft skirt, a hard frame, one pane.
    tilt = rot('z', 14)
    at = np.array([-0.925, 0.125, 0])
    frame = solid(lambda p: smax(box(p, at, (0.040, 0.058, 0.092), 0.028, tilt), -box(p, at + [-0.036, -0.004, 0], (0.030, 0.042, 0.076), 0.018, tilt), 0.006), (-1.0, 0.04, -0.12), (-0.85, 0.21, 0.12), 0.0085, (0.96, 0.62, 0.08), GLOSS, 900)
    parts.append(frame)
    parts.append(move(rbox((0.008, 0.084, 0.152), 0.004, (0.50, 0.80, 0.90), GLASS, 2), at + [-0.014, -0.003, 0], tilt))
    a = np.linspace(0.55, TAU - 0.55, 26)
    parts.append(tube(np.stack([-0.80 - 0.126 * np.cos(a), 0.135 - 0.02 * np.cos(a), 0.103 * np.sin(a)], 1), 0.011, BLACK, GLOSS, 6, flat=0.5))
    # Regulator, hoses, exhaust tees.
    reg = move(lathe([(0.0005, 0.026), (0.030, 0.024), (0.042, 0.012), (0.043, -0.012), (0.026, -0.022), (0.0005, -0.024)], BLACK * 1.4, GLOSS, 16), (-0.945, 0.032, 0), rot('z', 76))
    parts += [reg, move(rbox((0.03, 0.02, 0.09), 0.008, BLACK, GLOSS, 0), (-0.925, 0.012, 0))]
    def hose(pts, r=0.0105, col=BLACK):
        pts = np.array(pts, float)
        t = np.linspace(0, len(pts) - 1, 22)
        k = np.clip(np.floor(t).astype(int), 0, len(pts) - 2)
        u = (t - k)[:, None]
        g = lambda i: pts[np.clip(i, 0, len(pts) - 1)]
        path = 0.5 * (2 * g(k) + (g(k + 1) - g(k - 1)) * u + (2 * g(k - 1) - 5 * g(k) + 4 * g(k + 1) - g(k + 2)) * u ** 2 + (3 * g(k) - g(k - 1) - 3 * g(k + 1) + g(k + 2)) * u ** 3)
        parts.append(tube(path, r, col, GLOSS, 6))
    hose([(-0.60, 0.225, 0.03), (-0.66, 0.24, 0.13), (-0.80, 0.13, 0.175), (-0.92, 0.04, 0.09), (-0.945, 0.03, 0.03)])
    hose([(-0.60, 0.215, 0.05), (-0.55, 0.16, 0.20), (-0.36, 0.02, 0.225), (-0.16, -0.09, 0.20)])
    hose([(-0.60, 0.215, -0.04), (-0.62, 0.20, -0.17), (-0.44, 0.06, -0.24), (-0.30, -0.08, -0.17)])
    parts.append(move(lathe([(0.0005, 0.018), (0.036, 0.014), (0.040, 0), (0.036, -0.014), (0.0005, -0.016)], BLACK * 1.2, GLOSS, 14), (-0.13, -0.10, 0.20), rot('x', 70)))
    # The cylinder, its boot, bands and valve; and the jacket it is strapped to.
    TY, r = 0.232, 0.090
    prof = [(0.0005, 0.0), (0.05, 0.005), (0.082, 0.026), (r, 0.055), (r, 0.40), (r, 0.52), (0.080, 0.575), (0.052, 0.606), (0.028, 0.618), (0.024, 0.640), (0.0005, 0.642)]
    tank = lathe(prof, (0.97, 0.74, 0.08), GLOSS, 22)
    tank['c'][np.repeat([p[1] < 0.10 for p in prof], 22)] = BLACK
    lay = rot('z', 90)
    parts.append(move(tank, (0.10, TY - 0.004, 0), lay))
    for x in (-0.34, -0.08):
        a = np.linspace(0, TAU, 25)
        parts.append(tube(np.stack([np.full(25, x), TY + (r + 0.004) * np.cos(a), (r + 0.004) * np.sin(a)], 1), 0.019, BLACK, CLOTH, 6, flat=0.25, cap=False))
    parts.append(move(rbox((0.055, 0.055, 0.065), 0.014, (0.62, 0.65, 0.68), METAL, 0), (-0.565, TY, 0)))
    parts.append(move(lathe([(0.0005, 0.02), (0.022, 0.018), (0.024, -0.018), (0.0005, -0.02)], BLACK * 1.5, GLOSS, 10), (-0.565, TY, -0.055), rot('x', 90)))
    parts.append(move(lathe([(0.0005, 0.028), (0.026, 0.024), (0.028, -0.024), (0.0005, -0.028)], (0.62, 0.65, 0.68), METAL, 12), (-0.605, TY - 0.004, 0.012), rot('z', 90)))
    def vest(p):
        v = smax(torso(p) - 0.024, box(p, (-0.27, 0.02, 0), (0.235, 0.20, 0.30), 0.03), 0.02)
        v = smin(v, smax(box(p, (-0.27, 0.135, 0), (0.23, 0.036, 0.135), 0.034), -box(p, (-0.2, TY, 0), (0.6, r + .003, r + .003), 0.08), 0.01), 0.03)
        return v - 0.004 * noise(p, 14, 12)
    v = solid(vest, (-0.56, -0.20, -0.30), (0.02, 0.24, 0.30), B, BLACK * 1.3, CLOTH, 2200)
    parts.append(v)
    a = np.linspace(0, TAU, 27)
    parts.append(tube(np.stack([np.full(27, 0.055), -0.005 + 0.137 * np.cos(a), 0.172 * np.sin(a)], 1), 0.025, BLACK, CLOTH, 6, flat=0.35, cap=False))
    for z in (0.09, 0.15, -0.09, -0.15):
        parts.append(move(rbox((0.062, 0.030, 0.045), 0.010, (0.95, 0.72, 0.10), GLOSS, 0), (0.055, -0.135 + abs(z) * 0.32, z)))
    # Torch in the far hand; the near one is left empty, for the trade.
    way = rot('z', -6)
    parts.append(move(lathe([(0.0005, 0.0), (0.017, 0.002), (0.018, 0.11), (0.026, 0.13), (0.030, 0.165), (0.026, 0.168), (0.0005, 0.160)], BLACK * 1.6, GLOSS, 14), (HF[0] + 0.05, HF[1] + 0.012, HF[2]), way @ rot('z', 90)))
    parts.append(move(lathe([(0.0005, 0.0), (0.024, 0.0), (0.0005, 0.002)], (1, 0.97, 0.85), GLASS, 14), (HF[0] - 0.115, HF[1] + 0.029, HF[2]), way @ rot('z', 90)))
    for h, s in ((HA, 1), (HF, -1)):                         # fingers
        for k in range(4):
            y = 0.024 - k * 0.016
            parts.append(tube([(h[0] + 0.01, h[1] + y, h[2]), (h[0] - 0.045, h[1] + y + 0.004, h[2] + 0.018 * s), (h[0] - 0.075, h[1] + y - (0.012 if s > 0 else 0.0), h[2] - 0.004 * s)], [0.0125, 0.011, 0.009], BLACK * 1.35, CLOTH, 6))
        parts.append(tube([(h[0] + 0.02, h[1] + 0.02, h[2]), (h[0] - 0.02, h[1] + 0.045, h[2] - 0.02 * s), (h[0] - 0.05, h[1] + 0.036, h[2] - 0.016 * s)], [0.014, 0.012, 0.009], BLACK * 1.35, CLOTH, 6))
    # Fins: a pocket, two stiff rails, a blade that thins and splays.
    AQ = np.array([0.06, 0.42, 0.55])
    for s in (1, -1):
        z = s * 0.098
        parts.append(solid(lambda p: smax(ell(p, (1.02, -0.022, z), (0.135, 0.050, 0.058)), 0.90 - p[..., 0], 0.01), (0.88, -0.09, z - 0.08), (1.17, 0.05, z + 0.08), B, BLACK * 1.4, GLOSS, 420))
        n, m = 14, 9
        u, w = np.meshgrid(np.linspace(0, 1, n), np.linspace(-1, 1, m), indexing='ij')
        half = 0.050 + 0.062 * u ** 0.8
        th = 0.010 * (1 - 0.75 * u) * (1 + 0.5 * np.cos(w * TAU * 1.5))
        end = 0.52 * u - 0.05 * u * w ** 2 + 0.03 * u * np.cos(w * np.pi) 
        top = np.stack([1.10 + end, -0.022 + th - 0.02 * u ** 2, z + s * 0.012 * u + half * w], -1).reshape(-1, 3)
        bot = top - np.stack([0 * th, 2 * th, 0 * th], -1).reshape(-1, 3)
        f = grid_faces(n, m)
        rim = [i * m for i in range(n)] + [(n - 1) * m + j for j in range(1, m)] + [i * m + m - 1 for i in range(n - 2, -1, -1)]
        N = n * m
        side = [t for i, j in zip(rim[:-1], rim[1:]) for t in ((i, j, j + N), (i, j + N, i + N))]
        blade = mesh(np.vstack([top, bot]), np.vstack([f[:, [0, 2, 1]], f + N, np.array(side)]), AQ, GLOSS)
        rib = np.tile((np.abs(np.cos(w * np.pi * 1.5)) > 0.93).reshape(-1), 2)
        blade['c'] = np.where(rib[:, None], AQ * 0.55, AQ * (0.75 + 0.5 * np.tile(u.reshape(-1), 2)[:, None]))
        parts.append(blade)
        for w0 in (-1, 1):
            t = np.linspace(0, 1, 9)
            parts.append(tube(np.stack([0.98 + 0.60 * t, -0.022 - 0.02 * t ** 2, z + s * 0.012 * t + w0 * (0.048 + 0.066 * t ** 0.8)], 1), np.linspace(0.013, 0.006, 9), BLACK * 1.4, GLOSS, 6))
    q = join(parts)
    q['s'] = np.clip((q['p'][:, 0] - 0.10) / 1.52, 0, 1)
    return q


# ---- a reef fish ----------------------------------------------------------------

def fish():
    """Facing -x, a unit long. Its swimming is a wave along it in the shader."""
    n, m = 20, 12
    t = np.linspace(0, 1, n)
    tall = 0.185 * np.sin(np.pi * t ** 0.72) ** 0.82 * (1 - 0.25 * t) + 0.028 * t + 0.002
    wide = tall * (0.46 - 0.18 * t)
    a = np.arange(m) / m * TAU
    p = np.stack([np.repeat(t * 0.80 - 0.45, m), np.outer(tall, np.cos(a)).reshape(-1), np.outer(wide, np.sin(a)).reshape(-1)], 1)
    body = mesh(p, grid_faces(n, m, wrap=True), (0.5, 0.6, 0.7), GLOSS)
    if np.einsum('ij,ij->i', body['n'], p * [0, 1, 1]).mean() < 0:
        body['f'], body['n'] = body['f'][:, [0, 2, 1]], -body['n']

    def coat(p, c):
        k = p[:, 1] / 0.18
        back, belly, stripe = np.array([0.10, 0.27, 0.52]), np.array([0.86, 0.91, 0.94]), np.array([1.0, 0.80, 0.16])
        w = np.clip(k * 1.6 + 0.45, 0, 1)[:, None]
        c = belly * (1 - w) + back * w
        on_stripe = np.exp(-((k - 0.18 - 0.2 * p[:, 0]) / 0.17) ** 2)[:, None]
        return c * (1 - on_stripe) + stripe * on_stripe
    parts = [paint(body, coat)]
    for s in (1, -1):
        parts.append(move(lathe([(0.0005, 0.008), (0.012, 0.007), (0.024, 0.002), (0.026, -0.004)], (0.92, 0.90, 0.75), GLOSS, 9), (-0.355, 0.035, s * 0.043), rot('x', s * 90) @ rot('z', 0)))
        parts.append(move(lathe([(0.0005, 0.011), (0.011, 0.009), (0.014, 0.004)], (0.02, 0.02, 0.03), GLOSS, 8), (-0.357, 0.035, s * 0.044), rot('x', s * 90)))

    def fin(outline, base, color):
        o = np.array(outline, float)
        f = np.array([[0, i, i + 1] for i in range(1, len(o) - 1)])
        k = len(o)
        p = np.vstack([np.c_[o, np.full(k, 0.003)], np.c_[o, np.full(k, -0.003)]])
        q = mesh(p, np.vstack([f, f[:, [0, 2, 1]] + k]), color, GLOSS)
        q['c'] = q['c'] * np.r_[np.linspace(.75, 1.1, k), np.linspace(.75, 1.1, k)][:, None]
        return move(q, base)
    Y = (0.98, 0.78, 0.18)
    parts.append(fin([(0, 0), (0.10, 0.10), (0.25, 0.20), (0.19, 0.05), (0.16, 0.0), (0.19, -0.05), (0.25, -0.20), (0.10, -0.10)], (0.31, 0, 0), Y))
    parts.append(fin([(0.10, 0), (-0.13, 0.0), (-0.06, 0.07), (0.05, 0.085), (0.18, 0.06), (0.27, 0.035), (0.27, 0.0)], (-0.05, 0.155, 0), (0.16, 0.38, 0.62)))
    parts.append(fin([(0.06, 0), (0.0, -0.055), (0.13, -0.05), (0.17, 0.0)], (0.08, -0.125, 0), (0.80, 0.86, 0.88)))
    for s in (1, -1):
        parts.append(move(fin([(0, 0), (0.06, 0.035), (0.13, 0.0), (0.11, -0.05), (0.03, -0.035)], (0, 0, 0), Y), (-0.20, -0.02, s * 0.066), rot('y', -s * 34)))
    q = join(parts)
    q['s'] = np.clip((q['p'][:, 0] + 0.45) / 1.0, 0, 1)
    return q


# ---- the scene, and its light -----------------------------------------------------

def layout():
    put = []

    def add(q, x, z, sink=0.02, R=None, scale=1.0):
        put.append(move(q, on(x, z, sink), R, scale))
    w = move(wreck(), (0, 0, 0), rot('y', 14) @ rot('x', 24) @ rot('z', 5), 0.86)
    put.append(move(w, on(-1.55, -2.0, 0.24)))
    for i, (x, z, size, sq) in enumerate((
            (-0.95, 0.10, 0.20, (1, .6, .9)), (-0.68, -0.25, 0.30, (1, .6, .8)), (-0.28, 0.05, 0.13, (1, .6, 1)), (1.12, -0.05, 0.26, (1.2, .55, .9)),
            (1.62, -0.45, 0.38, (1, .7, .9)), (-2.05, 0.35, 0.24, (1, .6, .9)), (2.35, 0.1, 0.30, (1, .6, 1)), (0.1, -3.4, 0.8, (1.3, .6, 1)), (2.2, -3.9, 1.25, (1.1, .8, 1)),
            (3.6, -0.9, 0.62, (1.1, .8, 1)), (4.5, -0.2, 0.34, (1, .6, 1)), (-3.3, 0.0, 0.30, (1, .6, 1)), (-4.4, -0.9, 0.70, (1.2, .8, 1)), (-5.4, 0.1, 0.36, (1, .6, 1)), (5.6, -1.6, 0.95, (1, .9, 1)), (-6.0, -2.6, 1.2, (1.2, .8, 1)), (6.3, 0.2, 0.3, (1, .6, 1)))):
        add(rock(size, i + 2, 900 if abs(x) < 2.4 else 500, sq), x, z, size * 0.18, rot('y', i * 67))
    FAN, FAN2, PINK = (0.74, 0.30, 0.16), (0.56, 0.24, 0.46), (0.76, 0.42, 0.50)
    add(sea_fan(0.74, 4, FAN), -0.78, 0.02, 0.0, rot('y', 16))
    add(sea_fan(0.50, 9, FAN2), 1.72, -0.12, -0.10, rot('y', -26))
    add(sea_fan(0.72, 15, FAN2), 3.55, -0.35, -0.2, rot('y', 12))
    add(sea_fan(0.66, 21, FAN), -4.1, -0.35, -0.2, rot('y', -14))
    add(staghorn(0.98, 3, (0.66, 0.46, 0.38), (0.92, 0.86, 0.80)), 1.32, 0.28, 0.0)
    add(staghorn(0.72, 8, (0.50, 0.46, 0.58), (0.86, 0.86, 0.92)), -1.42, 0.28, 0.0)
    add(staghorn(1.1, 13, PINK, (1.0, 0.92, 0.92)), 3.0, 0.2, 0.0)
    add(staghorn(1.0, 17, (0.66, 0.46, 0.38), (0.92, 0.86, 0.80)), -3.0, 0.35, 0.0)
    add(brain(0.23, 2, (0.58, 0.56, 0.34)), -0.46, 0.60, 0.03)
    add(brain(0.13, 5, (0.62, 0.42, 0.40)), 0.88, 0.80, 0.03)
    add(brain(0.32, 7, (0.52, 0.56, 0.36)), 4.0, 0.35, 0.05)
    add(brain(0.28, 9, (0.62, 0.42, 0.40)), -3.75, 0.45, 0.05)
    add(sponge(0.42, 3, (0.66, 0.50, 0.24)), 1.82, 0.35, 0.02)
    add(sponge(0.38, 6, (0.50, 0.36, 0.54)), -0.42, -0.35, -0.08)
    add(sponge(0.46, 8, (0.66, 0.50, 0.24)), -2.55, -0.2, 0.02)
    add(anemone(0.42, 2, (0.55, 0.42, 0.44), (0.95, 0.66, 0.86)), 0.98, 0.42, -0.02)
    add(anemone(0.36, 4, (0.42, 0.50, 0.34), (0.82, 0.95, 0.62)), -1.08, 0.50, -0.02)
    KELP = (0.40, 0.36, 0.14)
    for i, (x, z, h) in enumerate(((-1.78, 0.45, 0.95), (-1.94, 0.1, 1.15), (1.98, 0.5, 0.9), (1.05, -0.6, 0.85), (2.2, -0.4, 1.2), (-0.35, -1.0, 0.9), (-2.7, 0.3, 1.1), (2.75, -0.3, 1.0), (4.9, 0.2, 1.2), (-4.9, 0.3, 1.2), (3.3, 0.55, 0.8), (-5.8, -.2, 1.3), (5.9, -.4, 1.3))):
        add(kelp(h, i + 30, KELP), x, z, 0.02)
    for i in range(16):                                       # rubble round the reef
        x, z = rng.uniform(-3.4, 3.4), rng.uniform(-0.4, 1.0)
        if abs(x - 0.34) < 0.5 and z > -0.1:
            continue
        add(rock(rng.uniform(0.025, 0.06), 40 + i, 120), x, z, 0.012, rot('y', rng.uniform(0, 360)))
    return put


def light(target, blockers, rays=72, reach=1.6, chunk=400000):
    """How much open water each point sees, and how much of the sun."""
    scene = RayMeshIntersector(trimesh.Trimesh(blockers['p'], blockers['f'], process=False))
    p, n = target['p'], target['n']
    k = (np.arange(rays) + 0.5) / rays
    phi = np.arange(rays) * 2.399963
    local = np.stack([np.sqrt(k) * np.cos(phi), np.sqrt(k) * np.sin(phi), np.sqrt(1 - k)], -1)
    up = np.where(np.abs(n[:, 1:2]) < 0.9, [[0, 1, 0]], [[1, 0, 0]])
    u = np.cross(up, n)
    u /= np.maximum(np.linalg.norm(u, axis=1, keepdims=True), 1e-9)
    v = np.cross(n, u)
    start = p + n * 0.006
    seen = np.zeros(len(p))
    for w in local:
        d = u * w[0] + v * w[1] + n * w[2]
        hit = scene.intersects_first(start, d)
        blocked = hit >= 0
        if blocked.any():
            tri = blockers['p'][blockers['f'][hit[blocked]]].mean(1)
            far = np.linalg.norm(tri - start[blocked], axis=1)
            seen[blocked] += np.clip(far / reach, 0, 1) ** 0.6
        seen[~blocked] += 1
    sun = np.zeros(len(p))
    wob = np.random.default_rng(1).normal(0, 0.06, (10, 3))
    for w in wob:
        d = SUN + w
        sun += ~scene.intersects_any(start, np.broadcast_to(d / np.linalg.norm(d), p.shape))
    return seen / rays, sun / len(wob)


def main(out):
    bed, things = seabed(), layout()
    # What only a wide screen can see is a file of its own.
    middle = [abs(q['p'][:, 0].mean()) < 2.65 for q in things]
    reef, wings = join([q for q, k in zip(things, middle) if k]), join([q for q, k in zip(things, middle) if not k])
    R = rot('y', -16) @ rot('z', -5) @ rot('x', 5)
    box_, lid, gold = chest_box(), chest_lid(), hoard()
    place = lambda q: move(q, np.array(CHEST_AT) - [0, 0.06, 0], R)
    lid_shut = move(lid, (0, CH, -CD / 2))
    world = join([bed, reef, wings, place(box_)])
    named = {}
    ao, sun = light(bed, world)
    bed['ao'], bed['sun'] = ao, sun
    reef['ao'], reef['sun'] = light(reef, world)
    wings['ao'], wings['sun'] = light(wings, world)
    inside = join([box_, gold])
    box_['ao'], box_['sun'] = light(box_, join([box_, move(bed, -np.array(CHEST_AT) + [0, 0.06, 0]), gold]), reach=0.5)
    gold['ao'], gold['sun'] = light(gold, inside, reach=0.25)
    lid['ao'], lid['sun'] = light(lid, lid, reach=0.4)
    man, octo, fsh, con = diver(), octopus(), fish(), coin()
    man['ao'], man['sun'] = light(man, man, reach=0.6)
    octo['ao'], octo['sun'] = light(octo, octo, reach=0.15)
    for q in (fsh, con):
        q['ao'], q['sun'] = np.ones(len(q['p'])), np.ones(len(q['p']))
    named = dict(bed=bed, reef=reef, chest=box_, hoard=gold, lid=lid, diver=man, keeper=octo, fish=fsh, coin=con, wings=wings)
    head, blob = [], b''
    for name, q in named.items():
        lo, hi = q['p'].min(0), q['p'].max(0)
        span = float((hi - lo).max())
        # No finer than can be seen: fewer distinct numbers pack much smaller.
        fine = 1 if name in ('diver', 'keeper') else 4
        pos = (np.round((q['p'] - lo) / span * 65535 / fine) * fine).clip(0, 65535).astype('<u2')
        word = (q['m'] + ((np.round(q['sun'] * 10) * 25.5).astype(int) << 8)).astype('<u2')
        nor = (np.round(np.c_[q['n'], q['s']] * 31) * 4).clip(-127, 127).astype('i1')
        col = (np.round(np.clip(np.c_[q['c'], q['ao']], 0, 1) * 51) * 5).astype('u1')
        vtx = np.empty(len(pos), dtype=[('p', '<u2', 3), ('m', '<u2'), ('n', 'i1', 4), ('c', 'u1', 4)])
        vtx['p'], vtx['m'], vtx['n'], vtx['c'] = pos, word, nor, col
        idx = q['f'].astype('<u4').reshape(-1)
        head.append(dict(name=name, vertices=len(pos), indices=len(idx), lo=[round(float(v), 5) for v in lo], span=round(span, 5)))
        blob += vtx.tobytes() + idx.tobytes()
        print(f"{name:7} {len(pos):6} points {len(idx) // 3:6} triangles")
    h = json.dumps(head).encode()
    open(out, 'wb').write(struct.pack('<I', len(h)) + h + blob)


if __name__ == '__main__':
    main(sys.argv[1])
