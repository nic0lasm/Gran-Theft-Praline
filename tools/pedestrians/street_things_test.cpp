// People and what stands on the pavement (GTPStreetThings.h): nobody walks through a bench, a bin or a post, nobody
// jumps aside, and everybody comes back to his line.
//
//   g++ -O2 -std=c++17 -I GranTheftPraline/Source/GranTheftPraline/Public tools/pedestrians/street_things_test.cpp
//       -o /tmp/street_things_test && /tmp/street_things_test

#include "GTPStreetThings.h"

#include <cmath>
#include <cstdio>
#include <vector>

using namespace GTPStreetThings;

namespace
{
int Failures = 0;

void Check(bool bOk, const char* What, double Value)
{
	std::printf("%s  %-72s %.2f\n", bOk ? "ok  " : "FAIL", What, Value);
	Failures += bOk ? 0 : 1;
}

struct FSeen
{
	int Through = 0;
	int NoWay = 0;
	float Fastest = 0.f;
	float LeftOver = 0.f;
	float FurthestOff = 0.f;
};

/** People on lines all over a walkway of this width, along x, both ways, at this speed. */
FSeen Walk(const std::vector<FThing>& Things, float Width, float Speed, bool bOn)
{
	FStore Store;
	for (int I = -3; I <= 3; ++I)
	{
		for (int J = -3; J <= 3; ++J)
		{
			std::vector<FThing> Here;
			for (const FThing& T : Things)
			{
				if (FStore::IndexOf(T.X) == I && FStore::IndexOf(T.Y) == J)
				{
					Here.push_back(T);
				}
			}
			Store.Put(I, J, Here, 0.0);
		}
	}
	const FSettings S;
	const float Dt = 1.f / 60.f;
	std::vector<FThing> Scratch;
	FSeen Seen;
	for (int Line = 0; Line <= 20; ++Line)
	{
		for (const float Hand : {1.f, -1.f})
		{
			FAside Aside;
			const float Y = (static_cast<float>(Line) / 20.f - 0.5f) * 0.9f * Width;
			const GTPWalk::FPoint Way{Hand, 0.f};
			// The left of (1, 0) is (0, -1).
			const float Side = -Y * Hand;
			bool bThrough = false;
			bool bNoWay = false;
			float WasX = 0.f;
			float WasY = 0.f;
			for (float Gone = 0.f; Gone < 3000.f; Gone += Speed * Dt)
			{
				const GTPWalk::FPoint At{Hand * (Gone - 1500.f), Y};
				if (bOn)
				{
					Step(Store, Aside, At, Way, Speed, Side, Width * 0.5f, Dt, S, Scratch);
				}
				const float X = At.X + Aside.X;
				const float DrawnY = At.Y + Aside.Y;
				for (const FThing& T : Things)
				{
					bThrough |= Within(T, X, DrawnY, 10.f);
				}
				bNoWay |= Aside.bNoWay;
				Seen.Fastest = Gone > 0.f ? std::max(Seen.Fastest, std::hypot(X - WasX, DrawnY - WasY) / Dt / Speed) : Seen.Fastest;
				Seen.FurthestOff = std::max(Seen.FurthestOff, std::fabs(DrawnY) - Width * 0.5f);
				WasX = X;
				WasY = DrawnY;
			}
			Seen.Through += bThrough ? 1 : 0;
			Seen.NoWay += bNoWay ? 1 : 0;
			Seen.LeftOver = std::max(Seen.LeftOver, std::hypot(Aside.X, Aside.Y));
		}
	}
	return Seen;
}

FThing Make(float X, float Y, float Degrees, float Length, float Width)
{
	FThing T;
	T.X = X;
	T.Y = Y;
	T.FX = std::cos(Degrees * 3.14159265f / 180.f);
	T.FY = std::sin(Degrees * 3.14159265f / 180.f);
	T.HalfLength = Length * 0.5f;
	T.HalfWidth = Width * 0.5f;
	return T;
}
} // namespace

int main()
{
	// The bench of the film with its bin, across the walk, on a pedestrian street.
	const std::vector<FThing> Bench = {Make(0.f, 0.f, 90.f, 180.f, 70.f), Make(0.f, 130.f, 0.f, 60.f, 60.f)};
	const FSeen Was = Walk(Bench, 700.f, 140.f, false);
	Check(Was.Through > 5, "as it was: people walk through a bench and its bin (of 42)", Was.Through);
	const FSeen Now = Walk(Bench, 700.f, 140.f, true);
	Check(Now.Through == 0, "nobody walks through them", Now.Through);
	Check(Now.NoWay == 0, "everybody finds a way past", Now.NoWay);
	Check(Now.Fastest < 1.3f, "nobody jumps aside (times his speed)", Now.Fastest);
	Check(Now.LeftOver < 1.f, "everybody is back on his line afterwards (cm)", Now.LeftOver);
	const FSeen Runs = Walk(Bench, 700.f, 420.f, true);
	Check(Runs.Through == 0, "nobody who runs goes through them", Runs.Through);

	const std::vector<FThing> Along = {Make(0.f, 100.f, 20.f, 180.f, 70.f), Make(260.f, -60.f, 0.f, 25.f, 25.f), Make(-420.f, 20.f, 45.f, 120.f, 120.f)};
	const FSeen Slanted = Walk(Along, 500.f, 140.f, true);
	Check(Slanted.Through == 0, "a slanted bench, a post and a planter one after the other", Slanted.Through);

	const FSeen Post = Walk({Make(0.f, 0.f, 0.f, 15.f, 15.f)}, 200.f, 140.f, true);
	Check(Post.Through == 0, "a post in the middle of a pavement 2 m wide", Post.Through);
	Check(Post.FurthestOff < 1.f, "nobody leaves that pavement for it (cm)", Post.FurthestOff);

	// A shelter over the whole pavement: they go on as they are, nobody stops for ever nor leaves the pavement by metres.
	const FSeen Shelter = Walk({Make(0.f, 0.f, 0.f, 400.f, 400.f)}, 300.f, 140.f, true);
	Check(Shelter.NoWay > 0 && Shelter.FurthestOff < 60.f, "no way past: said, and nobody goes far off the walkway (cm)", Shelter.FurthestOff);

	// Somebody put on a bench is beside it at once.
	FStore Store;
	Store.Put(0, 0, {Make(300.f, 300.f, 0.f, 180.f, 70.f)}, 0.0);
	FAside Aside;
	std::vector<FThing> Scratch;
	Step(Store, Aside, {300.f, 300.f}, {1.f, 0.f}, 0.f, 0.f, 350.f, 1.f / 60.f, FSettings(), Scratch);
	Check(!Within(Make(300.f, 300.f, 0.f, 180.f, 70.f), 300.f + Aside.X, 300.f + Aside.Y, 10.f), "put on a bench: beside it at once (cm)", std::hypot(Aside.X, Aside.Y));
	Store.KeepNear(9000.f, 0.f, 6000.f);
	Check(Store.NumSquares() == 0, "what is far behind is forgotten", static_cast<double>(Store.NumSquares()));

	std::printf("%s\n", Failures == 0 ? "PASS" : "FAIL");
	return Failures == 0 ? 0 : 1;
}
