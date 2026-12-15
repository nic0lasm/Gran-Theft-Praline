"""Masks of what stands between the street pictures and the ground floors: cars, vans, buses, lorries,
motorbikes, bicycles, people (torchvision's Mask R-CNN, COCO), per registered picture, cached in
$FACADES_WORK/seg/<id>.png (2048 × 1024, the whole panorama, 255 where a vehicle stands, 128 a person). texture.py
(RDC=1) drops the samples under them, as it drops the trees'.

    python3 seg.py [ids...]   (default: every registered picture that a block may use)"""
import os, sys, json, glob, time, numpy as np, cv2
from conf import wpath

SEG = wpath('seg')
W, H = 2048, 1024
CLASSES = [1, 2, 3, 4, 6, 8]  # person, bicycle, car, motorcycle, bus, truck
# (people are 128, the rest 255: a shop window's mannequins are "people" in every picture that sees them,
# so texture.py only turns people down where vehicles it drops)
PERSON = 128
SEG_V = 2  # (the masks' version: older ones, all 255, are made again)
_m = None


def model():
    global _m
    if _m is None:
        import torch
        from torchvision.models.detection import maskrcnn_resnet50_fpn_v2, MaskRCNN_ResNet50_FPN_V2_Weights
        torch.set_num_threads(int(os.environ.get('SEG_THREADS', 4)))
        _m = maskrcnn_resnet50_fpn_v2(weights=MaskRCNN_ResNet50_FPN_V2_Weights.DEFAULT).eval()
    return _m


def mask_of(img):
    """img: the panorama (RGB). -> (H, W) uint8 mask at 2048 × 1024."""
    import torch
    h, w = img.shape[:2]
    # (the band where the street stands: from a little over the horizon to well under it)
    r0, r1 = int(h * 0.38), int(h * 0.82)
    band = img[r0:r1]
    bw = 3072
    small = cv2.resize(band, (bw, round(bw * band.shape[0] / band.shape[1])), interpolation=cv2.INTER_AREA)
    # (wrap: what stands across the seam at the back is seen whole)
    pad = 256
    wrap = np.concatenate([small[:, -pad:], small, small[:, :pad]], 1)
    with torch.no_grad():
        out = model()([torch.from_numpy(np.ascontiguousarray(wrap)).permute(2, 0, 1).float() / 255])[0]
    keep = (out['scores'] > 0.35) & torch.isin(out['labels'], torch.tensor(CLASSES))
    m = np.zeros(wrap.shape[:2], np.uint8)
    for k in np.flatnonzero(keep.numpy()):
        v = PERSON if int(out['labels'][k]) == 1 else 255
        m = np.maximum(m, (out['masks'][k, 0] > 0.35).numpy().astype(np.uint8) * v)
    m = m[:, pad:pad + bw]
    full = np.zeros((H, W), np.uint8)
    a, b = int(H * 0.38), int(H * 0.82)
    full[a:b] = cv2.resize(m, (W, b - a), interpolation=cv2.INTER_NEAREST)
    return cv2.dilate(full, np.ones((7, 7), np.uint8))


def get(pid):
    f = f'{SEG}/{pid}-v{SEG_V}.png'
    return cv2.imread(f, cv2.IMREAD_GRAYSCALE) if os.path.exists(f) else None


def run(regs):
    from pano import Pano
    for i, r in enumerate(regs):
        f = f'{SEG}/{r["meta"]["id"]}-v{SEG_V}.png'
        if os.path.exists(f):
            continue
        t = time.time()
        full = Pano(r['meta'], full=True).full
        cv2.imwrite(f, mask_of(full))
        print(i, len(regs), r['meta']['id'][:8], f'{time.time() - t:.0f}s', flush=True)


if __name__ == '__main__':
    ids = set(sys.argv[1:])
    regs = []
    for f in glob.glob(os.path.join(wpath('reg'), '*.json')):
        r = json.load(open(f))
        if ids and r['meta']['id'] not in ids:
            continue
        if r['reg'] and r['reg']['score'] >= 0.3 and r['reg']['margin'] > 0.01:
            regs.append(r)
    run(regs)
