"""Short hair painted on the hero's scalp, under his groom: the pack's fade, without its line of skin at the back.

His hairstyle (PulledBack) only has hair on the top; the sides and the nape are painted on the head. The pack's
AfroFade map does it well, but for one thing: like every map of the pack it fades over the last pixels before the edge
of the head's UV island, and that edge meets itself at the back of the head: a line of bare skin from the crown to the
nape. How much hair covers the skin is in BLUE; red and green hold the direction of the hair. (Read straight from the
.uasset, the source has red and blue the other way round: the first version of this script painted its cover in red,
with 128 everywhere in blue, and T_GTP_ShortHair left a bare skull, pictures of 2026-12-23.) This one starts from the
pack's map and only fills the two edges of it, each with whole pixels of the pack taken beside it.

In the project, run once, then cook:

    UnrealEditor-Cmd GranTheftPraline.uproject -run=pythonscript -script=tools/character/make_scalp_hair.py -unattended -nosplash

It writes the pack's map to Saved/GTPCombat, mends it and imports it as /Game/MetaHumans/GTP/Nicolito/T_GTP_FadeHair
(that folder is always cooked; Content/MetaHumans is out of Git) with the pack's settings, which the head's material
needs (a virtual texture stays one). The game wears it as soon as it is there (PlayerScalpHairOwn in DefaultGame.ini),
the pack's until then. Lines "SCALP" in the log.

Outside Unreal, on a picture of the pack's map (nothing else is needed):

    python tools/character/make_scalp_hair.py in.png out.png
"""
import os
import struct
import sys
import zlib

FOLDER = "/Game/MetaHumans/GTP/Nicolito"
NAME = "T_GTP_FadeHair"
PACK_MAP = "/Game/Crowd/Character/Shared/Textures/Hair/Hair_S_AfroFade_baked/Hair_S_AfroFade_baked"
FADED = 24 / 1024.0         # the width of the map each edge fades over, with some margin
COVER = 2                   # the channel that says how much hair covers the skin: blue
NAPE = 0.72                 # no hair of the head on the rows below
BACK = (0.30, 0.60)         # rows of the back of the head, from under the groom to above the nape


def read_png(path):
    """(width, height, rows of RGBA bytes) of an 8-bit RGB or RGBA picture."""
    with open(path, "rb") as source:
        data = source.read()
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("%s is not a PNG" % path)
    at, packed, head = 8, b"", None
    while at < len(data):
        size, kind = struct.unpack(">I4s", data[at:at + 8])
        body = data[at + 8:at + 8 + size]
        if kind == b"IHDR":
            head = struct.unpack(">IIBBBBB", body)
        elif kind == b"IDAT":
            packed += body
        at += size + 12
    width, height, depth, colour, _, _, interlaced = head
    if depth != 8 or colour not in (2, 6) or interlaced:
        raise ValueError("%s: depth %d, colour type %d, interlaced %d: not read here" % (path, depth, colour, interlaced))
    step = 4 if colour == 6 else 3
    raw, stride, above, rows = zlib.decompress(packed), width * step, bytearray(width * step), []
    for y in range(height):
        start = y * (stride + 1)
        way, line = raw[start], bytearray(raw[start + 1:start + 1 + stride])
        for x in range(stride):
            left = line[x - step] if x >= step else 0
            corner = above[x - step] if x >= step else 0
            if way == 1:
                line[x] = (line[x] + left) & 255
            elif way == 2:
                line[x] = (line[x] + above[x]) & 255
            elif way == 3:
                line[x] = (line[x] + (left + above[x]) // 2) & 255
            elif way == 4:
                guess = left + above[x] - corner
                near = min((abs(guess - left), 0, left), (abs(guess - above[x]), 1, above[x]), (abs(guess - corner), 2, corner))
                line[x] = (line[x] + near[2]) & 255
        above = line
        if step == 3:
            line = bytearray(b for x in range(width) for b in (*line[3 * x:3 * x + 3], 255))
        rows.append(line)
    return width, height, rows


def write_png(path, width, rows):
    def chunk(kind, data):
        body = kind + data
        return struct.pack(">I", len(data)) + body + struct.pack(">I", zlib.crc32(body) & 0xFFFFFFFF)
    raw = b"".join(b"\0" + bytes(row) for row in rows)
    with open(path, "wb") as out:
        out.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, len(rows), 8, 6, 0, 0, 0))
                  + chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b""))


def edge_and_beside(width, rows):
    """Mean cover on the two edge columns over the back of the head, and just past the faded width."""
    faded = int(FADED * width)
    back = rows[int(BACK[0] * len(rows)):int(BACK[1] * len(rows))]
    edge = sum(row[COVER] + row[4 * (width - 1) + COVER] for row in back) / (2.0 * len(back))
    beside = sum(row[4 * faded + COVER] + row[4 * (width - 1 - faded) + COVER] for row in back) / (2.0 * len(back))
    return edge, beside


def mend(width, rows):
    """On each row, from the edge to the densest pixel of the faded width: that pixel, on both sides of the seam."""
    faded = int(FADED * width)
    for row in rows[:int(NAPE * len(rows))]:
        for places in (range(faded + 1), range(width - 1, width - 2 - faded, -1)):
            best = max(places, key=lambda x: row[4 * x + COVER])
            dense = row[4 * best:4 * best + 4]
            for x in places:
                if x == best:
                    break
                row[4 * x:4 * x + 4] = dense


def make(source, target):
    """Mends the picture source into target; what is wrong with it, for the log."""
    width, _, rows = read_png(source)
    was, beside = edge_and_beside(width, rows)
    mend(width, rows)
    now, beside = edge_and_beside(width, rows)
    write_png(target, width, rows)
    said = "back of the head, BLUE at the seam %.0f -> %.0f, beside it %.0f" % (was, now, beside)
    return said, beside < 240 or now < beside - 6


def import_in_unreal(unreal):
    def say(text):
        unreal.log_warning("SCALP " + text)

    lib = unreal.EditorAssetLibrary
    pack = lib.load_asset(PACK_MAP)
    if pack is None:
        say("MISSED: the pack's map %s is not in the project" % PACK_MAP)
        return
    folder = os.path.join(unreal.Paths.convert_relative_path_to_full(unreal.Paths.project_saved_dir()), "GTPCombat")
    os.makedirs(folder, exist_ok=True)
    source, target = os.path.join(folder, "pack_fade.png"), os.path.join(folder, NAME + ".png")
    if os.path.exists(source):
        os.remove(source)
    export = unreal.AssetExportTask()
    for key, value in dict(object=pack, filename=source, automated=True, prompt=False, replace_identical=True,
                           exporter=unreal.TextureExporterPNG()).items():
        export.set_editor_property(key, value)
    if not unreal.Exporter.run_asset_export_task(export) or not os.path.exists(source):
        say("MISSED: the pack's map could not be written to a picture: %s" % list(export.get_editor_property("errors")))
        return
    said, wrong = make(source, target)
    if wrong:
        say("MISSED: %s" % said)
        return
    task = unreal.AssetImportTask()
    for key, value in dict(filename=target, destination_path=FOLDER, destination_name=NAME, automated=True,
                           replace_existing=True, save=False).items():
        task.set_editor_property(key, value)
    unreal.AssetToolsHelpers.get_asset_tools().import_asset_tasks([task])
    made = lib.load_asset(FOLDER + "/" + NAME)
    if made is None:
        say("MISSED: the picture did not import")
        return
    kept = ("srgb", "compression_settings", "virtual_texture_streaming", "lod_group", "mip_gen_settings", "filter",
            "address_x", "address_y")
    for key in kept:
        made.set_editor_property(key, pack.get_editor_property(key))
    saved = lib.save_loaded_asset(made, False)
    same = all(made.get_editor_property(key) == pack.get_editor_property(key) for key in kept)
    say("%s: %s, %d x %d (the pack's map: %d x %d), virtual %s; %s" % (
        "OK" if saved and same else "MISSED", made.get_path_name(), made.blueprint_get_size_x(),
        made.blueprint_get_size_y(), pack.blueprint_get_size_x(), pack.blueprint_get_size_y(),
        made.get_editor_property("virtual_texture_streaming"), said))


def main():
    try:
        import unreal
    except ImportError:
        unreal = None
    if unreal is not None:
        import_in_unreal(unreal)
        return
    if len(sys.argv) != 3:
        sys.exit("usage: make_scalp_hair.py IN.png OUT.png")
    said, wrong = make(sys.argv[1], sys.argv[2])
    print(("MISSED: " if wrong else "scalp hair: ") + said)
    sys.exit(1 if wrong else 0)


main()
