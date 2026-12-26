#pragma once

// How much light a car's headlights give, and what of it a picture taken at night can show
// (docs/rendering/day-night-weather.md). No engine types: checked outside Unreal by tools/environment/headlight_test.cpp.
//
// A low beam of 12,000 cd gives 1,300 lux at 3 m, two of them twice that. At night the exposure is set on street lamps, about
// 25 lux: the ground in front of every car was a white patch and legs were white (23 December, eight night views of 32).
// The eye and a film camera live with it, a screen does not. So the light does not fall by the square of the distance: it is
// flat near the car and goes out at the end of its range, with two thirds of what it was left at 20 m.
#include <cmath>

namespace GTPHeadlight
{
/** Lux on a surface facing one lamp, as the engine works it out without the inverse square: Lux x (1 - (d/R)^2)^Falloff. */
inline float Soft(float DistanceCm, float Lux, float Falloff, float RadiusCm)
{
	const float Share = DistanceCm / RadiusCm;
	return Share >= 1.f ? 0.f : Lux * std::pow(1.f - Share * Share, Falloff);
}

/** The same with candelas: inverse square, windowed so that it ends at the radius. */
inline float InverseSquare(float DistanceCm, float Candela, float RadiusCm)
{
	const float Share = DistanceCm / RadiusCm;
	const float Window = Share >= 1.f ? 0.f : 1.f - Share * Share * Share * Share;
	const float Metres = 0.01f * DistanceCm;
	return Candela / (Metres * Metres) * Window * Window;
}

/** The share of it that lies on flat ground that far away, the lamp HeightCm above it. */
inline float OnGround(float DistanceCm, float HeightCm)
{
	return HeightCm / std::sqrt(DistanceCm * DistanceCm + HeightCm * HeightCm);
}

/** Luminance (nits) of a matt surface of this albedo, in middle greys of a picture exposed for Ev100 (0.125 x 2^EV100 nits). */
inline float InMiddleGreys(float Lux, float Albedo, float Ev100)
{
	return Lux * Albedo / 3.14159265f / (0.125f * std::pow(2.f, Ev100));
}
} // namespace GTPHeadlight
