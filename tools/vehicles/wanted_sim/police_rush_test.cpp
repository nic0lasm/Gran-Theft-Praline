// Checks how a police car left behind comes back to the player (GTPPoliceRush.h).
//   g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/vehicles/wanted_sim/police_rush_test.cpp -o /tmp/police_rush_test && /tmp/police_rush_test
#include "GTPPoliceRush.h"

#include <cmath>
#include <cstdio>

static int Failures = 0;
#define CHECK(Cond) do { if (!(Cond)) { std::printf("FAIL line %d: %s\n", __LINE__, #Cond); ++Failures; } } while (0)

using namespace GTPPoliceRush;

/** Seconds to go from 20 to 60 km/h behind a man 120 m ahead who keeps his distance. */
static float PickUp(bool bPushed)
{
	const FSettings S;
	constexpr float Dt = 1.f / 60.f;
	float Kmh = 20.f, Share = 0.f, Seconds = 0.f;
	while (Kmh < 60.f && Seconds < 20.f)
	{
		Share = Step(Share, bPushed ? Wanted(120.f, 50.f, 2, false, true, S) : 0.f, Dt, S);
		Kmh += (3.2f + PullFor(Share, 1.f, 0.f, 0.f, Kmh, 140.f, -1.f, -1.f, 4, S)) * Dt * 3.6f;
		Seconds += Dt;
	}
	return Seconds;
}

int main()
{
	const FSettings S;
	// Far behind a man who drives, out of his sight, his place known: the whole push. Near him, none.
	CHECK(Wanted(120.f, 50.f, 2, false, true, S) == 1.f);
	CHECK(Wanted(55.f, 50.f, 2, false, true, S) == 0.f);
	CHECK(Wanted(72.5f, 50.f, 3, false, true, S) > 0.4f && Wanted(72.5f, 50.f, 3, false, true, S) < 0.6f);
	// He sees it, he is hidden, he walks, or one star: none.
	CHECK(Wanted(120.f, 50.f, 2, true, true, S) == 0.f);
	CHECK(Wanted(120.f, 50.f, 2, false, false, S) == 0.f);
	CHECK(Wanted(120.f, 5.f, 2, false, true, S) == 0.f);
	CHECK(Wanted(120.f, 50.f, 1, false, true, S) == 0.f);
	// It comes in a second and goes in a third of one, never past what is wanted.
	CHECK(std::fabs(Step(0.f, 1.f, 0.1f, S) - 0.1f) < 1e-4f);
	CHECK(Step(0.95f, 1.f, 0.1f, S) == 1.f);
	CHECK(Step(1.f, 0.f, 0.3f, S) < 0.01f);
	CHECK(Step(0.1f, 0.f, 0.1f, S) == 0.f);
	// No push on the brake, without the throttle, in the air, against something, from a standstill, at its top speed.
	CHECK(PullFor(1.f, 1.f, 0.f, 0.f, 50.f, 140.f, -1.f, -1.f, 4, S) == S.Pull);
	CHECK(PullFor(1.f, 1.f, 0.5f, 0.f, 50.f, 140.f, -1.f, -1.f, 4, S) == 0.f);
	CHECK(PullFor(1.f, 0.f, 0.f, 0.f, 50.f, 140.f, -1.f, -1.f, 4, S) == 0.f);
	CHECK(PullFor(1.f, 1.f, 0.f, 0.f, 50.f, 140.f, -1.f, -1.f, 2, S) == 0.f);
	CHECK(PullFor(1.f, 1.f, 0.f, 0.f, 50.f, 140.f, 4.f, -1.f, 4, S) == 0.f);
	CHECK(PullFor(1.f, 1.f, 0.f, 0.f, 50.f, 140.f, -1.f, 4.f, 4, S) == 0.f);
	CHECK(PullFor(1.f, 1.f, 0.f, 0.f, 1.f, 140.f, -1.f, -1.f, 4, S) == 0.f);
	CHECK(PullFor(1.f, 1.f, 0.f, 0.f, 140.f, 140.f, -1.f, -1.f, 4, S) == 0.f);
	// Less of it with the wheels turned, either way.
	CHECK(PullFor(1.f, 1.f, 0.f, 1.f, 30.f, 140.f, -1.f, -1.f, 4, S) < 0.31f * S.Pull);
	CHECK(PullFor(1.f, 1.f, 0.f, -0.5f, 30.f, 140.f, -1.f, -1.f, 4, S) == PullFor(1.f, 1.f, 0.f, 0.5f, 30.f, 140.f, -1.f, -1.f, 4, S));
	// Out of a corner it is back at his speed in less than half the time.
	const float Alone = PickUp(false), Pushed = PickUp(true);
	std::printf("20 to 60 km/h: %.1f s alone, %.1f s pushed\n", static_cast<double>(Alone), static_cast<double>(Pushed));
	CHECK(Pushed < 0.5f * Alone);
	// The traffic on its way goes off the road only with the push on, out of his sight, and never near him.
	const FClearWay Way;
	CHECK(TakesOffWay(0.5f, false, false, 90.f, Way) && !TakesOffWay(0.f, false, false, 90.f, Way));
	CHECK(!TakesOffWay(1.f, true, false, 90.f, Way) && !TakesOffWay(1.f, false, true, 90.f, Way) && !TakesOffWay(1.f, false, false, 50.f, Way));
	CHECK(ClearedAheadM(0.f, Way) == Way.LeastM && ClearedAheadM(-3.f, Way) == Way.LeastM && ClearedAheadM(40.f, Way) == Way.MostM);
	CHECK(std::fabs(ClearedAheadM(15.f, Way) - 37.5f) < 0.01f);
	// Made behind him it rolls at his speed, unless a bend or a car is close ahead.
	CHECK(RollFor(80.f, 40.f, -1.f, 0.f, 6.f) == 80.f);
	CHECK(std::fabs(RollFor(80.f, 10.f, -1.f, 0.f, 6.f) - 36.f) < 0.01f);
	CHECK(RollFor(80.f, 40.f, 15.f, 0.f, 6.f) < 40.f);
	CHECK(RollFor(80.f, 40.f, 15.f, 10.f, 6.f) > 50.f);
	CHECK(RollFor(80.f, 40.f, 2.f, 0.f, 6.f) == 0.f);
	std::printf(Failures ? "FAILED (%d)\n" : "OK\n", Failures);
	return Failures ? 1 : 0;
}
