"""Features, matching (sequential + spatial with GPS priors), mapping. python3 sfm.py <name> [stage]"""
import os as _os, sys as _sys
_sys.path.insert(0, _os.path.dirname(_os.path.dirname(_os.path.abspath(__file__))))
from conf import WORK, DATA  # noqa: E402
SFM = _os.path.join(WORK, 'sfm')
import sys, os, json, time, numpy as np, pycolmap
from blk import ground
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
            # east, north, up (m): the rig some 2 m above the ground model; each rig's GPS by its own
            # accuracy (the ecartip trike's wanders ~9 m, nuxper_np's and IGN's stay within 1-3 m)
            sx = float(os.environ.get('SIGMA_' + (p.get('src') or 'x'), os.environ.get('SIGMA', 4.0)))
            pr.position = np.array([p['x'], -p['z'], float(ground(p['x'], p['z'])) + 2.0])
            pr.position_covariance = np.diag([sx * sx, sx * sx, 2.0 ** 2])
            pr.coordinate_system = pycolmap.PosePriorCoordinateSystem.CARTESIAN
            d.update_pose_prior(pr)


if stage == 'priors':
    fix_priors()
if stage in ('all', 'feat'):
    if db.exists() and not os.environ.get('KEEP'): db.unlink()
    ex = pycolmap.FeatureExtractionOptions(use_gpu=False, num_threads=int(os.environ.get('NTHREADS', 4)))
    ex.max_image_size = int(os.environ.get('MAXSZ', 3200))
    ex.sift.max_num_features = int(os.environ.get('NFEAT', 8192))
    pycolmap.extract_features(db, root / 'images', reader_options=pycolmap.ImageReaderOptions(camera_model='EQUIRECTANGULAR', mask_path=str(root / 'masks')),
                              camera_mode=getattr(pycolmap.CameraMode, os.environ.get('CAMERA_MODE', 'SINGLE')), extraction_options=ex)
    # (CAMERA_MODE=PER_IMAGE for pictures of mixed sizes, car and walk together: with one camera the
    # pictures of another size are left out; KEEP=1 adds the missing ones to a database)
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
    out = root / os.environ.get('OUT', 'sparse'); out.mkdir(exist_ok=True)
    if os.environ.get('MAPPER', 'global') == 'global':
        o = pycolmap.GlobalPipelineOptions(num_threads=4)
        # (the panoramas are levelled: their gravity holds the model straight, GRAVITY=0 to leave it free)
        o.mapper.rotation_averaging.use_gravity = os.environ.get('GRAVITY', '1') == '1'
        recs = pycolmap.global_mapping(db, root / 'images', out, o)
    else:
        o = pycolmap.IncrementalPipelineOptions(num_threads=4)
        # (PRIORS=1: the positions held near their GPS, by their own covariance; see fix_priors)
        o.use_prior_position = os.environ.get('PRIORS') == '1'
        o.use_robust_loss_on_prior_position = True
        # (SUBSET=<json list of names>: map only these pictures of a shared database, one district of a
        # survey too large to map at once; see the README, the Croix-Rousse slopes)
        if os.environ.get('SUBSET'):
            o.image_names = json.load(open(os.environ['SUBSET']))
        if os.environ.get('RELAX') == '1':
            # (pictures on foot every 5-9 m down narrow lanes: few matches between neighbours; register
            # with fewer inliers, from 2D-2D matches when the 3D points are too few)
            o.mapper.abs_pose_min_num_inliers = 15
            o.mapper.abs_pose_min_inlier_ratio = 0.15
            o.mapper.init_min_num_inliers = 50
            o.structure_less_registration_fallback = True
            o.min_model_size = 5
        recs = pycolmap.incremental_mapping(db, root / 'images', out, o)
    for k, r in recs.items():
        print(k, r.summary())
    print('map', time.time() - t, flush=True)
