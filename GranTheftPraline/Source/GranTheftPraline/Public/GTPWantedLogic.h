#pragma once

// Wanted level, written without engine types so it can be simulated outside
// Unreal (tools/vehicles/wanted_sim). Units: seconds, metres, km/h.
//
// - Crimes add "heat". Stars are a step function of the heat (1 to 5).
// - Police who see the player keep the level; once nobody has seen the
//   player for the search time (longer at higher levels) the level is lost.
// - Arrest: a police unit within ArrestRange, for ArrestSeconds, of a player
//   who gives up: on foot standing still with no fight for a moment, or lying
//   down. Where the police do not shoot, an officer who keeps right behind a
//   runner arrests him too.
// - At the wheel, his car stopped: longer, so that a driver held up in a queue
//   has the time to drive on or to get out. WheelSeconds with an officer at the
//   driver's door, WheelCarSeconds with the police only within ArrestRange. While
//   the car gets anywhere, or shoves what holds it up, nobody opens its door
//   (FGTPWheelStruggle).

#include <algorithm>

enum class EGTPCrimeKind
{
	CarTheft,
	HitPedestrian,
	HitVehicle,
	HitPolice,
	/** Combat (docs/gameplay/combat): a person hurt, a weapon fired or pointed, a person or a police officer killed. */
	Assault,
	ShotsFired,
	ArmedThreat,
	Killing,
	KillPolice
};

constexpr int GTPCrimeKindCount = 9;

struct FGTPWantedSettings
{
	/** Heat needed for 1 .. 5 stars. */
	float StarHeat[5] = {20.f, 60.f, 120.f, 220.f, 360.f};

	float HeatCarTheft = 25.f;
	float HeatHitPedestrian = 35.f;
	float HeatHitVehicle = 12.f;
	float HeatHitPolice = 45.f;
	float HeatAssault = 15.f;
	float HeatShotsFired = 20.f;
	float HeatArmedThreat = 25.f;
	float HeatKilling = 60.f;
	float HeatKillPolice = 130.f; // 3 stars at once: more than a killing (2 stars)

	/** Weapon crimes come in bursts: shots and threats count once per this time (s), not once per CrimeCooldown. */
	float BurstCooldown = 5.f;

	/** The same kind of crime does not count twice within this time (a car dragging a person). */
	float CrimeCooldown = 2.0f;

	/** Under one star, what he did is forgotten when nothing more comes for this long (s); 0: never. */
	float ForgetSeconds = 60.f;

	float SearchBaseSeconds = 14.f;
	float SearchPerStarSeconds = 4.f;

	float ArrestRange = 7.f;
	float ArrestSeconds = 3.f;
	/** At the wheel: an officer at the door is this near (m) to the middle of the car; how long it then takes, and with a car alone (s). */
	float DoorRange = 3.5f;
	float WheelSeconds = 12.f;
	/** The officer has to be this near (m) to the driver's door itself, and a car that struggles is not opened. False: DoorRange, whatever the car does (as until 2 January). */
	bool bDriversDoor = true;
	float DoorReach = 1.8f;
	float WheelCarSeconds = 20.f;
	/** Faster than this he drives: at a crawl in a queue he is not told to drive on while he does. */
	float WheelMaxSpeedKmh = 5.f;
	/** Out of the car he keeps this much at most of what had filled. */
	float KeptOnFoot = 0.25f;
	/** False: at the wheel as on foot, ArrestSeconds within ArrestRange under ArrestMaxSpeedKmh (as until 27 December). */
	bool bWheelTime = true;
	float ArrestMaxSpeedKmh = 12.f;
	/** On foot he gives up under this speed, when he has not aimed, fired nor struck for QuietSeconds. */
	float StillKmh = 5.f;
	float QuietSeconds = 2.f;
	/** An officer this near (m) holds even a man who runs, unless he fights, while the police do not shoot at him. */
	float TouchRange = 2.6f;
	/** False: on foot he is arrested by anybody within ArrestRange, whatever he does (as until 24 December). */
	bool bMustGiveUp = true;

	/** Stars are never higher than this (M1 budget: fewer police cars on screen). */
	int MaxStars = 5;
};

/** What the arrest looks at, each step. */
struct FGTPArrestLook
{
	/** The nearest unit or officer (m); negative: nobody, or no arrest allowed. */
	float NearestPoliceMetres = -1.f;
	float PlayerSpeedKmh = 0.f;
	bool bOnFoot = false;
	/** Thrown to the ground. */
	bool bDown = false;
	/** Seconds since he last aimed, fired or struck. */
	float SinceFight = 1000.f;
	/** The police shoot at him at this level (GTPPoliceTactics::ShootsOnSight). */
	bool bUnderFire = false;
	/** The nearest officer with no round left (m), who can only seize him; negative: none. */
	float NearestEmptyHandedMetres = -1.f;
	/** The nearest officer on foot who can still act (m); negative: none. */
	float NearestOfficerMetres = -1.f;
	/** The same, to the driver's door of his car (m); negative: none. */
	float OfficerToDoorMetres = -1.f;
	/** Where he is (m). */
	float X = 0.f;
	float Y = 0.f;
};

/**
 * Does a car held up with the police on it still move? Anything more than the shaking of a car that stands counts, the
 * shoves at the car ahead too; but at one place that helps only so long, or he would rock there for ever.
 */
struct FGTPWheelStruggle
{
	/** It moved if it is this far (m) from where it was, this lately (s). */
	float StepMetres = 0.4f;
	float LatelySeconds = 0.7f;
	/** That helps for so long (s) until he has got this far (m). */
	float HelpsSeconds = 15.f;
	float PlaceMetres = 8.f;

	void Reset()
	{
		bKnown = false;
		SinceMoved = 1000.f;
		Struggled = 0.f;
	}

	/** True while it moves. */
	bool Step(float DeltaSeconds, float X, float Y)
	{
		if (!bKnown)
		{
			bKnown = true;
			StepX = PlaceX = X;
			StepY = PlaceY = Y;
			return false;
		}
		SinceMoved += DeltaSeconds;
		if (IsFrom(StepX, StepY, X, Y, StepMetres))
		{
			StepX = X;
			StepY = Y;
			SinceMoved = 0.f;
		}
		if (IsFrom(PlaceX, PlaceY, X, Y, PlaceMetres))
		{
			PlaceX = X;
			PlaceY = Y;
			Struggled = 0.f;
		}
		const bool bMoves = SinceMoved < LatelySeconds && Struggled < HelpsSeconds;
		Struggled += bMoves ? DeltaSeconds : 0.f;
		return bMoves;
	}

private:
	static bool IsFrom(float AX, float AY, float BX, float BY, float Metres) { return (AX - BX) * (AX - BX) + (AY - BY) * (AY - BY) >= Metres * Metres; }

	bool bKnown = false;
	float StepX = 0.f;
	float StepY = 0.f;
	float PlaceX = 0.f;
	float PlaceY = 0.f;
	float SinceMoved = 1000.f;
	float Struggled = 0.f;
};

enum class EGTPWantedPhase
{
	Clear,
	/** Police have seen the player within the search time. */
	Pursuit,
	/** Nobody has seen the player: the flashing stars of the search. */
	Searching
};

class FGTPWantedState
{
public:
	explicit FGTPWantedState(const FGTPWantedSettings& InSettings = FGTPWantedSettings()) : Settings(InSettings) {}

	int GetStars() const
	{
		int Stars = 0;
		for (int I = 0; I < 5; ++I)
		{
			if (Heat >= Settings.StarHeat[I])
			{
				Stars = I + 1;
			}
		}
		return std::min(Stars, Settings.MaxStars);
	}

	float GetHeat() const { return Heat; }
	EGTPWantedPhase GetPhase() const { return GetStars() == 0 ? EGTPWantedPhase::Clear : (SearchLeft < SearchTotal ? EGTPWantedPhase::Searching : EGTPWantedPhase::Pursuit); }
	/** 0 = just lost sight, 1 = about to lose the level; 0 in pursuit. */
	float GetSearchProgress() const { return SearchTotal > 0.f ? 1.f - SearchLeft / SearchTotal : 0.f; }
	/** 0 to 1: it does not fill at the same speed all along (SecondsToArrest). */
	float GetArrestProgress() const { return std::min(Arrest, 1.f); }

	/** Adds a crime at Time (s); returns true when the heat changed. */
	bool AddCrime(EGTPCrimeKind Kind, float Time)
	{
		const int Index = static_cast<int>(Kind);
		const bool bBurst = Kind == EGTPCrimeKind::ShotsFired || Kind == EGTPCrimeKind::ArmedThreat;
		if (Time - LastCrimeTime[Index] < (bBurst ? Settings.BurstCooldown : Settings.CrimeCooldown))
		{
			return false;
		}
		LastCrimeTime[Index] = Time;
		if (GetStars() == 0 && Settings.ForgetSeconds > 0.f && Time - LastAnyTime > Settings.ForgetSeconds)
		{
			Heat = 0.f;
		}
		LastAnyTime = Time;
		float Add = 0.f;
		switch (Kind)
		{
		case EGTPCrimeKind::CarTheft: Add = Settings.HeatCarTheft; break;
		case EGTPCrimeKind::HitPedestrian: Add = Settings.HeatHitPedestrian; break;
		case EGTPCrimeKind::HitVehicle: Add = Settings.HeatHitVehicle; break;
		case EGTPCrimeKind::HitPolice: Add = Settings.HeatHitPolice; break;
		case EGTPCrimeKind::Assault: Add = Settings.HeatAssault; break;
		case EGTPCrimeKind::ShotsFired: Add = Settings.HeatShotsFired; break;
		case EGTPCrimeKind::ArmedThreat: Add = Settings.HeatArmedThreat; break;
		case EGTPCrimeKind::Killing: Add = Settings.HeatKilling; break;
		case EGTPCrimeKind::KillPolice: Add = Settings.HeatKillPolice; break;
		}
		Heat = std::min(Heat + Add, Settings.StarHeat[4] + 40.f);
		RestartSearch();
		return true;
	}

	/** One step. bSeen: some police unit has the player in sight now. */
	void Tick(float DeltaSeconds, bool bSeen, float SearchRate = 1.f)
	{
		if (GetStars() == 0)
		{
			Heat = 0.f;
			SearchLeft = SearchTotal = 0.f;
			return;
		}
		if (bSeen)
		{
			RestartSearch();
			return;
		}
		SearchLeft -= DeltaSeconds * SearchRate;
		if (SearchLeft <= 0.f)
		{
			Clear();
		}
	}

	/**
	 * The player changed car or clothes out of sight: only Keep (0..1) of the search time stays.
	 * No effect while police have the player in sight (no search running) or with no stars.
	 */
	bool ShortenSearch(float Keep)
	{
		if (GetStars() == 0 || SearchTotal <= 0.f)
		{
			return false;
		}
		SearchLeft = std::min(SearchLeft, SearchTotal * std::min(Keep, 0.99f));
		return true;
	}

	bool IsPoliceClose(const FGTPArrestLook& Look) const
	{
		return Look.NearestPoliceMetres >= 0.f && Look.NearestPoliceMetres <= Settings.ArrestRange;
	}

	/** Does he let himself be arrested? At the wheel: nearly stopped. On foot: down, or still and not fighting. */
	bool GivesUp(const FGTPArrestLook& Look) const
	{
		if (!Look.bOnFoot)
		{
			return Look.PlayerSpeedKmh <= (Settings.bWheelTime ? Settings.WheelMaxSpeedKmh : Settings.ArrestMaxSpeedKmh);
		}
		return !Settings.bMustGiveUp || Look.bDown || (Look.PlayerSpeedKmh < Settings.StillKmh && Look.SinceFight >= Settings.QuietSeconds);
	}

	/** An officer on foot is at his door. */
	bool IsAtTheDoor(const FGTPArrestLook& Look) const
	{
		const float Metres = Settings.bDriversDoor ? Look.OfficerToDoorMetres : Look.NearestOfficerMetres;
		return !Look.bOnFoot && Metres >= 0.f && Metres <= (Settings.bDriversDoor ? Settings.DoorReach : Settings.DoorRange);
	}

	/** How long the whole arrest takes as he is now (s). */
	float SecondsToArrest(const FGTPArrestLook& Look) const
	{
		if (Look.bOnFoot || !Settings.bWheelTime)
		{
			return Settings.ArrestSeconds;
		}
		return IsAtTheDoor(Look) ? Settings.WheelSeconds : Settings.WheelCarSeconds;
	}

	/** Seconds left before the arrest if nothing changes, for the warning on the screen. */
	float GetArrestSecondsLeft(const FGTPArrestLook& Look) const { return (1.f - GetArrestProgress()) * SecondsToArrest(Look); }

	/** Returns true when the player is arrested this step. What had filled goes down again while he drives, runs or fights. */
	bool UpdateArrest(float DeltaSeconds, const FGTPArrestLook& Look)
	{
		if (Look.bOnFoot && !bWasOnFoot && Settings.bWheelTime)
		{
			// Getting out is an answer to the warning: he has the time to run.
			Arrest = std::min(Arrest, Settings.KeptOnFoot);
		}
		bWasOnFoot = Look.bOnFoot;
		bool bStruggles = false;
		if (Look.bOnFoot || !Settings.bWheelTime || !Settings.bDriversDoor || !IsPoliceClose(Look))
		{
			Struggle.Reset();
		}
		else
		{
			bStruggles = Struggle.Step(DeltaSeconds, Look.X, Look.Y);
		}
		// Seized though he runs: by anybody while the police do not shoot, by an officer with no round left at any level.
		const bool bSeized = Look.NearestEmptyHandedMetres >= 0.f && Look.NearestEmptyHandedMetres <= Settings.TouchRange;
		const bool bHeld = Look.bOnFoot && Look.SinceFight >= Settings.QuietSeconds
			&& (bSeized || (!Look.bUnderFire && Look.NearestPoliceMetres <= Settings.TouchRange));
		if (GetStars() > 0 && IsPoliceClose(Look) && ((GivesUp(Look) && !bStruggles) || bHeld))
		{
			Arrest += DeltaSeconds / std::max(0.01f, SecondsToArrest(Look));
		}
		else
		{
			Arrest = std::max(0.f, Arrest - 2.f * DeltaSeconds / std::max(0.01f, Settings.ArrestSeconds));
		}
		return Arrest >= 1.f;
	}

	/** Sets the level directly (tests, video): Stars 0 to 5. */
	void ForceStars(int Stars)
	{
		Stars = Stars < 0 ? 0 : (Stars > 5 ? 5 : Stars);
		Heat = Stars == 0 ? 0.f : Settings.StarHeat[Stars - 1];
		Arrest = 0.f;
		if (Stars > 0)
		{
			RestartSearch();
		}
	}

	void Clear()
	{
		Heat = 0.f;
		SearchLeft = SearchTotal = 0.f;
		Arrest = 0.f;
	}

	const FGTPWantedSettings& GetSettings() const { return Settings; }
	void SetMustGiveUp(bool bMust) { Settings.bMustGiveUp = bMust; }
	void SetWheelTime(bool bTime) { Settings.bWheelTime = bTime; }
	/** As from 27 December to 2 January: 6 s with an officer anywhere within DoorRange, and only driving on empties the bar. */
	void SetAnyDoor()
	{
		Settings.bDriversDoor = false;
		Settings.WheelSeconds = 6.f;
	}
	void SetForgetSeconds(float Seconds) { Settings.ForgetSeconds = Seconds; }

private:
	void RestartSearch()
	{
		SearchTotal = Settings.SearchBaseSeconds + Settings.SearchPerStarSeconds * static_cast<float>(GetStars());
		SearchLeft = SearchTotal;
	}

	FGTPWantedSettings Settings;
	float Heat = 0.f;
	float SearchLeft = 0.f;
	float SearchTotal = 0.f;
	/** How much of the arrest is done, 0 to 1. */
	float Arrest = 0.f;
	bool bWasOnFoot = true;
	FGTPWheelStruggle Struggle;
	float LastAnyTime = -1000.f;
	float LastCrimeTime[GTPCrimeKindCount] = {-1000.f, -1000.f, -1000.f, -1000.f, -1000.f, -1000.f, -1000.f, -1000.f, -1000.f};
};

namespace GTPWanted
{
	/** Police cars sent for a number of stars (M1 budget, ADR-0004), never more than MaxUnits. */
	inline int UnitsForStars(int Stars, int MaxUnits)
	{
		static const int Table[6] = {0, 1, 2, 2, 3, 4};
		const int Wanted = Table[Stars < 0 ? 0 : (Stars > 5 ? 5 : Stars)];
		return std::min(Wanted, MaxUnits);
	}

	/** Top speed (km/h) of a police car in pursuit: a bit faster at each level, never faster than a city car can hold the road. */
	inline float ChaseSpeedKmh(int Stars)
	{
		return 55.f + 10.f * static_cast<float>(Stars < 0 ? 0 : (Stars > 5 ? 5 : Stars));
	}
}

/**
 * One report of a kind of crime every Gap seconds, counted apart with and without a victim on the scene.
 *
 * A car scraping another gives a hit every physics contact: at gate 85 the same collision was reported 26 times in
 * three frames (3, 10 and 13 times a frame), each one asking every person of the map for a line of sight, each one
 * queued as a phone call of its own. The heat counted it once (FGTPWantedState::AddCrime); the work was done 26 times.
 */
struct FGTPCrimeReportGate
{
	float Gap = 0.5f;

	FGTPCrimeReportGate()
	{
		for (int Kind = 0; Kind < GTPCrimeKindCount; ++Kind)
		{
			Last[Kind][0] = Last[Kind][1] = -1000.f;
		}
	}

	/** True when this report is to be looked at; false when one of the same kind was less than Gap seconds ago. */
	bool Take(EGTPCrimeKind Kind, bool bVictim, float Time)
	{
		float& Before = Last[static_cast<int>(Kind)][bVictim ? 1 : 0];
		// A clock that went back (a new map): start over.
		if (Time >= Before && Time - Before < Gap)
		{
			++LeftOut;
			return false;
		}
		Before = Time;
		return true;
	}

	/** Reports left out since the last call of this. */
	int TakeLeftOut()
	{
		const int Count = LeftOut;
		LeftOut = 0;
		return Count;
	}

private:
	float Last[GTPCrimeKindCount][2];
	int LeftOut = 0;
};
