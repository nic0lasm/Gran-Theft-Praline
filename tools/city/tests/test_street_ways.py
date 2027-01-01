"""A street opened to the cars and the passers-by: links, pavements, place, and the files given back."""

import csv
import json
import os
import subprocess
import sys
import tempfile
import unittest

CITY = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, CITY)
import street_ways as sw  # noqa: E402

LANES = ("lane_id,road_id,name,speed_kmh,width_m,points_ue_cm,next,from_junction,to_junction\r\n"
         "7,A,R DU HAUT,30,3.5,0 -3000;0 0,,2,-1\r\n"
         "9,B,R DU BAS,30,3.5,0 6000;0 9000,,-1,3\r\n")
WALKS = "edge_id,road_id,kind,node_a,node_b,width_m,points_ue_cm\r\n4,A,0,11,12,2.00,450 -3000;450 -300\r\n"
PARKED = "x_cm,y_cm,yaw_deg,road_id\r\n1,2,3.0,A\r\n"
ROADS = [dict(id="ROUTE01", pts=[(0.0, 0.0), (0.0, 60.0)])]
WALLS = [(-6.0, 2.0, -6.0, 58.0), (6.0, 2.0, 6.0, 58.0)]
SPEC = dict(width=3.5, speed=20, roads={"01": dict(name="R NEUVE")}, place=dict(width=2.2, ends=[[3.1, 20.0], [3.1, 27.0]]),
            parked=[dict(line=[[3.0, 35.0], [3.0, 50.0]], every=6.0, empty=[1])])


def rows(text):
    return list(csv.DictReader(text.splitlines()))


def make(things=(), spec=SPEC, walls=WALLS):
    return sw.build(spec, ROADS, walls, list(things), rows(LANES), rows(WALKS))


class Ways(unittest.TestCase):
    def test_the_lane_goes_on_into_the_city_and_the_city_into_it(self):
        out = make()
        self.assertEqual(out["problems"], [])
        self.assertEqual([(w["id"], w["next"]) for w in out["lanes"]], [("+0", ["9"])])
        self.assertEqual([k[:2] for k in out["links"]], [["7", "+0"]])
        lanes, _ = sw.add_rows(dict(out, parked=[]), rows(LANES), rows(WALKS))
        self.assertEqual([r["lane_id"] for r in lanes], ["7", "9", "10"])
        self.assertEqual((lanes[0]["next"], lanes[2]["next"]), ("10", "9"))

    def test_a_pavement_runs_along_each_wall_and_joins_the_one_of_the_city(self):
        out = make()
        long = [w for w in out["walks"] if sw.math.dist(w["points"][0], w["points"][-1]) > 40]
        self.assertEqual(sorted(round(w["points"][0][0], 1) for w in long), [-4.8, 4.8])
        self.assertTrue(any("12" in (w["a"], w["b"]) for w in out["walks"]))
        self.assertTrue(any(w["kind"] == 3 and abs(w["points"][0][0] - w["points"][1][0]) > 9 for w in out["walks"]))   # a crossing

    def test_a_thing_on_the_pavement_is_walked_round(self):
        out = make([("W1-04", 4.8, 45.0, 0.3)])
        self.assertEqual(out["problems"], [])
        line = next(w["points"] for w in out["walks"] if w["points"][0][0] > 4 and sw.math.dist(w["points"][0], w["points"][-1]) > 40)
        self.assertGreater(min(sw.off((4.8, 45.0), a, b) for a, b in zip(line, line[1:])), 0.79)

    def test_what_stands_in_the_way_is_said(self):
        self.assertIn("lane 01", " ".join(make([("W1-01", 0.5, 30.0, 0.9)])["problems"]))
        self.assertIn("place", " ".join(make([("W1-01", 3.0, 24.0, 0.3)])["problems"]))
        near = dict(SPEC, place=dict(width=2.2, ends=[[1.5, 20.0], [1.5, 27.0]]))
        self.assertIn("m from the lane", " ".join(make(spec=near)["problems"]))
        self.assertIn("ends nowhere", " ".join(sw.build(SPEC, ROADS, WALLS, [], rows(LANES)[:1], rows(WALKS))["problems"]))

    def test_cars_are_parked_along_the_kerb_with_places_left_empty(self):
        self.assertEqual(make()["parked"], [[3.0, 35.0, 90.0], [3.0, 47.0, 90.0]])

    def test_twice_is_once_and_undo_gives_the_files_back(self):
        with tempfile.TemporaryDirectory() as d:
            paths = [(os.path.join(d, f), t) for f, t in (("Traffic/M.lanes.csv", LANES), ("Pedestrians/M.walkways.csv", WALKS),
                                                          ("Traffic/M.parking.csv", PARKED))]
            for p, text in paths:
                os.makedirs(os.path.dirname(p), exist_ok=True)
                with open(p, "w", newline="", encoding="utf-8") as f:
                    f.write(text)
            ways = os.path.join(d, "ways.json")
            with open(ways, "w", encoding="utf-8") as f:
                json.dump(dict(make(), name="neuve"), f)

            def run(*more):
                subprocess.run([sys.executable, os.path.join(CITY, "street_ways.py"), "apply", ways, "--map", "M", "--content", d, *more],
                               check=True, capture_output=True)
                out = []
                for p, _ in paths:
                    with open(p, newline="", encoding="utf-8") as f:
                        out.append(f.read())
                return out
            self.assertEqual(run("--dry-run"), [LANES, WALKS, PARKED])
            once = run()
            self.assertNotEqual(once, [LANES, WALKS, PARKED])
            self.assertEqual(run(), once)
            self.assertEqual(run("--undo"), [LANES, WALKS, PARKED])


class RueDeBrest(unittest.TestCase):
    def test_the_loop_closes(self):
        with open(os.path.join(CITY, "street_ways", "rue-de-brest.json"), encoding="utf-8") as f:
            spec = json.load(f)
        self.assertGreaterEqual(spec["width"], 3.5)
        (ax, ay), (bx, by) = spec["place"]["ends"]
        self.assertGreaterEqual(sw.math.dist((ax, ay), (bx, by)), 7.0)
        self.assertLess(sw.math.dist(((ax + bx) / 2, (ay + by) / 2), (-20.5, 23.4)), 15.0)       # the door of the shop


if __name__ == "__main__":
    unittest.main()
