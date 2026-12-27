#pragma once

// The light of the people who cross: which cars' light each crossing goes by, and what somebody at the kerb does about it.
// Written without engine types so it can be tested outside Unreal (tools/pedestrians/crossing_light_test.cpp).
// Units: centimetres, seconds.
//
// The crossings of the map often go askew, from one corner to the other: the way a person heads does not say which road he
// crosses (45 of 162 would have gone by the light of the other road). So each takes the light of the lanes it goes over.

#include "GTPWalkLogic.h"

#include <algorithm>
#include <cmath>
#include <cstddef>
#include <map>
#include <utility>
#include <vector>

namespace GTPCrossingLight
{
/** One lane of the cars, as the lights know it. */
struct FLane
{
	std::vector<GTPWalk::FPoint> Points;
	/** Half its width. */
	float Half = 200.f;
	/** The junction at its end, -1 for none, and the group of its light there (FGTPTrafficLights::GroupOf), -1 without a light. */
	int To = -1;
	int Group = -1;
	/** A short link inside a junction: no light holds the cars on it. */
	bool bInside = false;
	std::vector<int> Next;
};

/** Which light: the group of cars whose red lets people cross; bBoth: it goes over lanes of the other group too, corner to corner. */
struct FSignal
{
	int Junction = -1;
	int Group = -1;
	bool bBoth = false;

	bool IsSet() const { return Junction >= 0; }
};

/** A crossing goes by the light of a junction this near, along the lane. */
constexpr float NearJunction = 3000.f;

/** The lanes near the junctions that have lights, each with the group of the road it is on: those that leave one too. */
class FRoads
{
public:
	void Build(const std::vector<FLane>& Lanes)
	{
		Pieces.clear();
		// The heading of the first lane of group 0, the one the lights were sorted by (FGTPTrafficLights::Build); without any,
		// across the first of the other group.
		std::map<int, float> Axis, Across;
		std::vector<int> From(Lanes.size(), -1);
		for (const FLane& Lane : Lanes)
		{
			if (!Lane.bInside && Lane.To >= 0 && Lane.Group >= 0 && Lane.Points.size() >= 2)
			{
				const float Heading = HeadingOf(Lane.Points[Lane.Points.size() - 2], Lane.Points.back());
				(Lane.Group == 0 ? Axis : Across).emplace(Lane.To, Lane.Group == 0 ? Heading : Heading + 1.5707963f);
			}
			for (const int Next : Lane.Next)
			{
				if (Lane.To >= 0 && Next >= 0 && Next < static_cast<int>(Lanes.size()) && !Lanes[static_cast<std::size_t>(Next)].bInside)
				{
					From[static_cast<std::size_t>(Next)] = Lane.To;
				}
			}
		}
		Axis.insert(Across.begin(), Across.end());
		for (std::size_t Index = 0; Index < Lanes.size(); ++Index)
		{
			const FLane& Lane = Lanes[Index];
			if (Lane.bInside || Lane.Points.size() < 2)
			{
				continue;
			}
			float Length = 0.f;
			for (std::size_t Point = 1; Point < Lane.Points.size(); ++Point)
			{
				Length += GTPWalk::Distance(Lane.Points[Point - 1], Lane.Points[Point]);
			}
			const auto Leaves = Axis.find(From[Index]);
			const int Out = Leaves == Axis.end() ? -1 : std::fabs(std::cos(HeadingOf(Lane.Points[0], Lane.Points[1]) - Leaves->second)) >= 0.7071f ? 0 : 1;
			float Gone = 0.f;
			for (std::size_t Point = 1; Point < Lane.Points.size(); ++Point)
			{
				const GTPWalk::FPoint& Begin = Lane.Points[Point - 1];
				const GTPWalk::FPoint& End = Lane.Points[Point];
				const float Long = GTPWalk::Distance(Begin, End);
				const int Parts = std::max(1, static_cast<int>(std::ceil(Long / 500.f)));
				for (int Part = 0; Part < Parts; ++Part)
				{
					const float T0 = static_cast<float>(Part) / static_cast<float>(Parts), T1 = static_cast<float>(Part + 1) / static_cast<float>(Parts);
					const GTPWalk::FPoint A{Begin.X + (End.X - Begin.X) * T0, Begin.Y + (End.Y - Begin.Y) * T0};
					const GTPWalk::FPoint B{Begin.X + (End.X - Begin.X) * T1, Begin.Y + (End.Y - Begin.Y) * T1};
					const float Start = Gone;
					Gone += Long / static_cast<float>(Parts);
					// Between two junctions, the nearer one.
					if (Lane.Group >= 0 && Length - Gone < NearJunction && (Out < 0 || Length - Gone <= Start))
					{
						Pieces.push_back({A, B, Lane.Half, Lane.To, Lane.Group});
					}
					else if (Out >= 0 && Start < NearJunction)
					{
						Pieces.push_back({A, B, Lane.Half, From[Index], Out});
					}
				}
			}
		}
	}

	/**
	 * The light for who walks from A to B: that of the road he crosses the most squarely. bFirst: of the first he comes to,
	 * for a line that is not a crossing but goes on ahead of a pole.
	 */
	FSignal Find(const GTPWalk::FPoint& A, const GTPWalk::FPoint& B, bool bFirst = false) const
	{
		const float Long = GTPWalk::Distance(A, B);
		if (Long < 1.f)
		{
			return {};
		}
		const float X = (B.X - A.X) / Long, Y = (B.Y - A.Y) / Long;
		std::map<std::pair<int, int>, float> Square;
		for (const FPiece& Piece : Pieces)
		{
			const float VX = Piece.B.X - Piece.A.X, VY = Piece.B.Y - Piece.A.Y;
			const float Size = std::hypot(VX, VY);
			const float Across = X * VY - Y * VX;
			if (Size < 1.f || std::fabs(Across) < 0.5f * Size)
			{
				continue; // along the road
			}
			// Half of a crossing ends on the axis of the road: the side of the lane counts, no more than 2.5 m of it.
			const float Side = std::min(Piece.Half, 250.f);
			const float DX = Piece.A.X - A.X, DY = Piece.A.Y - A.Y;
			const float Along = (DX * VY - DY * VX) / Across, On = (DX * Y - DY * X) / Across;
			if (Along > -Side && Along < Long + Side && On >= 0.f && On <= 1.f)
			{
				float& Most = Square[{Piece.Junction, Piece.Group}];
				Most = std::max(Most, bFirst ? 2.f - Along / (Long + Side) : std::fabs(Across) / Size);
			}
		}
		FSignal Found;
		float Most = 0.f;
		for (const auto& Each : Square)
		{
			if (Each.second > Most)
			{
				Most = Each.second;
				Found.Junction = Each.first.first;
				Found.Group = Each.first.second;
			}
		}
		Found.bBoth = std::any_of(Square.begin(), Square.end(), [&Found](const auto& Each) { return Each.first.first == Found.Junction && Each.first.second != Found.Group; });
		return Found;
	}

	std::size_t Num() const { return Pieces.size(); }

private:
	struct FPiece
	{
		GTPWalk::FPoint A;
		GTPWalk::FPoint B;
		float Half = 0.f;
		int Junction = -1;
		int Group = -1;
	};

	static float HeadingOf(const GTPWalk::FPoint& A, const GTPWalk::FPoint& B) { return std::atan2(B.Y - A.Y, B.X - A.X); }

	std::vector<FPiece> Pieces;
};

/** How far it is to the other side on this crossing: with the next one, when the road is crossed in two halves. */
inline float LengthOver(const GTPWalk::FGraph& G, int Edge)
{
	const GTPWalk::FEdge& E = G.Edges[static_cast<std::size_t>(Edge)];
	if (E.Points.size() < 2 || E.Length < 1.f)
	{
		return E.Length;
	}
	const auto Way = [](const GTPWalk::FEdge& Of)
	{
		const float Long = std::max(GTPWalk::Distance(Of.Points.front(), Of.Points.back()), 1.f);
		return GTPWalk::FPoint{(Of.Points.back().X - Of.Points.front().X) / Long, (Of.Points.back().Y - Of.Points.front().Y) / Long};
	};
	const GTPWalk::FPoint His = Way(E);
	float Most = 0.f;
	for (const int Node : {E.NodeA, E.NodeB})
	{
		for (const int Other : G.NodeEdges[static_cast<std::size_t>(Node)])
		{
			const GTPWalk::FEdge& Next = G.Edges[static_cast<std::size_t>(Other)];
			if (Other == Edge || Next.Kind != GTPWalk::EKind::Crossing || Next.Points.size() < 2 || Next.Length < 1.f)
			{
				continue;
			}
			// On from there, not back over the same road.
			const GTPWalk::FPoint Its = Way(Next);
			const bool bOn = (Node == E.NodeB) == (Next.NodeA == Node);
			const float Same = (His.X * Its.X + His.Y * Its.Y) * (bOn ? 1.f : -1.f);
			Most = Same > 0.9f ? std::max(Most, Next.Length) : Most;
		}
	}
	return E.Length + Most;
}

struct FRules
{
	/** The green man goes out this long before the cars go (UGTPWalkSignalSubsystem::SecondsToCross). */
	float Clear = 6.f;
	/** Who has further to go does not set off so late: the red of the cars must last as long as his way, up to this. */
	float ClearMost = 14.f;
	/** One in so many crosses at the red man when the road is empty: nobody comes within RunSeconds, nor stands within RunNear. */
	float RunShare = 0.2f;
	float RunSeconds = 7.f;
	float RunNear = 1500.f;
	/** At the green man they do not all set off at once: each sees it after ReactLeast to ReactMost. */
	float ReactLeast = 0.2f;
	float ReactMost = 1.6f;
};

/** What the light of a crossing says now. */
struct FNow
{
	/** Seconds the cars crossed still have a red light; 0: they do not; negative: no light here. */
	float Red = -1.f;
	/** Since the man turned green. */
	float Green = 0.f;
	/** No car comes, held by its light or not: who does not wait for the green man may go. */
	bool bEmpty = false;
};

inline bool IsGreen(const FNow& Now, const FRules& R = FRules()) { return Now.Red > R.Clear; }

/** Does he wait for a red man on an empty road? Own: a number between 0 and 1 that is his. */
inline bool Runs(float Own, const FRules& R = FRules())
{
	const float His = Own * 31.f;
	return His - std::floor(His) < R.RunShare;
}

/** Must he stay at the kerb? Length: from there to the other side; bStands: he waits there already. */
inline bool Waits(const FNow& Now, float Length, float WalkSpeed, float Own, bool bStands, const FRules& R = FRules())
{
	if (Now.Red < 0.f)
	{
		return false;
	}
	if (Now.Red > std::max(R.Clear, std::min(R.ClearMost, Length / std::max(WalkSpeed, 1.f))))
	{
		const float His = Own * 17.f;
		return bStands && Now.Green < R.ReactLeast + (R.ReactMost - R.ReactLeast) * (His - std::floor(His));
	}
	return !(Now.bEmpty && Runs(Own, R));
}
} // namespace GTPCrossingLight
