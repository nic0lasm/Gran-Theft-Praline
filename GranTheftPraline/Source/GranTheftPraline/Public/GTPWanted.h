#pragma once

#include "CoreMinimal.h"
#include "GTPPoliceBrainLogic.h"
#include "GTPPoliceFoot.h"
#include "GTPPoliceTactics.h"
#include "GTPPoliceIntercept.h"
#include "GTPPoliceRush.h"
#include "Components/ActorComponent.h"
#include "GameFramework/Actor.h"
#include "UObject/SoftObjectPath.h"
#include "GTPChaseTally.h"
#include "GTPDriveLogic.h"
#include "GTPTraffic.h"
#include "GTPUnitAvoid.h"
#include "GTPUnitRecovery.h"
#include "GTPWantedLogic.h"
#include "GTPWitnessLogic.h"
#include "GTPWanted.generated.h"

class ACharacter;
class AGTPVehicle;
class AGTPTrafficNetwork;
class UPointLightComponent;
class UMaterialInterface;
class UStaticMesh;
class UGTPPoliceSenses;
class UGTPPoliceQueries;

/** Fired when the player is arrested (after the level was cleared). */
DECLARE_MULTICAST_DELEGATE(FGTPArrestedDelegate);

/** Fired once when police close in on a player who cannot get away: "Police! Don't move!" (sound, subtitle). */
DECLARE_MULTICAST_DELEGATE(FGTPArrestWarningDelegate);

/** Fired when the player dies (the level is cleared at the respawn, as in GTA: wasted). */
DECLARE_MULTICAST_DELEGATE(FGTPWastedDelegate);

/** Fired when the stars or the phase change (Clear, Pursuit, Searching). */
DECLARE_MULTICAST_DELEGATE_TwoParams(FGTPWantedChangedDelegate, int32 /*Stars*/, EGTPWantedPhase /*Phase*/);

/** Tag put on every police car, so the player's collisions and the HUD can tell them from traffic. */
namespace GTPPolice
{
	extern const FName PoliceTag;
}

/** A crime of the player's, known to the police or not: what, where, whether somebody was there for it, in or on what (may be null). */
DECLARE_MULTICAST_DELEGATE_FourParams(FGTPCrimeEvent, EGTPCrimeKind /*Kind*/, const FVector& /*Location*/, bool /*bVictimInvolved*/, const AActor* /*Scene*/);

/**
 * Wanted level of the player (docs/gameplay/wanted.md, ADR-0004). Lives on
 * the player controller. Crimes come in through ReportCrime (car theft and
 * collisions are reported by AGTPVehicle); the police director reads the
 * level and sends units. Each tick decides whether police can see the
 * player, which keeps or loses the level, and whether the player is arrested.
 */
UCLASS(ClassGroup = (Gameplay), Config = Game, meta = (BlueprintSpawnableComponent))
class GRANTHEFTPRALINE_API UGTPWantedComponent : public UActorComponent
{
	GENERATED_BODY()

public:
	UGTPWantedComponent();

	virtual void TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction) override;

	/**
	 * Command line (docs/gameplay/wanted.md): -WantedStars=N sets level N
	 * five seconds after start (-WantedDelay=S changes the delay), -WantedHold
	 * keeps it (the police never lose the player), -Police=0 (or -NoPolice)
	 * turns the whole system off. While wanted, one "wanted:" line every 2 s gives the state
	 * for the soak logs.
	 */
	virtual void BeginPlay() override;
	virtual void EndPlay(const EEndPlayReason::Type EndPlayReason) override;

	/** False with -Police=0 or -NoPolice: no director, no stars, no hooks. */
	static bool IsPoliceEnabled();

	/** The wanted component of the first local player, null if there is none. */
	static UGTPWantedComponent* Find(const UObject* WorldContext);

	/**
	 * Reports a crime at Location. The police learn of it only if a witness saw or heard it.
	 * Scene: the thing the crime is done to or in (the stolen car, the car that hit somebody). A witness's line of
	 * sight ends 150 cm above Location: inside the body of a tall car, which then hid its own theft from everybody
	 * (gate of candidate 50). The scene and the player's own pawn never cut that line.
	 */
	void ReportCrime(EGTPCrimeKind Kind, const FVector& Location, bool bVictimInvolved = false, const AActor* Scene = nullptr);

	/** For the people around (the crowd): at most one of a kind every half second. */
	FGTPCrimeEvent OnCrime;

	/**
	 * Crimes count only when somebody saw or heard them (GTPWitnessLogic.h): police in sight
	 * report at once, a person in sight calls after a few seconds, shots and killings are
	 * heard. -Witnesses=0 makes every crime count at once (tests, demo scripts).
	 */
	UPROPERTY(Config, EditAnywhere, Category = "Wanted")
	bool bRequireWitnesses = true;

	UFUNCTION(BlueprintPure, Category = "Wanted")
	int32 GetStars() const { return State.GetStars(); }

	/** 0 = clear, 1 = in pursuit, 2 = searching (stars flash). */
	UFUNCTION(BlueprintPure, Category = "Wanted")
	int32 GetPhaseIndex() const { return static_cast<int32>(State.GetPhase()); }

	UFUNCTION(BlueprintPure, Category = "Wanted")
	float GetSearchProgress() const { return State.GetSearchProgress(); }

	UFUNCTION(BlueprintPure, Category = "Wanted")
	float GetArrestProgress() const { return State.GetArrestProgress(); }

	/** Seconds left of the police warning on screen ("Police! Don't move!"), 0 when not shown. */
	UFUNCTION(BlueprintPure, Category = "Wanted")
	float GetWarningTime() const { return WarningLeft; }

	/** At the wheel, stopped, the police on him: seconds he has left to drive on or to get out; 0 otherwise. */
	float GetWheelArrestLeft() const { return WheelArrestLeft; }
	/** An officer is at his door meanwhile. */
	bool IsDoorBeingOpened() const { return bAtTheDoor; }

	/** Seconds left of the "arrested" banner, 0 when not shown. */
	UFUNCTION(BlueprintPure, Category = "Wanted")
	float GetBustedBannerTime() const { return BustedBannerLeft; }

	/** Where police last saw the player (the search zone centre). */
	const FVector& GetLastKnownLocation() const { return LastKnownLocation; }
	bool IsSeenNow() const { return bSeenNow; }
	EGTPWantedPhase GetPhase() const { return State.GetPhase(); }

	/** Raises the level to at least Stars (1 to 5) with no crime attached; never lowers it. For missions. */
	void EnsureMinStars(int32 Stars);

	/** Native events for missions and UI; unbind when done. */
	FGTPArrestedDelegate OnArrested;
	FGTPArrestWarningDelegate OnArrestWarning;
	FGTPWastedDelegate OnWasted;
	FGTPWantedChangedDelegate OnWantedChanged;

	/** Sets the level directly (command line, tests). */
	void ForceStars(int32 Stars);

	/** Clears the level (arrest, debug). */
	UFUNCTION(BlueprintCallable, Category = "Wanted")
	void ClearWanted();

	/** True when a director can send units (a lanes network and a police car class exist). */
	void SetPoliceAvailable(bool bAvailable) { bPoliceAvailable = bAvailable; }

	/** Police units currently alive, registered by the director. */
	void RegisterPolice(AGTPVehicle* Car);
	void UnregisterPolice(AGTPVehicle* Car);
	const TArray<TWeakObjectPtr<AGTPVehicle>>& GetPolice() const { return Police; }

	/** Officers on foot (AGTPPoliceOfficer): they see, witness and arrest like the cars. */
	void RegisterOfficer(AActor* Officer);
	void UnregisterOfficer(AActor* Officer);
	int32 GetOfficerCount() const { return Officers.Num(); }

	/** The police eyes and ears (AIPerception), set by the director; null with -PolicePerception=0. */
	void SetSenses(UGTPPoliceSenses* InSenses);

	/** Seconds since a unit last had the player in sight. */
	float GetSecondsSinceSeen() const;

	/** True for a while after the player fired, threatened or hit someone: two stars then shoot back. */
	bool IsPlayerAggressive() const;

	/** On foot he stands still without a fight, or he lies there: the officers come up to him (-ArrestStill=0: always). */
	bool DoesPlayerGiveUp() const { return bGivesUp; }
	/** The officers go to the driver's door of a car that stands (-WheelArrest=1 and 0: near the car, as before). */
	bool GoToTheDoor() const { return State.GetSettings().bWheelTime && State.GetSettings().bDriversDoor; }

	/** The police are told where the player is for DispatchSeconds (a scripted jump, a radio call). */
	void CallPolice() { DispatchLeft = DispatchSeconds; }

	/** Off: nobody can arrest the player (scripted demos that must show a chase first). */
	void SetArrestEnabled(bool bEnabled) { bArrestEnabled = bEnabled; }
	bool IsArrestEnabled() const { return bArrestEnabled; }

	/** How the police learned of the player's crimes since the start (the run of the packaged game reads it). */
	struct FCrimeReports
	{
		/** Nobody saw or heard: no effect. */
		int32 Unwitnessed = 0;
		/** A police unit saw or heard it: counted at once. */
		int32 ByPolice = 0;
		/** Somebody phoned (a passer-by, the victim): counted after the call. */
		int32 Called = 0;
		/** Calls that reached the police and raised the heat. */
		int32 CalledApplied = 0;
		/** The last call: people who saw or heard it, and whether the victim was one of the callers. */
		int32 LastCallPersons = 0;
		bool bLastCallVictim = false;
		/** The first call that counted: game time (s), stars just after, police units alive then. -1 = none yet. */
		float FirstCallTime = -1.f;
		int32 FirstCallStars = 0;
		int32 FirstCallUnits = 0;
	};
	const FCrimeReports& GetCrimeReports() const { return CrimeReports; }

	/** True when witnesses decide whether a crime counts (false with -Witnesses=0 or bRequireWitnesses off). */
	bool AreWitnessesRequired() const;

	/** Distance from which police see the player when nothing is in the way (cm). */
	UPROPERTY(EditAnywhere, Category = "Wanted")
	float SightRange = 6500.f;

	/**
	 * After the level rises (a crime, forced stars) the police are told where the player is for this
	 * long (s): witnesses and radio. The last known position follows the player and the level cannot
	 * drop, so the first units drive to the player, not to where the crime happened.
	 */
	UPROPERTY(Config, EditAnywhere, Category = "Wanted")
	float DispatchSeconds = 25.f;

	/** Police this close notice the player even behind cover (cm). */
	UPROPERTY(EditAnywhere, Category = "Wanted")
	float NoticeRange = 1200.f;

	/**
	 * Out of sight, the search runs at HiddenSearchRate times the speed when the player keeps still (below
	 * HiddenSpeedCmS), more than HiddenMinDistance from every police unit: hiding in a courtyard. 80 m, not 25:
	 * at gate 75 a player stopped in the street with an officer 36 m away was "hiding", and three stars were
	 * gone in 13 s.
	 */
	UPROPERTY(Config, EditAnywhere, Category = "Wanted")
	float HiddenSearchRate = 2.f;
	UPROPERTY(Config, EditAnywhere, Category = "Wanted")
	float HiddenSpeedCmS = 150.f;
	UPROPERTY(Config, EditAnywhere, Category = "Wanted")
	float HiddenMinDistance = 8000.f;

	/** Changing car or leaving the car out of sight keeps only this share of the search time (0..1). */
	UPROPERTY(Config, EditAnywhere, Category = "Wanted")
	float CarChangeKeep = 0.35f;

	/**
	 * After an arrest the player reappears at the point tagged GTPPoliceStation (a TargetPoint), else at
	 * ArrestReturnLocation when ArrestReturnEnabled, else at the player start; the police take the weapon
	 * and the ammunition, and the level is gone.
	 */
	UPROPERTY(Config, EditAnywhere, Category = "Wanted")
	bool bArrestTakesWeapon = true;

	/** Where the player is taken after an arrest (world cm); ignored while ArrestReturnEnabled is false (then: the player start). */
	UPROPERTY(Config, EditAnywhere, Category = "Wanted")
	bool ArrestReturnEnabled = false;

	UPROPERTY(Config, EditAnywhere, Category = "Wanted")
	FVector ArrestReturnLocation = FVector::ZeroVector;

	/** Seconds the "arrested" banner stays and the player cannot move. */
	UPROPERTY(EditAnywhere, Category = "Wanted")
	float BustedSeconds = 3.f;

private:
	bool CanSeePlayer(const AActor* Watcher, const FVector& PlayerLocation) const;
	/** True when the crime raised the heat (false: arrest banner up, or the same crime just counted). */
	bool ApplyCrime(EGTPCrimeKind Kind, const FVector& Location);
	void TickPendingReports(float Now);
	void OnBusted();
	void OnPlayerKilled();
	void OnPlayerRespawnedAfterDeath();
	void BindCombat();
	void TrackCarChange(const APawn* Pawn, bool bSeen);
	void NotifyIfChanged();
	void EndBusted();

	FGTPWantedState State;
	TArray<TWeakObjectPtr<AGTPVehicle>> Police;
	TArray<TWeakObjectPtr<AActor>> Officers;
	float LastAggressiveTime = -1000.f;
	float DispatchLeft = 0.f;
	bool bArrestEnabled = true;
	FVector LastKnownLocation = FVector::ZeroVector;

	/** Crimes seen by a person who is calling the police: reported when due. */
	struct FPendingReport
	{
		EGTPCrimeKind Kind = EGTPCrimeKind::HitVehicle;
		FVector Location = FVector::ZeroVector;
		float DueTime = 0.f;
	};
	TArray<FPendingReport> PendingReports;
	/** One report of a kind every half second (a scrape is a hit every contact). */
	FGTPCrimeReportGate ReportGate;
	FGTPWitnessSettings WitnessSettings;
	FCrimeReports CrimeReports;
	int32 ScriptedStars = 0;
	float ScriptedTime = -1.f;
	bool bHoldLevel = false;
	float NextTraceTime = 0.f;
	bool bSeenNow = false;
	int32 LastNotifiedStars = 0;
	bool bToldHowToLosePolice = false;
	int32 LastNotifiedPhase = 0;
	bool bPoliceAvailable = false;
	float BustedBannerLeft = 0.f;
	FTimerHandle BustedTimer;
	TWeakObjectPtr<const APawn> LastPlayerPawn;
	TWeakObjectPtr<UGTPPoliceSenses> Senses;
	float LastSeenTime = -1000.f;
	bool bArrestWarned = false;
	/** What the arrest looks at now, and what the player last did with his gun or his fists. */
	FGTPArrestLook LookAtArrest(APawn* Pawn, float NearestMetres, float Now);
	float LastFightTime = -1000.f;
	float NextWarningTime = 0.f;
	bool bGivesUp = false;
	float WarningLeft = 0.f;
	float WheelArrestLeft = 0.f;
	bool bAtTheDoor = false;
	bool bDeadNow = false;
};

/**
 * Sends and drives the police (version 0.3 stage one). Spawns police cars
 * on lanes of the traffic network, out of sight and a few hundred metres at
 * most from the player, up to GTPWanted::UnitsForStars(stars, MaxUnits).
 * Cars chase straight at the player when they see them (stopping behind
 * whatever is ahead, with the same probe as traffic), otherwise follow the
 * lanes towards the last known position, then roam the lanes there. With the
 * level cleared, police leave the lanes and are taken away out of sight.
 *
 * Police car class: PoliceVehicleClass (a Blueprint child of AGTPVehicle with
 * a generic livery); empty = the traffic cars. A roof light bar of two
 * alternating lights is added in code, so every car reads as police.
 */
UCLASS(Config = Game)
class GRANTHEFTPRALINE_API AGTPPoliceDirector : public AActor
{
	GENERATED_BODY()

public:
	AGTPPoliceDirector();

	virtual void Tick(float DeltaSeconds) override;

	/** All of them, cars and officers, are gone at once, wherever they are: only while the player's picture is dark (missions). */
	void SendAllAway();

protected:
	virtual void BeginPlay() override;
	virtual void EndPlay(const EEndPlayReason::Type EndPlayReason) override;

	/** Police car (Blueprint child of AGTPVehicle); empty = the cars of the traffic network. */
	UPROPERTY(Config, EditAnywhere, Category = "Police", meta = (MetaClass = "/Script/GranTheftPraline.GTPVehicle"))
	FSoftClassPath PoliceVehicleClass;

	/**
	 * The wheels of that car when it is City Sample's saloon, whose body and look meshes have none: front left, front
	 * right, rear left, rear right (AGTPVehicle::FitWheels). Named in DefaultGame.ini, which also has them packaged.
	 * -PoliceWheels=0: none, as before.
	 */
	UPROPERTY(Config, EditAnywhere, Category = "Police")
	TArray<FSoftObjectPath> PoliceWheelMeshes;

	/** Most police cars alive at once, 2 until the 0.3 traffic cost is measured (frame budget on M1, ADR-0002 and ADR-0004). -PoliceMax=N overrides. */
	UPROPERTY(Config, EditAnywhere, Category = "Police")
	int32 MaxUnits = 4;

	/**
	 * Character put at the wheel of police cars; empty = the traffic's driver
	 * (the player's character: a camera system per spawn). Use a light
	 * character without camera to make spawning cheap.
	 */
	UPROPERTY(Config, EditAnywhere, Category = "Police", meta = (MetaClass = "/Script/Engine.Character"))
	FSoftClassPath PoliceDriverClass;

	/**
	 * Units are kept this long (s) after the level is lost, driving the lanes with lights off, and
	 * reused when a new level comes (they drive to it: no unit is ever moved by hand). 0 takes them away at once.
	 */
	UPROPERTY(Config, EditAnywhere, Category = "Police")
	float IdleLifetime = 150.f;

	/** Spawn ring around the player (cm): far enough to be out of sight, close enough to arrive. */
	UPROPERTY(Config, EditAnywhere, Category = "Police")
	float MinSpawnDistance = 5000.f;

	UPROPERTY(Config, EditAnywhere, Category = "Police")
	float MaxSpawnDistance = 12000.f;

	/** Beyond this a car is taken away when out of sight (cm), and another one is sent. */
	UPROPERTY(Config, EditAnywhere, Category = "Police")
	float LeashDistance = 30000.f;

	/**
	 * A car sent to replace one that was lost (left behind, given up, wrecked) is never made nearer than this (cm):
	 * the first cars of a level arrive from the spawn ring, the next ones have to drive to the player, or the
	 * distance to the nearest unit says nothing of how the police drive (4 units were put back at 50 to 120 m
	 * from the player in the pursuit of candidate 49).
	 */
	UPROPERTY(Config, EditAnywhere, Category = "Police")
	float ReplacementMinDistance = 15000.f;

	/** Seconds between two spawns. */
	UPROPERTY(Config, EditAnywhere, Category = "Police")
	float SpawnInterval = 2.f;

	/**
	 * A car sent after a player who drives is made upstream of him: on the lanes that lead to the one he is on,
	 * behind him, at the distances of the ring (a replacement: of a replacement), and it rolls from its first frame
	 * at his speed, UpstreamStartKmh at most, and no faster than the bends and the cars ahead of it let it
	 * (GTPPoliceUpstream.h, GTPPoliceRush::RollFor). It has his road to drive and nothing else.
	 * Made on any lane of the ring it had the one-way streets to drive round first (gates 83 to 91: nearest unit
	 * 98 to 165 m away on average, within 80 m 0 % of the time at gate 91). The flank cars of a level still come
	 * from in front. -PoliceUpstream=0 turns it off.
	 */
	UPROPERTY(Config, EditAnywhere, Category = "Police")
	bool bUpstreamSpawn = true;

	/** Until the flights of 23/12 it was 50, after a player at 80. -PoliceRollKmh=50 goes back. */
	UPROPERTY(Config, EditAnywhere, Category = "Police")
	float UpstreamStartKmh = 80.f;

	/**
	 * A car that waits for him (GTPPoliceIntercept.h): from two stars, the cars that replace one lost and the flank
	 * cars of a level are made in a side street ahead of a player who drives, out of his sight, 25 m from the road he
	 * is on, and stand there until he comes by; they pull out behind him. Where no such street is found the car is
	 * made as before (upstream, then in front, then anywhere). While it waits a car is not counted in the pursuit's
	 * numbers (FGTPChaseTally), as a roadblock car is not: it stands by design. It is made 60 m from him or more (what
	 * he drives in 3.5 s when that is more), 255 m at most. A unit left more than 110 m behind a player who drives for
	 * 3 s is taken away out of his sight, as past the leash, once a car waits ahead of him in its place.
	 * Gates 99 to 102: a unit within 80 m of him 5 to 43 % of the time with every car made behind him.
	 * -PoliceIntercept=0 turns both off.
	 */
	UPROPERTY(Config, EditAnywhere, Category = "Police")
	bool bInterceptSpawn = true;

	/**
	 * A unit behind something that drives its way follows it at a time gap, as the traffic's cars do, and no longer
	 * brakes for it as for a wall (GTPPoliceTactics::LeaderSpeed; gate 102: the whole brake at 66 km/h for a colleague
	 * 30 m ahead). -PoliceFollow=0: as until gate 104.
	 */
	UPROPERTY(Config, EditAnywhere, Category = "Police|Driving")
	bool bFollowLeaders = true;

	/**
	 * A unit left behind may drive faster than its level's speed, up to 140 km/h from 150 m behind him
	 * (GTPPoliceTactics::CatchUpKmh). -PoliceCatchUp=0: its level's speed whatever the distance, as until gate 104.
	 */
	UPROPERTY(Config, EditAnywhere, Category = "Police|Driving")
	bool bCatchUp = true;

	/**
	 * A unit left more than 55 m behind a player who drives and does not see it is pulled along on top of its engine,
	 * while the police know where he is (GTPPoliceRush.h). -PoliceRush=0: its engine alone, as until the flights of 23/12.
	 */
	UPROPERTY(Config, EditAnywhere, Category = "Police|Driving")
	bool bRush = true;

	/**
	 * A unit thrown up by a collision goes up 1 m, not 35 (two of the nine flights of 23/12: squeezed between cars of
	 * the traffic it left the road at 28 m/s). -PoliceKeepDown=0: as it is thrown.
	 */
	UPROPERTY(Config, EditAnywhere, Category = "Police|Driving")
	bool bKeepDown = true;

	/**
	 * Scenery on a unit's way (gate 75: nine cars held against lamp posts, lights and trees in 68 s; a unit only
	 * looked ahead for cars and people). A unit looks ahead for what does not move, steers round it on the side
	 * that is free and slows to what it can stop from (GTPUnitAvoid.h). -PoliceAvoid=0 turns it off, and the
	 * straight way of CloseInDistance with it.
	 */
	UPROPERTY(Config, EditAnywhere, Category = "Police|Driving")
	bool bAvoidScenery = true;

	/**
	 * A car that stands on a unit's way is gone round as scenery is (FGTPUnitAvoid::IsStandingCar), and is not braked
	 * for while a way round it is taken. Gate 103: a traffic car stood on the lane 84 m from a player who had stopped;
	 * three units stood behind it in a queue, pushed, backed off and came again, two climbed on one another, and none
	 * reached him in the 40 s the level lasted. Never the car of the man they are after. Needs bAvoidScenery.
	 * -PoliceRoundCars=0: a standing car is only braked for, as until gate 105.
	 */
	UPROPERTY(Config, EditAnywhere, Category = "Police|Driving")
	bool bRoundStandingCars = true;

	/**
	 * A roadblock car near a man who stands, or is on foot, leaves its place and comes to arrest him
	 * (GTPPoliceTactics::FBlockRelease; gate 103: one stood 17 m from the stopped player and nobody arrested him).
	 * -PoliceBlocksArrest=0: a roadblock car never moves, as until gate 105.
	 */
	UPROPERTY(Config, EditAnywhere, Category = "Police")
	bool bRoadblocksArrest = true;

	/**
	 * On the lanes of the map's flight circuit (GTPFlightCircuit.h) a unit drives the circuit's line, as the flight
	 * does: the lanes' own points wander by a metre and a driver reads each step as a bend (gate 78: units at 14 to
	 * 21 km/h on average behind a flight at 33 to 43). -PoliceCircuitLines=0 turns it off.
	 */
	UPROPERTY(Config, EditAnywhere, Category = "Police|Driving")
	bool bUnitsOnCircuitLines = true;

	/** The traffic in front of a unit left behind goes off the road, out of the player's sight (GTPPoliceRush::FClearWay). -PoliceClearWay=0: it stays. */
	UPROPERTY(Config, EditAnywhere, Category = "Police|Driving")
	bool bClearUnitsWay = true;

	/** A unit against a colleague that drives its way lets go of its pedals (GTPPoliceTactics::LetsGoOfColleague). -PoliceUnhook=0: it brakes. */
	UPROPERTY(Config, EditAnywhere, Category = "Police|Driving")
	bool bUnhookUnits = true;

	/**
	 * On every lane a unit drives its way without the jogs of the lanes (GTPPathEase.h), and a car made behind him rolls
	 * at the speed that way allows. On the quay, five lanes one after the other each start beside the end of the last:
	 * a unit off the circuit's lanes braked to 20 or 30 km/h at each, after a player at 99 (flights of 25/12).
	 * -PoliceEasePath=0 turns it off.
	 */
	UPROPERTY(Config, EditAnywhere, Category = "Police|Driving")
	bool bEaseUnitsPath = true;

	/**
	 * Within this (cm) of a player whose place the police know, a unit drives straight at him when no scenery
	 * stands between them: a car, a passer-by or a tree's crown in the line of sight no longer sends it round the
	 * block on the lanes (gate 75: a unit 91 m from the stopped player drove away from him, to 200 m). 0: never.
	 */
	UPROPERTY(Config, EditAnywhere, Category = "Police|Driving")
	float CloseInDistance = 6000.f;

	/** A unit driving straight at a player who is on foot or nearly stopped comes to a stop this far from him (cm): it boxes him in, it does not push him away from his arrest. */
	UPROPERTY(Config, EditAnywhere, Category = "Police|Driving")
	float CloseInStop = 500.f;

	/** A roadblock is only put ahead of a player driving at least this fast (cm/s), and is only "passed" by one driving away from it. */
	UPROPERTY(Config, EditAnywhere, Category = "Police")
	float RoadblockMinSpeed = 550.f;

	/**
	 * While a script drives the player's flight on the map's circuit (KeepFlightLineClear), no roadblock is put on a
	 * place nearer than this to a driving line of the circuit (cm); 0: anywhere, as for a player. The two cars of a
	 * roadblock stand across their lane, 3.3 m to each side of its middle, and the car of the flight strays up to 2.3 m
	 * from its line. Gate 91: of the 19 roadblock cars of its long take, 11 stood within 8 m of the line of the
	 * flight (8 of them within 1.5 m), which has neither the steering to go round them nor a reason to stop there;
	 * one stood 13 m past the place where the first flight ended, short of the place Bellecour, and the second flight
	 * was held up at another for 5 s and put elsewhere.
	 */
	UPROPERTY(Config, EditAnywhere, Category = "Police")
	float RoadblockFlightClearance = 800.f;

	/** No roadblock this near (cm) a police car that waits in its side street: it could not pull out. */
	UPROPERTY(Config, EditAnywhere, Category = "Police")
	float RoadblockWaitingRoom = 4000.f;

	/** Light bar position on the car, in the car's frame (cm). */
	UPROPERTY(Config, EditAnywhere, Category = "Police")
	FVector LightBarOffset = FVector(0.f, 0.f, 130.f);

	/**
	 * The livery of the police cars. A blue band on both sides with a thin red stripe above it: deferred decals
	 * across the car at door height, so they lie on the body's own shape. And white paint: for each mesh that
	 * draws the car (its body, and on City Sample's cars the look parts, the body being a rig without geometry)
	 * and each of its material slots N, the material LiveryPaintFolder/MI_GTP_PolicePaint_<mesh>_<N> when it
	 * exists. All are made in the editor by tools/police/unreal/make_police_look.py (out of Git); the paint is a
	 * child of Epic's own paint, so it brings no shader of its own. A car without them stays as it is.
	 * -PoliceLivery=0 turns it off.
	 */
	UPROPERTY(Config, EditAnywhere, Category = "Police|Livery")
	FSoftObjectPath LiveryBandMaterial = FSoftObjectPath(TEXT("/Game/Vehicles/Epic/GTP/Police/M_GTP_PoliceBand.M_GTP_PoliceBand"));

	UPROPERTY(Config, EditAnywhere, Category = "Police|Livery")
	FSoftObjectPath LiveryStripeMaterial = FSoftObjectPath(TEXT("/Game/Vehicles/Epic/GTP/Police/M_GTP_PoliceStripe.M_GTP_PoliceStripe"));

	UPROPERTY(Config, EditAnywhere, Category = "Police|Livery")
	FString LiveryPaintFolder = TEXT("/Game/Vehicles/Epic/GTP/Police");

	/** The band's middle, as a share of the car's height from its lowest point, and its half height (cm). */
	UPROPERTY(Config, EditAnywhere, Category = "Police|Livery")
	float LiveryBandHeightShare = 0.43f;

	UPROPERTY(Config, EditAnywhere, Category = "Police|Livery")
	float LiveryBandHalfHeight = 13.f;

	/** The band's half length as a share of the car's length (between the wheel arches), and its shift along the car (cm). */
	UPROPERTY(Config, EditAnywhere, Category = "Police|Livery")
	float LiveryBandLengthShare = 0.2f;

	UPROPERTY(Config, EditAnywhere, Category = "Police|Livery")
	float LiveryBandForward = 0.f;

	/** The red stripe above the band: its half height and the gap between the two (cm). */
	UPROPERTY(Config, EditAnywhere, Category = "Police|Livery")
	float LiveryStripeHalfHeight = 3.f;

	UPROPERTY(Config, EditAnywhere, Category = "Police|Livery")
	float LiveryStripeGap = 3.f;

	/** With -VehicleLod=1 the light bar is off beyond this distance (cm). */
	UPROPERTY(Config, EditAnywhere, Category = "Police")
	float LightBarDistance = 12000.f;

	/**
	 * Cheaper police for the M1 (-PoliceLite=1): one light per car (its colour alternates), lights
	 * only within LiteLightDistance, shadows and full detail only within LiteDetailDistance (cm),
	 * at most LiteMaxUnits cars unless -PoliceMax is given. Off by default until measured (A/B).
	 */
	UPROPERTY(Config, EditAnywhere, Category = "Police|Cost")
	bool bPoliceLite = false;

	UPROPERTY(Config, EditAnywhere, Category = "Police|Cost")
	int32 LiteMaxUnits = 3;

	UPROPERTY(Config, EditAnywhere, Category = "Police|Cost")
	float LiteLightDistance = 5000.f;

	UPROPERTY(Config, EditAnywhere, Category = "Police|Cost")
	float LiteDetailDistance = 1500.f;

	/**
	 * Officers on foot (AGTPPoliceOfficer): at most this many at once (-PoliceOfficers=N, 0 = none,
	 * the cars alone). They get out of a car when the player is on foot nearby, or the car is stuck.
	 */
	UPROPERTY(Config, EditAnywhere, Category = "Police|Officers")
	int32 MaxOfficers = 3;

	/** Police light bar blink period (s). */
	UPROPERTY(Config, EditAnywhere, Category = "Police")
	float LightPeriod = 0.5f;

private:
	struct FUnit
	{
		TWeakObjectPtr<AGTPVehicle> Car;
		TArray<TWeakObjectPtr<UPointLightComponent>> Lights;
		FGTPLaneFollower Follower;
		FGTPDriveSettings Settings;
		float StoppedTime = 0.f;
		bool bOnLanes = false;
		int8 LightState = -1;
		/** Creation stages spread over frames: 1 = driver to spawn, 2 = light bar to add, 0 = ready. */
		int8 Stage = 0;
		/** Seconds without a wanted level (an idle unit is kept for IdleLifetime, then taken away). */
		float IdleTime = 0.f;
		/** Siren mode last set (EGTPSirenMode as int, -1 = never). */
		int8 SirenState = -1;
		/** Obstacle probe ignored until then (s): a unit stopped behind traffic pushes through (ramming). */
		float RamUntil = 0.f;
		float NextWakeTime = 0.f;
		/** A roadblock car: stands across the road, handbrake on, lights on (counts apart from the chasing cars). */
		bool bBlock = false;
		/** Seconds slower than 15 km/h with something close ahead: the unit shoves through it. */
		float SlowTime = 0.f;
		/** Tactical state (GTPPoliceBrainLogic.h): drives the siren, logged with the unit. */
		GTPPoliceBrain::EState Brain = GTPPoliceBrain::EState::Idle;
		float LastObstacle = -1.f;
		/** What the probe last met ahead (GTPPoliceTactics::EMet): a unit held up pushes through a car, not through a colleague or a person. */
		GTPPoliceTactics::EMet LastMet = GTPPoliceTactics::EMet::Nothing;
		float LastThrottle = 0.f;
		float LastBrake = 0.f;
		float LastSteer = 0.f;
		/** Pedals let go against a colleague (GTPPoliceTactics::LetsGoOfColleague): not told again before then. */
		float NextUnhookTraceTime = 0.f;
		/** Held against something: backs off. Off its wheels or held for good: given up (GTPUnitRecovery.h). */
		FGTPUnitRecovery Recovery;
		/** Stopped at the end of a dead end: the unit takes the lane back the other way, until it heads along TurnYaw (degrees). */
		bool bTurnAround = false;
		float TurnYaw = 0.f;
		/** The dead end it turned round in, kept out of its way until AvoidUntil (s). */
		int32 AvoidLane = INDEX_NONE;
		float AvoidUntil = 0.f;
		/** Scenery on its way: the side it goes round it, counted (GTPUnitAvoid.h). */
		FGTPUnitAvoid Avoid;
		/** No scenery between it and the player, looked at four times a second. */
		bool bWayClear = false;
		float NextWayLookTime = 0.f;
		/** Waits in a side street for him to come by (GTPPoliceIntercept.h): how long, and the nearest he has been (m). */
		bool bWaits = false;
		float WaitSeconds = 0.f;
		float WaitNearestM = 1.e9f;
		/** While it waits: how long he has stood still (s). */
		float QuarryStoodSeconds = 0.f;
		/** A roadblock car: how long a man who stands has been near it (GTPPoliceTactics::BlockNearSeconds). */
		float BlockNearSeconds = 0.f;
		/** The standing car it last went round, told once a car (bRoundStandingCars). */
		TWeakObjectPtr<const AActor> RoundedCar;
		/** The police car ahead at the last look, if that is what is ahead. */
		TWeakObjectPtr<const AGTPVehicle> MetColleague;
		/** What it met ahead at the last look, by its name in the log. */
		TWeakObjectPtr<const AActor> MetThing;
		/** Pulled out as he came by: until JoinUntil (s) it drives to JoinGoal, on his road past its junction, whichever
		 *  side of that junction he still is; then after him like any other unit. */
		FVector JoinGoal = FVector::ZeroVector;
		float JoinUntil = 0.f;
		/** Seconds left far behind a player who drives (GTPPoliceIntercept::LeftBehindSeconds), and since it was made. */
		float BehindSeconds = 0.f;
		float AliveSeconds = 0.f;
		/** The speed of what the probe last met along the unit's heading when the unit follows it (m/s); negative: it does not. */
		float LastLeaderMps = -1.f;
		/** The top speed it was last given (km/h). */
		float LastTopKmh = 0.f;
		/** Left behind and out of his sight (GTPPoliceRush.h): the share of the push it has, and the push it last got (m/s2). */
		float Rush = 0.f;
		float LastPull = 0.f;
		bool bSeenByHim = false;
		float NextSeenLookTime = 0.f;
		/** Times it was kept from being thrown up. */
		int32 KeptDown = 0;
		/** It stands until then (s) for its officers to get out and go on foot (GTPPoliceFoot.h). */
		float LetOutUntil = 0.f;
	};

	/** Siren follows the lights: off without stars, yelp in pursuit, two-tone otherwise. */
	void UpdateSiren(FUnit& Unit, int32 Stars, bool bPursuit);
	/** Tells the traffic where the chasing cars with a siren are, for it to make way (GTPSirenRoom.h, -SirenRoom=0: never). */
	void TellSirens(int32 Stars);
	/** The traffic in front of a unit that is pulled along is taken off the road, out of his sight (GTPPoliceRush::FClearWay). */
	void ClearWays(const APawn& Player);

	/** The warning of an arrest: the nearest police car sounds its horn for half a second. */
	void OnArrestWarning();
	void StopWarningHorn();
	TWeakObjectPtr<AGTPVehicle> HornCar;
	FTimerHandle HornTimer;
	bool bWarningBound = false;

	bool SpawnUnit(const FVector& PlayerLocation, const FTransform* Placement = nullptr, bool bBlock = false);
	/** Two cars across the road ahead of a fast player (3 stars and more): one call puts one car of the pair. */
	bool SpawnRoadblockCar(const APawn& Player, int32 CarIndex);
	bool PlaceRoadblockCar(const APawn& Player, int32 CarIndex, const FVector& Point, const FVector& Along, double Distance);

public:
	/**
	 * The pursuit in numbers since the last reset (GTPChaseTally.h): speed of the chasing cars, distance to the
	 * player. Filled every frame while the player is wanted; roadblock cars are left out.
	 */
	const FGTPChaseTally& GetChaseTally() const { return ChaseTally; }
	const FGTPChaseTallySettings& GetChaseTallySettings() const { return ChaseTallySettings; }
	void ResetChaseTally() { ChaseTally.Reset(); }
	/** Cars chasing now (roadblock cars apart), and officers on foot. */
	void CountUnits(int32& OutChasing, int32& OutBlocks, int32& OutOfficers) const;
	/** Distance (m) from Where to the nearest chasing car, roadblock car and officer on foot; -1 for a kind with nobody. */
	void NearestUnits(const FVector& Where, float& OutChasing, float& OutBlock, float& OutOfficer) const;

	/**
	 * Lane places where a roadblock across the player's road would work: 140 to 240 m ahead of a player driving
	 * fast, on a road parallel to their travel. Geometry only; called by the EQS generator (UGTPPoliceQueries).
	 */
	void CollectRoadblockSites(const APawn& Player, TArray<FVector>& OutSites, int32 Level = 1) const;

	/**
	 * A script drives the player's flight along the circuit of the map (UGTPDemoRoute's chase): for Seconds from now
	 * the roadblocks keep RoadblockFlightClearance from its driving lines. Asked again as long as the script drives;
	 * it lapses by itself, and a player at the wheel never asks.
	 */
	void KeepFlightLineClear(float Seconds);
	/** Metres from Location to the nearest driving line of the map's flight circuit; negative when the map has none. */
	float FlightLineMetres(const FVector& Location) const;

private:
	/** World time until which the roadblocks keep off the flight's line (KeepFlightLineClear); negative: never asked. */
	double FlightLineClearUntil = -1.0;
	bool IsFlightLineKeptClear() const;
	/** Where the player is heading: their velocity, else the last direction they were driving in, else where the car points. */
	FVector2D GetTravelDirection(const APawn& Player) const;
	mutable FVector2D LastTravelDirection = FVector2D::ZeroVector;
	bool IsRoadblockSite(const APawn& Player, const FGTPTrafficLane& Lane, int32 Level, FVector& OutPoint, FVector& OutAlong, double& OutDistance) const;
	bool FindSpawnPoint(const FVector& PlayerLocation, int32& OutLane, int32& OutPoint, FTransform& OutTransform) const;
	/** A place for a car upstream of a player who drives (bUpstreamSpawn); OutAlongM: the road it has to him (m). */
	bool FindUpstreamPoint(const FVector& PlayerLocation, int32& OutLane, int32& OutPoint, FTransform& OutTransform, float& OutAlongM) const;
	/**
	 * A place for a car that waits for a player who drives (bInterceptSpawn): in a side street ahead of him on his
	 * way, the way of the map's flight circuit when a script drives the flight; OutAlongM: his way to the junction (m);
	 * OutJoin: a place on the lane of his way the side street leads into, 30 m past the junction.
	 */
	bool FindInterceptPoint(const FVector& PlayerLocation, int32& OutLane, int32& OutPoint, FTransform& OutTransform, float& OutAlongM, FVector& OutJoin) const;
	/** The share of the push a unit left behind has this frame (bRush), and a unit thrown up kept near the ground (bKeepDown). */
	void HelpUnit(FUnit& Unit, const UGTPWantedComponent& Wanted, const APawn& Player, int32 Stars, float DeltaSeconds);
	/** The speed a car made at a point of a lane may roll at (km/h), of the HisKmh it is asked: the bends and the cars ahead. */
	float RollSpeedFor(const FUnit& Unit, int32 Lane, int32 Point, float HisKmh) const;
	/** The top speed of a unit after him (km/h): LevelKmh, more when it is left behind (bCatchUp). Kept in the unit for its line. */
	float TopSpeedFor(FUnit& Unit, float LevelKmh, const AActor& Player, int32 Stars) const;
	/**
	 * True when a police car can be made at Place, on the ground the trace Ground found there. False when that trace
	 * stopped on a car or a person (the "ground" was a roof), or when one stands in the room the new car takes.
	 * Gate of candidate 51: a unit was made on a traffic car standing on its lane, came to rest against it on two
	 * wheels and stayed there 12 s at 0 km/h, which alone took the units' average under the floor.
	 * bRoadblock: the other police cars are not looked at (the two cars of a roadblock stand nose to tail).
	 * OutWhat: the name of what is in the way.
	 */
	bool IsSpawnPlaceClear(const FTransform& Place, const FHitResult& Ground, bool bRoadblock, FString& OutWhat) const;
	/** The line that says why no place was found for a car is written once in a while, not every try. */
	mutable double NextNoPlaceLog = 0.0;
	mutable double NextNoUpstreamLog = 0.0;
	void DriveUnit(FUnit& Unit, UGTPWantedComponent& Wanted, const AActor& Player, float DeltaSeconds);
	/** Held by a colleague that stands, and the one of the two that backs off (GTPPoliceTactics::GivesWay). */
	bool GivesWayToColleague(const FUnit& Unit, const AActor& Player) const;
	void DriveStraight(FUnit& Unit, const FVector& Target, float MaxSpeedKmh);
	/**
	 * The obstacle ahead a unit drives by (m from its bumper, negative: none), looked for LengthCm far with a sphere
	 * of RadiusCm: cars and people, and what GTPPoliceTactics::ObstacleFor says of them. Sets LastObstacle and LastMet
	 * of the unit.
	 */
	float ObstacleAhead(FUnit& Unit, const AGTPVehicle& Car, float LengthCm, float RadiusCm);
	/**
	 * Metres from the bumper to the scenery (what does not move: buildings, the street's furniture) on the way of
	 * Car, looked along its heading turned by YawOffsetRadians, LengthCm far, with a box RadiusCm to each side.
	 * Negative: none. OutLateralM: where it was met, metres to the right of that line.
	 */
	float SceneryAhead(const AGTPVehicle& Car, float YawOffsetRadians, float LengthCm, float RadiusCm, float& OutLateralM) const;
	/** No scenery between Car and Target (cars and people are not looked at). */
	bool IsWayClear(const AGTPVehicle& Car, const FVector& Target) const;
	FGTPUnitAvoidSettings AvoidSettings;
	/** The pedals the driving decided, turned round the scenery (GTPUnitAvoid.h), tamed by the steering (GTPUnitRecovery::Tame), given to the car. */
	void ApplyDrive(FUnit& Unit, const FGTPDriveCommand& Command, bool bHandbrake);
	/** One line when a unit backs off or is given up: where, how it lies, what is in front of it. */
	void TraceUnitTrouble(const FUnit& Unit, const TCHAR* What) const;
	void DriveOnLanes(FUnit& Unit, const FVector& Goal, bool bHasGoal, float MaxSpeedKmh);
	void AddLightBar(FUnit& Unit);
	/** The blue band, the red stripe and the white paint of a police car (see LiveryBandMaterial). */
	void AddLivery(AGTPVehicle& Car);
	/** Its four wheels, on a car drawn by look meshes (PoliceWheelMeshes). */
	void AddWheels(AGTPVehicle& Car);
	UPROPERTY(Transient)
	TArray<TObjectPtr<UStaticMesh>> LoadedWheels;
	bool bWheelsTold = false;
	/** Where the wheels of the first few cars really are, looked at once each has driven for two seconds ("police wheels: 4 of 4 in place"). */
	void CheckWheels(AGTPVehicle& Car, float AliveSeconds);
	TArray<TWeakObjectPtr<AGTPVehicle>> WheelsChecked;
	UPROPERTY(Transient)
	TObjectPtr<UMaterialInterface> LoadedLiveryBand;
	UPROPERTY(Transient)
	TObjectPtr<UMaterialInterface> LoadedLiveryStripe;
	/** Paint by asset name (MI_GTP_PolicePaint_<mesh>_<slot>), null where there is none; filled as cars come. */
	UPROPERTY(Transient)
	TMap<FString, TObjectPtr<UMaterialInterface>> LoadedLiveryPaint;
	/** The paints the folder holds, by the asset registry: only those are asked for (empty: no answer, every slot is asked once). */
	TSet<FString> LiveryPaintListed;
	bool bLiveryLoaded = false;
	void UpdateUnitDetail(AGTPVehicle* Car, float DistanceToView) const;
	bool SeatDriver(FUnit& Unit);
	void BlinkLights(FUnit& Unit, bool bOn, bool bPhase);
	bool HasLineOfSight(const AGTPVehicle* Car, const AActor& Player, const FVector& Target) const;
	void RemoveUnit(int32 Index);
	void ManageOfficers(UGTPWantedComponent& Wanted, const APawn& Player, int32 Stars, float Now, float DeltaSeconds);
	void RemoveOfficer(int32 Index, UGTPWantedComponent& Wanted);
	/** No road leads near him: the car with the shortest walk to him stops and lets its officers out (GTPPoliceFoot.h, -PoliceFoot=0: never). */
	void WatchForAWalk(const UGTPWantedComponent& Wanted, const APawn& Player, int32 Stars, bool bAfoot, float Now, float DeltaSeconds);
	/** Officers left far behind him, whom he does not see, are taken away: they kept others from getting out. */
	void DropLeftOfficers(UGTPWantedComponent& Wanted, const APawn& Player, float DeltaSeconds);
	/** Where an officer gets out of Car: beside it where there is room, not on the bonnet of the next car. */
	FVector FindGetOutPlace(const AGTPVehicle& Car) const;
	bool bPoliceFoot = true;
	GTPPoliceFoot::FSettings FootSettings;
	GTPPoliceFoot::FWatch FootWatch;
	float NextWalkLookTime = 0.f;
	/** The walkways of the map, read once and shared with the officers. */
	TSharedPtr<GTPWalk::FGraph> Walkways;

	UPROPERTY(Transient)
	TObjectPtr<AGTPTrafficNetwork> Network;

	TArray<FUnit> Units;
	FGTPChaseTally ChaseTally;
	FGTPChaseTallySettings ChaseTallySettings;
	/** Where the police are nine seconds after each corner he takes (GTPChaseTally.h). */
	FGTPCornerWatch CornerWatch;
	FGTPUnitRecoverySettings RecoverySettings;
	float NextTallyTraceTime = 0.f;
	/** Level-dependent behaviour of the current frame (GTPPoliceTactics::Profile). */
	GTPPoliceTactics::FProfile Profile;
	/** Spawn bias: when set, FindSpawnPoint picks a point ahead of the player's travel direction, farther away. */
	bool bAheadSpawn = false;
	FVector2D AheadDirection = FVector2D::ZeroVector;
	/** Spawn bias: when set, FindSpawnPoint picks a point between ReplacementMinDistance and the leash (a replacement). */
	bool bFarSpawn = false;
	/** Spawn bias: when set, SpawnUnit looks upstream of the player first (FindUpstreamPoint). */
	bool bUpstreamTry = false;
	/** Nobody within GTPPoliceTactics::TailM of him: how a level's car is looked for, for how long already (s), and whether
	 *  this try stays on his road. */
	GTPPoliceTactics::FTailSearch TailSearch;
	double TailAskedAt = -1.0;
	float TailLookedS = 0.f;
	bool bOwnRoadOnly = false;
	/** Spawn bias: when set, SpawnUnit looks for a side street ahead of the player before anything else (FindInterceptPoint). */
	bool bInterceptTry = false;
	/** With bInterceptTry: no car is made where no side street is found (asked for a unit left behind, which then stays). */
	bool bInterceptOnly = false;
	float NextInterceptLookTime = 0.f;
	/** Cars made to wait since the start, tries that found no side street, cars that pulled out, units taken away left behind. */
	int32 InterceptMade = 0;
	int32 InterceptNoPlace = 0;
	int32 InterceptJoined = 0;
	int32 LeftBehindTaken = 0;
	/** No other unit is taken away left behind before then (s): the car made in the place of the last one has to pull out first. */
	float NextLeftBehindTime = 0.f;
	GTPPoliceIntercept::FSettings InterceptSettings;
	GTPPoliceIntercept::FLeftBehind LeftBehind;
	GTPPoliceTactics::FCatchUp CatchUp;
	GTPPoliceRush::FSettings RushSettings;
	GTPPoliceTactics::FBlockRelease BlockRelease;
	/** Roadblock cars that left their place for a man who stood, and standing cars units went round, since the start. */
	int32 BlocksLeft = 0;
	int32 CarsGoneRound = 0;
	/** Cars of the traffic taken off a unit's way so far. */
	int32 CarsOffWay = 0;
	float NextClearWayTime = 0.f;
	/** A unit that stood (handbrake, maybe asleep) drives from this frame on: brake off, first gear, body awake. */
	static void LetGo(AGTPVehicle& Car);
	/** Cars made upstream since the start, and tries that found no place there (the ring was used). */
	int32 UpstreamMade = 0;
	int32 UpstreamNoPlace = 0;
	/** Chasing cars sent since the level rose from nothing: past the number the level asks for, a car sent is a replacement. */
	int32 ResponseSent = 0;
	/** The cars the level asked for a frame ago, and whether a car it adds is its own (-PoliceLevelCars=0: as until 23/12). */
	int32 LastDesired = 0;
	bool bLevelCars = true;
	int32 LastStars = 0;
	float NextBlockTime = 0.f;
	UPROPERTY(Transient)
	TObjectPtr<UGTPPoliceSenses> Senses;

	/** EQS questions (search points for the officers); null with -PoliceEqs=0. */
	UPROPERTY(Transient)
	TObjectPtr<UGTPPoliceQueries> Queries;
	float NextSearchQueryTime = 0.f;
	float NextSiteQueryTime = 0.f;
	float PushedSearchPointsTime = -1000.f;

	/** Seconds the player has been (nearly) still in a car: officers get out to arrest them. */
	float PlayerStillSeconds = 0.f;
	TArray<TWeakObjectPtr<class AGTPPoliceOfficer>> Officers;
	GTPPoliceTactics::FSettings Tactics;
	float NextDeployTime = 0.f;
	float NextUnitTraceTime = 0.f;
	float NoStarsSeconds = 0.f;
	/** UPROPERTY so the garbage collector keeps the loaded Blueprint classes: a bare TSubclassOf member left them to be freed, and the next spawn read a dead class. */
	UPROPERTY(Transient)
	TSubclassOf<AGTPVehicle> LoadedPoliceClass;
	UPROPERTY(Transient)
	TSubclassOf<ACharacter> LoadedDriverClass;
	float NextSpawnTime = 0.f;
	FRandomStream Random;
};
