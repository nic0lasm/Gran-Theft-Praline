// Checks which touch of the player's car is a crime (GTPCarCrash.h, the header the game compiles).
//   g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/vehicles/wanted_sim/car_crash_test.cpp -o /tmp/car_crash_test && /tmp/car_crash_test
#include "GTPCarCrash.h"
#include "GTPWantedLogic.h"

#include <cstdio>

using namespace GTPCarCrash;

static int Failures = 0;
#define CHECK(Cond) do { if (!(Cond)) { std::printf("FAIL line %d: %s\n", __LINE__, #Cond); ++Failures; } } while (0)

/** Speeds in km/h, the other body ahead of him along X unless told. */
static FVerdict Touching(float MineX, float MineY, float OtherX, float OtherY, EOther Other = EOther::Car, float TowardX = 1.f, float TowardY = 0.f)
{
	return Judge({MineX / 3.6f, MineY / 3.6f, OtherX / 3.6f, OtherY / 3.6f, TowardX, TowardY}, Other);
}

int main()
{
	// Into a car that stands: a bump, then a crash. The length of the line does not count.
	CHECK(!Touching(20.f, 0.f, 0.f, 0.f).bCrime);
	CHECK(Touching(45.f, 0.f, 0.f, 0.f).bCrime);
	CHECK(Touching(45.f, 0.f, 0.f, 0.f, EOther::Car, 300.f).bCrime);
	CHECK(std::fabs(Touching(45.f, 0.f, 0.f, 0.f, EOther::Car, 300.f).ClosingKmh - 45.f) < 0.01f);
	// Backing into the car behind at 15 km/h.
	CHECK(!Touching(-15.f, 0.f, 0.f, 0.f, EOther::Car, -1.f).bCrime);
	// Along a parked car at 45 km/h, the side against its side.
	CHECK(!Touching(45.f, 3.f, 0.f, 0.f, EOther::Car, 0.f, 1.f).bCrime);
	// He stops at a light and is run into: not his doing, by a police car no more.
	CHECK(!Touching(0.f, 0.f, 50.f, 0.f, EOther::Car, -1.f).bCrime);
	CHECK(!Touching(30.f, 0.f, 90.f, 0.f, EOther::Police, -1.f).bCrime);
	// Head on: whoever was the faster.
	CHECK(Touching(40.f, 0.f, -30.f, 0.f).bCrime);
	CHECK(!Touching(30.f, 0.f, -40.f, 0.f).bCrime);
	// Into the back of a car that drives nearly as fast, then of one that crawls.
	CHECK(!Touching(60.f, 0.f, 45.f, 0.f).bCrime);
	CHECK(Touching(60.f, 0.f, 10.f, 0.f).bCrime);
	// A police car takes less.
	CHECK(Touching(20.f, 0.f, 0.f, 0.f, EOther::Police).bCrime);
	CHECK(!Touching(8.f, 0.f, 0.f, 0.f, EOther::Police).bCrime);
	// Somebody on foot: run into at 13 km/h is one, as before; walking into the side of the car is not.
	CHECK(Touching(13.f, 0.f, 0.f, 0.f, EOther::Person).bCrime);
	CHECK(!Touching(30.f, 0.f, 0.f, -6.f, EOther::Person, 0.f, 1.f).bCrime);
	// No line: nothing.
	CHECK(!Touching(80.f, 0.f, 0.f, 0.f, EOther::Car, 0.f, 0.f).bCrime);

	// The thirteen touches of the missions of 25 December (time, the highest speed the log gives within a second of the
	// touch, taken as closing in straight), with the crimes of before then now. The four plays with one, a clean slate before each.
	struct FSeen { int Play; float Time, Kmh; };
	const FSeen Seen[] = {{1, 0.f, 11.f}, {1, 35.f, 20.f}, {2, 0.f, 14.f}, {2, 7.f, 22.f}, {2, 12.f, 7.f}, {2, 14.f, 27.f}, {2, 14.5f, 27.f},
		{2, 16.f, 22.f}, {2, 16.5f, 22.f}, {3, 0.f, 16.f}, {3, 1.f, 16.f}, {4, 0.f, 38.f}, {4, 8.f, 18.f}};
	int StarsBefore = 0, StarsNow = 0;
	for (int Play = 1; Play <= 4; ++Play)
	{
		FGTPWantedState Before, Now;
		for (const FSeen& One : Seen)
		{
			if (One.Play == Play)
			{
				Before.AddCrime(EGTPCrimeKind::HitVehicle, One.Time);
				if (Touching(One.Kmh, 0.f, 0.f, 0.f).bCrime)
				{
					Now.AddCrime(EGTPCrimeKind::HitVehicle, One.Time);
				}
			}
		}
		StarsBefore += Before.GetStars() > 0 ? 1 : 0;
		StarsNow += Now.GetStars() > 0 ? 1 : 0;
	}
	std::printf("plays that reach a star by touching cars alone: %d of 4 before, %d now\n", StarsBefore, StarsNow);
	CHECK(StarsBefore == 3 && StarsNow == 0);
	std::printf(Failures ? "FAILED (%d)\n" : "OK\n", Failures);
	return Failures ? 1 : 0;
}
