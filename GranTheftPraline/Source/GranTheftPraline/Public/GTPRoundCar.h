#pragma once

// Round the cars that stand on a crossing, written without engine types so it can be tested outside Unreal
// (tools/pedestrians/roadway_test.cpp). Units: centimetres and seconds.
//
// GTPWalk::AvoidBox passes a car within the width of the walkway. A crossing is 2 m wide and a car is 4.4 m long: before
// one that stood across it there was no way, so he waited 4 s, turned back, waited 4 s before the next car, and so on (a
// woman between two cars for 14 s, film of 27/12). On the road he may leave his line: he goes from corner to corner of
// the cars, the shortest way that is free, and comes back to his line behind them.

#include "GTPStreetThings.h"
#include "GTPWalkLogic.h"

#include <algorithm>
#include <cmath>
#include <cstddef>
#include <functional>
#include <iterator>
#include <vector>

namespace GTPRoundCar
{
struct FSettings
{
	/** Stands before a car this long before he looks for a way round it, and between two looks. */
	float After = 0.7f;
	float Every = 0.5f;
	/** With no way round he turns back after this long; each time more on the same crossing he waits longer by as much. */
	float TurnAfter = 2.f;
	float TurnMore = 3.f;
	float TurnLongest = 8.f;
	/** From the middle of a person to a car: where he turns a corner, and as he goes by. */
	float Corner = 60.f;
	float Gap = 38.f;
	/** No way longer than this, and only the cars this near. */
	float Longest = 1800.f;
	float Near = 1100.f;
	std::size_t MostThings = 7;
	/** Given up after this long, whatever happens. */
	float GiveUp = 20.f;
};

constexpr int MostWay = 6;

/** Where he is at it. Trivially copyable: it lies in a fragment of Mass. */
struct FRound
{
	GTPWalk::FPoint Way[MostWay];
	int Count = 0;
	int Next = 0;
	/** Where he comes back to his line (FWalker::S), and whether he walks back from there. */
	float Goal = 0.f;
	bool bBack = false;
	float Gone = 0.f;
	/** Held by a car that has moved since; before he looks again. */
	float Stopped = 0.f;
	float Rest = 0.f;
	/** Times he has turned back on this walkway. */
	int Edge = -1;
	int Turns = 0;

	bool IsOn() const { return Count > 0; }
	void End() { Count = Next = 0; }
};

/** A car seen from above; one that comes on (GTPWalk::FCarBox::bComes) with the room before its nose. */
inline GTPStreetThings::FThing AsThing(const GTPWalk::FCarBox& Car, const GTPWalk::FSettings& S)
{
	const float Before = Car.bComes ? S.CarComesAhead * 0.5f : 0.f;
	GTPStreetThings::FThing T;
	T.X = Car.Center.X + Car.Forward.X * Before;
	T.Y = Car.Center.Y + Car.Forward.Y * Before;
	T.FX = Car.Forward.X;
	T.FY = Car.Forward.Y;
	T.HalfLength = Car.HalfLength + Before;
	T.HalfWidth = Car.HalfWidth;
	return T;
}

/** From a place to the side of the thing (- : within it). */
inline float Clear(const GTPStreetThings::FThing& T, const GTPWalk::FPoint& P)
{
	const float DX = P.X - T.X, DY = P.Y - T.Y;
	return std::max(std::fabs(DX * T.FX + DY * T.FY) - T.HalfLength, std::fabs(DY * T.FX - DX * T.FY) - T.HalfWidth);
}

/** Is the straight way from A to B free? Who stands nearer to a car than Gap already may leave it, not go nearer. */
inline bool IsFree(const std::vector<GTPStreetThings::FThing>& Things, const GTPWalk::FPoint& A, const GTPWalk::FPoint& B, float Gap)
{
	const float Long = GTPWalk::Distance(A, B);
	if (Long < 1.f)
	{
		return true;
	}
	const float DX = (B.X - A.X) / Long, DY = (B.Y - A.Y) / Long;
	return std::none_of(Things.begin(), Things.end(), [&](const GTPStreetThings::FThing& T)
	{
		const float Room = std::max(std::min(Gap, Clear(T, A) - 2.f), 5.f - std::min(T.HalfLength, T.HalfWidth));
		return GTPStreetThings::Meets(T, A.X, A.Y, DX, DY, Long, Room);
	});
}

inline bool IsFree(const std::vector<GTPStreetThings::FThing>& Things, const GTPWalk::FPoint& P, float Gap)
{
	return std::none_of(Things.begin(), Things.end(), [&](const GTPStreetThings::FThing& T) { return GTPStreetThings::Within(T, P.X, P.Y, Gap); });
}

/** May he set foot there (the road and the walkway itself; not into a wall)? */
using FMayGo = std::function<bool(const GTPWalk::FPoint&)>;

/** The shortest way from From to one place over the corners of the things; false when there is none. */
inline bool FindWay(const std::vector<GTPStreetThings::FThing>& Things, const GTPWalk::FPoint& From, const GTPWalk::FPoint& To, const FMayGo& MayGo, const FSettings& S, FRound& Out)
{
	std::vector<GTPWalk::FPoint> Places{From, To};
	for (const GTPStreetThings::FThing& T : Things)
	{
		for (int Corner = 0; Corner < 4; ++Corner)
		{
			const float A = (Corner & 1 ? 1.f : -1.f) * (T.HalfLength + S.Corner);
			const float B = (Corner & 2 ? 1.f : -1.f) * (T.HalfWidth + S.Corner);
			const GTPWalk::FPoint P{T.X + T.FX * A - T.FY * B, T.Y + T.FY * A + T.FX * B};
			if (IsFree(Things, P, S.Gap) && (!MayGo || MayGo(P)))
			{
				Places.push_back(P);
			}
		}
	}
	const std::size_t N = Places.size();
	std::vector<float> Far(N, 1.e9f);
	std::vector<int> Before(N, -1), Steps(N, 0);
	std::vector<char> Done(N, 0);
	Far[0] = 0.f;
	for (;;)
	{
		std::size_t Here = N;
		for (std::size_t I = 0; I < N; ++I)
		{
			Here = !Done[I] && Far[I] <= S.Longest && (Here == N || Far[I] < Far[Here]) ? I : Here;
		}
		if (Here == N)
		{
			return false;
		}
		if (Here == 1)
		{
			break;
		}
		Done[Here] = 1;
		for (std::size_t I = 1; I < N && Steps[Here] < MostWay; ++I)
		{
			const float Long = Far[Here] + GTPWalk::Distance(Places[Here], Places[I]);
			if (!Done[I] && Long < Far[I] && IsFree(Things, Places[Here], Places[I], S.Gap))
			{
				Far[I] = Long;
				Before[I] = static_cast<int>(Here);
				Steps[I] = Steps[Here] + 1;
			}
		}
	}
	Out.Count = Steps[1];
	Out.Next = 0;
	for (int I = 1, At = Steps[1]; At > 0; I = Before[static_cast<std::size_t>(I)])
	{
		Out.Way[--At] = Places[static_cast<std::size_t>(I)];
	}
	return Out.Count > 0;
}

/**
 * From where he is seen, a way round the things that stand on his line, to the first free place of it behind them. With
 * bMayTurn, when there is none, back to where his line is free behind him. False: he stands.
 */
inline bool Plan(const GTPWalk::FGraph& G, const GTPWalk::FWalker& W, const GTPWalk::FPoint& From, const std::vector<GTPStreetThings::FThing>& All, const FMayGo& MayGo, bool bMayTurn,
	const FSettings& S, FRound& Out)
{
	if (!G.IsValidEdge(W.Edge))
	{
		return false;
	}
	std::vector<GTPStreetThings::FThing> Things;
	std::copy_if(All.begin(), All.end(), std::back_inserter(Things), [&](const GTPStreetThings::FThing& T) { return Clear(T, From) < S.Near; });
	std::sort(Things.begin(), Things.end(), [&](const GTPStreetThings::FThing& A, const GTPStreetThings::FThing& B) { return Clear(A, From) < Clear(B, From); });
	Things.resize(std::min(Things.size(), S.MostThings));
	const float Length = G.Edges[static_cast<std::size_t>(W.Edge)].Length;
	GTPWalk::FWalker There = W;
	There.Out = GTPWalk::FPoint{0.f, 0.f};
	GTPWalk::FPoint P, Dir;
	bool bBlocked = false;
	int Tried = 0;
	for (There.S = W.S; There.S < Length && There.S < W.S + S.Longest && Tried < 3; There.S += 30.f)
	{
		GTPWalk::Locate(G, There, P, Dir);
		if (!IsFree(Things, P, S.Gap + 8.f))
		{
			bBlocked = true;
			continue;
		}
		if (!bBlocked && There.S < W.S + 90.f)
		{
			continue;
		}
		if (FindWay(Things, From, P, MayGo, S, Out))
		{
			Out.Goal = There.S;
			Out.bBack = false;
			return true;
		}
		// Between two cars, perhaps: the place behind the next one.
		++Tried;
		bBlocked = false;
		while (There.S < Length && IsFree(Things, P, S.Gap + 8.f))
		{
			There.S += 30.f;
			if (There.S < Length)
			{
				GTPWalk::Locate(G, There, P, Dir);
			}
		}
		bBlocked = true;
	}
	for (There.S = W.S; bMayTurn && There.S > 1.f; There.S -= 30.f)
	{
		GTPWalk::Locate(G, There, P, Dir);
		if (IsFree(Things, P, S.Gap) && FindWay(Things, From, P, MayGo, S, Out))
		{
			Out.Goal = There.S;
			Out.bBack = true;
			return true;
		}
	}
	return false;
}

struct FTally
{
	int Looks = 0;
	int Round = 0;
	int Back = 0;
};

struct FMoved
{
	GTPWalk::FPoint Way;
	float Speed = 0.f;
	/** He is back on his line and walks on. */
	bool bDone = false;
};

/** One frame of his way round. Place: his place on the graph, which stays; Aside: how far beside it he is. */
inline FMoved Step(FRound& R, GTPStreetThings::FAside& Aside, const GTPWalk::FPoint& Place, const std::vector<GTPStreetThings::FThing>& Things, float Pace, float Dt, const FSettings& S)
{
	FMoved Out;
	const GTPWalk::FPoint At{Place.X + Aside.X, Place.Y + Aside.Y};
	const GTPWalk::FPoint& To = R.Way[std::min(std::max(R.Next, 0), MostWay - 1)];
	const float DX = To.X - At.X, DY = To.Y - At.Y;
	const float Far = std::hypot(DX, DY);
	R.Gone += Dt;
	if (Far > 0.5f)
	{
		Out.Way = {DX / Far, DY / Far};
		const float See = std::min(Far, 70.f);
		if (!IsFree(Things, At, {At.X + Out.Way.X * See, At.Y + Out.Way.Y * See}, S.Gap * 0.6f))
		{
			// A car has moved into his way: he stands, and the caller looks for another one.
			R.Stopped += Dt;
			return Out;
		}
	}
	R.Stopped = 0.f;
	Out.Speed = Pace * std::min(1.f, 0.4f + R.Gone / 0.6f);
	const float Go = std::min(Far, Out.Speed * Dt);
	Aside.X += Out.Way.X * Go;
	Aside.Y += Out.Way.Y * Go;
	Aside.ToX = Aside.X;
	Aside.ToY = Aside.Y;
	Aside.bFresh = false;
	Aside.bNoWay = false;
	if (Far - Go < 1.f && ++R.Next >= R.Count)
	{
		Out.bDone = true;
	}
	return Out;
}

/** Back on his line: his place on the graph comes level with him, he is not moved. */
inline void ComeBack(const GTPWalk::FGraph& G, GTPWalk::FWalker& W, FRound& R, GTPStreetThings::FAside& Aside)
{
	GTPWalk::FPoint Place, Way;
	GTPWalk::Locate(G, W, Place, Way);
	const GTPWalk::FPoint At{Place.X + Aside.X, Place.Y + Aside.Y};
	W.S = R.Goal;
	if (R.bBack)
	{
		GTPWalk::TurnBack(G, W);
		++R.Turns;
	}
	W.Out = GTPWalk::FPoint{0.f, 0.f};
	W.BlockedTime = W.HeldTime = W.AtCarTime = 0.f;
	W.Pace = 1.f;
	GTPWalk::Locate(G, W, Place, Way);
	Aside.X = Aside.ToX = At.X - Place.X;
	Aside.Y = Aside.ToY = At.Y - Place.Y;
	R.End();
}

/** How long he stands before a car with no way round it before he turns back, on this walkway. */
inline float TurnsAfter(FRound& R, int Edge, const FSettings& S)
{
	if (R.Edge != Edge)
	{
		R.Edge = Edge;
		R.Turns = 0;
	}
	return std::min(S.TurnAfter + S.TurnMore * static_cast<float>(R.Turns), S.TurnLongest);
}

/**
 * One frame of somebody on the road, At: where he is seen. True: he goes round a car, and Out is how; the caller does not
 * make him walk. False: he walks, or stands before the car as GTPWalk::AvoidBox has him, whose own turning back is to be
 * left out (CarWaitSeconds): it is done here.
 */
inline bool Take(const GTPWalk::FGraph& G, GTPWalk::FWalker& W, FRound& R, GTPStreetThings::FAside& Aside, const std::vector<GTPStreetThings::FThing>& Things, const FMayGo& MayGo,
	float Pace, float Dt, const FSettings& S, FMoved& Out, FTally& Tally)
{
	const bool bSomethingElse = W.FleeTimeLeft > 0.f || W.DodgeTimeLeft > 0.f || W.DodgeReact >= 0.f || W.Down > 0.f || W.Pause > 0.f || !G.IsValidEdge(W.Edge);
	// Stepping out of the way of a car that comes on goes first (GTPWalk::StepOutOfWay), and who finds no way any more leaves it to that.
	if (bSomethingElse || W.bOut || (R.IsOn() && (R.Gone > S.GiveUp || R.Stopped > S.TurnAfter + 2.f * S.Every)))
	{
		R.End();
		return false;
	}
	GTPWalk::FPoint Place, Way;
	GTPWalk::Locate(G, W, Place, Way);
	const GTPWalk::FPoint At{Place.X + Aside.X, Place.Y + Aside.Y};
	R.Rest = std::max(0.f, R.Rest - Dt);
	if (!R.IsOn())
	{
		const float Waited = std::max(W.BlockedTime, W.HeldTime);
		const float Turns = TurnsAfter(R, W.Edge, S);
		if (Waited < S.After || R.Rest > 0.f)
		{
			return false;
		}
		R.Rest = S.Every;
		++Tally.Looks;
		if (!Plan(G, W, At, Things, MayGo, Waited >= Turns, S, R))
		{
			if (Waited >= Turns)
			{
				GTPWalk::TurnBack(G, W);
				W.BlockedTime = W.HeldTime = 0.f;
				++R.Turns;
				++Tally.Back;
			}
			return false;
		}
		R.Gone = R.Stopped = 0.f;
		++(R.bBack ? Tally.Back : Tally.Round);
	}
	W.Among = std::min(1.f, W.Among + Dt);
	Out = Step(R, Aside, Place, Things, Pace * std::min(W.Yield, W.Among), Dt, S);
	if (Out.bDone)
	{
		ComeBack(G, W, R, Aside);
	}
	else if (R.Stopped > 0.f && R.Rest <= 0.f)
	{
		R.Rest = S.Every;
		++Tally.Looks;
		FRound Other = R;
		if (Plan(G, W, At, Things, MayGo, R.Stopped > S.TurnAfter, S, Other))
		{
			Other.Stopped = 0.f;
			R = Other;
		}
	}
	return true;
}
} // namespace GTPRoundCar
