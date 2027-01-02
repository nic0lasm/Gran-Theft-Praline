// The textures give way when the graphics card is nearly full (GTPCardRoom.h), outside Unreal.
//   g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/performance/card_room_test/card_room_test.cpp -o /tmp/card_room_test && /tmp/card_room_test
// The card's memory is a model: what is not a texture follows a given course, the textures fill what they are allowed
// and give back what they are over it within about a second.
#include "GTPCardRoom.h"

#include <algorithm>
#include <cmath>
#include <cstdio>

using namespace GTPCardRoom;

static int Failures = 0;
#define CHECK(Cond) do { if (!(Cond)) { std::printf("FAIL line %d: %s\n", __LINE__, #Cond); ++Failures; } } while (0)

namespace
{
constexpr float Tick = 0.5f;

struct FResult
{
	float Least = 1e9f;
	/** Seconds with less than 400 and less than 300 MB free. */
	float Under400 = 0.f;
	float Under300 = 0.f;
	int Cuts = 0;
	int Rises = 0;
	/** A rise followed by a cut within 10 s, or the other way round. */
	int BackAndForth = 0;
	/** Seconds the textures were allowed less than the pictures asked for. */
	float Short = 0.f;
	float PoolAtEnd = 0.f;
	float LeastPool = 1800.f;
};

/** Other(t): all but the textures; Asked(t): what the pictures ask for; Allowed(t): by Windows (MB). */
template <typename FOther, typename FAsked, typename FAllowed>
FResult Run(const char* Name, bool bOn, float Seconds, FOther Other, FAsked Asked, FAllowed Allowed, FRules Rules = FRules())
{
	FResult R;
	FState State;
	State.Pool = State.Whole = 1800.f;
	float Textures = 1400.f;
	float LastRise = -1000.f;
	float LastCut = -1000.f;
	for (float T = 0.f; T < Seconds; T += Tick)
	{
		// Fills at 60 MB/s, gives back two thirds of what is over in each half second.
		Textures = Textures < State.Pool ? std::min(State.Pool, Textures + 60.f * Tick) : Textures - 0.66f * (Textures - State.Pool);
		const float Used = Other(T) + Textures;
		const float Room = Allowed(T) - Used;
		if (T > 5.f)
		{
			R.Least = std::min(R.Least, Room);
			R.Under400 += Room < 400.f ? Tick : 0.f;
			R.Under300 += Room < 300.f ? Tick : 0.f;
		}
		R.Short += State.Pool < Asked(T) ? Tick : 0.f;
		if (!bOn)
		{
			continue;
		}
		const EWhy Why = Step(Rules, State, Tick, Allowed(T), Used, Asked(T));
		if (Why == EWhy::Less || Why == EWhy::Hurry)
		{
			++R.Cuts;
			R.BackAndForth += T - LastRise < 10.f ? 1 : 0;
			LastCut = T;
		}
		if (Why == EWhy::More)
		{
			++R.Rises;
			R.BackAndForth += T - LastCut < 10.f ? 1 : 0;
			LastRise = T;
		}
		R.LeastPool = std::min(R.LeastPool, State.Pool);
	}
	R.PoolAtEnd = State.Pool;
	std::printf("%-44s %s room %5.0f at least, under 400 MB %5.1f s, under 300 MB %5.1f s, %2d cuts, %2d rises, %d back and forth, short %5.1f s, textures %4.0f at least, %4.0f at the end\n",
		Name, bOn ? "on " : "off", static_cast<double>(R.Least), static_cast<double>(R.Under400), static_cast<double>(R.Under300), R.Cuts, R.Rises, R.BackAndForth,
		static_cast<double>(R.Short), static_cast<double>(R.LeastPool), static_cast<double>(R.PoolAtEnd));
	return R;
}

float Wave(float T, float Period, float Height)
{
	return Height * std::sin(6.2832f * T / Period);
}
}

int main()
{
	// As on the walk of ten minutes: 6960 MB allowed, all but the textures grows from 4200 to 4800 MB.
	const auto WalkOther = [](float T) { return 4200.f + std::min(600.f, T) + Wave(T, 23.f, 60.f) + Wave(T, 7.f, 25.f); };
	const auto WalkAsked = [](float T) { return T > 575.f && T < 583.f ? 1430.f : 740.f + Wave(T, 31.f, 60.f); };
	const auto WalkAllowed = [](float) { return 6960.f; };
	{
		const FResult Off = Run("walk of ten minutes", false, 600.f, WalkOther, WalkAsked, WalkAllowed);
		const FResult On = Run("walk of ten minutes", true, 600.f, WalkOther, WalkAsked, WalkAllowed);
		CHECK(Off.Under400 > 30.f);
		CHECK(On.Least >= 400.f);
		CHECK(On.BackAndForth == 0);
		CHECK(On.Cuts <= 8);
		CHECK(On.Short <= 1.f);
	}
	// A street of cars, all at once: 250 MB in two seconds, then 300 more in twenty, then it is over.
	const auto JamOther = [](float T)
	{
		const float Jam = T < 60.f ? 0.f : T < 110.f ? std::min(250.f, 125.f * (T - 60.f)) + std::min(300.f, std::max(0.f, 15.f * (T - 62.f))) : 0.f;
		return 4450.f + Jam + Wave(T, 11.f, 30.f);
	};
	const auto JamAsked = [](float T) { return T > 62.f && T < 110.f ? 1000.f : 750.f; };
	{
		const auto Allowed = [](float) { return 6800.f; };
		const FResult Off = Run("caught between cars", false, 900.f, JamOther, JamAsked, Allowed);
		const FResult On = Run("caught between cars", true, 900.f, JamOther, JamAsked, Allowed);
		CHECK(Off.Least < 50.f);
		CHECK(On.Under300 <= 2.f);
		CHECK(On.Under400 <= 4.f);
		CHECK(On.Least >= 250.f);
		CHECK(On.BackAndForth == 0);
		CHECK(On.Short <= 1.f);
		CHECK(On.PoolAtEnd > On.LeastPool);
	}
	// Another program takes 700 MB for a minute and gives them back.
	{
		const auto Other = [](float T) { return 4300.f + Wave(T, 13.f, 30.f); };
		const auto Asked = [](float) { return 750.f; };
		const auto Allowed = [](float T) { return T > 60.f && T < 120.f ? 6300.f : 7000.f; };
		const FResult On = Run("another program takes 700 MB", true, 900.f, Other, Asked, Allowed);
		CHECK(On.Under300 <= 3.f);
		CHECK(On.PoolAtEnd >= 1700.f);
		CHECK(On.BackAndForth == 0);
	}
	// The pictures ask for a lot and the card is short: never under 85 % of what they ask for, back as soon as there is room.
	{
		const auto Other = [](float T) { return T < 60.f ? 5050.f : 4300.f; };
		const auto Asked = [](float) { return 1400.f; };
		const auto Allowed = [](float) { return 6700.f; };
		const FResult On = Run("much asked for, a full card", true, 200.f, Other, Asked, Allowed);
		CHECK(On.LeastPool >= 0.85f * 1400.f - 1.f);
		CHECK(On.Short < 110.f);
		CHECK(On.PoolAtEnd >= 1400.f);
	}
	// Missions of twenty minutes on 2 January 2027: streets with plenty of room and streets short of it, in turn, every
	// minute or two. What is given back after one is not given again for the next to take.
	{
		const auto Other = [](float T) { return 4600.f + Wave(T, 190.f, 330.f) + Wave(T, 41.f, 70.f); };
		const auto Asked = [](float T) { return Wave(T, 260.f, 1.f) > 0.6f ? 1500.f : 780.f; };
		const FResult Off = Run("missions, twenty minutes", false, 1200.f, Other, Asked, WalkAllowed);
		const FResult On = Run("missions, twenty minutes", true, 1200.f, Other, Asked, WalkAllowed);
		CHECK(Off.Under400 > 200.f);
		CHECK(On.Under400 <= 2.f);
		CHECK(On.Cuts + On.Rises <= 12);
		CHECK(On.BackAndForth == 0);
	}
	// Plenty of room: nothing changes.
	{
		const FResult On = Run("plenty of room", true, 300.f, [](float) { return 4000.f; }, WalkAsked, WalkAllowed);
		CHECK(On.Cuts == 0 && On.Rises == 0 && On.PoolAtEnd == 1800.f);
	}
	// Nothing known from Windows, or a pool smaller than the least: nothing changes.
	{
		FState State;
		State.Pool = State.Whole = 1800.f;
		CHECK(Step(FRules(), State, 1.f, 0.f, 6000.f, 700.f) == EWhy::Nothing && State.Pool == 1800.f);
		CHECK(Step(FRules(), State, 1.f, 7000.f, 0.f, 700.f) == EWhy::Nothing && State.Pool == 1800.f);
		State.Pool = State.Whole = 800.f;
		State.SinceCut = 100.f;
		CHECK(Step(FRules(), State, 1.f, 7000.f, 6900.f, 700.f) == EWhy::NothingLeft && State.Pool == 800.f);
	}
	// Another room asked for.
	{
		const FRules Rules = Keeping(300.f);
		CHECK(Rules.KeepFree == 300.f && Rules.Hurry == 100.f && Rules.EaseFrom == 600.f && Rules.AskedFrom == 450.f);
		CHECK(Keeping(600.f).KeepFree == FRules().KeepFree && Keeping(100.f).Hurry == 0.f);
	}
	std::printf(Failures == 0 ? "card room: PASS\n" : "card room: %d FAILED\n", Failures);
	return Failures == 0 ? 0 : 1;
}
