// A car stops for somebody who crosses in front of it, and for nobody else (GTPPersonAhead.h).
// g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/pedestrians/person_ahead_test.cpp

#include "GTPPersonAhead.h"

#include <cstdio>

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
	std::printf(Failures ? "%d FAILED\n" : "all good\n", Failures);
	return Failures ? 1 : 0;
}
