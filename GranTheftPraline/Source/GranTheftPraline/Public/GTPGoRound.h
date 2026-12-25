// How a traffic driver gets past a car that stands in his lane, or lets the lane empty when nobody can, written without
// engine types so tools/vehicles/go_round_test runs it.
//
// Three drives of 25 December: a car of the traffic stood 435 s behind the player's, "with no room to go round it". Two
// causes. His car rocked on the spot, a little over 0.5 m/s at times, and each time the wait began again from nothing.
// And the side was only taken for free when a straight look 30 m long, a lane to the left, met nothing at all: a bend, a
// tree or a car parked further on said no, and so did standing too close to pull out.
//
// - What stands is what stays in the same place (FStands), whatever its speed says for a moment.
// - The way round is driven beforehand (Find): the car's own body, steering as it does, on its lane moved aside and back,
//   among the cars around and where those that drive will be. Too close to pull out, it backs off first.
// - No way round for GiveUpSeconds: the cars of the queue go back the way they came, the last one first (FTrail), and
//   those out of the player's sight are taken away.
//
// A drive of 10 minutes on the 25th, read afterwards: of seven moves round the player's car four were given up beside it,
// because it had set off meanwhile, at walking pace in a queue or for good. The car held to its plan, found him where it
// meant to come back, stood 4 s in the other lane and made the queue go back. So now (bLetsGo):
// - what it goes round drives off: it lets it go and comes back into the lane behind it, as soon as there is room;
// - held up on its way, or standing beside something that has stopped again: it plans again from where it is.
//
// Units: metres, seconds, radians, a plane as in GTPDriveLogic.h (a positive yaw turns to the right in the game).
#pragma once

#include "GTPTrafficJam.h"

#include <cmath>
#include <cstddef>
#include <vector>

namespace GTPGoRound
{
struct FSettings
{
	/** In the same place: within this of where it was first seen, for this long. */
	float SamePlace = 2.5f;
	float StandsAfter = 1.5f;
	/** Out of sight of the driver for less than this, it is still what he waits for. */
	float LostAfter = 1.f;
	/** The horn, the way round looked for, and no way round: seconds behind a car that stands. */
	float HonkSeconds = 5.f;
	float LookSeconds = 8.f;
	float GiveUpSeconds = 22.f;
	/** Behind a car another driver has just gone round. */
	float FollowSeconds = 2.5f;
	/** Backed off for a way round, it stands this long: time to look again from there. */
	float BackStand = 1.2f;
	/** Backing off and stopped by what is behind for this long, that will do. */
	float BackStopped = 2.5f;
	/** The same for a car that leaves the lane: those behind it go first, one after the other. */
	float LeaveStopped = 9.f;
	/** To the left, the usual side, a little or more; then to the right. */
	float Aside[7] = {2.5f, 3.f, 3.6f, -2.8f, 4.3f, -3.5f, -4.2f};
	/** Backed off first by this much, the least that will do. */
	float Back[5] = {0.f, 1.5f, 3.f, 4.5f, 7.f};
	/** Metres in which it moves aside, and in which it comes back. */
	float OutMetres = 6.f;
	float InMetres = 9.f;
	/** Speed of the move (m/s), and room kept on each side. */
	float Speed = 3.f;
	float Margin = 0.25f;
	/** Past this much of standing cars it is a queue, not a car: it waits. */
	float LongestRow = 16.f;
	/** What stands may move this much on the spot while it is passed: planned as that much longer at each end. */
	float Wander = 0.6f;
	/** Cars standing in the lane closer than this to each other are passed together. */
	float RowGap = 9.f;
	/** Where the others will be, looked at this far in time. */
	float MoversSeconds = 9.f;
	/** Given up in the middle of it, it goes back this far the way it came. */
	float GiveBackMetres = 9.f;
	/** Longest the move may take, and longest it may stand in the middle of it before it is given up. */
	float LongestSeconds = 25.f;
	float HeldSeconds = 4.f;
	/** What it goes round has driven off (m/s, for so long): it is let go. False: the plan is kept to, whatever it does. */
	bool bLetsGo = true;
	float GoesOffSpeed = 1.2f;
	float GoesOffAfter = 0.3f;
	/** Metres of the lane free before it comes back into it behind what has driven off. */
	float RejoinMetres = 4.f;
	/** No further than this from the middle of the lane, it is in it. */
	float InLaneMetres = 1.3f;
	/** Held up for this long in the middle of it, it plans again from there. */
	float ReplanSeconds = 1.f;
	/** Backing out of the lane: how far, at what speed, and how long it then leaves the lane alone. */
	float LeaveMetres = 25.f;
	float LeaveSpeed = 2.5f;
	float LeaveStand = 20.f;
};

/** A body and how it moves (metres a second). */
struct FMover
{
	GTPTrafficJam::FBody Body;
	float VX = 0.f, VY = 0.f;
};

/** Is the thing ahead standing? Who: a number for it, never 0; 0: nothing ahead. */
struct FStands
{
	long long Who = 0;
	float X = 0.f, Y = 0.f;
	float Seconds = 0.f;
	float Lost = 0.f;

	bool Step(float Dt, long long Ahead, float AtX, float AtY, const FSettings& S = FSettings())
	{
		if (Ahead == 0)
		{
			Lost += Dt;
			if (Lost > S.LostAfter)
			{
				*this = FStands();
			}
			return false;
		}
		Lost = 0.f;
		if (Ahead != Who || std::hypot(AtX - X, AtY - Y) > S.SamePlace)
		{
			Who = Ahead;
			X = AtX;
			Y = AtY;
			Seconds = 0.f;
		}
		Seconds += Dt;
		return Seconds >= S.StandsAfter;
	}
};

/** A way round: back off by Back first (then look again), or drive Path now. */
struct FPlan
{
	bool bFound = false;
	/** Not all the ways were tried in this call: ask again. */
	bool bMore = false;
	float Back = 0.f;
	float Aside = 0.f;
	std::vector<FGTPDrivePoint> Path;
	/** The body of the car along it, every metre or so (for a look at walls and kerbs). */
	std::vector<GTPTrafficJam::FBody> Way;
};

/** The driving of the move: slow, the point aimed at close to the car. */
inline FGTPDriveSettings Driving(const FGTPDriveSettings& Drive)
{
	FGTPDriveSettings Near = Drive;
	Near.LookAheadMin = 3.f;
	Near.LookAheadPerSpeed = 0.2f;
	Near.SafeGap = 1.f;
	return Near;
}

/** Where (X, Y) is along Path, from its point From on: metres from that point, and metres to the right of it. */
inline void Along(const std::vector<FGTPDrivePoint>& Path, int From, float X, float Y, float Reach, float& OutAlong, float& OutRight)
{
	float Best = 1.e30f, Done = 0.f;
	OutAlong = 0.f;
	OutRight = 0.f;
	for (int I = From; I + 1 < static_cast<int>(Path.size()) && Done < Reach; ++I)
	{
		const FGTPDrivePoint& A = Path[GTPDrive::Idx(I)];
		const FGTPDrivePoint& B = Path[GTPDrive::Idx(I + 1)];
		const float Dx = B.X - A.X, Dy = B.Y - A.Y;
		const float Length = std::hypot(Dx, Dy);
		if (Length < 1e-3f)
		{
			continue;
		}
		const float T = GTPDrive::Clamp(((X - A.X) * Dx + (Y - A.Y) * Dy) / (Length * Length), 0.f, 1.f);
		const float Off = std::hypot(A.X + Dx * T - X, A.Y + Dy * T - Y);
		if (Off < Best)
		{
			Best = Off;
			OutAlong = Done + T * Length;
			OutRight = (-(X - A.X) * Dy + (Y - A.Y) * Dx) / Length;
		}
		Done += Length;
	}
}

/** Path from its point From on, a point a metre, moved Right(metres along) to the right, up to Metres. */
template <typename FRight>
std::vector<FGTPDrivePoint> Moved(const std::vector<FGTPDrivePoint>& Path, int From, float Start, float Metres, FRight Right)
{
	std::vector<FGTPDrivePoint> Out;
	float Done = 0.f, Next = Start;
	for (int I = From; I + 1 < static_cast<int>(Path.size()) && Next <= Start + Metres; ++I)
	{
		const FGTPDrivePoint& A = Path[GTPDrive::Idx(I)];
		const FGTPDrivePoint& B = Path[GTPDrive::Idx(I + 1)];
		const float Length = std::hypot(B.X - A.X, B.Y - A.Y);
		if (Length < 1e-3f)
		{
			continue;
		}
		const float Dx = (B.X - A.X) / Length, Dy = (B.Y - A.Y) / Length;
		for (; Next <= Done + Length && Next <= Start + Metres; Next += 1.f)
		{
			const float R = Right(Next - Start);
			Out.push_back({A.X + Dx * (Next - Done) - Dy * R, A.Y + Dy * (Next - Done) + Dx * R});
		}
		Done += Length;
	}
	return Out;
}

inline float Ease(float T)
{
	const float U = GTPDrive::Clamp(T, 0.f, 1.f);
	return U * U * (3.f - 2.f * U);
}

/**
 * Metres Own can drive along Path before it comes within Margin of one of Others, those that move where they will be by
 * then; MaxMetres when nothing is on its way. A body it is already that close to counts only when it comes closer.
 */
inline float FreeAlong(const std::vector<FGTPDrivePoint>& Path, int Closest, const GTPTrafficJam::FBody& Own, const std::vector<FMover>& Others, const FGTPDriveSettings& Drive,
	float MaxMetres, const FSettings& S, std::vector<GTPTrafficJam::FBody>* OutWay = nullptr, int* OutBy = nullptr)
{
	constexpr float StepMetres = 0.4f;
	GTPTrafficJam::FBody Me = Own;
	float Yaw = std::atan2(Own.DirY, Own.DirX);
	std::vector<float> Was(Others.size());
	for (std::size_t I = 0; I < Others.size(); ++I)
	{
		Was[I] = GTPTrafficJam::Touch(Own, Others[I].Body, S.Margin) ? std::hypot(Others[I].Body.X - Own.X, Others[I].Body.Y - Own.Y) : -1.f;
	}
	int Count = 0;
	for (float Done = 0.f; Done < MaxMetres; Done += StepMetres, ++Count)
	{
		if (OutWay && Count % 3 == 0)
		{
			OutWay->push_back(Me);
		}
		const FGTPDriveCommand Command = GTPDrive::Decide(Path, Me.X, Me.Y, Yaw, 2.f, 3.f, -1.f, Drive, Closest);
		Yaw = GTPDrive::WrapAngle(Yaw + StepMetres / Drive.WheelBase * std::tan(Command.Steering * Drive.MaxSteerAngle));
		Me.DirX = std::cos(Yaw);
		Me.DirY = std::sin(Yaw);
		Me.X += Me.DirX * StepMetres;
		Me.Y += Me.DirY * StepMetres;
		const float When = std::fmin((Done + StepMetres) / S.Speed, S.MoversSeconds);
		for (std::size_t I = 0; I < Others.size(); ++I)
		{
			GTPTrafficJam::FBody Then = Others[I].Body;
			Then.X += Others[I].VX * When;
			Then.Y += Others[I].VY * When;
			if (!GTPTrafficJam::Touch(Me, Then, S.Margin))
			{
				Was[I] = -1.f;
				continue;
			}
			const float Away = std::hypot(Then.X - Me.X, Then.Y - Me.Y);
			if (Was[I] < 0.f || Away < Was[I] - 0.01f)
			{
				if (OutBy)
				{
					*OutBy = static_cast<int>(I);
				}
				return Done;
			}
			Was[I] = Away;
		}
	}
	if (OutWay)
	{
		OutWay->push_back(Me);
	}
	return MaxMetres;
}

/** The same along the lane itself, from beside it, for a car that comes back into it: whatever drives may go on or stop. */
inline float FreeOnLane(const std::vector<FGTPDrivePoint>& Path, int Closest, const GTPTrafficJam::FBody& Own, std::vector<FMover> Others, const FGTPDriveSettings& Drive, const FSettings& S)
{
	const float GoesOn = FreeAlong(Path, Closest, Own, Others, Drive, 10.f, S);
	for (FMover& Other : Others)
	{
		Other.VX = Other.VY = 0.f;
	}
	return std::fmin(GoesOn, FreeAlong(Path, Closest, Own, Others, Drive, 10.f, S));
}

/**
 * The first way round what stands ahead on Path that is free of Others, and that Fits(plan) takes (walls and kerbs, the
 * engine's business). Not found when what stands there is a whole row, or no way is free. MostTries ways a call (each
 * is up to 40 m driven on paper, a tenth of a millisecond), from Cursor on: bMore says there are others. bFromHere: it is
 * beside what it passes already; what it stands next to is part of the row, and it backs off for nothing.
 */
template <typename FFits>
FPlan Find(const std::vector<FGTPDrivePoint>& Path, int Closest, const GTPTrafficJam::FBody& Own, const std::vector<FMover>& Others, const FGTPDriveSettings& Drive, FFits Fits,
	int& Cursor, int MostTries, const FSettings& S = FSettings(), bool bFromHere = false)
{
	FPlan Plan;
	if (Path.size() < 3)
	{
		return Plan;
	}
	const int From = Closest > 0 ? Closest - 1 : 0;
	float Here = 0.f, HereRight = 0.f;
	Along(Path, From, Own.X, Own.Y, 40.f, Here, HereRight);
	// What stands in the lane ahead, one after the other: passed together up to LongestRow of them.
	float RowFrom = -1.f, RowTo = -1.f;
	for (int Again = 0; Again < 8; ++Again)
	{
		bool bMore = false;
		for (const FMover& Other : Others)
		{
			float OtherAt = 0.f, OtherRight = 0.f;
			Along(Path, From, Other.Body.X, Other.Body.Y, 60.f, OtherAt, OtherRight);
			if (std::fabs(OtherRight) > Own.HalfWidth + Other.Body.HalfWidth + S.Margin + 0.6f || std::hypot(Other.VX, Other.VY) > 1.5f || OtherAt < Here + (bFromHere ? -Own.HalfLength - Other.Body.HalfLength : 1.f))
			{
				continue;
			}
			// Its length along the lane: across it, a car takes its width.
			const float Half = Other.Body.HalfLength;
			if (RowFrom < 0.f ? OtherAt - Half < Here + Own.HalfLength + 13.f : (OtherAt - Half < RowTo + S.RowGap && OtherAt + Half > RowTo + 0.01f))
			{
				RowFrom = RowFrom < 0.f ? OtherAt - Half : std::fmin(RowFrom, OtherAt - Half);
				RowTo = std::fmax(RowTo, OtherAt + Half);
				bMore = true;
			}
		}
		if (!bMore)
		{
			break;
		}
	}
	if (RowFrom < 0.f || RowTo - RowFrom > S.LongestRow)
	{
		return Plan;
	}
	std::vector<FMover> Around = Others;
	for (FMover& Other : Around)
	{
		Other.Body.HalfLength += std::hypot(Other.VX, Other.VY) < 1.5f && Other.Body.HalfLength > 1.f ? S.Wander : 0.f;
	}
	const FGTPDriveSettings Near = Driving(Drive);
	const float Clear = RowTo + Own.HalfLength + 0.5f;
	constexpr int Sides = static_cast<int>(sizeof(S.Aside) / sizeof(S.Aside[0]));
	const int Backs = bFromHere ? 1 : static_cast<int>(sizeof(S.Back) / sizeof(S.Back[0]));
	const int First = Cursor < 0 || Cursor >= Sides * Backs ? 0 : Cursor;
	Cursor = 0;
	for (int Try = First; Try < Sides * Backs; ++Try)
	{
		if (Try - First >= MostTries)
		{
			Cursor = Try;
			Plan.bMore = true;
			return Plan;
		}
		const float Back = S.Back[Try / Sides];
		const float Aside = S.Aside[Try % Sides];
		GTPTrafficJam::FBody At = Own;
		At.X -= At.DirX * Back;
		At.Y -= At.DirY * Back;
		const float Start = Here - Back > 0.f ? Here - Back : 0.f;
		// Its place aside is held to the end of the row, then it comes back.
		const float Hold = Clear - Start;
		const float Whole = Hold + S.InMetres + 5.f;
		Plan.Path = Moved(Path, From, Start, Whole, [&](float D) {
			return D < Hold ? HereRight + (-Aside - HereRight) * Ease(D / S.OutMetres) : -Aside * (1.f - Ease((D - Hold) / S.InMetres));
		});
		if (static_cast<float>(Plan.Path.size()) < Hold)
		{
			continue; // the known way ends before the row does
		}
		Plan.Way.clear();
		const float Needed = std::fmin(Whole - 5.f, static_cast<float>(Plan.Path.size()) - 1.f);
		if (FreeAlong(Plan.Path, 0, At, Around, Near, Needed, S, &Plan.Way) < Needed)
		{
			continue;
		}
		Plan.Back = Back;
		Plan.Aside = Aside;
		if (Fits(Plan))
		{
			Plan.bFound = true;
			return Plan;
		}
	}
	return Plan;
}

enum class EWant : unsigned char
{
	Nothing,
	/** Look for a way round now (Find), and say what came of it (Found). */
	Look,
	/** On its way round: drive Plan.Path. */
	Round,
	/** Given up in the middle: it goes back a little the way it came. */
	Back,
	/** No way round for too long: the queue goes back the way it came. */
	Leave
};

struct FInput
{
	float Dt = 0.f;
	float Speed = 0.f;
	/** What is ahead (0: nothing) and where. It drives by itself: a car of the traffic with its driver. */
	long long Who = 0;
	float X = 0.f, Y = 0.f;
	bool bDrivesItself = false;
	/** Its light is not green, and the line is near: nobody is to blame, the time does not count. */
	bool bAtLight = false;
	/** Another driver went round the same thing a moment ago. */
	bool bOthersPass = false;
	/** It backs off, or is told to stop. */
	bool bBusy = false;
	/** Metres its path of the move is free, asked for while it is on it. */
	float RoundFreeM = 0.f;
	/** The move is at its end. */
	bool bRoundDone = false;
	/** What it goes round: its speed, and how far this car's middle is in front of its middle, along the lane. */
	float PassedSpeed = 0.f;
	float PassedByM = 0.f;
	/** Its own lane, asked for while it lets what it was going round go (IsLettingGo): metres free from where it
	 *  is (FreeOnLane), and metres to its middle. */
	float LaneFreeM = 0.f;
	float LaneOffM = 0.f;
};

/** One driver behind something that stands. */
struct FDriver
{
	FStands Stands;
	FPlan Plan;
	int Closest = 0;
	/** The next way to try (Find). */
	int Cursor = 0;
	/** Seconds behind it, the light and the moves back not counted. */
	float Blocked = 0.f;
	float LookLeft = 0.f;
	float RoundFor = 0.f;
	float RoundHeld = 0.f;
	bool bRound = false;
	/** What it goes round has driven off: it stands where it is until the lane behind it is free. */
	bool bLets = false;
	/** That lane is free: it drives back into it (Path of the lane, LaneFreeM), no longer Plan.Path. */
	bool bReturns = false;
	float GoesFor = 0.f;
	float StandsFor = 0.f;
	/** How the last move ended: back in the lane behind what had driven off. */
	bool bRejoined = false;

	bool IsBehind() const { return Blocked > 0.f; }
	bool IsLettingGo() const { return bRound && bLets; }

	EWant Step(const FInput& In, const FSettings& S = FSettings())
	{
		if (bRound)
		{
			RoundFor += In.Dt;
			if (S.bLetsGo && !In.bRoundDone)
			{
				const bool bGoes = In.PassedSpeed > S.GoesOffSpeed;
				GoesFor = bGoes ? GoesFor + In.Dt : 0.f;
				StandsFor = bGoes ? 0.f : StandsFor + In.Dt;
				// In front of it already, with its way free: it goes on.
				const bool bAhead = !bReturns && In.PassedByM > 0.f && In.RoundFreeM > 3.f;
				bLets = (bLets || GoesFor > S.GoesOffAfter) && !bAhead;
				if (bLets)
				{
					bReturns = bReturns || In.LaneFreeM >= S.RejoinMetres;
					if (bReturns && In.LaneOffM < 0.5f)
					{
						EndRound();
						bRejoined = true;
						return EWant::Nothing;
					}
					if (bReturns && In.LaneFreeM > 1.f)
					{
						RoundHeld = 0.f;
						return EWant::Round;
					}
					if (StandsFor < S.ReplanSeconds)
					{
						// Beside something that drives: neither its fault nor time lost.
						RoundFor -= In.Dt;
						return EWant::Round;
					}
				}
			}
			RoundHeld = std::fabs(In.Speed) < 0.3f && (bLets || In.RoundFreeM < 1.f) ? RoundHeld + In.Dt : 0.f;
			if (S.bLetsGo && !In.bRoundDone && RoundHeld > S.ReplanSeconds && RoundHeld < S.HeldSeconds)
			{
				LookLeft -= In.Dt;
				if (LookLeft <= 0.f)
				{
					LookLeft = 0.3f;
					return EWant::Look;
				}
			}
			if (!In.bRoundDone && RoundFor < S.LongestSeconds && RoundHeld < S.HeldSeconds)
			{
				return EWant::Round;
			}
			if (In.bRoundDone)
			{
				EndRound();
			}
			else if (bLets && In.PassedByM < 0.f && In.LaneOffM < S.InLaneMetres)
			{
				// Still behind it and hardly out of the lane: it waits there like anybody, nobody has to back off.
				EndRound();
				bRejoined = true;
				return EWant::Nothing;
			}
			// Given up in the middle: back behind what stands there, it looks again at once.
			bRound = false;
			Blocked = In.bRoundDone ? 0.f : S.LookSeconds;
			return In.bRoundDone ? EWant::Nothing : EWant::Back;
		}
		const bool bStands = Stands.Step(In.Dt, In.Who, In.X, In.Y, S);
		if (Stands.Who == 0 || (In.Who != 0 && (!bStands && Stands.Seconds < In.Dt * 1.5f)) || In.bDrivesItself)
		{
			Blocked = 0.f;
			return EWant::Nothing;
		}
		if (!bStands || In.bBusy || In.bAtLight || std::fabs(In.Speed) > 0.6f)
		{
			return EWant::Nothing;
		}
		Blocked += In.Dt;
		LookLeft -= In.Dt;
		if (Blocked < (In.bOthersPass ? S.FollowSeconds : S.LookSeconds) || LookLeft > 0.f)
		{
			return EWant::Nothing;
		}
		LookLeft = 0.6f;
		return EWant::Look;
	}

	/** What Find gave: Round, it goes now; Look, it backs off by Plan.Back first; Leave, it is time to give the lane up; Nothing, it waits. */
	EWant Found(FPlan&& Way, const FSettings& S = FSettings())
	{
		if (bRound)
		{
			// Planned again from the middle of it: the new way, or what was left of the time.
			if (Way.bFound)
			{
				Plan = static_cast<FPlan&&>(Way);
				StartRound();
			}
			else if (Way.bMore)
			{
				LookLeft = 0.f;
			}
			return EWant::Round;
		}
		Plan = static_cast<FPlan&&>(Way);
		if (Plan.bMore)
		{
			LookLeft = 0.f;
			return EWant::Nothing;
		}
		if (Plan.bFound && Plan.Back > 0.f)
		{
			// Again as soon as it has backed off, before it drives up to him once more.
			LookLeft = 0.f;
			return EWant::Look;
		}
		if (Plan.bFound)
		{
			RoundFor = 0.f;
			StartRound();
			return EWant::Round;
		}
		if (Blocked >= S.GiveUpSeconds)
		{
			Blocked = 0.f;
			return EWant::Leave;
		}
		return EWant::Nothing;
	}

	/** The end of the move is reached. */
	bool IsAtEnd() const { return Closest + 4 >= static_cast<int>(Plan.Path.size()); }

private:
	void StartRound()
	{
		bRound = true;
		bLets = false;
		bReturns = false;
		bRejoined = false;
		GoesFor = 0.f;
		StandsFor = 0.f;
		RoundHeld = 0.f;
		LookLeft = 0.f;
		Cursor = 0;
		Closest = 0;
	}

	void EndRound()
	{
		bRound = false;
		bLets = false;
		bReturns = false;
		Blocked = 0.f;
		Stands = FStands();
	}
};

/** Where a car has been, to go back the same way: a point every StepMetres, the last ones. */
struct FTrail
{
	static constexpr float StepMetres = 1.f;
	static constexpr std::size_t Most = 32;
	std::vector<FGTPDrivePoint> Points;

	/** Forwards. A jump (put elsewhere) starts it again. */
	void Note(float X, float Y)
	{
		if (!Points.empty())
		{
			const float Way = std::hypot(X - Points.back().X, Y - Points.back().Y);
			if (Way < StepMetres)
			{
				return;
			}
			if (Way > 6.f)
			{
				Points.clear();
			}
		}
		Points.push_back({X, Y});
		if (Points.size() > Most)
		{
			Points.erase(Points.begin());
		}
	}

	/** Backwards: the points passed again are dropped. False when none is left to go back to. */
	bool Back(float X, float Y, float DirX, float DirY)
	{
		while (!Points.empty() && (Points.back().X - X) * DirX + (Points.back().Y - Y) * DirY > -1.f)
		{
			Points.pop_back();
		}
		return !Points.empty();
	}

	/** Steering (-1 to 1) that takes the car back along it. */
	float Steering(float X, float Y, float Yaw, const FGTPDriveSettings& Drive) const
	{
		constexpr float Reach = 4.f;
		if (Points.empty())
		{
			return 0.f;
		}
		FGTPDrivePoint Aim = Points.back();
		for (std::size_t I = Points.size(); I-- > 0;)
		{
			Aim = Points[I];
			if (std::hypot(Aim.X - X, Aim.Y - Y) >= Reach)
			{
				break;
			}
		}
		const float Way = std::fmax(std::hypot(Aim.X - X, Aim.Y - Y), 1.f);
		const float Alpha = GTPDrive::WrapAngle(std::atan2(Aim.Y - Y, Aim.X - X) - Yaw - 3.14159265f);
		const float Angle = -std::atan(Drive.WheelBase * 2.f * std::sin(Alpha) / Way);
		return GTPDrive::Clamp(Angle / Drive.MaxSteerAngle, -1.f, 1.f);
	}
};
} // namespace GTPGoRound
