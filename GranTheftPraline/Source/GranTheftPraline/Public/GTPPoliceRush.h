#pragma once

// How a police car left behind comes back to a player who drives. Written without engine types
// (tools/vehicles/wanted_sim/police_rush_test.cpp; the whole pursuit: pursuit_sim.cpp).
//
// Nine flights of 23/12 (12 to 91 % of the time with a unit within 80 m, 45 on average): when the nearest unit is
// further than that, seven times in ten it has the throttle down and nothing ahead of it, and does 15 or 41 km/h: it
// picks up again from a corner at 3 m/s2 when the player is already through the next street. A traffic car holds it
// one time in ten, a corner still ahead of it one in eight.
//
// So a unit he does not see is pulled along: a push at the middle of the car, on top of its engine, that comes from
// 55 m behind him and is whole at 90 m. It still drives its lanes, slows for the same corners at the same speeds,
// brakes for the same cars and hits what it would have hit. The push is gone as soon as he sees the car, as soon as
// the police no longer know where he is (one who hides loses them as before), and at one star.

#include <cmath>

namespace GTPPoliceRush
{
	struct FSettings
	{
		/** From this level on, after a man who drives at least this fast (km/h). */
		int FromStars = 2;
		float HisMinKmh = 18.f;
		/** No push nearer than FromM, the whole of it from FullM (m). */
		float FromM = 55.f;
		float FullM = 90.f;
		/** The whole push (m/s2); a police car picks up at 3.2 by itself. */
		float Pull = 7.f;
		/** The push comes in RiseS and goes in FallS (s). */
		float RiseS = 1.f;
		float FallS = 0.3f;
		/** What is left of it at full lock: a car pushed in a corner runs wide. */
		float LockShare = 0.3f;
		/** None slower than this (km/h), nor this close to a car or to scenery ahead (m): nothing is pushed over with it. */
		float MinKmh = 5.f;
		float ObstacleM = 10.f;
		/** It fades over the last km/h under the car's top speed. */
		float FadeKmh = 10.f;
		/** A car thrown up by a collision goes up no faster than this (cm/s): about 1 m. */
		float MostUpCmS = 450.f;
	};

	/** The share of the push a unit AwayM from him should have now, 0 to 1. */
	inline float Wanted(float AwayM, float HisKmh, int Stars, bool bSeen, bool bPlaceKnown, const FSettings& S)
	{
		if (Stars < S.FromStars || HisKmh < S.HisMinKmh || bSeen || !bPlaceKnown || AwayM <= S.FromM)
		{
			return 0.f;
		}
		return AwayM >= S.FullM ? 1.f : (AwayM - S.FromM) / (S.FullM - S.FromM);
	}

	/** The share it has, one frame later. */
	inline float Step(float Share, float Want, float Dt, const FSettings& S)
	{
		return Want > Share ? std::fmin(Want, Share + Dt / S.RiseS) : std::fmax(Want, Share - Dt / S.FallS);
	}

	/**
	 * The push itself (m/s2, along the car) for the pedals and the wheel it is driven with. ObstacleM, SceneryM: what is
	 * ahead of its bumper (negative: nothing). Wheels: how many are on the ground.
	 */
	inline float PullFor(float Share, float Throttle, float Brake, float Steering, float Kmh, float TopKmh, float ObstacleM, float SceneryM, int Wheels, const FSettings& S)
	{
		const bool bHeld = (ObstacleM >= 0.f && ObstacleM < S.ObstacleM) || (SceneryM >= 0.f && SceneryM < S.ObstacleM);
		if (Share <= 0.f || Throttle <= 0.f || Brake > 0.05f || Kmh < S.MinKmh || Kmh >= TopKmh || bHeld || Wheels < 3)
		{
			return 0.f;
		}
		const float Lock = std::fmin(std::fabs(Steering), 1.f);
		const float Fade = std::fmin((TopKmh - Kmh) / S.FadeKmh, 1.f);
		return S.Pull * Share * std::fmin(Throttle, 1.f) * (1.f - (1.f - S.LockShare) * Lock) * Fade;
	}

	/**
	 * The speed (km/h) a car made behind him may roll at, Kmh being what he does: no more than it can take the bends ahead
	 * of it at (BendMps), nor stop behind the car ahead (GapM from bumper to bumper, negative: none; LeaderMps: its speed).
	 */
	inline float RollFor(float Kmh, float BendMps, float GapM, float LeaderMps, float Decel)
	{
		float Most = std::fmin(Kmh, std::fmax(BendMps, 0.f) * 3.6f);
		if (GapM >= 0.f)
		{
			const float Leader = std::fmax(LeaderMps, 0.f);
			Most = std::fmin(Most, std::sqrt(Leader * Leader + 2.f * Decel * std::fmax(GapM - 5.f, 0.f)) * 3.6f);
		}
		return Most;
	}

	/**
	 * The traffic on the way of a unit that is pulled along: taken off the road, out of his sight. In the log of 25/12
	 * the units catch up with him behind the cars he has just passed, 10 to 30 km/h in a street of one lane, and go round
	 * them one by one: 24 times in 45 s. A driver would have found another street long ago; the map has none there.
	 */
	struct FClearWay
	{
		/** This far ahead of the unit on its way: what it drives in AheadS, between LeastM and MostM (s, m). */
		float AheadS = 2.5f;
		float LeastM = 25.f;
		float MostM = 60.f;
		/** This far beside its way at most (m). */
		float AsideM = 2.2f;
		/** Nothing within this of him (m), seen or not: the street round him stays as it is. */
		float FromHimM = 60.f;
	};

	inline float ClearedAheadM(float Mps, const FClearWay& C)
	{
		return std::fmin(std::fmax(std::fabs(Mps) * C.AheadS, C.LeastM), C.MostM);
	}

	/** Is a car of the traffic on that way taken off it? PullShare: the share of the push the unit has (Step). */
	inline bool TakesOffWay(float PullShare, bool bUnitSeen, bool bCarSeen, float CarToHimM, const FClearWay& C)
	{
		return PullShare > 0.f && !bUnitSeen && !bCarSeen && CarToHimM >= C.FromHimM;
	}
}
