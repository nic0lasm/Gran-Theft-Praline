// The player shut in between standing cars (GTPShutInLogic.h) or by walls (GTPWallTrail.h), outside the engine.
//   g++ -O2 -std=c++17 -I GranTheftPraline/Source/GranTheftPraline/Public tools/vehicles/shut_in_test/shut_in_test.cpp -o /tmp/shut_in_test && /tmp/shut_in_test

#include "GTPShutInLogic.h"
#include "GTPWallTrail.h"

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

/** Seconds until he is put back, -1 without, in 10 s at most. Ways: the ways he pushes in turn, half a second each. */
float WallSeconds(GTPWallTrail::FSeen Seen, std::initializer_list<int> Ways, float Fps, GTPWallTrail::EWhy& OutWhy, float DriftCmS = 0.f)
{
	GTPWallTrail::FState State;
	const GTPWallTrail::FSettings S;
	const float Dt = 1.f / Fps;
	for (float T = 0.f; T < 10.f; T += Dt)
	{
		if (Ways.size() > 0)
		{
			const int Way = *(Ways.begin() + static_cast<int>(T / 0.5f) % static_cast<int>(Ways.size()));
			Seen.PushX = Way == 0 ? 1.f : (Way == 1 ? -1.f : 0.1f);
			Seen.PushY = Way == 2 ? 1.f : (Way == 3 ? -1.f : 0.1f);
		}
		OutWhy = GTPWallTrail::Step(State, {static_cast<double>(DriftCmS * T), 0.0, 0.0}, Seen, Dt, S);
		if (OutWhy != GTPWallTrail::EWhy::None)
		{
			return T;
		}
	}
	return -1.f;
}

void Walls()
{
	using GTPWallTrail::EWhy;
	EWhy Why = EWhy::None;
	GTPWallTrail::FSeen Through, Inside, Shut, Nothing;
	Through.bThrough = true;
	Inside.bInside = true;
	Shut.bShutByWalls = true;
	for (const float Fps : {20.f, 60.f, 144.f})
	{
		Check(WallSeconds(Through, {0}, Fps, Why) == 0.f && Why == EWhy::WentThrough, "through a wall: put back at once");
		const float InsideFor = WallSeconds(Inside, {}, Fps, Why);
		Check(InsideFor > 0.5f && InsideFor < 1.f && Why == EWhy::Inside, "a wall in his middle: put back within a second, without a key");
		const float ShutFor = WallSeconds(Shut, {0}, Fps, Why);
		Check(ShutFor > 2.4f && ShutFor < 3.5f && Why == EWhy::ShutIn, "shut in by walls: put back after the cars had their turn, under 3.5 s");
		const float RoundFor = WallSeconds(Nothing, {0, 2, 3, 1}, Fps, Why);
		Check(RoundFor > 3.f && RoundFor < 4.f && Why == EWhy::PushedRound, "every way pushed and nowhere got: put back, whatever was seen");
	}
	Check(WallSeconds(Nothing, {0}, 60.f, Why) < 0.f && WallSeconds(Nothing, {0, 2}, 60.f, Why) < 0.f, "running against a wall or into a corner: never put back");
	Check(WallSeconds(Shut, {}, 60.f, Why) < 0.f, "standing in a nook without a key: left there");
	Check(WallSeconds(Nothing, {0, 1, 2, 3}, 60.f, Why, 100.f) < 0.f, "walking about: never put back");
	{
		GTPWallTrail::FTrail Trail;
		const GTPWallTrail::FSettings S;
		for (int Cm = 0; Cm <= 3000; ++Cm)
		{
			const GTPWallTrail::FPlace Here{static_cast<double>(Cm), 0.0, 0.0};
			if (Trail.Wants(Here, S))
			{
				Trail.Keep(Here);
			}
		}
		Check(Trail.Count == GTPWallTrail::FTrail::Most && Trail.Back(0).X > 2949.0 && Trail.Back(1).X > 2899.0 && Trail.Back(23).X > 1799.0, "the last twelve metres are kept, one place every half metre");
		Trail.Drop(4);
		Check(Trail.Count == 20 && Trail.Back(0).X > 2749.0 && Trail.Back(0).X < 2851.0, "put back two metres: the places after that one are forgotten");
		Trail.Drop(50);
		Check(Trail.Count == 0 && Trail.Wants({0.0, 0.0, 0.0}, S), "all forgotten: the next place is asked for");
	}
	{
		// Put back at a place that is no better: further back each time, until he gets away.
		GTPWallTrail::FState State;
		const GTPWallTrail::FSettings S;
		Check(GTPWallTrail::PassOver(State, EWhy::ShutIn) == 0, "the first time, the last place");
		GTPWallTrail::PutBack(State, {0.0, 0.0, 0.0}, EWhy::ShutIn);
		Check(GTPWallTrail::PassOver(State, EWhy::ShutIn) == 2 && GTPWallTrail::PassOver(State, EWhy::WentThrough) == 0, "again from there: two places further back; not for a wall that only has to stop him");
		GTPWallTrail::Step(State, {400.0, 0.0, 0.0}, Nothing, 0.016f, S);
		Check(GTPWallTrail::PassOver(State, EWhy::ShutIn) == 0, "he got away: from the start again");
	}
	for (const EWhy Each : {EWhy::None, EWhy::WentThrough, EWhy::Inside, EWhy::ShutIn, EWhy::PushedRound})
	{
		Check(GTPWallTrail::WhyName(Each)[0] != 0, "each reason has a name");
	}
}
} // namespace

int main()
{
	Walls();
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
