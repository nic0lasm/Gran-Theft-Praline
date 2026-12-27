#pragma once

// What somebody on foot does with a key held against something: checked outside Unreal by tools/vehicles/foot_block_test.
//
// Filmed on 24 December: the hero runs head-on into a bench and goes on running on the spot for sixteen seconds, moving
// along it at 10 cm/s. The legs follow what the key asks, not what the body does. Here what is asked is changed before the
// movement reads it, from what lies ahead: he goes round what is small, slows down and stops against a wall, and goes
// along it at the pace the wall leaves him. Legs and speed then say the same thing.
//
// Lengths in cm, on the ground (X, Y). No engine types.

#include <algorithm>
#include <cmath>

namespace GTPFootBlock
{
struct FFlat
{
	float X = 0.f;
	float Y = 0.f;
};

inline FFlat operator+(const FFlat& A, const FFlat& B) { return {A.X + B.X, A.Y + B.Y}; }
inline FFlat operator*(const FFlat& A, float S) { return {A.X * S, A.Y * S}; }
inline float Dot(const FFlat& A, const FFlat& B) { return A.X * B.X + A.Y * B.Y; }
inline float Length(const FFlat& A) { return std::sqrt(Dot(A, A)); }
inline FFlat Unit(const FFlat& A)
{
	const float L = Length(A);
	return L > 1e-4f ? A * (1.f / L) : FFlat{};
}

struct FSettings
{
	/** He slows down in front of a wall as if braking this hard (cm/s2). */
	float Brake = 1200.f;
	/** Closer than this he touches it. */
	float TouchCm = 4.f;
	/** Pushing within StopDeg of straight at a wall he stops; he leaves again beyond GoDeg. */
	float StopDeg = 12.f;
	float GoDeg = 17.f;
	/** He goes round what ends within this much to one side: something low (a bench), something high (a post, a wall's edge). */
	float RoundLowCm = 160.f;
	float RoundHighCm = 50.f;
	/** Under this speed (cm/s) for HeldSeconds with the key held, something holds him, whether it was seen or not. */
	float HeldSpeed = 60.f;
	float HeldSeconds = 0.15f;
	/** Going along or round something without moving (a corner of two walls): he gives up after this long. */
	float CornerSeconds = 0.3f;
	/** Then, or held by something that no look finds, he stops and tries again every EverySeconds: the latter for TrySeconds, at this share of his pace. */
	float UnseenShare = 0.25f;
	float TrySeconds = 0.3f;
	float EverySeconds = 1.5f;
};

/** What lies on the way the key asks for. */
struct FSeen
{
	bool bHit = false;
	/** Room left before it, and the way it faces (unit, towards him). */
	float GapCm = 0.f;
	FFlat Facing;
	/** Its top is under his chest. */
	bool bLow = false;
	/** How far to the left and to the right of the asked way the road is free again; below 0: not found. */
	float LeftCm = -1.f;
	float RightCm = -1.f;
};

enum class EDoes : int
{
	Free = 0,
	Round = 1,
	Along = 2,
	Stop = 3,
	Unseen = 4
};

struct FState
{
	bool bStopped = false;
	/** The side he goes round by: -1 left, 1 right, 0 none. */
	int Side = 0;
	float SlowFor = 0.f;
	/** Going along or round something without moving, for this long; and then: he has given up, for this long. */
	float StuckFor = 0.f;
	float GivenUpFor = -1.f;
	EDoes Last = EDoes::Free;
	/** The way asked for when he was last seen moving. */
	FFlat LastWish;
};

/** How far ahead to look (cm) at this speed (cm/s): the room to stop in, and a little more. */
inline float LookCm(float Speed, const FSettings& S)
{
	return 20.f + Speed * Speed / (2.f * S.Brake);
}

/** Something holds him: asked to move, he does not. Speed: his real one (cm/s). */
inline bool IsHeld(const FState& State, const FSettings& S)
{
	return State.SlowFor >= S.HeldSeconds;
}

/** Once a frame, before the look: Wish is the key's direction and strength (0 to 1). */
inline void Watch(FState& State, const FFlat& Wish, float Speed, float Dt, const FSettings& S)
{
	const float Strength = Length(Wish);
	if (Strength < 0.05f)
	{
		State = FState();
		return;
	}
	const FFlat Way = Unit(Wish);
	// Another way asked for: what held him on the last one says nothing any more.
	if (State.SlowFor > 0.f && Dot(Way, State.LastWish) < 0.94f)
	{
		State = FState();
	}
	State.SlowFor = Speed < std::min(S.HeldSpeed, Strength * 200.f) ? State.SlowFor + Dt : 0.f;
	if (State.SlowFor <= Dt)
	{
		State.LastWish = Way;
	}
	State.StuckFor = State.SlowFor > 0.f && (State.Last == EDoes::Along || State.Last == EDoes::Round) ? State.StuckFor + Dt : 0.f;
	if (State.GivenUpFor >= 0.f)
	{
		State.GivenUpFor = State.GivenUpFor + Dt < S.EverySeconds ? State.GivenUpFor + Dt : -1.f;
	}
	else if (State.StuckFor >= S.CornerSeconds)
	{
		State.GivenUpFor = 0.f;
	}
}

/**
 * What the movement is asked for instead of Wish. MaxSpeed: his top speed now (cm/s). bMayGoRound: false while he aims or
 * fights: he then goes where he is told and nowhere else.
 */
inline FFlat Decide(FState& State, const FFlat& Wish, const FSeen& Seen, float MaxSpeed, bool bMayGoRound, const FSettings& S, EDoes& OutDoes)
{
	OutDoes = EDoes::Free;
	const float Strength = std::min(1.f, Length(Wish));
	const FFlat Way = Unit(Wish);
	const float Into = -Dot(Way, Seen.Facing);
	if (Strength < 0.05f || (Seen.bHit && Into < 0.08f))
	{
		State.bStopped = false;
		State.Side = 0;
		return Wish;
	}
	if (!Seen.bHit)
	{
		State.bStopped = false;
		State.Side = 0;
		if (IsHeld(State, S))
		{
			OutDoes = EDoes::Unseen;
			return std::fmod(State.SlowFor, S.EverySeconds) < S.TrySeconds ? Way * (Strength * S.UnseenShare) : FFlat{};
		}
		return Wish;
	}
	const bool bTouches = Seen.GapCm <= S.TouchCm || IsHeld(State, S);
	const float Gap = bTouches ? 0.f : Seen.GapCm - S.TouchCm;
	// To his right along the obstacle, as he faces it.
	const FFlat Right{Seen.Facing.Y, -Seen.Facing.X};
	const float Aside = Dot(Way, Right);

	if (State.GivenUpFor >= 0.f)
	{
		State.Side = 0;
		OutDoes = EDoes::Stop;
		return FFlat{};
	}

	// Round it, by the shorter side, or the one he already leans to; then no change of mind.
	const float Most = Seen.bLow ? S.RoundLowCm : S.RoundHighCm;
	const bool bLeft = bMayGoRound && Seen.LeftCm >= 0.f && Seen.LeftCm <= Most;
	const bool bRight = bMayGoRound && Seen.RightCm >= 0.f && Seen.RightCm <= Most;
	if ((State.Side < 0 && !bLeft) || (State.Side > 0 && !bRight))
	{
		State.Side = 0;
	}
	if (State.Side == 0 && (bLeft || bRight))
	{
		const float Lean = 80.f * Aside;
		State.Side = bLeft && (!bRight || Seen.LeftCm + Lean < Seen.RightCm - Lean) ? -1 : 1;
	}
	if (State.Side != 0)
	{
		State.bStopped = false;
		OutDoes = EDoes::Round;
		const float Late = 1.f - std::clamp(Gap / 60.f, 0.f, 1.f);
		const FFlat Along = Right * static_cast<float>(State.Side);
		// Straight on while there is room, along it once there: never away from the way asked for by more than a right angle.
		return Unit(Way * (1.f - Late) + Along * Late) * Strength;
	}

	const float Deg = std::asin(std::clamp(std::fabs(Aside), 0.f, 1.f)) * 57.29578f;
	const bool bStraight = Deg < (State.bStopped ? S.GoDeg : S.StopDeg);
	if (bStraight && bTouches)
	{
		State.bStopped = true;
		OutDoes = EDoes::Stop;
		return FFlat{};
	}
	State.bStopped = false;
	// Into the wall no faster than he can stop; along it, what the wall leaves of his pace.
	const float Allowed = std::sqrt(2.f * S.Brake * Gap);
	const float Inwards = std::min(Strength * Into, MaxSpeed > 1.f ? Allowed / MaxSpeed : 0.f);
	const FFlat Asked = Seen.Facing * -Inwards + Right * (Strength * Aside);
	OutDoes = Inwards < Strength * Into - 0.01f || bTouches ? EDoes::Along : EDoes::Free;
	return Asked;
}

/** Decide, and what was decided kept for the next Watch. */
inline FFlat Answer(FState& State, const FFlat& Wish, const FSeen& Seen, float MaxSpeed, bool bMayGoRound, const FSettings& S, EDoes& OutDoes)
{
	const FFlat Asked = Decide(State, Wish, Seen, MaxSpeed, bMayGoRound, S, OutDoes);
	State.Last = OutDoes;
	return Asked;
}
} // namespace GTPFootBlock
