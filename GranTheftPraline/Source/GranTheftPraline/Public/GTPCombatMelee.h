#pragma once

#include "CoreMinimal.h"
#include "Components/ActorComponent.h"
#include "GTPCombatMeleeLogic.h"
#include "GTPPunchPose.h"
#include "Templates/Function.h"
#include "GTPCombatMelee.generated.h"

class ACharacter;
class UAnimMontage;
class UAnimSequence;
class UGTPHealthComponent;
class USkeletalMesh;

/** One punch as it is seen (DefaultGame.ini, section GTPCombatMeleeComponent, +Punches=). */
USTRUCT()
struct FGTPPunch
{
	GENERATED_BODY()

	/** A sequence on the player's skeleton. */
	UPROPERTY()
	FSoftObjectPath Clip;

	/** Where in the clip the fist is furthest (s); 0: not measured, a third of the clip is taken. */
	UPROPERTY()
	float HitSeconds = 0.f;

	UPROPERTY()
	float PlayRate = 1.5f;
};

/**
 * Bare-hands fighting for one body (player first; police and shop staff can use it):
 * punches in a three-blow combo, dodge, guard, takedown (ADR-0011, rules in
 * GTPCombatMeleeLogic.h). It ticks only while something happens. The landing blow
 * sweeps a short arc in front; the hit goes through UGTPCombatSubsystem::ApplyHit like
 * a bullet, so police, reactions and sounds follow. Stamina is the body's health
 * component's.
 */
UCLASS(Config = Game, ClassGroup = (Gameplay), meta = (BlueprintSpawnableComponent))
class GRANTHEFTPRALINE_API UGTPCombatMeleeComponent : public UActorComponent
{
	GENERATED_BODY()

public:
	UGTPCombatMeleeComponent();

	virtual void BeginPlay() override;
	virtual void EndPlay(const EEndPlayReason::Type EndPlayReason) override;
	virtual void TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction) override;

	/** Punch (or a takedown when a target qualifies). */
	UFUNCTION(BlueprintCallable, Category = "Melee")
	void Attack();

	UFUNCTION(BlueprintCallable, Category = "Melee")
	void SetGuard(bool bOn);

	/** Dodge along WorldDirection (zero = backwards). */
	UFUNCTION(BlueprintCallable, Category = "Melee")
	void Dodge(FVector WorldDirection);

	/**
	 * A blow arrives at this body (called by another fighter before ApplyHit).
	 * Returns the result: damage after guard, dodge, guard broken.
	 */
	GTPMelee::FReceiveResult Receive(float Damage, bool bHeavy, const FVector& FromLocation);

	UFUNCTION(BlueprintPure, Category = "Melee")
	bool IsStunned() const { return Fighter.GetPhase() == GTPMelee::EPhase::Stunned; }
	UFUNCTION(BlueprintPure, Category = "Melee")
	bool IsGuarding() const { return Fighter.GetPhase() == GTPMelee::EPhase::Guard; }
	UFUNCTION(BlueprintPure, Category = "Melee")
	bool IsBusy() const { return Fighter.IsBusy(); }

	/**
	 * Punch Index (0 to 2) seen on any body with the player's skeleton, in the upper-body layer: the fist arrives after
	 * LandsIn seconds. False when its clip is not there (the blow itself does not depend on it).
	 */
	static bool PlayPunch(ACharacter& Body, int32 Index, float LandsIn);

	/** Striker's fist lands on Target, who may guard or dodge it if he can fight. false: it met nobody. */
	static bool Strike(AActor& Striker, AActor& Target, float Damage, bool bHeavy);

	/** Clips of punches the game has: the help on screen names the punch only when it can be seen. */
	static int32 CountPunches();

	/** The clip the guard is held in, or none. */
	static UAnimSequence* FindGuardClip();

	/** The words of a control in the help: without the punch or the guard when it cannot be seen. */
	static const char* HelpKey(const char* Action);

	/** Seconds from the click to the blow of a visible punch (light one). */
	static float GetPunchLandsIn() { return GetDefault<UGTPCombatMeleeComponent>()->PunchLandsIn; }

	/** Clips by name: AM_Punch_1..3, AM_Dodge_F/B/L/R, AM_Guard, AM_Block, AM_Takedown, AM_Takedown_Victim. */
	UPROPERTY(EditAnywhere, Category = "Melee")
	TMap<FName, TSoftObjectPtr<UAnimMontage>> Clips;

protected:
	/** Dodge push (cm/s, horizontal). */
	UPROPERTY(Config)
	float DodgeSpeedCmS = 650.f;

	/** The punches as they are seen, in the order of the combo. */
	UPROPERTY(Config)
	TArray<FGTPPunch> Punches;

	/** Seconds from the click to the blow once the punches can be seen: the light ones, then the heavy one. */
	UPROPERTY(Config)
	float PunchLandsIn = 0.2f;

	UPROPERTY(Config)
	float HeavyLandsIn = 0.28f;

	/** The guard: one moment of a clip, held as long as the button is (the fists up at the end of the first punch). */
	UPROPERTY(Config)
	FSoftObjectPath GuardClip;

	UPROPERTY(Config)
	float GuardSeconds = 0.8f;

	/** The upper-body layer of the player's animation blueprint; without it the whole body plays the clip. */
	UPROPERTY(Config)
	FName PunchSlot = TEXT("UpperBody");

	/** On the run, how far from upright the player's back may lean while he punches (degrees). -PunchUpright=0: as the clip. */
	UPROPERTY(Config)
	float PunchLeanMostDeg = 15.f;

	/** Half-angle of the arc a blow sweeps in front (degrees). */
	UPROPERTY(Config)
	float StrikeHalfAngleDeg = 55.f;

	/** A takedown leaves this much health: the body is knocked out, not killed. */
	UPROPERTY(Config)
	float TakedownHealthLeft = 1.f;

private:
	/**
	 * The nearest body the fist can reach: a character, or a passer-by, whose body answers no collision query (its
	 * components have none) and is looked for by its place, as for bullets. -FistsHitPeople=0: characters only, as before.
	 */
	AActor* FindStrikeTarget(float RangeCm) const;
	/** Every character within RangeCm, then every passer-by wherever he is (-FistsHitPeople=0: none of these). */
	void ForEachBodyNear(float RangeCm, TFunctionRef<void(AActor&)> Look) const;
	/** Somebody a fist may land on: seen, standing, alive, on the same ground, no wall between. */
	bool CanTakeBlow(AActor& Other) const;
	/** The player's blow leaves: whom it goes to, if anybody is near enough (GTPMelee::FAid). -FistsAid=0: nobody. */
	void ChooseAid();
	/** Turns and brings the player to him until the blow lands. */
	void StepAid(float DeltaTime);
	/** Keeps the player an arm's length from the walls while he hits (GTPMelee::FWallRoom). -FistsWallRoom=0: not. */
	void StepOffWalls();
	/** For the log: the passer-by nearest to a blow that met nobody. */
	void TellMissed() const;
	bool TryTakedown();
	/** Target falls unconscious. */
	void TakeDown(AActor& Target);
	void LandBlow(const GTPMelee::FStep& Step);
	UGTPHealthComponent* GetHealth() const;
	float GetStamina() const;
	void PlayClip(FName Name);
	void ShowPunch();
	/** Fists up while he guards: taken again after a blow, let go when the button is. */
	void ShowGuard();
	void WatchFist(bool bBlowLands);
	/** Asks the player's mesh to call StandUpright after each pose; once. */
	void WatchTrunk();
	/**
	 * On the pose his mesh has just taken, before the visible body copies it: the back kept upright while he punches on
	 * the run (GTPPunchPose.h). The clips are made for a man who stands, and only their upper half is played.
	 */
	void StandUpright();
	void Wake() { SetComponentTickEnabled(true); }

	/** Kept in memory for every body that punches. */
	UPROPERTY(Transient)
	TArray<TObjectPtr<UAnimSequence>> LoadedPunches;

	UPROPERTY(Transient)
	TObjectPtr<UAnimSequence> LoadedGuard;

	/** Without a clip of its own a takedown is seen as the heavy punch: he falls when the fist lands. */
	TWeakObjectPtr<AActor> ToTakeDown;

	/** Whom the blow on its way goes to, whom the one before went to, and how fast the player came at the click. */
	TWeakObjectPtr<AActor> Aided;
	TWeakObjectPtr<AActor> LastAided;
	float SpeedAtClick = 0.f;
	/** The most this punch lacked before a wall, for the log (cm). */
	float ShortOfWall = 0.f;

	/** The guard as it plays now; null when it is not held. */
	TWeakObjectPtr<UAnimMontage> HeldGuard;

	GTPMelee::FFighter Fighter;

	/** The fist watched while a punch plays, for the log: how far ahead it went, when, and when the blow landed. */
	int32 WatchedPunch = INDEX_NONE;
	double PunchStart = 0.0;
	float FistFurthest = 0.f;
	float FistFurthestAt = 0.f;
	float BlowAt = -1.f;
	FName FurthestHand;

	FDelegateHandle TrunkHandle;
	/** The skeleton the trunk below was read from. */
	TWeakObjectPtr<const USkeletalMesh> TrunkOf;
	GTPPunchPose::FTrunk Trunk;
	std::vector<GTPSeatPose::FBone> TrunkPose;
	/** The last two poses written, and the same before: the engine keeps two in turn, and gives some bones back as they were. */
	TArray<FTransform> UprightPose[2];
	TArray<FTransform> ClipPose[2];
	int32 UprightTurn = 0;
	/** Poses still looked at after the last one written. */
	int32 UprightLeft = 0;
	/** For the log, from the first to the last pose of a blow on the run: speed, lean of the clip, lean shown. */
	float RunSpeed = 0.f;
	float RunClipLean = 0.f;
	float RunShownLean = 0.f;
};
