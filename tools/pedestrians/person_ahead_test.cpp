// A car stops for somebody who crosses in front of it, and for nobody else (GTPPersonAhead.h).
// g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/pedestrians/person_ahead_test.cpp

#include "GTPPersonAhead.h"

#include <cstdio>
#include <utility>

static int Failures = 0;

static void Check(bool bOk, const char* What, double Value)
{
	std::printf("%s %s (%.2f)\n", bOk ? "ok  " : "FAIL", What, Value);
	Failures += bOk ? 0 : 1;
}

int main()
{
	using namespace GTPPersonAhead;
	const auto One = [](float X, float Y, float VX, float VY) { return std::vector<FPerson>{{X, Y, VX, VY}}; };
	float D = Find(0.f, 0.f, 0.f, 8.f, One(12.3f, 0.5f, 0.f, 1.4f));
	Check(std::fabs(D - 9.7f) < 0.01f, "somebody on its way: the free distance to him", D);
	D = Find(0.f, 0.f, 0.f, 8.f, One(12.3f, 4.f, 0.f, -1.4f));
	Check(D > 0.f, "somebody who will be on its way before it has passed", D);
	D = Find(0.f, 0.f, 0.f, 8.f, One(12.3f, 4.f, 0.f, 1.4f));
	Check(D < 0.f, "somebody who has crossed and walks away", D);
	D = Find(0.f, 0.f, 0.f, 8.f, One(12.3f, 3.f, 0.f, 0.f));
	Check(D < 0.f, "somebody who stands beside its way", D);
	D = Find(0.f, 0.f, 0.f, 8.f, One(-6.f, 0.f, 0.f, 0.f));
	Check(D < 0.f, "somebody behind it", D);
	D = Find(0.f, 0.f, 0.f, 8.f, One(12.f, 9.f, 0.f, -1.4f));
	Check(D < 0.f, "somebody still far to the side: it has passed before he is there", D);
	D = Find(10.f, 20.f, 1.5708f, 5.f, One(10.f, 30.f, 1.4f, 0.f));
	Check(std::fabs(D - 7.4f) < 0.02f, "whatever way the car faces", D);

	// A car at 30 km/h and somebody who steps onto a 7 m road 25 m before it: it is told in time to stop at 4 m/s2.
	float Car = -25.f, Speed = 8.3f, Y = -3.5f, Closest = 99.f;
	for (float T = 0.f; T < 12.f; T += 1.f / 30.f)
	{
		const std::vector<FPerson> He{{2.3f, Y, 0.f, 1.4f}};
		const float Free = Find(Car, 0.f, 0.f, Speed, Y < 3.5f ? He : std::vector<FPerson>());
		const bool bBrake = Free >= 0.f && Speed * Speed / 8.f >= Free - 4.f;
		Speed = std::max(0.f, std::min(8.3f, Speed + (bBrake ? -4.f : 1.5f) / 30.f));
		Car += Speed / 30.f;
		Y += 1.4f / 30.f;
		if (std::fabs(Y) < 1.f)
		{
			Closest = std::min(Closest, 2.3f - (Car + 2.3f));
		}
	}
	Check(Closest > 1.5f, "nearest it came to him while he was before it (m)", Closest);
	Check(Car > 5.f, "and it has gone on since (m)", Car);
	// People who cross one after another, with never the 4 m a driver keeps between them: he comes on, then he goes.
	const auto Stream = [](const FWaitRules& Rules, bool bLetThrough)
	{
		FWait Waits;
		bool bGiven = false;
		float At = 0.f, Goes = 0.f, Least = 99.f, Time = 0.f;
		for (; Time < 60.f && At < 8.f; Time += 1.f / 30.f)
		{
			// One every 2 s, 5 m before where the car stood; they let it through once it comes on, or never do.
			const float Side = 1.4f * (std::fmod(Time, 2.f) - 1.f);
			bGiven = bGiven || (bLetThrough && Waits.Comes(Rules) && Waits.Waited > Rules.ComesAfter + 1.f);
			const std::vector<FPerson> People = !bGiven ? std::vector<FPerson>{{5.f, Side, 0.f, 1.4f, static_cast<int>(Time / 2.f)}} : std::vector<FPerson>();
			int Who = -1;
			const float Before = Find(At, 0.f, 0.f, Goes, People, FSettings(), &Who);
			const float Stop = Wait(Waits, 1.f / 30.f, Goes, Before, Who >= 0 ? &People[static_cast<size_t>(Who)] : nullptr, Rules);
			const float Wanted = std::min(SpeedThen(Waits, 8.f, Rules), Stop < 0.f ? 8.f : std::sqrt(4.f * std::max(Stop - 4.f, 0.f)));
			Goes = std::max(0.f, std::min(Goes + 2.f / 30.f, Wanted));
			At += Goes / 30.f;
			Least = Before >= 0.f && !Waits.Goes(Rules) ? std::min(Least, Before) : Least;
		}
		return std::pair<float, float>(Time, Least);
	};
	FWaitRules ForEver;
	ForEver.ComesAfter = 0.f;
	Check(Stream(ForEver, true).first >= 59.f, "as it was: he waits for as long as people cross (s)", Stream(ForEver, true).first);
	const std::pair<float, float> Through = Stream(FWaitRules(), true);
	Check(Through.first < 20.f, "they let him through (s)", Through.first);
	Check(Through.second > 1.f, "and he keeps a metre to them until then (m)", Through.second);
	Check(Stream(FWaitRules(), false).first < 35.f, "nobody lets him: he goes on in the end (s)", Stream(FWaitRules(), false).first);
	FWait Short;
	for (int Tick = 0; Tick < 60; ++Tick)
	{
		(void)Wait(Short, 1.f / 30.f, 0.f, 2.f, nullptr);
	}
	FWait AtLight;
	for (int Tick = 0; Tick < 1800; ++Tick)
	{
		(void)Wait(AtLight, 1.f / 30.f, 0.f, 2.f, nullptr, FWaitRules(), FOther{1.f, true, false});
	}
	// A junction taken by turns: another car has it 6 s out of 9, and somebody is before the car all along (quai Jean Moulin, 26/12).
	FWait InTurn;
	float Longest = 0.f, Stands = 0.f;
	bool bPushed = false;
	for (int Tick = 0; Tick < 30 * 60; ++Tick)
	{
		const float Time = static_cast<float>(Tick) / 30.f;
		const bool bTaken = std::fmod(Time, 9.f) < 6.f;
		(void)Wait(InTurn, 1.f / 30.f, 0.f, 2.f, nullptr, FWaitRules(), bTaken ? FOther{1.f, false, true} : FOther());
		bPushed = bPushed || (bTaken && InTurn.Comes(FWaitRules()));
		Stands = InTurn.Comes(FWaitRules()) ? 0.f : Stands + 1.f / 30.f;
		Longest = std::max(Longest, Stands);
	}
	Check(Longest < 20.f, "a junction taken by turns: his patience does not start again each time (s)", Longest);
	Check(!bPushed, "and he comes on only when the junction is his", 0.0);
	// He stands at the line for his turn, people pass now and then; when it comes he goes, he does not begin to wait for them (27/12).
	const auto Turn = [](const FWaitRules& Rules)
	{
		FWait W;
		float Before = 0.f;
		for (int Tick = 0; Tick < 30 * 90 && !W.Comes(Rules); ++Tick)
		{
			const float Time = static_cast<float>(Tick) / 30.f;
			const bool bTaken = std::fmod(Time, 22.f) < 20.f;
			(void)Wait(W, 1.f / 30.f, 0.f, std::fmod(Time, 2.f) < 1.f ? 2.f : -1.f, nullptr, Rules, bTaken ? FOther{1.f, false, true} : FOther());
			Before = Time;
		}
		return Before;
	};
	FWaitRules Old;
	Old.AsBefore();
	Check(Turn(FWaitRules()) < 20.1f, "his turn finds him ready (s)", Turn(FWaitRules()));
	Check(Turn(Old) > 60.f, "as it was, it went by three times (s)", Turn(Old));
	FWait Going;
	Going.Waited = 6.f;
	int Lasts = 0;
	for (; Lasts < 30 * 60 && Going.Comes(FWaitRules()); ++Lasts)
	{
		(void)Wait(Going, 1.f / 30.f, 1.f, -1.f, nullptr);
	}
	Check(std::fabs(static_cast<float>(Lasts) / 30.f - 25.f) < 0.5f, "his turn lasts until he is over the junction (m)", static_cast<float>(Lasts) / 30.f);
	Check(SpeedThen(Going, 8.f) > 7.f, "then he drives as before (m/s)", SpeedThen(Going, 8.f));
	const std::vector<FPerson> Beside{{5.f, 1.4f, 0.f, 0.f, 1, "stands aside for a car", true}};
	Check(Find(0.f, 0.f, 0.f, 0.f, Beside) < 0.f, "who stands aside just beside its way is passed", 0.0);
	Check(Find(0.f, 0.f, 0.f, 0.f, {{5.f, 0.9f, 0.f, 0.f, 1, "stands aside for a car", true}}) >= 0.f, "but not where the car would touch him", 0.0);
	FWait Coming;
	Coming.Waited = 6.f;
	const std::vector<FPerson> Arrives{{8.f, 3.5f, 0.f, -1.4f}};
	Check(Find(0.f, 0.f, 0.f, 0.f, Arrives) >= 0.f && Find(0.f, 0.f, 0.f, 0.f, Arrives, LooksAt(Coming)) < 0.f, "as he comes on, who arrives and will stop short of his way does not hold him", 0.0);
	Check(!AtLight.Comes(FWaitRules()), "a minute at a red light with people before him: he does not come on", AtLight.Waited);
	Check(std::fabs(Wait(Short, 1.f / 30.f, 0.f, 2.f, nullptr) - 2.f) < 0.01f, "in the first seconds he waits as he always did", Short.Waited);
	std::printf(Failures ? "%d FAILED\n" : "all good\n", Failures);
	return Failures ? 1 : 0;
}
