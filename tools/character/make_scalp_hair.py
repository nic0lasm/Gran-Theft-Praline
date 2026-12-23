"""Short hair painted on the hero's scalp, under his groom: sides and nape of a real haircut, without a seam.

His hairstyle (PulledBack) only has hair on the top. The sides came with it as a faint stubble (a bare skull from
behind), then as the pack's AfroFade map: a black cap with a hard edge, and a line of bare skin from the crown to the
nape (hold-up pictures of 2026-12-23), because every map of the pack fades over the last ten pixels before the edge of
the head's UV island, which meets itself at the back of the head.

This paints our own map in the same layout: red = how much of the skin the hair covers, green and blue neutral. It is
dense at the crown, shorter above the ears and at the nape, fades into the skin in grains, runs past the edge of the
island, and holds the same values on both sides of the seam.

Outside Unreal, it writes the PNG and checks it (nothing else is needed):

    python tools/character/make_scalp_hair.py out.png

In the project, it also imports it as /Game/MetaHumans/GTP/Nicolito/T_GTP_ShortHair (that folder is always cooked;
Content/MetaHumans is out of Git), with the settings of the pack's map, which the head's material needs (a virtual
texture stays one):

    UnrealEditor-Cmd GranTheftPraline.uproject -run=pythonscript -script=tools/character/make_scalp_hair.py -unattended -nosplash

Then cook. The game wears it as soon as it is there (PlayerScalpHairOwn in DefaultGame.ini); lines "SCALP" in the log.
"""
import os
import random
import struct
import sys
import zlib

SIZE = 1024
FOLDER = "/Game/MetaHumans/GTP/Nicolito"
NAME = "T_GTP_ShortHair"
PACK_MAP = "/Game/Crowd/Character/Shared/Textures/Hair/Hair_S_AfroFade_baked/Hair_S_AfroFade_baked"

# The hairline on the left half of the head's UV square, back of the head (0) to the middle of the forehead (0.5):
# (u, v), v down from the crown. Nape, behind the ear, over the ear, sideburn, temple, forehead.
HAIRLINE = [(0.0, 0.698), (0.042, 0.692), (0.071, 0.655), (0.086, 0.600), (0.093, 0.540), (0.094, 0.470),
            (0.097, 0.405), (0.107, 0.365), (0.133, 0.350), (0.170, 0.353), (0.192, 0.385), (0.203, 0.393), (0.214, 0.375),
            (0.226, 0.335), (0.250, 0.292), (0.281, 0.232), (0.300, 0.196), (0.360, 0.170), (0.500, 0.162)]
FADE = 0.060                # the hair grows from nothing to its length over this much of the square
SIDES, CROWN = 0.70, 0.93   # skin covered where the hair is short, and at the crown
CROWN_FROM = 0.26           # as dense as the crown from this far above the hairline


def smooth(t):
    t = min(1.0, max(0.0, t))
    return t * t * (3.0 - 2.0 * t)


def line_at(u):
    for (u0, v0), (u1, v1) in zip(HAIRLINE, HAIRLINE[1:]):
        if u <= u1:
            return v0 + (v1 - v0) * (u - u0) / (u1 - u0)
    return HAIRLINE[-1][1]


def above_hairline(u, v):
    """How far (u, v) is inside the hair, negative outside; u folded, so both sides of the head are the same."""
    u = min(u, 1.0 - u)
    best = 9.0
    # The line and its mirror past the seam: the distance is smooth across it.
    for sign in (1.0, -1.0):
        for (u0, v0), (u1, v1) in zip(HAIRLINE, HAIRLINE[1:]):
            ax, ay, bx, by = sign * u0, v0, sign * u1, v1
            dx, dy = bx - ax, by - ay
            t = min(1.0, max(0.0, ((u - ax) * dx + (v - ay) * dy) / (dx * dx + dy * dy)))
            best = min(best, (u - ax - t * dx) ** 2 + (v - ay - t * dy) ** 2)
    return best ** 0.5 * (1.0 if v < line_at(u) else -1.0)


def coarse(cells):
    """The distance on a grid of cells + 1 points a side: enough for a smooth field, and quick without numpy."""
    return [[above_hairline(x / cells, y / cells) for x in range(cells + 1)] for y in range(cells + 1)]


def noise(rng, across, down):
    """Values that repeat across the square (the seam), stretched along the hair (down the head)."""
    cells = [[rng.random() for _ in range(SIZE // across)] for _ in range(SIZE // down + 2)]
    columns = SIZE // across

    def at(x, y):
        fy = y / down
        row, part = int(fy), smooth(fy - int(fy))
        column = (x // across) % columns
        return cells[row][column] * (1.0 - part) + cells[row + 1][column] * part
    return at


def paint():
    """The red channel, row by row."""
    rng = random.Random(20261223)
    grid_cells = 256
    grid = coarse(grid_cells)
    step = SIZE // grid_cells
    strand, tuft = noise(rng, 1, 6), noise(rng, 4, 24)
    rows = []
    for y in range(SIZE):
        gy, py = divmod(y, step)
        py /= step
        upper = [a * (1.0 - py) + b * py for a, b in zip(grid[gy], grid[gy + 1])]
        row = bytearray(SIZE)
        for x in range(SIZE):
            gx, px = divmod(x, step)
            px /= step
            inside = upper[gx] * (1.0 - px) + upper[gx + 1] * px
            if inside <= 0.0:
                continue
            grown = smooth(inside / FADE)
            cover = (SIDES + (CROWN - SIDES) * smooth(inside / CROWN_FROM)) * grown
            # Grains: strong where the hair begins, faint where it is dense.
            grain = (strand(x, y) - 0.5) * 0.7 + (tuft(x, y) - 0.5) * 0.3
            cover += grain * (0.55 * grown * (1.0 - grown) * 2.0 + 0.16 * grown)
            row[x] = int(255 * min(1.0, max(0.0, cover)) + 0.5)
        rows.append(row)
    return rows


def faults(rows):
    """What would show on the head: a seam at the back, a bald crown, hair on the face."""
    found = []
    dense = [y for y in range(SIZE) if y < int(0.55 * SIZE)]
    seam = sum(rows[y][0] + rows[y][-1] for y in dense) / (2.0 * len(dense))
    beside = sum(rows[y][8] + rows[y][-9] for y in dense) / (2.0 * len(dense))
    if abs(seam - beside) > 0.04 * 255:
        found.append("the edge of the map is not as dense as beside it: %.0f against %.0f" % (seam, beside))
    if min(rows[4]) < 0.6 * 255:
        found.append("the crown is not covered")
    if any(rows[y][x] for y in range(int(0.45 * SIZE), SIZE) for x in range(SIZE // 4, 3 * SIZE // 4)):
        found.append("hair on the face")
    if any(any(row) for row in rows[int(0.72 * SIZE):]):
        found.append("hair under the nape")
    return found


def write_png(path, rows):
    def chunk(kind, data):
        body = kind + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body) & 0xFFFFFFFF)
    raw = bytearray()
    for row in rows:
        raw.append(0)
        for red in row:
            raw += bytes((red, 128, 128, 255))
    with open(path, "wb") as out:
        out.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", SIZE, SIZE, 8, 6, 0, 0, 0))
                  + chunk(b"IDAT", zlib.compress(bytes(raw), 6)) + chunk(b"IEND", b""))


def import_in_unreal(unreal, path):
    def say(text):
        unreal.log_warning("SCALP " + text)

    lib = unreal.EditorAssetLibrary
    pack = lib.load_asset(PACK_MAP)
    if pack is None:
        say("MISSED: the pack's map %s is not in the project" % PACK_MAP)
        return
    task = unreal.AssetImportTask()
    for key, value in dict(filename=path, destination_path=FOLDER, destination_name=NAME, automated=True,
                           replace_existing=True, save=False).items():
        task.set_editor_property(key, value)
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
    made = lib.load_asset(FOLDER + "/" + NAME)
    if made is None:
        say("MISSED: the picture did not import")
        return
    for key in ("srgb", "compression_settings", "virtual_texture_streaming", "lod_group", "mip_gen_settings", "filter"):
        made.set_editor_property(key, pack.get_editor_property(key))
    # The two edges of the picture are the same place on the head.
    made.set_editor_property("address_x", unreal.TextureAddress.TA_WRAP)
    made.set_editor_property("address_y", unreal.TextureAddress.TA_CLAMP)
    saved = lib.save_loaded_asset(made, False)
    same = all(made.get_editor_property(k) == pack.get_editor_property(k)
               for k in ("srgb", "compression_settings", "virtual_texture_streaming"))
    say("%s: %s, %d x %d (the pack's map: %d x %d), srgb %s, virtual %s, compression %s" % (
        "OK" if saved and same else "MISSED", made.get_path_name(), made.blueprint_get_size_x(),
        made.blueprint_get_size_y(), pack.blueprint_get_size_x(), pack.blueprint_get_size_y(),
        made.get_editor_property("srgb"), made.get_editor_property("virtual_texture_streaming"),
        made.get_editor_property("compression_settings")))


def main():
    try:
        import unreal
    except ImportError:
        unreal = None
    if unreal is None and len(sys.argv) != 2:
        sys.exit("usage: make_scalp_hair.py OUT.png")
    path = sys.argv[1] if unreal is None else os.path.join(
        unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_saved_dir()), "GTPCombat", NAME + ".png")
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    rows = paint()
    wrong = faults(rows)
    write_png(path, rows)
    if unreal is None:
        print("\n".join(wrong) or "scalp hair: all checks passed")
        sys.exit(1 if wrong else 0)
    if wrong:
        unreal.log_error("SCALP MISSED: " + "; ".join(wrong))
        return
    import_in_unreal(unreal, path)


main()
