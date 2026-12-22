#pragma once

// How fast the player on foot gets to his speed. No engine types: checked outside Unreal (tools/vehicles/feel_test).
// The sample's movement gives 800 cm/s2: 0.6 s to run, more than a second to sprint. A key pressed has to be felt within
// a third of a second.

namespace GTPFootFeel
{
struct FSettings
{
	/** Acceleration up to a run, and from there to a sprint (cm/s2). */
	float RunAcceleration = 1900.f;
	float SprintAcceleration = 1100.f;
	/** The first holds up to this speed, the second from the other on (cm/s). */
	float RunSpeed = 420.f;
	float SprintSpeed = 620.f;
	/** Grip of the shoes: how fast a run turns to a new direction (1/s). */
	float GroundFriction = 8.f;
};

/** Least acceleration (cm/s2) at this ground speed (cm/s). */
inline float Acceleration(float Speed, const FSettings& S)
{
	if (Speed <= S.RunSpeed)
	{
		return S.RunAcceleration;
	}
	if (Speed >= S.SprintSpeed || S.SprintSpeed <= S.RunSpeed)
	{
		return S.SprintAcceleration;
	}
	const float T = (Speed - S.RunSpeed) / (S.SprintSpeed - S.RunSpeed);
	return S.RunAcceleration + (S.SprintAcceleration - S.RunAcceleration) * T;
}
} // namespace GTPFootFeel
