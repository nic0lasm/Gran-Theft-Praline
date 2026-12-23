#pragma once

// The player on foot shut in between cars that stand still (docs/gameplay/feel.md): when to look round him, when to
// ask the cars to make room, when to let him through. No engine types: run outside Unreal by
// tools/vehicles/shut_in_test.
//
// Seen once, 2026-12-23: a van and a car came to a stop with their noses against him, 0 of 8 ways free, and each waited
// for him to go, so neither moved again.
//
//   he pushes and does not get anywhere for LookAfter s --> look round him every LookEvery s
//   no way out --------------------------------------------> the cars are asked to make room, once
//   still no way out after OpenAfter s of pushing --------> the cars that touch him stop blocking him
//   he got MovedCm away -----------------------------------> all over again
//
// Units: cm, seconds.

namespace GTPShutIn
{
struct FSettings
{
	/** Pushing this long without getting anywhere before anything is looked at. */
	float LookAfter = 0.6f;
	float LookEvery = 0.25f;
	/** Pushing this long, still shut in: the cars let him through. Leaves them the time to back off first. */
	float OpenAfter = 2.4f;
	/** This far from where he was stopped, he is moving. */
	float MovedCm = 30.f;
};

enum class EAction
{
	None,
	AskForRoom,
	Open
};

struct FState
{
	float AtX = 0.f;
	float AtY = 0.f;
	/** Seconds of pushing since he is at this place; letting the key go does not count and does not start again. */
	float Pushed = 0.f;
	float LookIn = 0.f;
	bool bKnown = false;
	bool bAsked = false;
	bool bOpened = false;
};

/** One frame. True: look round him now, and give the answer to Answer(). */
inline bool Step(FState& State, float X, float Y, bool bPushing, float Dt, const FSettings& S)
{
	const float Dx = X - State.AtX;
	const float Dy = Y - State.AtY;
	if (!State.bKnown || Dx * Dx + Dy * Dy > S.MovedCm * S.MovedCm)
	{
		State = FState();
		State.AtX = X;
		State.AtY = Y;
		State.bKnown = true;
		return false;
	}
	if (!bPushing)
	{
		return false;
	}
	State.Pushed += Dt;
	State.LookIn -= Dt;
	if (State.Pushed < S.LookAfter || State.LookIn > 0.f || State.bOpened)
	{
		return false;
	}
	State.LookIn = S.LookEvery;
	return true;
}

/** What was seen round him: bShut = no way out, and cars standing still among what shuts him in. */
inline EAction Answer(FState& State, bool bShut, const FSettings& S)
{
	if (!bShut)
	{
		return EAction::None;
	}
	if (State.Pushed >= S.OpenAfter)
	{
		State.bOpened = true;
		return EAction::Open;
	}
	if (!State.bAsked)
	{
		State.bAsked = true;
		return EAction::AskForRoom;
	}
	return EAction::None;
}

/**
 * Which way a car that stands still goes to make room for somebody at AlongCm from its middle, along its length
 * (positive: towards its nose): 1 forwards, -1 backwards, 0 he stands beside it and neither helps.
 */
inline int WayToMakeRoom(float AlongCm, float BesideCm = 120.f)
{
	return AlongCm > BesideCm ? -1 : (AlongCm < -BesideCm ? 1 : 0);
}
} // namespace GTPShutIn
