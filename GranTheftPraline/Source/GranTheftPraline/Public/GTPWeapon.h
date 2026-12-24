#pragma once

#include "CoreMinimal.h"
#include "Components/ActorComponent.h"
#include "UObject/SoftObjectPath.h"
#include "GTPWeaponLogic.h"
#include "GTPWeapon.generated.h"

class UAnimInstance;
class UAnimMontage;
class UAnimSequenceBase;
class UBlendProfile;
class UNiagaraSystem;
class USkeletalMesh;
class USkeletalMeshComponent;
class APawn;
class APlayerController;

UENUM(BlueprintType)
enum class EGTPWeaponEvent : uint8
{
	Drawn,
	Holstered,
	Fired,
	DryFire,
	ReloadStarted,
	ReloadFinished,
	ReloadCancelled,
	/** Another weapon taken in hand (GetWeaponKey is the new one). */
	Switched
};

DECLARE_MULTICAST_DELEGATE_TwoParams(FGTPWeaponEventSignature, class UGTPWeaponComponent* /*Weapon*/, EGTPWeaponEvent /*Event*/);

/** How one weapon of the arsenal looks and moves (assets out of Git; any of them may be missing). */
USTRUCT()
struct FGTPWeaponLook
{
	GENERATED_BODY()

	/** Mesh in the hand (Lyra SK_Pistol / SK_Rifle once migrated). Empty = no visible gun. */
	UPROPERTY()
	FSoftObjectPath Mesh;

	/** Socket of the mesh the bullets and the flash leave from. */
	UPROPERTY()
	FName MuzzleSocket = TEXT("Muzzle");

	/** Clip name prefix: <Prefix>_Draw, _Holster, _Fire, _Reload, _DryFire, _Aim (see Clips). */
	UPROPERTY()
	FString ClipPrefix;

	UPROPERTY()
	FSoftObjectPath MuzzleFlash;

	/** Gun placement relative to the hand socket (Lyra attaches to weapon_r; on hand_r it needs an offset). */
	UPROPERTY()
	FTransform AttachOffset;
};

/**
 * One animation by name: a montage (played in its own slot, or its first sequence in Slot
 * when Slot is set: the player's animation blueprint may lack Lyra's UpperBody slots), or a
 * sequence played in Slot (AnimSlot when empty). An additive sequence only plays in a slot
 * whose name says Additive, never as a full pose.
 */
USTRUCT()
struct FGTPWeaponClip
{
	GENERATED_BODY()

	UPROPERTY()
	FName Name;

	UPROPERTY()
	FSoftObjectPath Asset;

	UPROPERTY()
	FName Slot;
};

/**
 * The firearms in a body's hands: the fictional 9 mm pistol and, for the player, the
 * fictional carbine (GTPArsenal in GTPWeaponLogic.h), used the same way by the player
 * (UGTPCombatInput) and by police AI (FireAt, pistol only). It ticks only while a weapon
 * is drawn. A shot traces from the camera (player) or the eyes (AI) along the spread,
 * then from the muzzle to that point, and hands the hit to UGTPCombatSubsystem::ApplyHit.
 * The carbine fires while the trigger is held. While an armed body aims, the subsystem
 * tells the threat system (people put their hands up, flee) and the police.
 *
 * Drive-by: while the player drives, SetDriveBy(Car) puts a one-handed weapon in the
 * hand; aiming and firing go out of the side windows or the windscreen (GTPDriveBy),
 * the car itself is never hit by its driver's shots.
 */
UCLASS(Config = Game, ClassGroup = (Gameplay), meta = (BlueprintSpawnableComponent))
class GRANTHEFTPRALINE_API UGTPWeaponComponent : public UActorComponent
{
	GENERATED_BODY()

public:
	UGTPWeaponComponent();

	/** The gun a pawn holds: its own, or at the wheel of a car the seated driver's (HUD, sounds, inputs). */
	static UGTPWeaponComponent* FindHeld(const APawn* Pawn);

	virtual void BeginPlay() override;
	virtual void EndPlay(const EEndPlayReason::Type EndPlayReason) override;
	virtual void TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction) override;

	UFUNCTION(BlueprintCallable, Category = "Weapon")
	void SetDrawn(bool bDraw);
	UFUNCTION(BlueprintCallable, Category = "Weapon")
	void ToggleDrawn() { SetDrawn(!bDrawn); }

	UFUNCTION(BlueprintCallable, Category = "Weapon")
	void SetAiming(bool bAim);

	/** Trigger down (the player's fire input, or AI). The carbine keeps firing while it stays down. */
	UFUNCTION(BlueprintCallable, Category = "Weapon")
	void PullTrigger();
	UFUNCTION(BlueprintCallable, Category = "Weapon")
	void ReleaseTrigger();

	UFUNCTION(BlueprintCallable, Category = "Weapon")
	void Reload();

	/** Sprint, dodge, entering a car: stops the reload (nothing is lost). */
	void CancelReload();

	UFUNCTION(BlueprintCallable, Category = "Weapon")
	void SwapShoulder() { Loadout.State().bRightShoulder = !Loadout.State().bRightShoulder; }

	/** Next (Step 1) or previous (-1) carried weapon; draws it. Refused in a car for two-handed ones. */
	UFUNCTION(BlueprintCallable, Category = "Weapon")
	void CycleWeapon(int32 Step = 1);

	/** Takes this carried weapon out, whatever is in hand (the weapon wheel). False: not carried, or two hands in a car. */
	bool TakeOut(GTPArsenal::EKind Kind);

	/** What the weapon wheel shows of a weapon that may not be the one in hand. */
	bool Carries(GTPArsenal::EKind Kind) const { return Loadout.Has(Kind); }
	const GTPWeapon::FState& GetStateOf(GTPArsenal::EKind Kind) const { return Loadout.States[static_cast<size_t>(Kind)]; }
	FName GetKeyOf(GTPArsenal::EKind Kind) const;

	/** Gives the carbine (pickup, mission); with ammunition. */
	void GiveWeapon(GTPArsenal::EKind Kind, int32 Reserve);

	/** A gun picked up from the ground: the weapon if not carried, else ammunition. Returns rounds taken. */
	int32 CollectAmmo(GTPArsenal::EKind Kind, int32 Rounds);

	/** Rounds in the magazine and reserve of the weapon in hand (a dropped gun takes some). */
	bool HasAmmo() const { return Loadout.State().Magazine + Loadout.State().Reserve > 0; }

	/** The gun mesh of Kind when loaded (dropped guns show it), nullptr otherwise. */
	USkeletalMesh* GetMeshFor(GTPArsenal::EKind Kind) const;

	/**
	 * The player sits in Car (nullptr: back on foot). Holsters; in the car only one-handed
	 * weapons come out, and the one held on foot comes back when the player gets out.
	 */
	void SetDriveBy(AActor* Car);
	bool IsDriveBy() const { return DriveByCar.IsValid(); }

	/**
	 * Who the world sees shooting: the owner, or at the wheel the car the player drives (the
	 * player's pawn), so the police crime table, the threat system and the HUD treat a
	 * drive-by like a shot on foot.
	 */
	AActor* GetShooter() const { return DriveByCar.IsValid() ? DriveByCar.Get() : GetOwner(); }

	/** AI: one shot toward Target with its own spread factor (2.5 = police at two stars). */
	bool FireAt(const FVector& Target, float SpreadFactor);

	/** Rounds into the reserve; an empty magazine then loads them (now if the gun is out, else when it is drawn). */
	UFUNCTION(BlueprintCallable, Category = "Weapon")
	int32 AddAmmo(int32 Rounds);

	/** Arrest: the police take the guns and the ammunition (every weapon carried). */
	void StripAmmo() { Loadout.StripAll(); }

	// The HUD reads these every frame (interface thread).
	UFUNCTION(BlueprintPure, Category = "Weapon")
	bool IsDrawn() const { return bDrawn; }
	UFUNCTION(BlueprintPure, Category = "Weapon")
	bool IsAiming() const { return bDrawn && bAiming; }
	/** Game seconds since the last shot, -1 without one. */
	float GetSecondsSinceShot() const;
	UFUNCTION(BlueprintPure, Category = "Weapon")
	bool IsReloading() const { return Loadout.State().IsReloading(); }
	UFUNCTION(BlueprintPure, Category = "Weapon")
	int32 GetMagazine() const { return Loadout.State().Magazine; }
	UFUNCTION(BlueprintPure, Category = "Weapon")
	int32 GetReserve() const { return Loadout.State().Reserve; }
	/** Key of the weapon's name in the string table (GTPStringTable). */
	UFUNCTION(BlueprintPure, Category = "Weapon")
	FName GetWeaponKey() const;
	/** Current half-angle of the cone (degrees): the reticle radius. */
	UFUNCTION(BlueprintPure, Category = "Weapon")
	float GetSpreadDegrees() const;
	UFUNCTION(BlueprintPure, Category = "Weapon")
	bool IsRightShoulder() const { return Loadout.State().bRightShoulder; }
	/** Whether the weapon in hand is automatic (the HUD shows it). */
	UFUNCTION(BlueprintPure, Category = "Weapon")
	bool IsAutomatic() const { return Loadout.Spec().bAutomatic; }

	GTPArsenal::EKind GetKind() const { return Loadout.CurrentKind(); }
	const GTPWeapon::FSpec& GetSpec() const { return Loadout.Spec(); }

	/** Draw, fire, reload...: animation, sound and HUD listen here. */
	FGTPWeaponEventSignature OnWeaponEvent;

	/** Whether this body is the player (camera trace, recoil on the view, the long weapon). */
	UPROPERTY(EditAnywhere, Category = "Weapon")
	bool bPlayerControlled = false;

protected:
	/** String table keys, in GTPArsenal::EKind order. */
	UPROPERTY(Config)
	TArray<FName> WeaponKeys = {TEXT("Weapon.Pistol9"), TEXT("Weapon.Carbine")};

	/** Looks, in GTPArsenal::EKind order. */
	UPROPERTY(Config)
	TArray<FGTPWeaponLook> Looks;

	/**
	 * Animations by name: <ClipPrefix>_Draw, _Holster, _Fire, _Reload, _DryFire, and _AimLoop
	 * (held while aiming, e.g. Lyra's MM_Pistol_Idle_ADS retargeted). Missing = none.
	 */
	UPROPERTY(Config)
	TArray<FGTPWeaponClip> Clips;

	/** Slot that plays a clip given as a plain sequence (a montage keeps its own). */
	UPROPERTY(Config)
	FName AnimSlot = TEXT("DefaultSlot");

	/**
	 * GTA-like: aiming, reloading and drawing move the upper body only, the legs keep walking.
	 * Clips played in a slot are masked to this bone and its children (a blend mask made at
	 * load from the player's skeleton, no change to its animation blueprint). None = full body.
	 */
	UPROPERTY(Config)
	FName UpperBodyRoot = TEXT("spine_01");

	/**
	 * Slot of the upper-body layer added to the player's animation blueprint
	 * (tools/combat/unreal/player_upper_body_layer.py: Layered blend per bone from spine_01). When the
	 * blueprint runs that slot, the clips set for AnimSlot play in it instead: the legs and the pelvis keep
	 * the locomotion, whatever the clip does with them. Without it, AnimSlot and the blend mask as before.
	 */
	UPROPERTY(Config)
	FName UpperBodySlot = TEXT("UpperBody");

	/** Ammunition the player starts with in reserve: pistol, carbine (0 = not carried). */
	UPROPERTY(Config)
	int32 PlayerPistolReserve = 36;
	UPROPERTY(Config)
	int32 PlayerCarbineReserve = 90;
	UPROPERTY(Config)
	int32 NpcPistolReserve = 96;

	UPROPERTY(Config)
	float SwitchSeconds = 0.45f;

	/** Running speed that counts as "full movement" for the spread (cm/s). */
	UPROPERTY(Config)
	float FullSpeedCmS = 500.f;

	/**
	 * How each weapon sits in the hand, in GTPArsenal::EKind order, on top of AttachOffset and in the gun's own axes: a turn
	 * (pitch: muzzle up, yaw: muzzle to the right, roll) and a shift in cm (X along the barrel, Y to the right, Z up). The
	 * carbine needs its quarter turn: our skeleton's weapon_r rests with the barrel across the fingers (measured on
	 * SKM_UEFN_Mannequin: 90 degrees), the pistol clips move that bone and the rifle ones leave it at rest. While the player aims the barrel is on the view whatever the turn (-GunStraight=0: only these and the clip, as before).
	 * -PistolTurn=P,Y,R -CarbineTurn=P,Y,R -PistolShift=X,Y,Z -CarbineShift=X,Y,Z try others.
	 */
	UPROPERTY(Config)
	TArray<FRotator> GunTurns = {FRotator(0.0, 0.0, 0.0), FRotator(0.0, 90.0, 0.0)};
	UPROPERTY(Config)
	TArray<FVector> GunShifts = {FVector(0.0, 0.0, 0.0), FVector(0.0, 0.0, 0.0)};

	/** Hand socket the gun mesh sits in (falls back to HandFallbackSocket). */
	UPROPERTY(Config)
	FName HandSocket = TEXT("weapon_r");
	UPROPERTY(Config)
	FName HandFallbackSocket = TEXT("hand_r");

private:
	void BuildLoadout();
	bool Fire(const FVector& ViewOrigin, const FVector& ViewDirection, float SpreadFactor);
	bool TryFireFromView();
	FVector GetMuzzle() const;
	/** Player only: from the eyes to what the reticle covers (the person it is on, else the view's line to the first obstacle). */
	bool GetReticleAim(FVector& OutOrigin, FVector& OutDirection) const;
	float GetSpeedShare() const;
	void PlayClip(const TCHAR* Suffix);
	void SetAimLoop(bool bOn);
	/** While aiming: starts the aim pose again after a clip ended it. */
	void KeepAimLoop(float DeltaTime);
	/**
	 * The player's back, arms and head follow the view up and down while he aims: the aim pose is one clip, level. Done
	 * on the pose the pawn's mesh has just taken, before the visible body copies it (-AimLean=0: arms level, as before).
	 */
	void LeanIntoAim();
	/** Asks the pawn's mesh to call LeanIntoAim after each pose; once. */
	void WatchPose();
	/** Player with a gun out, every 2 s: where the hands are on the pawn's mesh and on the visible body. */
	void ProbeHands(float DeltaTime);
	/** The slot a clip set for Wanted plays in: UpperBodySlot for AnimSlot when the blueprint has that layer. */
	FName ClipSlot(const UAnimInstance* Anim, FName Wanted);
	/** Plays Sequence in Slot through the upper-body mask (when there is one and Slot is not the layer's). */
	UAnimMontage* PlayInSlot(UAnimSequenceBase* Sequence, FName Slot, float BlendIn, float BlendOut, int32 LoopCount);
	UBlendProfile* GetUpperBodyMask();
	const FGTPWeaponClip* FindClip(const TCHAR* Suffix) const;
	void Broadcast(EGTPWeaponEvent Event) { OnWeaponEvent.Broadcast(this, Event); }
	void LoadLooks();
	void UpdateMesh();
	/** Puts the gun in the hand that shows: the player visual's body (hand_r) when the pawn's own mesh is hidden. */
	void PlaceGun();
	/** The turn and the shift asked for on the command line in place of the config's. */
	void ReadGunSwitches();
	/**
	 * The gun as it must be turned in the world, InHand being where the clip's weapon_r turns it. A long weapon is held
	 * by the rest of weapon_r in the hand, whatever the clip (its config turn is counted from there). Then on the view, as
	 * far as the player aims.
	 */
	FQuat HoldGun(const USkeletalMeshComponent& Own, const FQuat& InHand, FVector& OutShift) const;
	/** Along the barrel, for the pistol and the carbine alike (read in both meshes: grip at the origin, muzzle on +Y, up +Z). */
	FVector GetBarrel() const;
	/** Before the gun is placed again: how far from the view the barrel was drawn, said by ProbeHands. */
	void WatchBarrel(float DeltaTime);
	USkeletalMeshComponent* FindVisibleBody() const;
	APlayerController* GetPlayerController() const;
	FRotator GetAimRotation() const;
	void SpawnFlash();
	const FGTPWeaponLook* GetLook() const;
	bool SelectKind(GTPArsenal::EKind Kind);

	GTPArsenal::FLoadout Loadout;
	GTPWeapon::FRandom Rng;
	TWeakObjectPtr<AActor> DriveByCar;
	GTPArsenal::EKind OnFootKind = GTPArsenal::EKind::Pistol;

	UPROPERTY(Transient)
	TObjectPtr<USkeletalMeshComponent> GunMesh;

	/** Loaded once per weapon kind (nullptr when the asset is missing). */
	UPROPERTY(Transient)
	TArray<TObjectPtr<USkeletalMesh>> LoadedMeshes;
	UPROPERTY(Transient)
	TArray<TObjectPtr<UNiagaraSystem>> LoadedFlashes;
	UPROPERTY(Transient)
	TMap<FName, TObjectPtr<UAnimSequenceBase>> LoadedClips;
	UPROPERTY(Transient)
	TObjectPtr<UBlendProfile> UpperBodyMask;
	bool bUpperBodyMaskTried = false;

	bool bDrawn = false;
	bool bAiming = false;
	double LastShotTime = -1.0;
	bool bWasReloading = false;
	bool bLoadoutBuilt = false;
	bool bLooksLoaded = false;
	/** Slot the aim loop plays in while it plays (NAME_None = not playing). */
	FName AimLoopSlot;
	/** LeanIntoAim: how far he leans now (degrees, up positive), and when that was last brought closer to the view. */
	float LeanDeg = 0.f;
	double LeanTime = 0.0;
	FDelegateHandle LeanHandle;
	/** The last two poses leant, before and after (the mesh writes two buffers in turn): a bone it did not pose again is put straight first. */
	TArray<FTransform> StraightPose[2];
	TArray<FTransform> LeantPose[2];
	int32 LeanTurn = 0;
	/** Last slot reported for the full-pose clips (logged when it changes). */
	FName LoggedClipSlot;
	/** The person under the player's reticle last time it was looked at (logged when it changes). */
	mutable TWeakObjectPtr<AActor> ReticlePerson;
	/** How far the gun is on the view instead of as the hand holds it (0 to 1). */
	float StraightShare = 0.f;
	float BarrelOffDeg = 0.f;
	float BarrelWorstDeg = 0.f;
	float AimProbeLeft = 0.f;
	float AimRestartLeft = 0.f;
};
