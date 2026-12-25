#pragma once

// Bare-hands fighting for one fighter (player, police, shop staff), written
// without engine types (checked by tools/combat/combat_logic_test.cpp). ADR-0011.
//
// A fighter is a small state machine:
//   Idle -> Windup -> Strike (the blow lands on the first step of Strike) ->
//   Recovery -> Idle, with a combo of up to three blows when the next press
//   comes inside the combo window; the third blow is heavy (knocks down).
//   Dodge: a short step with invulnerability in its middle.
//   Guard: blocks most of a frontal blow for stamina; out of stamina the guard
//   breaks and the fighter is stunned.
//   Takedown: an instant non-lethal neutralisation of a stunned or unaware
//   target at close range, from behind or from the front when stunned.
// Stamina belongs to GTPHealth; the caller passes what is available and pays.

#include <algorithm>
#include <cstddef>
#include <cmath>

namespace GTPMelee
{
enum class EPhase : int
{
	Idle = 0,
	Windup = 1,
	Strike = 2,
	Recovery = 3,
	Dodge = 4,
	Guard = 5,
	Stunned = 6
};

enum class EInput : int
{
	None = 0,
	Attack = 1,
	Dodge = 2,
	GuardOn = 3,
	GuardOff = 4
};

struct FSettings
{
	float WindupSeconds = 0.12f;
	float StrikeSeconds = 0.08f;
	float RecoverySeconds = 0.26f;
	/** Third blow of a combo: slower and heavier. */
	float HeavyWindupSeconds = 0.22f;
	/** A press up to this long before the end of Recovery chains the next blow. */
	float ComboWindowSeconds = 0.35f;
	int ComboLength = 3;
	float Damage[3] = {8.f, 10.f, 18.f};
	float StaminaPerBlow = 8.f;
	float RangeCm = 140.f;

	float DodgeSeconds = 0.45f;
	/** Invulnerable from DodgeIFrameStart to DodgeIFrameEnd after the dodge starts. */
	float DodgeIFrameStart = 0.05f;
	float DodgeIFrameEnd = 0.30f;
	float DodgeStamina = 18.f;

	/** Share of a frontal blow that a guard stops, and the stamina it costs. */
	float GuardBlockShare = 0.8f;
	float GuardStaminaPerBlock = 14.f;
	/** Blows within this half-angle of the facing count as frontal (degrees). */
	float GuardHalfAngleDeg = 70.f;

	float StunSeconds = 1.2f;
	/** A non-heavy blow interrupts an attacker in Windup (not in Strike). */
	bool bBlowsInterruptWindup = true;

	float TakedownRangeCm = 150.f;
	/** "From behind" means within this half-angle of the target's back (degrees). */
	float TakedownBehindHalfAngleDeg = 60.f;
	/** He who comes faster than this is no surprise: his blow is a blow, with his weight behind it (cm/s). */
	float TakedownMostSpeed = 300.f;
	/** What a full run (RunSpeed) adds to a blow, none at TakedownMostSpeed: a light one makes stagger, it does not knock down. */
	float RunSpeed = 450.f;
	float RunDamage = 9.f;
};

/** How the clip of a punch is played for the fist to arrive when the blow lands. */
struct FPunchFit
{
	/** Where in the clip it starts and where it lets go (s of the clip). */
	float From = 0.f;
	float To = 0.f;
	float Rate = 1.f;
};

/**
 * Length: of the clip; HitAt: where in it the fist is furthest (0 or less: not known, a third of the clip is taken);
 * LandsIn: seconds from the click to the blow; After: seconds shown past the blow; Rate: wanted speed. A clip whose
 * fist arrives sooner than that is slowed down, not started late.
 */
inline FPunchFit FitPunch(float Length, float HitAt, float LandsIn, float After, float Rate)
{
	FPunchFit Fit;
	const float Hit = std::clamp(HitAt > 0.f ? HitAt : Length * 0.33f, 0.02f, std::max(0.02f, Length));
	Fit.Rate = std::clamp(Rate, 0.1f, 3.f);
	if (LandsIn > 0.01f && Hit < LandsIn * Fit.Rate)
	{
		Fit.Rate = std::max(0.1f, Hit / LandsIn);
	}
	Fit.From = std::max(0.f, Hit - LandsIn * Fit.Rate);
	Fit.To = std::min(Length, Hit + After * Fit.Rate);
	return Fit;
}

/**
 * Does a blow reach somebody? Away: from the middle of one to the middle of the other, on the ground (cm); Side: how far
 * off the way the fighter faces (degrees); FeetUp: how much higher his feet are (somebody on a balcony is not hit).
 */
inline bool Reaches(float Away, float Side, float FeetUp, float RangeCm, float HalfAngleDeg, float MostUpCm = 90.f)
{
	return Away <= RangeCm && std::fabs(Side) <= HalfAngleDeg && std::fabs(FeetUp) <= MostUpCm;
}

/**
 * The help a player's blow gets: from the click to the blow he turns to the nearest person his step can reach, and takes
 * that step. The blow itself is judged as before (Reaches): whoever moves out of the way is missed.
 */
struct FAid
{
	/** How close the blow wants to be when it lands, and where the step stops (cm, middle to middle). */
	float ReachCm = 125.f;
	float StopShortCm = 80.f;
	/** The step of somebody who stands; who runs keeps his speed, and a little more (cm/s). */
	float StepSpeed = 400.f;
	float RunFactor = 1.2f;
	/** How far off the way he faces somebody may be; and the one he has just been hitting (degrees). */
	float HalfAngleDeg = 100.f;
	float AgainHalfAngleDeg = 150.f;
	float TurnDegPerSecond = 900.f;
	/** Time constant of the change of speed (s). */
	float Ease = 0.05f;
};

inline float AidMostSpeed(const FAid& A, float SpeedCmS)
{
	return std::max(A.StepSpeed, SpeedCmS * A.RunFactor);
}

/** May the blow go to him? Away, Side: as for Reaches; SpeedCmS: of the fighter; LandsIn: seconds to the blow. */
inline bool AidReaches(const FAid& A, float Away, float Side, float SpeedCmS, float LandsIn, bool bAgain)
{
	return std::fabs(Side) <= (bAgain ? A.AgainHalfAngleDeg : A.HalfAngleDeg) && Away <= A.ReachCm + AidMostSpeed(A, SpeedCmS) * std::max(0.f, LandsIn);
}

/** The lowest is chosen: near, and ahead rather than beside (a centimetre a degree). */
inline float AidScore(float Away, float Side)
{
	return Away + std::fabs(Side);
}

/** The speed towards him that brings the fighter where the blow wants him, no more than he can (cm/s). */
inline float AidSpeed(const FAid& A, float Away, float SpeedAtClick, float WindupLeft)
{
	return std::clamp((Away - A.StopShortCm) / std::max(WindupLeft, 0.03f), 0.f, AidMostSpeed(A, SpeedAtClick));
}

/**
 * The room a blow needs: against a front the fist and the elbow went through the wall. From the click until his arm is
 * back he is kept, or taken, as far from it as his arm is long: as far as his fist goes ahead, less to the sides.
 */
struct FWallRoom
{
	/** From the middle of him to a wall straight ahead, and to one at his side (cm). */
	float AheadCm = 90.f;
	float SideCm = 58.f;
	/** The wall is looked for in these directions, off the way he faces (degrees). */
	static constexpr int Looks = 5;
	float LookDeg[Looks] = {0.f, -45.f, 45.f, -90.f, 90.f};
	/** How fast he is taken off it, and over how long once the blow has landed (cm/s, s). */
	float MostSpeed = 420.f;
	float Settle = 0.08f;
};

/** How far the wall should be that way (degrees off the way he faces). */
inline float WallRoomAt(const FWallRoom& R, float Side)
{
	const float A = Side * 0.01745329f;
	const float Ahead = std::cos(A) / R.AheadCm;
	const float Beside = std::sin(A) / R.SideCm;
	return 1.f / std::sqrt(Ahead * Ahead + Beside * Beside);
}

/**
 * How far off the wall he must be taken, along the way out of it: Free, how far it is that way; Out: how squarely he
 * looks at it that way (1: straight at it, 0: along it).
 */
inline float WallShort(const FWallRoom& R, float Side, float Free, float Out)
{
	return std::max(0.f, WallRoomAt(R, Side) - Free) * std::clamp(Out, 0.f, 1.f);
}

/** His speed out of the wall: at least what brings him to his room by the time the blow lands, never into it (cm/s). */
inline float SpeedOffWall(const FWallRoom& R, float Short, float SpeedOut, float WindupLeft)
{
	return Short > 0.f ? std::max(SpeedOut, std::min(R.MostSpeed, Short / std::max(WindupLeft, R.Settle))) : SpeedOut;
}

/** What a step produced. */
struct FStep
{
	/** The blow of combo index BlowIndex lands now: the caller sweeps RangeCm in front. */
	bool bBlowLands = false;
	int BlowIndex = 0;
	float BlowDamage = 0.f;
	bool bHeavy = false;
};

enum class EReceive : int
{
	Hit = 0,
	Blocked = 1,
	Dodged = 2,
	/** Blocked, but the guard broke: stunned. */
	GuardBroken = 3
};

struct FReceiveResult
{
	EReceive Outcome = EReceive::Hit;
	/** Damage that goes through to health. */
	float Damage = 0.f;
	float StaminaCost = 0.f;
	/** The blow cut the fighter's own attack short. */
	bool bInterrupted = false;
	/** A heavy blow that landed: knockdown (the ragdoll thread's reaction). */
	bool bKnockdown = false;
};

class FFighter
{
public:
	explicit FFighter(const FSettings& InSettings = FSettings()) : S(InSettings) {}

	EPhase GetPhase() const { return Phase; }
	int GetComboIndex() const { return Combo; }
	bool IsInvulnerable() const
	{
		return Phase == EPhase::Dodge && PhaseTime >= S.DodgeIFrameStart && PhaseTime < S.DodgeIFrameEnd;
	}
	bool IsBusy() const { return Phase != EPhase::Idle && Phase != EPhase::Guard; }
	const FSettings& GetSettings() const { return S; }
	/** Seconds before the blow lands; 0 when none is on its way. */
	float GetWindupLeft() const { return Phase == EPhase::Windup ? std::max(0.f, WindupLength() - PhaseTime) : 0.f; }

	/**
	 * Feeds one input. Stamina is what the fighter has now; StaminaSpent returns what
	 * this input cost (the caller takes it from GTPHealth::FState).
	 */
	void Input(EInput In, float Stamina, float& StaminaSpent)
	{
		StaminaSpent = 0.f;
		switch (In)
		{
		case EInput::Attack:
			if (Phase == EPhase::Idle || Phase == EPhase::Guard)
			{
				if (Stamina >= S.StaminaPerBlow)
				{
					StaminaSpent = S.StaminaPerBlow;
					Combo = 0;
					Enter(EPhase::Windup);
				}
			}
			else if (Phase == EPhase::Strike || Phase == EPhase::Recovery)
			{
				// Buffered: chains when it falls inside the window before the end of Recovery.
				const float Left = Phase == EPhase::Recovery ? S.RecoverySeconds - PhaseTime : S.RecoverySeconds;
				if (Left <= S.ComboWindowSeconds && Combo + 1 < S.ComboLength && Stamina >= S.StaminaPerBlow)
				{
					bQueued = true;
				}
			}
			break;
		case EInput::Dodge:
			if ((Phase == EPhase::Idle || Phase == EPhase::Guard || Phase == EPhase::Recovery) && Stamina >= S.DodgeStamina)
			{
				StaminaSpent = S.DodgeStamina;
				bQueued = false;
				Enter(EPhase::Dodge);
			}
			break;
		case EInput::GuardOn:
			bGuardHeld = true;
			if (Phase == EPhase::Idle)
			{
				Enter(EPhase::Guard);
			}
			break;
		case EInput::GuardOff:
			bGuardHeld = false;
			if (Phase == EPhase::Guard)
			{
				Enter(EPhase::Idle);
			}
			break;
		default:
			break;
		}
	}

	/** One step. Stamina is passed to pay for a queued combo blow. */
	FStep Tick(float Dt, float Stamina, float& StaminaSpent)
	{
		FStep Out;
		StaminaSpent = 0.f;
		if (Dt <= 0.f)
		{
			return Out;
		}
		PhaseTime += Dt;
		switch (Phase)
		{
		case EPhase::Windup:
			if (PhaseTime >= WindupLength())
			{
				Enter(EPhase::Strike);
				Out.bBlowLands = true;
				Out.BlowIndex = Combo;
				Out.BlowDamage = S.Damage[std::clamp(Combo, 0, 2)];
				Out.bHeavy = IsHeavy(Combo);
			}
			break;
		case EPhase::Strike:
			if (PhaseTime >= S.StrikeSeconds)
			{
				Enter(EPhase::Recovery);
			}
			break;
		case EPhase::Recovery:
			if (bQueued && Stamina >= S.StaminaPerBlow)
			{
				bQueued = false;
				StaminaSpent = S.StaminaPerBlow;
				++Combo;
				Enter(EPhase::Windup);
			}
			else if (PhaseTime >= S.RecoverySeconds)
			{
				bQueued = false;
				Combo = 0;
				Enter(bGuardHeld ? EPhase::Guard : EPhase::Idle);
			}
			break;
		case EPhase::Dodge:
			if (PhaseTime >= S.DodgeSeconds)
			{
				Enter(bGuardHeld ? EPhase::Guard : EPhase::Idle);
			}
			break;
		case EPhase::Stunned:
			if (PhaseTime >= S.StunSeconds)
			{
				Enter(bGuardHeld ? EPhase::Guard : EPhase::Idle);
			}
			break;
		default:
			break;
		}
		return Out;
	}

	/**
	 * A blow arrives. AngleFromFacingDeg: angle between where this fighter faces and
	 * where the blow comes from (0 = straight in front). Stamina as in Input.
	 */
	FReceiveResult Receive(float Damage, bool bHeavy, float AngleFromFacingDeg, float Stamina)
	{
		FReceiveResult R;
		if (IsInvulnerable())
		{
			R.Outcome = EReceive::Dodged;
			return R;
		}
		const bool bFrontal = std::fabs(AngleFromFacingDeg) <= S.GuardHalfAngleDeg;
		if (Phase == EPhase::Guard && bFrontal)
		{
			if (Stamina >= S.GuardStaminaPerBlock && !bHeavy)
			{
				R.Outcome = EReceive::Blocked;
				R.Damage = Damage * (1.f - S.GuardBlockShare);
				R.StaminaCost = S.GuardStaminaPerBlock;
				return R;
			}
			// Out of stamina, or a heavy blow: the guard breaks.
			R.Outcome = EReceive::GuardBroken;
			R.Damage = Damage * (1.f - S.GuardBlockShare);
			R.StaminaCost = std::min(Stamina, S.GuardStaminaPerBlock);
			Enter(EPhase::Stunned);
			return R;
		}
		R.Outcome = EReceive::Hit;
		R.Damage = Damage;
		R.bKnockdown = bHeavy;
		if (Phase == EPhase::Windup && (bHeavy || S.bBlowsInterruptWindup))
		{
			R.bInterrupted = true;
			bQueued = false;
			Combo = 0;
			Enter(EPhase::Stunned);
			PhaseTime = S.StunSeconds * 0.5f; // a short stagger, not a full stun
		}
		else if (bHeavy)
		{
			bQueued = false;
			Combo = 0;
			Enter(EPhase::Stunned);
		}
		return R;
	}

	/** Forces the stunned state (a takedown attempt failed, a car brushed him). */
	void Stun()
	{
		bQueued = false;
		Combo = 0;
		Enter(EPhase::Stunned);
	}

private:
	bool IsHeavy(int Index) const { return Index == S.ComboLength - 1; }
	float WindupLength() const { return IsHeavy(Combo) ? S.HeavyWindupSeconds : S.WindupSeconds; }
	void Enter(EPhase P)
	{
		Phase = P;
		PhaseTime = 0.f;
	}

	FSettings S;
	EPhase Phase = EPhase::Idle;
	float PhaseTime = 0.f;
	int Combo = 0;
	bool bQueued = false;
	bool bGuardHeld = false;
};

/** The damage of a blow given at this speed over the ground. */
inline float DamageAtSpeed(const FSettings& S, float Damage, float SpeedCmS)
{
	return Damage + S.RunDamage * std::clamp((SpeedCmS - S.TakedownMostSpeed) / (S.RunSpeed - S.TakedownMostSpeed), 0.f, 1.f);
}

/**
 * Can the attacker neutralise the target in one move? Distance in cm; AngleFromBackDeg:
 * angle between the target's back direction and the direction toward the attacker
 * (0 = right behind). bAware: the target knows about the attacker (threat state Alarmed
 * or worse, or fighting). SpeedCmS: how fast the attacker comes; at a run he takes nobody by surprise.
 */
inline bool CanTakedown(const FSettings& S, float DistanceCm, float AngleFromBackDeg, bool bTargetStunned, bool bAware, bool bTargetArmedAndAiming, float SpeedCmS = 0.f)
{
	if (DistanceCm > S.TakedownRangeCm)
	{
		return false;
	}
	if (bTargetStunned)
	{
		return true;
	}
	const bool bBehind = std::fabs(AngleFromBackDeg) <= S.TakedownBehindHalfAngleDeg;
	return bBehind && SpeedCmS <= S.TakedownMostSpeed && !bAware && !bTargetArmedAndAiming;
}
} // namespace GTPMelee
