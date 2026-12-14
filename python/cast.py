#!/usr/bin/env python3
"""
MicroMotion cast detector (classical computer vision only, no AI models).

Finds every cartoon character in a clip and groups the sightings into identities:
  1. sample frames across the whole clip (and every cut)
  2. face candidates = skin-coloured blobs that contain eye/mouth holes (hands, hoodies, walls have none)
  3. identity descriptor per sighting: face colour (Lab) + hair/headscarf colour above + clothes colour below
  4. agglomerative clustering over the whole clip -> one cluster per character
  5. GrabCut cut-out of the clearest sighting of each character

usage: cast.py VIDEO OUTDIR [--step 0.4] [--ffmpeg PATH]
prints one JSON document on stdout.
"""
import argparse, json, os, subprocess, sys
import numpy as np
import cv2
from sklearn.cluster import AgglomerativeClustering

W = 540  # working width


def read_frames(video, step, ffmpeg):
    cmd = [ffmpeg, '-v', 'error', '-i', video, '-vf', f'fps={1/step:.4f},scale={W}:-2', '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-']
    # need the height: probe via a tiny first call
    p = subprocess.run([ffmpeg, '-i', video], stderr=subprocess.PIPE, text=True)
    import re
    m = re.search(r'Stream.*Video.* (\d{2,5})x(\d{2,5})', p.stderr)
    ow, oh = int(m.group(1)), int(m.group(2))
    h = int(round(W * oh / ow / 2) * 2)
    raw = subprocess.run(cmd, stdout=subprocess.PIPE).stdout
    n = len(raw) // (W * h * 3)
    return [np.frombuffer(raw, np.uint8, W * h * 3, i * W * h * 3).reshape(h, W, 3) for i in range(n)]


def skin_mask(bgr):
    ycc = cv2.cvtColor(bgr, cv2.COLOR_BGR2YCrCb)
    hsv = cv2.cvtColor(bgr, cv2.COLOR_BGR2HSV)
    cr, cb = ycc[..., 1], ycc[..., 2]
    h, s, v = hsv[..., 0], hsv[..., 1], hsv[..., 2]
    m = (cr > 138) & (cr < 180) & (cb > 85) & (cb < 135) & (h < 25) & (s > 35) & (s < 190) & (v > 110)
    m = m.astype(np.uint8) * 255
    return m


def faces_in(bgr):
    """face-like blobs: big, roundish skin regions with >=2 inner holes (eyes / mouth)"""
    h, w = bgr.shape[:2]
    m = skin_mask(bgr)
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    cnts, hier = cv2.findContours(m, cv2.RETR_CCOMP, cv2.CHAIN_APPROX_SIMPLE)
    out = []
    for i, c in enumerate(cnts):
        if hier[0][i][3] != -1:
            continue
        area = cv2.contourArea(c)
        x, y, bw, bh = cv2.boundingRect(c)
        if area < 0.0030 * w * h or bw < 32 or bh < 36:
            continue
        ar = bw / bh
        if not 0.55 < ar < 1.5:
            continue
        solidity = area / max(1.0, cv2.contourArea(cv2.convexHull(c)))
        if solidity < 0.72:
            continue
        holes = 0
        j = hier[0][i][2]
        while j != -1:
            ha = cv2.contourArea(cnts[j])
            if ha > 0.003 * area:
                holes += 1
            j = hier[0][j][0]
        # eyes inside the face: dark pixels in the upper-middle band
        roi = bgr[y:y + bh, x:x + bw]
        gray = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY)
        band = gray[int(bh * .25):int(bh * .62), int(bw * .1):int(bw * .9)]
        dark = (band < 95).mean() if band.size else 0
        if holes < 2 or dark < 0.01:
            continue
        out.append(dict(box=[x, y, bw, bh], area=float(area), holes=holes))
    # merge overlapping boxes (cheek blush splits a face in two)
    out.sort(key=lambda f: -f['area'])
    keep = []
    for f in out:
        fx, fy, fw, fh = f['box']
        if any(abs((fx + fw / 2) - (k['box'][0] + k['box'][2] / 2)) < k['box'][2] * .6 and abs((fy + fh / 2) - (k['box'][1] + k['box'][3] / 2)) < k['box'][3] * .6 for k in keep):
            continue
        keep.append(f)
    return keep


def med_lab(bgr, box):
    x, y, w, h = [int(v) for v in box]
    H, Wd = bgr.shape[:2]
    x0, y0, x1, y1 = max(0, x), max(0, y), min(Wd, x + w), min(H, y + h)
    if x1 - x0 < 3 or y1 - y0 < 3:
        return None
    patch = bgr[y0:y1, x0:x1].reshape(-1, 3).astype(np.uint8)
    lab = cv2.cvtColor(patch.reshape(-1, 1, 3), cv2.COLOR_BGR2LAB).reshape(-1, 3).astype(np.float32)
    return np.median(lab, axis=0)


def descriptor(bgr, f):
    x, y, w, h = f['box']
    skin = med_lab(bgr, [x + w * .25, y + h * .45, w * .5, h * .4])  # cheeks / nose, away from hair
    above = med_lab(bgr, [x + w * .15, y - h * .12, w * .7, h * .17])  # hair / headscarf over the forehead
    side = None
    body = med_lab(bgr, [x + w * .3, y + h * 1.12, w * .4, h * .4])  # clothes under the chin
    if skin is None or body is None:
        return None
    hair = above if above is not None else skin
    if side is not None:
        hair = (hair + side) / 2
    # lighting / colour grading changes lightness and saturation but not hue: describe each zone by hue
    # direction (plus a weak chroma term) so the same character in a dim or tinted shot still matches
    return np.concatenate([zone(skin), zone(hair), zone(body)]), np.stack([skin, hair, body])


def zone(lab):
    a, b = lab[1] - 128.0, lab[2] - 128.0
    c = float(np.hypot(a, b))
    u = np.array([a, b]) / c if c > 1e-3 else np.zeros(2)
    k = min(1.0, c / 18.0)  # grey zones (white hair, dark outfits) have no reliable hue
    return np.array([u[0] * 40 * k, u[1] * 40 * k, c * 0.5, (lab[0] - 128 * 0) * 0.08])


def glasses_found(bgr, box):
    """round lens rims around both eyes (circle Hough on the eye band): irises are far smaller than lenses"""
    x, y, w, h = box
    roi = bgr[int(y + h * .15):int(y + h * .7), x:x + w]
    if roi.size == 0:
        return False
    g = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY)
    g = cv2.GaussianBlur(cv2.resize(g, (160, max(8, int(g.shape[0] * 160 / g.shape[1])))), (5, 5), 0)
    c = cv2.HoughCircles(g, cv2.HOUGH_GRADIENT, 1, minDist=50, param1=60, param2=30, minRadius=int(160 * .17), maxRadius=int(160 * .27))
    return c is not None and len(c[0]) >= 2


def bangs_found(bgr, box):
    """dark fringe inside the top of the face box (a headscarf shows a fringe under a different-coloured cloth)"""
    x, y, w, h = box
    roi = bgr[y:int(y + h * .2), int(x + w * .15):int(x + w * .85)]
    if roi.size == 0:
        return False
    return float((cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY) < 70).mean()) > 0.18


def bgr_hex(lab):
    px = cv2.cvtColor(np.uint8([[lab]]), cv2.COLOR_LAB2BGR)[0, 0]
    return '#%02x%02x%02x' % (px[2], px[1], px[0])


def cutout(bgr, f, path):
    h, w = bgr.shape[:2]
    x, y, fw, fh = f['box']
    cx = x + fw / 2
    # head + torso + legs reach: wide box under the face down to the bottom of the frame
    x0 = int(max(0, cx - fw * 2.3)); x1 = int(min(w - 1, cx + fw * 2.3))
    y0 = int(max(0, y - fh * .9)); y1 = h - 1
    mask = np.full((h, w), cv2.GC_BGD, np.uint8)
    mask[y0:y1, x0:x1] = cv2.GC_PR_BGD
    # probable body: tapered rectangle under the face
    mask[int(y - fh * .55):y1, int(max(0, cx - fw * 1.25)):int(min(w - 1, cx + fw * 1.25))] = cv2.GC_PR_FGD
    mask[int(y + fh * .1):int(y + fh * .9), int(x + fw * .1):int(x + fw * .9)] = cv2.GC_FGD
    mask[int(y + fh * 1.3):int(min(h, y + fh * 2.2)), int(cx - fw * .45):int(cx + fw * .45)] = cv2.GC_FGD
    bg = np.zeros((1, 65), np.float64); fg = np.zeros((1, 65), np.float64)
    try:
        cv2.grabCut(bgr, mask, None, bg, fg, 4, cv2.GC_INIT_WITH_MASK)
    except cv2.error:
        return None
    m = np.where((mask == cv2.GC_FGD) | (mask == cv2.GC_PR_FGD), 255, 0).astype(np.uint8)
    n, lab, stats, _ = cv2.connectedComponentsWithStats(m)
    if n <= 1:
        return None
    # keep the component that holds the face
    fl = lab[int(y + fh / 2), int(cx)]
    if fl == 0:
        fl = 1 + int(np.argmax(stats[1:, cv2.CC_STAT_AREA]))
    m = (lab == fl).astype(np.uint8) * 255
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8))
    m = cv2.GaussianBlur(m, (3, 3), 0)
    ys, xs = np.where(m > 128)
    if len(xs) < 400:
        return None
    bx0, bx1, by0, by1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    rgba = np.dstack([bgr, m])[by0:by1, bx0:bx1]
    cv2.imwrite(path, rgba)
    return [int(bx0), int(by0), int(bx1 - bx0), int(by1 - by0)]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('video'); ap.add_argument('out')
    ap.add_argument('--step', type=float, default=0.4)
    ap.add_argument('--ffmpeg', default='ffmpeg')
    ap.add_argument('--per', type=int, default=5)
    ap.add_argument('--threshold', type=float, default=72.0)
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    frames = read_frames(a.video, a.step, a.ffmpeg)
    sight = []
    for fi, fr in enumerate(frames):
        for f in faces_in(fr):
            r = descriptor(fr, f)
            if r is not None:
                sight.append(dict(frame=fi, t=fi * a.step, f=f, d=r[0], raw=r[1], gl=glasses_found(fr, f['box']), bangs=bangs_found(fr, f['box'])))
    if not sight:
        print(json.dumps(dict(ok=True, frames=len(frames), sightings=0, characters=[]))); return
    X = np.array([s['d'] for s in sight])
    labels = AgglomerativeClustering(n_clusters=None, distance_threshold=a.threshold, linkage='average').fit_predict(X) if len(sight) > 1 else np.zeros(1, int)
    chars = []
    H = frames[0].shape[0]
    for k in sorted(set(labels), key=lambda k: -int((labels == k).sum())):
        idx = [i for i, l in enumerate(labels) if l == k]
        if len(idx) < 4 and len(sight) > 12:  # noqa
            continue  # a single stray sighting is noise
        # clearest sighting: biggest face that is not cut by the frame edge, from the cluster
        def score(i):
            x, y, w, h = sight[i]['f']['box']
            edge = (x < 2) or (x + w > W - 2) or (y < 2)
            alone = sum(1 for q in sight if q['frame'] == sight[i]['frame']) == 1
            size = 1 - min(1.0, abs(w / W - 0.26) / 0.26)  # whole body in frame: face about a quarter of the width
            return (0.5 if edge else 1) * (1.3 if alone else 1) * (0.3 + size) * (1 + 0.1 * min(sight[i]['f']['holes'], 4))
        med = np.median(X[idx], axis=0)
        near = sorted(idx, key=lambda i: float(np.linalg.norm(X[i] - med)))[:max(2, len(idx) // 2)]  # typical sightings only
        # several sightings from different moments of the clip: the reader votes over them
        picks, used = [], []
        for i in sorted(near, key=lambda i: -score(i)):
            if all(abs(sight[i]['t'] - u) > 3.0 for u in used):
                picks.append(i); used.append(sight[i]['t'])
            if len(picks) >= a.per:
                break
        cid = f'char-{len(chars)}'
        shots = []
        for j, i in enumerate(picks):
            s = sight[i]
            name = f'{cid}-{j}.png'
            box = cutout(frames[s['frame']], s['f'], os.path.join(a.out, name))
            if box is not None:
                shots.append(dict(file=name, t=round(s['t'], 2), box=[box[0] / W, box[1] / H, box[2] / W, box[3] / H], heightRatio=round(box[3] / H, 3)))
        if not shots:
            continue
        raws = np.stack([sight[i]['raw'] for i in idx])
        cen = np.median(raws, axis=0)
        lit = raws[raws[:, 0, 0] >= np.median(raws[:, 0, 0])]  # sightings in good light show the true colours
        tru = np.median(lit, axis=0)
        chars.append(dict(
            traits=dict(glasses=round(float(np.mean([sight[i]['gl'] for i in idx])), 2), bangs=round(float(np.mean([sight[i]['bangs'] for i in idx])), 2),
                        skin=bgr_hex(tru[0]), hair=bgr_hex(tru[1]), outfit=bgr_hex(tru[2])),
            id=cid, file=shots[0]['file'], shots=shots, sightings=len(idx), seconds=round(len(idx) * a.step, 1),
            first=round(min(sight[i]['t'] for i in idx), 1), last=round(max(sight[i]['t'] for i in idx), 1),
            t=shots[0]['t'], box=shots[0]['box'], heightRatio=shots[0]['heightRatio'],
            colors=[bgr_hex(cen[0]), bgr_hex(cen[1]), bgr_hex(cen[2])],
        ))
    print(json.dumps(dict(ok=True, frames=len(frames), sightings=len(sight), characters=chars)))


if __name__ == '__main__':
    sys.exit(main())
