// The street the player looks at is not left empty, and nobody appears in it (GTPPassBy.h).
// g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/pedestrians/pass_by_test.cpp
// With the walkways of a map: ./pass_by_test <Map>.walkways.csv [houses.txt] [x y look-in-degrees ...] tells what is seen from there, before
// and after. houses.txt: an outline a line, "x y;x y;...". Without it the houses are guessed, and hide too much of a street.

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

/**
 * What hides people, in squares of half a metre: the houses of a file, or else all that is further than Street from every
 * walkway. Some walkways run a little into the houses of the file, where the game draws none: a strip along them is free.
 */
class FHouses
{
public:
	FHouses(const FGraph& G, const FPoint& Middle, float InHalf, float Street, const std::vector<std::vector<FPoint>>& Known = {})
		: From{Middle.X - InHalf, Middle.Y - InHalf}, Side(static_cast<int>(2.f * InHalf / Cell)), Free(static_cast<std::size_t>(Side) * static_cast<std::size_t>(Side), Known.empty() ? 0 : 1)
	{
		for (const std::vector<FPoint>& House : Known)
		{
			Build(House);
		}
		const int Round = static_cast<int>((Known.empty() ? Street : 250.f) / Cell);
		for (std::size_t Each = 0; Each < G.Edges.size(); ++Each)
		{
			const FEdge& E = G.Edges[Each];
			for (float S = 0.f; S < E.Length; S += 100.f)
			{
				FPoint P, D;
				SampleEdge(E, S, P, D);
				const int CX = static_cast<int>((P.X - From.X) / Cell);
				const int CY = static_cast<int>((P.Y - From.Y) / Cell);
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
							At(X, Y) = 1;
						}
					}
				}
			}
		}
	}
	bool Hides(const FPoint& A, const FPoint& B) const
	{
		const float Long = Distance(A, B);
		for (float S = 0.f; S < Long; S += 40.f)
		{
			const int X = static_cast<int>((A.X + (B.X - A.X) * S / Long - From.X) / Cell);
			const int Y = static_cast<int>((A.Y + (B.Y - A.Y) * S / Long - From.Y) / Cell);
			if (X < 0 || Y < 0 || X >= Side || Y >= Side || !Free[static_cast<std::size_t>(X) * static_cast<std::size_t>(Side) + static_cast<std::size_t>(Y)])
			{
				return true;
			}
		}
		return false;
	}

private:
	static constexpr float Cell = 50.f;
	char& At(int X, int Y) { return Free[static_cast<std::size_t>(X) * static_cast<std::size_t>(Side) + static_cast<std::size_t>(Y)]; }
	/** Fills an outline, row by row. */
	void Build(const std::vector<FPoint>& House)
	{
		float Low = 1e9f, High = -1e9f;
		for (const FPoint& P : House)
		{
			Low = std::min(Low, P.X);
			High = std::max(High, P.X);
		}
		for (int X = std::max(0, static_cast<int>((Low - From.X) / Cell)); X <= std::min(Side - 1, static_cast<int>((High - From.X) / Cell)); ++X)
		{
			const float Row = From.X + (static_cast<float>(X) + 0.5f) * Cell;
			std::vector<float> Walls;
			for (std::size_t I = 0; I < House.size(); ++I)
			{
				const FPoint& A = House[I];
				const FPoint& B = House[(I + 1) % House.size()];
				if ((A.X <= Row) != (B.X <= Row))
				{
					Walls.push_back(A.Y + (B.Y - A.Y) * (Row - A.X) / (B.X - A.X));
				}
			}
			std::sort(Walls.begin(), Walls.end());
			for (std::size_t I = 1; I < Walls.size(); I += 2)
			{
				for (int Y = std::max(0, static_cast<int>((Walls[I - 1] - From.Y) / Cell)); Y <= std::min(Side - 1, static_cast<int>((Walls[I] - From.Y) / Cell)); ++Y)
				{
					At(X, Y) = 0;
				}
			}
		}
	}

	FPoint From;
	int Side = 0;
	std::vector<char> Free;
};

/** The outlines of houses, one a line: x y;x y;... in the units of the walkways. */
std::vector<std::vector<FPoint>> LoadHouses(const char* Path)
{
	std::vector<std::vector<FPoint>> Out;
	std::ifstream In(Path);
	for (std::string Line; std::getline(In, Line);)
	{
		std::vector<FPoint> House;
		std::stringstream Points(Line);
		for (std::string Point; std::getline(Points, Point, ';');)
		{
			FPoint P;
			if (std::sscanf(Point.c_str(), "%f %f", &P.X, &P.Y) == 2)
			{
				House.push_back(P);
			}
		}
		if (House.size() > 2)
		{
			Out.push_back(House);
		}
	}
	return Out;
}

struct FRun
{
	double Mean = 0.0;
	double Empty = 0.0; // part of the time with two people or fewer
	double Crowded = 0.0; // part of the time with more than twice as many as wanted
	double Close = 0.0; // people seen within 30 m
	double TooMany = 0.0; // part of the time with more than 22 of them
	int SentOff = 0;
	double AtFirst = 0.0; // people seen after a second and a half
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

/** People (three hundred in the game) around a player who stands and looks, or walks on at Speed for a while; bSend: as in the game. */
FRun Play(const FGraph& G, const FHouses& Houses, FPoint Player, FPoint Look, float Speed, bool bSend, const GTPPassBy::FSettings& Base, std::size_t People, float Seconds, unsigned Seed)
{
	GTPPassBy::FSettings S = Base;
	FSettings Walk;
	Walk.bPurpose = true;
	Walk.bBrake = true;
	Walk.PauseChancePerSecond = 0.f;
	FRng Rng(Seed);
	FWalkRing Ring;
	Ring.Measure(G);
	const std::vector<int> Nobody(Ring.NumParts(), 0);
	std::vector<FWalker> Crowd(People);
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
	FPoint Asked{1e9f, 1e9f};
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
		S = GTPPassBy::AtSpeed(Base, Now < 1.0 ? 0.f : Speed);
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
			// He has just come: everybody is looked at in a few frames, and the street is filled before he sees it.
			const bool bJustCome = Now < 1.0;
			for (int Each = 0; Each < (bJustCome ? 40 : 8); ++Each)
			{
				const std::size_t Who = Watch.Next();
				FPoint At, Way;
				Locate(G, Crowd[Who], At, Way);
				Watch.Saw(Who, IsSeen(At), Distance(At, Player) < S.Within && IsLookedAt(Picture, At), Distance(At, Player) < S.Close, Now);
			}
			const bool bDue = Now >= 0.4 && (bJustCome || Now >= NextSend);
			if (bDue)
			{
				NextSend = Now + static_cast<double>(S.Every);
				const FPoint Ahead = GTPPassBy::PlaceLookedAt(Player, Look, Speed, S);
				if (Distance(Ahead, Asked) > 400.f)
				{
					Asked = Ahead;
					const FSight Street{Player, Look, Picture.CosHalf, std::max(S.Within, Distance(Ahead, Player))};
					Ways.Look(G, GTPPassBy::PlaceSeen(G, Street, Ahead, 1000.f, S.Looks, IsSeen), S.Longest);
				}
				for (std::size_t I = 0; I < Crowd.size(); ++I)
				{
					if (Watch.IsOnHisWay(I, Now, S) && Ways.WayFrom(G, Crowd[I]) > S.Longest)
					{
						Watch.GiveUp(I);
					}
				}
			}
			if (bDue && !bJustCome && Watch.IsFull(S))
			{
				std::size_t Off = Crowd.size();
				float Nearest = S.ComingFrom;
				FPoint OffAt;
				for (std::size_t I = 0; I < Crowd.size(); ++I)
				{
					FPoint At, Way;
					Locate(G, Crowd[I], At, Way);
					if (Watch.MayGoElsewhere(I, Now, S) && Distance(At, Player) >= 2500.f && Distance(At, Player) < Nearest)
					{
						Nearest = Distance(At, Player);
						Off = I;
						OffAt = At;
					}
				}
				const auto MayStand = [&](const FPoint& Where) { return Distance(Where, Player) >= S.FurtherOff && !IsSeen(Where); };
				if (Off < Crowd.size() && !IsSeen(OffAt) && Ring.Put(G, Player, Nobody, 0.f, 12, Rng, Walk, Crowd[Off], Tries, MayStand))
				{
					Watch.Forget(Off);
					++Out.SentOff;
					FPoint At, Way;
					Locate(G, Crowd[Off], At, Way);
					Out.Appeared += IsLookedAt(Sight, At) && !Houses.Hides(Player, At) ? 1 : 0;
					Out.TakenInSight += IsLookedAt(Sight, OffAt) && !Houses.Hides(Player, OffAt) ? 1 : 0;
				}
			}
			if (bDue && Watch.IsShort(Now, S))
			{
				std::size_t Taken = Crowd.size();
				float Furthest = S.TakenFrom;
				FPoint TakenAt;
				for (std::size_t I = 0; I < Crowd.size(); ++I)
				{
					FPoint At, Way;
					Locate(G, Crowd[I], At, Way);
					if (Watch.MayTake(I, Now, S, bJustCome) && Distance(At, Player) > Furthest)
					{
						Furthest = Distance(At, Player);
						Taken = I;
						TakenAt = At;
					}
				}
				const auto MayStand = [&](const FPoint& Where) { return bJustCome ? Distance(Where, Player) < S.Within && IsLookedAt(Picture, Where) && IsSeen(Where) : !IsSeen(Where); };
				const bool bTaken = Taken < Crowd.size() && (bJustCome || !IsSeen(TakenAt)) && Ways.Put(G, Player, bJustCome ? S.AtOnceFrom : 2500.f, S, Rng, Walk, MayStand, Crowd[Taken]);
				if (bTaken && bJustCome)
				{
					Watch.PutNear(Taken, Now);
				}
				else if (bTaken)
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
			int Seen = 0, Around = 0, Close = 0;
			for (const FWalker& W : Crowd)
			{
				FPoint At, Way;
				Locate(G, W, At, Way);
				const bool bSeen = Distance(At, Player) < S.Within && IsLookedAt(Picture, At) && !Houses.Hides(Player, At);
				Seen += bSeen ? 1 : 0;
				Close += bSeen && Distance(At, Player) < S.Close ? 1 : 0;
				Around += Distance(At, Player) < 13500.f ? 1 : 0;
			}
			if (Frame == 45)
			{
				Out.AtFirst = Seen;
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
				Out.Crowded += Seen > 2 * S.Wanted ? 1.0 : 0.0;
				Out.Close += Close;
				Out.TooMany += Close > 22 ? 1.0 : 0.0;
				Out.Least = std::min(Out.Least, Seen);
				Out.Most = std::max(Out.Most, Seen);
				Out.Away += Around - Seen;
			}
		}
	}
	Out.Mean /= std::max(1, Looks);
	Out.Empty /= std::max(1, Looks);
	Out.Crowded /= std::max(1, Looks);
	Out.Close /= std::max(1, Looks);
	Out.TooMany /= std::max(1, Looks);
	Out.Away /= std::max(1, Looks);
	return Out;
}

/** The mean of six of them, the same walk each time with and without. */
FRun Several(const FGraph& G, const FHouses& Houses, const FPoint& Player, const FPoint& Look, float Speed, bool bSend, const GTPPassBy::FSettings& Base = GTPPassBy::FSettings(), std::size_t People = 300)
{
	FRun All;
	for (unsigned Seed = 1; Seed <= 6; ++Seed)
	{
		const FRun One = Play(G, Houses, Player, Look, Speed, bSend, Base, People, 150.f, Seed);
		All.Mean += One.Mean / 6.0;
		All.Empty += One.Empty / 6.0;
		All.Crowded += One.Crowded / 6.0;
		All.Close += One.Close / 6.0;
		All.TooMany += One.TooMany / 6.0;
		All.SentOff += One.SentOff;
		All.AtFirst += One.AtFirst / 6.0;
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
	std::printf("     %s: %.1f people seen within 50 m (%d to %d), two or fewer %.0f %% of the time, %.1f at first, eight after %.0f s at most; %.0f others around; %.1f within 30 m, over 22 %.1f %% of the time; %d sent in six times, %d put elsewhere, %d appeared in sight, %d taken in sight; %d lines of sight and %.2f ms in a frame at most\n",
		What, R.Mean, R.Least, R.Most, 100.0 * R.Empty, R.AtFirst, R.FillSeconds, R.Away, R.Close, 100.0 * R.TooMany, R.Sent, R.SentOff, R.Appeared, R.TakenInSight, R.MostLines, R.SlowestMs);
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
		const bool bHouses = Argc % 3 == 0;
		const std::vector<std::vector<FPoint>> Known = bHouses ? LoadHouses(Argv[2]) : std::vector<std::vector<FPoint>>();
		std::printf("%d walkways, %d houses known\n", static_cast<int>(G.Edges.size()), static_cast<int>(Known.size()));
		for (int Arg = bHouses ? 3 : 2; Arg + 2 < Argc; Arg += 3)
		{
			const FPoint Player{static_cast<float>(std::atof(Argv[Arg])), static_cast<float>(std::atof(Argv[Arg + 1]))};
			const float Turn = static_cast<float>(std::atof(Argv[Arg + 2])) * 3.14159265f / 180.f;
			std::printf("at %s %s, looking at %s degrees\n", Argv[Arg], Argv[Arg + 1], Argv[Arg + 2]);
			const FHouses Houses(G, Player, 30000.f, 450.f, Known);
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
	{
		const GTPPassBy::FSettings S;
		const GTPPassBy::FSettings Stands = GTPPassBy::AtSpeed(S, 0.f);
		const GTPPassBy::FSettings Runs = GTPPassBy::AtSpeed(S, 520.f);
		Check(Stands.Wanted == S.Wanted && Stands.Every == S.Every && Stands.Longest == S.Longest, "who stands: as it was", Stands.Wanted);
		float Share = 1.f;
		for (int Frame = 0; Frame < 60; ++Frame)
		{
			Share = GTPPassBy::CareShare(Share, 0.5f, 1.f / 60.f);
		}
		Check(std::abs(Share - 0.9f) < 0.001f, "the whole care goes less far with many around, slowly", Share);
		for (int Frame = 0; Frame < 600; ++Frame)
		{
			Share = GTPPassBy::CareShare(Share, 0.5f, 1.f / 60.f);
		}
		Check(std::abs(Share - 0.75f) < 0.001f, "...never under three quarters", Share);
		Check(GTPPassBy::CareShare(Share, 0.8f, 10.f) == 0.8f && GTPPassBy::CareShare(Share, 3.f, 10.f) == 1.f, "...and back, no further than usual", Share);
		Check(Runs.Wanted == 21 && Runs.Every == S.EveryRunning && Runs.Longest == S.LongestRunning, "who runs: more people, sent sooner", Runs.Wanted);
	}
	const FPoint Player{51000.f, 48000.f};
	const FHouses Houses(G, Player, 30000.f, 450.f);
	for (const float Speed : {0.f, 140.f, 450.f})
	{
		const FRun Before = Several(G, Houses, Player, {1.f, 0.f}, Speed, false);
		const FRun After = Several(G, Houses, Player, {1.f, 0.f}, Speed, true);
		Tell("before", Before);
		Tell("after ", After);
		Check(After.Mean > 1.2 * Before.Mean && After.Empty <= Before.Empty, "more people in the street he looks at", After.Mean);
		if (Speed > 200.f)
		{
			GTPPassBy::FSettings AsHeStands;
			AsHeStands.bRunAhead = false;
			const FRun Same = Several(G, Houses, Player, {1.f, 0.f}, Speed, true, AsHeStands);
			Tell("after, -CrowdRunAhead=0", Same);
			Check(After.Mean > 1.15 * Same.Mean && After.Empty < Same.Empty + 0.03, "...and more yet before who runs, for his speed", After.Mean / Same.Mean);
		}
		Check(After.AtFirst >= 8.0, "...as soon as he comes", After.AtFirst);
		// The one fullest look of fifteen minutes depends on the draws, and on the compiler: how often counts.
		Check(After.Crowded < 0.01, "...not a crowd: more than 28 of them, part of the time", After.Crowded);
		Check(After.Appeared == 0 && After.TakenInSight == 0, "...nobody appears nor vanishes before his eyes", After.Appeared);
		Check(After.MostLines <= 2 * (40 + 1 + GTPPassBy::FSettings().Asked + GTPPassBy::FSettings().Looks), "...lines of sight in a frame", After.MostLines);
	}
	{
		// Twice the people of the game: what a square or a busy crossing gives.
		GTPPassBy::FSettings NoLimit;
		NoLimit.Full = 0;
		const FRun Before = Several(G, Houses, Player, {1.f, 0.f}, 0.f, true, NoLimit, 700);
		const FRun After = Several(G, Houses, Player, {1.f, 0.f}, 0.f, true, GTPPassBy::FSettings(), 700);
		Tell("a busy place, -CrowdCloseMost=0", Before);
		Tell("a busy place, after            ", After);
		Check(After.TooMany < 0.5 * Before.TooMany && After.TooMany < 0.05, "a busy place: more than 22 within 30 m, part of the time", After.TooMany);
		Check(After.Mean >= 14.0, "...and still as many as wanted", After.Mean);
		Check(After.Appeared == 0 && After.TakenInSight == 0, "...nobody appears nor vanishes before his eyes", After.Appeared);
	}
	std::printf("%s\n", Failures == 0 ? "pass_by_test: all good" : "pass_by_test: FAILED");
	return Failures == 0 ? 0 : 1;
}
