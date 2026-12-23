// Checks what a driver does with furniture that lies on the road (GTPLooseThings.h).
//   g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/vehicles/wanted_sim/loose_things_test.cpp -o /tmp/loose_things_test && /tmp/loose_things_test
#include "GTPDriveLogic.h"
#include "GTPLooseThings.h"

#include <cmath>
#include <cstdio>
#include <initializer_list>

static int Failures = 0;
#define CHECK(Cond) do { if (!(Cond)) { std::printf("FAIL line %d: %s\n", __LINE__, #Cond); ++Failures; } } while (0)

/** A car of the police at StartKmh, a thing of MassKg 60 m ahead: seconds to be 30 m past it, 20 at most, and the speed it met it at (km/h). */
static float Drive(float MassKg, float StartKmh, bool bRule, float& OutMetAtKmh)
{
	FGTPDriveSettings S;
	GTPDrive::SetPoliceDriving(S);
	std::vector<FGTPDrivePoint> Path;
	for (int I = 0; I <= 60; ++I)
	{
		Path.push_back({5.f * static_cast<float>(I), 0.f});
	}
	const float Dt = 1.f / 60.f;
	float X = 0.f;
	float V = StartKmh / 3.6f;
	int Closest = 0;
	OutMetAtKmh = -1.f;
	for (float T = 0.f; T < 20.f; T += Dt)
	{
		const float Ahead = 60.f - X;
		const bool bThrough = bRule && GTPLoose::DrivenThrough(MassKg, V * 3.6f);
		const float Obstacle = Ahead > 0.f && Ahead < 40.f && !bThrough ? Ahead : -1.f;
		const FGTPDriveCommand C = GTPDrive::Decide(Path, X, 0.f, 0.f, V, 80.f / 3.6f, Obstacle, S, Closest);
		V = std::fmax(0.f, V + (C.Throttle * 5.f - C.Brake * 9.f) * Dt);
		if (Ahead > 0.f && Ahead - V * Dt <= 0.f)
		{
			OutMetAtKmh = V * 3.6f;
		}
		X += V * Dt;
		if (X > 90.f)
		{
			return T;
		}
	}
	return 20.f;
}

int main()
{
	using namespace GTPLoose;
	// A chair, a bin, a sign, a crowd barrier: at any speed. A bench, a traffic light, a lamp: pushed, slowly.
	for (const float Kg : {3.f, 15.f, 25.f, 45.f, 60.f})
	{
		CHECK(DrivenThrough(Kg, 0.f) && DrivenThrough(Kg, 90.f));
	}
	for (const float Kg : {80.f, 90.f, 120.f, 250.f})
	{
		CHECK(DrivenThrough(Kg, 0.f) && DrivenThrough(Kg, -10.f) && DrivenThrough(Kg, 24.f) && !DrivenThrough(Kg, 40.f) && !DrivenThrough(Kg, -40.f));
	}
	// A car, or a mass that is not known: never.
	CHECK(!DrivenThrough(1300.f, 5.f) && !DrivenThrough(-1.f, 5.f));

	float MetAt = 0.f;
	const float Stuck = Drive(25.f, 50.f, false, MetAt);
	CHECK(Stuck >= 20.f && MetAt < 0.f); // as until 23/12: it never gets past a bin
	const float Bin = Drive(25.f, 50.f, true, MetAt);
	CHECK(Bin < 6.f && MetAt > 50.f);
	const float Lamp = Drive(250.f, 50.f, true, MetAt);
	CHECK(Lamp < 10.f && MetAt > 5.f && MetAt < 27.f);
	std::printf("a bin on the road: past it after %.1f s; a street lamp: %.1f s, met at %.0f km/h; before: still there after 20 s\n", static_cast<double>(Bin), static_cast<double>(Lamp), static_cast<double>(MetAt));
	std::printf(Failures ? "%d check(s) failed\n" : "loose things: all checks passed\n", Failures);
	return Failures ? 1 : 0;
}
