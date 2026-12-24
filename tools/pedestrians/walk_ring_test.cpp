// People put back around the player are drawn from the walkways around him (GTPWalkRing.h), not from the whole city.
// g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/pedestrians/walk_ring_test.cpp
// With the walkways of a map: ./walk_ring_test <Map>.walkways.csv compares both ways of drawing around the places given (x y ..., cm).

#include "GTPWalkRing.h"

#include <chrono>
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

static FEdge Straight(int A, int B, FPoint From, FPoint To, EKind Kind = EKind::Sidewalk)
{
	FEdge E;
	E.NodeA = A;
	E.NodeB = B;
	E.Kind = Kind;
	E.Points = {From, To};
	return E;
}

/** Streets every 100 m over 1 km, east of X = 0; nothing to the west, as on the map of Bellecour. */
static FGraph Town()
{
	FGraph G;
	const auto Node = [](int X, int Y) { return X * 11 + Y; };
	for (int X = 0; X <= 10; ++X)
	{
		for (int Y = 0; Y <= 10; ++Y)
		{
			const FPoint At = {static_cast<float>(X) * 10000.f, static_cast<float>(Y) * 10000.f};
			if (X < 10)
			{
				G.Edges.push_back(Straight(Node(X, Y), Node(X + 1, Y), At, {At.X + 10000.f, At.Y}));
			}
			if (Y < 10)
			{
				G.Edges.push_back(Straight(Node(X, Y), Node(X, Y + 1), At, {At.X, At.Y + 10000.f}, Y % 3 == 0 ? EKind::Crossing : EKind::Pedestrian));
			}
		}
	}
	G.Finalize();
	return G;
}

constexpr float Min = 2500.f;
constexpr float Max = 12000.f;
constexpr float Spacing = 250.f;

/** The crowd as the game moves it: 300 people, those further than 150 m put back, Frames at 30 a second. */
struct FRun
{
	int MostTries = 0;
	int MostPlaced = 0;
	int Around = 0;
	double MostPutPerMetre = 0.0;
	int FramesToFill = 0;
	bool bKept = true;
};

static FRun Play(const FGraph& G, FPoint Player, float Speed, int Frames)
{
	FRun Out;
	FRng Rng(5);
	const FSettings S;
	FWalkRing Ring;
	Ring.Measure(G);
	std::vector<FWalker> Crowd(300);
	std::vector<int> People(Ring.NumParts(), 0);
	int Wait = 0;
	for (int Frame = 0; Frame < Frames; ++Frame)
	{
		Player.X -= Speed / 30.f;
		int Tries = 0, Placed = 0;
		Out.Around = 0;
		std::vector<int> Now(Ring.NumParts(), 0);
		for (FWalker& W : Crowd)
		{
			FPoint P, D;
			if (W.Edge >= 0)
			{
				Step(G, W, 1.f / 30.f, Rng, S, false);
				Locate(G, W, P, D);
			}
			if (W.Edge < 0 || Distance(P, Player) > 15000.f)
			{
				if (Placed < 12 && Frame >= Wait)
				{
					if (!Ring.Serves(Player, 200.f))
					{
						Ring.Cut(G, Player, Min, Max);
					}
					const FWalker Before = W;
					if (Ring.Put(G, Player, People, Spacing, 12, Rng, S, W, Tries))
					{
						++Placed;
						const std::size_t Part = Ring.PartOf(G, W);
						++People[Part];
						const float Whole = G.Edges[static_cast<std::size_t>(W.Edge)].Length;
						const float Long = Whole / std::max(1.f, std::round(Whole / FWalkRing::PartLength));
						if (People[Part] > 1)
						{
							Out.MostPutPerMetre = std::max(Out.MostPutPerMetre, static_cast<double>(People[Part]) / static_cast<double>(Long) * 100.0);
						}
						Locate(G, W, P, D);
						Out.bKept = Out.bKept && Distance(P, Player) >= Min && Distance(P, Player) <= Max;
					}
					else
					{
						Wait = Frame + 15;
						Out.bKept = Out.bKept && W.Edge == Before.Edge && W.S == Before.S;
					}
				}
			}
			if (W.Edge >= 0)
			{
				++Now[Ring.PartOf(G, W)];
				Out.Around += Distance(P, Player) <= 15000.f ? 1 : 0;
			}
		}
		People = Now;
		Out.MostTries = std::max(Out.MostTries, Tries);
		Out.MostPlaced = std::max(Out.MostPlaced, Placed);
		Out.FramesToFill = Out.FramesToFill == 0 && Out.Around >= 270 ? Frame + 1 : Out.FramesToFill;
	}
	return Out;
}

static bool Load(const char* Path, FGraph& G)
{
	std::ifstream File(Path);
	std::string Line;
	std::getline(File, Line);
	while (std::getline(File, Line))
	{
		std::vector<std::string> Fields;
		std::stringstream Row(Line);
		for (std::string Field; std::getline(Row, Field, ',');)
		{
			Fields.push_back(Field);
		}
		if (Fields.size() < 7)
		{
			continue;
		}
		FEdge E;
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

int main(int Argc, char** Argv)
{
	if (Argc > 1)
	{
		FGraph G;
		if (!Load(Argv[1], G))
		{
			std::fprintf(stderr, "cannot read %s\n", Argv[1]);
			return 2;
		}
		for (int Arg = 2; Arg + 1 < Argc; Arg += 2)
		{
			const FPoint Player = {static_cast<float>(std::atof(Argv[Arg])), static_cast<float>(std::atof(Argv[Arg + 1]))};
			FWalkRing Ring;
			Ring.Measure(G);
			const auto Start = std::chrono::steady_clock::now();
			Ring.Cut(G, Player, Min, Max);
			const double CutMs = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - Start).count();
			const auto Before = std::chrono::steady_clock::now();
			const FRun Run = Play(G, Player, 0.f, 1800);
			const double PerFrame = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - Before).count() / 1800.0;
			std::printf("at %.0f %.0f: %.0f m of walkways in %d pieces, cut in %.3f ms; after 60 s %d people within 150 m, %.2f a metre at most where one was put, 270 after %d frames, %d draws in a frame at most, whole crowd %.3f ms a frame\n",
				static_cast<double>(Player.X), static_cast<double>(Player.Y), static_cast<double>(Ring.GetLength()) / 100.0, static_cast<int>(Ring.Num()), CutMs,
				Run.Around, Run.MostPutPerMetre, Run.FramesToFill, Run.MostTries, PerFrame);
		}
		return 0;
	}

	const FGraph G = Town();
	const FSettings S;
	{
		// The cut is right: as much walkway as counted metre by metre, and none too near or too far.
		const FPoint Player = {43000.f, 47000.f};
		FWalkRing Ring;
		Ring.Measure(G);
		Ring.Cut(G, Player, Min, Max);
		double Counted = 0.0;
		for (const FEdge& E : G.Edges)
		{
			for (float Along = 5.f; E.Kind != EKind::Crossing && Along < E.Length; Along += 10.f)
			{
				FPoint P, D;
				SampleEdge(E, Along, P, D);
				Counted += Distance(P, Player) >= Min && Distance(P, Player) <= Max ? 10.0 : 0.0;
			}
		}
		Check(std::fabs(Counted - static_cast<double>(Ring.GetLength())) < 300.0, "walkway between the two distances, metres", static_cast<double>(Ring.GetLength()) / 100.0);
		Check(Ring.Serves({Player.X + 100.f, Player.Y}, 200.f) && !Ring.Serves({Player.X + 300.f, Player.Y}, 200.f), "cut again once he has walked two metres", 0.0);

		// Drawn as before: each walkway as often as by drawing in the whole city and keeping what falls in between.
		std::vector<int> Old(G.Edges.size(), 0), New(G.Edges.size(), 0);
		const std::vector<int> Nobody(Ring.NumParts(), 0);
		FRng Rng(3);
		constexpr int Draws = 40000;
		for (int Done = 0; Done < Draws;)
		{
			FWalker W;
			Place(G, W, Rng, S);
			FPoint P, D;
			Locate(G, W, P, D);
			if (Distance(P, Player) >= Min && Distance(P, Player) <= Max)
			{
				++Old[static_cast<std::size_t>(W.Edge)];
				++Done;
			}
		}
		int Tries = 0;
		for (int Done = 0; Done < Draws; ++Done)
		{
			FWalker W;
			Ring.Put(G, Player, Nobody, 0.f, 12, Rng, S, W, Tries);
			++New[static_cast<std::size_t>(W.Edge)];
		}
		double Apart = 0.0;
		for (std::size_t E = 0; E < Old.size(); ++E)
		{
			Apart = std::max(Apart, std::fabs(static_cast<double>(Old[E] - New[E])) / Draws);
		}
		Check(Apart < 0.012, "share of the people on a walkway, furthest from what it was", Apart);
		Check(Tries < Draws * 11 / 10, "draws for one person", static_cast<double>(Tries) / Draws);
	}
	{
		const FRun Run = Play(G, {50000.f, 50000.f}, 0.f, 900);
		Check(Run.Around == 300, "in the middle of the town, everybody is around him", Run.Around);
		Check(Run.FramesToFill > 0 && Run.FramesToFill < 60, "nine in ten of them within two seconds, frames", Run.FramesToFill);
		Check(Run.bKept && Run.MostPlaced <= 12, "put back 12 a frame at most", Run.MostPlaced);
	}
	{
		// Walking out of the town to the west and staying there: nobody to put anywhere, and nothing is looked for.
		const FRun Gone = Play(G, {-20000.f, 50000.f}, 0.f, 900);
		Check(Gone.MostTries == 0 && Gone.Around == 0, "outside the town nothing is drawn", Gone.MostTries);
		const FRun Edge = Play(G, {-9000.f, 50000.f}, 0.f, 900);
		Check(Edge.MostTries <= 12 * 12 && Edge.bKept, "at its edge, draws in a frame", Edge.MostTries);
		Check(Edge.Around > 50 && Edge.Around < 300, "at its edge, people around him", Edge.Around);
		Check(Edge.MostPutPerMetre > 0.0 && Edge.MostPutPerMetre <= 0.401, "at its edge, people a metre of walkway where one was put", Edge.MostPutPerMetre);
		const FRun Drive = Play(G, {90000.f, 50000.f}, 2800.f, 900);
		Check(Drive.MostTries <= 12 * 12 && Drive.bKept, "at 100 km/h across it, draws in a frame", Drive.MostTries);
		Check(Drive.Around == 300, "and everybody follows", Drive.Around);
	}
	{
		// Nobody appears before the player's eyes: he looks east, no wall anywhere.
		const FPoint Player{50000.f, 50000.f};
		const FSight Sight{Player, {1.f, 0.f}, 0.5f, 11000.f};
		FWalkRing Ring;
		Ring.Measure(G);
		Ring.Cut(G, Player, Min, 13500.f);
		const std::vector<int> Nobody(Ring.NumParts(), 0);
		const FSettings S;
		FRng Rng(9);
		int Put = 0, Seen = 0, Tries = 0, FarAhead = 0;
		for (int i = 0; i < 4000; ++i)
		{
			FWalker W;
			if (Ring.Put(G, Player, Nobody, 0.f, 12, Rng, S, W, Tries, [&Sight](const FPoint& Where) { return !IsLookedAt(Sight, Where); }))
			{
				FPoint P, D;
				Locate(G, W, P, D);
				const float Ahead = (P.X - Player.X) / Distance(P, Player);
				++Put;
				Seen += Ahead > 0.51f && Distance(P, Player) < 10990.f ? 1 : 0;
				FarAhead += Ahead > 0.51f ? 1 : 0;
			}
		}
		Check(Seen == 0, "put back before his eyes nearer than 110 m", Seen);
		Check(Put > 3950, "and yet there is room for them, of 4000", Put);
		Check(FarAhead > 100, "some of them far ahead of him", FarAhead);
	}
	std::printf("%s\n", Failures == 0 ? "walk_ring_test: ok" : "walk_ring_test: FAILED");
	return Failures == 0 ? 0 : 1;
}
