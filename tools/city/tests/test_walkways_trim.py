"""The last pass on the walkways: none left in a building, nothing cut off, the file given back."""

import contextlib
import csv
import io
import os
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import walkways_off_walls as wow  # noqa: E402
import walkways_trim as w  # noqa: E402
from test_walkways_off_walls import block, ground, way  # noqa: E402


def ids(rows):
    return [r["edge_id"] for r in rows]


class Trim(unittest.TestCase):
    house = staticmethod(lambda: ground(block(-1000, 1000, 2000, 4000)))

    def test_a_walkway_through_a_house_goes_with_what_led_only_to_it(self):
        rows = [way(0, 0, 0, 1, [(-1000, -1500), (1000, -1500)]), way(1, 0, 1, 2, [(1000, -1500), (6000, -1500)]),
                way(2, 2, 1, 3, [(1000, -1500), (1000, 0)]),            # a crossing to the way that goes
                way(3, 1, 3, 4, [(1000, 0), (6000, 0)]),                # through the house
                way(4, 3, 4, 2, [(6000, 0), (6000, -1500)])]
        left, out = w.trim(rows, self.house())
        self.assertEqual(ids(left), ["0", "1"])
        self.assertEqual((out["in_a_building"], out["led_nowhere"], out["still_in_a_building"]), (1, 2, 0))

    def test_a_stub_goes_but_an_end_that_was_one_before_stays(self):
        rows = [way(0, 0, 0, 1, [(500, -1500), (1000, -1500)]), way(1, 0, 1, 2, [(1000, -1500), (6000, -1500)])]
        left, out = w.trim(rows, self.house())
        self.assertEqual((ids(left), out["led_nowhere"]), (["0", "1"], 0))
        stub = [way(2, 0, 1, 3, [(1000, -1500), (1000, -900)]), way(3, 1, 3, 4, [(1000, -900), (4000, 900)])]
        left, out = w.trim(rows + stub, self.house())
        self.assertEqual((ids(left), out["in_a_building"], out["led_nowhere"]), (["0", "1"], 1, 1))

    def test_a_link_through_a_corner_goes_only_where_there_is_another_way(self):
        round_it = [way(0, 0, 0, 1, [(1000, -900), (1000, -2900)]), way(1, 0, 1, 2, [(1000, -2900), (3000, -2900)])]
        through = way(2, 2, 0, 2, [(1000, -900), (3000, -900), (3000, -2900)])
        left, out = w.trim(round_it + [through], self.house())
        self.assertEqual((ids(left), out["links_in_a_building"]), (["0", "1"], 1))
        rest = [way(3, 0, 3, 0, [(-3000, -900), (1000, -900)]), way(4, 0, 2, 4, [(3000, -2900), (6000, -2900)])]
        left, out = w.trim([rest[0], through, rest[1]], self.house())
        self.assertEqual((ids(left), out["links_in_a_building"]), (["3", "2", "4"], 0))

    def test_a_corner_without_a_pavement_stays_when_it_alone_joins_two(self):
        ends = [way(0, 0, 0, 1, [(-1900, 1500), (1000, 1500)]), way(1, 0, 3, 4, [(1000, 2500), (-1900, 2500)])]
        links = [way(2, 3, 1, 2, [(1000, 1500), (1200, 2000)]), way(3, 3, 2, 3, [(1200, 2000), (1000, 2500)])]
        self.assertEqual(len(w.trim(ends + links, self.house())[0]), 4)
        self.assertEqual(ids(w.trim(ends + links + [way(4, 3, 1, 3, [(1000, 1500), (1000, 2500)])], self.house())[0]), ["0", "1", "4"])
        self.assertEqual([len(piece) for _, piece in w.networks(ends + links)], [4])

    def test_a_short_piece_that_nothing_joins_goes(self):
        far = [way(0, 0, 0, 1, [(-1900, -2900), (7900, -2900)]), way(1, 0, 1, 2, [(7900, -2900), (7900, 2900)])]
        left, out = w.trim(far + [way(2, 0, 8, 9, [(-1500, 2000), (500, 2000)])], self.house())
        self.assertEqual((ids(left), out["alone"]), (["0", "1"], 1))
        self.assertEqual([round(cm / 100) for cm, _ in w.networks(left)], [156])

    def test_twice_is_once_and_undo_gives_the_file_back(self):
        rows = [way(0, 0, 0, 1, [(-1000, -1500), (1000, -1500)]), way(1, 1, 1, 2, [(1000, 0), (6000, 0)])]
        with tempfile.TemporaryDirectory() as d:
            os.mkdir(os.path.join(d, "Pedestrians"))
            path = os.path.join(d, "Pedestrians", "M.walkways.csv")
            with open(path, "w", newline="", encoding="utf-8") as f:
                out = csv.DictWriter(f, list(rows[0]))
                out.writeheader()
                out.writerows(rows)

            def read():
                with open(path, "rb") as f:
                    return f.read()

            before = read()

            def run(*more):
                with mock.patch.object(sys, "argv", ["x", "--map", "M", "--content", d, "--buildings", "none", *more]), \
                     mock.patch.object(wow, "triangles", lambda _: iter(block(-1000, 1000, 2000, 4000))), \
                     contextlib.redirect_stdout(io.StringIO()):
                    w.main()
                return read()

            self.assertEqual(run("--dry-run"), before)
            once = run()
            self.assertNotEqual(once, before)
            self.assertEqual(run(), once)
            self.assertEqual(run("--undo"), before)
            self.assertEqual(os.listdir(os.path.join(d, "Pedestrians")), ["M.walkways.csv"])


if __name__ == "__main__":
    unittest.main()
