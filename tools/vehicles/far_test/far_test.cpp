// Checks of the far traffic logic (GTPTrafficFar.h), no engine needed:
//   g++ -std=c++17 -I GranTheftPraline/Source/GranTheftPraline/Public tools/vehicles/far_test/far_test.cpp -o far_test && ./far_test
#include "GTPTrafficFar.h"
#include "GTPTrafficGhost.h"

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
	const GTPFar::FLanePath Lane = GTPFar::MakeLanePath({{0.f, 0.f}, {30.f, 0.f}, {30.f, 40.f}});
	Check(Near(Lane.Length, 70.f), "lane length is the sum of its segments");
	Check(Near(GTPFar::DistanceOnLane(Lane, 1, 10.f), 40.f), "distance on lane = start of the point + along");
	Check(Near(GTPFar::DistanceOnLane(Lane, 5, 0.f), 70.f), "distance on lane clamps past the end");

	Check(Near(GTPFar::GapAhead(10.f, {5.f, 25.f, 40.f}), 15.f), "gap ahead takes the nearest car in front");
	Check(GTPFar::GapAhead(50.f, {5.f, 25.f}) < 0.f, "no car ahead: negative gap");
	Check(GTPFar::GapAhead(10.f, {10.f}) < 0.f, "a car does not see itself");

	Check(Near(GTPFar::WantSpeed(13.9f, -1.f, -1.f, 8.f, 3.f), 13.9f), "free road: lane limit");
	Check(Near(GTPFar::WantSpeed(13.9f, 8.f, -1.f, 8.f, 3.f), 0.f), "at the minimum gap: stop");
	Check(Near(GTPFar::WantSpeed(13.9f, 14.f, -1.f, 8.f, 3.f), 6.f), "6 m of room at 3 m/s2: 6 m/s");
	Check(Near(GTPFar::WantSpeed(13.9f, -1.f, 0.f, 8.f, 3.f), 0.f), "at the red light: stop");
	Check(GTPFar::WantSpeed(13.9f, 100.f, 6.f, 8.f, 3.f) < 6.1f, "the nearer of gap and light wins");

	using GTPFar::EAction;
	Check(GTPFar::Decide(8000.f, true, true, false, 9000.f, 5000.f, 25000.f) == EAction::Promote, "close and a driven car free: promote");
	Check(GTPFar::Decide(8000.f, true, false, false, 9000.f, 5000.f, 25000.f) == EAction::Keep, "close, none free, seen: keep");
	Check(GTPFar::Decide(4000.f, false, false, false, 9000.f, 5000.f, 25000.f) == EAction::Relocate, "very close, none free, unseen: relocate");
	Check(GTPFar::Decide(4000.f, true, false, false, 9000.f, 5000.f, 25000.f) == EAction::Keep, "very close but seen: never vanish in view");
	Check(GTPFar::Decide(30000.f, false, false, false, 9000.f, 5000.f, 25000.f) == EAction::Relocate, "too far and unseen: relocate");
	Check(GTPFar::Decide(15000.f, false, false, true, 9000.f, 5000.f, 25000.f) == EAction::Relocate, "dead end, unseen: relocate");
	Check(GTPFar::Decide(15000.f, false, false, false, 9000.f, 5000.f, 25000.f) == EAction::Keep, "in the far ring: keep");
	Check(GTPFar::OnThePlayer(300.f), "3 m from the player: in its car, no handover there");
	Check(GTPFar::OnThePlayer(690.f), "two car halves and a margin: still on the player");
	Check(!GTPFar::OnThePlayer(900.f), "9 m from the player: a car length of room, handed over as usual");

	Check(GTPFar::PickSwap({3000.f, 12000.f, 20000.f}, 9000.f, 8000.f) == 2, "swap with the farthest driven car");
	Check(GTPFar::PickSwap({3000.f, 6000.f}, 9000.f, 8000.f) == -1, "no driven car past the ghost distance: no swap");
	Check(GTPFar::PickSwap({9500.f}, 9000.f, 9800.f) == -1, "never swap with a car nearer than the far car");

	// A far car driven along the lane with the ghost step reaches the end and stops there.
	int Index = 0;
	float Along = 0.f;
	FGTPDrivePoint Position;
	float Yaw = 0.f;
	bool bMoving = true;
	for (int Step = 0; Step < 200 && bMoving; ++Step)
	{
		bMoving = GTPGhost::Advance(Lane.Points, Index, Along, 0.5f, Position, Yaw);
	}
	Check(!bMoving && Near(Position.X, 30.f) && Near(Position.Y, 40.f), "slides to the end of the lane, then reports it");
	Check(Near(GTPFar::DistanceOnLane(Lane, Index, Along), 70.f), "distance on lane at the end = lane length");

	// Lanes worth trying for a spawn in the ring around the player.
	Check(GTPFar::BoxTouchesRing(100.f, -10.f, 200.f, 10.f, 0.f, 0.f, 50.f, 150.f), "a lane crossing the ring is kept");
	Check(!GTPFar::BoxTouchesRing(300.f, -10.f, 400.f, 10.f, 0.f, 0.f, 50.f, 150.f), "a lane beyond the ring is left out");
	Check(!GTPFar::BoxTouchesRing(-10.f, -10.f, 10.f, 10.f, 0.f, 0.f, 50.f, 150.f), "a lane inside the inner circle is left out");
	Check(GTPFar::BoxTouchesRing(-100.f, -100.f, 100.f, 100.f, 0.f, 0.f, 50.f, 150.f), "a lane around the player that reaches the ring is kept");

	// Which far cars are moved this frame.
	{
		GTPFar::FMoving Rules;
		GTPFar::FEye Eye; // at the origin, looks along X, 90 degrees wide, 1920 pixels
		const GTPFar::FStand Ahead{12000.f, 0.f, 0.f, 0.f};
		const GTPFar::FStand Behind{-12000.f, 0.f, 0.f, 0.f};
		Check(!GTPFar::MustMove(Rules, Eye, Ahead, Ahead), "a car that stands at a light is not moved again");
		Check(GTPFar::MustMove(Rules, Eye, Ahead, {12000.f, 15.f, 0.f, 0.f}), "50 km/h at 90 frames a second, 120 m ahead: moved at each frame");
		Check(!GTPFar::MustMove(Rules, Eye, Ahead, {12000.f, 3.f, 0.f, 0.f}), "a quarter of a pixel: not yet");
		Check(!GTPFar::MustMove(Rules, Eye, Behind, {-12000.f, 400.f, 0.f, 0.f}), "behind him, 4 m late: nobody sees it");
		Check(GTPFar::MustMove(Rules, Eye, Behind, {-12000.f, 600.f, 0.f, 0.f}), "behind him, 6 m late: moved");
		Check(GTPFar::MustMove(Rules, Eye, {7000.f, 12000.f, 0.f, 0.f}, {7100.f, 12000.f, 0.f, 0.f}), "60 degrees aside, past the edge of the picture: in the margin, moved as one that shows");
		Check(GTPFar::MustMove(Rules, Eye, Ahead, {12000.f, 0.f, 0.f, 3.f}), "it turns on the spot: its ends show");
		Check(!GTPFar::MustMove(Rules, Eye, {12000.f, 0.f, 0.f, 359.99f}, {12000.f, 0.f, 0.f, 0.f}), "from 359.99 to 0 degrees is no turn");
		Rules.bOnlyWhatShows = false;
		Check(GTPFar::MustMove(Rules, Eye, Ahead, Ahead), "-FarMoving=0: each of them at each frame");
		Rules.bOnlyWhatShows = true;

		// Thirty cars at 30 km/h, 90 to 150 m all round, for 20 seconds while he turns round once: how many are moved a
		// frame, and how far out of place is the worst that shows.
		int Moves = 0;
		float Worst = 0.f;
		GTPFar::FStand Drawn[30];
		const int Frames = 1800;
		for (int Frame = 0; Frame < Frames; ++Frame)
		{
			const float Look = 6.2831853f * static_cast<float>(Frame) / static_cast<float>(Frames);
			Eye.LookX = std::cos(Look);
			Eye.LookY = std::sin(Look);
			for (int Car = 0; Car < 30; ++Car)
			{
				const float Round = 0.2094395f * static_cast<float>(Car), Far = 9000.f + 200.f * static_cast<float>(Car);
				const float Gone = 833.f * static_cast<float>(Frame) / 90.f;
				const GTPFar::FStand Now{Far * std::cos(Round) - Gone * std::sin(Round), Far * std::sin(Round) + Gone * std::cos(Round), 0.f, 0.f};
				if (Frame == 0 || GTPFar::MustMove(Rules, Eye, Drawn[Car], Now))
				{
					Drawn[Car] = Now;
					++Moves;
				}
				GTPFar::FMoving Picture;
				Picture.Margin = 0.f;
				if (GTPFar::IsInPicture(Picture, Eye, Now.X, Now.Y))
				{
					const float Off = std::hypot(Now.X - Drawn[Car].X, Now.Y - Drawn[Car].Y) * Eye.PixelsAtMetre / std::hypot(Now.X, Now.Y);
					Worst = std::fmax(Worst, Off);
				}
			}
		}
		const float PerFrame = static_cast<float>(Moves) / static_cast<float>(Frames);
		std::printf("far cars moved a frame: %.1f of 30, the worst in the picture %.2f pixel off\n", static_cast<double>(PerFrame), static_cast<double>(Worst));
		Check(PerFrame < 14.f, "less than half of them are moved");
		Check(Worst <= Rules.Pixels, "nobody sees one out of its place");
	}

	std::printf("%s (%d failure%s)\n", Failures == 0 ? "PASS" : "FAIL", Failures, Failures == 1 ? "" : "s");
	return Failures == 0 ? 0 : 1;
}
