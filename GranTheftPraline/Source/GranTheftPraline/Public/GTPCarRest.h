#pragma once

// A car of the traffic that stands lets go of the foot brake and keeps the handbrake, so that its body can sleep. Written
// without engine types so tools/vehicles/car_rest_test runs it.
//
// Measured on 25 December in a street where everybody runs away: the traffic queues round the player, the cars driven with
// their physics go from 4 to 26, 20 of them standing, and each costs as much as one that drives. Chaos puts a car to sleep
// by itself once it has stood still, but not while a pedal is down: the foot brake counts as one, the handbrake does not, and
// it was held down for as long as the car stood.
//
// Letting go of it was not enough (0 cars asleep in 688 readings of 713, the evening of the same day): when the brake pedal
// is not the one that backs the car, Chaos puts the foot brake on by itself in a car that stands with no pedal down
// (CalcThrottleBrakeInput), and that brake woke the body at each frame. With the pedal that backs the car too, it does not.
//
// Asleep, a car is where it was and as it was; anything that touches it wakes it, and it is pushed like any other.
//
// Units: metres a second, seconds.

#include <cmath>

namespace GTPCarRest
{
struct FSettings
{
	/** Stopped for this long, at less than this, it lets go of the foot brake. */
	float AfterSeconds = 0.6f;
	float StandsMps = 0.1f;
	/** On the handbrake alone it rolls at more than this, or its body still moves after so long: the foot brake again, */
	float RollsMps = 0.15f;
	float AsleepWithin = 2.f;
	/** for so long before the next try. */
	float NotBeforeSeconds = 10.f;
};

enum class EHeld : unsigned char
{
	/** The foot brake, as asked. */
	Foot,
	/** The handbrake alone, the body still awake. */
	Hand,
	/** The handbrake alone, the body asleep: nothing of it moves. */
	Asleep
};

/** Whether the brake pedal is the one that backs the car too, for Chaos: as asked, and always on the handbrake alone. */
inline bool BrakeBacksCar(EHeld Held, bool bAsked)
{
	return bAsked || Held != EHeld::Foot;
}

/** Why the foot went back on the brake, counted for the log. */
struct FNotes
{
	int Touched = 0;
	int Rolled = 0;
	int KeptAwake = 0;
};

struct FRest
{
	FNotes Notes;
	EHeld Held = EHeld::Foot;
	float Stood = 0.f;
	float OnHand = 0.f;
	float NotBefore = 0.f;

	/** bAskedToStand: the driver wants both brakes on. bAwake: the body, as the engine has it. */
	EHeld Step(float Dt, bool bAskedToStand, float Speed, bool bAwake, const FSettings& S = FSettings())
	{
		NotBefore = std::fmax(NotBefore - Dt, 0.f);
		const float Moves = std::fabs(Speed);
		if (!bAskedToStand)
		{
			return Foot();
		}
		if (Held == EHeld::Foot)
		{
			Stood = Moves < S.StandsMps ? Stood + Dt : 0.f;
			if (Stood < S.AfterSeconds || NotBefore > 0.f)
			{
				return Held;
			}
			Held = EHeld::Hand;
			OnHand = 0.f;
			return Held;
		}
		if (Held == EHeld::Asleep)
		{
			// Touched by something: on the foot brake until it stands again.
			Notes.Touched += bAwake ? 1 : 0;
			return bAwake ? Foot() : Held;
		}
		OnHand += Dt;
		if (!bAwake)
		{
			Held = EHeld::Asleep;
		}
		else if (Moves > S.RollsMps || OnHand > S.AsleepWithin)
		{
			++(Moves > S.RollsMps ? Notes.Rolled : Notes.KeptAwake);
			NotBefore = S.NotBeforeSeconds;
			return Foot();
		}
		return Held;
	}

private:
	EHeld Foot()
	{
		Held = EHeld::Foot;
		Stood = 0.f;
		OnHand = 0.f;
		return Held;
	}
};
} // namespace GTPCarRest
