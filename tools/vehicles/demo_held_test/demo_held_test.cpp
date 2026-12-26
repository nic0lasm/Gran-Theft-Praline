// The scripted driver of -DemoRoute when his car gets nowhere (GTPDemoHeld.h), on a car reduced to a point with a speed.
#include "GTPDemoHeld.h"

#include <cmath>
#include <cstdio>
#include <functional>

using namespace GTPDemoHeld;

namespace
{
int Failures = 0;

void Check(bool bOk, const char* What)
{
	std::printf("%s  %s\n", bOk ? "ok  " : "FAIL", What);
	Failures += bOk ? 0 : 1;
}

struct FDrive
{
	float X = 0.f;
	float Aside = 0.f;
	float Kmh = 0.f;
	int BackOffs = 0;
	int Elsewhere = 0;
	double Stood = 0.0;
	double LongestStop = 0.0;
	double FirstElsewhere = -1.0;
};

/** Seconds of a street along X. Wall(x, aside): the car cannot go on; Ahead(x, t): metres to a car that stands ahead, negative for none. */
FDrive Run(double Seconds, const std::function<bool(float, float)>& Wall, const std::function<float(float, double)>& Ahead, bool bRule, bool bPlace = true)
{
	constexpr double Dt = 1.0 / 30.0;
	FDrive Car;
	FState State;
	double Stop = 0.0;
	for (double Now = 0.0; Now < Seconds; Now += Dt)
	{
		FInput In;
		In.Now = Now;
		In.X = Car.X;
		In.Y = Car.Aside;
		In.SpeedKmh = Car.Kmh;
		In.AheadM = Ahead(Car.X, Now);
		const EDo Does = bRule ? Step(State, In) : EDo::Drive;
		Car.BackOffs += State.bBegan ? 1 : 0;
		float Want = In.AheadM >= 0.f && In.AheadM < 6.f ? 0.f : 36.f;
		if (Does == EDo::BackOff)
		{
			Want = -9.f;
			Car.Aside += static_cast<float>(0.5 * Dt) * State.Steer;
		}
		if (Does == EDo::Elsewhere)
		{
			++Car.Elsewhere;
			Car.FirstElsewhere = Car.FirstElsewhere < 0.0 ? Now : Car.FirstElsewhere;
			Moved(State, Now, bPlace);
			if (bPlace)
			{
				Car.X += 100.f;
				Car.Kmh = 0.f;
				continue;
			}
		}
		const float Change = static_cast<float>(12.0 * Dt) * (Want < Car.Kmh ? 4.f : 1.f);
		Car.Kmh = Want < Car.Kmh ? std::fmax(Want, Car.Kmh - Change) : std::fmin(Want, Car.Kmh + Change);
		const float Next = Car.X + Car.Kmh / 3.6f * static_cast<float>(Dt);
		if (Car.Kmh > 0.f && Wall(Next, Car.Aside))
		{
			Car.Kmh = 0.f;
		}
		else
		{
			Car.X = Next;
		}
		const bool bStands = std::fabs(Car.Kmh) < 1.f;
		Car.Stood += bStands ? Dt : 0.0;
		Stop = bStands ? Stop + Dt : 0.0;
		Car.LongestStop = std::fmax(Car.LongestStop, Stop);
	}
	return Car;
}
} // namespace

int main()
{
	const auto NoWall = [](float, float) { return false; };
	const auto NoCar = [](float, double) { return -1.f; };
	{
		const FDrive Free = Run(600.0, NoWall, NoCar, true);
		Check(Free.BackOffs == 0 && Free.Elsewhere == 0 && Free.X > 5500.f, "an open road: the rule does nothing");
	}
	{
		// The first and third drives of 25 December: something that does not move, unseen by the look ahead.
		const auto Wall = [](float X, float) { return X > 40.f && X < 60.f; };
		const FDrive Before = Run(600.0, Wall, NoCar, false);
		const FDrive After = Run(600.0, Wall, NoCar, true);
		std::printf("      against a wall: stands %.0f s of 600 before, %.0f after\n", Before.Stood, After.Stood);
		Check(Before.Stood > 550.0 && Before.X < 41.f, "before: it pushes on the wall to the end");
		Check(After.BackOffs == 3 && After.Elsewhere == 1 && After.FirstElsewhere < 60.0, "after: three back-offs, then it goes on elsewhere within a minute");
		Check(After.LongestStop < 10.0 && After.X > 4000.f, "after: it drives");
	}
	{
		// A post at the corner of the car: a little to the side is enough.
		const auto Post = [](float X, float Aside) { return X > 40.f && X < 40.5f && std::fabs(Aside) < 0.6f; };
		const FDrive After = Run(600.0, Post, NoCar, true);
		Check(After.BackOffs >= 1 && After.X > 4000.f, "a post: it gets round it or goes elsewhere");
	}
	{
		// The second drive: a car ahead that waits for this one.
		const auto Stands = [](float X, double) { return X < 60.f ? 60.f - X : -1.f; };
		const FDrive Before = Run(600.0, NoWall, Stands, false);
		const FDrive After = Run(600.0, NoWall, Stands, true);
		Check(Before.Stood > 550.0, "before: behind a car that stands, for good");
		Check(After.Elsewhere == 1 && After.BackOffs == 0 && After.LongestStop < 60.0, "after: elsewhere within a minute, no push on the car");
	}
	{
		// Behind a car parked at the kerb with no way past (26 December: 45 s each time, then elsewhere): room is made at once.
		FState State;
		FInput In;
		In.AheadM = 4.f;
		In.bParkedAhead = true;
		In.Wants = -0.6f;
		double Began = -1.0;
		for (In.Now = 0.0; In.Now < 20.0 && Began < 0.0; In.Now += 1.0 / 30.0)
		{
			Began = Step(State, In) == EDo::BackOff ? In.Now : -1.0;
		}
		Check(Began > 3.5 && Began < 5.0, "behind a parked car: it backs off after some seconds, it does not wait for it");
		Check(State.Steer < 0.f, "and its nose comes round to the way it wants to go");
	}
	{
		// The wall of the place de l'Hôpital: its way goes left, twice left, then the other side.
		FState State;
		FInput In;
		In.Wants = -0.9f;
		int Lefts = 0, Rights = 0;
		for (In.Now = 0.0; In.Now < 40.0; In.Now += 1.0 / 30.0)
		{
			(void)Step(State, In);
			Lefts += State.bBegan && State.Steer < 0.f ? 1 : 0;
			Rights += State.bBegan && State.Steer > 0.f ? 1 : 0;
		}
		Check(Lefts == 2 && Rights == 1, "against a wall: twice towards its way, then the other side");
	}
	{
		// Red lights of 32 s, one after the other: it waits like the others.
		const auto Light = [](float X, double Now)
		{
			const float Next = 150.f * std::ceil((X + 1.f) / 150.f);
			return std::fmod(Now, 60.0) < 32.0 ? Next - X : -1.f;
		};
		const FDrive After = Run(600.0, NoWall, Light, true);
		Check(After.Elsewhere == 0 && After.BackOffs == 0 && After.X > 1500.f, "red lights: it waits, the rule stays out of it");
	}
	{
		// Nowhere to go on from: it tries again, never at every step.
		const auto Wall = [](float X, float) { return X > 40.f; };
		const FDrive After = Run(120.0, Wall, NoCar, true, false);
		Check(After.Elsewhere >= 2 && After.Elsewhere < 24, "no lane near: asked again now and then");
	}
	Check(ApproachKmh(40.f, 50.f) == 40.f && ApproachKmh(40.f, 7.f) == 18.f && ApproachKmh(40.f, -1.f) == 40.f, "slower only near the lane it joins");
	std::printf("\n%s (%d failed)\n", Failures ? "FAIL" : "PASS", Failures);
	return Failures ? 1 : 0;
}
