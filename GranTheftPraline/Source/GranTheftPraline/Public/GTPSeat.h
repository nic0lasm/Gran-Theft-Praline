#pragma once

// Sitting on the benches of the street, written without engine types so it can be tested outside Unreal
// (tools/pedestrians/seat_test.cpp). Units: centimetres, seconds, degrees; x and y of the ground.
//
// Nothing in the project says where a bench has its front: its heights are read across it, from the ground, and say
// where the seat is, how high, and on which side its back stands. Who sits down stands before it first, his back to it;
// then his hips go back and down onto the seat while his feet stay where they are, and the legs are bent to join them.
// No animation is needed for it, and none has to fit the height of the bench.

#include "GTPStreetThings.h"
#include "GTPWalkLogic.h"

#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>
#include <functional>
#include <vector>

namespace GTPSeat
{
/** Heights are read at this many places from one long side of a bench to the other. */
constexpr int Across = 13;
/** What can be sat on, above the ground (the benches of the town go up to 62); it is level within so much. */
constexpr float Lowest = 31.f;
constexpr float Highest = 63.f;
constexpr float Level = 11.f;
/** What is this much higher than the seat beside it is the back. */
constexpr float BackOver = 14.f;
constexpr float LeastDeep = 28.f;
/** The room one person takes on a bench. */
constexpr float Room = 62.f;
/** From the side of the bench to the ankles of who sits on it. */
constexpr float Before = 30.f;
/** His hips are this far behind the edge of the seat, and this far before its back. */
constexpr float Behind = 22.f;
constexpr float FromBack = 14.f;
/** Never further back than legs go (MostBackAt). */
constexpr float MostBack = 55.f;
/** From the seat to the middle of the hips. */
constexpr float Flesh = 10.f;
constexpr float DownSeconds = 1.5f;
constexpr float UpSeconds = 1.3f;
constexpr float HurrySeconds = 0.45f;

/** A bench read across: from its middle towards one side (+) or the other (-). */
struct FShape
{
	bool bSeat = false;
	float Height = 45.f;
	/** The two edges of the seat, the lower one first. */
	float Edge[2] = {0.f, 0.f};
	/** Can one sit with his legs on that side? Not where the back is. */
	bool bOpen[2] = {false, false};
};

/** Heights: above the ground, from -Half to +Half across the bench; below zero where nothing was met. */
inline FShape Read(const std::array<float, Across>& Heights, float Half)
{
	FShape Out;
	const float Step = 2.f * Half / static_cast<float>(Across - 1);
	// The seat is the widest part that is about level: a back leans, and a hull slopes up to it.
	int First = 0, Count = 0;
	for (int I = 0; I < Across; ++I)
	{
		float Low = 1.e6f, High = 0.f;
		int J = I;
		for (; J < Across; ++J)
		{
			const float H = Heights[static_cast<std::size_t>(J)];
			Low = std::min(Low, H);
			High = std::max(High, H);
			if (H < Lowest || H > Highest || High - Low > Level)
			{
				break;
			}
		}
		if (J - I > Count)
		{
			First = I;
			Count = J - I;
		}
	}
	if (Count < 2 || static_cast<float>(Count) * Step < LeastDeep)
	{
		return Out;
	}
	std::vector<float> Seat(Heights.begin() + First, Heights.begin() + First + Count);
	std::sort(Seat.begin(), Seat.end());
	// The lower third: the edges are rounded and a hull slopes, and hips a little in the wood show less than air under them.
	Out.Height = Seat[Seat.size() / 3];
	Out.Edge[0] = -Half + Step * static_cast<float>(First);
	Out.Edge[1] = -Half + Step * static_cast<float>(First + Count - 1);
	const auto IsBack = [&Out](float H) { return H > Out.Height + BackOver; };
	Out.bOpen[0] = std::none_of(Heights.begin(), Heights.begin() + First, IsBack);
	Out.bOpen[1] = std::none_of(Heights.begin() + First + Count, Heights.end(), IsBack);
	Out.bSeat = Out.bOpen[0] || Out.bOpen[1];
	return Out;
}

/** A bench whose heights were read on its triangles beforehand, at its own size (cm). */
struct FKnown
{
	const char* Mesh;
	std::array<float, Across> Heights;
};

/** The benches of the town with a back: what the game reads of them is not always their triangles, but one hull. */
inline const std::array<FKnown, 4>& KnownBenches()
{
	static const std::array<FKnown, 4> All = {{
		{"SM_Bench_WoodCastIron_A", {{122.f, 122.f, 112.f, 87.f, 58.f, 58.f, 58.f, 59.f, 60.f, 60.f, 62.f, 62.f, 62.f}}},
		{"SM_Bench_SquareClassic_A", {{-1.f, 104.f, 104.f, 85.f, 64.f, 54.f, 53.f, 53.f, 54.f, 55.f, 55.f, 54.f, 54.f}}},
		{"SM_Bench_StoneWoodBackless_A", {{-1.f, 112.f, 112.f, 95.f, 53.f, 53.f, 53.f, 54.f, 55.f, 54.f, 55.f, 55.f, -1.f}}},
		{"SM_Bench_ModernMetal_A", {{70.f, 70.f, 69.f, 67.f, 61.f, 42.f, 37.f, 37.f, 37.f, 35.f, 32.f, 31.f, -1.f}}},
	}};
	return All;
}

/** Known heights, at this size, turned as the bench stands: its back is on the side where what was met of it is higher. */
inline std::array<float, Across> AsItStands(const FKnown& Known, float Size, const std::array<float, Across>& Met, bool& bOutTold)
{
	const auto Lean = [](const std::array<float, Across>& H)
	{
		float Sum = 0.f;
		for (int I = 0; I < Across / 2; ++I)
		{
			Sum += H[static_cast<std::size_t>(I)] - H[static_cast<std::size_t>(Across - 1 - I)];
		}
		return Sum / static_cast<float>(Across / 2);
	};
	const float Seen = Lean(Met);
	bOutTold = std::fabs(Seen) > 4.f;
	std::array<float, Across> Out = Known.Heights;
	if (Seen * Lean(Out) < 0.f)
	{
		std::reverse(Out.begin(), Out.end());
	}
	for (float& H : Out)
	{
		H = H > 0.f ? H * Size : H;
	}
	return Out;
}

/** How far back hips go onto a seat this high: legs, from the ankle to the hip, of the smallest people. */
inline float MostBackAt(float Height)
{
	constexpr float Smallest = 0.93f, Leg = 82.f, AnkleUp = 8.f;
	const float Up = Height / Smallest + Flesh - AnkleUp;
	return std::min(MostBack, Smallest * std::sqrt(std::max(0.f, Leg * Leg - Up * Up)));
}

struct FBench
{
	GTPStreetThings::FThing Thing;
	FShape Shape;
	/** The walkway it stands by, -1 when there is none near enough. */
	int Edge = -1;

	bool IsLongways() const { return Thing.HalfLength >= Thing.HalfWidth; }
	float HalfLong() const { return std::max(Thing.HalfLength, Thing.HalfWidth); }
	float HalfDeep() const { return std::min(Thing.HalfLength, Thing.HalfWidth); }
	/** Along the bench, and across it. */
	GTPWalk::FPoint Long() const { return IsLongways() ? GTPWalk::FPoint{Thing.FX, Thing.FY} : GTPWalk::FPoint{-Thing.FY, Thing.FX}; }
	GTPWalk::FPoint Deep() const { return IsLongways() ? GTPWalk::FPoint{-Thing.FY, Thing.FX} : GTPWalk::FPoint{Thing.FX, Thing.FY}; }
	int Places() const { return std::min(4, std::max(1, static_cast<int>((2.f * HalfLong() - 10.f) / Room))); }
};

/** A place to sit: where he stands before it, what he turns to, how far back his hips go and how high the seat is. */
struct FPlace
{
	GTPWalk::FPoint Spot;
	GTPWalk::FPoint Faces;
	float Back = 50.f;
	float Height = 45.f;
	int Edge = -1;
};

inline FPlace PlaceOn(const FBench& B, int Side, int Index)
{
	const float Hand = Side == 0 ? -1.f : 1.f;
	const GTPWalk::FPoint Long = B.Long();
	const GTPWalk::FPoint Deep = B.Deep();
	const float Along = (static_cast<float>(Index) - 0.5f * static_cast<float>(B.Places() - 1)) * Room;
	const float Feet = B.HalfDeep() + Before;
	// Counted from the middle of the bench towards his side.
	const float Front = Hand * B.Shape.Edge[Side];
	const float Rear = Hand * B.Shape.Edge[1 - Side];
	const float Hips = std::max(std::max(Front - Behind, std::min(Rear + FromBack, Front - 10.f)), Feet - MostBackAt(B.Shape.Height));
	FPlace P;
	P.Spot = {B.Thing.X + Long.X * Along + Deep.X * Hand * Feet, B.Thing.Y + Long.Y * Along + Deep.Y * Hand * Feet};
	P.Faces = {P.Spot.X + Deep.X * Hand * 300.f, P.Spot.Y + Deep.Y * Hand * 300.f};
	P.Back = Feet - Hips;
	P.Height = B.Shape.Height;
	P.Edge = B.Edge;
	return P;
}

/** The walkway that passes nearest there, no crossing, no further than Off from its side; -1: none. */
inline int WalkwayBy(const GTPWalk::FGraph& G, const GTPWalk::FPoint& Where, float Off)
{
	int Best = -1;
	float Least = Off;
	for (std::size_t Index = 0; Index < G.Edges.size(); ++Index)
	{
		const GTPWalk::FEdge& E = G.Edges[Index];
		if (E.Kind == GTPWalk::EKind::Crossing || E.Points.size() < 2)
		{
			continue;
		}
		// Nowhere near: told by one end and the length.
		if (GTPWalk::Distance(E.Points.front(), Where) > E.Length + Off + E.Width)
		{
			continue;
		}
		for (std::size_t I = 1; I < E.Points.size(); ++I)
		{
			const GTPWalk::FPoint& A = E.Points[I - 1];
			const float VX = E.Points[I].X - A.X;
			const float VY = E.Points[I].Y - A.Y;
			const float T = std::min(1.f, std::max(0.f, ((Where.X - A.X) * VX + (Where.Y - A.Y) * VY) / std::max(VX * VX + VY * VY, 1.f)));
			const float Far = std::hypot(A.X + VX * T - Where.X, A.Y + VY * T - Where.Y) - E.Width * 0.5f;
			if (Far < Least)
			{
				Least = Far;
				Best = static_cast<int>(Index);
			}
		}
	}
	return Best;
}

/** May somebody take this place? (Free, room for his feet, a way to it that does not go through the bench...) */
using FMayTake = std::function<bool(const FPlace&)>;

/**
 * A free place on one of the benches within Reach of At. Way: he walks, and takes the nearest that is not behind him,
 * by his own walkway (Edge); without it he is put there, on any.
 */
inline bool Find(const std::vector<FBench>& Benches, const GTPWalk::FPoint& At, const GTPWalk::FPoint* Way, int Edge, float Reach, GTPWalk::FRng& Rng, const FMayTake& MayTake,
	const FMayTake& IsFree, FPlace& Out)
{
	bool bFound = false;
	float Best = 0.f;
	for (const FBench& B : Benches)
	{
		if (!B.Shape.bSeat || B.Edge < 0 || (Way && B.Edge != Edge) || std::hypot(B.Thing.X - At.X, B.Thing.Y - At.Y) > Reach + B.HalfLong())
		{
			continue;
		}
		for (int Side = 0; Side < 2; ++Side)
		{
			if (!B.Shape.bOpen[Side])
			{
				continue;
			}
			for (int Index = 0; Index < B.Places(); ++Index)
			{
				const FPlace P = PlaceOn(B, Side, Index);
				const float DX = P.Spot.X - At.X;
				const float DY = P.Spot.Y - At.Y;
				const float Far = std::hypot(DX, DY);
				if (Far > Reach || (Way && DX * Way->X + DY * Way->Y < 0.2f * Far))
				{
					continue;
				}
				const float Cost = Way ? Far : Rng.Next();
				if ((bFound && Cost >= Best) || !MayTake(P))
				{
					continue;
				}
				// Nobody sits back to back on a seat made for one side at a time.
				if (B.Shape.bOpen[1 - Side] && !IsFree(PlaceOn(B, 1 - Side, Index)))
				{
					continue;
				}
				bFound = true;
				Best = Cost;
				Out = P;
			}
		}
	}
	return bFound;
}

inline float Smooth(float Part) { return Part * Part * (3.f - 2.f * Part); }

/** How far he is on his way to the seat: his hips back and down, a part of the way each, and how far he leans forward. */
struct FHips
{
	float Back = 0.f;
	float Down = 0.f;
	float Lean = 0.f;
};

inline FHips HipsAt(float Part)
{
	// Down a little before back, his weight forward over his feet; then he straightens up and leans back a little.
	FHips H;
	H.Down = Smooth(Part);
	H.Back = Smooth(std::pow(Part, 1.15f));
	H.Lean = 32.f * std::sin(3.14159265f * std::pow(Part, 0.9f)) - 6.f * Smooth(Part);
	return H;
}

/** How somebody sits, on top of HipsAt: nobody keeps the same pose for a minute. Degrees, centimetres. */
struct FRest
{
	/** Bent forward from the hips (- = against the back), and to his right. */
	float Lean = 0.f;
	float Aside = 0.f;
	/** Where he looks, to his right. */
	float Look = 0.f;
	/** 1: his forearms are on his thighs, 0: his hands are. */
	float Forearms = 0.f;
	/** Each foot, the left one first: ahead of where it was put, further out, and off the ground while it moves. */
	float Ahead[2] = {0.f, 0.f};
	float Out[2] = {0.f, 0.f};
	float Lift[2] = {0.f, 0.f};
};

inline FRest Mix(const FRest& A, const FRest& B, float Part)
{
	const auto Of = [Part](float X, float Y) { return X + (Y - X) * Part; };
	FRest R;
	R.Lean = Of(A.Lean, B.Lean);
	R.Aside = Of(A.Aside, B.Aside);
	R.Look = Of(A.Look, B.Look);
	R.Forearms = Of(A.Forearms, B.Forearms);
	for (int Side = 0; Side < 2; ++Side)
	{
		R.Ahead[Side] = Of(A.Ahead[Side], B.Ahead[Side]);
		R.Out[Side] = Of(A.Out[Side], B.Out[Side]);
		R.Lift[Side] = Of(A.Lift[Side], B.Lift[Side]);
	}
	return R;
}

/** The ways to sit: upright, leaning on his knees, against the back, a leg out, his feet under the seat. */
constexpr int Ways = 5;

inline FRest RestOf(int Way, float Draw, float Other)
{
	FRest R;
	// Which leg, which side: drawn too.
	const int Leg = Other < 0.5f ? 0 : 1;
	const float Hand = Leg == 0 ? -1.f : 1.f;
	R.Look = (Draw - 0.5f) * 56.f;
	switch (Way)
	{
	case 1:
		R.Lean = 24.f + 8.f * Draw;
		R.Forearms = 1.f;
		R.Look *= 0.6f;
		R.Ahead[Leg] = -5.f;
		R.Out[0] = R.Out[1] = 4.f;
		break;
	case 2:
		R.Lean = -5.f - 4.f * Draw;
		R.Ahead[0] = 9.f + 5.f * Draw;
		R.Ahead[1] = 13.f - 5.f * Draw;
		break;
	case 3:
		R.Lean = -3.f;
		R.Aside = 2.5f * Hand;
		R.Ahead[Leg] = 17.f + 6.f * Draw;
		R.Ahead[1 - Leg] = -6.f;
		R.Out[Leg] = 3.f;
		break;
	case 4:
		R.Lean = 5.f + 4.f * Draw;
		R.Aside = -2.f * Hand;
		R.Ahead[0] = R.Ahead[1] = -8.f;
		R.Out[0] = R.Out[1] = -4.f;
		break;
	default:
		R.Lean = 2.f * Draw;
		R.Aside = 1.5f * Hand;
		R.Ahead[Leg] = 5.f;
		break;
	}
	return R;
}

/**
 * Somebody who sits there: every 9 to 16 s he sits another way, and he looks elsewhere in between; he breathes and sways a
 * little all the time. Everything is his own (a number between 0 and 1), so that no two on a bench do it together.
 */
class FSettling
{
public:
	void Begin(float Own)
	{
		Draws = GTPWalk::FRng(static_cast<unsigned int>(1.f + 65521.f * std::min(1.f, std::max(0.f, Own))));
		Draws.Next();
		Way = static_cast<int>(Draws.Next() * static_cast<float>(Ways)) % Ways;
		To = From = RestOf(Way, Draws.Next(), Draws.Next());
		Time = 40.f * Draws.Next();
		Changed = LookTurned = ChangeSeconds;
		LookFrom = LookTo = To.Look;
		// He has sat that way for a while already.
		NextWay = Draws.Range(3.f, LongestWay);
		NextLook = Draws.Range(1.f, LongestLook);
	}
	void Advance(float Dt)
	{
		Time += Dt;
		Changed = std::min(ChangeSeconds, Changed + Dt);
		LookTurned = std::min(LookSeconds, LookTurned + Dt);
		NextWay -= Dt;
		NextLook -= Dt;
		if (NextWay <= 0.f && Changed >= ChangeSeconds)
		{
			From = To;
			Way = (Way + 1 + static_cast<int>(Draws.Next() * static_cast<float>(Ways - 1)) % (Ways - 1)) % Ways;
			To = RestOf(Way, Draws.Next(), Draws.Next());
			Changed = 0.f;
			NextWay = Draws.Range(ShortestWay, LongestWay);
		}
		if (NextLook <= 0.f && LookTurned >= LookSeconds)
		{
			LookFrom = LookTo;
			LookTo = To.Look * 0.4f + (Draws.Next() - 0.5f) * 60.f;
			LookTurned = 0.f;
			NextLook = Draws.Range(ShortestLook, LongestLook);
		}
	}
	/** Part: how much he has sat down (FSitting); he takes his pose at the end of it, and leaves it before he gets up. */
	FRest Get(float Part) const
	{
		const float On = Smooth(Changed / ChangeSeconds);
		FRest R = Mix(From, To, On);
		R.Look = LookFrom + (LookTo - LookFrom) * Smooth(LookTurned / LookSeconds);
		for (int Side = 0; Side < 2; ++Side)
		{
			// A foot that goes elsewhere leaves the ground.
			const float Far = std::hypot(To.Ahead[Side] - From.Ahead[Side], To.Out[Side] - From.Out[Side]);
			R.Lift[Side] = std::min(4.f, Far * 0.3f) * std::sin(3.14159265f * On);
		}
		R.Lean += 0.7f * std::sin(1.45f * Time) + 0.6f * std::sin(0.31f * Time);
		R.Aside += 0.8f * std::sin(0.23f * Time + 1.f);
		return Mix(FRest(), R, Smooth(std::min(1.f, std::max(0.f, (Part - 0.6f) / 0.4f))));
	}
	int GetWay() const { return Way; }

private:
	static constexpr float ChangeSeconds = 1.6f;
	static constexpr float LookSeconds = 1.2f;
	static constexpr float ShortestWay = 9.f;
	static constexpr float LongestWay = 16.f;
	static constexpr float ShortestLook = 3.f;
	static constexpr float LongestLook = 8.f;

	GTPWalk::FRng Draws;
	FRest From;
	FRest To;
	int Way = 0;
	float Time = 0.f;
	float Changed = ChangeSeconds;
	float LookTurned = LookSeconds;
	float LookFrom = 0.f;
	float LookTo = 0.f;
	float NextWay = 0.f;
	float NextLook = 0.f;
};

/** How far ahead an ankle may be: his leg (Long) reaches it on the ground, and his knee stays bent. All counted from his ankles before he sat. */
inline float AnkleAhead(float Wanted, float HipAhead, float HipUp, float Out, float Long)
{
	const float Reach = 0.95f * Long;
	return std::min(Wanted, HipAhead + std::sqrt(std::max(0.f, Reach * Reach - HipUp * HipUp - Out * Out)));
}

/** Somebody who sits down and gets up. */
class FSitting
{
public:
	/** Own: a number between 0 and 1 that is the person's; below zero he sits still. */
	void Ask(bool bSits, float Back, float Height, bool bHurry, float Own = -1.f)
	{
		if (bSits && !bWanted && Own >= 0.f)
		{
			Settling.Begin(Own);
		}
		bLives = Own >= 0.f;
		bWanted = bSits;
		bQuick = bHurry;
		if (bSits)
		{
			HowFar = Back;
			HowHigh = Height;
		}
		if (bFresh)
		{
			// The body has just been given to somebody who sits there already.
			Part = bSits ? 1.f : 0.f;
			bFresh = false;
		}
	}
	void Advance(float Dt)
	{
		Part = bWanted ? std::min(1.f, Part + Dt / DownSeconds) : std::max(0.f, Part - Dt / (bQuick ? HurrySeconds : UpSeconds));
		if (Part > 0.f && bLives)
		{
			Settling.Advance(Dt);
		}
	}
	int GetWay() const { return Settling.GetWay(); }
	FRest GetRest() const { return bLives ? Settling.Get(Part) : FRest(); }
	bool IsAnything() const { return Part > 0.f; }
	bool IsWanted() const { return bWanted; }
	float GetPart() const { return Part; }
	float GetBack() const { return HowFar; }
	float GetHeight() const { return HowHigh; }
	void Forget() { *this = FSitting(); }

private:
	bool bWanted = false;
	bool bQuick = false;
	bool bFresh = true;
	bool bLives = false;
	FSettling Settling;
	float Part = 0.f;
	float HowFar = 50.f;
	float HowHigh = 45.f;
};
} // namespace GTPSeat
