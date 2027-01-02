// How an officer on foot gets to the door of a car that stands: round its end when he is on the other side of it. Engine-free, in the car's
// own frame, metres: X ahead, Y to the right. Tested by tools/vehicles/wanted_sim/wanted_test.cpp.
#pragma once

namespace GTPDoorWalk
{
struct FPoint
{
	float X = 0.f;
	float Y = 0.f;
};

/** Half the length and half the width of the car, and how far from it he walks. */
struct FCar
{
	float HalfLength = 2.2f;
	float HalfWidth = 0.9f;
	float Room = 0.6f;
};

/** Where to walk to now from Here, on the way to Door (beside the car, not in it). */
inline FPoint Next(const FCar& Car, const FPoint& Here, const FPoint& Door)
{
	const float DoorSide = Door.Y < 0.f ? -1.f : 1.f;
	const float End = Here.X < 0.f ? -1.f : 1.f;
	const float EndX = End * (Car.HalfLength + Car.Room);
	if (Here.Y * DoorSide > Car.HalfWidth)
	{
		return Door;
	}
	// Before or behind it: across, to the corner on the side of the door.
	if (Here.X * End > Car.HalfLength + 0.5f * Car.Room)
	{
		return {EndX, DoorSide * (Car.HalfWidth + Car.Room)};
	}
	// Beside it on the wrong side: along it to the nearer end.
	return {EndX, -DoorSide * (Car.HalfWidth + Car.Room)};
}
}
