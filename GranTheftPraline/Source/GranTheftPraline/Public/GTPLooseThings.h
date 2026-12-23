#pragma once

// What a driver does with street furniture that lies on the road, written without engine types so it can be tested
// outside Unreal (tools/vehicles/wanted_sim/loose_things_test.cpp).
//
// A knocked bin, sign or crowd barrier (UGTPBreakableSubsystem) is a free body on the road for 25 s. The look ahead of
// the drivers counted it as a wall. Eighteen flights of 23/12: a fifth of the times a police unit was slow, it stood
// with the whole brake on, "obstacle=0.0 m met=other", in the lanes round one corner where the player's own car had
// knocked something over; the traffic queued behind the same thing. A car of 1.3 t drives over a chair.

namespace GTPLoose
{
	/** Up to this mass a thing is driven through at any speed (kg): bins, chairs, cones, barriers, signs, planters. */
	constexpr float LightKg = 60.f;
	/** Up to this mass it is pushed out of the way at a low speed: a bench, a scooter, a traffic light, a street lamp. */
	constexpr float HeavyKg = 260.f;
	/** That low speed (km/h): above it the driver brakes for the thing as for a wall, and gets there slowly. */
	constexpr float PushKmh = 25.f;

	/** Is a free body of MassKg on the road no obstacle for a car at Kmh? (Never asked of a car, a person or a character.) */
	inline bool DrivenThrough(float MassKg, float Kmh)
	{
		const float Speed = Kmh < 0.f ? -Kmh : Kmh;
		return MassKg >= 0.f && (MassKg <= LightKg || (MassKg <= HeavyKg && Speed <= PushKmh));
	}
}
