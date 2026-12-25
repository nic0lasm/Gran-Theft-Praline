#pragma once

#include <algorithm>
#include <cmath>

/**
 * What a passer-by had in his hands falls when he needs them, or thinks no more of it (docs/gameplay/pedestrians-mass.md):
 * who lets go of what, and how it falls. A bag comes down upright and topples over; a phone turns flat on its way and
 * hops once. No physics body: the way is worked out here. Engine-free, tested by tools/pedestrians/let_go_test.cpp.
 * Centimetres, seconds, radians.
 */
namespace GTPLetGo
{
struct FHands
{
	bool bBag = false;
	bool bPhone = false;
};

/**
 * What he lets go of. bBothHands: he puts them up, or before him, or makes fists. Of those who run some keep hold of
 * their things. Own: a number between 0 and 1 that is his.
 */
inline FHands LetsGo(bool bBothHands, bool bRuns, float Own)
{
	const auto Draw = [Own](float By) { return Own * By - std::floor(Own * By); };
	return {bBothHands || (bRuns && Draw(29.f) < 0.6f), bBothHands || (bRuns && Draw(13.f) < 0.5f)};
}

/** A thing by its halves: how tall it is as it hangs and how thick once it lies. */
struct FThing
{
	float HalfTall = 16.5f;
	float HalfThick = 5.5f;
	/** It lands on its foot and topples over. If not, it comes down flat. */
	bool bStands = true;
};

struct FWay
{
	/** The middle of the thing above the ground. */
	float Up = 0.f;
	/** Part of the way from how it was held to upright, or to flat (0 to 1). */
	float Straight = 0.f;
	/** How far it has toppled (0 to a right angle), and how far its middle has gone that way. */
	float Topples = 0.f;
	float Along = 0.f;
	/** Seconds it has been in the air: it keeps some of his speed until it lands. */
	float Air = 0.f;
	bool bLies = false;
};

/** Where it is Time after he opened his hand, From above the ground. */
inline FWay Fall(const FThing& Thing, float From, float Time)
{
	constexpr float Gravity = 981.f;
	constexpr float Right = 1.5707963f;
	const float Foot = Thing.bStands ? Thing.HalfTall : Thing.HalfThick;
	const float Lands = std::sqrt(2.f * std::max(0.f, From - Foot) / Gravity);
	FWay Way;
	Way.Air = std::min(Time, Lands);
	Way.Straight = Lands > 0.01f ? std::min(1.f, Time / Lands) : 1.f;
	Way.Up = std::max(Foot, From - 0.5f * Gravity * Way.Air * Way.Air);
	const float After = Time - Lands;
	if (After <= 0.f)
	{
		return Way;
	}
	if (!Thing.bStands)
	{
		// One hop of 3 cm.
		constexpr float Hop = 3.f;
		const float Speed = std::sqrt(2.f * Gravity * Hop);
		Way.Up = Foot + std::max(0.f, Speed * After - 0.5f * Gravity * After * After);
		Way.bLies = After >= 2.f * Speed / Gravity;
		return Way;
	}
	// A box on its edge, a few degrees over when it lands.
	const float Beat = std::sqrt(1.5f * Gravity / (2.f * std::max(Thing.HalfTall, 1.f)));
	constexpr float Starts = 0.06f;
	Way.Topples = std::min(Right, Starts * (std::cosh(std::min(Beat * After, 10.f)) - 1.f));
	Way.bLies = Way.Topples >= Right;
	Way.Up = Thing.HalfTall * std::cos(Way.Topples) + Thing.HalfThick * std::sin(Way.Topples);
	Way.Along = Thing.HalfTall * std::sin(Way.Topples) + Thing.HalfThick * (1.f - std::cos(Way.Topples));
	return Way;
}
} // namespace GTPLetGo
