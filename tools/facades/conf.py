"""Paths of the street facade bake (see README). Override with environment variables."""
import os

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.normpath(os.path.join(HERE, '..', '..'))
# scratch folder: panoramas, caches, registrations, pictures, models (tens of GB)
WORK = os.environ.get('FACADES_WORK') or os.path.join(HERE, 'work')
# real Presqu'île data (tools/city): the ground model mnt.f32 (1 m, x0 -760, z0 -900, 1660 x 2650)
DATA = os.environ.get('PRESQUILE_DATA') or os.path.join(WORK, 'presqu-ile')
# photographed blocks: the photomesh bake (input) and the version this bake writes
PHOTOS = os.path.join(REPO, 'assets', 'geo', 'processed', 'photos')
SOURCE = os.environ.get('PHOTOS_SOURCE', 'presquile-1')
VERSION = os.environ.get('PHOTOS_VERSION', 'presquile-6')
SLICE = os.path.join(REPO, 'web', 'src', 'world', 'sliceBaked.json')


def wpath(*p):
    f = os.path.join(WORK, *p)
    os.makedirs(os.path.dirname(f) if '.' in os.path.basename(f) else f, exist_ok=True)
    return f
