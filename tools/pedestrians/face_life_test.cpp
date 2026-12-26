// What a passer-by's face does (GTPFaceLife.h), checked without the engine:
//   g++ -std=c++17 -I GranTheftPraline/Source/GranTheftPraline/Public tools/pedestrians/face_life_test.cpp -o /tmp/face_life && /tmp/face_life
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <vector>

#include "GTPFaceLife.h"

namespace
{
int Failures = 0;

void Check(bool bOk, const char* What)
{
	std::printf("%s %s\n", bOk ? "ok  " : "FAIL", What);
	Failures += bOk ? 0 : 1;
}

bool InBounds(const GTPFaceLife::FFace& F)
{
	bool bOk = std::fabs(F.EyesRight) <= 1.f && std::fabs(F.EyesUp) <= 1.f;
	for (const float Each : {F.Blink, F.Jaw, F.Round, F.Wide, F.Smile, F.BrowsUp, F.BrowsDown, F.Worry, F.EyesWide})
	{
		bOk = bOk && Each >= 0.f && Each <= 1.f;
	}
	return bOk;
}
} // namespace

int main()
{
	using namespace GTPFaceLife;
	constexpr float Dt = 1.f / 60.f;
	{
		// Twenty people for a minute each.
		int Fewest = 999, Most = 0;
		float Longest = 0.f, MostShut = 0.f, LongestOpen = 0.f;
		bool bWhole = true, bBounds = true, bMouthShut = true;
		std::vector<int> FirstAt;
		for (std::uint32_t Who = 0; Who < 20; ++Who)
		{
			FLife Life;
			Life.Begin(Who);
			int Blinks = 0, First = -1;
			float Shut = 0.f, Top = 0.f, AllShut = 0.f, Since = 0.f;
			for (int Frame = 0; Frame < 3600; ++Frame)
			{
				Life.Advance(Dt, FAsked());
				const FFace& F = Life.Get();
				bBounds = bBounds && InBounds(F);
				bMouthShut = bMouthShut && F.Jaw < 0.001f;
				if (F.Blink > 0.f)
				{
					Shut += Dt;
					AllShut += Dt;
					Top = std::max(Top, F.Blink);
					Since = 0.f;
				}
				else
				{
					if (Shut > 0.f)
					{
						++Blinks;
						First = First < 0 ? Frame : First;
						Longest = std::max(Longest, Shut);
						bWhole = bWhole && Top > 0.95f;
					}
					Shut = Top = 0.f;
					Since += Dt;
					LongestOpen = std::max(LongestOpen, Since);
				}
			}
			Fewest = std::min(Fewest, Blinks);
			Most = std::max(Most, Blinks);
			MostShut = std::max(MostShut, AllShut / 60.f);
			FirstAt.push_back(First / 6);
		}
		std::printf("     %d to %d blinks a minute, %.2f s at most each, never open for more than %.1f s, shut %.1f %% of the time at most\n",
			Fewest, Most, static_cast<double>(Longest), static_cast<double>(LongestOpen), 100.0 * static_cast<double>(MostShut));
		Check(Fewest >= 10 && Most <= 30, "people blink ten to thirty times a minute");
		Check(Longest < 0.3f && LongestOpen < 6.3f && MostShut < 0.12f, "a blink is short, and the next one never far");
		Check(bWhole, "the lids shut whole");
		Check(bBounds, "every control stays within its bounds");
		Check(bMouthShut, "who says nothing has his mouth shut");
		std::sort(FirstAt.begin(), FirstAt.end());
		const auto Last = std::unique(FirstAt.begin(), FirstAt.end());
		Check(Last - FirstAt.begin() >= 14, "they do not blink together");
	}
	{
		// Shown at 20 images a second a blink must still be seen.
		FLife Life;
		Life.Begin(5);
		float Top = 0.f;
		int Seen = 0;
		for (int Frame = 0; Frame < 1200; ++Frame)
		{
			Life.Advance(0.05f, FAsked());
			Top = std::max(Top, Life.Get().Blink);
			Seen += Life.Get().Blink > 0.6f ? 1 : 0;
		}
		Check(Top > 0.75f && Seen >= 10, "a blink is seen at 20 images a second");
	}
	{
		FLife Life;
		Life.Begin(11);
		FAsked Speaks;
		Speaks.bSpeaks = true;
		int Openings = 0, Still = 0, LongestStill = 0;
		bool bOpen = false, bBounds = true;
		float Widest = 0.f;
		for (int Frame = 0; Frame < 1800; ++Frame)
		{
			Life.Advance(Dt, Speaks);
			const float Jaw = Life.Get().Jaw;
			bBounds = bBounds && InBounds(Life.Get());
			Widest = std::max(Widest, Jaw);
			if (!bOpen && Jaw > 0.13f)
			{
				bOpen = true;
				++Openings;
			}
			bOpen = bOpen && Jaw > 0.10f;
			Still = Jaw < 0.05f ? Still + 1 : 0;
			LongestStill = std::max(LongestStill, Still);
		}
		std::printf("     speaking for 30 s: the mouth opens %d times, %.2f at the widest, still for %.1f s at most\n", Openings, static_cast<double>(Widest), LongestStill / 60.0);
		Check(Openings > 60 && Openings < 180, "two to six syllables a second");
		Check(Widest > 0.25f && Widest < 0.45f && LongestStill < 72, "he speaks, he does not shout, and he takes a breath");
		Check(bBounds, "within bounds while he speaks");
		for (int Frame = 0; Frame < 60; ++Frame)
		{
			Life.Advance(Dt, FAsked());
		}
		Check(Life.Get().Jaw < 0.01f && Life.Get().Round < 0.01f, "he shuts his mouth when he has done");
	}
	{
		FLife Life;
		Life.Begin(3);
		FAsked Turns;
		Turns.ToTurn = 60.f;
		for (int Frame = 0; Frame < 8; ++Frame)
		{
			Life.Advance(Dt, Turns);
		}
		Check(Life.Get().EyesRight > 0.6f, "the eyes are there before the head");
		FAsked Fear;
		Fear.Mood = EMood::Afraid;
		for (int Frame = 0; Frame < 60; ++Frame)
		{
			Life.Advance(Dt, Fear);
		}
		Check(Life.Get().Worry > 0.7f && Life.Get().EyesWide > 0.5f && Life.Get().Jaw > 0.15f, "fear shows within a second");
		Fear.Mood = EMood::Angry;
		for (int Frame = 0; Frame < 60; ++Frame)
		{
			Life.Advance(Dt, Fear);
		}
		Check(Life.Get().BrowsDown > 0.7f && Life.Get().Worry < 0.1f && Life.Get().Smile < 0.05f, "anger takes its place");
	}
	{
		const std::vector<float> Away = {100.f, 700.f, -1.f, 300.f, 250.f, 590.f, 620.f};
		std::vector<char> Alive(Away.size(), 0);
		FRules Rules;
		Check(Choose(Rules, Away, Alive, static_cast<int>(Away.size())) == 4 && Alive[0] && !Alive[1] && !Alive[2] && Alive[3] && Alive[4] && Alive[5] && !Alive[6], "those within reach and in the picture");
		Alive[1] = 1;
		Check(Choose(Rules, Away, Alive, static_cast<int>(Away.size())) == 5 && Alive[1], "who has one keeps it a little further");
		Rules.Most = 2;
		Check(Choose(Rules, Away, Alive, static_cast<int>(Away.size())) == 2 && Alive[0] && Alive[4], "the nearest when there are too many");
		const std::vector<float> Same(5, 200.f);
		std::vector<char> Five(5, 0);
		Check(Choose(Rules, Same, Five, 5) == 2, "never more than the most, even at the same distance");
	}
	{
		// Five people come within reach in the same frame, and one more is alive already and goes.
		const std::vector<float> Away = {400.f, 300.f, 500.f, 200.f, 350.f, -1.f};
		std::vector<char> Had = {0, 0, 0, 0, 0, 1}, Alive;
		const FRules Rules;
		FTurns Turns;
		std::vector<int> Order, At;
		int MostInOne = 0;
		bool bSlept = false;
		for (int Frame = 0; Frame < 240; ++Frame)
		{
			Alive = Had;
			Choose(Rules, Away, Alive, 6);
			Turns.Let(Dt, Away, Had, Alive, 6);
			int Woken = 0;
			for (int I = 0; I < 6; ++I)
			{
				if (Alive[static_cast<std::size_t>(I)] && !Had[static_cast<std::size_t>(I)])
				{
					++Woken;
					Order.push_back(I);
					At.push_back(Frame);
				}
			}
			MostInOne = std::max(MostInOne, Woken);
			bSlept = bSlept || (Frame == 0 && !Alive[5]);
			Had = Alive;
		}
		Check(MostInOne == 1 && Order == std::vector<int>({3, 1, 4, 0, 2}), "one face wakes at a time, the nearest first");
		bool bApart = At.size() == 5 && At[0] == 0;
		for (std::size_t I = 1; I < At.size(); ++I)
		{
			bApart = bApart && At[I] - At[I - 1] >= 30 && At[I] - At[I - 1] <= 31;
		}
		Check(bApart, "the first at once, the others half a second apart");
		Check(bSlept, "who goes back to sleep does not wait");
	}
	std::printf("%s\n", Failures == 0 ? "all good" : "FAILED");
	return Failures == 0 ? EXIT_SUCCESS : EXIT_FAILURE;
}
