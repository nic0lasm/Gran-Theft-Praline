import contextlib
import csv
import io
import json
import os
import struct
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import walkways_off_lanes as wol  # noqa: E402
import walkways_off_walls as wow  # noqa: E402
from test_walkways_off_lanes import lane, line, row  # noqa: E402

BOX = (-2000.0, -3000.0, 8000.0, 3000.0)


def block(y0, y1, x0=-1000.0, x1=7000.0, top=1500.0):
    a, b, c, d = (x0, y0, top), (x1, y0, top), (x1, y1, top), (x0, y1, top)
    return [[a, b, c], [a, c, d]]


def way(i, kind, a, b, pts, width=2.0):
    return dict(row(i, kind, a, b, pts), width_m="%.2f" % width)


def ground(*blocks):
    return wow.Ground([t for b in blocks for t in b], BOX)


class OffTheWalls(unittest.TestCase):
    def test_a_walkway_inside_a_house_comes_out_and_its_links_follow(self):
        rows = [way(0, 1, 0, 1, line(-200), 7.33), way(1, 3, 1, 2, [(5000, -200), (5000, 900)])]
        out = wow.clear(rows, ground(block(-2000, 0)), [])
        self.assertEqual((out["moved"], out["left"]), (1, []))
        half = 50.0 * float(rows[0]["width_m"])
        self.assertGreaterEqual(min(y for _, y in wol.points(rows[0])) - half, wow.GAP_CM - wow.CELL_CM)
        self.assertEqual(wol.points(rows[1]), [wol.points(rows[0])[-1], (5000, 900)])

    def test_a_strip_that_only_brushes_a_wall_gets_narrower_and_stays(self):
        rows = [way(0, 1, 0, 1, line(250), 7.33)]
        out = wow.clear(rows, ground(block(-2000, 0)), [])
        self.assertEqual((out["narrower"], out["moved"]), (1, 0))
        self.assertEqual(wol.points(rows[0]), line(250))
        self.assertLessEqual(50.0 * float(rows[0]["width_m"]), 250 - wow.GAP_CM + wow.CELL_CM)

    def test_what_is_in_the_open_or_low_is_left(self):
        rows = [way(0, 0, 0, 1, line(500)), way(1, 0, 2, 3, line(-1500))]
        before = [dict(r) for r in rows]
        out = wow.clear(rows, ground(block(-300, 0), block(-1700, -1300, top=100.0)), [])
        self.assertEqual((out["narrower"], out["moved"], out["left"]), (0, 0, []))
        self.assertEqual(rows, before)

    def test_never_onto_a_lane_nor_across_the_road(self):
        rows = [way(7, 0, 0, 1, line(-50))]
        out = wow.clear(rows, ground(block(-2000, 0)), [lane(line(175))])       # the lane begins at the wall
        self.assertEqual((out["moved"], out["left"]), (0, [7]))
        self.assertEqual(wol.points(rows[0]), line(-50))

    def test_a_thin_pavement_keeps_its_walkers(self):
        rows = [way(7, 0, 0, 1, line(-50))]
        out = wow.clear(rows, ground(block(-2000, 0)), [lane(line(350))])       # 175 cm of pavement
        self.assertEqual((out["moved"], out["left"]), (1, []))
        for _, y in wol.points(rows[0]):
            self.assertTrue(50 <= y <= 150, y)

    def test_hardly_a_pavement_and_they_go_one_behind_the_other(self):
        rows = [way(7, 0, 0, 1, line(-50))]
        out = wow.clear(rows, ground(block(-2000, 0)), [lane(line(235))])       # 60 cm of pavement
        self.assertEqual((out["moved"], rows[0]["width_m"]), (1, "0.20"))
        for _, y in wol.points(rows[0]):
            self.assertTrue(25 <= y <= 60, y)

    def test_a_walkway_under_a_whole_block_is_named(self):
        rows = [way(7, 0, 0, 1, line(0))]
        self.assertEqual(wow.clear(rows, ground(block(-2000, 2000)), [])["left"], [7])


def glb(path, tris):
    """A mesh as the generator writes it: metres, height second."""
    pos = b"".join(struct.pack("<3f", x / 100, h / 100, y / 100) for t in tris for x, y, h in t)
    n = 3 * len(tris)
    index = struct.pack("<%dI" % n, *range(n))
    doc = {"asset": {"version": "2.0"}, "nodes": [{"mesh": 0}], "buffers": [{"byteLength": len(pos + index)}],
           "bufferViews": [{"buffer": 0, "byteOffset": 0, "byteLength": len(pos)},
                           {"buffer": 0, "byteOffset": len(pos), "byteLength": len(index)}],
           "accessors": [{"bufferView": 0, "componentType": 5126, "count": n, "type": "VEC3"},
                         {"bufferView": 1, "componentType": 5125, "count": n, "type": "SCALAR"}],
           "meshes": [{"primitives": [{"attributes": {"POSITION": 0}, "indices": 1}]}]}
    head = json.dumps(doc).encode()
    head += b" " * (-len(head) % 4)
    body = pos + index
    with open(path, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, 28 + len(head) + len(body)))
        f.write(struct.pack("<I4s", len(head), b"JSON") + head + struct.pack("<I4s", len(body), b"BIN\0") + body)


class Files(unittest.TestCase):
    def run_it(self, root, *more):
        args = ["x", "--map", "M", "--content", root, "--buildings", os.path.join(root, "b.glb"), *more]
        with mock.patch.object(sys, "argv", args), contextlib.redirect_stdout(io.StringIO()) as out:
            wow.main()
        return out.getvalue()

    def test_again_gives_the_same_and_undo_gives_the_first_file_back(self):
        with tempfile.TemporaryDirectory() as root, \
                mock.patch.object(wow.lane_clear, "read_lanes", return_value=[]):
            os.mkdir(os.path.join(root, "Pedestrians"))
            path = os.path.join(root, "Pedestrians", "M.walkways.csv")
            glb(os.path.join(root, "b.glb"), block(-2000, 0))
            rows = [way(0, 1, 0, 1, line(-200), 7.33)]
            with open(path, "w", newline="", encoding="utf-8") as f:
                w = csv.DictWriter(f, list(rows[0]))
                w.writeheader()
                w.writerows(rows)

            def read():
                with open(path, "rb") as f:
                    return f.read()
            first = read()
            self.run_it(root, "--dry-run")
            self.assertEqual(read(), first)
            self.assertIn('"moved": 1', self.run_it(root))
            once = read()
            self.assertNotEqual(once, first)
            self.run_it(root)
            self.assertEqual(read(), once)
            self.run_it(root, "--undo")
            self.assertEqual(read(), first)
            self.assertEqual(os.listdir(os.path.dirname(path)), ["M.walkways.csv"])


if __name__ == "__main__":
    unittest.main()
