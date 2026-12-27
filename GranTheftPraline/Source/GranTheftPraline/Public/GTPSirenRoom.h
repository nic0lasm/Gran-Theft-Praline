#pragma once

// How a car of the traffic makes way for a police car with its siren on, written without engine types so it can be
// tested outside Unreal (tools/vehicles/wanted_sim/siren_room_test.cpp). Units: metres, seconds; a direction is a unit
// vector; the plane is the one of GTPDriveLogic.h.
//
// Eighteen flights of 23/12: whether the police stay near the player is decided at one sharp corner, where the units
// average 21 km/h against 52 elsewhere, partly behind cars of the traffic. So a car that is in a corner or close to one
// never stops there: it drives out of it, faster. On a straight it draws to the kerb and stops if there is room, and
// drives on faster if there is none. Before a junction the police car is coming to, it waits at the line.
//
// Four flights of the evening of 23/12: a police car coming to a junction from another street counted as "behind" the
// cars of the side streets, which were near their own line, so in a corner, so sent on: straight in front of it. In
// three flights out of four a unit at 83 to 87 km/h met one there. Only a siren in the car's own street, or behind it
// round the corner it has just taken, sends it on; for any other the junction ahead is not to be entered.

#include <cmath>

namespace GTPSiren
{
	struct FSettings
	{
		/** A siren is heard and answered from this far (m). */
		float HeardM = 60.f;
		/** This near the end of its lane, or its start, a car is in the corner (m). */
		float CornerM = 15.f;
		/** It draws to the kerb only with this much of its lane left (m). */
		float PullOverRoomM = 30.f;
		/** A police car on a parallel street: this far to the side (m). */
		float ParallelM = 12.f;
		/** A car that waits at its line leaves it only for a siren in its own lane: this far to the side (m). */
		float OwnLaneM = 4.f;
		/** How far it draws to the right (m), and for how long before it stops there (s). */
		float KerbM = 1.f;
		float DrawSeconds = 1.5f;
		float DrawScale = 0.5f;
		/** Its speed, of the lane's, when it drives on to clear the way. */
		float ClearScale = 1.6f;
		/** A police car this near behind it: it goes through a red light rather than keep it there (m). */
		float PressedM = 30.f;
		/**
		 * The siren in its own street this near, a car at a red light leaves on red when the junction is free: it still
		 * takes its turn there, and stops for people. The queue behind it, with the police car in it, gets away.
		 * Drawing aside in a queue would not do: 4 m from bumper to bumper, a car turned full lock moves 0.4 m to the
		 * side before it touches the next. 0: only within PressedM, as until 27 December.
		 */
		float LeavesRedM = 60.f;
		/** It stops short of the line by this much (m), braking no harder than this (m/s2). */
		float LineM = 3.f;
		float BrakeMps2 = 3.5f;
		/** It stands this long at most for a siren, then drives normally for RestSeconds. */
		float MaxStandSeconds = 8.f;
		float RestSeconds = 10.f;
		/** The siren gone, it sets off after this (s). */
		float SettleSeconds = 1.f;
	};

	/** A police car with its siren on. */
	struct FSiren
	{
		float X = 0.f;
		float Y = 0.f;
		float DirX = 1.f;
		float DirY = 0.f;
	};

	/** The car of the traffic that hears it. */
	struct FCar
	{
		float X = 0.f;
		float Y = 0.f;
		float DirX = 1.f;
		float DirY = 0.f;
		float Speed = 0.f;
		/** The end of its lane, how far it still is along the lane (negative: past it), and how far the car is from the lane's start. */
		float EndX = 0.f;
		float EndY = 0.f;
		float ToEnd = 0.f;
		float FromStart = 0.f;
		/** The lane ends at a junction. */
		bool bJunction = false;
		/** There is room beside it at the kerb. */
		bool bKerbFree = false;
	};

	enum class EAsk
	{
		None,
		/** Draw to the kerb and stop. */
		PullOver,
		/** Wait at the line of the junction ahead. */
		HoldAtLine,
		/** Drive on, faster: there is no room here, or this is a corner. */
		Clear,
	};

	/** What one siren asks of a car that does Now. OutMetres: how far the siren is. */
	inline EAsk Ask(const FSiren& Siren, const FCar& Car, EAsk Now, const FSettings& S, float& OutMetres)
	{
		const float Dx = Car.X - Siren.X, Dy = Car.Y - Siren.Y;
		OutMetres = std::hypot(Dx, Dy);
		if (OutMetres > S.HeardM)
		{
			return EAsk::None;
		}
		const float Same = Siren.DirX * Car.DirX + Siren.DirY * Car.DirY;
		const bool bPassed = Dx * Siren.DirX + Dy * Siren.DirY < 0.f;
		const bool bBehindMe = Dx * Car.DirX + Dy * Car.DirY > 0.f;
		const float Side = std::fabs(Dx * Siren.DirY - Dy * Siren.DirX);
		const bool bMyStreet = Same > 0.7f && Side <= (Now == EAsk::HoldAtLine ? S.OwnLaneM : S.ParallelM);
		// Out of its own street, or not yet in the next: it stands where the police car comes through.
		const bool bInCorner = Same > -0.3f && Same <= 0.7f && Now != EAsk::HoldAtLine && (Car.FromStart < S.CornerM || Car.ToEnd <= 0.f);
		if (bBehindMe && !bPassed && (bMyStreet || bInCorner))
		{
			// It comes from behind: on this street, or round the corner this car has just taken.
			if (Car.ToEnd < S.CornerM || Car.FromStart < S.CornerM)
			{
				return EAsk::Clear;
			}
			// A car already at the kerb stays there: it is not asked again whether it can.
			return Now == EAsk::PullOver || (Car.bKerbFree && Car.ToEnd >= S.PullOverRoomM) ? EAsk::PullOver : EAsk::Clear;
		}
		// It comes to the junction ahead from another street.
		const float Ex = Car.EndX - Siren.X, Ey = Car.EndY - Siren.Y;
		const bool bComesToIt = Ex * Siren.DirX + Ey * Siren.DirY > 0.f && std::hypot(Ex, Ey) < S.HeardM;
		if (Car.bJunction && bComesToIt && (Same < 0.7f || Now == EAsk::HoldAtLine) && Car.ToEnd > 0.f && Car.ToEnd < S.PullOverRoomM)
		{
			const float Braking = Car.Speed * Car.Speed / (2.f * S.BrakeMps2);
			return Now == EAsk::HoldAtLine || Car.ToEnd - S.LineM >= Braking ? EAsk::HoldAtLine : EAsk::None;
		}
		return EAsk::None;
	}

	/** Of what two sirens ask, what is done: a car that must leave a corner never stands for another siren. */
	inline EAsk Stronger(EAsk A, EAsk B) { return static_cast<int>(A) > static_cast<int>(B) ? A : B; }

	struct FOutput
	{
		EAsk Does = EAsk::None;
		/** As if the car stood this far to its right (GTPTrafficReact::FOutput): negative, it drives to the right of its lane. */
		float LateralOffset = 0.f;
		float SpeedScale = 1.f;
		bool bIgnoreSignals = false;
		/** The light alone does not hold it: the junction and the people on the crossing still do. */
		bool bLeavesRed = false;
		/** Stands at the kerb. */
		bool bStop = false;
		/** Metres to the point it stops at before the junction, negative: none. */
		float StopM = -1.f;
	};

	struct FRoom
	{
		EAsk Does = EAsk::None;
		float Seconds = 0.f;
		float QuietSeconds = 0.f;
		float RestLeft = 0.f;

		/** One frame: what the sirens ask (Asked, the nearest of them NearestM away), what the car does. */
		FOutput Step(float DeltaSeconds, EAsk Asked, float NearestM, const FCar& Car, const FSettings& S)
		{
			RestLeft = RestLeft > DeltaSeconds ? RestLeft - DeltaSeconds : 0.f;
			if (RestLeft > 0.f && Asked != EAsk::Clear)
			{
				Asked = EAsk::None;
			}
			if (Asked == Does)
			{
				Seconds += DeltaSeconds;
				QuietSeconds = 0.f;
			}
			else if (Asked == EAsk::None && QuietSeconds + DeltaSeconds < S.SettleSeconds)
			{
				Seconds += DeltaSeconds;
				QuietSeconds += DeltaSeconds;
			}
			else
			{
				Does = Asked;
				Seconds = 0.f;
				QuietSeconds = 0.f;
			}
			if ((Does == EAsk::PullOver || Does == EAsk::HoldAtLine) && Seconds > S.MaxStandSeconds)
			{
				Does = EAsk::None;
				Seconds = 0.f;
				QuietSeconds = 0.f;
				RestLeft = S.RestSeconds;
			}
			FOutput Out;
			Out.Does = Does;
			switch (Does)
			{
			case EAsk::PullOver:
				Out.LateralOffset = -S.KerbM;
				Out.SpeedScale = S.DrawScale;
				Out.bStop = Seconds >= S.DrawSeconds;
				break;
			case EAsk::HoldAtLine:
				Out.StopM = Car.ToEnd > S.LineM ? Car.ToEnd - S.LineM : 0.f;
				break;
			case EAsk::Clear:
				Out.SpeedScale = S.ClearScale;
				Out.bIgnoreSignals = NearestM < S.PressedM;
				Out.bLeavesRed = NearestM < S.LeavesRedM;
				break;
			default:
				break;
			}
			return Out;
		}
	};

	inline const char* AskName(EAsk A)
	{
		static const char* const Names[] = {"drives normally", "draws to the kerb", "waits at the line", "drives on to clear the way"};
		return Names[static_cast<int>(A)];
	}
}
