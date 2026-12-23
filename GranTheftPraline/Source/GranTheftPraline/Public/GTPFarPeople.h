#pragma once

#include <cmath>

/**
 * How a distant passer-by moves (docs/gameplay/pedestrians-mass.md). He is one instance of a mesh whose material reads
 * his pose in two textures, one row per frame: the game only writes five numbers per person, and only when what he
 * does changes. The material shows the frame
 *     FirstFrame + fmod(max(time - StartTime, 0) * Rate * frame rate, Frames)
 * Engine-free, tested by tools/pedestrians/far_people_test.cpp.
 */
namespace GTPFarPeople
{
constexpr int CustomFloats = 5;

/** A loop in the textures. */
struct FClip
{
	float FirstFrame = 0.f;
	float Frames = 1.f;
};

/** The five numbers of a person, in the order the material reads them. */
struct FPlayback
{
	float FirstFrame = 0.f;
	float Frames = 1.f;
	float Rate = 1.f;
	float Looping = 1.f;
	float StartTime = 0.f;
};

/** Under this speed (cm/s) he stands. */
constexpr float StandingSpeed = 5.f;

/** His legs go no slower and no faster than this, whatever his speed: beyond it a walk looks like a film played too fast. */
constexpr float SlowestRate = 0.6f;
constexpr float FastestRate = 2.2f;

/** A walk is played again at another speed when it is off by more than this share: smaller changes do not show. */
constexpr float RateTolerance = 0.08f;

/** How fast the walk is played for his feet to stay where they land: a taller person makes longer steps. */
inline float WalkRate(float Speed, float ClipSpeed, float BodyScale)
{
	const float Natural = ClipSpeed * BodyScale;
	if (Natural <= 1.f)
	{
		return 1.f;
	}
	return std::fmin(std::fmax(Speed / Natural, SlowestRate), FastestRate);
}

/** Where he is in his loop, 0 to 1. */
inline float PhaseAt(const FPlayback& Shown, double Now, float FrameRate)
{
	if (Shown.Frames <= 0.f)
	{
		return 0.f;
	}
	const double Played = std::fmax(Now - static_cast<double>(Shown.StartTime), 0.0) * static_cast<double>(Shown.Rate) * static_cast<double>(FrameRate);
	return static_cast<float>(std::fmod(Played, static_cast<double>(Shown.Frames)) / static_cast<double>(Shown.Frames));
}

/** The frame the material shows. */
inline float FrameAt(const FPlayback& Shown, double Now, float FrameRate)
{
	return Shown.FirstFrame + PhaseAt(Shown, Now, FrameRate) * Shown.Frames;
}

/** A loop played from this phase on, now. */
inline FPlayback Play(const FClip& Clip, float Rate, float Phase, double Now, float FrameRate)
{
	FPlayback Out;
	Out.FirstFrame = Clip.FirstFrame;
	Out.Frames = Clip.Frames;
	Out.Rate = Rate;
	const double PerSecond = static_cast<double>(Rate) * static_cast<double>(FrameRate);
	const double Since = PerSecond > 0.0 ? static_cast<double>(Phase) * static_cast<double>(Clip.Frames) / PerSecond : 0.0;
	Out.StartTime = static_cast<float>(Now - Since);
	return Out;
}

/** Is what he is shown doing no longer what he does? */
inline bool MustChange(const FPlayback& Shown, const FClip& Clip, float Rate)
{
	return std::fabs(Shown.FirstFrame - Clip.FirstFrame) > 0.5f || std::fabs(Shown.Rate - Rate) > RateTolerance * Shown.Rate;
}

/** A place in the loop for each person, spread evenly whatever their number: no two neighbours walk in step. */
inline float FirstPhase(int Person)
{
	const double Spread = static_cast<double>(Person) * 0.6180339887498949;
	return static_cast<float>(Spread - std::floor(Spread));
}
}
