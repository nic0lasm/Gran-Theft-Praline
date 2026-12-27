#pragma once

#include <cmath>

/**
 * Where the lit discs of the cars' traffic light stand. SM_TrafficLight_Vehicle_A carries two heads of three lenses, one on
 * each side of its pole, turned outwards by 38 degrees: a disc on its axis floats half a metre before the pole.
 * In the mesh's frame, its front +X, centimetres. No engine types: tested by tools/vehicles/walk_signal_test.
 */
namespace GTPCarSignal
{
struct FLens
{
	double X;
	double Y;
	double Z;
	/** Where it looks, from +X (degrees). */
	double Yaw;
};

/** Measured on the mesh on 27 December. */
constexpr double HeadYaw = 37.7;
constexpr double LensHeights[3] = {297.9, 237.4, 178.7};
/** From the pole's axis: along the way the head looks, to the top of the dome of its glass, and across it. */
constexpr double GlassAhead = 39.1;
constexpr double GlassAside = 28.8;
/** A disc fills the glass, inside its visor, and stands just before it. */
constexpr double DiscDiameter = 34.0;
constexpr double DiscThick = 2.0;
constexpr double DiscAhead = 39.2;

/** The disc of a head (0: on the side of +Y, 1: the other) for a light (0 red, 1 amber, 2 green). */
inline FLens LensAt(int Head, int Light)
{
	const double Side = Head == 0 ? 1.0 : -1.0;
	const double Turn = HeadYaw * 3.14159265358979 / 180.0;
	return {DiscAhead * std::cos(Turn) - GlassAside * std::sin(Turn), Side * (DiscAhead * std::sin(Turn) + GlassAside * std::cos(Turn)),
		LensHeights[Light < 0 ? 0 : Light > 2 ? 2 : Light], Side * HeadYaw};
}

/** The mesh is the measured one, within 3 cm, from its bounds. */
inline bool IsMeasured(double FrontX, double SideY, double Bottom, double Top)
{
	return std::fabs(FrontX - 47.5) < 3.0 && std::fabs(SideY - 78.1) < 3.0 && std::fabs(Bottom) < 3.0 && std::fabs(Top - 350.1) < 3.0;
}
}
