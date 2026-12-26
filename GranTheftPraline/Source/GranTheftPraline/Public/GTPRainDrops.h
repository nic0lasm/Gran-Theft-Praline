#pragma once

// Rain as falling lines around the camera. Written without engine types so tools/environment/rain_drops_test runs it.
//
// The first rain was a cylinder of 24 m round the camera with a texture of streaks: one texel of it was 10 cm wide and
// 1 cm high, so that a streak came out 10 to 30 cm wide and 20 to 70 cm long, grey and soft like a flake. Lit as a
// surface and laid over the picture, it was darker than the sky behind it.
//
// Here each drop is one thin quad. Its place is reckoned by the graphics card (tools/environment/shaders/rain_drop_*.hlsl)
// in a box that follows the camera: a drop falls in the world, not on the screen, and one that leaves the box by a side
// comes back by the other. This file has what the game hands to the card at each frame.
//
// Units: centimetres, seconds.

#include <cmath>

namespace GTPRainDrops
{
struct FVec
{
	double X = 0.0;
	double Y = 0.0;
	double Z = 0.0;
};

/** The part of a number after its whole, always from 0 up to 1. */
inline double Wrap(double Value)
{
	const double Part = Value - std::floor(Value);
	return Part < 1.0 ? Part : 0.0;
}

/** Shift of all the drops in the box (0 to 1 on each side of it): what they fell, less what the camera moved. */
inline FVec Phase(const FVec& Fall, double Seconds, const FVec& Camera, const FVec& Box)
{
	return {Wrap((Fall.X * Seconds - Camera.X) / Box.X), Wrap((Fall.Y * Seconds - Camera.Y) / Box.Y), Wrap((Fall.Z * Seconds - Camera.Z) / Box.Z)};
}

/** Speed of the camera, eased: a shake does not make the rain swing, and a jump (a cut, a new place) is not a speed. */
inline FVec CameraSpeed(const FVec& Before, const FVec& From, const FVec& To, double DeltaSeconds)
{
	constexpr double FastestCmS = 8000.0;
	constexpr double EaseSeconds = 0.12;
	if (DeltaSeconds <= 0.0)
	{
		return Before;
	}
	const FVec Now = {(To.X - From.X) / DeltaSeconds, (To.Y - From.Y) / DeltaSeconds, (To.Z - From.Z) / DeltaSeconds};
	if (Now.X * Now.X + Now.Y * Now.Y + Now.Z * Now.Z > FastestCmS * FastestCmS)
	{
		return FVec();
	}
	const double Share = 1.0 - std::exp(-DeltaSeconds / EaseSeconds);
	return {Before.X + (Now.X - Before.X) * Share, Before.Y + (Now.Y - Before.Y) * Share, Before.Z + (Now.Z - Before.Z) * Share};
}

/** The line a drop leaves in a picture taken in ShutterSeconds by a camera that moves too: it leans when he drives. */
inline FVec Streak(const FVec& Fall, const FVec& Camera, double ShutterSeconds, double LongestCm)
{
	FVec Line = {(Fall.X - Camera.X) * ShutterSeconds, (Fall.Y - Camera.Y) * ShutterSeconds, (Fall.Z - Camera.Z) * ShutterSeconds};
	const double Long = std::sqrt(Line.X * Line.X + Line.Y * Line.Y + Line.Z * Line.Z);
	if (Long > LongestCm)
	{
		const double Cut = LongestCm / Long;
		Line = {Line.X * Cut, Line.Y * Cut, Line.Z * Cut};
	}
	return Line;
}

/**
 * Light of the sky seen through a drop (nits): a share of the middle grey of the exposure, so that a line shows as much
 * whatever the hour. Little of it at night: the street lamps light the drops by themselves.
 */
inline float SkyGlow(float ExposureEV100, float Night, float DayShare, float NightShare)
{
	return 0.125f * std::exp2(ExposureEV100) * (DayShare + (NightShare - DayShare) * std::fmin(std::fmax(Night, 0.f), 1.f));
}

/** Always the same drops, from one game to the next: a small generator of numbers from 0 to 1. */
struct FSeeds
{
	unsigned int State = 20261226u;

	float Next()
	{
		State = State * 1664525u + 1013904223u;
		return static_cast<float>((State >> 8) & 0xffffu) / 65536.f;
	}
};
}
