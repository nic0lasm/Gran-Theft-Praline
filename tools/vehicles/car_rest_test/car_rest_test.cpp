// A standing car of the traffic falls asleep, wakes when touched, and holds where the handbrake does not (GTPCarRest.h).
#include "GTPCarRest.h"

#include <cstdio>
#include <initializer_list>

using namespace GTPCarRest;

namespace
{
int Failures = 0;

void Check(bool bOk, const char* What)
{
	std::printf("%s  %s\n", bOk ? "ok  " : "FAIL", What);
	Failures += bOk ? 0 : 1;
}

/**
 * Chaos as read: with no pedal down and less than 0.1 m/s for 15 frames the body sleeps; a pedal wakes it. The foot brake
 * is on by itself, pedals up, in a car that stands, unless the brake is the pedal that backs it (CalcThrottleBrakeInput).
 */
struct FBody
{
	float Speed = 0.f;
	/** What pulls it when only the handbrake holds it (m/s2). */
	float Slope = 0.f;
	int Still = 0;
	bool bAwake = true;

	void Step(float Dt, bool bFootBrake, bool bBrakeBacksCar)
	{
		if (bFootBrake || (!bBrakeBacksCar && Speed < 0.1f))
		{
			bAwake = true;
			Still = 0;
			Speed *= 0.8f;
			return;
		}
		if (!bAwake)
		{
			return;
		}
		Speed = Slope > 0.f ? Speed + Slope * Dt : Speed * 0.9f;
		Still = Speed < 0.1f ? Still + 1 : 0;
		if (Still > 15)
		{
			bAwake = false;
			Speed = 0.f;
		}
	}
};
} // namespace

int main()
{
	{
		// As it was on 25 December: the foot off the brake, and Chaos's own brake on.
		constexpr float Dt = 1.f / 60.f;
		FBody Body;
		FRest Rest;
		int Asleep = 0;
		for (int Frame = 0; Frame < 3600; ++Frame)
		{
			Rest.Step(Dt, true, Body.Speed, Body.bAwake);
			Body.Step(Dt, Rest.Held == EHeld::Foot, false);
			Asleep += Body.bAwake ? 0 : 1;
		}
		Check(Asleep == 0 && Rest.Notes.KeptAwake > 0, "with the engine's own brake on, a body never sleeps, and the log says so");
	}
	// The driver of a near car decides at each frame, of a far one four times a second.
	for (const int Every : {1, 8, 15})
	{
		constexpr float Dt = 1.f / 60.f;
		FBody Body;
		FRest Rest;
		Body.Speed = 5.f;
		int AsleepAt = -1, Awake = 0;
		for (int Frame = 0; Frame < 1200; ++Frame)
		{
			if (Frame % Every == 0)
			{
				Rest.Step(Dt * static_cast<float>(Every), true, Body.Speed, Body.bAwake);
			}
			Body.Step(Dt, Rest.Held == EHeld::Foot, BrakeBacksCar(Rest.Held, false));
			AsleepAt = AsleepAt < 0 && Rest.Held == EHeld::Asleep ? Frame : AsleepAt;
			Awake += AsleepAt >= 0 && Body.bAwake ? 1 : 0;
		}
		std::printf("      a decision every %d frame(s): asleep after %.1f s\n", Every, static_cast<double>(AsleepAt) / 60.0);
		Check(AsleepAt > 0 && AsleepAt < 150 && Awake == 0, "it stops, sleeps within 2.5 s and stays asleep");

		// Pushed by another car.
		Body.bAwake = true;
		Body.Speed = 3.f;
		Rest.Step(Dt, true, Body.Speed, Body.bAwake);
		Check(Rest.Held == EHeld::Foot, "touched, the foot is on the brake at once");
		for (int Frame = 0; Frame < 300; ++Frame)
		{
			if (Frame % Every == 0)
			{
				Rest.Step(Dt * static_cast<float>(Every), true, Body.Speed, Body.bAwake);
			}
			Body.Step(Dt, Rest.Held == EHeld::Foot, BrakeBacksCar(Rest.Held, false));
		}
		Check(Rest.Held == EHeld::Asleep, "and it sleeps again once it stands");
		Rest.Step(Dt, false, 0.f, false);
		Check(Rest.Held == EHeld::Foot, "the queue moves on: the pedals are the driver's at once");
	}
	{
		// A slope the handbrake does not hold.
		constexpr float Dt = 1.f / 60.f;
		FBody Body;
		FRest Rest;
		Body.Slope = 1.5f;
		float Way = 0.f, Fastest = 0.f;
		int Tries = 0;
		EHeld Was = EHeld::Foot;
		for (int Frame = 0; Frame < 3600; ++Frame)
		{
			Rest.Step(Dt, true, Body.Speed, Body.bAwake);
			Tries += Rest.Held == EHeld::Hand && Was == EHeld::Foot ? 1 : 0;
			Was = Rest.Held;
			Body.Step(Dt, Rest.Held == EHeld::Foot, BrakeBacksCar(Rest.Held, false));
			Way += Body.Speed * Dt;
			Fastest = std::fmax(Fastest, Body.Speed);
		}
		std::printf("      a steep street, a minute: %d tries, %.2f m rolled, %.2f m/s at most\n", Tries, static_cast<double>(Way), static_cast<double>(Fastest));
		Check(Tries <= 7 && Way < 0.4f && Fastest < 0.3f, "it hardly rolls and does not try all the time");
	}
	std::printf("\n%s (%d failed)\n", Failures ? "FAIL" : "PASS", Failures);
	return Failures ? 1 : 0;
}
