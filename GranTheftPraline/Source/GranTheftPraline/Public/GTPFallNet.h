#pragma once

// Who falls out of the city is brought back (docs/gameplay/feel.md): what is a fall and what is only a low place, and the
// last safe places. No engine types: run outside Unreal by tools/vehicles/shut_in_test/fall_net_test.cpp. Units: cm, seconds.
//
// Under the streets there is nothing, or a surface nobody was meant to see: a hole between two pieces of ground, a car
// thrown through the road, and he falls for good or stands under the city. In the rivers the ground is flat, 5.8 m under
// the quays, with no way up. The true low places are left alone, however low: whoever walked or drove there never fell,
// and who jumps off a quay onto the bank under it lands on ground beside the street, not under it.
//
//   airborne, DropCm under the last safe place:
//     no ground under him ------------------------------------> fallen
//     the street goes over his head where he went down --------> fallen: he went through it
//     it goes on all round, and no wall beside him under it ----> fallen: a hole in it (a stairwell has walls)
//     more than LongSeconds of it, far under the street --------> fallen
//   in the river, or landed on its flat ground -----------------> fallen, after a moment in the water

#include <cmath>

namespace GTPFallNet
{
struct FSettings
{
	/** This far under the last safe place a drop is looked at: more than a wall, a bench or stairs taken in one jump. */
	float DropCm = 150.f;
	/** The looks round where he went down: how many of the eight find the street, how many a wall under it. */
	int RoundLeast = 6;
	int WallsMost = 3;
	float LongSeconds = 2.5f;
	/** Under the street by this much: it is not a street he fell to from a roof. */
	float UnderStreetCm = 300.f;
	/** Landed this far under the last safe place on ground at the river's level: he is in the river. */
	float RiverDropCm = 300.f;
	float RiverAboveCm = 45.f;
	/** In the water for so long before the picture goes black. */
	float SwimSeconds = 0.7f;
	float FadeSeconds = 0.25f;
	/** Black for so long after he is put back: the car settles on its wheels. */
	float BlackSeconds = 0.6f;
	/** A safe place is kept every StepCm of his way. */
	float StepCm = 150.f;
	/** He is put back this far at least from where he went down: on foot, at the wheel. */
	float AwayFootCm = 250.f;
	float AwayCarCm = 700.f;
	/** Fallen again within AgainSeconds: the place is no good, OlderBy places more are passed over. */
	float AgainSeconds = 10.f;
	int OlderBy = 4;
};

enum class EFall
{
	None,
	NoGround,
	ThroughStreet,
	Hole,
	TooLong,
	River
};

inline const char* FallName(EFall Fall)
{
	static const char* const Names[] = {"nothing", "no ground under it", "through the street", "through a hole in the street", "a long fall under the street", "in the river"};
	return Names[static_cast<int>(Fall)];
}

struct FSeen
{
	bool bAirborne = false;
	/** How far its feet or wheels are under the last safe place, and how long it has been in the air. */
	float Drop = 0.f;
	float Airborne = 0.f;
	/** In one of the map's boxes of water. */
	bool bInWater = false;
	/** Standing, after a fall, on ground at the river's level. */
	bool bAtRiverLevel = false;
	/** Looked at once DropCm is reached: ground under it; the street at the height of the last safe place, over the point
	 *  where it went down (bOverhead) and 2 m round that point (Round, of eight); the walls there under the street, of eight. */
	bool bGroundBelow = true;
	bool bOverhead = false;
	int Round = 0;
	int Walls = 0;
	/** How far it is under the nearest lane. */
	float UnderStreet = 0.f;
};

inline EFall Judge(const FSeen& Seen, const FSettings& S)
{
	if (Seen.bInWater || (!Seen.bAirborne && Seen.bAtRiverLevel && Seen.Drop >= S.RiverDropCm))
	{
		return EFall::River;
	}
	if (!Seen.bAirborne || Seen.Drop < S.DropCm)
	{
		return EFall::None;
	}
	if (!Seen.bGroundBelow)
	{
		return EFall::NoGround;
	}
	if (Seen.bOverhead)
	{
		return EFall::ThroughStreet;
	}
	if (Seen.Round >= S.RoundLeast && Seen.Walls <= S.WallsMost)
	{
		return EFall::Hole;
	}
	return Seen.Airborne >= S.LongSeconds && Seen.UnderStreet >= S.UnderStreetCm ? EFall::TooLong : EFall::None;
}

struct FPlace
{
	double X = 0.0;
	double Y = 0.0;
	double Z = 0.0;
	/** Heading (degrees); at the wheel or on foot. */
	float Yaw = 0.f;
	bool bCar = false;
};

inline double Apart2D(const FPlace& A, const FPlace& B)
{
	return std::sqrt((A.X - B.X) * (A.X - B.X) + (A.Y - B.Y) * (A.Y - B.Y));
}

/** The last safe places, the newest first. */
struct FTrail
{
	static constexpr int Most = 32;
	FPlace Places[Most];
	int Head = 0;
	int Count = 0;

	const FPlace& Back(int Index) const { return Places[(Head - 1 - Index + 2 * Most) % Most]; }
	void Clear()
	{
		Head = 0;
		Count = 0;
	}
	/** Kept when it is a step from the last one, or when he has changed from his feet to a car or back. */
	bool Keep(const FPlace& Here, const FSettings& S)
	{
		if (Count > 0 && Back(0).bCar == Here.bCar && Apart2D(Here, Back(0)) + std::fabs(Here.Z - Back(0).Z) < static_cast<double>(S.StepCm))
		{
			return false;
		}
		Places[Head] = Here;
		Head = (Head + 1) % Most;
		Count = Count < Most ? Count + 1 : Most;
		return true;
	}
	/**
	 * The next place to try from index From on: far enough from where he went down, and for a car one a car stood at.
	 * -1: none. Skip: this many good ones are passed over (he fell again from the last ones).
	 */
	int Next(int From, int Skip, const FPlace& Fell, const FSettings& S) const
	{
		for (int Index = From; Index < Count; ++Index)
		{
			if ((Fell.bCar && !Back(Index).bCar) || Apart2D(Back(Index), Fell) < static_cast<double>(Fell.bCar ? S.AwayCarCm : S.AwayFootCm))
			{
				continue;
			}
			if (Skip-- <= 0)
			{
				return Index;
			}
		}
		return -1;
	}
};

/** What is done with somebody else, or a car nobody drives, looked at now and then. */
struct FOther
{
	bool bGroundBelow = true;
	/** The nearest lanes (12 m) are all this much over it, and a surface lies between. Negative: there is one at its height. */
	float UnderLanes = -1.f;
	bool bSurfaceOver = false;
	/** So for how many looks in a row. */
	int Looks = 0;
};

/** It is out of the city: taken away, or put back when it is the player's last car. */
inline bool IsGone(FOther& Other, const FSettings& S)
{
	const bool bNow = !Other.bGroundBelow || (Other.UnderLanes >= S.UnderStreetCm && Other.bSurfaceOver);
	Other.Looks = bNow ? Other.Looks + 1 : 0;
	return Other.Looks >= 2;
}

/** How long it takes from the first step into nothing to the picture coming back, for a fall of DropCm seen there. */
inline float SecondsToReturn(const FSettings& S, float GravityCmS2 = 980.f)
{
	return std::sqrt(2.f * S.DropCm / GravityCmS2) + S.FadeSeconds + S.BlackSeconds;
}
} // namespace GTPFallNet
