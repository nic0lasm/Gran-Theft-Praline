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

/**
 * Whether the body keeps facing where the view looks. Otherwise it turns to where it goes, as in GTA: the sample's
 * character always faced the view, so running back to the camera was a walk backwards at 300 cm/s for a run at 500.
 * SecondsSinceShot: negative without a shot.
 */
inline bool FacesView(bool bFirstPerson, bool bAiming, bool bFighting, float SecondsSinceShot)
{
	return bFirstPerson || bAiming || bFighting || (SecondsSinceShot >= 0.f && SecondsSinceShot < 1.f);
}
} // namespace GTPFootFeel
