// How the traffic keeps out of a jam that nothing would undo, and gets out of one, written without engine types so
// tools/vehicles/traffic_sim/jam_sim.cpp runs it as the game does.
//
// Session of 24 December, the player driving among the traffic: 74 % of the cars moved after 3 minutes, 12 % after 9,
// then 0 to 3 of 28 for good. Three things in the log: "a car ahead" (up to 13) between cars that wait for each other,
// "a junction in use" for a car that stands in a queue before it and keeps it, and "wedged, backing off (1)" by the
// same car every eight seconds: it drove straight back into the place it came from, and moving a little made it a free
// car again each time, so it was never one that is stuck.
//
// - A car that stands behind another looks at the way its own body would take (FreeAhead): a car beside it is passed.
// - Cars that wait for each other in a ring are found (FindRing). One whose way is free goes first; one that keeps a
//   junction it cannot reach gives it back; else the one with room behind backs off and lets the others go.
// - The traffic takes no lane that leads to a dead end when it has the choice, and a car at the end of one is taken
//   away from 80 m, looked at or not: the queue behind it reached the crossroads (the network's business).
//
// Tried in jam_sim.cpp and left out, they changed nothing there: no car into a junction without room beyond it, taking
// turns where lanes become one, no red light for a car already inside a crossroads.
#pragma once

#include "GTPDriveLogic.h"

#include <cmath>
#include <vector>

namespace GTPTrafficJam
{
struct FSettings
{
	/** Standing this long behind a car, the driver looks whether that car is on its way at all (seconds). */
	float LookAfter = 3.f;
	/** Free way that lets it go on (metres), and the speed it goes at (m/s). */
	float FreeToGo = 7.f;
	float CreepSpeed = 3.f;
	/** Kept on each side of the car while it passes (metres). */
	float SideMargin = 0.25f;
	/** Every car of a ring has stood this long: one of them backs off (seconds). */
	float RingAfter = 6.f;
	/** How far it backs off, the least that is worth it, and how long it then lets the others go. */
	float BackOffMetres = 4.f;
	float LeastBackOff = 1.f;
	float LetGoSeconds = 9.f;
	/** This far from where it was wedged a car is a free one again (metres). */
	float FreeAfterMetres = 12.f;
	/** What did not undo a ring is not tried again by a car that has not moved this far since (metres). */
	float SamePlaceMetres = 3.f;
	/** A car at a dead end this far from the player is taken away, looked at or not (metres). */
	float DeadEndMetres = 80.f;
};

/** A car seen from above (metres, a unit vector along it). */
struct FBody
{
	float X = 0.f, Y = 0.f;
	float DirX = 1.f, DirY = 0.f;
	float HalfLength = 2.1f, HalfWidth = 0.92f;
};

/** Two bodies touch, or come closer than Margin. */
inline bool Touch(const FBody& A, const FBody& B, float Margin)
{
	const float Dx = B.X - A.X, Dy = B.Y - A.Y;
	const FBody* const Both[2] = {&A, &B};
	for (const FBody* Of : Both)
	{
		for (int Side = 0; Side < 2; ++Side)
		{
			const float Ax = Side == 0 ? Of->DirX : -Of->DirY, Ay = Side == 0 ? Of->DirY : Of->DirX;
			float Reach = Margin;
			for (const FBody* Each : Both)
			{
				Reach += Each->HalfLength * std::fabs(Ax * Each->DirX + Ay * Each->DirY) + Each->HalfWidth * std::fabs(-Ax * Each->DirY + Ay * Each->DirX);
			}
			if (std::fabs(Dx * Ax + Dy * Ay) > Reach)
			{
				return false;
			}
		}
	}
	return true;
}

/**
 * Metres the car can drive along its Path, steering as it does, before its body comes near one of Others; MaxMetres
 * when nothing is on its way. A body it is already that close to counts only when it would come closer. OutBy: the one
 * of Others it meets first, -1 when none.
 */
inline float FreeAhead(const std::vector<FGTPDrivePoint>& Path, int Closest, const FBody& Own, const std::vector<FBody>& Others, const FGTPDriveSettings& Drive, float Margin,
	float MaxMetres, int* OutBy = nullptr)
{
	constexpr float StepMetres = 0.4f;
	if (OutBy)
	{
		*OutBy = -1;
	}
	std::vector<float> Was(Others.size());
	for (size_t Index = 0; Index < Others.size(); ++Index)
	{
		Was[Index] = Touch(Own, Others[Index], Margin) ? std::hypot(Others[Index].X - Own.X, Others[Index].Y - Own.Y) : -1.f;
	}
	FBody Me = Own;
	float Yaw = std::atan2(Own.DirY, Own.DirX);
	for (float Done = 0.f; Done < MaxMetres; Done += StepMetres)
	{
		const FGTPDriveCommand Command = GTPDrive::Decide(Path, Me.X, Me.Y, Yaw, 2.f, 3.f, -1.f, Drive, Closest);
		Yaw = GTPDrive::WrapAngle(Yaw + StepMetres / Drive.WheelBase * std::tan(Command.Steering * Drive.MaxSteerAngle));
		Me.DirX = std::cos(Yaw);
		Me.DirY = std::sin(Yaw);
		Me.X += Me.DirX * StepMetres;
		Me.Y += Me.DirY * StepMetres;
		for (size_t Index = 0; Index < Others.size(); ++Index)
		{
			if (!Touch(Me, Others[Index], Margin))
			{
				Was[Index] = -1.f;
				continue;
			}
			const float Away = std::hypot(Others[Index].X - Me.X, Others[Index].Y - Me.Y);
			if (Was[Index] < 0.f || Away < Was[Index])
			{
				if (OutBy)
				{
					*OutBy = static_cast<int>(Index);
				}
				return Done;
			}
			Was[Index] = Away;
		}
	}
	return MaxMetres;
}

/** One car for FindRing: what it waits for (an index, -1: nothing that waits), and how long it has stood. */
struct FWaiting
{
	int For = -1;
	float Stood = 0.f;
};

/** The cars that wait for each other in a ring reached from Start, each of them for After seconds at least; empty: no such ring. */
inline std::vector<int> FindRing(const std::vector<FWaiting>& Cars, int Start, float After)
{
	std::vector<int> Way;
	int At = Start;
	const int Count = static_cast<int>(Cars.size());
	while (At >= 0 && At < Count && Cars[static_cast<size_t>(At)].Stood >= After)
	{
		for (size_t Index = 0; Index < Way.size(); ++Index)
		{
			if (Way[Index] == At)
			{
				return std::vector<int>(Way.begin() + static_cast<long>(Index), Way.end());
			}
		}
		Way.push_back(At);
		At = Cars[static_cast<size_t>(At)].For;
	}
	return {};
}
} // namespace GTPTrafficJam
