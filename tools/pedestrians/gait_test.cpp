// A passer-by goes from standing to walking without a jump, his steps are as long as his speed asks, and the speed of
// a loop is read on its feet (GTPGait.h).
// g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/pedestrians/gait_test.cpp

#include "GTPGait.h"

#include <cstdio>

static int Failures = 0;

static void Check(bool bOk, const char* What, double Value)
{
	std::printf("%s %s (%.3f)\n", bOk ? "ok  " : "FAIL", What, Value);
	Failures += bOk ? 0 : 1;
}

static float WeightOf(const GTPGait::FLoops& Loops, int Clip)
{
	for (const GTPGait::FLoop& L : Loops.Get())
	{
		if (L.Clip == Clip)
		{
			return L.Weight;
		}
	}
	return 0.f;
}

static float Sum(const GTPGait::FLoops& Loops)
{
	float Out = 0.f;
	for (const GTPGait::FLoop& L : Loops.Get())
	{
		Out += L.Weight;
	}
	return Out;
}

int main()
{
	using namespace GTPGait;
	constexpr int Stand = 0, Walk = 1, Run = 2, Hands = 3, Fear = 4;
	constexpr float Dt = 1.f / 60.f;
	FLoops Loops;
	const FAsk Standing{Stand, 5.f, 1.f, 1.f, 0.3f};
	Loops.Ask(&Standing, 1, 0.25f);
	Check(WeightOf(Loops, Stand) == 1.f, "the first loop is shown at once", WeightOf(Loops, Stand));

	const FAsk Walking[] = {{Walk, 1.1f, 0.9f, 0.85f, 0.f}, {Stand, 5.f, 1.f, 0.15f, 0.f}};
	float Most = 0.f, Least = 2.f, Greatest = 0.f, Before = 0.f;
	int Frames = 0;
	while (Frames < 60 && !(Frames > 0 && Loops.IsSettled()))
	{
		Loops.Ask(Walking, 2, 0.25f);
		Loops.Advance(Dt);
		Most = std::max(Most, std::fabs(WeightOf(Loops, Walk) - Before));
		Before = WeightOf(Loops, Walk);
		Least = std::min(Least, Sum(Loops));
		Greatest = std::max(Greatest, Sum(Loops));
		++Frames;
	}
	Check(Most < 0.08f, "no jump from standing to walking: the most a loop gains in a frame", Most);
	Check(Least > 0.98f && Greatest < 1.02f, "the loops add up to one all along", Greatest - Least);
	Check(Frames > 8 && Frames < 20, "it takes a quarter of a second (frames)", Frames);

	// Everything in a row, faster than the changes: never more loops than there are places, never nothing shown.
	bool bShown = true;
	for (int i = 0; i < 2000; ++i)
	{
		const int Clip = (i / 3 * 7) % 5;
		const FAsk One{Clip, 1.f, 1.f, 1.f, 0.5f};
		Loops.Ask(&One, 1, 0.25f);
		Loops.Advance(Dt);
		bShown &= Loops.IsShowing() && WeightOf(Loops, Clip) > 0.f;
		for (const FLoop& L : Loops.Get())
		{
			bShown &= L.Time >= 0.f && L.Time <= L.Length;
		}
	}
	Check(bShown, "asked for something else every three frames, the last asked is always coming", 1.0);
	(void)Run;
	(void)Hands;
	(void)Fear;

	// The feet stay where they land: speed = loop x rate x share, from a stroll to a brisk walk.
	float Off = 0.f, Slowest = 9.f, Quickest = 0.f;
	for (float Speed = 30.f; Speed <= 260.f; Speed += 5.f)
	{
		const FStride S = StrideFor(Speed, 200.f);
		Off = std::max(Off, std::fabs(200.f * S.Rate * S.Share - Speed));
		Slowest = std::min(Slowest, S.Rate);
		Quickest = std::max(Quickest, S.Rate);
	}
	Check(Off < 0.5f, "feet slide at most (cm/s)", Off);
	Check(Slowest >= 0.74f && Quickest <= 1.6f, "nobody walks in slow motion nor in a hurry (slowest, of the loop)", Slowest);

	// The speed of a loop read on its feet: 187 cm/s, a foot down three fifths of the time, the reading a little rough.
	FFootSpeed Read;
	constexpr float Natural = 187.f, Cycle = 1.1f;
	unsigned Seed = 7;
	int Needed = 0;
	for (int i = 0; i < 20000 && !Read.IsKnown(); ++i, ++Needed)
	{
		const float Rate = 0.8f, Share = 0.85f;
		const auto Foot = [&](float T, float& Ahead, float& Height)
		{
			const float P = std::fmod(T * Rate, Cycle) / Cycle;
			const float Step = Natural * Cycle * 0.6f;
			Seed = Seed * 1664525u + 1013904223u;
			const float Rough = static_cast<float>(Seed >> 24) / 256.f * 0.2f;
			if (P < 0.6f)
			{
				Ahead = Share * (Step * 0.5f - Step * P / 0.6f) + Rough;
				Height = 9.f + Rough;
			}
			else
			{
				Ahead = Share * (-Step * 0.5f + Step * (P - 0.6f) / 0.4f) + Rough;
				Height = 9.f + 14.f * std::sin((P - 0.6f) / 0.4f * 3.14159f);
			}
		};
		float A = 0.f, H = 0.f, B = 0.f, I = 0.f;
		Foot(static_cast<float>(i) * Dt, A, H);
		Foot(static_cast<float>(i + 1) * Dt, B, I);
		Read.Add(A, H, B, I, Dt, Rate, Share);
	}
	Check(std::fabs(Read.Get(0.f) - Natural) < 8.f, "speed of a loop read on its feet (187 cm/s)", Read.Get(0.f));
	Check(Needed < 900, "frames it takes with one person", Needed);

	Read.Set(206.f);
	Check(Read.IsKnown() && Read.Get(140.f) == 206.f, "a loop whose speed is known beforehand", Read.Get(140.f));
	{
		// Who runs from a shot goes 320 cm/s, with a loop made for 515: neither in slow motion nor on ice.
		float Off = 0.f, Slow = 10.f, Fast = 0.f;
		for (float Speed = 260.f; Speed <= 520.f; Speed += 10.f)
		{
			const FStride R = RunFor(Speed, 515.f);
			Off = std::max(Off, std::fabs(R.Rate * R.Share * 515.f - Speed));
			Slow = std::min(Slow, R.Rate);
			Fast = std::max(Fast, R.Rate);
		}
		Check(Off < 1.f && Slow > 0.8f && Fast < 1.1f, "a run at any speed of those who run (slowest it is played)", Slow);
	}

	// Bodies whose own loop walks 15 % slower or faster than the middle of all: their pace comes to the ground, and stays.
	for (const float Own : {150.f, 178.f, 205.f})
	{
		FTrim Trim;
		float Slide = 0.f, Kept = 0.f;
		unsigned Draw = 11;
		for (int i = 0; i < 60 * 40; ++i)
		{
			const FStride S = StrideFor(135.f, 178.f / Trim.Get());
			Draw = Draw * 1664525u + 1013904223u;
			const float Rough = (static_cast<float>(Draw >> 24) / 256.f - 0.5f) * 40.f;
			const float Back = Own * S.Rate * S.Share + Rough;
			Trim.Add(Back, 135.f);
			Slide = i > 60 * 10 ? std::max(Slide, std::fabs(Own * S.Rate * S.Share - 135.f)) : Slide;
			Kept = Trim.Get();
		}
		Check(Slide < 5.f, "each body at its own pace: feet off the ground's speed after ten seconds (cm/s)", Slide);
		Check(std::fabs(Kept - 178.f / Own) < 0.04f, "what its loop needs is found", Kept);
	}

	// The ball of a foot seen in the street: feet that stay where they land, feet that slip, and an ankle that rolls.
	const auto SlipOf = [](float Feet, float Speed, float Turn, float& Across, int& Steps)
	{
		FPlanted Foot;
		FPlanted::FStep Step;
		float Along = 0.f, At = 0.f, Ahead = 30.f;
		Across = 0.f;
		Steps = 0;
		constexpr float Down = 0.62f, Up = 0.4f;
		for (int i = 0; i < 60 * 60; ++i)
		{
			const float Frame = i % 7 == 0 ? 0.024f : 0.0155f;
			const float T = std::fmod(static_cast<float>(i) * 0.0167f, Down + Up);
			At += Speed * Frame;
			const bool bOn = T < Down;
			Ahead += (bOn ? -Feet : Feet * Down / Up) * Frame;
			const float Height = bOn ? 2.f : 2.f + 1.2f * std::sin((T - Down) / Up * 3.14159f);
			if (Foot.Look(At + Ahead, bOn ? Turn * T : 0.f, Height, 1.f, 0.f, Speed, Frame, Step))
			{
				Along += Step.Along;
				Across += Step.Across;
				++Steps;
			}
		}
		Along /= static_cast<float>(std::max(Steps, 1));
		Across /= static_cast<float>(std::max(Steps, 1));
		return Along;
	};
	float Across = 0.f;
	int Steps = 0;
	const float Still = SlipOf(135.f, 135.f, 0.f, Across, Steps);
	Check(std::fabs(Still) < 0.5f && Across < 0.5f, "feet that stay where they land slip by (cm a step)", Still);
	Check(Steps > 50, "every step is seen, though the foot passes near the ground in the air", Steps);
	const float Slow = SlipOf(115.f, 135.f, 0.f, Across, Steps);
	Check(std::fabs(Slow - 20.f * 0.62f) < 1.5f, "feet 20 cm/s too slow slip forward by (cm a step)", Slow);
	SlipOf(135.f, 135.f, 15.f, Across, Steps);
	Check(std::fabs(Across - 15.f * 0.62f) < 1.5f, "pushed aside at 15 cm/s they slip across by (cm a step)", Across);

	// Turning on the spot: the short way round, over a second or so, and at rest at the end.
	float Yaw = 170.f, Fastest = 0.f, Turned = 0.f;
	int Taken = 0;
	for (; Taken < 600 && std::fabs(Yaw - 340.f) > 2.f; ++Taken)
	{
		const float Next = TurnTo(Yaw, -20.f, 1.f / 60.f, 4.f, 170.f);
		Fastest = std::max(Fastest, std::fabs(Next - Yaw) * 60.f);
		Turned += Next - Yaw;
		Yaw = Next;
	}
	Check(Turned > 160.f && Turned < 175.f && Fastest < 171.f, "he turns round the short way, no faster than he can (degrees a second)", Fastest);
	Check(Taken > 60 && Taken < 150, "in one to two seconds (frames)", Taken);
	Check(TurnTo(10.f, 350.f, 1.f / 60.f, 8.f, 330.f) < 10.f && std::fabs(TurnTo(-179.f, 179.f, 1.f, 8.f, 330.f) + 181.f) < 0.01f, "across the back of the compass too", TurnTo(-179.f, 179.f, 1.f, 8.f, 330.f));
	Check(TurningSteps(10.f).Share == 0.f && TurningSteps(-170.f).Share > 0.3f && TurningSteps(900.f).Share <= 0.45f, "he lifts his feet for it, not to look round", TurningSteps(-170.f).Share);

	std::printf(Failures ? "%d FAILED\n" : "all good\n", Failures);
	return Failures ? 1 : 0;
}
