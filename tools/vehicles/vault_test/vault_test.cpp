// The jump key before a bench, a barrier, a wall, a post (GTPVault.h), outside Unreal.
//   g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/vehicles/vault_test/vault_test.cpp -o /tmp/vault_test && /tmp/vault_test
// Things drawn as boxes, felt from above as the game does it.
#include "GTPVault.h"

#include <cstdio>
#include <vector>

using namespace GTPVault;

static int Failures = 0;
#define CHECK(Cond) do { if (!(Cond)) { std::printf("FAIL line %d: %s\n", __LINE__, #Cond); ++Failures; } } while (0)

namespace
{
/** From X0 to X1 behind the face, this high; a second part behind or above it is another box. */
struct FPart
{
	float X0, X1, Height;
};

struct FThing
{
	const char* Name;
	std::vector<FPart> Parts;
	float HalfWidth;
	/** The ground behind, above his feet; Nothing: a river, a drop. */
	float Back;
	EDoes Want;
};

float Feel(const FThing& T, float X, float Y)
{
	float High = Nothing;
	for (const FPart& Part : T.Parts)
	{
		if (Y <= T.HalfWidth && X >= Part.X0 && X <= Part.X1)
		{
			High = std::max(High, Part.Height > 185.f ? TooHigh : Part.Height);
		}
	}
	return High;
}

EDoes Take(const FThing& T, FTop& Top)
{
	const FSettings S;
	float Heights[Feels];
	for (int Index = 0; Index < Feels; ++Index)
	{
		Heights[Index] = Feel(T, FeelAt(Index), 0.f);
	}
	Top = TopToGoOver(Heights, S);
	if (Top.bGood && IsWide(Feel(T, HandCm(Top), 22.f), Nothing, Top) && IsGroundGood(T.Back, Top, S))
	{
		// Room to land: nothing within his body's width of where he comes down.
		for (const float Land : {LandCm(OverRun, Top, S), NearestLandCm(Top, S)})
		{
			bool bFree = true;
			for (float X = Land - 30.f; X <= Land + 30.f; X += 5.f)
			{
				bFree = bFree && Feel(T, Top.EdgeCm + X, 0.f) < 45.f;
			}
			if (bFree)
			{
				return EDoes::Over;
			}
		}
	}
	Top = TopToGetOn(Heights, S);
	return Top.bGood && IsWide(Feel(T, HandCm(Top), 22.f), Nothing, Top) ? EDoes::On : EDoes::Jump;
}
}

int main()
{
	const FSettings S;
	const std::vector<FThing> Things = {
		{"barrier, 100 cm", {{0.f, 5.f, 100.f}}, 100.f, 0.f, EDoes::Over},
		{"bench from the front", {{0.f, 45.f, 46.f}, {45.f, 52.f, 82.f}}, 90.f, 0.f, EDoes::Over},
		{"bench from behind", {{0.f, 7.f, 82.f}, {7.f, 52.f, 46.f}}, 90.f, 0.f, EDoes::Over},
		{"low wall, 60 x 30", {{0.f, 30.f, 60.f}}, 300.f, 0.f, EDoes::Over},
		{"low wall, lower behind by 60", {{0.f, 30.f, 60.f}}, 300.f, -60.f, EDoes::Over},
		{"low wall, lower behind by 200", {{0.f, 30.f, 60.f}}, 300.f, -200.f, EDoes::Jump},
		{"parapet of the quay", {{0.f, 40.f, 100.f}}, 1000.f, Nothing, EDoes::Jump},
		{"planter, 80 deep", {{0.f, 74.f, 70.f}}, 60.f, 0.f, EDoes::Over},
		{"crate, 150 deep", {{0.f, 150.f, 100.f}}, 75.f, 0.f, EDoes::On},
		{"car bonnet, windscreen behind", {{0.f, 95.f, 92.f}, {95.f, 250.f, 145.f}}, 85.f, 0.f, EDoes::On},
		{"bench against a wall", {{0.f, 50.f, 46.f}, {50.f, 80.f, 400.f}}, 90.f, 0.f, EDoes::Jump},
		{"barrier, wall 60 cm behind", {{0.f, 5.f, 100.f}, {65.f, 90.f, 400.f}}, 100.f, 0.f, EDoes::Jump},
		{"bollard", {{0.f, 12.f, 90.f}}, 6.f, 0.f, EDoes::Jump},
		{"wall of a house", {{0.f, 900.f, 1500.f}}, 900.f, 0.f, EDoes::Jump},
		{"wall, 170 cm", {{0.f, 30.f, 170.f}}, 300.f, 0.f, EDoes::Jump},
		{"kerb", {{0.f, 300.f, 15.f}}, 300.f, 15.f, EDoes::Jump},
		{"step of 40 cm", {{0.f, 300.f, 40.f}}, 300.f, 40.f, EDoes::Jump},
		{"rounded edge", {{9.f, 40.f, 80.f}}, 100.f, 0.f, EDoes::Over},
	};
	for (const FThing& Thing : Things)
	{
		FTop Top;
		const EDoes Does = Take(Thing, Top);
		std::printf("%-32s %s, top %.0f cm, hand %.0f behind the face, %.0f deep\n", Thing.Name, Does == EDoes::Over ? "over" : Does == EDoes::On ? "on" : "jump", static_cast<double>(Top.HeightCm),
			static_cast<double>(Top.EdgeCm), static_cast<double>(Top.DepthCm));
		if (Does != Thing.Want)
		{
			std::printf("FAIL %s\n", Thing.Name);
			++Failures;
		}
	}

	// The clip begins where he is: no jump forward or back of his body beyond what the hands' window takes up.
	for (const EDoes Does : {EDoes::Over, EDoes::On})
	{
		for (const float Speed : {0.f, 200.f, 500.f, 700.f})
		{
			for (float Gap = 30.f; Gap <= LookCm(Speed, S); Gap += 10.f)
			{
				const FClip& Clip = ClipFor(Does, Speed, Gap, S);
				const float Start = StartSeconds(Clip, Gap);
				CHECK(Start >= 0.f && Start <= Clip.LatestSeconds);
				const float There = Clip.FromCm - Clip.PerSecond * Start;
				if (Gap >= Clip.FromCm - Clip.PerSecond * Clip.LatestSeconds)
				{
					CHECK(There <= Gap + 1.f && There >= Gap - 40.f);
				}
				// From the key to where he is free again.
				CHECK(Clip.FreeSeconds - Start <= (PaceOf(Speed, S) == EPace::Run ? 1.f : 1.9f));
			}
		}
	}
	// He lands clear of it, whatever its depth.
	for (float Depth = 0.f; Depth <= S.DeepCm; Depth += 5.f)
	{
		FTop Top;
		Top.DepthCm = Depth;
		for (const FClip* Clip : {&OverRun, &OverWalk, &OverStand})
		{
			CHECK(LandCm(*Clip, Top, S) - Depth >= 50.f);
			CHECK(LandCm(*Clip, Top, S) >= Clip->LandCm);
		}
	}
	std::printf("%s\n", Failures == 0 ? "PASS" : "FAIL");
	return Failures == 0 ? 0 : 1;
}
