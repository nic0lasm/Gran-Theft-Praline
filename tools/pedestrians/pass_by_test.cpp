// The street the player looks at is not left empty, and nobody appears in it (GTPPassBy.h).
// g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/pedestrians/pass_by_test.cpp
// With the walkways of a map: ./pass_by_test <Map>.walkways.csv [x y look-in-degrees ...] tells what is seen from there, before and after.

#include "GTPPassBy.h"

#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <sstream>
#include <string>

using namespace GTPWalk;

namespace
{
int Failures = 0;

void Check(bool bOk, const char* What, double Value)
{
	std::printf("%s %s (%.3f)\n", bOk ? "ok  " : "FAIL", What, Value);
	Failures += bOk ? 0 : 1;
}

/** Streets every 60 m over 1 km, houses between them. */
FGraph Town()
{
	FGraph G;
	const auto Node = [](int X, int Y) { return X * 18 + Y; };
	for (int X = 0; X < 18; ++X)
	{
		for (int Y = 0; Y < 18; ++Y)
		{
			for (int Way = 0; Way < 2; ++Way)
			{
				if ((Way ? Y : X) == 17)
				{
					continue;
				}
				FEdge E;
				E.NodeA = Node(X, Y);
				E.NodeB = Way ? Node(X, Y + 1) : Node(X + 1, Y);
				E.Kind = EKind::Pedestrian;
				E.Width = 500.f;
				E.Points = {{X * 6000.f, Y * 6000.f}, {(X + 1 - Way) * 6000.f, (Y + Way) * 6000.f}};
				G.Edges.push_back(E);
			}
		}
	}
	G.Finalize();
	return G;
}

bool Load(const char* Path, FGraph& G)
{
	std::ifstream In(Path);
	std::string Line;
	while (std::getline(In, Line))
	{
		std::stringstream Row(Line);
		std::vector<std::string> Fields;
		for (std::string Field; std::getline(Row, Field, ',');)
		{
			Fields.push_back(Field);
		}
		FEdge E;
		if (Fields.size() < 7)
		{
			continue;
		}
		E.Kind = static_cast<EKind>(std::atoi(Fields[2].c_str()));
		E.NodeA = std::atoi(Fields[3].c_str());
		E.NodeB = std::atoi(Fields[4].c_str());
		E.Width = static_cast<float>(std::atof(Fields[5].c_str())) * 100.f;
		std::stringstream Points(Fields[6]);
		for (std::string Point; std::getline(Points, Point, ';');)
		{
			FPoint P;
			if (std::sscanf(Point.c_str(), "%f %f", &P.X, &P.Y) == 2)
			{
				E.Points.push_back(P);
			}
		}
		if (E.Points.size() >= 2)
		{
			G.Edges.push_back(E);
		}
	}
	G.Finalize();
	return !G.Edges.empty();
}

/** No houses are known here: what is further than Street from every walkway is taken for one. In squares of 1 m. */
class FHouses
{
public:
	FHouses(const FGraph& G, const FPoint& Middle, float InHalf, float Street) : From{Middle.X - InHalf, Middle.Y - InHalf}, Side(static_cast<int>(InHalf / 50.f)), Free(static_cast<std::size_t>(Side) * static_cast<std::size_t>(Side), 0)
	{
		const int Round = static_cast<int>(Street / 100.f);
		for (const FEdge& E : G.Edges)
		{
			for (float S = 0.f; S < E.Length; S += 100.f)
			{
				FPoint P, D;
				SampleEdge(E, S, P, D);
				const int CX = static_cast<int>((P.X - From.X) / 100.f);
				const int CY = static_cast<int>((P.Y - From.Y) / 100.f);
				if (CX < -Round || CY < -Round || CX > Side + Round || CY > Side + Round)
				{
					continue;
				}
				for (int X = std::max(0, CX - Round); X <= std::min(Side - 1, CX + Round); ++X)
				{
					for (int Y = std::max(0, CY - Round); Y <= std::min(Side - 1, CY + Round); ++Y)
					{
						if ((X - CX) * (X - CX) + (Y - CY) * (Y - CY) <= Round * Round)
						{
							Free[static_cast<std::size_t>(X) * static_cast<std::size_t>(Side) + static_cast<std::size_t>(Y)] = 1;
						}
					}
				}
			}
		}
	}
	bool Hides(const FPoint& A, const FPoint& B) const
	{
		const float Long = Distance(A, B);
		for (float S = 0.f; S < Long; S += 80.f)
		{
			const int X = static_cast<int>((A.X + (B.X - A.X) * S / Long - From.X) / 100.f);
			const int Y = static_cast<int>((A.Y + (B.Y - A.Y) * S / Long - From.Y) / 100.f);
			if (X < 0 || Y < 0 || X >= Side || Y >= Side || !Free[static_cast<std::size_t>(X) * static_cast<std::size_t>(Side) + static_cast<std::size_t>(Y)])
			{
				return true;
			}
		}
		return false;
	}

private:
	FPoint From;
	int Side = 0;
	std::vector<char> Free;
};

struct FRun
{
	double Mean = 0.0;
	double Empty = 0.0; // part of the time with two people or fewer
	int Least = 1000;
	int Most = 0;
	double FillSeconds = -1.0;
	int Sent = 0;
	int Appeared = 0;
	int TakenInSight = 0;
	int MostLines = 0; // of sight, in a frame
	double SlowestMs = 0.0;
	double Away = 0.0; // people within 135 m of him but not near
};

/** Three hundred people around a player who stands and looks, or walks on at Speed for a while; bSend: as in the game. */
FRun Play(const FGraph& G, const FHouses& Houses, FPoint Player, FPoint Look, float Speed, bool bSend, float Seconds, unsigned Seed)
{
	const GTPPassBy::FSettings S;
	FSettings Walk;
	Walk.bPurpose = true;
	Walk.bBrake = true;
	Walk.PauseChancePerSecond = 0.f;
	FRng Rng(Seed);
	FWalkRing Ring;
	Ring.Measure(G);
	const std::vector<int> Nobody(Ring.NumParts(), 0);
	std::vector<FWalker> Crowd(300);
	Ring.Cut(G, Player, 2500.f, 13500.f);
	int Tries = 0;
	for (FWalker& W : Crowd)
	{
		Ring.Put(G, Player, Nobody, 0.f, 60, Rng, Walk, W, Tries);
	}
	GTPPassBy::FWays Ways;
	GTPPassBy::FWatch Watch;
	Watch.Resize(Crowd.size());
	FRun Out;
	const float Dt = 1.f / 30.f;
	double NextSend = 0.0;
	FSettings Alone = Walk;
	Alone.bBrake = false;
	FWalker Hero;
	FRng HeroRng(Seed + 100u);
	float Near = NoWay;
	for (std::size_t E = 0; E < G.Edges.size(); ++E)
	{
		for (float Along = 0.f; G.Edges[E].Kind != EKind::Crossing && Along < G.Edges[E].Length; Along += 100.f)
		{
			FPoint P, D;
			SampleEdge(G.Edges[E], Along, P, D);
			if (Distance(P, Player) < Near)
			{
				Near = Distance(P, Player);
				Hero.Edge = static_cast<int>(E);
				Hero.S = Along;
			}
		}
	}
	int Looks = 0;
	for (int Frame = 0; Frame < static_cast<int>(Seconds * 30.f); ++Frame)
	{
		const double Now = Frame / 30.0;
		if (Speed > 0.f)
		{
			// Along the walkways, looking where he goes.
			FPoint Way;
			Hero.SpeedScale = Speed / Alone.WalkSpeed;
			Step(G, Hero, Dt, HeroRng, Alone, false);
			Locate(G, Hero, Player, Way);
			Look = {Look.X + (Way.X - Look.X) * 0.05f, Look.Y + (Way.Y - Look.Y) * 0.05f};
			const float Long = std::max(0.01f, std::sqrt(Look.X * Look.X + Look.Y * Look.Y));
			Look = {Look.X / Long, Look.Y / Long};
		}
		// He turns his head; what counts is what the picture shows.
		const FSight Sight{Player, Look, std::cos(52.f * 3.14159f / 180.f), 11000.f};
		const FSight Picture{Player, Look, std::cos(40.f * 3.14159f / 180.f), 11000.f};
		int Lines = 0;
		const auto IsSeen = [&](const FPoint& Where)
		{
			if (!IsLookedAt(Sight, Where))
			{
				return false;
			}
			Lines += 2;
			return !Houses.Hides(Player, Where);
		};
		if (!Ring.Serves(Player, 200.f))
		{
			Ring.Cut(G, Player, 2500.f, 13500.f);
		}
		for (std::size_t I = 0; I < Crowd.size(); ++I)
		{
			FWalker& W = Crowd[I];
			Step(G, W, Dt, Rng, Walk, false);
			FPoint At, Way;
			Locate(G, W, At, Way);
			if (Distance(At, Player) > 16000.f && Ring.Put(G, Player, Nobody, 0.f, 12, Rng, Walk, W, Tries, [&](const FPoint& Where) { return !IsSeen(Where); }))
			{
				Watch.Forget(I);
			}
		}
		Lines = 0;
		const auto Began = std::chrono::steady_clock::now();
		if (bSend)
		{
			for (int Each = 0; Each < 8; ++Each)
			{
				const std::size_t Who = Watch.Next();
				FPoint At, Way;
				Locate(G, Crowd[Who], At, Way);
				Watch.Saw(Who, IsSeen(At), Distance(At, Player) < S.Within && IsLookedAt(Picture, At), Now);
			}
			// Once everybody was looked at.
			const bool bDue = Frame > 40 && Now >= NextSend;
			if (bDue)
			{
				NextSend = Now + static_cast<double>(S.Every);
				const FPoint Place = GTPPassBy::PlaceLookedAt(Player, Look, Speed, S);
				if (!Ways.Serves(Place, 400.f))
				{
					Ways.Look(G, Place, S.Longest);
				}
				for (std::size_t I = 0; I < Crowd.size(); ++I)
				{
					if (Watch.IsOnHisWay(I, Now, S) && Ways.WayFrom(G, Crowd[I]) > S.Longest)
					{
						Watch.GiveUp(I);
					}
				}
			}
			if (bDue && Watch.CountNear() + Watch.CountOnTheirWay(Now, S) < S.Wanted)
			{
				std::size_t Taken = Crowd.size();
				float Furthest = S.TakenFrom;
				FPoint TakenAt;
				for (std::size_t I = 0; I < Crowd.size(); ++I)
				{
					FPoint At, Way;
					Locate(G, Crowd[I], At, Way);
					if (Watch.MayTake(I, Now, S) && Distance(At, Player) > Furthest)
					{
						Furthest = Distance(At, Player);
						Taken = I;
						TakenAt = At;
					}
				}
				if (Taken < Crowd.size() && !IsSeen(TakenAt) && Ways.Put(G, Player, 2500.f, S, Rng, Walk, [&](const FPoint& Where) { return !IsSeen(Where); }, Crowd[Taken]))
				{
					Watch.Sent(Taken, Now);
					++Out.Sent;
					FPoint At, Way;
					Locate(G, Crowd[Taken], At, Way);
					Out.Appeared += IsLookedAt(Sight, At) && !Houses.Hides(Player, At) ? 1 : 0;
					Out.TakenInSight += IsLookedAt(Sight, TakenAt) && !Houses.Hides(Player, TakenAt) ? 1 : 0;
				}
			}
		}
		Out.MostLines = std::max(Out.MostLines, Lines);
		Out.SlowestMs = std::max(Out.SlowestMs, std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - Began).count());
		if (Frame % 15 == 0)
		{
			int Seen = 0, Around = 0;
			for (const FWalker& W : Crowd)
			{
				FPoint At, Way;
				Locate(G, W, At, Way);
				Seen += Distance(At, Player) < S.Within && IsLookedAt(Picture, At) && !Houses.Hides(Player, At) ? 1 : 0;
				Around += Distance(At, Player) < 13500.f ? 1 : 0;
			}
			if (Out.FillSeconds < 0.0 && Seen >= 8)
			{
				Out.FillSeconds = Now;
			}
			if (Now > 45.0)
			{
				++Looks;
				Out.Mean += Seen;
				Out.Empty += Seen <= 2 ? 1.0 : 0.0;
				Out.Least = std::min(Out.Least, Seen);
				Out.Most = std::max(Out.Most, Seen);
				Out.Away += Around - Seen;
			}
		}
	}
	Out.Mean /= std::max(1, Looks);
	Out.Empty /= std::max(1, Looks);
	Out.Away /= std::max(1, Looks);
	return Out;
}

/** The mean of six of them, the same walk each time with and without. */
FRun Several(const FGraph& G, const FHouses& Houses, const FPoint& Player, const FPoint& Look, float Speed, bool bSend)
{
	FRun All;
	for (unsigned Seed = 1; Seed <= 6; ++Seed)
	{
		const FRun One = Play(G, Houses, Player, Look, Speed, bSend, 150.f, Seed);
		All.Mean += One.Mean / 6.0;
		All.Empty += One.Empty / 6.0;
		All.Away += One.Away / 6.0;
		All.Least = std::min(All.Least, One.Least);
		All.Most = std::max(All.Most, One.Most);
		All.FillSeconds = std::max(All.FillSeconds, One.FillSeconds);
		All.Sent += One.Sent;
		All.Appeared += One.Appeared;
		All.TakenInSight += One.TakenInSight;
		All.MostLines = std::max(All.MostLines, One.MostLines);
		All.SlowestMs = std::max(All.SlowestMs, One.SlowestMs);
	}
	return All;
}

void Tell(const char* What, const FRun& R)
{
	std::printf("     %s: %.1f people seen within 50 m (%d to %d), two or fewer %.0f %% of the time, eight after %.0f s at most; %.0f others around; %d sent in six times, %d appeared in sight, %d taken in sight; %d lines of sight and %.2f ms in a frame at most\n",
		What, R.Mean, R.Least, R.Most, 100.0 * R.Empty, R.FillSeconds, R.Away, R.Sent, R.Appeared, R.TakenInSight, R.MostLines, R.SlowestMs);
}
} // namespace

int main(int Argc, char** Argv)
{
	FGraph G;
	if (Argc > 1)
	{
		if (!Load(Argv[1], G))
		{
			std::fprintf(stderr, "cannot read %s\n", Argv[1]);
			return 2;
		}
		MergeNear(G);
		SplitNear(G);
		JoinNear(G);
		FindGoals(G);
		FindKerbs(G);
		for (int Arg = 2; Arg + 2 < Argc; Arg += 3)
		{
			const FPoint Player{static_cast<float>(std::atof(Argv[Arg])), static_cast<float>(std::atof(Argv[Arg + 1]))};
			const float Turn = static_cast<float>(std::atof(Argv[Arg + 2])) * 3.14159265f / 180.f;
			std::printf("at %s %s, looking at %s degrees\n", Argv[Arg], Argv[Arg + 1], Argv[Arg + 2]);
			const FHouses Houses(G, Player, 90000.f, 450.f);
			for (const float Speed : {0.f, 140.f, 450.f})
			{
				Tell(Speed > 0.f ? (Speed > 200.f ? "runs, before" : "walks, before") : "stands, before", Several(G, Houses, Player, {std::cos(Turn), std::sin(Turn)}, Speed, false));
				Tell(Speed > 0.f ? (Speed > 200.f ? "runs, after " : "walks, after ") : "stands, after ", Several(G, Houses, Player, {std::cos(Turn), std::sin(Turn)}, Speed, true));
			}
		}
		return 0;
	}
	G = Town();
	FindGoals(G);
	const FPoint Player{51000.f, 48000.f};
	const FHouses Houses(G, Player, 90000.f, 450.f);
	for (const float Speed : {0.f, 140.f, 450.f})
	{
		const FRun Before = Several(G, Houses, Player, {1.f, 0.f}, Speed, false);
		const FRun After = Several(G, Houses, Player, {1.f, 0.f}, Speed, true);
		Tell("before", Before);
		Tell("after ", After);
		Check(After.Mean > 1.2 * Before.Mean && After.Empty <= Before.Empty, "more people in the street he looks at", After.Mean);
		Check(After.Most <= 28, "...not a crowd", After.Most);
		Check(After.Appeared == 0 && After.TakenInSight == 0, "...nobody appears nor vanishes before his eyes", After.Appeared);
		Check(After.MostLines <= 2 * (8 + 1 + GTPPassBy::FSettings().Tries), "...lines of sight in a frame", After.MostLines);
	}
	std::printf("%s\n", Failures == 0 ? "pass_by_test: all good" : "pass_by_test: FAILED");
	return Failures == 0 ? 0 : 1;
}
