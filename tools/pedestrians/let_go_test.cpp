// Who drops his bag or his phone, and how it falls (GTPLetGo.h).
// g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/pedestrians/let_go_test.cpp

#include "GTPLetGo.h"

#include <cstdio>

using namespace GTPLetGo;

static int Failures = 0;

static void Check(bool bOk, const char* What, double Value)
{
	std::printf("%s %s (%.3f)\n", bOk ? "ok  " : "FAIL", What, Value);
	Failures += bOk ? 0 : 1;
}

int main()
{
	int Bags = 0, Phones = 0, Kept = 0;
	for (int I = 0; I < 1000; ++I)
	{
		const float Own = (static_cast<float>(I) + 0.5f) / 1000.f;
		const FHands Up = LetsGo(true, false, Own);
		const FHands Walks = LetsGo(false, false, Own);
		const FHands Runs = LetsGo(false, true, Own);
		Kept += Up.bBag && Up.bPhone && !Walks.bBag && !Walks.bPhone ? 0 : 1;
		Bags += Runs.bBag ? 1 : 0;
		Phones += Runs.bPhone ? 1 : 0;
	}
	Check(Kept == 0, "hands up: everything falls; nobody drops anything for nothing", Kept);
	Check(Bags > 500 && Bags < 700 && Phones > 400 && Phones < 600, "of those who run some keep hold of it", Bags);
	for (const bool bBag : {true, false})
	{
		const FThing Thing = bBag ? FThing() : FThing{7.4f, 0.4f, false};
		for (const float From : {150.f, 40.f, 2.f})
		{
			const float Foot = bBag ? Thing.HalfTall : Thing.HalfThick;
			FWay Was = Fall(Thing, From, 0.f);
			float Lies = -1.f, Fastest = 0.f, FastestTurn = 0.f, Lowest = 1000.f;
			for (float Now = 1.f / 60.f; Now < 3.f; Now += 1.f / 60.f)
			{
				const FWay Way = Fall(Thing, From, Now);
				Fastest = std::max(Fastest, std::fabs(Way.Up - Was.Up) * 60.f);
				FastestTurn = std::max(FastestTurn, Way.Topples - Was.Topples);
				// Its lowest corner.
				Lowest = std::min(Lowest, bBag ? Way.Up - Thing.HalfTall * std::cos(Way.Topples) - Thing.HalfThick * std::sin(Way.Topples) : Way.Up - Thing.HalfThick);
				Lies = Way.bLies && Lies < 0.f ? Now : Lies;
				Was = Way;
			}
			std::printf("     a %s from %.0f cm: lies after %.2f s, %.0f cm/s at most, %.0f degrees in one image at most\n", bBag ? "bag" : "phone", From, Lies, Fastest, FastestTurn * 57.3f);
			Check(Lies > 0.f && Lies < 1.4f, "it lies soon", Lies);
			Check(Fastest < std::sqrt(2.f * 981.f * std::max(From - Foot, 3.f)) + 40.f + (From < Foot ? 60.f * (Foot - From) : 0.f), "no faster than it falls", Fastest);
			Check(Lowest > -0.01f, "never under the ground", Lowest);
			Check(std::fabs(Was.Up - Thing.HalfThick) < 0.01f && FastestTurn < 0.35f, "it ends on its side", Was.Up);
		}
	}
	std::printf("%d failures\n", Failures);
	return Failures == 0 ? 0 : 1;
}
