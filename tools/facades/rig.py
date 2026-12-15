"""The static parts of the Grand Lyon car's 360° pictures (its roof, mast and the black nadir), from the
median and the spread of some registered pictures: $FACADES_WORK/rig.png, 1024 × 512, 255 on them.
texture.py (RDC=1) drops the samples that fall there.   python3 rig.py [n pictures, 80]
SRC=<rig> (walk.json's `src`: ecartip, nuxper...): the same for the pictures taken on foot by that rig (the
trike, the pole and the walker under the camera), from its pictures in walk.json -> rig-<rig>.png;
FLOOR=<v> takes every row under v too (0.655 for the ecartip trike: its pale front disc holds still and passes
the test as the street does)."""
import sys, json, glob, random, numpy as np, cv2
from conf import wpath

import os
SRC = os.environ.get('SRC')
if SRC:
    ids = [p['id'] for p in json.load(open(wpath('walk.json'))) if p.get('src') == SRC]
else:
    ids = [json.load(open(f))['meta']['id'] for f in glob.glob(wpath('reg') + '/*.json')]
random.seed(1); random.shuffle(ids)
st = []
for pid in ids:
    im = cv2.imread(wpath('img', f'{pid}.jpg'), cv2.IMREAD_REDUCED_COLOR_4)
    if im is not None:
        st.append(cv2.resize(im, (1024, 512), interpolation=cv2.INTER_AREA).astype(np.float32))
    if len(st) >= int(sys.argv[1] if len(sys.argv) > 1 else 80):
        break
st = np.array(st)
sd, med = st.std(0).mean(-1), np.median(st, 0)
v = (np.arange(512) + 0.5) / 512
low = v[:, None] > 0.58
hsv = cv2.cvtColor(med.astype(np.uint8), cv2.COLOR_BGR2HSV)
white = (hsv[..., 2] > 150) & (hsv[..., 1] < 40)  # (the roof, white in every picture)
rig = (low & ((sd < 22) | white | (med.max(-1) < 8))).astype(np.uint8)
for x in range(1024):  # (the roof hides everything under its edge)
    ys = np.flatnonzero(rig[:, x])
    if len(ys):
        rig[ys[0]:, x] = 1
rig = cv2.dilate(cv2.morphologyEx(rig, cv2.MORPH_OPEN, np.ones((5, 5), np.uint8)), np.ones((7, 7), np.uint8))
if os.environ.get('FLOOR'):
    rig[int(float(os.environ['FLOOR']) * 512):] = 1
cv2.imwrite(wpath(f'rig-{SRC}.png' if SRC else 'rig.png'), rig * 255)
print(len(st), 'pictures, rig', round(float(rig[int(0.58 * 512):].mean()), 2), 'of the rows under the street')
