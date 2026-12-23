#pragma once

// The way on foot from one place to another over the walkways of the map (GTPWalkLogic.h), as somebody would go:
// along the pavements and over the crossings, then straight to where he is going. Written for the automatic player of
// the activities (GTPMissionTest.h). No Unreal types: tools/missions/walk_route_test checks it outside the engine.

#include "GTPWalkLogic.h"

#include <cstddef>
#include <functional>
#include <limits>
#include <queue>
#include <utility>
#include <vector>

namespace GTPWalkRoute
{
	/** The place of the walkways nearest to At: its edge, how far along it, and how far away. */
	struct FSnap
	{
		int Edge = -1;
		float Along = 0.f;
		float Away = std::numeric_limits<float>::max();
		GTPWalk::FPoint Point;
	};

	inline FSnap Nearest(const GTPWalk::FGraph& Graph, const GTPWalk::FPoint& At)
	{
		FSnap Best;
		for (std::size_t E = 0; E < Graph.Edges.size(); ++E)
		{
			const GTPWalk::FEdge& Edge = Graph.Edges[E];
			if (Edge.Length <= 1.f)
			{
				continue;
			}
			for (std::size_t P = 1; P < Edge.Points.size(); ++P)
			{
				const GTPWalk::FPoint& A = Edge.Points[P - 1];
				const GTPWalk::FPoint& B = Edge.Points[P];
				const float DX = B.X - A.X;
				const float DY = B.Y - A.Y;
				const float Square = DX * DX + DY * DY;
				if (Square < 1.f)
				{
					continue;
				}
				const float T = std::max(0.f, std::min(1.f, ((At.X - A.X) * DX + (At.Y - A.Y) * DY) / Square));
				const GTPWalk::FPoint On = {A.X + DX * T, A.Y + DY * T};
				const float Away = GTPWalk::Distance(On, At);
				if (Away < Best.Away)
				{
					Best.Edge = static_cast<int>(E);
					Best.Along = Edge.Cumulative[P - 1] + std::sqrt(Square) * T;
					Best.Away = Away;
					Best.Point = On;
				}
			}
		}
		return Best;
	}

	/** Adds what lies between two places of an edge, the first one left out, the second one in. */
	inline void Append(const GTPWalk::FEdge& Edge, float From, float To, std::vector<GTPWalk::FPoint>& Out)
	{
		if (From <= To)
		{
			for (std::size_t P = 0; P < Edge.Points.size(); ++P)
			{
				if (Edge.Cumulative[P] > From && Edge.Cumulative[P] < To)
				{
					Out.push_back(Edge.Points[P]);
				}
			}
		}
		else
		{
			for (std::size_t P = Edge.Points.size(); P-- > 0;)
			{
				if (Edge.Cumulative[P] < From && Edge.Cumulative[P] > To)
				{
					Out.push_back(Edge.Points[P]);
				}
			}
		}
		GTPWalk::FPoint At;
		GTPWalk::FPoint Heading;
		GTPWalk::SampleEdge(Edge, To, At, Heading);
		Out.push_back(At);
	}

	/**
	 * The points to walk through from From to To, To last. Straight there when it is nearer than the walkways are, or when
	 * no walkway leads from one to the other.
	 */
	inline std::vector<GTPWalk::FPoint> Way(const GTPWalk::FGraph& Graph, const GTPWalk::FPoint& From, const GTPWalk::FPoint& To)
	{
		std::vector<GTPWalk::FPoint> Out;
		const FSnap Start = Nearest(Graph, From);
		const FSnap End = Nearest(Graph, To);
		if (Start.Edge < 0 || End.Edge < 0 || GTPWalk::Distance(From, To) <= Start.Away + End.Away)
		{
			Out.push_back(To);
			return Out;
		}
		if (Start.Edge == End.Edge)
		{
			Out.push_back(Start.Point);
			Append(Graph.Edges[static_cast<std::size_t>(Start.Edge)], Start.Along, End.Along, Out);
			Out.push_back(To);
			return Out;
		}
		const float Far = std::numeric_limits<float>::max();
		const std::size_t Nodes = Graph.NodeEdges.size();
		std::vector<float> Walked(Nodes, Far);
		std::vector<int> By(Nodes, -1);
		using FItem = std::pair<float, int>;
		std::priority_queue<FItem, std::vector<FItem>, std::greater<FItem>> Queue;
		const GTPWalk::FEdge& First = Graph.Edges[static_cast<std::size_t>(Start.Edge)];
		const GTPWalk::FEdge& Last = Graph.Edges[static_cast<std::size_t>(End.Edge)];
		const auto Reach = [&Walked, &By, &Queue](int Node, float Metres, int Edge)
		{
			const std::size_t N = static_cast<std::size_t>(Node);
			if (Metres < Walked[N])
			{
				Walked[N] = Metres;
				By[N] = Edge;
				Queue.push({Metres, Node});
			}
		};
		Reach(First.NodeA, Start.Along, -1);
		Reach(First.NodeB, First.Length - Start.Along, -1);
		while (!Queue.empty())
		{
			const FItem Top = Queue.top();
			Queue.pop();
			if (Top.first > Walked[static_cast<std::size_t>(Top.second)])
			{
				continue;
			}
			for (const int E : Graph.NodeEdges[static_cast<std::size_t>(Top.second)])
			{
				const GTPWalk::FEdge& Edge = Graph.Edges[static_cast<std::size_t>(E)];
				Reach(Edge.NodeA == Top.second ? Edge.NodeB : Edge.NodeA, Top.first + Edge.Length, E);
			}
		}
		const float ByA = Walked[static_cast<std::size_t>(Last.NodeA)];
		const float ByB = Walked[static_cast<std::size_t>(Last.NodeB)];
		if (ByA == Far && ByB == Far)
		{
			Out.push_back(To);
			return Out;
		}
		const bool bFromA = ByB == Far || (ByA != Far && ByA + End.Along <= ByB + Last.Length - End.Along);
		int Node = bFromA ? Last.NodeA : Last.NodeB;
		std::vector<std::pair<int, bool>> Edges; // edge, walked from its A end
		while (By[static_cast<std::size_t>(Node)] >= 0)
		{
			const int E = By[static_cast<std::size_t>(Node)];
			const GTPWalk::FEdge& Edge = Graph.Edges[static_cast<std::size_t>(E)];
			const bool bToB = Edge.NodeB == Node;
			Edges.push_back({E, bToB});
			Node = bToB ? Edge.NodeA : Edge.NodeB;
		}
		Out.push_back(Start.Point);
		Append(First, Start.Along, Node == First.NodeA && (First.NodeA != First.NodeB || Start.Along < First.Length * 0.5f) ? 0.f : First.Length, Out);
		for (std::size_t I = Edges.size(); I-- > 0;)
		{
			const GTPWalk::FEdge& Edge = Graph.Edges[static_cast<std::size_t>(Edges[I].first)];
			Append(Edge, Edges[I].second ? 0.f : Edge.Length, Edges[I].second ? Edge.Length : 0.f, Out);
		}
		Append(Last, bFromA ? 0.f : Last.Length, End.Along, Out);
		Out.push_back(To);
		return Out;
	}
}
