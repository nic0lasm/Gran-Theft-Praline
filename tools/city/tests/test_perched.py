"""Street furniture on top of other furniture: which pieces come down, and to what height."""

import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import perched  # noqa: E402

GROUND = [("W1-34", 0.0, 0.0, -80.0), ("W1-34", 190.0, 0.0, -78.0), ("W1-38", 95.0, 0.0, -79.0), ("W1-36", 190.0, 70.0, -78.0)]


class Perched(unittest.TestCase):
    def test_what_stands_on_the_canopy_comes_down(self):
        pieces = [("a", "W1-34", 0.0, 0.0, -80.0), ("b", "W1-34", 190.0, 0.5, 160.0), ("p", "W1-38", 95.0, 0.0, -60.0),
                  ("c", "W1-36", 190.0, 70.0, 158.0)]
        self.assertEqual(perched.perched(pieces, GROUND), [("b", -78.0), ("c", -78.0)])

    def test_nothing_left_after_the_fix(self):
        self.assertEqual(perched.perched([("b", "W1-34", 190.0, 0.5, -78.0)], GROUND), [])

    def test_a_piece_without_its_row_stays(self):
        self.assertEqual(perched.perched([("x", "W1-34", 900.0, 0.0, 300.0), ("y", "W1-21", 0.0, 0.0, 300.0)], GROUND), [])

    def test_a_place_next_to_the_edge_of_a_cell_is_found(self):
        self.assertEqual(perched.perched([("e", "T", 149.0, 0.0, 200.0)], [("T", 151.0, 0.0, 0.0)]), [("e", 0.0)])

    def test_far_from_the_square_the_streets_are_left_alone(self):
        rows = [("W1-01", 465.0, 55761.0, -106.0), ("W1-01", 465.0, -90000.0, -900.0)]
        self.assertEqual(perched.within(rows), rows[:1])


if __name__ == "__main__":
    unittest.main()
