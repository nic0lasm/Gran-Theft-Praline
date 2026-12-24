#pragma once

// The walkways the tests of the passers-by walk on: a town made here, or those of a map read from its file.

#include "GTPWalkLogic.h"

#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <sstream>
#include <string>
#include <vector>

using namespace GTPWalk;

inline FEdge Straight(int A, int B, FPoint From, FPoint To, EKind Kind)
{
	FEdge E;
	E.NodeA = A;
	E.NodeB = B;
	E.Kind = Kind;
	E.Width = Kind == EKind::Pedestrian ? 600.f : 300.f;
	E.Points = {From, To};
	return E;
}

/** Blocks of 80 m, streets of 12 m between them, a crossing at each corner of each block. The south-west corner of
 *  every block is two points 40 cm apart, and every third one 2 m apart, not joined, as in the file of the city. */
inline FGraph Town()
{
	constexpr int Side = 8;
	constexpr float Block = 8000.f, Street = 1200.f;
	FGraph G;
	const auto Corner = [](int X, int Y, int Which) { return (X * Side + Y) * 5 + Which; };
	const auto At = [](int X, int Y, int Which)
	{
		const float Left = static_cast<float>(X) * (Block + Street), Low = static_cast<float>(Y) * (Block + Street);
		const float Apart = (X + Y) % 3 == 0 ? 200.f : 40.f;
		switch (Which)
		{
		case 0: return FPoint{Left, Low};
		case 1: return FPoint{Left + Block, Low};
		case 2: return FPoint{Left + Block, Low + Block};
		case 3: return FPoint{Left, Low + Block};
		default: return FPoint{Left, Low + Apart};
		}
	};
	for (int X = 0; X < Side; ++X)
	{
		for (int Y = 0; Y < Side; ++Y)
		{
			const auto Walk = [&](int A, int B) { G.Edges.push_back(Straight(Corner(X, Y, A), Corner(X, Y, B), At(X, Y, A), At(X, Y, B), EKind::Sidewalk)); };
			Walk(0, 1);
			Walk(1, 2);
			Walk(2, 3);
			Walk(3, 4);
			if (X + 1 < Side)
			{
				G.Edges.push_back(Straight(Corner(X, Y, 1), Corner(X + 1, Y, 0), At(X, Y, 1), At(X + 1, Y, 0), EKind::Crossing));
				G.Edges.push_back(Straight(Corner(X, Y, 2), Corner(X + 1, Y, 3), At(X, Y, 2), At(X + 1, Y, 3), EKind::Crossing));
			}
			if (Y + 1 < Side)
			{
				G.Edges.push_back(Straight(Corner(X, Y, 3), Corner(X, Y + 1, 0), At(X, Y, 3), At(X, Y + 1, 0), EKind::Crossing));
				G.Edges.push_back(Straight(Corner(X, Y, 2), Corner(X, Y + 1, 1), At(X, Y, 2), At(X, Y + 1, 1), EKind::Crossing));
			}
		}
	}
	G.Finalize();
	return G;
}

inline bool Load(const char* Path, FGraph& G)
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
