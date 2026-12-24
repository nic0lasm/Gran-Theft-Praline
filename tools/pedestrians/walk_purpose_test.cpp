// Passers-by go somewhere: they do not turn round in the street, nor cross it to come straight back, nor jump sideways
// (GTPWalkLogic.h, FSettings::bPurpose). The corners of the file that are several for one are made one (MergeNear, SplitNear, JoinNear).
// g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/pedestrians/walk_purpose_test.cpp
// With the walkways of a map: ./walk_purpose_test <Map>.walkways.csv

#include "walk_town.h"

#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <sstream>
#include <string>

using namespace GTPWalk;

static int Failures = 0;

static void Check(bool bOk, const char* What, double Value)
{
	std::printf("%s %s (%.3f)\n", bOk ? "ok  " : "FAIL", What, Value);
	Failures += bOk ? 0 : 1;
}

struct FSeen
{
	/** A person, a minute: came back the way he came within 4 s, stepped onto a crossing. */
	double Turned = 0.0;
	double Crossed = 0.0;
	/** Metres between where he is and where he was a minute before, for half of the people at least. */
	double Went = 0.0;
	double Fastest = 0.0;
	double Standing = 0.0;
};

static FSeen Watch(const FGraph& G, bool bPurpose)
{
	constexpr int People = 200, Steps = 20 * 300, Second = 20;
	constexpr float Dt = 1.f / Second;
	FSettings S;
	S.bPurpose = bPurpose;
	S.PauseMax = bPurpose ? 12.f : 6.f;
	FRng Rng(5);
	std::vector<FWalker> Walkers(People);
	std::vector<std::vector<FPoint>> Places(People);
	FSeen Out;
	int Turned = 0, Crossed = 0, Stood = 0;
	for (FWalker& W : Walkers)
	{
		Place(G, W, Rng, S);
	}
	for (int Now = 0; Now < Steps; ++Now)
	{
		for (int i = 0; i < People; ++i)
		{
			FWalker& W = Walkers[static_cast<size_t>(i)];
			const int Before = W.Edge;
			Stood += Step(G, W, Dt, Rng, S, false).bMoving ? 0 : 1;
			Crossed += W.Edge != Before && G.Edges[static_cast<size_t>(W.Edge)].Kind == EKind::Crossing ? 1 : 0;
			FPoint At, Way;
			Locate(G, W, At, Way);
			std::vector<FPoint>& Was = Places[static_cast<size_t>(i)];
			if (!Was.empty())
			{
				Out.Fastest = std::max(Out.Fastest, static_cast<double>(Distance(At, Was.back()) / Dt));
			}
			Was.push_back(At);
		}
	}
	std::vector<double> Went;
	for (const std::vector<FPoint>& Was : Places)
	{
		for (size_t t = 2 * Second; t + 2 * Second < Was.size(); t += 5)
		{
			const FPoint In{Was[t].X - Was[t - 2 * Second].X, Was[t].Y - Was[t - 2 * Second].Y};
			const FPoint On{Was[t + 2 * Second].X - Was[t].X, Was[t + 2 * Second].Y - Was[t].Y};
			const float Lengths = std::hypot(In.X, In.Y) * std::hypot(On.X, On.Y);
			if (Lengths > 150.f * 150.f && In.X * On.X + In.Y * On.Y < -0.7f * Lengths)
			{
				++Turned;
				t += 4 * Second;
			}
		}
		for (size_t t = 0; t + 60 * Second < Was.size(); t += 60 * Second)
		{
			Went.push_back(Distance(Was[t], Was[t + 60 * Second]) / 100.0);
		}
	}
	std::sort(Went.begin(), Went.end());
	const double Minutes = People * Steps * static_cast<double>(Dt) / 60.0;
	Out.Turned = Turned / Minutes;
	Out.Crossed = Crossed / Minutes;
	Out.Went = Went[Went.size() / 2];
	Out.Standing = static_cast<double>(Stood) / (static_cast<double>(People) * Steps);
	std::printf("     %s: turned round %.2f times a minute, stepped onto a crossing %.2f times, %.0f m from where he was a minute before, fastest %.0f cm/s, standing %.1f %% of the time\n",
		bPurpose ? "going somewhere" : "a way drawn at every corner", Out.Turned, Out.Crossed, Out.Went, Out.Fastest, Out.Standing * 100.0);
	return Out;
}

int main(int Count, char** Values)
{
	FGraph G = Town();
	const bool bMap = Count > 1;
	if (bMap)
	{
		G = FGraph();
		if (!Load(Values[1], G))
		{
			std::printf("nothing read from %s\n", Values[1]);
			return 1;
		}
	}
	const FSeen Before = Watch(G, false);
	const int Merged = MergeNear(G);
	const int Split = SplitNear(G);
	const int Joined = JoinNear(G);
	FindGoals(G);
	if (!bMap)
	{
		Check(Merged == 43, "corners 40 cm apart made one", Merged);
		Check(Joined == 21, "corners 2 m apart joined", Joined);
		// A walkway that goes past the end of another, 50 cm from it.
		FGraph T;
		T.Edges = {Straight(0, 1, {0.f, 0.f}, {10000.f, 0.f}, EKind::Sidewalk), Straight(2, 3, {4000.f, 50.f}, {4000.f, 9000.f}, EKind::Sidewalk)};
		T.Finalize();
		Check(SplitNear(T) == 1 && T.NodeEdges[2].size() == 3 && std::fabs(T.Edges[0].Length + T.Edges[2].Length - 10000.f) < 2.f, "a street that ends beside another opens onto it", static_cast<double>(T.Edges.size()));
	}
	std::printf("     %d ends made one, %d ways opened onto another, %d joined, %d places to go to\n", Merged, Split, Joined, static_cast<int>(G.Goals.size()));
	int Tiny = 0;
	for (const FEdge& E : G.Edges)
	{
		Tiny += E.Length > 1.f && E.Length < 50.f && E.Kind != EKind::Join ? 1 : 0;
	}
	Check(Tiny == 0, "walkways of less than half a metre left", Tiny);
	const FSeen After = Watch(G, true);
	Check(After.Turned < 0.3 && After.Turned < Before.Turned * 0.5, "people who turn round, a person and a minute", After.Turned);
	Check(After.Went > 60.0 && After.Went > Before.Went * 1.05, "metres from where he was a minute before", After.Went);
	Check(After.Fastest < 340.0, "nobody jumps from a side to the other (fastest, cm/s)", After.Fastest);
	// Where the body looks and where he goes: the first follows the second as the game turns it (8 a second).
	{
		FSettings S;
		S.bPurpose = true;
		FRng Rng(11);
		const float Dt = 1.f / 60.f;
		double Off[2] = {0.0, 0.0};
		long Steps = 0;
		for (int i = 0; i < 60; ++i)
		{
			FWalker W;
			Place(G, W, Rng, S);
			FPoint Was, Way;
			Locate(G, W, Was, Way);
			float Yaw[2] = {std::atan2(Way.Y, Way.X), std::atan2(Way.Y, Way.X)};
			for (int k = 0; k < 60 * 120; ++k)
			{
				const bool bMoves = Step(G, W, Dt, Rng, S, false).bMoving;
				FPoint At;
				Locate(G, W, At, Way);
				float Speed = 0.f;
				const FPoint Gone = bMoves ? WayGone(Was, At, Way, Dt, Speed) : Way;
				const FPoint Looks[2] = {Way, Gone};
				const bool bCounts = bMoves && Speed > 0.f;
				Steps += bCounts ? 1 : 0;
				for (int Mode = 0; Mode < 2; ++Mode)
				{
					const float Turn = std::remainder(std::atan2(Looks[Mode].Y, Looks[Mode].X) - Yaw[Mode], 6.2831853f);
					Yaw[Mode] += Turn * 8.f * Dt;
					const float Astray = std::fabs(std::remainder(std::atan2(At.Y - Was.Y, At.X - Was.X) - Yaw[Mode], 6.2831853f));
					Off[Mode] += bCounts && Astray > 0.5236f ? 1.0 : 0.0;
				}
				Was = At;
			}
		}
		std::printf("     body over 30 degrees off the way gone: %.2f %% of the walk turned along the walkway, %.2f %% turned where he goes\n", 100.0 * Off[0] / Steps, 100.0 * Off[1] / Steps);
		Check(100.0 * Off[1] / Steps < 1.0 && Off[1] < Off[0], "people who go sideways (part of the walk, %)", 100.0 * Off[1] / Steps);
	}
	std::printf(Failures ? "%d FAILED\n" : "all good\n", Failures);
	return Failures ? 1 : 0;
}
