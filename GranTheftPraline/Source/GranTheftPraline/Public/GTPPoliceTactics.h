// Engine-free police tactics: when officers get out of their car, when they may shoot, where they
// search after losing sight, how a foot chase closes in. Compiled by the unreal module and by the
// plain C++ test tools/vehicles/wanted_sim/tactics_test.cpp (CI job "wanted-rules").
#pragma once

#include <algorithm>
#include <cmath>

namespace GTPPoliceTactics
{
	struct FSettings
	{
		/** A car this close to a player on foot (cm) puts its officer out. */
		float DeployRange = 3500.f;
		/** A car that cannot move (blocked, stuck) deploys at this range at any level (cm). */
		float StuckDeployRange = 6000.f;
		float FootSpeedCmS = 430.f;
		float FireRange = 3500.f;
		/** Stars at which the police shoot on sight. Below, only after the player fired or threatened. */
		int ShootStars = 3;
		/** Spread multiplier handed to UGTPWeaponComponent::FireAt: the lower the level, the worse the aim. */
		float SpreadAtThree = 2.5f;
		float SpreadPerExtraStar = 0.35f;
		/** Seconds between two shots of one officer, by level. */
		float FireIntervalAtThree = 1.1f;
		float FireIntervalMin = 0.7f;
		/** Search: first ring radius and growth per second spent searching (cm). */
		float SearchRadius = 1500.f;
		float SearchGrowthCmS = 60.f;
		float SearchMaxRadius = 6000.f;
		float ArriveRadius = 150.f;
		/** How near an officer comes (cm): to a man who gives up or whom he may not shoot, and to one he shoots at. */
		float ArrestHold = 200.f;
		float FireHold = 550.f;
		/** Once there he does not follow before the man is this much further. */
		float HoldSlack = 300.f;
		/** How near he comes to a man he can only seize with his hands (no round left, or his gun is gone). */
		float SeizeHold = 90.f;
	};

	/** What the police do at each level (1 to 5): the escalation the player feels. */
	struct FProfile
	{
		int Cars = 0;
		/** Top speed of a car in pursuit (km/h) and how hard it pushes through traffic. */
		float ChaseKmh = 0.f;
		bool bRam = false;
		/** Some cars come from in front of the player, not only from behind. */
		bool bFlank = false;
		int RoadblockCars = 0;
	};

	inline FProfile Profile(int Stars, int MaxCars)
	{
		static const FProfile Table[6] = {
			{0, 0.f, false, false, 0},
			{1, 70.f, false, false, 0},
			{3, 90.f, false, true, 0},
			{4, 105.f, true, true, 2},
			{4, 120.f, true, true, 2},
			{4, 135.f, true, true, 2},
		};
		FProfile Out = Table[Stars < 0 ? 0 : (Stars > 5 ? 5 : Stars)];
		Out.Cars = std::min(Out.Cars, MaxCars);
		return Out;
	}

	/** What the probe of a unit's car meets ahead of its bumper. */
	enum class EMet
	{
		Nothing,
		Quarry,    // the man the police are after, or the car he drives
		Police,    // a police car (a unit, a roadblock car) or an officer on foot
		Person,
		Other,     // a car of the traffic, a parked car, a thing that moves when pushed
	};

	/**
	 * The obstacle a unit drives by (metres ahead of its bumper, negative: none), from what its probe met Metres ahead.
	 *
	 * A unit that rams (FProfile::bRam, from three stars) does not brake for the man it is after or the car he is in.
	 * It brakes for everything else. Until gate 101 it looked at nothing at all: at 105 to 135 km/h into the parked
	 * cars, the roadblock cars of its own side, the other units and the people on the road. Gate 93's long take,
	 * three then four stars, 60 seconds: four units with no wheel on the ground and "obstacle=-1", one of them on its
	 * roof 5 s after it was made, 1.1 m higher than it was made, one 1.6 m higher 6 s after it backed off from a car
	 * 75 cm ahead of its bumper, one that had just slowed from 44 to 6 km/h where a roadblock car stood. Read from
	 * those lines and the code: no line says what each of them climbed.
	 * What it still pushes through, from a crawl: ShovesThrough.
	 */
	inline float ObstacleFor(float Metres, EMet Met, bool bRams)
	{
		return bRams && Met == EMet::Quarry ? -1.f : Metres;
	}

	/**
	 * Does a unit held up behind what it met push through it after a moment (AGTPPoliceDirector: 1.5 s under 15 km/h)?
	 * A car in its way, and the car of the man it is after: yes. A colleague or a person: it waits, as any driver.
	 * (A unit stopped 4 s far from the player still pushes through whatever holds it.)
	 */
	inline bool ShovesThrough(EMet Met)
	{
		return Met == EMet::Other || Met == EMet::Quarry;
	}

	/** A unit is held up behind what is nearer than this ahead of its bumper (m), and under this speed (km/h) below the ramming levels. */
	constexpr float HeldUpMetres = 12.f;
	constexpr float HeldUpKmh = 15.f;

	/**
	 * Is a unit held up behind what it met, this frame? After a moment of it the unit pushes through for a few seconds.
	 * From two stars, behind something it shoves (ShovesThrough) nearer than HeldUpMetres. Under three stars only at a
	 * crawl, as before. From three (bRams) at any speed: a unit that now brakes for the cars of the traffic would
	 * follow one at 30 km/h down a whole street; it bumps it out of its way instead, from the speed of that car and
	 * not from 105 km/h.
	 * A thing it touches is 0 m ahead: held up too. Until the flights of 23/12 a unit against one was not, and stood for
	 * the 4 s of PushesThrough.
	 */
	inline bool IsHeldUp(float Kmh, float ObstacleMetres, EMet Met, int Stars, bool bRams)
	{
		return Stars >= 2 && ObstacleMetres >= 0.f && ObstacleMetres < HeldUpMetres && ShovesThrough(Met) && (bRams || Kmh < HeldUpKmh);
	}

	/**
	 * The speed (m/s) of what a unit met ahead when that drives the unit's own way, for the unit to follow it at a time
	 * gap (GTPDrive::Decide, LeaderSpeed); negative: the unit stops short of it, as short of a wall.
	 *
	 * AlongMps: the speed of what was met along the unit's own heading (negative: it comes the other way).
	 * Until gate 102 everything met was a wall: gate 102, three units behind one another on the way of the flight, the
	 * second at 66 km/h with "obstacle=29.8 m met=police brake=1.00", the whole brake for a colleague who drove 30 m
	 * ahead of it; again at 46 km/h and 13 m. The units averaged 40 km/h after a player at 59.
	 * A colleague, a car of the traffic, the car of the man it is after below the ramming levels: followed from
	 * FollowMinMps. A person is never followed: the unit stops for someone who walks on the road.
	 */
	constexpr float FollowMinMps = 2.f;
	inline float LeaderSpeed(EMet Met, float AlongMps)
	{
		const bool bDrives = Met == EMet::Police || Met == EMet::Other || Met == EMet::Quarry;
		return bDrives && AlongMps >= FollowMinMps ? AlongMps : -1.f;
	}

	/** A unit this near a colleague (m) touches it; faster than it by more than this (m/s) it still brakes. */
	constexpr float TouchMetres = 1.5f;
	constexpr float TouchFasterMps = 1.5f;

	/**
	 * Does a unit let go of its pedals, against a colleague that drives its way? A flight of 25/12: the second car came
	 * from a side street into the first, and they stayed hooked for 12 s, one with the whole brake for a colleague 0 m
	 * ahead of it, the other with the whole throttle and the push: 23, 25 then 33 km/h, three seconds apart, both 250 m
	 * behind him. The brake of the one behind held them both; with nothing on its pedals the one ahead pulls clear.
	 */
	inline bool LetsGoOfColleague(EMet Met, float ObstacleMetres, float MyMps, float LeaderMps)
	{
		return Met == EMet::Police && ObstacleMetres >= 0.f && ObstacleMetres < TouchMetres && LeaderMps >= FollowMinMps && MyMps < LeaderMps + TouchFasterMps;
	}

	/** How a unit left behind catches up (CatchUpKmh). */
	struct FCatchUp
	{
		/** From this level on: one star is a patrol that follows at its own speed, and a fast car loses it. */
		int FromStars = 2;
		/** A unit nearer than this to the man it is after drives at its level's speed (m). */
		float FromM = 60.f;
		/** From this far it may drive TopKmh; between the two, as much of the way from its level's speed to TopKmh as it is far (m, km/h). */
		float FullM = 150.f;
		float TopKmh = 140.f;
		/** And never less than his own speed and this much, by the same share: he does not leave it behind again from FromM. */
		float GainKmh = 35.f;
	};

	/**
	 * The top speed (km/h) of a unit that drives after the man it is after: its level's (LevelKmh), and more when he
	 * has left it behind.
	 *
	 * The level's speed was all a unit had: 63 km/h on the lanes at one star, 81 at two, 94 at three (0.9 of
	 * FProfile::ChaseKmh), after a flight that holds 99 km/h on the quay. Gate 93, the first 20 s: the nearest unit
	 * 82 m away on average when the car reaches the quay, 132 m ten seconds of quay later. Gates 99 to 102: within
	 * 80 m of him 10, 43, 8 and 5 % of the time, the nearest unit 146 to 169 m away on average, with units that
	 * drive (0 back-off, 0 given up at 102). No unit that is behind a faster car comes back to it at a lower speed.
	 * Bends, obstacles and the end of the road still slow it as before: this is the speed it may reach, not one it holds.
	 */
	inline float CatchUpKmh(float LevelKmh, float QuarryKmh, float DistanceM, int Stars, const FCatchUp& C)
	{
		if (Stars < C.FromStars || DistanceM <= C.FromM || C.FullM <= C.FromM || LevelKmh >= C.TopKmh)
		{
			return LevelKmh;
		}
		const float Share = DistanceM >= C.FullM ? 1.f : (DistanceM - C.FromM) / (C.FullM - C.FromM);
		// As much of the way to its top speed as it is far, and never less than his own speed and a share of GainKmh:
		// behind a car that drives faster than its level, a unit 61 m away would otherwise fall back to 87 m.
		const float ByDistance = LevelKmh + (C.TopKmh - LevelKmh) * Share;
		const float ByHim = (QuarryKmh > 0.f ? QuarryKmh : 0.f) + C.GainKmh * Share;
		const float Faster = ByDistance > ByHim ? ByDistance : ByHim;
		return Faster < C.TopKmh ? Faster : C.TopKmh;
	}

	/**
	 * A roadblock car and a man who can no longer flee. Gate 103: the player gave up 17 m from a roadblock car. It stood
	 * where it had been put, as a roadblock car does, saw him for 9 s, was taken away after 12 s as a car that does not
	 * move, and nobody arrested him: the level was lost 40 s later. Such a car is from then on a unit like the others.
	 */
	struct FBlockRelease
	{
		/** He is within this of the car (m), on foot or slower than StandKmh, for this long (s). */
		float WithinM = 60.f;
		float StandKmh = 12.f;
		float Seconds = 1.5f;
	};

	/** The seconds a roadblock car has had a man who stands near it, after one more frame; nothing as soon as he does not. */
	inline float BlockNearSeconds(float Seconds, float Dt, float AwayM, float QuarryKmh, bool bOnFoot, int Stars, const FBlockRelease& R)
	{
		return Stars > 0 && AwayM <= R.WithinM && (bOnFoot || QuarryKmh < R.StandKmh) ? Seconds + Dt : 0.f;
	}

	/** Does the roadblock car leave its place for him now? */
	inline bool LeavesBlock(float NearSeconds, const FBlockRelease& R)
	{
		return NearSeconds >= R.Seconds;
	}

	/**
	 * Does a unit that stands far from him push through what is ahead of it? Not through a colleague: it climbed on it
	 * (gate 103: two units off their wheels, one 1.5 m above the road, in the queue behind a standing car).
	 */
	inline bool PushesThrough(float StoppedSeconds, EMet Met)
	{
		return StoppedSeconds > 4.f && Met != EMet::Police;
	}

	/**
	 * Does a unit held by a colleague that stands back off, to let it go? Two units nose against flank each saw the
	 * other as the thing to stop for: neither pushes through a colleague (PushesThrough) nor asks for the throttle, and
	 * both stood until they were taken away after 12 s (five runs of 23/12, 02.57.38: 12 s side by side, 109 m from
	 * the player). The one further from him makes room; one that stands by design (a roadblock car, a car that waits in
	 * its side street) never does, so the other always backs off.
	 */
	inline bool GivesWay(EMet Met, float ColleagueMps, bool bColleagueStays, float MyMetres, float ItsMetres)
	{
		return Met == EMet::Police && std::fabs(ColleagueMps) < 1.5f && (bColleagueStays || MyMetres > ItsMetres);
	}

	/**
	 * The cars sent that count as the level's own, when the level now asks for WantedNow of them and asked for
	 * WantedBefore. Past that number a car sent is a replacement, made 150 m away and more. A car that replaced a lost
	 * one counted as one of the level's: when the level rose, the car it adds was then made as a replacement too (runs
	 * 2 and 3 of 23/12: 162 and 165 m away; run 1, where nothing had been replaced: 50 m, and a unit 4 to 29 m from the
	 * player until the end).
	 */
	inline int SentForLevel(int Sent, int WantedBefore, int WantedNow)
	{
		return WantedNow > WantedBefore ? std::min(Sent, WantedBefore) : Sent;
	}

	/**
	 * Does the car a level adds come from in front (a flank car: every other one, from two stars)? Not when no unit is
	 * within TailM of him: the first thing he needs is somebody in his mirror. NearestM: the nearest unit, negative: none.
	 */
	constexpr float TailM = 80.f;
	inline bool ComesFromInFront(bool bFlankLevel, int Chasing, bool bReplacement, float NearestM)
	{
		return bFlankLevel && Chasing % 2 == 1 && (bReplacement || (NearestM >= 0.f && NearestM <= TailM));
	}

	/**
	 * How a level's car is looked for while nobody is in his mirror (within TailM). Until 23/12 a try that found no
	 * place on his road took any lane of the ring instead, or waited 2 s: of five flights, two such cars were made on a
	 * street of their own 102 and 115 m away and never came near him, the second after 8 s without any new car (flight 4:
	 * within 80 m of him 21 % of the time).
	 */
	struct FTailSearch
	{
		/** Tried again after this (s), on his road only for OwnRoadS, and up to FarM from him past FarAfterS. */
		float RetryS = 0.5f;
		float OwnRoadS = 4.f;
		float FarAfterS = 1.f;
		float FarM = 200.f;

		bool OwnRoadOnly(float LookedS) const { return LookedS < OwnRoadS; }
		/** The furthest place looked at (m), RingM being the ring's own. */
		float FarthestM(float LookedS, float RingM) const { return LookedS < FarAfterS ? RingM : std::max(RingM, FarM); }
	};

	/** Is a level's car looked for this way? Not a replacement: its own distances are further. */
	inline bool LooksForTail(bool bReplacement, float NearestM)
	{
		return !bReplacement && (NearestM < 0.f || NearestM > TailM);
	}

	inline const char* MetName(EMet Met)
	{
		static const char* const Names[] = {"nothing", "quarry", "police", "person", "other"};
		return Names[static_cast<int>(Met)];
	}

	/**
	 * Is a point ahead of a moving player? Direction of travel (DirX, DirY) unit vector; the point at
	 * (Dx, Dy) from the player (m). Used to place flanking cars and roadblocks.
	 */
	inline bool IsAhead(float Dx, float Dy, float DirX, float DirY, float MinCos)
	{
		const float Length = std::sqrt(Dx * Dx + Dy * Dy);
		return Length > 1e-3f && (Dx * DirX + Dy * DirY) / Length >= MinCos;
	}

	/** Officers wanted outside their cars for a level (at most MaxOfficers). */
	inline int OfficersForStars(int Stars, int MaxOfficers)
	{
		static const int Table[6] = {0, 1, 2, 2, 3, 4};
		return std::min(Table[Stars < 0 ? 0 : (Stars > 5 ? 5 : Stars)], MaxOfficers);
	}

	/**
	 * Should the unit put an officer on the ground now?
	 * Player in a car: officers stay in theirs (cars do the work), unless the car is stuck.
	 */
	inline bool ShouldDeploy(const FSettings& S, int Stars, bool bPlayerOnFoot, float CarToPlayerCm, bool bCarStuck, int OfficersOut, int MaxOfficers)
	{
		if (Stars <= 0 || OfficersOut >= OfficersForStars(Stars, MaxOfficers))
		{
			return false;
		}
		if (bCarStuck)
		{
			return CarToPlayerCm <= S.StuckDeployRange;
		}
		return bPlayerOnFoot && CarToPlayerCm <= S.DeployRange;
	}

	inline bool ShootsOnSight(const FSettings& S, int Stars, bool bPlayerAggressive)
	{
		return Stars >= S.ShootStars || (Stars >= 2 && bPlayerAggressive);
	}

	/** Returns true when the officer may pull the trigger this frame. */
	inline bool MayFire(const FSettings& S, int Stars, bool bPlayerAggressive, float DistanceCm, bool bLineOfSight, float CooldownLeft)
	{
		return CooldownLeft <= 0.f && bLineOfSight && DistanceCm <= S.FireRange && ShootsOnSight(S, Stars, bPlayerAggressive);
	}

	/** Where he stops: he shoots from FireHold, within the arrest's 7 m, and comes up to a man who gives up. */
	inline float HoldRange(const FSettings& S, bool bShoots, bool bGivesUp, bool bHolding, bool bSeizes = false)
	{
		if (bSeizes && !bGivesUp)
		{
			return S.SeizeHold;
		}
		const float Range = bShoots && !bGivesUp ? S.FireHold : S.ArrestHold;
		return Range > S.ArrestHold && bHolding ? Range + S.HoldSlack : Range;
	}

	inline float SpreadFactor(const FSettings& S, int Stars)
	{
		const float Extra = static_cast<float>(std::max(0, Stars - 3));
		return std::max(1.0f, S.SpreadAtThree - S.SpreadPerExtraStar * Extra);
	}

	/**
	 * How much wider still, by what the man shot at does: running or driving (twice as wide at a run), and close by,
	 * where an officer who runs up to him would never miss (three times as wide under 3.5 m).
	 */
	inline float TargetSpread(float DistanceCm, float TargetCmS)
	{
		const float Moves = 1.f + std::min(1.f, std::max(0.f, TargetCmS) / 450.f);
		const float Close = std::min(3.f, std::max(1.f, 1000.f / std::max(1.f, DistanceCm)));
		return Moves * Close;
	}

	inline float FireInterval(const FSettings& S, int Stars)
	{
		const float Extra = static_cast<float>(std::max(0, Stars - 3));
		return std::max(S.FireIntervalMin, S.FireIntervalAtThree - 0.25f * Extra);
	}

	/**
	 * Search point around the last known position for officer Index of Count, SearchSeconds after
	 * the player was lost: the officers spread over the circle and the circle widens. Angle in
	 * radians, result is an offset in the ground plane (cm).
	 */
	inline void SearchOffset(const FSettings& S, int Index, int Count, float SearchSeconds, float& OutX, float& OutY)
	{
		const float Radius = std::min(S.SearchMaxRadius, S.SearchRadius + S.SearchGrowthCmS * std::max(0.f, SearchSeconds));
		const float Step = 6.2831853f / static_cast<float>(std::max(1, Count));
		// Turn slowly so each officer sweeps a sector: a full turn takes 60 s.
		const float Angle = Step * static_cast<float>(Index) + 0.1047f * std::max(0.f, SearchSeconds);
		OutX = Radius * std::cos(Angle);
		OutY = Radius * std::sin(Angle);
	}

	/** One step of a foot chase: move toward the target at speed; true when within ArriveRadius. */
	inline bool StepToward(const FSettings& S, float& X, float& Y, float TargetX, float TargetY, float Dt)
	{
		const float Dx = TargetX - X;
		const float Dy = TargetY - Y;
		const float Distance = std::sqrt(Dx * Dx + Dy * Dy);
		if (Distance <= S.ArriveRadius)
		{
			return true;
		}
		const float Move = std::min(Distance - S.ArriveRadius * 0.5f, S.FootSpeedCmS * Dt);
		X += Dx / Distance * Move;
		Y += Dy / Distance * Move;
		return false;
	}
}
