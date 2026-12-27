// The rain's lines outside Unreal: the rules of GTPRainDrops.h and the two shader bodies, compiled here as they are.
// ./rain_drops_test            checks
// ./rain_drops_test out.ppm [speed m/s] [night]    and draws a picture of the rain in front of a street of four greys
#include "GTPRainDrops.h"

#include <algorithm>
#include <cstdio>
#include <cstdlib>
#include <vector>

struct float2 { float x, y; };
struct float3 { float x, y, z; };
static float3 operator+(float3 a, float3 b) { return {a.x + b.x, a.y + b.y, a.z + b.z}; }
static float3 operator-(float3 a, float3 b) { return {a.x - b.x, a.y - b.y, a.z - b.z}; }
static float3 operator*(float3 a, float3 b) { return {a.x * b.x, a.y * b.y, a.z * b.z}; }
static float3 operator*(float3 a, double b) { const float f = static_cast<float>(b); return {a.x * f, a.y * f, a.z * f}; }
static float3 operator/(float3 a, double b) { return a * (1.0 / b); }
static float3 operator-(float3 a, double b) { const float f = static_cast<float>(b); return {a.x - f, a.y - f, a.z - f}; }
static float frac(double v) { return static_cast<float>(v - std::floor(v)); }
static float3 frac(float3 v) { return {frac(v.x), frac(v.y), frac(v.z)}; }
static float saturate(double v) { return static_cast<float>(std::min(std::max(v, 0.0), 1.0)); }
static float3 saturate(float3 v) { return {saturate(v.x), saturate(v.y), saturate(v.z)}; }
static float3 abs(float3 v) { return {std::fabs(v.x), std::fabs(v.y), std::fabs(v.z)}; }
static float abs(double v) { return static_cast<float>(std::fabs(v)); }
static float length(float3 v) { return std::sqrt(v.x * v.x + v.y * v.y + v.z * v.z); }
static float max(double a, double b) { return static_cast<float>(std::max(a, b)); }
static float3 cross(float3 a, float3 b) { return {a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x}; }

#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Wconversion"
static float3 Place(float3 Seed, float Pick, float2 Corner, float3 Rel, float3 Phase, float3 Line, float3 Box, float PixelAt1, float Thick, float Amount)
{
#include "shaders/rain_drop_place.hlsl"
}
static float Light(float2 Corner, float3 Rel, float3 Box, float PixelAt1, float Thick, float Strength, float Nearest)
{
#include "shaders/rain_drop_light.hlsl"
}
#pragma GCC diagnostic pop

using GTPRainDrops::FVec;

static int Failed = 0;
static void Check(bool bGood, const char* What)
{
	std::printf("%s  %s\n", bGood ? "ok  " : "FAIL", What);
	Failed += bGood ? 0 : 1;
}
static float3 Small(const FVec& V) { return {static_cast<float>(V.X), static_cast<float>(V.Y), static_cast<float>(V.Z)}; }

// Values of DefaultGame.ini.
static const FVec Box = {2400.0, 2400.0, 1600.0};
static const FVec Fall = {-70.0, 40.0, -850.0};
static const double Shutter = 0.03, Longest = 55.0;
static const float Thick = 0.3f, Strength = 0.6f, Nearest = 100.f;
static const int Drops = 22000;
static const float TanHalf = 0.81f;  // 78 degrees across
static const int Wide = 1920, High = 1080;
static const float PixelAt1 = 2.f * TanHalf / static_cast<float>(Wide);

struct FDrop { float3 Seed; float Pick; };

static std::vector<FDrop> MakeDrops()
{
	std::vector<FDrop> All;
	GTPRainDrops::FSeeds Seeds;
	for (int i = 0; i < Drops; ++i)
	{
		const float A = Seeds.Next(), B = Seeds.Next(), C = Seeds.Next(), D = Seeds.Next();
		All.push_back({{A, B, C}, D});
	}
	return All;
}

/** Camera at Eye looking along +X. Adds the opacity of every line; returns how many pixels were touched. */
static long Draw(const std::vector<FDrop>& All, const FVec& Eye, const FVec& Moving, double Seconds, float Amount, std::vector<float>& Picture)
{
	const float3 P = Small(GTPRainDrops::Phase(Fall, Seconds, Eye, Box));
	const float3 L = Small(GTPRainDrops::Streak(Fall, Moving, Shutter, Longest));
	long Touched = 0;
	for (const FDrop& D : All)
	{
		float3 Q[4];
		float Sx[4], Sy[4];
		bool bAhead = true;
		for (int c = 0; c < 4; ++c)
		{
			Q[c] = Place(D.Seed, D.Pick, {static_cast<float>(c & 1), static_cast<float>(c >> 1)}, {0.f, 0.f, 0.f}, P, L, Small(Box), PixelAt1, Thick, Amount);
			bAhead = bAhead && Q[c].x > 5.f;
			Sx[c] = (Q[c].y / Q[c].x / TanHalf * 0.5f + 0.5f) * Wide;
			Sy[c] = (0.5f - Q[c].z / Q[c].x / TanHalf * 0.5f * Wide / High) * High;
		}
		if (!bAhead)
		{
			continue;
		}
		// Corner 0,0 is the origin, 1,0 across, 0,1 along: solved for each pixel of the bounds (the quad is nearly flat to the view).
		const float Ax = Sx[1] - Sx[0], Ay = Sy[1] - Sy[0], Bx = Sx[2] - Sx[0], By = Sy[2] - Sy[0];
		const float Det = Ax * By - Ay * Bx;
		if (std::fabs(Det) < 1e-4f)
		{
			continue;
		}
		const int X0 = std::max(0, static_cast<int>(*std::min_element(Sx, Sx + 4))), X1 = std::min(Wide - 1, static_cast<int>(*std::max_element(Sx, Sx + 4)) + 1);
		const int Y0 = std::max(0, static_cast<int>(*std::min_element(Sy, Sy + 4))), Y1 = std::min(High - 1, static_cast<int>(*std::max_element(Sy, Sy + 4)) + 1);
		for (int y = Y0; y <= Y1; ++y)
		{
			for (int x = X0; x <= X1; ++x)
			{
				const float Px = static_cast<float>(x) + 0.5f - Sx[0], Py = static_cast<float>(y) + 0.5f - Sy[0];
				const float U = (Px * By - Py * Bx) / Det, V = (Ax * Py - Ay * Px) / Det;
				if (U < 0.f || U > 1.f || V < 0.f || V > 1.f)
				{
					continue;
				}
				const float3 Rel = Q[0] + (Q[1] - Q[0]) * U + (Q[2] - Q[0]) * V;
				Picture[static_cast<size_t>(y * Wide + x)] += Light({U, V}, Rel, Small(Box), PixelAt1, Thick, Strength, Nearest);
				++Touched;
			}
		}
	}
	return Touched;
}

int main(int Count, char** Args)
{
	const std::vector<FDrop> All = MakeDrops();
	const float3 Zero = {0.f, 0.f, 0.f};

	// A drop falls in the world whatever the camera does.
	{
		double Worst = 0.0;
		int Jumps = 0;
		const double Step = 1.0 / 60.0;
		for (int i = 0; i < 400; ++i)
		{
			const FDrop& D = All[static_cast<size_t>(i)];
			for (int f = 0; f < 120; ++f)
			{
				const double T0 = 4000.0 + f * Step, T1 = T0 + Step;
				const FVec Eye0 = {120000.0 + 1400.0 * T0, -50000.0, 300.0}, Eye1 = {120000.0 + 1400.0 * T1, -50000.0, 300.0};
				const float3 L = {0.f, 0.f, -20.f};
				const float3 A = Place(D.Seed, 0.f, {0.5f, 0.5f}, Zero, Small(GTPRainDrops::Phase(Fall, T0, Eye0, Box)), L, Small(Box), PixelAt1, Thick, 1.f);
				const float3 B = Place(D.Seed, 0.f, {0.5f, 0.5f}, Zero, Small(GTPRainDrops::Phase(Fall, T1, Eye1, Box)), L, Small(Box), PixelAt1, Thick, 1.f);
				const double Dx = B.x + Eye1.X - A.x - Eye0.X, Dy = B.y + Eye1.Y - A.y - Eye0.Y, Dz = B.z + Eye1.Z - A.z - Eye0.Z;
				const double Off = std::fabs(Dx - Fall.X * Step) + std::fabs(Dy - Fall.Y * Step) + std::fabs(Dz - Fall.Z * Step);
				if (Off > 100.0)
				{
					// Changed side: nothing of it may show, before nor after.
					++Jumps;
					const float Shown = Light({0.5f, 0.5f}, A, Small(Box), PixelAt1, Thick, 1.f, Nearest) + Light({0.5f, 0.5f}, B, Small(Box), PixelAt1, Thick, 1.f, Nearest);
					Worst = std::max(Worst, Shown > 0.25f ? 1000.0 : 0.0);
				}
				else
				{
					Worst = std::max(Worst, Off);
				}
			}
		}
		std::printf("      worst step off %.2f cm, %d changes of side\n", Worst, Jumps);
		Check(Worst < 1.0 && Jumps > 50, "a drop falls in the world at 50 km/h, and changes side unseen");
	}

	// A line is thin: about one pixel of core at any distance, never a flake.
	{
		float Thinnest = 1e9f, Widest = 0.f, WidestCm = 0.f, Flattest = 1e9f;
		const float3 L = Small(GTPRainDrops::Streak(Fall, FVec(), Shutter, Longest));
		for (const FDrop& D : All)
		{
			const float3 A = Place(D.Seed, D.Pick, {0.f, 0.5f}, Zero, Zero, L, Small(Box), PixelAt1, Thick, 1.f);
			const float3 B = Place(D.Seed, D.Pick, {1.f, 0.5f}, Zero, Zero, L, Small(Box), PixelAt1, Thick, 1.f);
			const float3 C = Place(D.Seed, D.Pick, {0.5f, 0.f}, Zero, Zero, L, Small(Box), PixelAt1, Thick, 1.f);
			const float3 E = Place(D.Seed, D.Pick, {0.5f, 1.f}, Zero, Zero, L, Small(Box), PixelAt1, Thick, 1.f);
			const float Far = length((A + B) * 0.5);
			if (Far < 2.f * Nearest)
			{
				continue;
			}
			const float Cm = length(B - A) * 0.5f;  // half of the profile's full width: where it shows more than half
			Thinnest = std::min(Thinnest, Cm / (Far * PixelAt1));
			Widest = std::max(Widest, Cm / (Far * PixelAt1));
			WidestCm = std::max(WidestCm, Cm);
			Flattest = std::min(Flattest, length(E - C) / Cm);
		}
		std::printf("      core %.1f to %.1f pixels, %.1f cm at most, at least %.0f times longer than wide\n", Thinnest, Widest, WidestCm, Flattest);
		Check(Thinnest > 1.f && Widest < 3.f, "one to three pixels wide wherever it is");
		Check(WidestCm < 3.f && Flattest > 6.f, "never a flake: under 3 cm, six times longer than wide at least");
	}

	// It leans when he drives, and stays a line when he goes fast.
	{
		const FVec Still = GTPRainDrops::Streak(Fall, FVec(), Shutter, Longest);
		const FVec Fast = GTPRainDrops::Streak(Fall, {1400.0, 0.0, 0.0}, Shutter, Longest);
		const FVec Flat = GTPRainDrops::Streak(Fall, {4000.0, 0.0, 0.0}, Shutter, Longest);
		Check(std::fabs(Still.X) < 0.2 * std::fabs(Still.Z), "nearly upright on foot");
		Check(std::fabs(Fast.X) > std::fabs(Fast.Z), "leans past 45 degrees at 50 km/h");
		Check(std::sqrt(Flat.X * Flat.X + Flat.Y * Flat.Y + Flat.Z * Flat.Z) < Longest + 0.01, "no longer than its limit");
	}

	// The camera's speed: followed, but neither a shake nor a cut.
	{
		FVec Speed, From;
		for (int i = 0; i < 60; ++i)
		{
			const FVec To = {From.X + 1400.0 / 60.0, From.Y + (i % 2 ? 3.0 : -3.0), 0.0};
			Speed = GTPRainDrops::CameraSpeed(Speed, From, To, 1.0 / 60.0);
			From = To;
		}
		Check(std::fabs(Speed.X - 1400.0) < 30.0 && std::fabs(Speed.Y) < 40.0, "the camera's speed is found in a second, without its shakes");
		Speed = GTPRainDrops::CameraSpeed(Speed, From, {90000.0, 0.0, 0.0}, 1.0 / 60.0);
		Check(Speed.X == 0.0, "a cut is not a speed");
	}

	// Nothing on the lens, nothing at the sides of the box, less when it rains less.
	{
		const float3 B = Small(Box);
		Check(Light({0.5f, 0.5f}, {90.f, 0.f, 0.f}, B, PixelAt1, Thick, 1.f, Nearest) == 0.f, "nothing within a metre");
		Check(Light({0.5f, 0.5f}, {1199.f, 0.f, 0.f}, B, PixelAt1, Thick, 1.f, Nearest) < 0.01f, "nothing left at the side of the box");
		std::vector<float> Storm(static_cast<size_t>(Wide * High)), Rain(static_cast<size_t>(Wide * High)), None(static_cast<size_t>(Wide * High));
		const long Full = Draw(All, FVec(), FVec(), 12.0, 1.f, Storm);
		const long Less = Draw(All, FVec(), FVec(), 12.0, 0.7f, Rain);
		std::printf("      pixels drawn: storm %ld, rain %ld (a whole picture: %d)\n", Full, Less, Wide * High);
		Check(Draw(All, FVec(), FVec(), 12.0, 0.f, None) == 0, "no rain, nothing drawn");
		Check(Less < 0.8 * Full && Less > 0.5 * Full, "seven tenths of the rain, about seven tenths of the lines");
		Check(Full < Wide * High / 2, "a storm draws less than half a picture (the cylinder drew two, both lit)");
	}

	// Its light follows the exposure, and leaves the night to the lamps.
	Check(GTPRainDrops::SkyGlow(12.f, 0.f, 0.5f, 0.05f) > 200.f && GTPRainDrops::SkyGlow(2.f, 1.f, 0.5f, 0.05f) < 0.05f, "light of the sky by day, next to none at night");

	if (Count > 1)
	{
		const double Speed = Count > 2 ? std::atof(Args[2]) * 100.0 : 0.0;
		std::vector<float> Rain(static_cast<size_t>(Wide * High));
		Draw(All, FVec(), {Speed, 0.0, 0.0}, 12.0, 0.7f, Rain);
		std::FILE* Out = std::fopen(Args[1], "wb");
		if (!Out)
		{
			return 1;
		}
		std::fprintf(Out, "P6\n%d %d\n255\n", Wide, High);
		for (int y = 0; y < High; ++y)
		{
			for (int x = 0; x < Wide; ++x)
			{
				// Four greys of a street, in shares of white: sky, light front, dark front, black doorway.
				const float Behind = y > High * 3 / 4 ? 0.06f : (x < Wide / 4 ? 0.8f : (x < Wide / 2 ? 0.25f : (x < Wide * 3 / 4 ? 0.06f : 0.01f)));
				const float Lit = Behind + Rain[static_cast<size_t>(y * Wide + x)] * 0.35f;
				const unsigned char C = static_cast<unsigned char>(255.f * std::pow(std::min(Lit, 1.f), 1.f / 2.2f));
				const unsigned char Pixel[3] = {C, C, C};
				std::fwrite(Pixel, 1, 3, Out);
			}
		}
		std::fclose(Out);
	}
	std::printf(Failed ? "FAILED\n" : "PASS\n");
	return Failed ? 1 : 0;
}
