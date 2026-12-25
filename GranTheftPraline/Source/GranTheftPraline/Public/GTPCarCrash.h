#pragma once

// Which touch of the player's car is a crime, written without engine types so tools/vehicles/wanted_sim/car_crash_test
// runs it.
//
// Until 25 December any touch of a car while his own did more than 12 km/h was one, whoever drove into whom and however
// lightly, and two of them made a star. In nine missions played by the test 13 were reported: 12 at 28 km/h or less, five
// of them while he backed out of a queue at 11 to 18 km/h. Two of the nine ended with an arrest that began so.
//
// Now the speed that counts is the one at which the two bodies close in, along the line of the touch, just before it:
// a mirror that scrapes along a parked car at 40 km/h closes in at nearly nothing. A crash with a car is a crime when it
// is hard and mostly his doing.
//
// Units: metres a second, kilometres an hour.

#include <cmath>

namespace GTPCarCrash
{
struct FSettings
{
	/** Closing in on a car at less than this is a bump: people shout, nobody calls the police. */
	float CarKmh = 30.f;
	/** A police car takes less. */
	float PoliceKmh = 15.f;
	/** Somebody on foot: as before, but he has to be run into, not brushed by a door. */
	float PersonKmh = 12.f;
};

enum class EOther : unsigned char
{
	Car,
	Police,
	Person
};

struct FTouch
{
	/** Speeds just before the touch. */
	float MineX = 0.f, MineY = 0.f;
	float OtherX = 0.f, OtherY = 0.f;
	/** From the player's car to the other, across the touch; any length. */
	float TowardX = 0.f, TowardY = 0.f;
};

struct FVerdict
{
	bool bCrime = false;
	/** The speed at which the two closed in, and his part of it (negative: he was driving away). */
	float ClosingKmh = 0.f;
	float MineKmh = 0.f;
};

inline FVerdict Judge(const FTouch& Touch, EOther Other, const FSettings& Settings = FSettings())
{
	FVerdict Out;
	const float Length2 = Touch.TowardX * Touch.TowardX + Touch.TowardY * Touch.TowardY;
	if (Length2 < 1.e-6f)
	{
		return Out;
	}
	// Speeds along the line, both counted towards the other body.
	const float MineAlong = Touch.MineX * Touch.TowardX + Touch.MineY * Touch.TowardY;
	const float OtherAlong = Touch.OtherX * Touch.TowardX + Touch.OtherY * Touch.TowardY;
	const float Length = std::sqrt(Length2);
	Out.MineKmh = 3.6f * MineAlong / Length;
	const float TheirsKmh = -3.6f * OtherAlong / Length;
	Out.ClosingKmh = Out.MineKmh + TheirsKmh;
	if (Other == EOther::Person)
	{
		Out.bCrime = Out.MineKmh >= Settings.PersonKmh;
		return Out;
	}
	const float Hard = Other == EOther::Police ? Settings.PoliceKmh : Settings.CarKmh;
	Out.bCrime = Out.ClosingKmh >= Hard && Out.MineKmh >= TheirsKmh;
	return Out;
}
} // namespace GTPCarCrash
