#pragma once

// The driving lanes seen from above, so that nobody stops on them, written without engine types so it can be tested
// outside Unreal (tools/pedestrians/roadway_test.cpp). Units: centimetres.
//
// The walkways do not say where the road is. A crossing is one, but the joins between two walkways go over a junction
// too, some for 15 m, and a walkway that ends on the axis of the next street has its last metres on it: a man read his
// phone there for 20 s, cars all round him (film of 27/12).

#include "GTPWalkLogic.h"

#include <algorithm>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <unordered_map>
#include <vector>

namespace GTPRoadway
{
/** Nobody is asked about further than this from the side of a lane. */
constexpr float MostGap = 150.f;
constexpr float CellSize = 1000.f;

class FLanes
{
public:
	/** A straight piece of a lane, Half: half its width. */
	void Add(const GTPWalk::FPoint& A, const GTPWalk::FPoint& B, float Half)
	{
		const float Out = Half + MostGap;
		const int Piece = static_cast<int>(Pieces.size());
		Pieces.push_back({A, B, Half});
		const int X1 = CellOf(std::max(A.X, B.X) + Out), Y1 = CellOf(std::max(A.Y, B.Y) + Out);
		for (int X = CellOf(std::min(A.X, B.X) - Out); X <= X1; ++X)
		{
			for (int Y = CellOf(std::min(A.Y, B.Y) - Out); Y <= Y1; ++Y)
			{
				Cells[KeyOf(X, Y)].push_back(Piece);
			}
		}
	}

	/** Is this place on a lane, or nearer than Gap to one (- : that far within it at least)? */
	bool IsOn(const GTPWalk::FPoint& At, float Gap) const
	{
		const auto Found = Cells.find(KeyOf(CellOf(At.X), CellOf(At.Y)));
		if (Found == Cells.end())
		{
			return false;
		}
		return std::any_of(Found->second.begin(), Found->second.end(), [this, &At, Gap](int Index)
		{
			const FPiece& P = Pieces[static_cast<std::size_t>(Index)];
			const float VX = P.B.X - P.A.X, VY = P.B.Y - P.A.Y;
			const float T = std::min(1.f, std::max(0.f, ((At.X - P.A.X) * VX + (At.Y - P.A.Y) * VY) / std::max(VX * VX + VY * VY, 1.f)));
			const float Far = std::hypot(P.A.X + VX * T - At.X, P.A.Y + VY * T - At.Y);
			return Far < P.Half + std::min(Gap, MostGap);
		});
	}

	std::size_t Num() const { return Pieces.size(); }

private:
	struct FPiece
	{
		GTPWalk::FPoint A;
		GTPWalk::FPoint B;
		float Half = 0.f;
	};

	static int CellOf(float Where) { return static_cast<int>(std::floor(Where / CellSize)); }
	static std::int64_t KeyOf(int X, int Y) { return (static_cast<std::int64_t>(X) << 32) ^ static_cast<std::int64_t>(static_cast<std::uint32_t>(Y)); }

	std::vector<FPiece> Pieces;
	std::unordered_map<std::int64_t, std::vector<int>> Cells;
};

/**
 * In the road: on a lane, or between two of them less than Refuge apart. Cars pass before and behind whoever stands there;
 * the map has no kerb in such a gap, only paint. Further apart there is a strip with trees or a pavement.
 */
inline bool IsInRoad(const FLanes& Lanes, const GTPWalk::FPoint& At, float Refuge)
{
	if (Lanes.IsOn(At, 0.f))
	{
		return true;
	}
	if (Refuge <= 0.f || !Lanes.IsOn(At, std::min(Refuge * 0.5f, MostGap)))
	{
		return false;
	}
	constexpr float Step = 25.f;
	for (int Way = 0; Way < 8; ++Way)
	{
		const float X = std::cos(0.39269908f * static_cast<float>(Way)), Y = std::sin(0.39269908f * static_cast<float>(Way));
		const auto Far = [&](float Side)
		{
			float D = Step;
			while (D <= Refuge && !Lanes.IsOn({At.X + Side * X * D, At.Y + Side * Y * D}, 0.f))
			{
				D += Step;
			}
			return D;
		};
		const float One = Far(1.f);
		if (One <= Refuge && One + Far(-1.f) <= Refuge)
		{
			return true;
		}
	}
	return false;
}

/** From the end of a lane to the start of the next, over the junction: this much of it for sure, whatever way the cars take. */
constexpr float LinkHalf = 120.f;
constexpr float LinkLongest = 5000.f;

inline void AddLink(FLanes& Lanes, const GTPWalk::FPoint& End, const GTPWalk::FPoint& Start)
{
	const float Long = GTPWalk::Distance(End, Start);
	if (Long > 1.f && Long < LinkLongest)
	{
		Lanes.Add(End, Start, LinkHalf);
	}
}
} // namespace GTPRoadway
