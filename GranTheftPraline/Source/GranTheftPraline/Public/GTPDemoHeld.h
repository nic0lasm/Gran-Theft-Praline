// What the scripted driver of -DemoRoute does when his car no longer gets anywhere, written without engine types so
// tools/vehicles/demo_held_test runs it.
//
// Three drives of ten minutes on 25 December: the car stood for 9, 8 and 7 of them. Twice it had driven at 30 to 39 km/h
// into something that does not move and pushed on it with the whole throttle to the end: the rule that backs off was
// only reached while it followed no lane. Once it stood behind a car that waited for it, its brake pressed: the
// player's car reverses when the brake is held at a stop, so it rocked between first and reverse for eight minutes.
//
// - The throttle down and no way made for PushSeconds: back off, the wheels turned one way, then the other.
// - That often in the same place, or no way made for WaitSeconds behind a car or a person (longer than a red light):
//   the drive goes on from another lane, which is said in the log and counted.
//
// In thirty minutes on 26 December it went elsewhere ten times. Four were behind a car parked at the kerb, seen straight
// ahead in the middle of a turn that went past it: the look ahead now follows the way (FGTPLaneFollower::FreeMetres).
// Two were against a wall, met again after each back-off with the wheels turned the wrong way:
//
// - It backs off with the wheels turned so that the nose comes round to the way it wants to go.
// - Behind a car nobody drives off, with no way past, it makes itself room in the same way after ParkedSeconds.
//
// Units: metres, seconds, kilometres an hour.
#pragma once

#include <cmath>

namespace GTPDemoHeld
{
struct FSettings
{
	/** Slower than this with nothing ahead of it, the car pushes on something the look ahead does not see. */
	float SlowKmh = 3.f;
	/** What is ahead holds the car from this near (metres): it stands some 4 m behind a car. */
	float HoldsWithin = 8.f;
	double PushSeconds = 2.0;
	/** The same behind a parked car: nobody will drive it off. */
	double ParkedSeconds = 4.0;
	/** The steering asked counts as a side from here on (share of the lock). */
	float WantsSide = 0.12f;
	double BackSeconds = 1.8;
	/** Backed off this often in the same place, it goes elsewhere. */
	int Tries = 3;
	/** The same place: this near to where it was first held. */
	float SamePlaceMetres = 15.f;
	/** Less way than this made in WaitSeconds, whatever it does: it goes elsewhere. */
	float WayMetres = 6.f;
	double WaitSeconds = 45.0;
	/** A place to go on from is not looked for again before this. */
	double AgainSeconds = 5.0;
	/** A lane joined from the side: no faster than this within JoinMetres of it. */
	float JoinKmh = 18.f;
	float JoinMetres = 35.f;
};

struct FInput
{
	double Now = 0.0;
	float X = 0.f, Y = 0.f;
	float SpeedKmh = 0.f;
	/** A car, a person or a thing this near ahead (metres); negative: nothing the look ahead sees. */
	float AheadM = -1.f;
	/** What is ahead is a parked car. */
	bool bParkedAhead = false;
	/** The steering its way asks for, -1 (left) to 1 (right). */
	float Wants = 0.f;
	/** Room to back into (nothing right behind). */
	bool bRoomBehind = true;
};

enum class EDo : unsigned char
{
	Drive,
	BackOff,
	Elsewhere
};

struct FState
{
	double SlowFrom = -1.0;
	double BackUntil = -1.0;
	double NextElsewhere = -1.0;
	/** Where the way made is counted from, and since when. */
	bool bHasMark = false;
	float MarkX = 0.f, MarkY = 0.f;
	double MarkAt = 0.0;
	/** Where it was first held, and how often there. */
	float HeldX = 0.f, HeldY = 0.f;
	int Held = 0;
	/** The wheels while it backs off: -1 or 1. */
	float Steer = 1.f;
	/** This step began a back-off (for the log). */
	bool bBegan = false;
};

/** How fast the car heads for a lane JoinM metres away, Cruise otherwise. */
inline float ApproachKmh(float Cruise, float JoinM, const FSettings& S = FSettings())
{
	return JoinM >= 0.f && JoinM < S.JoinMetres && S.JoinKmh < Cruise ? S.JoinKmh : Cruise;
}

/** After the car was put elsewhere, or could not be. */
inline void Moved(FState& State, double Now, bool bDone, const FSettings& S = FSettings())
{
	const float Steer = State.Steer;
	State = FState();
	State.Steer = Steer;
	State.NextElsewhere = bDone ? -1.0 : Now + S.AgainSeconds;
}

inline EDo Step(FState& State, const FInput& In, const FSettings& S = FSettings())
{
	State.bBegan = false;
	if (!State.bHasMark || std::hypot(In.X - State.MarkX, In.Y - State.MarkY) > S.WayMetres)
	{
		State.bHasMark = true;
		State.MarkX = In.X;
		State.MarkY = In.Y;
		State.MarkAt = In.Now;
	}
	if (State.Held > 0 && std::hypot(In.X - State.HeldX, In.Y - State.HeldY) > S.SamePlaceMetres)
	{
		State.Held = 0;
	}
	if (In.Now < State.BackUntil)
	{
		return EDo::BackOff;
	}
	if ((In.Now - State.MarkAt > S.WaitSeconds || State.Held > S.Tries) && In.Now >= State.NextElsewhere)
	{
		return EDo::Elsewhere;
	}
	const bool bPushes = std::fabs(In.SpeedKmh) < S.SlowKmh && (In.AheadM < 0.f || In.AheadM > S.HoldsWithin || In.bParkedAhead);
	State.SlowFrom = bPushes ? (State.SlowFrom < 0.0 ? In.Now : State.SlowFrom) : -1.0;
	if (State.SlowFrom < 0.0 || In.Now - State.SlowFrom <= (In.bParkedAhead ? S.ParkedSeconds : S.PushSeconds))
	{
		return EDo::Drive;
	}
	State.SlowFrom = -1.0;
	if (State.Held == 0)
	{
		State.HeldX = In.X;
		State.HeldY = In.Y;
	}
	++State.Held;
	if (State.Held > S.Tries || !In.bRoomBehind)
	{
		return EDo::Drive;
	}
	// Twice towards its way, then the other side.
	State.Steer = std::fabs(In.Wants) >= S.WantsSide && State.Held < S.Tries ? (In.Wants > 0.f ? 1.f : -1.f) : -State.Steer;
	State.BackUntil = In.Now + S.BackSeconds;
	State.bBegan = true;
	return EDo::BackOff;
}
} // namespace GTPDemoHeld
