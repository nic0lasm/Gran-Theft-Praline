// Checks how the traffic makes way for a siren (GTPSirenRoom.h).
//   g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/vehicles/wanted_sim/siren_room_test.cpp -o /tmp/siren_room_test && /tmp/siren_room_test
#include "GTPSirenRoom.h"

#include <cmath>
#include <cstdio>
#include <initializer_list>

static int Failures = 0;
#define CHECK(Cond) do { if (!(Cond)) { std::printf("FAIL line %d: %s\n", __LINE__, #Cond); ++Failures; } } while (0)

using namespace GTPSiren;

/** A car going east at X on a lane from 0 to 100 m, a junction at its end. */
static FCar CarAt(float X, float Speed, bool bKerbFree)
{
	FCar Car;
	Car.X = X;
	Car.Speed = Speed;
	Car.EndX = 100.f;
	Car.ToEnd = 100.f - X;
	Car.FromStart = X;
	Car.bJunction = true;
	Car.bKerbFree = bKerbFree;
	return Car;
}

static EAsk AskOne(const FSiren& Siren, const FCar& Car, EAsk Now = EAsk::None)
{
	float Metres = 0.f;
	return Ask(Siren, Car, Now, FSettings(), Metres);
}

int main()
{
	const FSettings S;
	// From behind, on a straight: to the kerb where there is room, faster where there is none.
	CHECK(AskOne({10.f, 0.f, 1.f, 0.f}, CarAt(40.f, 8.f, true)) == EAsk::PullOver);
	CHECK(AskOne({10.f, 0.f, 1.f, 0.f}, CarAt(40.f, 8.f, false)) == EAsk::Clear);
	// In a corner or close to one: never to the kerb, room or not.
	CHECK(AskOne({60.f, 0.f, 1.f, 0.f}, CarAt(90.f, 8.f, true)) == EAsk::Clear);
	CHECK(AskOne({80.f, 0.f, 1.f, 0.f}, CarAt(99.f, 8.f, true), EAsk::PullOver) == EAsk::Clear);
	// Just round the corner: the siren comes up the street this car has left.
	CHECK(AskOne({-2.f, -25.f, 0.f, 1.f}, CarAt(8.f, 6.f, true)) == EAsk::Clear);
	// Too near the corner ahead to begin, near enough to stay once there.
	CHECK(AskOne({50.f, 0.f, 1.f, 0.f}, CarAt(75.f, 8.f, true)) == EAsk::Clear);
	CHECK(AskOne({50.f, 0.f, 1.f, 0.f}, CarAt(75.f, 0.f, false), EAsk::PullOver) == EAsk::PullOver);
	// Out of hearing, already past, coming the other way, on the next street: nothing.
	CHECK(AskOne({-25.f, 0.f, 1.f, 0.f}, CarAt(40.f, 8.f, true)) == EAsk::None);
	CHECK(AskOne({50.f, 0.f, 1.f, 0.f}, CarAt(40.f, 8.f, true)) == EAsk::None);
	CHECK(AskOne({70.f, 3.f, -1.f, 0.f}, CarAt(40.f, 8.f, true)) == EAsk::None);
	CHECK(AskOne({10.f, 20.f, 1.f, 0.f}, CarAt(40.f, 8.f, true)) == EAsk::None);
	// Another street, to the junction ahead: waits at the line, if it can still stop there.
	CHECK(AskOne({100.f, -40.f, 0.f, 1.f}, CarAt(80.f, 8.f, true)) == EAsk::HoldAtLine);
	CHECK(AskOne({100.f, -40.f, 0.f, 1.f}, CarAt(95.f, 8.f, true)) == EAsk::None);
	CHECK(AskOne({100.f, -40.f, 0.f, -1.f}, CarAt(80.f, 8.f, true)) == EAsk::None);
	// Flights of 23/12: the same police car once the car is near its line, which counted as a corner and as "behind":
	// sent on, it stood in the middle of the junction when the unit came at 85 km/h. It waits, and goes on waiting.
	CHECK(AskOne({88.f, -40.f, 0.f, 1.f}, CarAt(92.f, 4.f, true)) == EAsk::HoldAtLine);
	CHECK(AskOne({88.f, -40.f, 0.3f, 0.954f}, CarAt(92.f, 4.f, false)) == EAsk::HoldAtLine);
	CHECK(AskOne({88.f, -12.f, 0.6f, 0.8f}, CarAt(97.f, 0.f, true), EAsk::HoldAtLine) == EAsk::HoldAtLine);
	// It turns into this car's street, beside it: still not to be driven in front of. In its own lane, behind it: go.
	CHECK(AskOne({90.f, -8.f, 0.95f, 0.31f}, CarAt(97.f, 0.f, true), EAsk::HoldAtLine) == EAsk::HoldAtLine);
	CHECK(AskOne({70.f, 0.f, 1.f, 0.f}, CarAt(97.f, 0.f, true), EAsk::HoldAtLine) == EAsk::Clear);
	// Past its line, in the junction: out of it, and fast.
	CHECK(AskOne({88.f, -40.f, 0.3f, 0.954f}, CarAt(103.f, 4.f, true)) == EAsk::Clear);
	CHECK(Stronger(EAsk::Clear, EAsk::PullOver) == EAsk::Clear && Stronger(EAsk::None, EAsk::HoldAtLine) == EAsk::HoldAtLine);

	const float Dt = 1.f / 60.f;
	{
		// A police car at 60 km/h comes up behind a car at 30: the car stands at the kerb when it goes by, and drives on after.
		FRoom Room;
		float CarX = 30.f, Speed = 8.3f, SirenX = -30.f, StoodFor = 0.f, StoodWhenBy = -1.f;
		for (float T = 0.f; T < 12.f; T += Dt)
		{
			const FCar Car = CarAt(CarX, Speed, true);
			float Metres = 0.f;
			const EAsk Asked = Ask({SirenX, 0.f, 1.f, 0.f}, Car, Room.Does, S, Metres);
			const FOutput Out = Room.Step(Dt, Asked, Metres, Car, S);
			CHECK(Out.LateralOffset <= 0.f && !Out.bIgnoreSignals);
			const float Want = Out.bStop ? 0.f : 8.3f * Out.SpeedScale;
			Speed += (Want > Speed ? 2.f : -4.f) * Dt;
			Speed = Speed < 0.f ? 0.f : Speed;
			CarX += Speed * Dt;
			const float Before = SirenX;
			SirenX += 16.7f * Dt;
			StoodFor += Out.bStop ? Dt : 0.f;
			if (Before < CarX && SirenX >= CarX)
			{
				StoodWhenBy = Speed;
			}
		}
		CHECK(StoodWhenBy >= 0.f && StoodWhenBy < 4.f);
		CHECK(StoodFor > 0.5f && StoodFor < 5.f && Room.Does == EAsk::None && Speed > 5.f);
	}
	{
		// A police car that never comes by (stuck itself): nobody waits for it for good, and a rested car still leaves a corner.
		FRoom Room;
		float Stood = 0.f;
		const FCar Car = CarAt(40.f, 0.f, true);
		for (float T = 0.f; T < 30.f; T += Dt)
		{
			float Metres = 0.f;
			const EAsk Asked = Ask({10.f, 0.f, 1.f, 0.f}, Car, Room.Does, S, Metres);
			Stood += Room.Step(Dt, Asked, Metres, Car, S).bStop ? Dt : 0.f;
		}
		CHECK(Stood > 5.f && Stood < 15.f);
		Room = FRoom();
		Room.RestLeft = 5.f;
		const FOutput Out = Room.Step(Dt, EAsk::Clear, 20.f, CarAt(95.f, 0.f, true), S);
		CHECK(Out.Does == EAsk::Clear && Out.SpeedScale > 1.3f && Out.bIgnoreSignals && !Out.bStop);
		CHECK(!Room.Step(Dt, EAsk::Clear, 45.f, CarAt(95.f, 0.f, true), S).bIgnoreSignals);
	}
	{
		// One frame without a siren (it swings round the corner) does not send the car off.
		FRoom Room;
		const FCar Car = CarAt(80.f, 0.f, true);
		CHECK(Room.Step(Dt, EAsk::HoldAtLine, 40.f, Car, S).StopM > 16.f);
		CHECK(Room.Step(Dt, EAsk::None, 40.f, Car, S).Does == EAsk::HoldAtLine);
		for (int Frame = 0; Frame < 70; ++Frame)
		{
			Room.Step(Dt, EAsk::None, 40.f, Car, S);
		}
		CHECK(Room.Does == EAsk::None && Room.Step(Dt, EAsk::None, 40.f, Car, S).StopM < 0.f);
	}
	for (const EAsk A : {EAsk::None, EAsk::PullOver, EAsk::HoldAtLine, EAsk::Clear})
	{
		CHECK(AskName(A) != nullptr && AskName(A)[0] != 0);
	}
	std::printf(Failures ? "%d check(s) failed\n" : "siren room: all checks passed\n", Failures);
	return Failures ? 1 : 0;
}
