"""Phase B: street texture and models of every block whose panoramas are registered (done/)."""
import os, time, subprocess, sys
from register_all import order, DONE
from conf import wpath, HERE
OUT = wpath('glb')
PIC = wpath('out')
while True:
    left = 0
    K, NW = (int(sys.argv[1]), int(sys.argv[2])) if len(sys.argv) > 2 else (0, 1)
    for j, bid in (list(enumerate(order()))[::-1] if os.environ.get('REVERSE') else enumerate(order())):
        if j % NW != K:
            continue
        if os.path.exists(f'{OUT}/{bid}.glb') or os.path.exists(f'{PIC}/{bid}.skip'):
            continue
        if not os.path.exists(f'{DONE}/{bid}'):
            left += 1
            continue
        t = time.time()
        r = subprocess.run([sys.executable, 'texture.py', bid], capture_output=True, text=True, cwd=HERE)
        if r.returncode == 0 and os.path.exists(f'{PIC}/{bid}.json'):
            subprocess.run([sys.executable, 'walls.py', bid], capture_output=True, text=True, cwd=HERE)
            r2 = subprocess.run([sys.executable, 'build_glb.py', bid], capture_output=True, text=True, cwd=HERE)
            print(bid, 'ok' if r2.returncode == 0 else 'glb failed: ' + r2.stderr[-300:], f'{time.time() - t:.0f}s', flush=True)
        else:
            open(f'{PIC}/{bid}.skip', 'w').write(r.stdout[-2000:] + r.stderr[-2000:])
            print(bid, 'skipped', r.stderr[-300:], flush=True)
    if left == 0:
        break
    time.sleep(30)
