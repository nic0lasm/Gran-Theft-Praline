// How much of a passer-by is drawn at his distance (GTPPersonCost.h): nothing changes near the camera, what is left out
// further away is smaller than a pixel, and nobody changes back and forth.
// g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/pedestrians/person_cost_test.cpp

#include "GTPPersonCost.h"

#include <cstdio>

using namespace GTPPersonCost;

static int Failures = 0;

static void Check(bool bOk, const char* What, double Value)
{
	std::printf("%s %s (%.3f)\n", bOk ? "ok  " : "FAIL", What, Value);
	Failures += bOk ? 0 : 1;
}

static void TestLevels()
{
	const FSettings S;
	const float Pixels = PixelsAtOneMetre(1920.f, 78.f);
	Check(std::fabs(Pixels - 11.85f) < 0.05f, "a centimetre at a metre (pixels)", static_cast<double>(Pixels));
	// The garments of somebody, level after level: not those of the game, which it reads itself.
	const std::vector<int> Worn{40000, 14000, 5000, 1200};
	const auto Level = [&](float Distance, int Now) { return LevelAt(S, Worn, Distance, Pixels, Now, 0, S.Coarsest, S.Skin, S.Round); };
	Check(Level(300.f, 0) == 0 && Level(650.f, 2) == 0, "near the camera nothing changes", Level(650.f, 2));
	Check(Level(1000.f, 0) >= 1, "lighter at ten metres", Level(1000.f, 0));
	Check(Level(3000.f, 0) == 2, "never coarser than those far away had", Level(3000.f, 0));
	bool bUnderAPixel = true, bNoWayBack = true;
	int Now = 0;
	for (float Distance = 100.f; Distance < 4000.f; Distance += 5.f)
	{
		const int Next = Level(Distance, Now);
		bNoWayBack = bNoWayBack && Next >= Now;
		Now = Next;
		bUnderAPixel = bUnderAPixel && (Now == 0 || OutlineOff(Worn[static_cast<std::size_t>(Now)], S.Skin, S.Round) * Pixels * 100.f / Distance < S.Pixels);
	}
	Check(bUnderAPixel, "what is left out is under a pixel", static_cast<double>(S.Pixels));
	Check(bNoWayBack, "he only gets lighter on his way off", Now);
	// Somebody who sways by 40 cm at any distance changes once at the most.
	int Most = 0;
	for (float Middle = 500.f; Middle < 3000.f; Middle += 10.f)
	{
		int Changes = 0, Was = Level(Middle, 0);
		for (int Image = 0; Image < 600; ++Image)
		{
			const int Next = Level(Middle + 20.f * std::sin(static_cast<float>(Image) * 0.1f), Was);
			Changes += Next != Was ? 1 : 0;
			Was = Next;
		}
		Most = std::max(Most, Changes);
	}
	Check(Most <= 1, "nobody goes back and forth", Most);
	// A sight brings him nearer: the finer level comes back.
	const float Zoomed = PixelsAtOneMetre(1920.f, 30.f);
	Check(LevelAt(S, Worn, 1200.f, Zoomed, 2, 0, S.Coarsest, S.Skin, S.Round) <= Level(1200.f, 2) - 1, "a sight brings the detail back", static_cast<double>(Zoomed));
	Check(LevelAt(S, {40000}, 2000.f, Pixels, 0, 0, S.Coarsest, S.Skin, S.Round) == 0, "one level only: that one", 0.0);
	Check(LevelAt(S, {}, 2000.f, Pixels, 0, 0, S.Coarsest, S.Skin, S.Round) == 0, "nothing worn: nothing changes", 0.0);
	// A face is held at its level 3 near the camera: never finer than that.
	const std::vector<int> Face{24000, 9000, 3600, 1500, 700, 260};
	Check(LevelAt(S, Face, 200.f, Pixels, 5, 3, S.FaceCoarsest, S.FaceSkin, S.FaceRound) == 3, "the face near the camera as before", 3.0);
	Check(LevelAt(S, Face, 1500.f, Pixels, 3, 3, S.FaceCoarsest, S.FaceSkin, S.FaceRound) > 3, "and lighter further", 4.0);
}

static void TestWithin()
{
	const FSettings S;
	const float Pixels = PixelsAtOneMetre(1920.f, 78.f);
	Check(IsWithin(S, S.HairWithin, 900.f, Pixels, false) && !IsWithin(S, S.HairWithin, 1200.f, Pixels, true), "locks of hair within ten metres", 0.0);
	int Changes = 0;
	bool bWas = true;
	for (int Image = 0; Image < 600; ++Image)
	{
		const bool bNow = IsWithin(S, S.HairWithin, 1010.f + 50.f * std::sin(static_cast<float>(Image) * 0.1f), Pixels, bWas);
		Changes += bNow != bWas ? 1 : 0;
		bWas = bNow;
	}
	Check(Changes == 0, "not on and off at the edge", Changes);
	Check(IsWithin(S, S.HairWithin, 2000.f, PixelsAtOneMetre(1920.f, 35.f), false), "a sight brings them back", 0.0);
	Check(IsWithin(S, 0.f, 9000.f, Pixels, false), "no limit asked for", 0.0);
	// The whole shadow goes with the full character, forty metres from the player, the camera behind him.
	Check(IsWithin(S, S.WholeShadowWithin, 4490.f, Pixels, false), "the whole shadow as far as forty metres and the camera", static_cast<double>(S.WholeShadowWithin));
}

static void TestLastLevel()
{
	FSettings S;
	const float Pixels = PixelsAtOneMetre(1920.f, 78.f);
	// A top, trousers, shoes and the hands of the pack, as the game reads them.
	const std::vector<int> Worn{69000, 21500, 9600, 4600};
	bool bFar = false;
	int Changes = 0;
	const auto Level = [&](float Distance, int Now)
	{
		const int Most = CoarsestAt(S, Distance, Pixels, bFar);
		return LevelAt(S, Worn, Distance, Pixels, Now, 0, Most, S.Skin, S.Round);
	};
	Check(Level(1500.f, 0) == 2, "at fifteen metres no coarser than before", Level(1500.f, 0));
	Check(Level(2500.f, 2) == 3, "at twenty-five the last level of the pack", Level(2500.f, 2));
	Check(OutlineOff(Worn[3], S.Skin, S.Round) * Pixels * 100.f / S.LastLevelFrom < 0.5f * S.Pixels, "its outline off by under half of what is allowed (pixels)",
		static_cast<double>(OutlineOff(Worn[3], S.Skin, S.Round) * Pixels * 100.f / S.LastLevelFrom));
	int Was = 3;
	for (int Image = 0; Image < 600; ++Image)
	{
		const int Next = Level(1820.f + 60.f * std::sin(static_cast<float>(Image) * 0.1f), Was);
		Changes += Next != Was ? 1 : 0;
		Was = Next;
	}
	Check(Changes <= 1, "nobody goes back and forth there", Changes);
	const float Zoomed = PixelsAtOneMetre(1920.f, 30.f);
	bFar = true;
	Check(CoarsestAt(S, 2500.f, Zoomed, bFar) == 2, "a sight brings the finer one back", 2.0);
	S.CoarsestFar = 2;
	bFar = true;
	Check(CoarsestAt(S, 3500.f, Pixels, bFar) == 2 && !bFar, "asked as before: as before", 2.0);
}

int main()
{
	TestLevels();
	TestWithin();
	TestLastLevel();
	std::printf(Failures == 0 ? "all good\n" : "%d failed\n", Failures);
	return Failures == 0 ? 0 : 1;
}
