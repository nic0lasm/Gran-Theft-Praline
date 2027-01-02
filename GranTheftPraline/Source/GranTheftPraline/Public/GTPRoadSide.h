#pragma once

// Where a walkway goes over a road without a crossing, and how people stop there as at a kerb. Written without engine
// types so it can be tested outside Unreal (tools/pedestrians/crossing_light_test.cpp). Units: centimetres, seconds.
//
// The walkways of the map run on over the side streets, and joins go over a junction: nobody waited there, since only the
// end of a walkway was known as a kerb. Half of the people seen on a lane were on such a place, not on a crossing.

#include "GTPRoadway.h"
#include "GTPWalkLogic.h"

#include <algorithm>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <vector>

namespace GTPRoadSide
{
struct FSettings
{
	/** Looked for every so many cm of a walkway. */
	float Step = 25.f;
	/** Between two lanes less than this apart nobody stops. */
	float Island = 180.f;
	/** Lanes less than this apart are one road to him: he does not wait between them (GTPRoadway::IsInRoad; 0: only on them). */
	float Refuge = 0.f;
	/** Longer than this he does not cross the road, he walks along it. */
	float Longest = 2500.f;
	/** People stand this far before the lane, in rows. */
	float First = 80.f;
	float Row = 85.f;
	int Rows = 4;
	/** Nearer than this to the lane he goes on. */
	float Gone = 25.f;
	/** He slows down over this much. */
	float Slows = 90.f;
};

struct FPlace
{
	int Edge = -1;
	/** From the start of the walkway. */
	float From = 0.f;
	float To = 0.f;
	/** The road, from one side to the other, as a crossing: for GTPWalk::LookAtCar. */
	GTPWalk::FEdge Over;
};

class FPlaces
{
public:
	void Find(const GTPWalk::FGraph& G, const GTPRoadway::FLanes& Lanes, const FSettings& S = FSettings())
	{
		All.clear();
		First.assign(G.Edges.size() + 1, 0);
		for (std::size_t Edge = 0; Edge < G.Edges.size(); ++Edge)
		{
			First[Edge] = static_cast<int>(All.size());
			const GTPWalk::FEdge& E = G.Edges[Edge];
			if (E.Kind == GTPWalk::EKind::Crossing || E.Points.size() < 2 || E.Length <= 1.f || Lanes.Num() == 0)
			{
				continue;
			}
			float From = -1.f, To = -1.f;
			const auto Close = [this, &E, &S, &From, &To, Edge]()
			{
				if (From >= 0.f && To - From >= S.Step && To - From <= S.Longest)
				{
					FPlace& Place = All.emplace_back();
					Place.Edge = static_cast<int>(Edge);
					Place.From = From <= S.Step ? 0.f : From;
					Place.To = To > E.Length - S.Step ? E.Length : To;
					GTPWalk::FPoint A, B, Unused;
					GTPWalk::SampleEdge(E, Place.From, A, Unused);
					GTPWalk::SampleEdge(E, Place.To, B, Unused);
					Place.Over.Kind = GTPWalk::EKind::Crossing;
					Place.Over.Points = {A, B};
					Place.Over.Length = GTPWalk::Distance(A, B);
				}
				From = To = -1.f;
			};
			for (float At = 0.f; At <= E.Length; At += S.Step)
			{
				GTPWalk::FPoint Where, Unused;
				GTPWalk::SampleEdge(E, At, Where, Unused);
				if (GTPRoadway::IsInRoad(Lanes, Where, S.Refuge))
				{
					From = From < 0.f ? At : From;
					To = At;
				}
				else if (From >= 0.f && At - To > S.Island)
				{
					Close();
				}
			}
			Close();
		}
		First[G.Edges.size()] = static_cast<int>(All.size());
	}

	/**
	 * The next one before this walker, and how far it begins; -1: none within Reach. Call after GTPWalk::LookAhead: the kerb
	 * he waits at for a crossing is not one, and the road may begin with the walkway he goes on to.
	 */
	int Ahead(const GTPWalk::FGraph& G, const GTPWalk::FWalker& W, float Reach, float& OutFar) const
	{
		if (!G.IsValidEdge(W.Edge) || static_cast<std::size_t>(W.Edge) + 1 >= First.size() || G.Edges[static_cast<std::size_t>(W.Edge)].Kind == GTPWalk::EKind::Crossing)
		{
			return -1;
		}
		const float Length = G.Edges[static_cast<std::size_t>(W.Edge)].Length;
		const float Kerb = G.IsValidEdge(W.Ahead) && G.Edges[static_cast<std::size_t>(W.Ahead)].Kind == GTPWalk::EKind::Crossing ? G.KerbBefore(W.Edge, W.bForward) : 0.f;
		int Best = -1;
		bool bEndsOnRoad = false;
		for (int Index = First[static_cast<std::size_t>(W.Edge)]; Index < First[static_cast<std::size_t>(W.Edge) + 1]; ++Index)
		{
			const FPlace& Place = All[static_cast<std::size_t>(Index)];
			const float Begins = W.bForward ? Place.From : Length - Place.To;
			const float Ends = W.bForward ? Place.To : Length - Place.From;
			const float Far = Begins - W.S;
			bEndsOnRoad |= Ends > Length - Tip;
			if (Far > 0.f && Far < Reach && (Best < 0 || Far < OutFar) && !(Kerb > 0.f && Begins > Length - Kerb - Tip))
			{
				Best = Index;
				OutFar = Far;
			}
		}
		if (Best >= 0 || bEndsOnRoad || !G.IsValidEdge(W.Ahead) || W.AheadNode != GTPWalk::NodeAhead(G, W) || W.Ahead == W.Edge)
		{
			return Best;
		}
		const GTPWalk::FEdge& Next = G.Edges[static_cast<std::size_t>(W.Ahead)];
		const bool bForward = Next.NodeA == W.AheadNode;
		for (int Index = First[static_cast<std::size_t>(W.Ahead)]; Index < First[static_cast<std::size_t>(W.Ahead) + 1]; ++Index)
		{
			const FPlace& Place = All[static_cast<std::size_t>(Index)];
			const float Begins = bForward ? Place.From : Next.Length - Place.To;
			const float Far = Length - W.S + Begins;
			if (Begins < Tip && Far > 0.f && Far < Reach)
			{
				OutFar = Far;
				return Index;
			}
		}
		return -1;
	}

	/**
	 * A road between the kerb he waits at for the crossing ahead and that crossing: he goes over both at one go, so both must
	 * be free. -1: none.
	 */
	int BeforeCrossing(const GTPWalk::FGraph& G, const GTPWalk::FWalker& W) const
	{
		if (!G.IsValidEdge(W.Edge) || static_cast<std::size_t>(W.Edge) + 1 >= First.size() || !G.IsValidEdge(W.Ahead) || G.Edges[static_cast<std::size_t>(W.Ahead)].Kind != GTPWalk::EKind::Crossing)
		{
			return -1;
		}
		const float Kerb = G.KerbBefore(W.Edge, W.bForward);
		const float Length = G.Edges[static_cast<std::size_t>(W.Edge)].Length;
		for (int Index = First[static_cast<std::size_t>(W.Edge)]; Kerb > 0.f && Index < First[static_cast<std::size_t>(W.Edge) + 1]; ++Index)
		{
			const FPlace& Place = All[static_cast<std::size_t>(Index)];
			const float Begins = W.bForward ? Place.From : Length - Place.To;
			if (Begins > Length - Kerb - Tip && Begins > W.S)
			{
				return Index;
			}
		}
		return -1;
	}

	const std::vector<FPlace>& Get() const { return All; }

private:
	/** Nearer than this to the end of a walkway, the road goes on over the next one. */
	static constexpr float Tip = 150.f;

	std::vector<FPlace> All;
	/** By walkway, the first of its places in All. */
	std::vector<int> First;
};

/**
 * After GTPWalk::FindKerbs: where a walkway ends in the middle of a road, the kerb its people wait at for the next crossing is
 * before that road and not in it, and whoever comes to that end by a crossing goes on. Returns how many kerbs it moved.
 */
inline int MoveKerbs(GTPWalk::FGraph& G, const GTPRoadway::FLanes& Lanes, float Refuge)
{
	constexpr float Step = 25.f;
	constexpr float Furthest = 2500.f;
	constexpr float OneStands = 90.f;
	int Moved = 0;
	G.MidRoad.assign(G.NodeEdges.size(), 0);
	G.KerbBack.resize(G.Edges.size() * 2, 0.f);
	G.NoKerb.assign(G.Edges.size() * 2, 0);
	for (std::size_t Node = 0; Node < G.NodeEdges.size(); ++Node)
	{
		const std::vector<int>& Ways = G.NodeEdges[Node];
		const bool bCrossing = std::any_of(Ways.begin(), Ways.end(), [&G](int Id) { return G.Edges[static_cast<std::size_t>(Id)].Kind == GTPWalk::EKind::Crossing; });
		if (!bCrossing || !GTPRoadway::IsInRoad(Lanes, GTPWalk::NodePlace(G, static_cast<int>(Node)), Refuge))
		{
			continue;
		}
		G.MidRoad[Node] = 1;
		for (const int Id : Ways)
		{
			const GTPWalk::FEdge& E = G.Edges[static_cast<std::size_t>(Id)];
			if (E.Kind == GTPWalk::EKind::Crossing || E.Points.size() < 2 || E.NodeA == E.NodeB)
			{
				continue;
			}
			const bool bEnd = E.NodeB == static_cast<int>(Node);
			float Back = 0.f;
			bool bIn = true;
			while (bIn && Back < std::min(E.Length, Furthest))
			{
				Back += Step;
				GTPWalk::FPoint Where, Unused;
				GTPWalk::SampleEdge(E, bEnd ? E.Length - Back : Back, Where, Unused);
				bIn = GTPRoadway::IsInRoad(Lanes, Where, Refuge);
			}
			// In the road from one end to the other, or along a lane for long: there is no kerb on it to wait at.
			const std::size_t End = static_cast<std::size_t>(Id) * 2 + (bEnd ? 1 : 0);
			G.NoKerb[End] = bIn ? 1 : 0;
			float& Kerb = G.KerbBack[End];
			if (Back < Furthest && Back < E.Length && Back > Kerb)
			{
				// Room before it for one who waits, on a short walkway too: he stands this far from the kerb (GTPWalk::FSettings::WaitFirstRow).
				Kerb = std::max(Kerb, std::min(Back, E.Length - OneStands));
				++Moved;
			}
		}
	}
	return Moved;
}

/** His place among those who wait there; the caller keeps it with the walker. */
struct FStand
{
	int End = -1;
	int Slot = -1;
};

/** The places taken on each side of each road (2 * place, + 1 for who walks on from the start), as GTPWalk::FWaitRoom has them for the crossings. */
struct FRoom
{
	std::vector<std::uint16_t> Last;
	std::vector<std::uint16_t> Now;

	void NewStep(std::size_t Places)
	{
		Last.swap(Now);
		Now.assign(Places * 2, 0);
		Last.resize(Places * 2, 0);
	}
};

/** He has not to wait any longer, or is elsewhere: back to his side of the walkway. */
inline void Leave(const GTPWalk::FGraph& G, GTPWalk::FWalker& W, FStand& Stand)
{
	if (Stand.Slot >= 0 && G.IsValidEdge(W.Edge))
	{
		W.LateralTarget = W.Lane * G.Edges[static_cast<std::size_t>(W.Edge)].Width * 0.5f;
	}
	Stand = FStand();
}

/**
 * He must not go over the road Place, that begins Far before him. True: he stands there now (the caller does not call
 * GTPWalk::Step); otherwise he comes to his place, slower and slower.
 */
inline bool Holds(const GTPWalk::FGraph& G, GTPWalk::FWalker& W, FStand& Stand, FRoom& Room, int Place, float Far, float Own, float Dt, const GTPWalk::FSettings& Walk, const FSettings& S = FSettings())
{
	const std::size_t End = static_cast<std::size_t>(Place) * 2 + (W.bForward ? 1 : 0);
	if (Far <= S.Gone || End >= Room.Now.size())
	{
		Leave(G, W, Stand);
		return false;
	}
	const GTPWalk::FEdge& E = G.Edges[static_cast<std::size_t>(W.Edge)];
	const int Columns = std::min(GTPWalk::WaitColumns(E, Walk), 16 / S.Rows);
	if (Stand.Slot < 0 || Stand.End != static_cast<int>(End))
	{
		Stand = FStand();
		// The nearest free row, and in it the place nearest to the line he walks on.
		const unsigned Taken = static_cast<unsigned>(Room.Last[End]) | static_cast<unsigned>(Room.Now[End]);
		for (int Row = 0; Row < S.Rows && Stand.Slot < 0; ++Row)
		{
			float Nearest = 1e9f;
			for (int Column = 0; Column < Columns; ++Column)
			{
				const int Slot = Row * Columns + Column;
				const float Aside = std::fabs(GTPWalk::WaitSide(Column, Columns, Walk) - W.Lateral);
				if (!(Taken & (1u << Slot)) && S.First + S.Row * static_cast<float>(Row) <= Far && Aside < Nearest)
				{
					Nearest = Aside;
					Stand.Slot = Slot;
				}
			}
		}
		Stand.End = static_cast<int>(End);
	}
	// All taken, or he is past them: where he is, a few steps further back.
	const float His = Own * 7.f;
	const float At = Stand.Slot >= 0 ? S.First + S.Row * static_cast<float>(Stand.Slot / Columns) : std::min(Far, S.First + S.Row * (static_cast<float>(S.Rows) + His - std::floor(His)));
	if (Stand.Slot >= 0)
	{
		Room.Now[End] = static_cast<std::uint16_t>(Room.Now[End] | (1u << Stand.Slot));
		W.LateralTarget = GTPWalk::WaitSide(Stand.Slot % Columns, Columns, Walk);
		// And not on the line, where the walkway ends (GTPWalk::Step).
		W.WaitHold = std::max(W.WaitHold, 0.01f);
	}
	if (Far <= At + 3.f)
	{
		W.CrossingWait += Dt;
		W.Pace = 0.f;
		return true;
	}
	if (Far < At + S.Slows)
	{
		W.Among = std::min(W.Among, 0.3f + 0.7f * (Far - At) / S.Slows);
	}
	return false;
}
} // namespace GTPRoadSide
