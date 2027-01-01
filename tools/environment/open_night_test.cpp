// Checks the night of the open places (GTPOpenNight.h): where the lights hang, what the glow of the city keeps of itself.
// Exit code 0 when it holds.
// Build: g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/environment/open_night_test.cpp -o open_night_test
#include "GTPOpenNight.h"

#include <cmath>
#include <cstdio>

static int Failures = 0;
#define CHECK(Cond) do { if (!(Cond)) { std::printf("FAIL %s:%d %s\n", __FILE__, __LINE__, #Cond); ++Failures; } } while (false)

static bool Near(double A, double B, double Tolerance = 1e-3)
{
	return std::fabs(A - B) <= Tolerance;
}

int main()
{
	using namespace GTPOpenNight;

	// 100 m of road going south, a light every 20 m: five, in turn on each side, none at the very ends.
	const std::vector<FSpot> Road = Along({ 0.0, 0.0, 100.0 }, { 0.0, 10000.0, 0.0 }, 2000.0, 800.0, 700.0);
	CHECK(Road.size() == 5);
	for (std::size_t i = 0; i < Road.size(); ++i)
	{
		CHECK(Near(Road[i].Y, 1000.0 + 2000.0 * static_cast<double>(i)));
		CHECK(Near(std::fabs(Road[i].X), 700.0));
		CHECK(i == 0 || Road[i].X * Road[i - 1].X < 0.0);
		// 8 m over a ground that goes down by a metre.
		CHECK(Near(Road[i].Z, 800.0 + 100.0 - Road[i].Y / 100.0));
	}

	// At a slant: the lights stay at 7 m of the line, whatever its heading.
	const std::vector<FSpot> Slant = Along({ 0.0, 0.0, 0.0 }, { 3000.0, 4000.0, 0.0 }, 2000.0, 0.0, 700.0);
	CHECK(Slant.size() == 3);
	for (const FSpot& Spot : Slant)
	{
		CHECK(Near(std::fabs(Spot.X * 0.8 - Spot.Y * 0.6), 700.0));
	}

	// A short line has one light, on it. No line, or no spacing: none, and no endless loop.
	const std::vector<FSpot> Short = Along({ 0.0, 0.0, 0.0 }, { 500.0, 0.0, 0.0 }, 2000.0, 800.0, 700.0);
	CHECK(Short.size() == 1 && Near(Short[0].X, 250.0) && Near(Short[0].Y, 0.0));
	CHECK(Along({ 1.0, 1.0, 0.0 }, { 1.0, 1.0, 0.0 }, 2000.0, 800.0, 700.0).empty());
	CHECK(Along({ 0.0, 0.0, 0.0 }, { 5000.0, 0.0, 0.0 }, 0.0, 800.0, 700.0).empty());

	// The glow: whole in clear air, less as the fog thickens, but what the eye gets through thick air still grows.
	CHECK(Near(GlowShare(0.005f, 0.005f), 1.0) && Near(GlowShare(0.001f, 0.005f), 1.0) && Near(GlowShare(0.02f, 0.f), 1.0));
	float Last = 1.f;
	for (float Density = 0.006f; Density < 0.3f; Density *= 1.5f)
	{
		const float Share = GlowShare(Density, 0.005f);
		CHECK(Share < Last && Share > 0.f);
		CHECK(Share * Density > Last * Density / 1.5f);
		Last = Share;
	}
	// The steps are fine enough not to be seen, and a fog that does not change gives the same value.
	for (float Share = 0.f; Share <= 1.f; Share += 0.01f)
	{
		CHECK(std::fabs(Stepped(Share) - Share) <= 1.f / 128.f + 1e-6f);
		CHECK(Near(Stepped(Stepped(Share)), Stepped(Share), 1e-9));
	}

	std::printf(Failures ? "%d failure(s)\n" : "open night: ok\n", Failures);
	return Failures ? 1 : 0;
}
