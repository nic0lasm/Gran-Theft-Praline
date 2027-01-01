// People who stand and talk (GTPTalkLife.h, GTPArms.h Speak): what somebody who looks at them for twenty seconds sees.
// The weight changes legs, the one who speaks does different things with his hands, the others look at him and nod.
// g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/pedestrians/talk_life_test.cpp

#include "GTPArms.h"
#include "GTPGaze.h"
#include "GTPTalkLife.h"

#include <cstdio>
#include <set>

using namespace GTPTalkLife;

static int Failures = 0;

static void Check(bool bOk, const char* What, double Value)
{
	std::printf("%s %s (%.3f)\n", bOk ? "ok  " : "FAIL", What, Value);
	Failures += bOk ? 0 : 1;
}

int main()
{
	constexpr float Dt = 1.f / 60.f;
	int LeastChanges = 99, LeastWays = 99, Twice = 0, Turns = 0;
	float LeastHips = 99.f, Fastest = 0.f, MostDown = 0.f, LeastLooked = 1.f, LeastNod = 99.f, LeastTurn = 99.f, Shortest = 99.f, Longest = 0.f;
	double WaysSum = 0.0, LookedSum = 0.0;
	int Windows = 0;
	for (int Joined = 2; Joined <= 3; ++Joined)
	{
		for (int Group = 0; Group < 12; ++Group)
		{
			FStanding Stands[3];
			GTPGaze::FGaze Gaze[3];
			float Owns[3];
			for (int Seat = 0; Seat < Joined; ++Seat)
			{
				Owns[Seat] = 0.61803f * static_cast<float>(Group * 3 + Seat + 1);
				Owns[Seat] -= std::floor(Owns[Seat]);
				Stands[Seat].Ask(true, false, false, Owns[Seat]);
			}
			double Now = 40.0 * Group;
			int Was = -2, Heard = 0;
			float Since = 0.f;
			for (int Window = 0; Window < 9; ++Window)
			{
				int Changes[3] = {Stands[0].Changed(), Stands[1].Changed(), Stands[2].Changed()};
				float Low[3] = {99.f, 99.f, 99.f}, High[3] = {-99.f, -99.f, -99.f}, Looked[3] = {0.f, 0.f, 0.f}, Listened[3] = {0.f, 0.f, 0.f}, Nod[3] = {0.f, 0.f, 0.f};
				float TurnLow[3] = {99.f, 99.f, 99.f}, TurnHigh[3] = {-99.f, -99.f, -99.f}, Spoke[3] = {0.f, 0.f, 0.f};
				std::set<int> Ways[3];
				for (int Frame = 0; Frame < 1200; ++Frame)
				{
					Now += static_cast<double>(Dt);
					const int Speaker = WhoSpeaks(Joined, Group, Now);
					Since += Dt;
					if (Speaker != Was)
					{
						// The first one had begun before.
						if (Was >= 0 && ++Heard > 1)
						{
							++Turns;
							Shortest = std::min(Shortest, Since);
							Longest = std::max(Longest, Since);
						}
						Was = Speaker;
						Since = 0.f;
					}
					for (int Seat = 0; Seat < Joined; ++Seat)
					{
						FStanding& His = Stands[Seat];
						const FStance Before = His.Get();
						His.Ask(true, Speaker == Seat, Speaker != Seat, Owns[Seat]);
						His.Advance(Dt);
						const FStance S = His.Get();
						Fastest = std::max(Fastest, std::fabs(S.Aside - Before.Aside) / Dt);
						Fastest = std::max(Fastest, std::fabs(S.Down - Before.Down) / Dt);
						MostDown = std::max(MostDown, S.Down);
						Low[Seat] = std::min(Low[Seat], S.Aside);
						High[Seat] = std::max(High[Seat], S.Aside);
						Nod[Seat] = std::max(Nod[Seat], S.Nod);
						// The others of three stand 30 degrees to each side of what he faces.
						const float To[2] = {Joined == 2 ? 0.f : -30.f, 30.f};
						const int Index = Speaker == Seat ? -1 : ((Speaker - Seat + Joined) % Joined) - 1;
						Gaze[Seat].bTalks = true;
						Gaze[Seat].TalkSide = Looks(Now, Owns[Seat], To, Joined - 1, Index);
						GTPGaze::Step(Gaze[Seat], GTPGaze::FSeen(), false, false, 0.9f, Dt, GTPGaze::FSettings());
						if (Index >= 0)
						{
							Listened[Seat] += Dt;
							Looked[Seat] += std::fabs(Gaze[Seat].Yaw - To[Index]) < 12.f ? Dt : 0.f;
							continue;
						}
						Spoke[Seat] += Dt;
						TurnLow[Seat] = std::min(TurnLow[Seat], S.Turn);
						TurnHigh[Seat] = std::max(TurnHigh[Seat], S.Turn);
						// As GTPArms::Speaks counts them.
						Ways[Seat].insert(GTPArms::SpeakWay(static_cast<int>((Now - 40.0 * Group + 37.0 * static_cast<double>(Owns[Seat])) / 2.0), Owns[Seat]));
					}
				}
				for (int Seat = 0; Seat < Joined; ++Seat)
				{
					++Windows;
					LeastChanges = std::min(LeastChanges, Stands[Seat].Changed() - Changes[Seat]);
					LeastHips = std::min(LeastHips, High[Seat] - Low[Seat]);
					LeastNod = std::min(LeastNod, Nod[Seat]);
					if (Spoke[Seat] > 7.f)
					{
						LeastWays = std::min(LeastWays, static_cast<int>(Ways[Seat].size()));
						LeastTurn = std::min(LeastTurn, TurnHigh[Seat] - TurnLow[Seat]);
					}
					WaysSum += static_cast<double>(Ways[Seat].size());
					const float Part = Looked[Seat] / std::max(Listened[Seat], 1.f);
					LeastLooked = Listened[Seat] > 7.f ? std::min(LeastLooked, Part) : LeastLooked;
					LookedSum += Part;
				}
			}
			for (double T = 0.0; T < 400.0; T += 0.05)
			{
				const int Who = WhoSpeaks(Joined, Group, T);
				Twice += Who < 0 || Who >= Joined ? 1 : 0;
			}
		}
	}
	Check(LeastChanges >= 2, "in any twenty seconds each changes legs at least so many times", LeastChanges);
	Check(LeastHips >= 3.f, "...the hips go from side to side by (cm)", LeastHips);
	Check(Fastest < 12.f, "...without haste (cm/s)", Fastest);
	Check(MostDown < 1.5f, "...and hardly down (cm)", MostDown);
	Check(LeastWays >= 3, "who speaks for seven seconds does so many things with his hands at least", LeastWays);
	std::printf("     %.1f on average, over %d people seen for twenty seconds\n", WaysSum / Windows, Windows);
	Check(LeastTurn > 3.f, "...and his chest turns by (degrees)", LeastTurn);
	Check(LeastLooked > 0.5f, "who listens looks at the one who speaks (part of the time)", LeastLooked);
	Check(LookedSum / Windows < 0.9, "...on average, for he looks away now and then", LookedSum / Windows);
	Check(LeastNod > 3.f, "...he nods (degrees)", LeastNod);
	Check(Twice == 0, "always one of them has the word", Twice);
	Check(Shortest > 1.9f && Longest < 7.3f, "a turn lasts up to (s)", Longest);
	Check(Turns > 200, "turns seen", Turns);

	// Walking off: nothing of it is left by his first step, and nothing jumps.
	{
		FStanding His;
		His.Ask(true, true, false, 0.3f);
		for (int Frame = 0; Frame < 600; ++Frame)
		{
			His.Advance(Dt);
		}
		float Most = 0.f;
		int Frames = 0;
		while (His.IsOn() && Frames < 200)
		{
			const float Before = His.Get().Aside;
			His.Ask(false, false, false, 0.3f);
			His.Advance(Dt);
			Most = std::max(Most, std::fabs(His.Get().Aside - Before));
			++Frames;
		}
		Check(Frames < 25, "he walks: gone after (frames)", Frames);
		Check(Most < 0.4f, "...without a jump (cm in a frame)", Most);
		Check(std::fabs(His.Get().Aside) + std::fabs(His.Get().Lean) + std::fabs(His.Get().Roll) < 1.e-6f, "...and it is nothing at all then", 0.0);
	}

	// Two of a group do not do it together.
	{
		FStanding A, B;
		A.Ask(true, false, true, 0.21f);
		B.Ask(true, false, true, 0.83f);
		int Same = 0, Count = 0;
		for (int Frame = 0; Frame < 7200; ++Frame)
		{
			const int WasA = A.Changed(), WasB = B.Changed();
			A.Advance(Dt);
			B.Advance(Dt);
			Count += A.Changed() != WasA ? 1 : 0;
			Same += A.Changed() != WasA && B.Changed() != WasB ? 1 : 0;
		}
		Check(Count > 10 && Same == 0, "two of them do not change legs in the same frame", Same);
	}

	// What the hands do: one is never in the other, whatever follows what.
	{
		float Least = 99.f, Jump = 0.f;
		for (float Own = 0.02f; Own < 1.f; Own += 0.07f)
		{
			GTPArms::FVec Was[2];
			for (int Frame = 0; Frame < 3600; ++Frame)
			{
				const GTPArms::FPose Pose = GTPArms::PoseOf(GTPArms::EGesture::Speak, static_cast<float>(Frame) * Dt, Own, true);
				GTPArms::FVec From[2], Tip[2];
				for (int Side = 0; Side < 2; ++Side)
				{
					From[Side] = GTPArms::FVec{0.f, Side == 0 ? -17.f : 17.f, 0.f} + Pose.Arms[Side].Wrist;
					Tip[Side] = From[Side] + GTPArms::Unit(Pose.Arms[Side].Fingers) * 14.f;
					Jump = Frame > 0 ? std::max(Jump, GTPArms::Length(From[Side] - Was[Side]) / Dt) : Jump;
					Was[Side] = From[Side];
				}
				for (int I = 0; I <= 8; ++I)
				{
					for (int J = 0; J <= 8; ++J)
					{
						const GTPArms::FVec X = From[0] + (Tip[0] - From[0]) * (static_cast<float>(I) / 8.f);
						const GTPArms::FVec Y = From[1] + (Tip[1] - From[1]) * (static_cast<float>(J) / 8.f);
						Least = std::min(Least, GTPArms::Length(X - Y));
					}
				}
			}
		}
		Check(Least > 3.f, "the two hands stay apart by (cm, from bone to bone)", Least);
		Check(Jump < 160.f, "a hand goes at (cm/s)", Jump);
	}
	std::printf(Failures ? "%d FAILED\n" : "all good\n", Failures);
	return Failures ? 1 : 0;
}
