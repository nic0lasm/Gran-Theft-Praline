#pragma once

// The player on foot inside a wall, or shut in by walls alone (docs/gameplay/feel.md): where he last stood free, and
// when he is put back there. No engine types: run outside Unreal by tools/vehicles/shut_in_test.
//
// Three times a building let the player in and kept him, the picture black: 18 s (gate 86), 47 s (gate 101), 22 s on
// 2026-12-23, rue de la Republique. Each time the building was looked for and mended. This is for the next one.
//
//   his middle went through a wall between two frames -----> put back at once: the wall is a wall again
//   a wall stands in his middle for InsideAfter s ---------> put back
//   he pushes and walls leave no way free for ShutAfter s -> put back
//   he pushed most ways round, and got nowhere ------------> put back, whatever the look round him says
//
// Put back: at the last place where he stood free, a step or two behind him. Units: cm, seconds.

#include <cmath>

namespace GTPWallTrail
{
struct FSettings
{
	/** A place is kept every StepCm of his way. */
	float StepCm = 50.f;
	/** Further than this in one frame he did not walk: got out of a car, sent somewhere. His trail starts again. */
	float JumpCm = 300.f;
	float InsideAfter = 0.75f;
	/** Longer than the cars are given to make room and to let him through (GTPShutIn::FSettings). */
	float ShutAfter = 3.f;
	/** Pushed this long in this many of the four quarters round him, all from the same place. */
	float QuarterSeconds = 0.4f;
	int Quarters = 3;
	float AroundAfter = 3.5f;
	/** This far from the place he pushes from, he is getting somewhere. */
	float MovedCm = 30.f;
	/** Put back again before he went this far: the place was no good, an older one is taken. */
	float FreedCm = 300.f;
};

struct FPlace
{
	double X = 0.0;
	double Y = 0.0;
	double Z = 0.0;
};

inline double Apart(const FPlace& A, const FPlace& B)
{
	return std::sqrt((A.X - B.X) * (A.X - B.X) + (A.Y - B.Y) * (A.Y - B.Y) + (A.Z - B.Z) * (A.Z - B.Z));
}

enum class EWhy
{
	None,
	WentThrough,
	Inside,
	ShutIn,
	PushedRound
};

inline const char* WhyName(EWhy Why)
{
	static const char* const Names[] = {"nothing", "he went through a wall", "a wall stands in his middle", "walls leave him no way out", "he pushed round him and got nowhere"};
	return Names[static_cast<int>(Why)];
}

/** The places where he stood free, the last ones. */
struct FTrail
{
	static constexpr int Most = 24;
	FPlace Places[Most];
	int Head = 0;
	int Count = 0;

	void Clear()
	{
		Head = 0;
		Count = 0;
	}
	/** Is this place far enough from the last one kept to be looked at, and kept if he stands free there? */
	bool Wants(const FPlace& Here, const FSettings& S) const { return Count == 0 || Apart(Here, Back(0)) >= static_cast<double>(S.StepCm); }
	void Keep(const FPlace& Here)
	{
		Places[Head] = Here;
		Head = (Head + 1) % Most;
		Count = Count < Most ? Count + 1 : Most;
	}
	/** The Index last places forgotten: he was put back before them. */
	void Drop(int Index)
	{
		Index = Index < Count ? Index : Count;
		Head = (Head - Index + Most) % Most;
		Count -= Index;
	}
	/** The place kept Index places ago (0: the last one). */
	const FPlace& Back(int Index) const { return Places[(Head - 1 - Index + 2 * Most) % Most]; }
};

struct FState
{
	/** Where he pushes from, for how long and which ways. */
	FPlace From;
	bool bKnown = false;
	float Pushed = 0.f;
	float Quarter[4] = {};
	float Inside = 0.f;
	/** Where he was put back last, and how many times without getting away from there. */
	FPlace PutAt;
	int PutTimes = 0;

	/** He is somewhere else, not by his own feet. */
	void Moved()
	{
		bKnown = false;
		Inside = 0.f;
	}
};

struct FSeen
{
	/** A wall between where he was a frame ago and here. */
	bool bThrough = false;
	/** A wall in his middle. */
	bool bInside = false;
	/** The last look round him found no way out, and no car he is about to be let through. */
	bool bShutByWalls = false;
	/** The way he pushes (any length, 0: he does not). */
	float PushX = 0.f;
	float PushY = 0.f;
};

/** One frame. Not None: put him back (PassOver() says how far back). */
inline EWhy Step(FState& State, const FPlace& Here, const FSeen& Seen, float Dt, const FSettings& S)
{
	if (State.PutTimes > 0 && Apart(Here, State.PutAt) > static_cast<double>(S.FreedCm))
	{
		State.PutTimes = 0;
	}
	if (!State.bKnown || Apart(Here, State.From) > static_cast<double>(S.MovedCm))
	{
		State.From = Here;
		State.bKnown = true;
		State.Pushed = 0.f;
		for (float& Seconds : State.Quarter)
		{
			Seconds = 0.f;
		}
	}
	State.Inside = Seen.bInside ? State.Inside + Dt : 0.f;
	if (Seen.PushX * Seen.PushX + Seen.PushY * Seen.PushY > 0.f)
	{
		State.Pushed += Dt;
		const bool bAlongX = std::fabs(Seen.PushX) >= std::fabs(Seen.PushY);
		State.Quarter[bAlongX ? (Seen.PushX > 0.f ? 0 : 1) : (Seen.PushY > 0.f ? 2 : 3)] += Dt;
	}
	int Round = 0;
	for (const float Seconds : State.Quarter)
	{
		Round += Seconds >= S.QuarterSeconds ? 1 : 0;
	}
	if (Seen.bThrough)
	{
		return EWhy::WentThrough;
	}
	if (State.Inside >= S.InsideAfter)
	{
		return EWhy::Inside;
	}
	if (Seen.bShutByWalls && State.Pushed >= S.ShutAfter)
	{
		return EWhy::ShutIn;
	}
	return Round >= S.Quarters && State.Pushed >= S.AroundAfter ? EWhy::PushedRound : EWhy::None;
}

/**
 * How many of the kept places are passed over before one is looked for: none the first time, and none for a wall he
 * walks into again and again (it only has to stop him); two more each time he was put back and did not get away.
 */
inline int PassOver(const FState& State, EWhy Why)
{
	return Why == EWhy::WentThrough ? 0 : 2 * State.PutTimes;
}

inline void PutBack(FState& State, const FPlace& At, EWhy Why)
{
	State.PutTimes += Why == EWhy::WentThrough ? 0 : 1;
	State.PutAt = At;
	State.Moved();
}
} // namespace GTPWallTrail
