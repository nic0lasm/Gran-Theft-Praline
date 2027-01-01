// Two who walk together (GTPPairs.h) in a town made here: side by side nearly all the time, at one pace, round the corners and
// over the crossings, through no thing, and each on his own when something happens.
// g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/pedestrians/pairs_test.cpp

#include "GTPGaze.h"
#include "GTPPairs.h"
#include "GTPStreetThings.h"
#include "walk_town.h"

#include <cstdio>

static int Failures = 0;

static void Check(bool bOk, const char* What, double Value)
{
	std::printf("%s %s (%.3f)\n", bOk ? "ok  " : "FAIL", What, Value);
	Failures += bOk ? 0 : 1;
}

int main()
{
	using namespace GTPPairs;
	const GTPPairs::FSettings S;
	FGraph G = Town();
	FindGoals(G);
	GTPWalk::FSettings Walk;
	Walk.bPurpose = true;
	Walk.bBrake = true;
	Walk.PauseChancePerSecond = 0.f;
	int Together = 0, Frames = 0, Apart = 0, Abreast = 0, File = 0, Lost = 0, Corners = 0, InThing = 0, Fast = 0, Slow = 0, OffWay = 0;
	float Nearest = 1.e9f, Furthest = 0.f, Fastest = 0.f, Jump = 0.f, OutBy = 0.f;
	double SpeedOff = 0.0;
	for (const float Rate : {30.f, 60.f})
	{
		for (int Pair = 0; Pair < 30; ++Pair)
		{
			FRng Rng(static_cast<unsigned>(100 + Pair));
			FWalker Leader, Other;
			Place(G, Leader, Rng, Walk);
			PickLane(G, Leader, Rng, Walk);
			FPoint At, Way;
			Locate(G, Leader, At, Way);
			FLead Lead;
			Lead.Walker = Leader;
			Lead.At = At;
			Lead.Yaw = std::atan2(Way.Y, Way.X) * 57.29578f;
			Lead.bFree = true;
			// A bin or a tree every eleven metres or so, by the edge of the walkways; the one who leads goes by at their side.
			const FIsTaken Taken = [](const FPoint& Where, float Gap)
			{
				const auto In = [](float V, float Every) { return V - std::floor(V / Every) * Every; };
				// The walkways run every 92 m, and 80 m further: a row along the left and one along the right of each.
				for (const float Line : {0.f, 8000.f})
				{
					for (const float Side : {-95.f, 95.f})
					{
						if (std::hypot(In(Where.X, 1130.f) - 500.f, In(Where.Y - Line - Side + 4600.f, 9200.f) - 4600.f) < 20.f + Gap
							|| std::hypot(In(Where.Y, 1130.f) - 500.f, In(Where.X - Line - Side + 4600.f, 9200.f) - 4600.f) < 20.f + Gap)
						{
							return true;
						}
					}
				}
				return false;
			};
			FPair P;
			P.Index = Pair;
			Join(P, G, Lead, nullptr, Taken, S);
			const FPoint Off = OffsetAt(P.Angle, P.Heading, S);
			FPoint His{At.X + Off.X, At.Y + Off.Y};
			const float Dt = 1.f / Rate;
			int Edge = Leader.Edge;
			for (int Frame = 0; Frame < static_cast<int>(120.f * Rate); ++Frame)
			{
				const FPoint Before = At;
				// Stopped now and then, as at a light.
				const bool bStops = std::fmod(static_cast<float>(Frame) * Dt, 40.f) > 34.f;
				if (!bStops)
				{
					GTPWalk::Step(G, Leader, Dt, Rng, Walk, false);
				}
				Corners += Leader.Edge != Edge ? 1 : 0;
				Edge = Leader.Edge;
				Locate(G, Leader, At, Way);
				float Speed = 0.f;
				const FPoint Goes = WayGone(Before, At, Way, Dt, Speed);
				const float Want = std::atan2(Goes.Y, Goes.X) * 57.29578f;
				Lead.Yaw = Degrees(Lead.Yaw + std::max(-330.f * Dt, std::min(330.f * Dt, Degrees(Want - Lead.Yaw) * (1.f - std::exp(-8.f * Dt)))));
				Lead.Walker = Leader;
				Lead.At = At;
				Lead.Speed = bStops ? 0.f : Speed;
				FMoved Moved;
				if (!GTPPairs::Step(P, G, Lead, His, 0.f, Dt, Taken, S, Moved))
				{
					++Lost;
					break;
				}
				Level(G, Other, P, Lead, S);
				++Frames;
				const float Went = std::hypot(Moved.At.X - His.X, Moved.At.Y - His.Y);
				Jump = std::max(Jump, Went);
				His = Moved.At;
				const float Far = std::hypot(His.X - At.X, His.Y - At.Y);
				Nearest = std::min(Nearest, Far);
				Furthest = std::max(Furthest, Far);
				Fastest = std::max(Fastest, Moved.Speed);
				Together += Far < 110.f ? 1 : 0;
				Apart += Far > 130.f ? 1 : 0;
				const float H = Lead.Yaw / 57.29578f;
				const float Right = -(His.X - At.X) * std::sin(H) + (His.Y - At.Y) * std::cos(H);
				Abreast += std::fabs(Right) > 58.f && std::fabs(Right) < 92.f && Far < 95.f ? 1 : 0;
				File += std::fabs(P.Angle - 180.f) < 20.f ? 1 : 0;
				InThing += Taken(His, 12.f) && !Taken(At, 30.f) ? 1 : 0;
				SpeedOff += std::fabs(Moved.Speed - Lead.Speed);
				Fast += Moved.Speed > Lead.Speed * 1.35f + 10.f ? 1 : 0;
				Slow += Moved.Speed < Lead.Speed * 0.6f ? 1 : 0;
				OffWay += Moved.Speed > 35.f && Moved.Way.X * std::cos(H) + Moved.Way.Y * std::sin(H) < 0.5f ? 1 : 0;
				FPoint Level1, Way1;
				Locate(G, Other, Level1, Way1);
				OutBy = std::max(OutBy, std::hypot(Level1.X - His.X, Level1.Y - His.Y));
			}
		}
	}
	const double All = std::max(1, Frames);
	std::printf("     %d corners; speeds differ by %.1f cm/s on average, too fast %.1f %% of the time, too slow %.1f %%, turned away %.2f %%\n", Corners, SpeedOff / All, 100.0 * Fast / All, 100.0 * Slow / All, 100.0 * OffWay / All);
	Check(Lost == 0, "two who walk never lose each other (times)", Lost);
	Check(Together / All > 0.93, "within 110 cm of each other (part of the time)", Together / All);
	Check(Abreast / All > 0.75, "...side by side", Abreast / All);
	Check(File / All < 0.15, "...one behind the other, for want of room", File / All);
	// In the game GTPBodySpace.h keeps them 42 cm apart whatever happens here.
	Check(Nearest > 40.f, "never in one another (cm, from middle to middle)", Nearest);
	Check(Furthest < 260.f, "at the furthest, round a corner (cm)", Furthest);
	Check(Apart / All < 0.05, "...further than 130 cm (part of the time)", Apart / All);
	Check(Fastest < 260.f, "the one who keeps up goes at (cm/s)", Fastest);
	Check(Jump < 9.f, "...and never jumps (cm in a frame)", Jump);
	Check(InThing / All < 0.004, "nobody walks through a tree (part of the time)", InThing / All);
	Check(OutBy < 400.f, "his place on the walkway is near him (cm)", OutBy);

	// Numbers: one in four walks with somebody, each pair has one who leads and one who does not.
	int With = 0, Leads = 0;
	for (int Person = 0; Person < 800; ++Person)
	{
		With += PairOf(Person) >= 0 ? 1 : 0;
		Leads += PairOf(Person) >= 0 && LeadsPair(Person) ? 1 : 0;
	}
	Check(With == 200 && Leads == 100, "of 800 people so many walk with somebody", With);

	// A fright, a car, an accident: no more together. Waiting at a light: still.
	FWalker W;
	W.Edge = 0;
	Check(IsFree(W), "who walks may walk with somebody", 1.0);
	W.FleeTimeLeft = 3.f;
	Check(!IsFree(W), "...who runs away does not", 0.0);
	W.FleeTimeLeft = 0.f;
	W.DodgeReact = 0.2f;
	Check(!IsFree(W), "...nor who sees a car come at him", 0.0);
	W.DodgeReact = -1.f;
	W.Pause = 4.f;
	W.PauseKind = EPause::Gawk;
	Check(!IsFree(W), "...nor who looks at an accident", 0.0);
	W.Pause = 0.f;
	W.WaitSlot = 1;
	W.CrossingWait = 3.f;
	Check(IsFree(W), "...who waits at a light does", 1.0);

	// He had gone off and comes back: from wherever he stands he takes a side without going through the other.
	{
		FLead Lead;
		Lead.bFree = true;
		Lead.Walker.Edge = 0;
		Lead.Walker.S = 2000.f;
		float Least = 1.e9f, Most = 0.f;
		for (int From = 0; From < 24; ++From)
		{
			Lead.At = {2000.f, 0.f};
			FPair P;
			const float A = 0.2618f * static_cast<float>(From);
			FPoint His{2000.f + 220.f * std::cos(A), 220.f * std::sin(A)};
			Join(P, G, Lead, &His, nullptr, S);
			float Far = 0.f;
			for (int Frame = 0; Frame < 360; ++Frame)
			{
				Lead.Speed = 120.f;
				Lead.At.X += 2.f;
				FMoved Moved;
				GTPPairs::Step(P, G, Lead, His, 0.f, 1.f / 60.f, nullptr, S, Moved);
				His = Moved.At;
				Far = std::hypot(His.X - Lead.At.X, His.Y - Lead.At.Y);
				Least = std::min(Least, Far);
			}
			Most = std::max(Most, Far);
		}
		Check(Least > 42.f, "coming back from any side he keeps clear of the other by (cm)", Least);
		Check(Most < 110.f, "...and is beside him six seconds later (cm)", Most);
	}

	// They talk: some of the time, each in turn, and look at each other without walking blind.
	{
		int Talks = 0, Count = 0, Words[2] = {0, 0}, Looks1 = 0, Spoken = 0;
		float LongestAway = 0.f, Away = 0.f;
		for (int Pair = 0; Pair < 20; ++Pair)
		{
			GTPGaze::FGaze Gaze;
			for (int Frame = 0; Frame < 18000; ++Frame)
			{
				const double Now = static_cast<double>(Frame) / 60.0;
				const int Who = GTPPairs::WhoSpeaks(Pair, Now);
				++Count;
				Talks += Who >= 0 ? 1 : 0;
				Words[1] += Who == 1 ? 1 : 0;
				Words[0] += Who == 0 ? 1 : 0;
				Gaze.bTalks = Who >= 0;
				Gaze.TalkSide = GTPPairs::Looks(Now, 0.05f * static_cast<float>(Pair), Who == 0, 90.f);
				GTPGaze::Step(Gaze, GTPGaze::FSeen(), true, false, 0.1f, 1.f / 60.f, GTPGaze::FSettings());
				if (Who >= 0)
				{
					++Spoken;
					const bool bAt = Gaze.Yaw > 30.f;
					Looks1 += bAt ? 1 : 0;
					Away = bAt ? Away + 1.f / 60.f : 0.f;
					LongestAway = std::max(LongestAway, Away);
				}
			}
		}
		const double Part = static_cast<double>(Talks) / Count;
		Check(Part > 0.5 && Part < 0.8, "they talk (part of the time)", Part);
		Check(Words[0] > Talks / 3 && Words[1] > Talks / 3, "...each has the word (part of it)", static_cast<double>(Words[1]) / std::max(1, Talks));
		Check(Looks1 > Spoken / 5 && Looks1 < Spoken / 2, "...and looks at the other (part of it)", static_cast<double>(Looks1) / std::max(1, Spoken));
		Check(LongestAway < 1.8f, "...never for longer than (s)", LongestAway);
	}
	std::printf(Failures ? "%d FAILED\n" : "all good\n", Failures);
	return Failures ? 1 : 0;
}
