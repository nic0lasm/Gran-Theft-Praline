// Checks the way on foot of the automatic player (GTPWalkRoute.h) without Unreal.
// Build: g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/missions/walk_route_test/walk_route_test.cpp -o walk_route_test
// Run:   ./walk_route_test [<Map>.walkways.csv x0 y0 x1 y1 ...]   (with a file: prints the way through the places given, Unreal cm)
#include "GTPWalkRoute.h"

#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <sstream>
#include <string>

static int Failures = 0;
#define CHECK(Cond)                                                    \
	do                                                                 \
	{                                                                  \
		if (!(Cond))                                                   \
		{                                                              \
			std::printf("FAIL %s:%d %s\n", __FILE__, __LINE__, #Cond); \
			++Failures;                                                \
		}                                                              \
	} while (false)

using GTPWalk::FPoint;

static GTPWalk::FEdge Edge(int A, int B, std::vector<FPoint> Points)
{
	GTPWalk::FEdge E;
	E.NodeA = A;
	E.NodeB = B;
	E.Points = std::move(Points);
	return E;
}

static float LengthOf(const FPoint& From, const std::vector<FPoint>& Way)
{
	float Length = 0.f;
	FPoint At = From;
	for (const FPoint& P : Way)
	{
		Length += GTPWalk::Distance(At, P);
		At = P;
	}
	return Length;
}

static bool Near(const FPoint& A, const FPoint& B) { return GTPWalk::Distance(A, B) < 1.f; }

static void TestBlock()
{
	// A square block of 100 m by 60 m, its east side given backwards, and a dead end on the south.
	GTPWalk::FGraph G;
	G.Edges.push_back(Edge(0, 1, {{0.f, 0.f}, {5000.f, 0.f}, {10000.f, 0.f}}));
	G.Edges.push_back(Edge(2, 1, {{10000.f, 6000.f}, {10000.f, 0.f}}));
	G.Edges.push_back(Edge(2, 3, {{10000.f, 6000.f}, {0.f, 6000.f}}));
	G.Edges.push_back(Edge(3, 0, {{0.f, 6000.f}, {0.f, 0.f}}));
	G.Edges.push_back(Edge(3, 4, {{0.f, 6000.f}, {0.f, 9000.f}}));
	G.Edges.push_back(Edge(5, 6, {{50000.f, 0.f}, {60000.f, 0.f}})); // elsewhere, no way there
	G.Finalize();

	// Round the nearest corner, not through the block.
	const FPoint From = {8000.f, -200.f}, To = {10300.f, 4000.f};
	std::vector<FPoint> W = GTPWalkRoute::Way(G, From, To);
	CHECK(W.size() == 4 && Near(W[0], {8000.f, 0.f}) && Near(W[1], {10000.f, 0.f}) && Near(W[2], {10000.f, 4000.f}) && Near(W[3], To));

	// Two sides away: by the shorter side.
	W = GTPWalkRoute::Way(G, {2000.f, 0.f}, {2000.f, 6000.f});
	CHECK(std::fabs(LengthOf({2000.f, 0.f}, W) - 10000.f) < 2.f);
	W = GTPWalkRoute::Way(G, {8000.f, 0.f}, {8000.f, 6000.f});
	CHECK(std::fabs(LengthOf({8000.f, 0.f}, W) - 10000.f) < 2.f);

	// On one walkway, both ways, its middle point kept.
	W = GTPWalkRoute::Way(G, {1000.f, 0.f}, {9000.f, 0.f});
	CHECK(W.size() == 4 && Near(W[1], {5000.f, 0.f}));
	W = GTPWalkRoute::Way(G, {9000.f, 0.f}, {1000.f, 0.f});
	CHECK(W.size() == 4 && Near(W[1], {5000.f, 0.f}) && std::fabs(LengthOf({9000.f, 0.f}, W) - 8000.f) < 2.f);

	// Nearer than the walkways are, or no way there: straight.
	W = GTPWalkRoute::Way(G, {5000.f, 3000.f}, {5500.f, 3000.f});
	CHECK(W.size() == 1 && Near(W[0], {5500.f, 3000.f}));
	W = GTPWalkRoute::Way(G, {5000.f, 0.f}, {55000.f, 0.f});
	CHECK(W.size() == 1);
	CHECK(GTPWalkRoute::Way(GTPWalk::FGraph(), {0.f, 0.f}, {1.f, 0.f}).size() == 1);
}

static int PrintWay(int Argc, char** Argv)
{
	std::ifstream In(Argv[1]);
	std::string Line;
	GTPWalk::FGraph G;
	while (std::getline(In, Line))
	{
		std::vector<std::string> Cells;
		std::istringstream Row(Line);
		std::string Cell;
		while (std::getline(Row, Cell, ',')) Cells.push_back(Cell);
		if (Cells.size() < 7 || Cells[0] == "edge_id") continue;
		GTPWalk::FEdge E = Edge(std::atoi(Cells[3].c_str()), std::atoi(Cells[4].c_str()), {});
		std::istringstream Points(Cells[6]);
		std::string Point;
		while (std::getline(Points, Point, ';'))
		{
			FPoint P;
			std::istringstream(Point) >> P.X >> P.Y;
			E.Points.push_back(P);
		}
		if (E.Points.size() >= 2) G.Edges.push_back(E);
	}
	G.Finalize();
	FPoint At = {static_cast<float>(std::atof(Argv[2])), static_cast<float>(std::atof(Argv[3]))};
	for (int I = 4; I + 1 < Argc; I += 2)
	{
		const FPoint To = {static_cast<float>(std::atof(Argv[I])), static_cast<float>(std::atof(Argv[I + 1]))};
		const std::vector<FPoint> W = GTPWalkRoute::Way(G, At, To);
		std::printf("%.0f m:", LengthOf(At, W) / 100.f);
		for (const FPoint& P : W) std::printf(" %.0f %.0f;", P.X, P.Y);
		std::printf("\n");
		At = To;
	}
	return 0;
}

int main(int Argc, char** Argv)
{
	if (Argc >= 6)
	{
		return PrintWay(Argc, Argv);
	}
	TestBlock();
	std::printf(Failures ? "walk_route_test: %d failure(s)\n" : "walk_route_test: ok\n", Failures);
	return Failures ? 1 : 0;
}
