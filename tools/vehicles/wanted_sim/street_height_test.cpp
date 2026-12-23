// The road's height along a lane, under buildings, bridges and signs (GTPStreetHeight.h).
// g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/vehicles/wanted_sim/street_height_test.cpp

#include "GTPStreetHeight.h"

#include <cstdio>

using namespace GTPStreetHeight;

static int Failures = 0;

static void Check(bool bOk, const char* What, float Value)
{
	std::printf("%s %s (%.0f)\n", bOk ? "ok  " : "FAIL", What, static_cast<double>(Value));
	Failures += bOk ? 0 : 1;
}

/** 21 points, 5 m apart, the road at Road(i). */
template <typename FRoad>
static std::vector<FSample> Lane(FRoad Road)
{
	std::vector<FSample> Samples(21);
	for (std::size_t I = 0; I < Samples.size(); ++I)
	{
		Samples[I].Along = 500.f * static_cast<float>(I);
		Samples[I].Heights.push_back(Road(static_cast<float>(I)));
	}
	return Samples;
}

template <typename FRoad>
static float Worst(const std::vector<float>& Found, FRoad Road)
{
	float Most = 0.f;
	for (std::size_t I = 0; I < Found.size(); ++I)
	{
		Most = std::max(Most, std::fabs(Found[I] - Road(static_cast<float>(I))));
	}
	return Most;
}

int main()
{
	const FSettings S;
	const auto Flat = [](float) { return -20.f; };
	const auto Slope = [](float I) { return 40.f * I - 200.f; };
	const auto Steep = [](float I) { return 55.f * I - 300.f; };
	{
		std::vector<FSample> L = Lane(Flat);
		for (std::size_t I = 6; I < 14; ++I)
		{
			L[I].Heights.insert(L[I].Heights.begin(), {480.f, 310.f, 150.f + 10.f * static_cast<float>(I)});
		}
		Check(Worst(Profile(L, S), Flat) < 1.f, "cornices over a third of the lane: the road", Worst(Profile(L, S), Flat));
		for (FSample& One : L)
		{
			One.Heights.push_back(400.f);
		}
		Check(Worst(Profile(L, S), Flat) < 1.f, "a cornice over the whole lane: the road", Worst(Profile(L, S), Flat));
		// The road itself is not met under the building.
		for (std::size_t I = 8; I < 12; ++I)
		{
			L[I].Heights = {400.f};
		}
		const std::vector<float> Found = Profile(L, S);
		Check(Found[2] < 0.f && Found[18] < 0.f, "a few points where only the cornice is met do not lift the others", Found[2]);
	}
	{
		std::vector<FSample> L = Lane(Slope);
		Check(Worst(Profile(L, S), Slope) < 1.f, "a street that rises by 8 % is followed", Worst(Profile(L, S), Slope));
		L[10].Heights.push_back(700.f);
		L[11].Heights.push_back(720.f);
		Check(Worst(Profile(L, S), Slope) < 1.f, "and a sign over it left aside", Worst(Profile(L, S), Slope));
		const std::vector<FSample> T = Lane(Steep);
		Check(Worst(Profile(T, S), Steep) < 1.f, "11 %", Worst(Profile(T, S), Steep));
	}
	{
		const auto Hill = [](float I) { return 40.f * I + 2500.f; };
		std::vector<FSample> L = Lane(Hill);
		L[4].Heights.push_back(2800.f);
		Check(Worst(Profile(L, S), Hill) < 1.f, "a street on a hill, 25 m up", Worst(Profile(L, S), Hill));
	}
	{
		// A bridge: the deck at 30, the river bed 8 m under it, the banks without anything below.
		std::vector<FSample> L = Lane([](float) { return 30.f; });
		for (std::size_t I = 4; I < 17; ++I)
		{
			L[I].Heights.push_back(-800.f);
		}
		Check(std::fabs(Profile(L, S)[10] - 30.f) < 1.f, "on the bridge, not in the river", Profile(L, S)[10]);
		for (FSample& One : L)
		{
			One.Heights = {-800.f, 30.f};
		}
		Check(std::fabs(Profile(L, S)[10] - 30.f) < 1.f, "even when the lane is the bridge", Profile(L, S)[10]);
	}
	{
		// The coat of the road over the terrain that is nearer to 0.
		std::vector<FSample> L = Lane([](float) { return 60.f; });
		for (FSample& One : L)
		{
			One.Heights.push_back(25.f);
		}
		Check(std::fabs(Profile(L, S)[5] - 60.f) < 1.f, "the coat, not the ground under it", Profile(L, S)[5]);
	}
	{
		std::vector<FSample> L = Lane(Slope);
		L[0].Heights.clear();
		L[9].Heights.clear();
		L[10].Heights.clear();
		L[20].Heights.clear();
		Check(Worst(Profile(L, S), Slope) < 41.f, "points where nothing is met take their neighbours' height", Worst(Profile(L, S), Slope));
		Check(Profile(std::vector<FSample>(3), S).empty() && Profile({}, S).empty(), "nothing known: nothing said", 0.f);
	}
	Check(IsOnRoad(60.f, 0.f, S) && !IsOnRoad(140.f, 0.f, S) && IsOnRoad(-500.f, 0.f, S), "a step up is the road, a cornice is not", S.StepUp);
	if (Failures)
	{
		std::printf("street height: %d FAILED\n", Failures);
		return 1;
	}
	std::printf("street height: all checks passed\n");
	return 0;
}
