"""Which map a correction script may write to, in plain Python, shared by fix_blade_signs.py,
fix_perched_props.py, place_photo_fronts.py and the tests.

The original city maps are not in Git: a script that saves one by mistake cannot be undone. These
scripts only work on a copy, named each time.
"""

FOLDER = "/Game/Maps/"
PLAYED = "/Game/Maps/L_City_RueDeLaRepublique"      # refused whatever the focus of the run


def asset_path(name):
    """/Game/Maps/<name>, from a bare name, a full path or an object path (<path>.<name>)."""
    name = name.strip().rstrip("/")
    last = name.rsplit("/", 1)[-1]
    name = name[:len(name) - len(last)] + last.split(".")[0]
    return name if name.startswith("/") or not name else FOLDER + name


def copy_only(name, original, variable):
    """Path of the copy that `variable` names. ValueError when it names none, or the original."""
    path = asset_path(name or "")
    if not path:
        raise ValueError("refused: %s is not set. Name the copy of the map to write to" % variable)
    if not path.startswith("/Game/") or "//" in path or ".." in path or path.endswith("/"):
        raise ValueError("refused: %s=%s is not a map of the project" % (variable, name))
    # asset names do not tell capitals apart; a map's own name is unique enough to protect it in any folder
    if path.rsplit("/", 1)[1].lower() in {asset_path(m).rsplit("/", 1)[1].lower() for m in (original, PLAYED)}:
        raise ValueError("refused: %s names the original map, which is not in Git. Name a copy" % variable)
    return path
