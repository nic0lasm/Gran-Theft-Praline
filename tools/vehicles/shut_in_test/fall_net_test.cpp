// Runs the rules that bring back who falls out of the city (GTPFallNet.h) outside Unreal: what is a fall and what is only
// a low place, where he is put back, and how long it takes.
// g++ -std=c++17 -I GranTheftPraline/Source/GranTheftPraline/Public tools/vehicles/shut_in_test/fall_net_test.cpp -o /tmp/fall_net_test && /tmp/fall_net_test

#include "GTPFallNet.h"

#include <cstdio>
#include <cstring>

using namespace GTPFallNet;

namespace
{
int Failures = 0;

void Check(bool bOk, const char* What)
{
	std::printf("%s  %s\n", bOk ? "ok  " : "FAIL", What);
	Failures += bOk ? 0 : 1;
}

FSeen Air(float Drop, float Seconds)
{
	FSeen Seen;
	Seen.bAirborne = true;
	Seen.Drop = Drop;
	Seen.Airborne = Seconds;
	return Seen;
}

FPlace At(double X, double Y, bool bCar = false)
{
	return {X, Y, 0.0, 0.f, bCar};
}
} // namespace

int main()
{
	const FSettings S;

	// --- Falls ---
	FSeen Seen = Air(160.f, 0.6f);
	Seen.bGroundBelow = false;
	Check(Judge(Seen, S) == EFall::NoGround, "nothing under him: a fall");
	Seen = Air(160.f, 0.6f);
	Seen.bOverhead = true;
	Seen.Round = 8;
	Check(Judge(Seen, S) == EFall::ThroughStreet, "the street is over his head, a surface far below: he went through it");
	Seen = Air(160.f, 0.6f);
	Seen.Round = 7;
	Check(Judge(Seen, S) == EFall::Hole, "street all round and no walls under it: a hole in the ground");
	Seen = Air(3500.f, 2.6f);
	Seen.UnderStreet = 3000.f;
	Check(Judge(Seen, S) == EFall::TooLong, "still falling after 2.6 s, 30 m under the lanes: a fall");
	Seen = FSeen();
	Seen.Drop = 580.f;
	Seen.bAtRiverLevel = true;
	Check(Judge(Seen, S) == EFall::River, "landed on the flat ground of the river, 5.8 m under the quay");
	Seen = FSeen();
	Seen.bInWater = true;
	Check(Judge(Seen, S) == EFall::River, "in a box of water");

	// --- Low places, and jumps, that are none ---
	Seen = Air(140.f, 0.5f);
	Seen.bOverhead = true;
	Check(Judge(Seen, S) == EFall::None, "a jump off a bench or down some steps is not looked at");
	Seen = Air(250.f, 0.7f);
	Seen.Round = 7;
	Seen.Walls = 6;
	Check(Judge(Seen, S) == EFall::None, "over the rail of a stairwell (metro, car park): walls round him");
	Seen = Air(400.f, 0.9f);
	Seen.Round = 4;
	Seen.Walls = 1;
	Check(Judge(Seen, S) == EFall::None, "off a quay onto the bank: street on one side only");
	Seen = FSeen();
	Seen.Drop = 400.f;
	Check(Judge(Seen, S) == EFall::None, "landed on the bank, which is not the river");
	Seen = Air(1500.f, 2.6f);
	Seen.UnderStreet = -100.f;
	Check(Judge(Seen, S) == EFall::None, "off a roof down to the street: his health answers for it, not this");
	Seen = FSeen();
	Seen.Drop = 900.f;
	Seen.bOverhead = true;
	Seen.Round = 8;
	Seen.UnderStreet = 900.f;
	Check(Judge(Seen, S) == EFall::None, "down a ramp to a car park on his wheels, or under a bridge on foot: never a fall");
	Seen = FSeen();
	Seen.Drop = 20.f;
	Seen.bAtRiverLevel = true;
	Check(Judge(Seen, S) == EFall::None, "down to the water's edge by the stairs: left there");

	// --- Where he is put back ---
	FTrail Trail;
	Check(Trail.Next(0, 0, At(0.0, 0.0), S) == -1, "no safe place yet: none");
	for (int Index = 0; Index < 100; ++Index)
	{
		(void)Trail.Keep(At(Index * 50.0, 0.0), S);
	}
	Check(Trail.Count == 32 && Apart2D(Trail.Back(0), Trail.Back(1)) >= 150.0, "one place every 1.5 m, the last 32");
	const FPlace Fell = At(5000.0, 0.0);
	const int First = Trail.Next(0, 0, Fell, S);
	Check(First >= 0 && Apart2D(Trail.Back(First), Fell) >= 250.0 && Apart2D(Trail.Back(First), Fell) < 450.0, "the newest one 2.5 m or more from the edge");
	const int Older = Trail.Next(0, S.OlderBy, Fell, S);
	Check(Older == First + S.OlderBy, "fallen again at once: four places further back");
	Check(Trail.Next(0, 0, At(5000.0, 0.0, true), S) == -1, "a car is not put where only his feet have been");
	for (int Index = 0; Index < 20; ++Index)
	{
		(void)Trail.Keep(At(5000.0 + Index * 100.0, 0.0, true), S);
	}
	const FPlace CarFell = At(6950.0, 0.0, true);
	const int CarAt = Trail.Next(0, 0, CarFell, S);
	Check(CarAt >= 0 && Trail.Back(CarAt).bCar && Apart2D(Trail.Back(CarAt), CarFell) >= 700.0, "a car goes back 7 m or more, where it drove");
	Trail.Clear();
	Check(Trail.Count == 0 && Trail.Next(0, 0, Fell, S) == -1, "sent elsewhere: the old places are forgotten");

	// --- The others ---
	FOther Other;
	Other.bGroundBelow = false;
	Check(!IsGone(Other, S) && IsGone(Other, S), "a police car with nothing under it: gone at the second look");
	Other = FOther();
	Other.UnderLanes = 500.f;
	Check(!IsGone(Other, S) && !IsGone(Other, S), "a car parked on the bank, 5 m under the quay, open sky: stays");
	Other.bSurfaceOver = true;
	Check(!IsGone(Other, S) && IsGone(Other, S), "5 m under the street with the street over it: gone");
	Other = FOther();
	Other.bSurfaceOver = true;
	Other.UnderLanes = 20.f;
	Check(!IsGone(Other, S) && !IsGone(Other, S), "driving in a tunnel, on its lane: stays");
	Other = FOther();
	Other.bGroundBelow = false;
	(void)IsGone(Other, S);
	Other.bGroundBelow = true;
	(void)IsGone(Other, S);
	Other.bGroundBelow = false;
	Check(!IsGone(Other, S), "one bad look now and then does not count");

	// --- In less than three seconds ---
	const float Street = SecondsToReturn(S);
	const float River = std::sqrt(2.f * 580.f / 980.f) + S.SwimSeconds + S.FadeSeconds + S.BlackSeconds;
	std::printf("      back after %.2f s through the street, %.2f s off a quay 5.8 m over the river\n", static_cast<double>(Street), static_cast<double>(River));
	Check(Street < 3.f && River < 3.f, "back in less than three seconds");
	Check(std::strcmp(FallName(EFall::River), "in the river") == 0, "the names follow the order of the falls");

	std::printf(Failures == 0 ? "fall net: PASS\n" : "fall net: %d FAILED\n", Failures);
	return Failures == 0 ? 0 : 1;
}
