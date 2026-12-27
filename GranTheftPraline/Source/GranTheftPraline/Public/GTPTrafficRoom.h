// Room for the traffic: the lanes of a street that cross a junction together, and the streets that are full, written
// without engine types so tools/vehicles/traffic_sim/jam_sim.cpp runs them as the game does.
//
// Run of 25 December, the player on foot in the middle of place Bellecour for ten minutes: 15 to 25 % of the cars
// moved, up to 28 stopped of 28, "the queue along the lanes" for most of them and no jam that lasts: the head of the
// queue waited 35 s at most. Two causes, both in the log and in the model:
//
// - Every way round the square goes through the same four junctions, one after the other, and a junction belonged to one
//   lane at a time: the two lanes of rue de la Barre, which go the same way side by side, took turns as if they crossed.
// - A car that got out of the queue at the far end left the 90 m where the cars are driven, and a far car that came in at
//   the near end took its part at once (AGTPFarTraffic::Promote), 197 times in the ten minutes: whatever got through,
//   as many came in behind. The driven cars were always the 28 nearest ones, those of the queue.
//
// So the ways that keep side by side cross together (FindTogether), and nobody is put, nor let in unseen, on a lane whose
// way ahead is full (CarsAhead, IsFull). In the model 24 % of the cars moving, then 57 %, as many cars on the road.
// Tried there: a driver who takes the emptier lane of the two at a junction; nothing gained once those two are in.
//
// Drive of 26 December, place des Cordeliers: four cars waited 21 to 46 s for each other in the middle of the crossroads.
// Nine lanes of the map are links of 5 to 15 m inside one junction, and the light of that junction was applied again at
// their end: who came in at the end of the green stopped for the red in the middle, gave the junction back, and the other
// streets came in against him. Such a lane (IsInside) has no light and no line, and keeps the junction for its car.
#pragma once

#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>
#include <vector>

namespace GTPTrafficRoom
{
struct FSettings
{
	/** Two lanes of one way are this far apart where they end and where they start (metres). */
	float LeastApart = 1.5f;
	float MostApart = 4.5f;
	/** And point the same way there (cosine). */
	float SameWay = 0.97f;
	/** The cars on the way ahead of a lane are counted this far (metres). */
	float LookMetres = 130.f;
	/** A way with a car for less than this many metres is full. */
	float MetresPerCar = 20.f;
	/** A lane that leaves a junction and comes to the same one is a link inside it up to this length (metres). */
	float LongestInside = 16.f;
};

/** Is the lane a link inside a crossroads: from junction From to junction To, this long? */
inline bool IsInside(int From, int To, float LengthMetres, const FSettings& Rules)
{
	return From >= 0 && From == To && LengthMetres <= Rules.LongestInside;
}

/** The ends of a lane (metres) and the way it points at each. */
struct FEnds
{
	float StartX = 0.f, StartY = 0.f, StartDirX = 1.f, StartDirY = 0.f;
	float EndX = 0.f, EndY = 0.f, EndDirX = 1.f, EndDirY = 0.f;
};

/** Of a lane given as points with X and Y; two at least. */
template <typename FPoints>
FEnds EndsOf(const FPoints& Points)
{
	FEnds Ends;
	const size_t Count = Points.size();
	if (Count < 2)
	{
		return Ends;
	}
	const auto Way = [](const auto& From, const auto& To, float& DirX, float& DirY)
	{
		const float Length = std::hypot(To.X - From.X, To.Y - From.Y);
		DirX = Length > 1e-3f ? (To.X - From.X) / Length : 1.f;
		DirY = Length > 1e-3f ? (To.Y - From.Y) / Length : 0.f;
	};
	Ends.StartX = Points[0].X;
	Ends.StartY = Points[0].Y;
	Way(Points[0], Points[1], Ends.StartDirX, Ends.StartDirY);
	Ends.EndX = Points[Count - 1].X;
	Ends.EndY = Points[Count - 1].Y;
	Way(Points[Count - 2], Points[Count - 1], Ends.EndDirX, Ends.EndDirY);
	return Ends;
}

/** Two lanes that end side by side, for the same way. */
inline bool EndBeside(const FEnds& A, const FEnds& B, const FSettings& Rules)
{
	const float Apart = std::hypot(A.EndX - B.EndX, A.EndY - B.EndY);
	return Apart >= Rules.LeastApart && Apart <= Rules.MostApart && A.EndDirX * B.EndDirX + A.EndDirY * B.EndDirY >= Rules.SameWay;
}

/** Two lanes that start side by side, for the same way. */
inline bool StartBeside(const FEnds& A, const FEnds& B, const FSettings& Rules)
{
	const float Apart = std::hypot(A.StartX - B.StartX, A.StartY - B.StartY);
	return Apart >= Rules.LeastApart && Apart <= Rules.MostApart && A.StartDirX * B.StartDirX + A.StartDirY * B.StartDirY >= Rules.SameWay;
}

/**
 * The ways through a junction that keep side by side, for FGTPJunctionTable::Together: two lanes of one street that end
 * at the same junction and go on into two lanes of one street, the left one into the left one. JunctionOf(Lane): the
 * junction it ends at, negative for none. VisitExits(Lane, Visit): the lanes it leads to.
 */
template <typename FJunctionOf, typename FVisitExits>
std::vector<std::array<int, 4>> FindTogether(const std::vector<FEnds>& Lanes, const FJunctionOf& JunctionOf, const FVisitExits& VisitExits, const FSettings& Rules)
{
	std::vector<std::array<int, 4>> Together;
	const int Count = static_cast<int>(Lanes.size());
	for (int One = 0; One < Count; ++One)
	{
		for (int Other = 0; Other < Count; ++Other)
		{
			const FEnds& A = Lanes[static_cast<size_t>(One)];
			const FEnds& B = Lanes[static_cast<size_t>(Other)];
			if (One == Other || JunctionOf(One) < 0 || JunctionOf(One) != JunctionOf(Other) || !EndBeside(A, B, Rules))
			{
				continue;
			}
			// On which side of the first the other one is, before the junction and after it.
			const float Before = A.EndDirX * (B.EndY - A.EndY) - A.EndDirY * (B.EndX - A.EndX);
			VisitExits(One, [&](int To)
			{
				VisitExits(Other, [&](int OtherTo)
				{
					if (To < 0 || To >= Count || OtherTo < 0 || OtherTo >= Count)
					{
						return;
					}
					const FEnds& C = Lanes[static_cast<size_t>(To)];
					const FEnds& D = Lanes[static_cast<size_t>(OtherTo)];
					const float After = C.StartDirX * (D.StartY - C.StartY) - C.StartDirY * (D.StartX - C.StartX);
					if (StartBeside(C, D, Rules) && Before * After > 0.f)
					{
						Together.push_back({One, To, Other, OtherTo});
					}
				});
			});
		}
	}
	std::sort(Together.begin(), Together.end());
	Together.erase(std::unique(Together.begin(), Together.end()), Together.end());
	return Together;
}

/**
 * Cars on Lane and on the way that follows it, over LookMetres at least. CarsOn(Lane), LengthOf(Lane) in metres, and
 * OnwardOf(Lane): the lane most go on to, -1 when it ends there.
 */
template <typename FCarsOn, typename FLengthOf, typename FOnwardOf>
int CarsAhead(int Lane, const FCarsOn& CarsOn, const FLengthOf& LengthOf, const FOnwardOf& OnwardOf, const FSettings& Rules)
{
	int Cars = 0;
	float Done = 0.f;
	for (int Step = 0; Lane >= 0 && Done < Rules.LookMetres && Step < 12; ++Step)
	{
		Cars += CarsOn(Lane);
		Done += LengthOf(Lane);
		Lane = OnwardOf(Lane);
	}
	return Cars;
}

/** No more car on a lane with that many on its way. */
inline bool IsFull(int Ahead, const FSettings& Rules)
{
	return static_cast<float>(Ahead) * Rules.MetresPerCar >= Rules.LookMetres;
}
} // namespace GTPTrafficRoom
