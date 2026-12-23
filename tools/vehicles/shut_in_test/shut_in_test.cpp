// The player shut in between standing cars (GTPShutInLogic.h), outside the engine.
//   g++ -O2 -std=c++17 -I GranTheftPraline/Source/GranTheftPraline/Public tools/vehicles/shut_in_test/shut_in_test.cpp -o /tmp/shut_in_test && /tmp/shut_in_test

#include "GTPShutInLogic.h"

#include <cstdio>
#include <initializer_list>

using namespace GTPShutIn;

namespace
{
int Failures = 0;

void Check(bool bOk, const char* What)
{
	std::printf("%s  %s\n", bOk ? "ok  " : "FAIL", What);
	Failures += bOk ? 0 : 1;
}

struct FRun
{
	FState State;
	FSettings Settings;
	float X = 0.f;
	float Time = 0.f;
	float AskedAt = -1.f;
	float OpenedAt = -1.f;
	int Asked = 0;
	int Opened = 0;
	int Looks = 0;

	void Play(float Seconds, bool bPushing, bool bShut, float Fps = 60.f, float Speed = 0.f)
	{
		const float Dt = 1.f / Fps;
		for (float T = 0.f; T < Seconds; T += Dt)
		{
			Time += Dt;
			X += Speed * Dt;
			if (Step(State, X, 0.f, bPushing, Dt, Settings))
			{
				++Looks;
				const EAction Action = Answer(State, bShut, Settings);
				if (Action == EAction::AskForRoom)
				{
					++Asked;
					AskedAt = Time;
				}
				else if (Action == EAction::Open)
				{
					++Opened;
					OpenedAt = Time;
				}
			}
		}
	}
};
} // namespace

int main()
{
	for (const float Fps : {20.f, 60.f, 144.f})
	{
		FRun Run;
		Run.Play(6.f, true, true, Fps);
		Check(Run.Asked == 1 && Run.AskedAt > 0.5f && Run.AskedAt < 1.f, "the cars are asked for room once, within a second");
		Check(Run.Opened == 1 && Run.OpenedAt - Run.AskedAt > 1.5f && Run.OpenedAt < 3.f, "still shut in: let through once, after they had the time to move, under 3 s");
	}
	{
		FRun Run;
		Run.Play(30.f, true, false);
		Check(Run.Looks > 0 && Run.Asked == 0 && Run.Opened == 0, "against a wall with a way out: nothing moves");
	}
	{
		FRun Run;
		Run.Play(30.f, true, true, 60.f, 500.f);
		Check(Run.Looks == 0, "running: nothing is looked at");
	}
	{
		FRun Run;
		Run.Play(30.f, false, true);
		Check(Run.Looks == 0, "standing between cars without pushing: nothing moves");
	}
	{
		// Tapping the key instead of holding it.
		FRun Run;
		for (int Index = 0; Index < 20; ++Index)
		{
			Run.Play(0.2f, true, true);
			Run.Play(0.1f, false, true);
		}
		Check(Run.Opened == 1 && Run.OpenedAt < 4.5f, "a key tapped again and again gets him out as well");
	}
	{
		// The cars backed off: he walks away, and the next place starts from nothing.
		FRun Run;
		Run.Play(1.5f, true, true);
		Run.Play(1.f, true, false, 60.f, 300.f);
		Check(Run.Asked == 1 && Run.Opened == 0, "the cars made room: nothing is opened");
		Run.Play(4.f, true, true);
		Check(Run.Asked == 2 && Run.Opened == 1, "shut in again somewhere else: the same again");
	}
	Check(WayToMakeRoom(240.f) == -1 && WayToMakeRoom(-240.f) == 1 && WayToMakeRoom(50.f) == 0 && WayToMakeRoom(-50.f) == 0,
		"a car goes away from him, and does not move when he stands beside it");
	std::printf("%d failure(s)\n", Failures);
	return Failures == 0 ? 0 : 1;
}
