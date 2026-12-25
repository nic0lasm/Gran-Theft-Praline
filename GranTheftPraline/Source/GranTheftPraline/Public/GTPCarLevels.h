#pragma once

// From how far a car is drawn from a lighter level of its mesh. Written without engine types so
// tools/vehicles/car_levels_test runs it.
//
// Measured on 25 December at the slowest place of the drive: the Clio, the 208 and the Kangoo of the traffic have
// 1.49 million triangles at their finest level and 119,000 at the next one, and the engine kept the finest one up to 12 m
// from the camera: three to five cars of a queue, drawn in the picture, in the velocities and in the shadows.
//
// The engine picks the level at each image from the size of the car on the screen, zoom included: only that size is
// moved. The car the player drives keeps its finest level (AGTPVehicle).
//
// Units: centimetres for the mesh, metres for the distances.

#include <cmath>

namespace GTPCarLevels
{
struct FRules
{
	/** The finest level is drawn up to this distance from the middle of the car (-CarFine=M), at the view on foot. */
	float FineMetres = 6.f;
	/** Horizontal angle of that view (degrees) and shape of the picture. */
	float ViewDegrees = 78.f;
	float Aspect = 16.f / 9.f;
	/** A mesh whose finest level is lighter than this keeps what its makers set (City Sample's cars). */
	int HeavyVertices = 150000;
	/** Once on the lighter level, the car has to be larger by this to come back to the finest: no flicker at the edge. */
	float Hysteresis = 0.06f;
};

/** Size on the screen of a ball seen from there, as the engine reckons it (ComputeBoundsScreenRadiusSquared, twice). */
inline float SizeAt(float RadiusCm, float Metres, float ViewDegrees, float Aspect)
{
	const float Across = 1.f / std::tan(ViewDegrees * 0.5f * 3.14159265f / 180.f);
	const float Larger = Across * std::fmax(Aspect, 1.f);
	return Larger * RadiusCm / std::fmax(Metres * 100.f, 1.f);
}

/** The other way round: how far a ball has that size. */
inline float MetresFor(float RadiusCm, float Size, float ViewDegrees, float Aspect)
{
	return Size > 0.f ? SizeAt(RadiusCm, 1.f, ViewDegrees, Aspect) / Size : 0.f;
}

/** Under which size the second level is drawn: its own, or a larger one for a heavy mesh. */
inline float SecondLevelSize(int FineVertices, float OwnSize, float RadiusCm, const FRules& Rules)
{
	if (FineVertices < Rules.HeavyVertices || RadiusCm <= 0.f || Rules.FineMetres <= 0.f)
	{
		return OwnSize;
	}
	return std::fmax(OwnSize, SizeAt(RadiusCm, Rules.FineMetres, Rules.ViewDegrees, Rules.Aspect));
}

/** The engine's own choice between the two finest levels (FSkeletalMeshObject::UpdateMinDesiredLODLevel). */
inline bool IsFine(float Size, float SecondSize, float Hysteresis, bool bFineNow)
{
	return Size >= SecondSize + (bFineNow ? 0.f : Hysteresis);
}
} // namespace GTPCarLevels
