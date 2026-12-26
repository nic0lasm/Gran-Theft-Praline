#pragma once

#include <algorithm>
#include <cmath>

#include "GTPArms.h"
#include "GTPGait.h"

/**
 * The foot that is down stays where it landed (docs/gameplay/pedestrians-mass.md). A loop walks straight on at one speed;
 * whoever is let past, comes back to his line or goes round a corner is moved meanwhile, and his foot with him: 1 to 3 cm a
 * step on a straight line, 10 to 25 cm in those steps (films of 26/12). Of the few people nearest to the camera the leg is
 * bent to where the foot was; of everybody the body turns a little towards the way he really goes.
 * Engine-free, tested by tools/pedestrians/foot_hold_test.cpp. Units: centimetres, seconds, degrees.
 */
namespace GTPFootHold
{
/** One foot, frame after frame: how far from where the loop has it the pose must put it, seen from above, in the street. */
class FHold
{
public:
	/** No further than this from where the loop has it: a leg that trails is worse than a foot that slips. */
	static constexpr float Most = 16.f;
	/** In the air it comes back to the loop in about this long (s). */
	static constexpr float Eases = 0.1f;
	/** It has landed when it goes forward slower than this part of the body's speed. */
	static constexpr float Landed = 0.45f;

	/**
	 * A frame as it is drawn: the ball of the foot at (X, Y) in the street, (HadX, HadY) of it from this class (what the
	 * pose was given the frame before); its height over the body's ground, the way he goes (length 1), his speed. True when
	 * a step of the loop has just ended: Out is how far the foot would have slipped, left alone.
	 */
	bool Look(float X, float Y, float HadX, float HadY, float Height, float WayX, float WayY, float Speed, float Dt, GTPGait::FPlanted::FStep& Out)
	{
		const float RawX = X - HadX, RawY = Y - HadY;
		const float Forward = bSeen && Dt > 0.f ? ((RawX - LastX) * WayX + (RawY - LastY) * WayY) / Dt : 1.e6f;
		const bool bEnded = Loop.Look(RawX, RawY, Height, WayX, WayY, Speed, Dt, Out);
		LastX = RawX;
		LastY = RawY;
		bSeen = true;
		if (!Loop.IsDown())
		{
			OffX = HadX;
			OffY = HadY;
			Let(Dt);
			return bEnded;
		}
		if (!bHeld)
		{
			OffX = HadX;
			OffY = HadY;
			if (Forward >= Landed * Speed)
			{
				return bEnded;
			}
			bHeld = true;
			AtX = X;
			AtY = Y;
			NeedX = HadX;
			NeedY = HadY;
		}
		float NowX = AtX - RawX, NowY = AtY - RawY;
		if (Shorten(NowX, NowY))
		{
			// Too far: it slips the rest of the way.
			AtX = RawX + NowX;
			AtY = RawY + NowY;
		}
		// The next picture is a frame later: as much again as in this one.
		OffX = 2.f * NowX - NeedX;
		OffY = 2.f * NowY - NeedY;
		Shorten(OffX, OffY);
		NeedX = NowX;
		NeedY = NowY;
		return bEnded;
	}

	/** Not walking, or not one of those held: the foot goes back to the loop's. */
	void Let(float Dt)
	{
		bHeld = false;
		const float Kept = std::exp(-Dt / Eases);
		OffX *= Kept;
		OffY *= Kept;
		if (std::fabs(OffX) + std::fabs(OffY) < 0.02f)
		{
			OffX = OffY = 0.f;
		}
	}

	/** Not looked at in this frame: what was seen before is no measure of the next one. */
	void Forget()
	{
		bSeen = false;
		Loop.Forget();
	}

	bool IsHeld() const { return bHeld; }
	bool IsOff() const { return OffX != 0.f || OffY != 0.f; }
	float GetX() const { return OffX; }
	float GetY() const { return OffY; }

private:
	static bool Shorten(float& X, float& Y)
	{
		const float Long = std::hypot(X, Y);
		if (Long <= Most)
		{
			return false;
		}
		X *= Most / Long;
		Y *= Most / Long;
		return true;
	}

	GTPGait::FPlanted Loop;
	float OffX = 0.f;
	float OffY = 0.f;
	float AtX = 0.f;
	float AtY = 0.f;
	float NeedX = 0.f;
	float NeedY = 0.f;
	float LastX = 0.f;
	float LastY = 0.f;
	bool bSeen = false;
	bool bHeld = false;
};

/**
 * Bends a leg so that its ankle is at To, or as near as it goes: the knee stays on the side it is on, Toes when the leg is
 * straight. A leg that is straight already may stay so. The lengths are kept.
 */
inline GTPArms::FBent Leg(const GTPArms::FVec& Hip, const GTPArms::FVec& Knee, const GTPArms::FVec& Ankle, const GTPArms::FVec& To, const GTPArms::FVec& Toes)
{
	const GTPArms::FVec Thigh = Knee - Hip;
	const float Upper = GTPArms::Length(Thigh);
	const float Lower = GTPArms::Length(Ankle - Knee);
	const float Was = GTPArms::Length(Ankle - Hip);
	const float Longest = std::max((Upper + Lower) * 0.995f, Was);
	const float Shortest = std::fabs(Upper - Lower) + 2.f;
	const GTPArms::FVec Way = GTPArms::Unit(To - Hip);
	const float Far = std::min(std::max(GTPArms::Length(To - Hip), Shortest), Longest);
	const GTPArms::FVec Before = GTPArms::Unit(Ankle - Hip);
	GTPArms::FVec Side = Thigh - Before * GTPArms::Dot(Thigh, Before);
	if (GTPArms::Length(Side) < 0.5f)
	{
		Side = Toes;
	}
	Side = Side - Way * GTPArms::Dot(Side, Way);
	const float Along = (Upper * Upper + Far * Far - Lower * Lower) / (2.f * Far);
	const float Off = std::sqrt(std::max(0.f, Upper * Upper - Along * Along));
	return {Hip + Way * Along + GTPArms::Unit(Side) * Off, Hip + Way * Far};
}

/** The body turns this far at most from the way he walks along the street towards the way he really goes. */
constexpr float MostTurned = 35.f;

/**
 * One frame of that turn (degrees, to his right when positive as Aside is): Forward and Aside are his speeds as he is drawn,
 * along the way he walks and across it. Who hardly moves forward is not turned: he steps aside.
 */
inline float TurnTowards(float Now, float Forward, float Aside, float Dt)
{
	const float Wanted = Forward > 40.f ? std::min(std::max(std::atan2(Aside, Forward) * 57.29578f, -MostTurned), MostTurned) : 0.f;
	return Now + (Wanted - Now) * (1.f - std::exp(-std::max(Dt, 0.f) / 0.16f));
}
} // namespace GTPFootHold
