#pragma once

// Where to put somebody back around the player: the parts of the walkways between two distances from him, cut out
// once and drawn from directly. The crowd used to draw a place in the whole city and keep it when it fell between the
// two distances: west of place Bellecour, where the walkways of the map end, nearly every draw failed, sixty a person
// and a frame, 136 ms of each frame. No Unreal types: tools/pedestrians/walk_ring_test.cpp checks it outside the engine.
// Units: centimetres, as GTPWalkLogic.h.

#include "GTPWalkLogic.h"

#include <algorithm>
#include <cmath>
#include <cstddef>
#include <functional>
#include <vector>

namespace GTPWalk
{
/** Part of a walkway, from From to To along it (from its A end). */
struct FStretch
{
	int Edge = -1;
	float From = 0.f;
	float To = 0.f;
};

/** The part of [0, 1] of the way from A to B that lies within Radius of Center; false when none does. */
inline bool WithinCircle(const FPoint& A, const FPoint& B, const FPoint& Center, float Radius, float& OutFrom, float& OutTo)
{
	const double DX = static_cast<double>(B.X) - static_cast<double>(A.X);
	const double DY = static_cast<double>(B.Y) - static_cast<double>(A.Y);
	const double QX = static_cast<double>(A.X) - static_cast<double>(Center.X);
	const double QY = static_cast<double>(A.Y) - static_cast<double>(Center.Y);
	const double R = static_cast<double>(Radius);
	const double Square = DX * DX + DY * DY;
	const double Half = QX * DX + QY * DY;
	const double Outside = QX * QX + QY * QY - R * R;
	if (Square < 1e-6)
	{
		OutFrom = 0.f;
		OutTo = 1.f;
		return Outside <= 0.0;
	}
	const double Under = Half * Half - Square * Outside;
	if (Under <= 0.0)
	{
		return false;
	}
	const double Root = std::sqrt(Under);
	const double From = std::max(0.0, (-Half - Root) / Square);
	const double To = std::min(1.0, (-Half + Root) / Square);
	OutFrom = static_cast<float>(From);
	OutTo = static_cast<float>(To);
	return To > From;
}

/** What the player sees, from above: from where, which way (unit vector) and how wide (half of it, as a cosine). */
struct FSight
{
	FPoint Eye;
	FPoint Look{1.f, 0.f};
	float CosHalf = 0.5f;
	/** Somebody further than this is a few pixels high: he may appear there (cm). */
	float Far = 11000.f;
};

/** Is a place within what the player sees, walls apart? */
inline bool IsLookedAt(const FSight& Sight, const FPoint& Where)
{
	const float DX = Where.X - Sight.Eye.X;
	const float DY = Where.Y - Sight.Eye.Y;
	const float Away = std::sqrt(DX * DX + DY * DY);
	return Away < Sight.Far && (Away < 1.f || (DX * Sight.Look.X + DY * Sight.Look.Y) / Away > Sight.CosHalf);
}

class FWalkRing
{
public:
	/** Length of walkway (cm, about) on which people are counted together. */
	static constexpr float PartLength = 2000.f;

	/** To be called once with the graph, before anything else. */
	void Measure(const FGraph& Graph)
	{
		bCut = false;
		MeasureBoxes(Graph);
		FirstPart.assign(Graph.Edges.size() + 1, 0);
		for (std::size_t E = 0; E < Graph.Edges.size(); ++E)
		{
			FirstPart[E + 1] = FirstPart[E] + std::max(1, static_cast<int>(std::lround(Graph.Edges[E].Length / PartLength)));
		}
	}
	/** In how many parts people are counted, and in which one somebody is, Along from the A end of his walkway. */
	std::size_t NumParts() const { return FirstPart.empty() ? 0 : static_cast<std::size_t>(FirstPart.back()); }
	std::size_t PartOf(const FGraph& Graph, int Edge, float Along) const
	{
		const std::size_t E = static_cast<std::size_t>(Edge);
		const int Parts = FirstPart[E + 1] - FirstPart[E];
		const int Part = static_cast<int>(Along / std::max(Graph.Edges[E].Length, 1.f) * static_cast<float>(Parts));
		return static_cast<std::size_t>(FirstPart[E] + std::min(std::max(Part, 0), Parts - 1));
	}
	std::size_t PartOf(const FGraph& Graph, const FWalker& Walker) const
	{
		return PartOf(Graph, Walker.Edge, Walker.bForward ? Walker.S : Graph.Edges[static_cast<std::size_t>(Walker.Edge)].Length - Walker.S);
	}

	/** Cuts the walkways (sidewalks and pedestrian streets, no crossing) out between Min and Max from Center. */
	void Cut(const FGraph& Graph, const FPoint& InCenter, float InMin, float InMax)
	{
		Center = InCenter;
		Min = InMin;
		Max = InMax;
		bCut = true;
		Stretches.clear();
		Weights.clear();
		Length = 0.f;
		float Total = 0.f;
		for (std::size_t E = 0; E < Graph.Edges.size(); ++E)
		{
			const FEdge& Edge = Graph.Edges[E];
			const FBounds& Box = Boxes[E];
			if (!Box.bWalkway || Box.MinX > Center.X + Max || Box.MaxX < Center.X - Max || Box.MinY > Center.Y + Max || Box.MaxY < Center.Y - Max)
			{
				continue;
			}
			for (std::size_t P = 1; P < Edge.Points.size(); ++P)
			{
				const FPoint& A = Edge.Points[P - 1];
				const FPoint& B = Edge.Points[P];
				float From = 0.f, To = 0.f;
				if (!WithinCircle(A, B, Center, Max, From, To))
				{
					continue;
				}
				const float Start = Edge.Cumulative[P - 1];
				const float Long = Edge.Cumulative[P] - Start;
				float NearFrom = 0.f, NearTo = 0.f;
				if (!WithinCircle(A, B, Center, Min, NearFrom, NearTo))
				{
					Add(static_cast<int>(E), Start + Long * From, Start + Long * To, Edge.Length, Total);
					continue;
				}
				Add(static_cast<int>(E), Start + Long * From, Start + Long * std::min(To, NearFrom), Edge.Length, Total);
				Add(static_cast<int>(E), Start + Long * std::max(From, NearTo), Start + Long * To, Edge.Length, Total);
			}
		}
	}

	/** Cut already, for a place no more than Slack from this one. */
	bool Serves(const FPoint& Where, float Slack) const { return bCut && Distance(Where, Center) <= Slack; }
	bool IsEmpty() const { return Stretches.empty(); }
	/** Walkway between the two distances (cm), and in how many pieces. */
	float GetLength() const { return Length; }
	std::size_t Num() const { return Stretches.size(); }

	/**
	 * Puts a walker on one of them, as Place does in the whole graph (each walkway as likely as another, however long),
	 * but never where there are people enough already: People counts them by part (PartOf), one every Spacing at most (0: no
	 * limit). bMayStand: asked last, about a place that is good otherwise (nobody appears where the player looks).
	 * Draws at most Tries times; false when none was good, and the walker is left as he was.
	 */
	bool Put(const FGraph& Graph, const FPoint& Player, const std::vector<int>& People, float Spacing, int Tries, FRng& Rng, const FSettings& Settings,
		FWalker& Walker, int& OutTries, const std::function<bool(const FPoint&)>& bMayStand = nullptr) const
	{
		if (Stretches.empty())
		{
			return false;
		}
		for (int Try = 0; Try < Tries; ++Try)
		{
			++OutTries;
			const float Drawn = Rng.Next() * Weights.back();
			const std::size_t At = std::min(static_cast<std::size_t>(std::upper_bound(Weights.begin(), Weights.end(), Drawn) - Weights.begin()), Stretches.size() - 1);
			const FStretch& Part = Stretches[At];
			const std::size_t E = static_cast<std::size_t>(Part.Edge);
			const FEdge& Edge = Graph.Edges[E];
			const float Along = Rng.Range(Part.From, Part.To);
			if (Spacing > 0.f)
			{
				const float Long = Edge.Length / static_cast<float>(FirstPart[E + 1] - FirstPart[E]);
				if (static_cast<float>(People[PartOf(Graph, Part.Edge, Along)]) + 1.f > std::max(1.f, Long / Spacing))
				{
					continue;
				}
			}
			FWalker New;
			New.Edge = Part.Edge;
			New.bForward = Rng.Next() < 0.5f;
			New.S = New.bForward ? Along : Edge.Length - Along;
			New.SpeedScale = 1.f + Rng.Range(-Settings.WalkSpeedSpread, Settings.WalkSpeedSpread);
			PickLateral(Graph, New, Rng);
			New.Lateral = New.LateralTarget;
			if (Settings.bPurpose)
			{
				PickLane(Graph, New, Rng, Settings);
			}
			// Where he stands, his side of the walkway and the player's steps since the cut included.
			FPoint Where, Heading;
			Locate(Graph, New, Where, Heading);
			const float Away = Distance(Where, Player);
			if (Away < Min || Away > Max || (bMayStand && !bMayStand(Where)))
			{
				continue;
			}
			Walker = New;
			return true;
		}
		return false;
	}

private:
	struct FBounds
	{
		float MinX = 0.f;
		float MinY = 0.f;
		float MaxX = 0.f;
		float MaxY = 0.f;
		bool bWalkway = false;
	};

	void MeasureBoxes(const FGraph& Graph)
	{
		Boxes.assign(Graph.Edges.size(), FBounds());
		for (std::size_t E = 0; E < Graph.Edges.size(); ++E)
		{
			const FEdge& Edge = Graph.Edges[E];
			if (!Graph.IsValidEdge(static_cast<int>(E)) || (Edge.Kind != EKind::Sidewalk && Edge.Kind != EKind::Pedestrian))
			{
				continue;
			}
			FBounds& Box = Boxes[E];
			Box = {Edge.Points[0].X, Edge.Points[0].Y, Edge.Points[0].X, Edge.Points[0].Y, true};
			for (const FPoint& P : Edge.Points)
			{
				Box.MinX = std::min(Box.MinX, P.X);
				Box.MinY = std::min(Box.MinY, P.Y);
				Box.MaxX = std::max(Box.MaxX, P.X);
				Box.MaxY = std::max(Box.MaxY, P.Y);
			}
		}
	}

	void Add(int Edge, float From, float To, float EdgeLength, float& Total)
	{
		const float Long = To - From;
		if (Long < 1.f)
		{
			return;
		}
		Length += Long;
		Total += Long / EdgeLength;
		Stretches.push_back({Edge, From, To});
		Weights.push_back(Total);
	}

	std::vector<FBounds> Boxes;
	/** Number of the first part of each walkway, and after the last one the number of parts. */
	std::vector<int> FirstPart;
	std::vector<FStretch> Stretches;
	/** Running total of what each stretch counts for: the share of its walkway it is. */
	std::vector<float> Weights;
	FPoint Center;
	float Min = 0.f;
	float Max = 0.f;
	float Length = 0.f;
	bool bCut = false;
};
}
