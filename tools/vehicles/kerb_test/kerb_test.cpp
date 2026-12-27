// Checks of the mission parking spot logic (GTPKerbSpot.h), no engine needed:
//   g++ -std=c++17 -I GranTheftPraline/Source/GranTheftPraline/Public tools/vehicles/kerb_test/kerb_test.cpp -o kerb_test && ./kerb_test
#include "GTPKerbSide.h"
#include "GTPKerbSpot.h"

#include <cstdio>

static int Failures = 0;

static void Check(bool bOk, const char* What)
{
	std::printf("%s %s\n", bOk ? "ok  " : "FAIL", What);
	if (!bOk)
	{
		++Failures;
	}
}

static bool Near(float A, float B, float Tolerance = 0.01f)
{
	return std::fabs(A - B) <= Tolerance;
}

int main()
{
	using namespace GTPKerb;
	FSpot Spot;
	Check(SpotBeside({0.f, 0.f}, {1000.f, 0.f}, 250.f, Spot), "a spot beside a segment along +X");
	Check(Near(Spot.Position.X, 500.f) && Near(Spot.Position.Y, 250.f), "middle of the segment, 250 to the right (+Y)");
	Check(Near(Spot.YawDegrees, 0.f), "faces the travel direction");
	Check(SpotBeside({0.f, 0.f}, {0.f, 1000.f}, 250.f, Spot), "a spot beside a segment along +Y");
	Check(Near(Spot.Position.X, -250.f) && Near(Spot.Position.Y, 500.f), "right of +Y is -X");
	Check(Near(Spot.YawDegrees, 90.f), "yaw 90 along +Y");
	Check(!SpotBeside({5.f, 5.f}, {5.f, 5.f}, 250.f, Spot), "no spot on a zero-length segment");

	const std::vector<std::vector<FPoint2>> Lanes = {
		{{0.f, 0.f}, {1000.f, 0.f}, {2000.f, 0.f}},
		{{0.f, 5000.f}, {1000.f, 5000.f}},
		{{3000.f, 0.f}},
	};
	const std::vector<FSegmentRef> Found = SegmentsNear(Lanes, {1600.f, 0.f}, 1200.f);
	Check(Found.size() == 2, "two segments within the radius, none of a far lane or a one-point lane");
	Check(!Found.empty() && Found[0].Lane == 0 && Found[0].Point == 1, "nearest first");
	Check(Found.size() == 2 && Found[1].Point == 0 && Found[0].Distance <= Found[1].Distance, "then the next nearest");
	Check(SegmentsNear(Lanes, {0.f, 0.f}, 10.f).empty(), "nothing when no middle is inside the radius");

	Check(Near(DistanceToSegment({500.f, 300.f}, {0.f, 0.f}, {1000.f, 0.f}), 300.f), "distance to a segment, beside it");
	Check(Near(DistanceToSegment({-300.f, 400.f}, {0.f, 0.f}, {1000.f, 0.f}), 500.f), "distance to a segment, past its end");

	// Two lanes the same way, 3 m apart (gate 59: a car parked beside one lane stood on the next one).
	const std::vector<std::vector<FPoint2>> TwoLanes = {
		{{0.f, 0.f}, {400.f, 0.f}, {800.f, 0.f}},
		{{0.f, 300.f}, {400.f, 300.f}, {800.f, 300.f}},
	};
	const std::vector<FSegmentRef> Nearby = SegmentsNear(TwoLanes, {400.f, 150.f}, 2000.f);
	Check(SpotBeside(TwoLanes[0][0], TwoLanes[0][1], 250.f, Spot) && !IsClearOfLanes(TwoLanes, Nearby, Spot.Position, 210.f),
		"a spot beside the left lane is on the right lane: left out");
	Check(SpotBeside(TwoLanes[1][0], TwoLanes[1][1], 250.f, Spot) && IsClearOfLanes(TwoLanes, Nearby, Spot.Position, 210.f),
		"a spot beside the right lane is clear of both");
	Check(IsClearOfLanes(TwoLanes, {}, {0.f, 0.f}, 210.f), "no segment near: clear");

	Check(Near(SegmentDistance({0.f, 0.f}, {100.f, 0.f}, {50.f, -50.f}, {50.f, 50.f}), 0.f), "crossing segments: 0 apart");
	Check(Near(SegmentDistance({0.f, 0.f}, {100.f, 0.f}, {0.f, 300.f}, {100.f, 300.f}), 300.f), "parallel segments 300 apart");
	Check(Near(SegmentDistance({0.f, 0.f}, {100.f, 0.f}, {130.f, -40.f}, {130.f, 40.f}), 30.f), "a segment past the end of the other");

	FPoint2 Corners[4];
	Footprint({{0.f, 0.f}, 0.f}, 230.f, 210.f, 95.f, Corners);
	Check(Near(Corners[0].X, 230.f) && Near(Corners[0].Y, 95.f) && Near(Corners[2].X, -210.f) && Near(Corners[2].Y, -95.f),
		"footprint along +X: front 230 ahead, back 210 behind, 95 to each side");
	Footprint({{0.f, 0.f}, 90.f}, 230.f, 230.f, 95.f, Corners);
	Check(Near(Corners[0].X, -95.f, 0.1f) && Near(Corners[0].Y, 230.f, 0.1f), "footprint along +Y: the front right corner is at -X");

	// Gate 62: a Clio parked beside one lane, its centre 226 cm from another lane that crosses ahead of it.
	const std::vector<std::vector<FPoint2>> Crossing = {
		{{0.f, 0.f}, {400.f, 0.f}, {800.f, 0.f}, {1200.f, 0.f}, {1600.f, 0.f}, {2000.f, 0.f}, {2400.f, 0.f}, {2800.f, 0.f}},
		{{2426.f, -1000.f}, {2426.f, -600.f}, {2426.f, -200.f}, {2426.f, 200.f}, {2426.f, 600.f}, {2426.f, 1000.f}},
	};
	const std::vector<FSegmentRef> AroundCrossing = SegmentsNear(Crossing, {2200.f, 250.f}, 2000.f);
	Check(SpotBeside(Crossing[0][5], Crossing[0][6], 250.f, Spot) && Near(Spot.Position.X, 2200.f) && Near(Spot.Position.Y, 250.f),
		"the spot beside the sixth segment, 250 to its right");
	Check(IsClearOfLanes(Crossing, AroundCrossing, Spot.Position, 210.f), "its centre is 226 from the crossing lane: the old check let it by");
	Check(!IsBodyClearOfLanes(Crossing, AroundCrossing, Spot, 230.f, 230.f, 95.f, 130.f, 0), "its bonnet is over the crossing lane: left out");
	Check(IsBodyClearOfLanes(TwoLanes, Nearby, {{400.f, 550.f}, 0.f}, 230.f, 230.f, 95.f, 130.f, 1),
		"beside the right of two lanes 3 m apart: its body is 455 from the left one, clear");
	Check(IsBodyClearOfLanes(TwoLanes, Nearby, {{400.f, 550.f}, 0.f}, 230.f, 230.f, 120.f, 130.f, 1),
		"a van as wide: the lane it is parked beside is not checked, it is 130 from it by construction");

	// A straight lane of 40 m, points 4 m apart.
	std::vector<FPoint2> Straight;
	for (int I = 0; I <= 10; ++I)
	{
		Straight.push_back({400.f * I, 0.f});
	}
	FLaneAround Around = LaneAroundSpot(Straight, 1, 1200.f);
	Check(Near(Around.FromStart, 600.f) && Near(Around.ToEnd, 3400.f), "second segment: 6 m from the start, 34 m to the end");
	Around = LaneAroundSpot(Straight, 5, 1200.f);
	Check(Near(Around.FromStart, 2200.f) && Near(Around.ToEnd, 1800.f) && Near(Around.TowardKerb, 0.f), "middle of a straight: nothing towards the kerb");
	// The same lane bending to the right (+Y) from its eighth point: 1 m to the right 10 m after the spot's middle, 2 m at 14 m.
	std::vector<FPoint2> Bending = Straight;
	Bending[7].Y = 50.f;
	Bending[8].Y = 100.f;
	Bending[9].Y = 200.f;
	Bending[10].Y = 300.f;
	Around = LaneAroundSpot(Bending, 5, 1200.f);
	Check(Near(Around.TowardKerb, 100.f), "a bend to the right: the points within 12 m come 1 m towards the kerb");
	Around = LaneAroundSpot(Bending, 2, 1200.f);
	Check(Near(Around.TowardKerb, 0.f), "the same bend more than 12 m ahead is not counted");
	// Bending to the left (-Y): away from a car parked on the right.
	for (FPoint2& P : Bending)
	{
		P.Y = -P.Y;
	}
	Around = LaneAroundSpot(Bending, 5, 1200.f);
	Check(Near(Around.TowardKerb, 0.f), "a bend to the left goes away from the kerb");
	Check(Near(LaneAroundSpot(Straight, 10, 1200.f).ToEnd, 0.f) && Near(LaneAroundSpot({{0.f, 0.f}}, 0, 1200.f).FromStart, 0.f),
		"no segment there: nothing");

	// The line of the filmed flight is kept clear as the lanes are, with its own clearance (ParkFlightClearance, 340 cm).
	// Gate 91: a row of parked cars 2.4 m to the right of the line in the rue Bellecordiere. A line of two streets
	// that meet at a corner: clear of it 3.5 m beside either, not at 2.4 m, nor in the inside of the corner.
	{
		const std::vector<std::vector<FPoint2>> FlightLines = {{{0.f, 0.f}, {1000.f, 0.f}, {2000.f, 0.f}}, {{2000.f, 0.f}, {2000.f, 1000.f}}};
		const std::vector<FSegmentRef> FlightNearby = SegmentsNear(FlightLines, {1000.f, 0.f}, 3000.f);
		Check(FlightNearby.size() == 3, "the three segments of the two lines are near");
		Check(!IsClearOfLanes(FlightLines, FlightNearby, {500.f, 240.f}, 340.f), "2.4 m beside the flight's line: no spot");
		Check(IsClearOfLanes(FlightLines, FlightNearby, {500.f, 350.f}, 340.f), "3.5 m beside it: a spot");
		Check(!IsClearOfLanes(FlightLines, FlightNearby, {1700.f, 350.f}, 340.f), "3.5 m beside one street, 3 m from the other: no spot");
		Check(IsClearOfLanes({}, SegmentsNear({}, {0.f, 0.f}, 3000.f), {0.f, 0.f}, 340.f), "a map without a flight circuit: every spot");
	}

	// Two cars never on the same spot (13 runs of 15 had one parked on another's roof).
	{
		const FBody Parked = {{{4786.f, 48690.f}, 90.f}, 230.f, 230.f, 95.f};
		FBody Second = Parked;
		Check(AreBodiesTooClose(Second, Parked, 40.f), "the same spot: taken");
		Second.Spot.YawDegrees = -90.f;
		Check(AreBodiesTooClose(Second, Parked, 40.f), "the same spot, facing the other way: taken");
		Second = Parked;
		Second.Spot.Position.Y += 400.f;
		Check(AreBodiesTooClose(Second, Parked, 40.f), "the next lane segment, 4 m on: the two cars overlap");
		Second.Spot.Position.Y = Parked.Spot.Position.Y + 480.f;
		Check(AreBodiesTooClose(Second, Parked, 40.f), "20 cm from bumper to bumper: too close");
		Second.Spot.Position.Y = Parked.Spot.Position.Y + 800.f;
		Check(!AreBodiesTooClose(Second, Parked, 40.f), "two segments on, 3.4 m between them: free");
		Second = Parked;
		Second.Spot.Position.X += 250.f;
		Check(!AreBodiesTooClose(Second, Parked, 40.f), "a car on the lane beside, 60 cm between the doors: free");
		Second = {{{4786.f + 380.f, 48690.f}, 45.f}, 230.f, 230.f, 95.f};
		Check(!AreBodiesTooClose(Second, Parked, 40.f) && !AreBodiesTooClose(Parked, Second, 40.f), "a car at 45 degrees, 3.8 m aside: free, both ways round");
		Second.Spot.Position.X = 4786.f + 250.f;
		Check(AreBodiesTooClose(Second, Parked, 40.f) && AreBodiesTooClose(Parked, Second, 40.f), "the same 2.5 m aside: its corner reaches the parked one");
	}

	// Against the kerb of the rue Edouard-Herriot (the two pavements of the map there), and the driver on the pavement.
	{
		GTPWalk::FGraph Walkways;
		const auto Add = [&Walkways](GTPWalk::EKind Kind, float WidthCm, std::vector<GTPWalk::FPoint> Points)
		{
			GTPWalk::FEdge Edge;
			Edge.Kind = Kind;
			Edge.Width = WidthCm;
			Edge.Points = std::move(Points);
			Walkways.Edges.push_back(Edge);
		};
		Add(GTPWalk::EKind::Sidewalk, 200.f, {{3940.f, 40400.f}, {3900.f, 43900.f}, {3830.f, 47300.f}});
		Add(GTPWalk::EKind::Sidewalk, 200.f, {{4920.f, 40500.f}, {4900.f, 43900.f}, {4840.f, 47300.f}});
		Add(GTPWalk::EKind::Join, 200.f, {{4700.f, 40500.f}, {4700.f, 47300.f}});
		Add(GTPWalk::EKind::Sidewalk, 200.f, {{4000.f, 43700.f}, {5000.f, 43700.f}});
		const GTPKerbSide::FPavement North = GTPKerbSide::RightOf(Walkways, {4580.f, 43700.f}, -90.f, 700.f);
		Check(North.bFound && std::fabs(North.DistanceCm - 321.f) < 3.f, "a car that faces north: the pavement on the east side, 3.2 m from it");
		const float Shift = GTPKerbSide::ToKerb(North, 92.f, 25.f, 200.f);
		Check(std::fabs(Shift - 104.f) < 4.f, "it goes a metre further, 25 cm from the kerb");
		const GTPWalk::FPoint Man = GTPKerbSide::StandsOn(North, 92.f, 0.f, 100.f);
		Check(Man.X > 4580.f + Shift + 92.f + 100.f && Man.X < 5050.f && std::fabs(Man.Y - 43800.f) < 5.f, "the driver stands on the pavement, clear of the car and of the wall");
		const GTPKerbSide::FPavement South = GTPKerbSide::RightOf(Walkways, {4200.f, 43700.f}, 90.f, 700.f);
		Check(South.bFound && South.Middle.X < 3950.f && South.Away.X < -0.9f, "a car that faces south: the pavement on the west side");
		Check(!GTPKerbSide::RightOf(Walkways, {4580.f, 43700.f}, -90.f, 200.f).bFound, "none within two metres");
		Check(!GTPKerbSide::RightOf(Walkways, {4580.f, 60000.f}, -90.f, 700.f).bFound, "none beside a car past the end of the street");
		Check(GTPKerbSide::ToKerb(GTPKerbSide::FPavement(), 92.f, 25.f, 200.f) == 0.f, "no pavement known: it stays where it is");
		const GTPKerbSide::FPavement Close = GTPKerbSide::RightOf(Walkways, {4800.f, 43700.f}, -90.f, 700.f);
		Check(Close.bFound && GTPKerbSide::ToKerb(Close, 92.f, 25.f, 200.f) == 0.f, "half on the pavement already: it stays there");
		// The first game played (27 December): the van stood on the walkway's own line, 2 cm to its left, and no pavement was found.
		const GTPKerbSide::FPavement On = GTPKerbSide::RightOf(Walkways, {4903.f, 43701.f}, -90.f, 700.f);
		Check(On.bFound && std::fabs(On.DistanceCm) < 5.f && GTPKerbSide::ToKerb(On, 92.f, 25.f, 200.f) == 0.f, "on the pavement's middle line: found, and it stays there");
		const GTPWalk::FPoint Beside = GTPKerbSide::StandsOn(On, 92.f, 0.f, 100.f);
		Check(Beside.X > 4903.f + 92.f + 40.f && Beside.X < 5060.f, "its driver stands clear of it, on the side of the fronts");
		Check(!GTPKerbSide::RightOf(Walkways, {5080.f, 43700.f}, -90.f, 700.f).bFound, "past the pavement: none on the right");
	}

	std::printf("%d failure(s)\n", Failures);
	return Failures == 0 ? 0 : 1;
}
