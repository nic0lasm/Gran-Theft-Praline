// From how far the cars are drawn from a lighter level, and what a queue then costs (GTPCarLevels.h).
#include "GTPCarLevels.h"

#include <cstdio>

using namespace GTPCarLevels;

namespace
{
int Failures = 0;

void Check(bool bOk, const char* What)
{
	std::printf("%s  %s\n", bOk ? "ok  " : "FAIL", What);
	Failures += bOk ? 0 : 1;
}

// The Clio as its asset has it: half sizes 202 x 102 x 73 cm, 1.49 million triangles, then 8, 2.7 and 0.8 %.
constexpr float ClioRadius = 238.f;
constexpr float ClioOwn[3] = {0.45f, 0.2f, 0.07f};
constexpr int ClioTriangles[4] = {1493348, 119468, 40320, 11947};
constexpr int ClioVertices = 637728;

int Level(float Metres, float Second, float View, const FRules& Rules)
{
	const float Size = SizeAt(ClioRadius, Metres, View, Rules.Aspect);
	return Size < ClioOwn[2] ? 3 : (Size < ClioOwn[1] ? 2 : (Size < Second ? 1 : 0));
}

/**
 * Triangles of a queue round the player's car, seen from 6.5 m behind it: four cars ahead of it, five in the next lane, the
 * first of them beside the camera. His own car is left out, it does not change.
 */
long Queue(float Second, float View, const FRules& Rules)
{
	long All = 0;
	for (int Car = 0; Car < 9; ++Car)
	{
		const float Along = Car < 4 ? 13.f + 6.5f * static_cast<float>(Car) : 6.5f * static_cast<float>(Car - 4);
		const float Aside = Car < 4 ? 0.f : 3.5f;
		All += ClioTriangles[Level(std::hypot(Along, Aside), Second, View, Rules)];
	}
	return All;
}
} // namespace

int main()
{
	const FRules Rules;
	const float Second = SecondLevelSize(ClioVertices, ClioOwn[0], ClioRadius, Rules);
	const float Before = MetresFor(ClioRadius, ClioOwn[0], Rules.ViewDegrees, Rules.Aspect);
	const float After = MetresFor(ClioRadius, Second, Rules.ViewDegrees, Rules.Aspect);
	const float Driving = MetresFor(ClioRadius, Second, 75.f, Rules.Aspect);
	const float Aiming = MetresFor(ClioRadius, Second, 62.f, Rules.Aspect);
	std::printf("      a Clio leaves its finest level at %.1f m before, %.1f m now (%.1f m driving, %.1f m when he aims)\n",
		static_cast<double>(Before), static_cast<double>(After), static_cast<double>(Driving), static_cast<double>(Aiming));
	Check(Before > 10.f && std::fabs(After - 6.f) < 0.01f, "from 6 m instead of more than 10");
	Check(Driving > 5.f && Aiming > After, "never under 5 m in any view, and later when he zooms in");

	Check(std::fabs(SecondLevelSize(99696, 0.8f, 240.f, Rules) - 0.8f) < 1e-6f, "a car of 100,000 vertices keeps what its makers set");
	Check(std::fabs(SecondLevelSize(ClioVertices, 0.95f, ClioRadius, Rules) - 0.95f) < 1e-6f, "one that leaves it sooner already is not made to stay");
	Check(std::fabs(SecondLevelSize(ClioVertices, Second, ClioRadius, Rules) - Second) < 1e-6f, "done twice, nothing moves");

	// A camera that trembles at the edge: no coming and going.
	bool bFine = true;
	int Changes = 0;
	for (int Frame = 0; Frame < 600; ++Frame)
	{
		const float Metres = 6.f + 0.15f * std::sin(static_cast<float>(Frame) * 0.7f);
		const bool bNext = IsFine(SizeAt(ClioRadius, Metres, Rules.ViewDegrees, Rules.Aspect), Second, Rules.Hysteresis, bFine);
		Changes += bNext != bFine ? 1 : 0;
		bFine = bNext;
	}
	Check(Changes <= 1, "at the edge it changes once, not at each image");

	const long Old = Queue(ClioOwn[0], 75.f, Rules);
	const long New = Queue(Second, 75.f, Rules);
	std::printf("      nine cars of a queue round his: %ld k triangles before, %ld k now\n", Old / 1000, New / 1000);
	// What is left is the car beside the camera, at 3.5 m: it stays as it is on purpose.
	Check(New * 3 < Old * 2, "a third less at least, with one car still close enough for its finest level");

	std::printf("\n%s (%d failed)\n", Failures ? "FAIL" : "PASS", Failures);
	return Failures ? 1 : 0;
}
