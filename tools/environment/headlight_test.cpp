// Checks the headlights (GTPHeadlightLogic.h) with the values of DefaultGame.ini. Exit code 0 when they hold.
// Build: g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/environment/headlight_test.cpp -o headlight_test
// Run from the root of the repository.
#include "GTPHeadlightLogic.h"

#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <string>

static int Failures = 0;
#define CHECK(Cond) do { if (!(Cond)) { std::printf("FAIL %s:%d %s\n", __FILE__, __LINE__, #Cond); ++Failures; } } while (false)

static float Setting(const char* Name)
{
	std::ifstream File("GranTheftPraline/Config/DefaultGame.ini");
	const std::string Key = std::string(Name) + "=";
	for (std::string Line; std::getline(File, Line);)
	{
		if (Line.compare(0, Key.size(), Key) == 0)
		{
			return std::strtof(Line.c_str() + Key.size(), nullptr);
		}
	}
	std::printf("FAIL no %s in DefaultGame.ini\n", Name);
	++Failures;
	return 0.f;
}

int main()
{
	using namespace GTPHeadlight;
	const float Lux = Setting("HeadlightLux");
	const float Falloff = Setting("HeadlightFalloff");
	const float Candela = Setting("HeadlightCandela");
	const float Radius = Setting("HeadlightRadius");
	constexpr float NightEv = 3.5f;    // ExposureCurve, sun 18 degrees under the horizon
	constexpr float LampCm = 60.f;

	auto Both = [&](float Cm) { return 2.f * Soft(Cm, Lux, Falloff, Radius); };
	auto BothBefore = [&](float Cm) { return 2.f * InverseSquare(Cm, Candela, Radius); };

	// Three metres in front of a car: jeans (0.1), skin (0.35) and asphalt (0.12) keep their colour. Eight middle greys are
	// about where the tone curve has nothing left but white.
	CHECK(InMiddleGreys(Both(300.f), 0.10f, NightEv) < 2.f);
	CHECK(InMiddleGreys(Both(300.f), 0.35f, NightEv) < 6.f);
	CHECK(InMiddleGreys(Both(300.f) * OnGround(300.f, LampCm), 0.12f, NightEv) < 1.f);
	// The defect: with the inverse square, they did not.
	CHECK(InMiddleGreys(BothBefore(300.f), 0.10f, NightEv) > 50.f);
	CHECK(InMiddleGreys(BothBefore(300.f) * OnGround(300.f, LampCm), 0.12f, NightEv) > 8.f);

	// Far away the road is lit as before, within a third.
	for (float Cm = 2000.f; Cm <= 2500.f; Cm += 100.f)
	{
		CHECK(Both(Cm) > 0.66f * BothBefore(Cm));
	}
	// It never grows with the distance, and nothing is left at the end of the range.
	for (float Cm = 100.f; Cm <= Radius; Cm += 100.f)
	{
		CHECK(Both(Cm) <= Both(Cm - 100.f));
	}
	CHECK(Both(Radius) <= 0.f);

	// Tail light, braking: somebody one metre behind the car is tinted, not painted (view 28 of 24 December), and the red
	// on the ground two metres away can still be seen.
	const float Boost = Setting("BrakeLightBoost");
	const float TailRadius = Setting("TailLightRadius");
	auto Braking = [&](float Cm) { return Boost * Soft(Cm, Setting("TailLightLux"), Setting("TailLightFalloff"), TailRadius); };
	auto BrakingBefore = [&](float Cm) { return Boost * InverseSquare(Cm, Setting("TailLightCandela"), TailRadius); };
	CHECK(InMiddleGreys(Braking(70.f), 0.35f, NightEv) < 1.5f);
	CHECK(InMiddleGreys(BrakingBefore(70.f), 0.35f, NightEv) > 15.f);
	CHECK(Braking(200.f) < BrakingBefore(200.f) && Braking(200.f) > 0.15f * BrakingBefore(200.f));
	std::printf("tail light, braking: 0.7 m %.0f lux (was %.0f), 2 m %.0f (%.0f)\n", Braking(70.f), BrakingBefore(70.f), Braking(200.f), BrakingBefore(200.f));

	std::printf("headlights, two lamps: 3 m %.0f lux (was %.0f), 10 m %.0f (%.0f), 20 m %.0f (%.0f), 30 m %.0f (%.0f)\n", Both(300.f), BothBefore(300.f),
		Both(1000.f), BothBefore(1000.f), Both(2000.f), BothBefore(2000.f), Both(3000.f), BothBefore(3000.f));
	return Failures == 0 ? 0 : 1;
}
