#pragma once

// How the player's car answers his hands: the front wheels a key or a stick gets at each speed, the help that catches
// a slide, and the help that keeps the car on its wheels. No engine types: checked outside Unreal
// (tools/vehicles/feel_test). The police units, the traffic and the script of the filmed flight do not go through it.
//
// Why (first game played by hand, 22/12, candidate 115): a held key gave the front wheels 20 degrees at 80 km/h where
// the tyres can use 6, with tyres that hold 2.1 g under a centre of mass 71 cm up. The Clio turned over at 99 km/h on
// a flat street, 7 seconds after it was started, and stayed on its roof.
//
// Units: degrees, seconds, km/h, metres. Steering and slip are positive to the right.

#include <cmath>

namespace GTPDriveFeel
{
constexpr float Pi = 3.14159265f;
constexpr float DegPerRad = 180.f / Pi;

struct FSettings
{
	/** Cornering a held key asks for (g). The tyres hold more: the margin is what keeps the car on its line. */
	float CornerG = 1.1f;
	/** Front wheel angle left above that corner (degrees). The engine's tyres give all they have at 2.5 degrees of slip
	 *  (CorneringStiffness): more than this would only make them slide. */
	float SlipMarginDeg = 1.2f;
	/** A key held: time to the whole lock from straight ahead, at a walking pace and from FastKmh on (s). */
	float KeySeconds = 0.32f;
	float KeySecondsFast = 0.42f;
	float FastKmh = 100.f;
	/** Back to straight ahead, or through it to the other side (s). */
	float ReturnSeconds = 0.18f;
	/** A stick is followed this fast (s) and eased around its centre by this power. */
	float StickSeconds = 0.1f;
	float StickPower = 1.6f;
	/** Counter-steering given by the car in a slide: share of the slip past CounterFromDeg, at most CounterMaxDeg. */
	float CounterShare = 0.6f;
	float CounterFromDeg = 5.f;
	float CounterMaxDeg = 16.f;
	/** Handbrake turn: the turn rate the car is brought to with the whole lock (degrees/s), how fast (1/s) and by how much
	 *  at most (degrees/s2). Past DriftFadeFromDeg of slip it asks for less, for none at DriftFadeToDeg: the car swings
	 *  round, it does not spin. */
	float DriftYawDeg = 110.f;
	float DriftYawGain = 4.f;
	float DriftYawMost = 220.f;
	float DriftFadeFromDeg = 30.f;
	float DriftFadeToDeg = 60.f;
	float DriftFromKmh = 20.f;
	/** Sliding without the handbrake: the turn rate is damped (1/s), from the first slip angle on, wholly at the second. */
	float SlideDamping = 5.f;
	float SlideFromDeg = 8.f;
	float SlideFullDeg = 25.f;
	float SlideFromKmh = 15.f;
	/** Roll help: from this lean (degrees), a spring (1/s2) and a damper (1/s); none past RollGiveUpDeg. */
	float RollFromDeg = 7.f;
	float RollSpring = 22.f;
	float RollDamper = 5.f;
	float RollGiveUpDeg = 65.f;
	/** Tyre grip of the car the player steers (friction multipliers, front and rear): lower than the AI's, so the tyres
	 *  slide before the car leans on two wheels. */
	float FrontGrip = 2.f;
	float RearGrip = 2.25f;
	/** Share of the engine torque from a standstill, whole at LaunchFullKmh: the front wheels bite instead of spinning. */
	float LaunchShare = 0.45f;
	float LaunchFullKmh = 25.f;
};

inline float Clamp(float Value, float Low, float High)
{
	return Value < Low ? Low : (Value > High ? High : Value);
}

inline float Sign(float Value)
{
	return Value < 0.f ? -1.f : 1.f;
}

/** Share of the engine torque given at this speed. */
inline float TorqueShare(float SpeedKmh, const FSettings& S)
{
	const float T = Clamp(std::fabs(SpeedKmh) / std::fmax(S.LaunchFullKmh, 1.f), 0.f, 1.f);
	return S.LaunchShare + (1.f - S.LaunchShare) * T;
}

/** The front wheel angle (degrees) that a hand can ask for at this speed: the whole lock when slow, what the tyres use when fast. */
inline float LockDeg(float SpeedKmh, float WheelbaseM, float MaxDeg, const FSettings& S)
{
	const float Speed = std::fabs(SpeedKmh) / 3.6f;
	if (Speed < 1.f)
	{
		return MaxDeg;
	}
	const float Corner = std::atan(WheelbaseM * S.CornerG * 9.81f / (Speed * Speed)) * DegPerRad;
	return std::fmin(MaxDeg, Corner + S.SlipMarginDeg);
}

/** Where the hand is on the lock (-1..1), one step further. Asked: the key or the stick, -1..1. */
inline float StepHand(float Hand, float Asked, bool bStick, float SpeedKmh, float Dt, const FSettings& S)
{
	const float Bounded = Clamp(Asked, -1.f, 1.f);
	const float Target = bStick ? Sign(Bounded) * std::pow(std::fabs(Bounded), S.StickPower) : Bounded;
	if (Dt <= 0.f)
	{
		return Hand;
	}
	float Seconds = S.StickSeconds;
	if (!bStick)
	{
		const bool bAway = Target != 0.f && Hand * Target >= 0.f && std::fabs(Target) > std::fabs(Hand);
		const float Fast = Clamp(std::fabs(SpeedKmh) / std::fmax(S.FastKmh, 1.f), 0.f, 1.f);
		Seconds = bAway ? S.KeySeconds + (S.KeySecondsFast - S.KeySeconds) * Fast : S.ReturnSeconds;
	}
	const float Step = Dt / std::fmax(Seconds, 0.01f);
	return Hand + Clamp(Target - Hand, -Step, Step);
}

/**
 * The front wheel angle to give (degrees). SlipDeg: from where the car points to where its rear axle goes (the middle of a
 * car that turns slowly without sliding already moves 15 degrees off its nose), positive when it goes
 * to the right of its nose (tail out to the left). In a slide the wheels turn towards where the car goes, and a hand
 * that already steers that way gets that much more lock.
 */
inline float WheelDeg(float Hand, float SpeedKmh, float SlipDeg, bool bHandbrake, float WheelbaseM, float MaxDeg, const FSettings& S)
{
	float Lock = LockDeg(SpeedKmh, WheelbaseM, MaxDeg, S);
	float Counter = 0.f;
	const float Slip = std::fabs(SlipDeg);
	if (SpeedKmh > 20.f && Slip > S.CounterFromDeg && Slip < 100.f)
	{
		const float Past = Slip - S.CounterFromDeg;
		// The handbrake is pulled to make the tail go: a third of the help.
		Counter = Sign(SlipDeg) * std::fmin(Past * S.CounterShare, S.CounterMaxDeg) * (bHandbrake ? 0.33f : 1.f);
		if (Hand * SlipDeg > 0.f)
		{
			Lock = std::fmin(MaxDeg, Lock + Past * (1.f - S.CounterShare));
		}
	}
	// Held into a handbrake turn, the wheels keep the lock of a slower car: the turn tightens instead of running wide.
	if (bHandbrake)
	{
		Lock = std::fmin(MaxDeg, Lock * 1.8f);
	}
	return Clamp(Hand * Lock + Counter, -MaxDeg, MaxDeg);
}

/**
 * Yaw acceleration to add (degrees/s2), positive to the right. GroundKmh is how fast the car moves, whatever way it
 * points: read along its nose, the speed of a car thrown sideways falls to nothing, and so did the help, at the very
 * moment it was needed (first runs of the feel test: 145 degrees and rolling backwards after a handbrake turn).
 */
inline float YawHelp(bool bHandbrake, float GroundKmh, float Hand, float SlipDeg, float RateDeg, const FSettings& S)
{
	const float Slip = std::fabs(SlipDeg);
	if (bHandbrake)
	{
		if (GroundKmh < S.DriftFromKmh)
		{
			return 0.f;
		}
		const float Left = 1.f - Clamp((Slip - S.DriftFadeFromDeg) / std::fmax(S.DriftFadeToDeg - S.DriftFadeFromDeg, 1.f), 0.f, 1.f);
		return Clamp((Hand * S.DriftYawDeg * Left - RateDeg) * S.DriftYawGain, -S.DriftYawMost, S.DriftYawMost);
	}
	if (GroundKmh < S.SlideFromKmh || Slip < S.SlideFromDeg)
	{
		return 0.f;
	}
	return -RateDeg * S.SlideDamping * Clamp((Slip - S.SlideFromDeg) / std::fmax(S.SlideFullDeg - S.SlideFromDeg, 1.f), 0.f, 1.f);
}

/**
 * Angular acceleration about the car's length (degrees/s2) that brings a leaning car back onto its wheels. TiltDeg:
 * the turn about that axis that would set it upright (signed); RateDeg: its turn rate about it now. Nothing for a car
 * that leans as a car does, nor for one already on its side.
 */
inline float RollHelp(float TiltDeg, float RateDeg, const FSettings& S)
{
	const float Tilt = std::fabs(TiltDeg);
	if (Tilt < S.RollFromDeg || Tilt > S.RollGiveUpDeg)
	{
		return 0.f;
	}
	return Sign(TiltDeg) * (Tilt - S.RollFromDeg) * S.RollSpring - RateDeg * S.RollDamper;
}
} // namespace GTPDriveFeel
