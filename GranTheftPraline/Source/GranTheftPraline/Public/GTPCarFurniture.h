#pragma once

// A car against street furniture that gives way (benches, bins, signs, planters): when it is touched, how it leaves and
// what the car feels. No engine types: checked outside Unreal by tools/vehicles/furniture_test.
//
// Seen on 24 December on place Bellecour: at 32 to 35 km/h a car stopped dead against a bench that stayed up; at 30 km/h it
// knocked one over, climbed on it and stood almost upright against a lamp. The bench was looked for by the middle of its
// foot: met by its end, the middle is up to 90 cm beside the car. And once down it was a solid wedge under the wheels.
// Now its outline is met by the car's, and once down it touches no car: the car shoves it, ahead and aside, by rule.
//
// Seen from above, in cm and cm/s; X and Y as in Unreal (Y to the right of X). Heights are the caller's.

#include <algorithm>
#include <cmath>
#include <initializer_list>

namespace GTPCarFurniture
{
struct FVec
{
	float X = 0.f;
	float Y = 0.f;
};

inline FVec operator+(const FVec& A, const FVec& B) { return {A.X + B.X, A.Y + B.Y}; }
inline FVec operator-(const FVec& A, const FVec& B) { return {A.X - B.X, A.Y - B.Y}; }
inline FVec operator*(const FVec& A, float S) { return {A.X * S, A.Y * S}; }
inline float Dot(const FVec& A, const FVec& B) { return A.X * B.X + A.Y * B.Y; }
/** To the right of A. */
inline FVec RightOf(const FVec& A) { return {-A.Y, A.X}; }

/** An outline seen from above: its middle, the way of its length (unit), half its length and half its width. */
struct FOutline
{
	FVec At;
	FVec Along{1.f, 0.f};
	float HalfLength = 0.f;
	float HalfWidth = 0.f;
};

struct FSettings
{
	/** Furniture is let go this long before the car is on it: two looks and a slow frame (s). */
	float LeadSeconds = 0.1f;
	/** And this much round the car (cm). */
	float RoomCm = 6.f;
	/** Higher than this it is a post for a car: a lamp, a sign, a parasol. Its arms and panels are above the roof. */
	float PostAboveCm = 200.f;
	float PostHalfCm = 15.f;
	/** It leaves faster than the car by this much, and to the side it stands on, at this share of the car's speed. */
	float AheadShare = 1.12f;
	float AsideShare = 0.35f;
	float UpShare = 0.12f;
	/** Turned round by a blow on its end (rad/s). */
	float SpinMost = 3.f;
	/** The car never loses more than this share of its speed to one thing. */
	float LossMost = 0.25f;
};

/** Outline of a thing whose box goes HalfX, HalfY round its middle; HeightCm tall. */
inline FOutline OutlineOf(const FVec& Middle, const FVec& Foot, const FVec& AlongX, float HalfX, float HalfY, float HeightCm, const FSettings& S)
{
	if (HeightCm > S.PostAboveCm)
	{
		return {Foot, AlongX, S.PostHalfCm, S.PostHalfCm};
	}
	return {Middle, AlongX, HalfX, HalfY};
}

inline float ReachAlong(const FOutline& O, const FVec& Axis)
{
	return O.HalfLength * std::fabs(Dot(O.Along, Axis)) + O.HalfWidth * std::fabs(Dot(RightOf(O.Along), Axis));
}

/** How far into the move (0 to 1) the car, Grow wider all round, first touches the thing; below 0: it does not. */
inline float Touches(const FOutline& Car, const FVec& Move, const FOutline& Thing, float Grow)
{
	float In = 0.f;
	float Out = 1.f;
	const FVec Between = Thing.At - Car.At;
	for (const FVec& Axis : {Car.Along, RightOf(Car.Along), Thing.Along, RightOf(Thing.Along)})
	{
		const float Reach = ReachAlong(Car, Axis) + ReachAlong(Thing, Axis) + Grow;
		const float Apart = Dot(Between, Axis);
		const float Speed = Dot(Move, Axis);
		if (std::fabs(Speed) < 1e-4f)
		{
			if (std::fabs(Apart) > Reach)
			{
				return -1.f;
			}
			continue;
		}
		const float A = (Apart - Reach) / Speed;
		const float B = (Apart + Reach) / Speed;
		In = std::max(In, std::min(A, B));
		Out = std::min(Out, std::max(A, B));
		if (In > Out)
		{
			return -1.f;
		}
	}
	return In;
}

/** How long ahead the car is looked for (s): never less than two frames and one look. */
inline float Lead(float LookEverySeconds, float FrameSeconds, const FSettings& S)
{
	return std::max(S.LeadSeconds, LookEverySeconds + 2.f * std::min(0.1f, FrameSeconds));
}

struct FShove
{
	/** What the thing's speed becomes, on the ground and up; its turn seen from above (rad/s, positive: X towards Y). */
	FVec Speed;
	float Up = 0.f;
	float Spin = 0.f;
	/** Speed the car loses (cm/s). */
	float CarLoss = 0.f;
};

inline float SideOf(const FOutline& Car, const FVec& CarSpeed, const FOutline& Thing)
{
	const float Speed = std::sqrt(Dot(CarSpeed, CarSpeed));
	return Speed > 1.f ? Dot(Thing.At - Car.At, RightOf(CarSpeed)) / Speed : 0.f;
}

/**
 * The car at CarSpeed meets a thing that moves at ThingSpeed (0: still standing). Called at the first blow, then as long as
 * the car would run into what it has knocked over.
 */
inline FShove Shove(const FOutline& Car, const FVec& CarSpeed, float CarKg, const FOutline& Thing, const FVec& ThingSpeed, float ThingKg, bool bFirst, const FSettings& S)
{
	FShove R;
	R.Speed = ThingSpeed;
	const float Speed = std::sqrt(Dot(CarSpeed, CarSpeed));
	if (Speed < 1.f)
	{
		return R;
	}
	const FVec Ahead = CarSpeed * (1.f / Speed);
	const FVec Right = RightOf(Ahead);
	const float Side = SideOf(Car, CarSpeed, Thing);
	const float Way = Side >= 0.f ? 1.f : -1.f;
	const float WasAhead = Dot(ThingSpeed, Ahead);
	const float WasAside = Dot(ThingSpeed, Right) * Way;
	const float NowAhead = std::max(WasAhead, Speed * S.AheadShare);
	const float NowAside = std::max(WasAside, Speed * S.AsideShare);
	R.Speed = Ahead * NowAhead + Right * (Way * NowAside);
	R.Up = bFirst ? Speed * S.UpShare : 0.f;
	R.Spin = bFirst ? S.SpinMost * std::clamp(Side / 100.f, -1.f, 1.f) : 0.f;
	const float Given = std::max(0.f, NowAhead - WasAhead) * ThingKg / std::max(1.f, CarKg);
	R.CarLoss = std::min(Given, S.LossMost * Speed);
	return R;
}
} // namespace GTPCarFurniture
