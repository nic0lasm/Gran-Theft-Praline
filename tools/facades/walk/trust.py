"""Which models of a project are trusted (well fitted on the walls, the ground and near their GPS)."""
import os as _os, sys as _sys
_sys.path.insert(0, _os.path.dirname(_os.path.dirname(_os.path.abspath(__file__))))
from conf import WORK, DATA  # noqa: E402
SFM = _os.path.join(WORK, 'sfm')
import json, os, re, sys
r = sys.argv[1] if len(sys.argv) > 1 else 'all'
root = f'{SFM}/{r}'
ok = []
for f in sorted(os.listdir(root), key=lambda s: (len(s), s)):
    m = re.match(r'icp(\d+)\.json$', f)
    if not m:
        continue
    i = m.group(1)
    a = json.load(open(f'{root}/align{i}.json')); c = json.load(open(f'{root}/icp{i}.json'))
    log = open(f'{root}/align{i}.log').read()
    g = re.findall(r'GPS residual median ([\d.]+)', log)
    gr = float(g[-1]) if g else 99
    good = a['wall_med'] <= 0.2 and a['wall_q'] >= 0.5 and (c['hstd'] <= 0.2 or (c['hstd'] <= 0.5 and a['wall_med'] <= 0.15 and a['wall_q'] >= 0.6)) and c['inl'] >= 0.12 and gr <= 16 and (a['margin'] >= 0.03 or gr <= 10)
    print(i, c['n'], 'cams', 'margin %.3f wall %.3f q %.2f inl %.2f hstd %.3f gps %.1f' % (a['margin'], a['wall_med'], a['wall_q'], c['inl'], c['hstd'], gr), 'OK' if good else '--')
    if good:
        ok.append(i)
print('trusted:', ' '.join(ok), '|', sum(json.load(open(f'{root}/icp{i}.json'))['n'] for i in ok), 'cams')
open(f'{root}/trusted.txt', 'w').write('\n'.join(ok) + '\n')
