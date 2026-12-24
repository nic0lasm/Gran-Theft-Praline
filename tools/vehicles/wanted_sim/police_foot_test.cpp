// The police on foot where no road leads (GTPPoliceFoot.h): when a car lets its officers out, and the way they walk.
//   g++ -O2 -std=c++17 -I GranTheftPraline/Source/GranTheftPraline/Public tools/vehicles/wanted_sim/police_foot_test.cpp -o /tmp/police_foot_test && /tmp/police_foot_test
// With a walkways file and two places (cm), the walk between them on the real map: police_foot_test <walkways.csv> fromX fromY toX toY

#include "GTPPoliceFoot.h"

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <sstream>
#include <string>
#include <utility>
#include <vector>

namespace
{
	int Failures = 0;

	void Check(bool bOk, const char* What)
	{
		std::printf("%s %s\n", bOk ? "ok  " : "FAIL", What);
		Failures += bOk ? 0 : 1;
	}

	void AddEdge(GTPWalk::FGraph& Graph, int A, int B, std::vector<GTPWalk::FPoint> Points)
	{
		GTPWalk::FEdge Edge;
		Edge.NodeA = A;
		Edge.NodeB = B;
		Edge.Width = 300.f;
		Edge.Points = std::move(Points);
		Graph.Edges.push_back(std::move(Edge));
	}

	/** A block of 60 m by 40 m with a pavement all round it: the car stops at (0, 0), he stands at (60, 40), the block between them. */
	GTPWalk::FGraph Block()
	{
		GTPWalk::FGraph Graph;
		AddEdge(Graph, 0, 1, {{0.f, 0.f}, {6000.f, 0.f}});
		AddEdge(Graph, 1, 2, {{6000.f, 0.f}, {6000.f, 4000.f}});
		AddEdge(Graph, 2, 3, {{6000.f, 4000.f}, {0.f, 4000.f}});
		AddEdge(Graph, 3, 0, {{0.f, 4000.f}, {0.f, 0.f}});
		Graph.Finalize();
		return Graph;
	}

	bool InBlock(const GTPWalk::FPoint& P)
	{
		return P.X > 300.f && P.X < 5700.f && P.Y > 300.f && P.Y < 3700.f;
	}

	/** Walks from From to Goal at 4.5 m/s; Wall says where he cannot stand. Returns the seconds it took, negative when he never got there. */
	template <typename FGoal, typename FWall>
	float Walk(const GTPWalk::FGraph& Graph, GTPWalk::FPoint At, FGoal Goal, FWall Wall, bool& bThroughBlock, int& Skipped)
	{
		const GTPPoliceFoot::FSettings S;
		GTPPoliceFoot::FWalk Way;
		const float Dt = 1.f / 30.f;
		bThroughBlock = false;
		for (float Time = 0.f; Time < 120.f; Time += Dt)
		{
			const GTPWalk::FPoint To = Goal(Time);
			if (GTPWalk::Distance(At, To) < 250.f)
			{
				Skipped = Way.Skipped;
				return Time;
			}
			const GTPWalk::FPoint Next = Way.Step(S, Graph, At, To, Dt);
			const float Left = GTPWalk::Distance(At, Next);
			// The officer stops two metres short of where he goes (AGTPPoliceOfficer::Tick).
			if (Left > 200.f)
			{
				const GTPWalk::FPoint Try = {At.X + (Next.X - At.X) / Left * 450.f * Dt, At.Y + (Next.Y - At.Y) / Left * 450.f * Dt};
				// Against a wall he slides along it (GTPUnitAvoid.h finds him the way round in the game).
				if (!Wall(Try))
				{
					At = Try;
				}
				else if (!Wall({At.X, Try.Y}))
				{
					At.Y = Try.Y;
				}
				else if (!Wall({Try.X, At.Y}))
				{
					At.X = Try.X;
				}
			}
			bThroughBlock = bThroughBlock || InBlock(At);
		}
		Skipped = Way.Skipped;
		return -1.f;
	}

	bool Load(const char* Path, GTPWalk::FGraph& Graph)
	{
		std::ifstream File(Path);
		std::string Row;
		std::getline(File, Row);
		while (std::getline(File, Row))
		{
			std::vector<std::string> Fields;
			std::stringstream Cells(Row);
			for (std::string Cell; std::getline(Cells, Cell, ',');)
			{
				Fields.push_back(Cell);
			}
			if (Fields.size() < 7)
			{
				continue;
			}
			std::vector<GTPWalk::FPoint> Points;
			std::stringstream Pairs(Fields[6]);
			for (std::string Pair; std::getline(Pairs, Pair, ';');)
			{
				GTPWalk::FPoint P;
				if (std::sscanf(Pair.c_str(), "%f %f", &P.X, &P.Y) == 2)
				{
					Points.push_back(P);
				}
			}
			if (Points.size() >= 2)
			{
				AddEdge(Graph, std::atoi(Fields[3].c_str()), std::atoi(Fields[4].c_str()), Points);
			}
		}
		Graph.Finalize();
		return !Graph.Edges.empty();
	}
}

int main(int Count, char** Words)
{
	const GTPPoliceFoot::FSettings S;
	if (Count == 6)
	{
		GTPWalk::FGraph Graph;
		if (!Load(Words[1], Graph))
		{
			std::printf("cannot read %s\n", Words[1]);
			return 1;
		}
		const GTPWalk::FPoint From = {static_cast<float>(std::atof(Words[2])), static_cast<float>(std::atof(Words[3]))};
		const GTPWalk::FPoint To = {static_cast<float>(std::atof(Words[4])), static_cast<float>(std::atof(Words[5]))};
		const auto Before = std::chrono::steady_clock::now();
		const float Metres = GTPPoliceFoot::WalkMetres(S, Graph, From, To);
		const double Ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - Before).count();
		std::printf("%zu walkways, %.0f m straight, %.0f m on foot, looked for in %.2f ms\n", Graph.Edges.size(), static_cast<double>(GTPWalk::Distance(From, To)) * 0.01, static_cast<double>(Metres), Ms);
		return 0;
	}

	const float Dt = 0.1f;
	{
		// The run of 24 December: cars round the block for 100 s, 52 m away at the nearest, up to 150 m.
		GTPPoliceFoot::FWatch Watch;
		float When = -1.f;
		for (float Time = 0.f; Time < 100.f && When < 0.f; Time += Dt)
		{
			const float Car = 101.f - 49.f * std::cos(Time * 0.35f);
			When = Watch.Step(S, Dt, 2, true, true, Car, -1.f) ? Time : -1.f;
		}
		std::printf("     cars that go round the block: officers told to walk after %.0f s\n", static_cast<double>(When));
		Check(When > 0.f && When < 40.f, "cars round the block and never near him: officers get out within 40 s");
	}
	{
		GTPPoliceFoot::FWatch Watch;
		bool bAsked = false;
		for (float Time = 0.f; Time < 100.f; Time += Dt)
		{
			// Every 12 s a car comes within the 35 m where they get out as always.
			bAsked = Watch.Step(S, Dt, 2, true, true, std::fmod(Time, 12.f) < 1.f ? 30.f : 60.f, -1.f) || bAsked;
		}
		Check(!bAsked, "a car that comes near him now and then: nothing changes");
	}
	{
		GTPPoliceFoot::FWatch Hidden, Driving, Clean, Coming, Far;
		bool bHidden = false, bDriving = false, bClean = false, bComing = false, bFar = false;
		for (float Time = 0.f; Time < 60.f; Time += Dt)
		{
			bHidden = Hidden.Step(S, Dt, 2, true, false, 60.f, -1.f) || bHidden;
			bDriving = Driving.Step(S, Dt, 2, false, true, 60.f, -1.f) || bDriving;
			bClean = Clean.Step(S, Dt, 0, true, true, 60.f, -1.f) || bClean;
			bComing = Coming.Step(S, Dt, 2, true, true, 60.f, 90.f) || bComing;
			bFar = Far.Step(S, Dt, 2, true, true, 200.f, -1.f) || bFar;
		}
		Check(!bHidden, "hidden, his place not known: nobody gets out, a hiding place stays one");
		Check(!bDriving, "he drives: nobody gets out for a walk");
		Check(!bClean, "no star: nobody gets out");
		Check(!bComing, "an officer is on his way already: no other car stops for it");
		Check(!bFar, "cars further than their reach: they drive on");
	}

	const GTPWalk::FGraph Graph = Block();
	const GTPWalk::FPoint Car = {0.f, 0.f};
	const GTPWalk::FPoint Him = {6000.f, 4000.f};
	{
		const float Round = GTPPoliceFoot::WalkMetres(S, Graph, Car, Him);
		Check(std::fabs(Round - 100.f) < 3.f, "the walk is counted round the block (100 m, 72 m straight)");
		Check(GTPPoliceFoot::WalkMetres(S, GTPWalk::FGraph(), Car, Him) < 0.f, "no walkways read: 72 m straight is too far");
		Check(GTPPoliceFoot::WalkMetres(S, GTPWalk::FGraph(), Car, {4000.f, 0.f}) > 0.f, "no walkways read: 40 m straight is walked");
		// The other bank: two pavements that nothing joins but a bridge 300 m away.
		GTPWalk::FGraph Banks;
		AddEdge(Banks, 0, 1, {{0.f, 0.f}, {30000.f, 0.f}});
		AddEdge(Banks, 1, 2, {{30000.f, 0.f}, {30000.f, 9000.f}});
		AddEdge(Banks, 2, 3, {{30000.f, 9000.f}, {0.f, 9000.f}});
		Banks.Finalize();
		Check(GTPPoliceFoot::WalkMetres(S, Banks, Car, {0.f, 9000.f}) < 0.f, "the other bank, 90 m away and 690 m on foot: nobody gets out");
	}
	const auto Open = [](const GTPWalk::FPoint&) { return false; };
	bool bThrough = false;
	int Skipped = 0;
	{
		const float Took = Walk(Graph, Car, [&](float) { return Him; }, Open, bThrough, Skipped);
		std::printf("     round the block: %.0f s\n", static_cast<double>(Took));
		Check(Took > 0.f && Took < 30.f && !bThrough && Skipped == 0, "he walks round the block, not through it, and gets there");
	}
	{
		// He walks away along the pavement while the officer comes.
		const float Took = Walk(Graph, Car, [](float Time) { return GTPWalk::FPoint{std::max(0.f, 6000.f - 140.f * Time), 4000.f}; }, Open, bThrough, Skipped);
		std::printf("     after somebody who walks: %.0f s\n", static_cast<double>(Took));
		Check(Took > 0.f && Took < 60.f, "he catches up with somebody who walks away");
	}
	{
		// A kiosk stands on the corner of the pavement: that point cannot be reached.
		const auto Kiosk = [](const GTPWalk::FPoint& P) { return std::fabs(P.X - 6000.f) < 350.f && std::fabs(P.Y) < 350.f; };
		const float Took = Walk(Graph, Car, [&](float) { return Him; }, Kiosk, bThrough, Skipped);
		std::printf("     a corner he cannot reach: %.0f s, %d point(s) skipped\n", static_cast<double>(Took), Skipped);
		Check(Took > 0.f && Skipped >= 1, "a point he cannot reach is given up after 5 s");
	}
	std::printf(Failures == 0 ? "police on foot: all good\n" : "police on foot: %d failure(s)\n", Failures);
	return Failures == 0 ? 0 : 1;
}
