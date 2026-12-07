"""Features, matching (sequential + spatial with GPS priors), mapping. python3 sfm.py <name> [stage]"""
import os as _os, sys as _sys
_sys.path.insert(0, _os.path.dirname(_os.path.dirname(_os.path.abspath(__file__))))
from conf import WORK, DATA  # noqa: E402
SFM = _os.path.join(WORK, 'sfm')
import sys, os, json, time, numpy as np, pycolmap
from pathlib import Path
name = sys.argv[1]; stage = sys.argv[2] if len(sys.argv) > 2 else 'all'
root = Path(f'{SFM}/{name}')
db = root / 'database.db'
W = WORK
meta = {p['id']: p for p in json.load(open(f'{W}/walk.json'))}
names = json.load(open(root / 'names.json'))
t = time.time()


def fix_priors():
    with pycolmap.Database.open(db) as d:
        ims = {im.image_id: im for im in d.read_all_images()}
        for pr in d.read_all_pose_priors():
            im = ims[pr.corr_data_id.id]
            p = meta[names[im.name]]
            pr.position = np.array([p['x'], -p['z'], 0.0])  # east, north, up (m)
            pr.position_covariance = np.diag([16.0, 16.0, 100.0])
            pr.coordinate_system = pycolmap.PosePriorCoordinateSystem.CARTESIAN
            d.update_pose_prior(pr)


if stage == 'priors':
    fix_priors()
if stage in ('all', 'feat'):
    if db.exists() and not os.environ.get('KEEP'): db.unlink()
    ex = pycolmap.FeatureExtractionOptions(use_gpu=False, num_threads=4)
    ex.max_image_size = int(os.environ.get('MAXSZ', 3200))
    ex.sift.max_num_features = int(os.environ.get('NFEAT', 8192))
    pycolmap.extract_features(db, root / 'images', reader_options=pycolmap.ImageReaderOptions(camera_model='EQUIRECTANGULAR', mask_path=str(root / 'masks')),
                              camera_mode=pycolmap.CameraMode.SINGLE, extraction_options=ex)
    fix_priors()
    print('features', time.time() - t, flush=True)
if stage in ('all', 'match', 'spatial'):
    mo = pycolmap.FeatureMatchingOptions(use_gpu=False, num_threads=4)
if stage in ('all', 'match'):
    pycolmap.match_sequential(db, pairing_options=pycolmap.SequentialPairingOptions(overlap=int(os.environ.get('OVERLAP', 8)), quadratic_overlap=False), matching_options=mo)
    print('sequential', time.time() - t, flush=True)
if stage in ('all', 'match', 'spatial'):
    sp = pycolmap.SpatialPairingOptions(max_num_neighbors=int(os.environ.get('NEIGH', 12)), max_distance=float(os.environ.get('MAXD', 20)), ignore_z=True)
    pycolmap.match_spatial(db, pairing_options=sp, matching_options=mo)
    print('spatial', time.time() - t, flush=True)
if stage in ('all', 'map'):
    out = root / 'sparse'; out.mkdir(exist_ok=True)
    if os.environ.get('MAPPER', 'global') == 'global':
        o = pycolmap.GlobalPipelineOptions(num_threads=4)
        recs = pycolmap.global_mapping(db, root / 'images', out, o)
    else:
        o = pycolmap.IncrementalPipelineOptions(num_threads=4)
        recs = pycolmap.incremental_mapping(db, root / 'images', out, o)
    for k, r in recs.items():
        print(k, r.summary())
    print('map', time.time() - t, flush=True)
