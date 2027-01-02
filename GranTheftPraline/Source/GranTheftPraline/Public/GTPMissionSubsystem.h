#pragma once

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"
#include "GTPDialogue.h"
#include "GTPMissionRunner.h"
#include "GTPVehicle.h"
#include "GTPMissionSubsystem.generated.h"


DECLARE_LOG_CATEGORY_EXTERN(LogGTPMission, Log, All);

DECLARE_MULTICAST_DELEGATE_OneParam(FGTPMissionStartAvailable, FName /*MissionId*/);
DECLARE_MULTICAST_DELEGATE_TwoParams(FGTPMissionObjective, FName /*MissionId*/, FName /*HintKey*/);
DECLARE_MULTICAST_DELEGATE_OneParam(FGTPMissionFailed, FName /*Reason*/);
DECLARE_MULTICAST_DELEGATE_TwoParams(FGTPMissionSucceeded, FName /*MissionId*/, int32 /*Reward*/);
/** Economy listens: pay Amount once per RunKey. */
DECLARE_MULTICAST_DELEGATE_ThreeParams(FGTPMissionReward, int32 /*Amount*/, FName /*RunKey*/, FName /*MissionId*/);

/**
 * Adapter between the mission state machine (GTPMissionRunner.h, ADR-0014) and the game.
 * It reads the world (player, wanted level, vehicle) without modifying the systems it
 * reads, feeds the runner, and executes its commands. Tables: Content/Data/Missions/.
 *
 * Command line: -Missions=0 turns it all off (no subsystem). -MissionsAll also offers the ones kept out (HeldBack in
 * DefaultGame.ini); the hold-up is offered only when its restaurant is there (-Interiors=1 -HoldUp=1). -MissionAutoStart=1 starts a
 * mission on entering its start zone (tests; the interface thread offers a prompt otherwise).
 * -Story=0 leaves out the missions of the story (GTPStory.h). -MissionStart=<id> [-MissionStartDelay=<s>] starts a mission by itself (scripted scenarios, with -TestDrive).
 * Console: GTPMission.Start <id>, GTPMission.Retry, GTPMission.Abort, GTPMission.TagVehicle <tag>
 * (tags the vehicle the player drives, to test the car order without a spawned target).
 * Log lines "LogGTPMission: mission: ..." follow the soak-log convention.
 */
UCLASS(Config = Game)
class GRANTHEFTPRALINE_API UGTPMissionSubsystem : public UTickableWorldSubsystem
{
	GENERATED_BODY()

public:
	virtual bool ShouldCreateSubsystem(UObject* Outer) const override;
	virtual void Initialize(FSubsystemCollectionBase& Collection) override;
	virtual void Deinitialize() override;
	virtual void Tick(float DeltaTime) override;
	virtual TStatId GetStatId() const override;

	static bool IsEnabled();
	static UGTPMissionSubsystem* Get(const UObject* WorldContext);

	bool StartMission(FName MissionId);
	bool RetryMission();
	void AbortMission();

	/** Marks the vehicle with the tag a mission looks for. */
	static void TagVehicle(AGTPVehicle* Vehicle, FName Tag);

	/** Reads by the interface: current state. */
	bool HasActiveMission() const { return Runner && Runner->GetStatus() == GTPMission::EStatus::Active; }
	bool HasFailedMission() const { return Runner && Runner->GetStatus() == GTPMission::EStatus::Failed; }
	FName GetActiveMissionId() const { return Runner ? FName(UTF8_TO_TCHAR(Runner->GetActiveId().c_str())) : NAME_None; }
	/** What to do; out of the mission's car on the way, to go back to it (afoot_hint). */
	FName GetCurrentHintKey() const;
	/** Seconds left before it fails by time, negative when nothing counts down. */
	float GetTimeLeft() const { return Runner ? Runner->GetTimeLeft() : -1.f; }
	/** The ones offered in this game, in the order of the table. */
	TArray<FName> GetPlayableMissions() const;
	/** The car of the mission being played (the ordered one, the one waiting at the start of the race), null without. */
	AGTPVehicle* GetMissionCar() const { return MissionCar.Get(); }
	/** Offered in this game (neither held back nor switched off), whether it can start now or not. */
	bool IsOffered(FName MissionId) const;
	/** How often he has been through it to the end, the games before counted. */
	int32 GetTimesDone(FName MissionId) const;
	/** Which objective of the mission being played, or that has just been lost, he is at. */
	int32 GetObjectiveIndex() const { return Runner ? Runner->GetObjectiveIndex() : 0; }
	/** Somebody speaks to him and the mission waits for the end of it. */
	bool IsTalking() const { return Runner && Runner->IsTalking(); }
	/** He is hidden and the picture is dark meanwhile: how dark, 0 to 1, and what is written on it. */
	float GetDarkness() const { return Curtain.Darkness(); }
	bool IsBehindCurtain() const { return Curtain.IsOn(); }
	FName GetCurtainText() const { return CurtainText; }
	/** Lost now, it would be taken up again at a checkpoint further than its start. */
	bool RetriesAtCheckpoint() const;
	/** What the player has to do now, for the automatic player. */
	bool GetObjective(GTPMission::FObjective& Out) const;

	/** Waypoint in Unreal cm (the car itself while it is to be taken, or taken again); false when there is none. */
	bool GetWaypoint(FVector& OutLocationCm, float& OutRadiusCm) const;
	/** Start zones for the map markers: mission id, centre in Unreal cm, radius in cm. */
	struct FStartMarker
	{
		FName MissionId;
		FName TitleKey;
		FName BriefKey;
		FVector LocationCm = FVector::ZeroVector;
		float RadiusCm = 0.f;
		bool bAvailable = false;
		/** A mission of the story, not an activity: seen from further away. */
		bool bStory = false;
	};
	TArray<FStartMarker> GetStartMarkers() const;

	/** Last result, kept until the next Start, Retry or Abort, or until its time is over (the HUD draws it while it is there). */
	bool HasResult() const { return !ResultMission.IsNone(); }
	bool ResultIsSuccess() const { return bResultSuccess; }
	FName GetResultMission() const { return ResultMission; }
	/** Success: the reward in euros. Failure: 0. */
	int32 GetResultReward() const { return ResultReward; }
	/** Failure: the reason (player.arrested, time, vehicle.destroyed...), the key is "mission.fail.<reason>". */
	FName GetResultReason() const { return ResultReason; }

	/** Other systems report events here by name (holdup.cash_taken, vehicle.destroyed...). */
	void ReportEvent(FName Name, FName Subject = NAME_None, float Value = 0.f);

	FGTPMissionStartAvailable OnStartAvailable;
	FGTPMissionObjective OnObjective;
	FGTPMissionFailed OnFailed;
	FGTPMissionSucceeded OnSucceeded;
	FGTPMissionReward OnReward;

private:
	bool LoadTables();
	GTPMission::FContext BuildContext();
	void Execute(const std::vector<GTPMission::FCommand>& Commands);
	void LoadSave();
	void WriteSave();
	void BindWorldEvents();
	void SpawnMissionVehicle(FName Tag, const FString& ZoneId);
	/** The mission's car is no longer its own: the tag goes, and the car too once nobody is near it. */
	void LetMissionCarGo();
	/** Every second: the cars let go that nobody uses, and the car to take that is no longer there to be taken. */
	void TendCars();
	/** Missions the game does not offer yet (DefaultGame.ini), -MissionsAll for all of them. */
	UPROPERTY(Config)
	TArray<FString> HeldBack;
	/** The car class a mission asks for its vehicle, "<tag>:<class path>"; any car of the traffic for a tag that is not named. */
	UPROPERTY(Config)
	TArray<FString> MissionCarClasses;
	TSubclassOf<AGTPVehicle> CarClassFor(FName Tag) const;
	/** How long the result stays on screen when no key answers it (s). A failure given no answer is given up. */
	UPROPERTY(Config)
	float SuccessCardSeconds = 6.f;
	UPROPERTY(Config)
	float FailureCardSeconds = 15.f;
	/** A car let go is taken away past this distance from the player (cm). */
	UPROPERTY(Config)
	float LeftCarDistance = 12000.f;
	void HandleArrested();
	void HandlePlayerDied(const FVector& Where);
	void HandleVehicleLost(AGTPVehicle* Vehicle, EGTPVehicleLoss Loss);
	FVector ToCm(float X, float Y) const { return FVector(X * 100.f, -Y * 100.f, 0.f); }
	static FString SavePath();

	GTPMission::FTables Tables;
	TUniquePtr<GTPMission::FRunner> Runner;
	std::set<std::string> VehicleTags;
	FName CurrentHint;
	FString WaypointZone;
	TWeakObjectPtr<AGTPVehicle> BoundVehicle;
	TWeakObjectPtr<AGTPVehicle> MissionCar;
	FName MissionCarTag;
	/** Where it was put (cm). */
	FVector MissionCarSpot = FVector::ZeroVector;
	/** A car of the story, just put beside its lane, goes against the kerb when nothing stands there. */
	void BringToKerb(AGTPVehicle& Car) const;
	/** The police lose him behind a dark picture: his car stands and he has no pedals, then they are gone. */
	void FallCurtain(FName TextKey, const FString& ExitZone);
	void TendCurtain(float DeltaTime);
	void LiftCurtain();
	void LosePolice();
	/** Behind the dark picture his car is put on the road of that zone. It stays where it is when there is no room. */
	void BringOut(AGTPVehicle& Car, const FString& ZoneId);
	/** Come in on foot: in the dark he is put at the wheel of the vehicle that was fetched. */
	void FetchCar();
	/** The traffic keeps off the lanes before the hideout he is on his way to (clear_m). */
	void KeepWayClear();
	/** The lane the way to keep clear begins on: kept while he is beside the lanes. */
	int32 WayFromLane = INDEX_NONE;
	/** The car just put there is held until its physics are back. */
	void TendMovedCar();
	GTPDialogue::FCurtain Curtain;
	FString CurtainExit;
	TWeakObjectPtr<AGTPVehicle> MovedCar;
	FVector MovedTo = FVector::ZeroVector;
	FName CurtainText;
	TWeakObjectPtr<AGTPVehicle> CurtainCar;
	/** Dialogues that could not be played: told as over at the next frame, so that the mission goes on. */
	TArray<FName> UnheardDialogues;
	TArray<TWeakObjectPtr<AGTPVehicle>> LeftCars;
	float TendTimer = 0.f;
	float ResultSeconds = 0.f;
	double MissionBegan = 0.0;
	FName BoundTag;
	bool bAutoStart = false;
	bool bTablesOk = false;
	bool bWantedBound = false;
	bool bCombatBound = false;
	FDelegateHandle WreckHandle;
	/** -MissionStart=<id>: start that mission once the game has run -MissionStartDelay seconds (scripted scenarios). */
	FName ScriptedMission;
	float ScriptedDelay = 6.f;
	float RunTime = 0.f;
	float LogTimer = 0.f;
	FName OfferedMission;
	FName ResultMission;
	FName ResultReason;
	int32 ResultReward = 0;
	bool bResultSuccess = false;
	void ClearResult() { ResultMission = NAME_None; ResultReason = NAME_None; ResultReward = 0; }
};
