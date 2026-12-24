#include "GTPWeapon.h"

#include "GTPCombat.h"
#include "GTPPedestrians.h"
#include "GTPVehicle.h"
#include "Animation/AnimInstance.h"
#include "Animation/AnimMontage.h"
#include "Animation/AnimSequence.h"
#include "Animation/AnimSequenceBase.h"
#include "Animation/BlendProfile.h"
#include "Animation/Skeleton.h"
#include "Camera/PlayerCameraManager.h"
#include "CollisionQueryParams.h"
#include "Components/CapsuleComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "Engine/World.h"
#include "GameFramework/Character.h"
#include "GameFramework/Controller.h"
#include "GameFramework/PlayerController.h"
#include "NiagaraComponent.h"
#include "NiagaraFunctionLibrary.h"
#include "NiagaraSystem.h"
#include "UObject/EnumProperty.h"
#include "UObject/UnrealType.h"
#include "GTPLog.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "ReferenceSkeleton.h"

namespace
{
	/** Loads an asset once per run; a missing one is reported once and never tried again. */
	UObject* WeaponLoadOnce(const FSoftObjectPath& Path)
	{
		static TSet<FSoftObjectPath> Missing;
		if (Path.IsNull() || Missing.Contains(Path))
		{
			return nullptr;
		}
		UObject* Object = Path.ResolveObject();
		if (!Object)
		{
			Object = Path.TryLoad();
		}
		if (!Object)
		{
			Missing.Add(Path);
			UE_LOG(LogGTPCombat, Log, TEXT("weapon: %s not in Content, played without it"), *Path.ToString());
		}
		return Object;
	}

	/** From the gun's own axes (X along the barrel, Z up) to those of its mesh. */
	const FQuat BarrelInMesh(FVector(0.0, 0.0, 1.0), UE_DOUBLE_HALF_PI);

	/** -GunStraight=0: the gun as the clips turn it, never brought onto the view. */
	bool IsGunHeldStraight()
	{
		static const bool bOn = []
		{
			int32 Switch = 1;
			FParse::Value(FCommandLine::Get(), TEXT("GunStraight="), Switch);
			return Switch != 0;
		}();
		return bOn;
	}

	/** Three numbers after a switch, "0,90,0"; false when it is not there or not that. */
	bool ReadThree(const TCHAR* Switch, FVector& Out)
	{
		FString Text;
		TArray<FString> Parts;
		if (!FParse::Value(FCommandLine::Get(), Switch, Text, false) || Text.ParseIntoArray(Parts, TEXT(",")) != 3)
		{
			return false;
		}
		Out = FVector(FCString::Atod(*Parts[0]), FCString::Atod(*Parts[1]), FCString::Atod(*Parts[2]));
		return true;
	}

	FGTPWeaponLook MakeWeaponLook(const TCHAR* Prefix, const TCHAR* Flash)
	{
		FGTPWeaponLook Look;
		Look.ClipPrefix = Prefix;
		Look.MuzzleFlash = FSoftObjectPath(Flash);
		return Look;
	}
}

UGTPWeaponComponent::UGTPWeaponComponent()
{
	PrimaryComponentTick.bCanEverTick = true;
	PrimaryComponentTick.bStartWithTickEnabled = false;
	// Lyra's rifle flash serves both until a pistol flash exists (assets out of Git: missing = no flash).
	const TCHAR* Flash = TEXT("/Game/Effects/Particles/Weapons/NS_WeaponFire_MuzzleFlash_Rifle.NS_WeaponFire_MuzzleFlash_Rifle");
	Looks = {MakeWeaponLook(TEXT("AM_Pistol"), Flash), MakeWeaponLook(TEXT("AM_Carbine"), Flash)};
	// A pistol until BeginPlay builds the real loadout, so every getter is safe before it.
	Loadout = GTPArsenal::FLoadout::Make({GTPArsenal::EKind::Pistol}, {0});
}

UGTPWeaponComponent* UGTPWeaponComponent::FindHeld(const APawn* Pawn)
{
	if (const AGTPVehicle* Car = Cast<AGTPVehicle>(Pawn))
	{
		const ACharacter* Driver = Car->GetDriver();
		return Driver ? Driver->FindComponentByClass<UGTPWeaponComponent>() : nullptr;
	}
	return Pawn ? Pawn->FindComponentByClass<UGTPWeaponComponent>() : nullptr;
}

void UGTPWeaponComponent::BuildLoadout()
{
	if (bLoadoutBuilt)
	{
		return;
	}
	bLoadoutBuilt = true;
	std::vector<GTPArsenal::EKind> Kinds = {GTPArsenal::EKind::Pistol};
	std::vector<int> Reserves = {bPlayerControlled ? PlayerPistolReserve : NpcPistolReserve};
	if (bPlayerControlled && PlayerCarbineReserve > 0)
	{
		Kinds.push_back(GTPArsenal::EKind::Carbine);
		Reserves.push_back(PlayerCarbineReserve);
	}
	Loadout = GTPArsenal::FLoadout::Make(Kinds, Reserves);
	// Seeded from the owner's name so a deterministic demo replays the same shots.
	Rng = GTPWeapon::FRandom(static_cast<uint32>(GetTypeHash(GetOwner() ? GetOwner()->GetName() : FString())) | 1u);
}

void UGTPWeaponComponent::BeginPlay()
{
	Super::BeginPlay();
	ReadGunSwitches();
	BuildLoadout();
	// Loaded here, not at the first shot: no hitch when the fight starts.
	LoadLooks();
}

void UGTPWeaponComponent::EndPlay(const EEndPlayReason::Type EndPlayReason)
{
	if (LeanHandle.IsValid())
	{
		const ACharacter* Character = Cast<ACharacter>(GetOwner());
		if (USkeletalMeshComponent* Own = Character ? Character->GetMesh() : nullptr)
		{
			Own->UnregisterOnBoneTransformsFinalizedDelegate(LeanHandle);
		}
		LeanHandle.Reset();
	}
	if (GunMesh)
	{
		GunMesh->DestroyComponent();
		GunMesh = nullptr;
	}
	Super::EndPlay(EndPlayReason);
}

void UGTPWeaponComponent::LoadLooks()
{
	if (bLooksLoaded)
	{
		return;
	}
	bLooksLoaded = true;
	const int32 Count = static_cast<int32>(GTPArsenal::EKind::Count);
	LoadedMeshes.SetNum(Count);
	LoadedFlashes.SetNum(Count);
	for (int32 K = 0; K < Count && K < Looks.Num(); ++K)
	{
		if (!Loadout.Has(static_cast<GTPArsenal::EKind>(K)))
		{
			continue;
		}
		LoadedMeshes[K] = Cast<USkeletalMesh>(WeaponLoadOnce(Looks[K].Mesh));
		LoadedFlashes[K] = Cast<UNiagaraSystem>(WeaponLoadOnce(Looks[K].MuzzleFlash));
		if (bPlayerControlled && LoadedFlashes[K] && GetWorld())
		{
			// One hidden spawn far below the street: shaders and pipeline states ready before the first shot.
			UNiagaraFunctionLibrary::SpawnSystemAtLocation(this, LoadedFlashes[K], FVector(0.f, 0.f, -100000.f), FRotator::ZeroRotator,
				FVector::OneVector, true, true, ENCPoolMethod::AutoRelease, false);
		}
	}
	for (const FGTPWeaponClip& Clip : Clips)
	{
		if (UAnimSequenceBase* Anim = Cast<UAnimSequenceBase>(WeaponLoadOnce(Clip.Asset)))
		{
			// Upper-body clips: no root motion, the player keeps walking and turning while aiming or reloading
			// (a root-motion montage would take the capsule over). In memory, the asset is not changed on disk.
			UAnimSequenceBase* First = Anim;
			if (const UAnimMontage* Montage = Cast<UAnimMontage>(Anim))
			{
				First = Montage->SlotAnimTracks.Num() > 0 && Montage->SlotAnimTracks[0].AnimTrack.AnimSegments.Num() > 0
					? Montage->SlotAnimTracks[0].AnimTrack.AnimSegments[0].GetAnimReference().Get() : nullptr;
			}
			if (UAnimSequence* Sequence = Cast<UAnimSequence>(First))
			{
				Sequence->bEnableRootMotion = false;
			}
			LoadedClips.Add(Clip.Name, Anim);
		}
	}
}

const FGTPWeaponLook* UGTPWeaponComponent::GetLook() const
{
	const int32 K = static_cast<int32>(Loadout.CurrentKind());
	return Looks.IsValidIndex(K) ? &Looks[K] : nullptr;
}

float UGTPWeaponComponent::GetSecondsSinceShot() const
{
	const UWorld* World = GetWorld();
	return World && LastShotTime >= 0.0 ? static_cast<float>(World->GetTimeSeconds() - LastShotTime) : -1.f;
}

FName UGTPWeaponComponent::GetWeaponKey() const
{
	return GetKeyOf(Loadout.CurrentKind());
}

FName UGTPWeaponComponent::GetKeyOf(GTPArsenal::EKind Kind) const
{
	const int32 K = static_cast<int32>(Kind);
	return WeaponKeys.IsValidIndex(K) ? WeaponKeys[K] : NAME_None;
}

APlayerController* UGTPWeaponComponent::GetPlayerController() const
{
	// In a car the driver is not possessed: the car's controller aims for it.
	const APawn* Pawn = Cast<APawn>(DriveByCar.IsValid() ? DriveByCar.Get() : GetOwner());
	return Pawn ? Cast<APlayerController>(Pawn->GetController()) : nullptr;
}

FRotator UGTPWeaponComponent::GetAimRotation() const
{
	if (const APlayerController* PC = GetPlayerController())
	{
		return PC->GetControlRotation();
	}
	const APawn* Pawn = Cast<APawn>(GetOwner());
	return Pawn ? Pawn->GetControlRotation() : FRotator::ZeroRotator;
}

void UGTPWeaponComponent::UpdateMesh()
{
	ACharacter* Character = Cast<ACharacter>(GetOwner());
	const int32 K = static_cast<int32>(Loadout.CurrentKind());
	USkeletalMesh* Mesh = LoadedMeshes.IsValidIndex(K) ? LoadedMeshes[K].Get() : nullptr;
	if (!Character || !Character->GetMesh() || (!Mesh && !GunMesh))
	{
		return;
	}
	if (!GunMesh)
	{
		GunMesh = NewObject<USkeletalMeshComponent>(Character, TEXT("GTPGunMesh"));
		GunMesh->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		GunMesh->SetGenerateOverlapEvents(false);
		GunMesh->bReceivesDecals = false;
		GunMesh->RegisterComponent();
	}
	PlaceGun();
	if (Mesh && GunMesh->GetSkeletalMeshAsset() != Mesh)
	{
		GunMesh->SetSkeletalMeshAsset(Mesh);
	}
	// GTA-like: the gun is in the hand only while drawn.
	GunMesh->SetVisibility(bDrawn && Mesh != nullptr && !Loadout.IsSwitching());
}

int32 UGTPWeaponComponent::AddAmmo(int32 Rounds)
{
	BuildLoadout();
	const int32 Given = GTPWeapon::AddAmmo(Loadout.State(), Loadout.Spec(), Rounds);
	// An empty gun given rounds loads them, as in GTA: otherwise the HUD reads "0 / 36" until the trigger is pulled.
	if (Given > 0 && bDrawn && Loadout.State().Magazine == 0)
	{
		Reload();
	}
	return Given;
}

void UGTPWeaponComponent::SetDrawn(bool bDraw)
{
	BuildLoadout();
	if (bDraw == bDrawn)
	{
		return;
	}
	if (!bDraw)
	{
		// While it still counts as out: once put away nobody "is aiming", nothing was seen to end, and the arms stayed up
		// with no gun in them during the arrest and after it.
		SetAiming(false);
	}
	bDrawn = bDraw;
	SetComponentTickEnabled(bDrawn);
	if (!bDrawn)
	{
		GTPWeapon::ReleaseTrigger(Loadout.State());
		CancelReload();
	}
	UpdateMesh();
	PlayClip(bDrawn ? TEXT("_Draw") : TEXT("_Holster"));
	Broadcast(bDrawn ? EGTPWeaponEvent::Drawn : EGTPWeaponEvent::Holstered);
	// Drawn empty with rounds left (ammunition picked up while holstered): load them.
	if (bDrawn && Loadout.State().Magazine == 0 && Loadout.State().Reserve > 0)
	{
		Reload();
	}
}

void UGTPWeaponComponent::SetAiming(bool bAim)
{
	const bool bWas = IsAiming();
	bAiming = bAim;
	if (bWas != IsAiming())
	{
		if (IsAiming())
		{
			WatchPose();
		}
		SetAimLoop(IsAiming());
	}
	if (bWas && !IsAiming())
	{
		if (UGTPCombatSubsystem* Combat = UGTPCombatSubsystem::Get(this))
		{
			Combat->NotifyAim(GetShooter(), FVector::ZeroVector, FVector::ForwardVector, false);
		}
	}
	// Facing the aim is done in Tick (the owner turns to the control yaw).
}

bool UGTPWeaponComponent::SelectKind(GTPArsenal::EKind Kind)
{
	const bool bWasAiming = IsAiming();
	if (!Loadout.Select(Kind, bDrawn ? SwitchSeconds : 0.f))
	{
		return false;
	}
	if (bWasAiming)
	{
		SetAimLoop(false); // the new weapon's aim pose
		SetAimLoop(true);
	}
	UpdateMesh();
	Broadcast(EGTPWeaponEvent::Switched);
	return true;
}

void UGTPWeaponComponent::CycleWeapon(int32 Step)
{
	BuildLoadout();
	TakeOut(Loadout.Next(Step < 0 ? -1 : 1));
}

bool UGTPWeaponComponent::TakeOut(GTPArsenal::EKind Kind)
{
	BuildLoadout();
	if (!Loadout.Has(Kind) || (IsDriveBy() && !Loadout.Specs[static_cast<size_t>(Kind)].bOneHanded))
	{
		return false; // two hands on a long weapon and one on the wheel: no
	}
	const bool bWasDrawn = bDrawn;
	const bool bChanged = SelectKind(Kind);
	if (!bWasDrawn)
	{
		SetDrawn(true);
	}
	else if (bChanged)
	{
		SetComponentTickEnabled(true);
		PlayClip(TEXT("_Draw"));
	}
	return true;
}

void UGTPWeaponComponent::GiveWeapon(GTPArsenal::EKind Kind, int32 Reserve)
{
	BuildLoadout();
	if (Loadout.Give(Kind, Reserve))
	{
		bLooksLoaded = false;
		LoadLooks();
	}
}

USkeletalMesh* UGTPWeaponComponent::GetMeshFor(GTPArsenal::EKind Kind) const
{
	const int32 K = static_cast<int32>(Kind);
	return LoadedMeshes.IsValidIndex(K) ? LoadedMeshes[K].Get() : nullptr;
}

int32 UGTPWeaponComponent::CollectAmmo(GTPArsenal::EKind Kind, int32 Rounds)
{
	BuildLoadout();
	const bool bNew = !Loadout.Has(Kind);
	const int32 Taken = Loadout.Collect(Kind, Rounds);
	if (bNew && Taken > 0)
	{
		bLooksLoaded = false;
		LoadLooks(); // the new gun's mesh, flash and clips
	}
	return Taken;
}

void UGTPWeaponComponent::SetDriveBy(AActor* Car)
{
	BuildLoadout();
	if (Car == DriveByCar.Get())
	{
		return;
	}
	SetDrawn(false);
	if (Car)
	{
		OnFootKind = Loadout.CurrentKind();
		const GTPArsenal::EKind OneHanded = Loadout.FirstOneHanded();
		if (OneHanded != GTPArsenal::EKind::Count)
		{
			Loadout.Select(OneHanded, 0.f);
		}
		DriveByCar = Car;
	}
	else
	{
		DriveByCar.Reset();
		Loadout.Select(OnFootKind, 0.f);
	}
	UpdateMesh();
}

bool UGTPWeaponComponent::TryFireFromView()
{
	FVector Origin = FVector::ZeroVector;
	FVector Direction = FVector::ForwardVector;
	const APawn* Pawn = Cast<APawn>(GetOwner());
	const AController* Controller = GetPlayerController();
	if (!Controller && Pawn)
	{
		Controller = Pawn->GetController();
	}
	if (Controller)
	{
		FRotator ViewRotation;
		Controller->GetPlayerViewPoint(Origin, ViewRotation);
		Direction = ViewRotation.Vector();
	}
	else
	{
		Origin = GetMuzzle();
		Direction = GetOwner()->GetActorForwardVector();
	}
	return Fire(Origin, Direction, 1.f);
}

void UGTPWeaponComponent::PullTrigger()
{
	BuildLoadout();
	if (!bDrawn)
	{
		return;
	}
	TryFireFromView();
}

void UGTPWeaponComponent::ReleaseTrigger()
{
	GTPWeapon::ReleaseTrigger(Loadout.State());
}

bool UGTPWeaponComponent::FireAt(const FVector& Target, float SpreadFactor)
{
	BuildLoadout();
	if (!bDrawn)
	{
		SetDrawn(true);
	}
	GTPWeapon::ReleaseTrigger(Loadout.State()); // AI: each call is a new press
	const FVector Origin = GetMuzzle();
	const bool bFired = Fire(Origin, (Target - Origin).GetSafeNormal(), FMath::Max(0.1f, SpreadFactor));
	GTPWeapon::ReleaseTrigger(Loadout.State());
	return bFired;
}

void UGTPWeaponComponent::Reload()
{
	BuildLoadout();
	if (bDrawn && !Loadout.IsSwitching() && GTPWeapon::StartReload(Loadout.State(), Loadout.Spec()))
	{
		PlayClip(TEXT("_Reload"));
		Broadcast(EGTPWeaponEvent::ReloadStarted);
		bWasReloading = true;
	}
}

void UGTPWeaponComponent::CancelReload()
{
	if (Loadout.State().IsReloading())
	{
		GTPWeapon::CancelReload(Loadout.State());
		bWasReloading = false;
		Broadcast(EGTPWeaponEvent::ReloadCancelled);
	}
}

float UGTPWeaponComponent::GetSpeedShare() const
{
	const AActor* Owner = GetOwner();
	if (IsDriveBy())
	{
		return 0.f; // the car's speed counts through GTPDriveBy instead
	}
	return Owner && FullSpeedCmS > 0.f ? FMath::Clamp(static_cast<float>(Owner->GetVelocity().Size2D()) / FullSpeedCmS, 0.f, 1.f) : 0.f;
}

float UGTPWeaponComponent::GetSpreadDegrees() const
{
	if (!bDrawn)
	{
		return 0.f;
	}
	const float Base = GTPWeapon::SpreadDeg(Loadout.State(), Loadout.Spec(), bAiming, GetSpeedShare());
	if (const AActor* Car = DriveByCar.Get())
	{
		const GTPDriveBy::FSettings DriveBy;
		return Base * DriveBy.SpreadFactor + GTPDriveBy::SpeedSpreadDeg(static_cast<float>(Car->GetVelocity().Size()) * 0.01f, DriveBy);
	}
	return Base;
}

USkeletalMeshComponent* UGTPWeaponComponent::FindVisibleBody() const
{
	const ACharacter* Character = Cast<ACharacter>(GetOwner());
	const USkeletalMeshComponent* Own = Character ? Character->GetMesh() : nullptr;
	if (!Own || Own->IsVisible())
	{
		return nullptr; // the pawn's own mesh shows: the gun stays on it
	}
	// The player visual's body hangs from the pawn's hidden mesh (GTPGameMode::ApplyPlayerVisual).
	static const FName Hand(TEXT("hand_r"));
	TArray<USceneComponent*> Children;
	Own->GetChildrenComponents(false, Children);
	for (USceneComponent* Child : Children)
	{
		USkeletalMeshComponent* Skel = Cast<USkeletalMeshComponent>(Child);
		if (Skel && Skel != GunMesh && Skel->IsVisible() && !Skel->LeaderPoseComponent.IsValid() && Skel->GetBoneIndex(Hand) != INDEX_NONE)
		{
			return Skel;
		}
	}
	return nullptr;
}

void UGTPWeaponComponent::ReadGunSwitches()
{
	const TCHAR* const Turns[] = {TEXT("PistolTurn="), TEXT("CarbineTurn=")};
	const TCHAR* const Shifts[] = {TEXT("PistolShift="), TEXT("CarbineShift=")};
	const int32 Count = static_cast<int32>(GTPArsenal::EKind::Count);
	GunTurns.SetNumZeroed(Count);
	GunShifts.SetNumZeroed(Count);
	for (int32 K = 0; K < Count && K < static_cast<int32>(UE_ARRAY_COUNT(Turns)); ++K)
	{
		FVector Read = FVector::ZeroVector;
		if (ReadThree(Turns[K], Read))
		{
			GunTurns[K] = FRotator(Read.X, Read.Y, Read.Z);
		}
		if (ReadThree(Shifts[K], Read))
		{
			GunShifts[K] = Read;
		}
		if (bPlayerControlled)
		{
			GTP_TRACE(LogGTPCombat, TEXT("weapon: gun %d in the hand: turn %s, shift %s, %s"), K, *GunTurns[K].ToCompactString(), *GunShifts[K].ToCompactString(),
				IsGunHeldStraight() ? TEXT("on the view while aiming") : TEXT("as the clips turn it"));
		}
	}
}

FQuat UGTPWeaponComponent::HoldGun(const USkeletalMeshComponent& Own, const FQuat& InHand, FVector& OutShift) const
{
	const int32 K = static_cast<int32>(Loadout.CurrentKind());
	FQuat Held = InHand;
	const USkeletalMesh* Asset = Own.GetSkeletalMeshAsset();
	if (IsGunHeldStraight() && !Loadout.Spec().bOneHanded && Asset)
	{
		static const FName HandBone(TEXT("hand_r"));
		const FReferenceSkeleton& Skeleton = Asset->GetRefSkeleton();
		const int32 Wrist = Skeleton.FindBoneIndex(HandBone);
		int32 Bone = Skeleton.FindBoneIndex(HandSocket);
		const bool bHasGrip = Bone != INDEX_NONE;
		FQuat Rest = FQuat::Identity;
		while (Bone != INDEX_NONE && Bone != Wrist)
		{
			Rest = Skeleton.GetRefBonePose()[Bone].GetRotation() * Rest;
			Bone = Skeleton.GetParentIndex(Bone);
		}
		if (bHasGrip && Wrist != INDEX_NONE && Bone == Wrist)
		{
			Held = Own.GetSocketTransform(HandBone).GetRotation() * Rest;
		}
	}
	FQuat Gun = Held * BarrelInMesh * (GunTurns.IsValidIndex(K) ? GunTurns[K].Quaternion() : FQuat::Identity);
	if (StraightShare > 0.f)
	{
		const FRotator View = GetAimRotation();
		Gun = FQuat::Slerp(Gun, FRotator(View.Pitch, View.Yaw, 0.0).Quaternion(), StraightShare);
	}
	OutShift = Gun.RotateVector(GunShifts.IsValidIndex(K) ? GunShifts[K] : FVector::ZeroVector);
	return (Gun * BarrelInMesh.Inverse()).GetNormalized();
}

FVector UGTPWeaponComponent::GetBarrel() const
{
	return GunMesh ? (GunMesh->GetComponentQuat() * BarrelInMesh).RotateVector(FVector::ForwardVector) : FVector::ForwardVector;
}

void UGTPWeaponComponent::WatchBarrel(float DeltaTime)
{
	if (bPlayerControlled && IsAiming() && GunMesh && GunMesh->IsVisible())
	{
		const double Along = FVector::DotProduct(GetBarrel(), GetAimRotation().Vector());
		BarrelOffDeg = static_cast<float>(FMath::RadiansToDegrees(FMath::Acos(FMath::Clamp(Along, -1.0, 1.0))));
		BarrelWorstDeg = StraightShare > 0.98f ? FMath::Max(BarrelWorstDeg, BarrelOffDeg) : BarrelWorstDeg;
	}
	// On the view while he aims and nothing else moves the gun; a long weapon fired from the hip points ahead as well.
	const float SinceShot = GetSecondsSinceShot();
	const bool bFromHip = !Loadout.Spec().bOneHanded && SinceShot >= 0.f && SinceShot < 0.5f;
	const bool bOnView = bPlayerControlled && IsGunHeldStraight() && !IsDriveBy() && !IsReloading() && !Loadout.IsSwitching() && bDrawn && (bAiming || bFromHip);
	StraightShare = FMath::FInterpConstantTo(StraightShare, bOnView ? 1.f : 0.f, DeltaTime, 6.f);
}

void UGTPWeaponComponent::PlaceGun()
{
	const ACharacter* Character = Cast<ACharacter>(GetOwner());
	USkeletalMeshComponent* Own = Character ? Character->GetMesh() : nullptr;
	if (!GunMesh || !Own)
	{
		return;
	}
	const FName Socket = Own->DoesSocketExist(HandSocket) ? HandSocket : HandFallbackSocket;
	const FGTPWeaponLook* Look = GetLook();
	const FTransform Offset = Look ? Look->AttachOffset : FTransform::Identity;
	static const FName Hand(TEXT("hand_r"));
	USkeletalMeshComponent* Visible = FindVisibleBody();
	if (!Visible || Own->GetBoneIndex(Hand) == INDEX_NONE)
	{
		if (GunMesh->GetAttachParent() != Own || GunMesh->GetAttachSocketName() != Socket)
		{
			GunMesh->AttachToComponent(Own, FAttachmentTransformRules::SnapToTargetNotIncludingScale, Socket);
		}
		GunMesh->SetRelativeTransform(Offset);
		FVector Shift = FVector::ZeroVector;
		const FQuat Turn = HoldGun(*Own, GunMesh->GetComponentQuat(), Shift);
		GunMesh->SetWorldLocationAndRotation(GunMesh->GetComponentLocation() + Shift, Turn);
		return;
	}
	// In the visible body's hand: the grip of the pawn's weapon_r (right for its hand whatever the body's bone
	// axes), moved by the gap between the two hands (the body is retargeted, its proportions differ).
	FTransform World = Offset * Own->GetSocketTransform(Socket);
	World.AddToTranslation(Visible->GetSocketLocation(Hand) - Own->GetSocketLocation(Hand));
	World.SetScale3D(FVector::OneVector);
	FVector Moved = FVector::ZeroVector;
	World.SetRotation(HoldGun(*Own, World.GetRotation(), Moved));
	World.AddToTranslation(Moved);
	if (GunMesh->GetAttachParent() != Visible || GunMesh->GetAttachSocketName() != Hand)
	{
		GunMesh->AttachToComponent(Visible, FAttachmentTransformRules::KeepWorldTransform, Hand);
	}
	GunMesh->SetWorldTransform(World);
}

bool UGTPWeaponComponent::GetReticleAim(FVector& OutOrigin, FVector& OutDirection) const
{
	const APlayerController* PC = GetPlayerController();
	const APawn* Pawn = Cast<APawn>(GetOwner());
	UWorld* World = GetWorld();
	if (!PC || !Pawn || !World)
	{
		return false;
	}
	// What the reticle covers: the view's line (the camera over the shoulder) up to the first obstacle.
	constexpr double ReticleRangeCm = 3000.0;
	FVector View;
	FRotator ViewRotation;
	PC->GetPlayerViewPoint(View, ViewRotation);
	const FVector End = View + ViewRotation.Vector() * ReticleRangeCm;
	FHitResult Hit;
	FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPReticleAim), false, Pawn);
	const bool bWall = World->LineTraceSingleByChannel(Hit, View, End, ECC_Visibility, Params);
	FVector Target = bWall ? Hit.ImpactPoint : End;
	// People have no collision for this trace: the view's line went through the person under the reticle and hit
	// what stands behind. Seen from the eyes, that point is beside the person (the camera is over the shoulder,
	// 52 cm to the right: 17 to 24 degrees off at 1.3 m). The aim goes to the person the reticle covers instead.
	AActor* Person = nullptr;
	if (const UGTPCombatSubsystem* Combat = World->GetSubsystem<UGTPCombatSubsystem>())
	{
		FVector Middle;
		Person = Combat->FindReticleTarget(View, ViewRotation.Vector(), bWall ? Hit.Distance : ReticleRangeCm, Pawn, Middle);
		Target = Person ? Middle : Target;
	}
	if (Person != ReticlePerson.Get())
	{
		ReticlePerson = Person;
		GTP_TRACE(LogGTPCombat, TEXT("weapon: reticle on %s%s"), Person ? *Person->GetName() : TEXT("nobody"),
			Person ? *FString::Printf(TEXT(" at %.0f cm"), FVector::Dist(Pawn->GetActorLocation(), Person->GetActorLocation())) : TEXT(""));
	}
	const FVector Eyes = Pawn->GetPawnViewLocation();
	const FVector Direction = (Target - Eyes).GetSafeNormal();
	if (Direction.IsNearlyZero())
	{
		return false;
	}
	OutOrigin = Eyes;
	OutDirection = Direction;
	return true;
}

FVector UGTPWeaponComponent::GetMuzzle() const
{
	if (const FGTPWeaponLook* Look = GetLook())
	{
		if (GunMesh && GunMesh->IsVisible() && GunMesh->DoesSocketExist(Look->MuzzleSocket))
		{
			return GunMesh->GetSocketLocation(Look->MuzzleSocket);
		}
	}
	if (const ACharacter* Character = Cast<ACharacter>(GetOwner()))
	{
		const USkeletalMeshComponent* Mesh = Character->GetMesh();
		if (Mesh && Mesh->DoesSocketExist(HandFallbackSocket))
		{
			return Mesh->GetSocketLocation(HandFallbackSocket);
		}
		return Character->GetActorLocation() + FVector(0.f, 0.f, Character->BaseEyeHeight * 0.8f);
	}
	return GetOwner() ? GetOwner()->GetActorLocation() : FVector::ZeroVector;
}

void UGTPWeaponComponent::SpawnFlash()
{
	const int32 K = static_cast<int32>(Loadout.CurrentKind());
	UNiagaraSystem* Flash = LoadedFlashes.IsValidIndex(K) ? LoadedFlashes[K].Get() : nullptr;
	if (!Flash)
	{
		return;
	}
	const FGTPWeaponLook* Look = GetLook();
	if (GunMesh && GunMesh->IsVisible() && Look && GunMesh->DoesSocketExist(Look->MuzzleSocket))
	{
		UNiagaraFunctionLibrary::SpawnSystemAttached(Flash, GunMesh, Look->MuzzleSocket, FVector::ZeroVector, FRotator::ZeroRotator,
			EAttachLocation::SnapToTarget, true, true, ENCPoolMethod::AutoRelease);
		return;
	}
	UNiagaraFunctionLibrary::SpawnSystemAtLocation(this, Flash, GetMuzzle(), GetAimRotation(), FVector::OneVector, true, true,
		ENCPoolMethod::AutoRelease);
}

bool UGTPWeaponComponent::Fire(const FVector& ViewOrigin, const FVector& ViewDirection, float SpreadFactor)
{
	UWorld* World = GetWorld();
	AActor* Owner = GetOwner();
	if (!World || !Owner || Loadout.IsSwitching())
	{
		return false;
	}
	AActor* Car = DriveByCar.Get();
	GTPWeapon::FSpec Effective = Loadout.Spec();
	Effective.HipSpreadDeg *= SpreadFactor;
	Effective.AimSpreadDeg *= SpreadFactor;
	if (Car)
	{
		// Out of a window only, wider, and wider still at speed.
		const GTPDriveBy::FSettings DriveBy;
		const FRotator Relative = (ViewDirection.Rotation() - Car->GetActorRotation()).GetNormalized();
		if (!GTPDriveBy::CanShoot(static_cast<float>(Relative.Yaw), static_cast<float>(Relative.Pitch), DriveBy))
		{
			return false;
		}
		const float Extra = GTPDriveBy::SpeedSpreadDeg(static_cast<float>(Car->GetVelocity().Size()) * 0.01f, DriveBy);
		Effective.HipSpreadDeg = Effective.HipSpreadDeg * DriveBy.SpreadFactor + Extra;
		Effective.AimSpreadDeg = Effective.AimSpreadDeg * DriveBy.SpreadFactor + Extra;
	}
	GTPWeapon::FShot Shot;
	GTPWeapon::FState& State = Loadout.State();
	const bool bWasReloadingBefore = State.IsReloading();
	const GTPWeapon::EFire Result = GTPWeapon::PullTrigger(State, Effective, bAiming, GetSpeedShare(), false, Rng, Shot);
	if (Result == GTPWeapon::EFire::Empty)
	{
		PlayClip(TEXT("_DryFire"));
		Broadcast(EGTPWeaponEvent::DryFire);
		return false;
	}
	if (Result == GTPWeapon::EFire::Reloading && !bWasReloadingBefore)
	{
		// The empty magazine started a reload by itself.
		PlayClip(TEXT("_Reload"));
		Broadcast(EGTPWeaponEvent::ReloadStarted);
		bWasReloading = true;
	}
	if (Result != GTPWeapon::EFire::Fired)
	{
		return false;
	}

	// Deviate the view direction inside the cone.
	const FRotator Base = ViewDirection.Rotation();
	const FVector Dir = (Base + FRotator(Shot.PitchDeg, Shot.YawDeg, 0.f)).Vector();
	const float RangeCm = Loadout.Spec().RangeM * 100.f;

	FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPWeaponShot), false, Owner);
	Params.bReturnPhysicalMaterial = true;
	if (Car)
	{
		Params.AddIgnoredActor(Car); // never the own car, glass included
	}
	// 1. From the view: what the player points at (skip the first half metre: the own shoulder).
	FHitResult ViewHit;
	const FVector ViewStart = ViewOrigin + Dir * 50.f;
	FVector Target = ViewOrigin + Dir * RangeCm;
	if (World->LineTraceSingleByChannel(ViewHit, ViewStart, Target, ECC_Visibility, Params))
	{
		Target = ViewHit.ImpactPoint;
	}
	UGTPCombatSubsystem* Combat = UGTPCombatSubsystem::Get(this);
	const bool bFromPlayer = Combat && Combat->IsPlayerActor(GetShooter());
	// 2. From the muzzle to that point: walls between the gun and the target stop the bullet.
	const FVector Muzzle = GetMuzzle();
	// Somebody in front of it: traces go through people, the bullet does not (nor to anybody behind the gun).
	FHitResult BodyHit;
	if (Combat && Combat->FindBulletBody(ViewOrigin, Dir, FMath::Max(0.0, FVector::DotProduct(Muzzle - ViewOrigin, Dir)), FVector::Dist(ViewOrigin, Target), GetOwner(), bFromPlayer, BodyHit))
	{
		Target = BodyHit.ImpactPoint;
	}
	const FVector BulletDir = (Target - Muzzle).GetSafeNormal();
	FHitResult Hit;
	bool bHit = World->LineTraceSingleByChannel(Hit, Muzzle, Muzzle + BulletDir * RangeCm, ECC_Visibility, Params);
	if (Combat && Combat->FindBulletBody(Muzzle, BulletDir, 0.0, bHit ? Hit.Distance : RangeCm, GetOwner(), bFromPlayer, BodyHit))
	{
		Hit = BodyHit; // nearer than the wall or the car behind him; behind cover, the cover is hit
		bHit = true;
	}

	if (Combat)
	{
		if (!bFromPlayer)
		{
			Combat->CountShotAtPlayer();
		}
		Combat->NotifyShot(GetShooter(), Muzzle, BulletDir, GetWeaponKey(), Hit, bHit);
	}
	SpawnFlash();
	PlayClip(TEXT("_Fire"));
	LastShotTime = World->GetTimeSeconds();
	Broadcast(EGTPWeaponEvent::Fired);

	// Recoil on the player's view.
	if (bPlayerControlled)
	{
		if (APlayerController* PC = GetPlayerController())
		{
			FRotator Control = PC->GetControlRotation();
			Control.Pitch += Shot.KickPitchDeg;
			Control.Yaw += Shot.KickYawDeg;
			PC->SetControlRotation(Control);
		}
	}

	if (bHit && Combat)
	{
		AActor* HitActor = Hit.GetActor();
		// A body: a character (player, police, staff) or a pooled pedestrian.
		const bool bBody = Cast<ACharacter>(HitActor) != nullptr || Cast<AGTPPedestrian>(HitActor) != nullptr;
		if (bBody)
		{
			FGTPCombatHit CombatHit;
			CombatHit.Instigator = GetShooter();
			CombatHit.Victim = HitActor;
			CombatHit.Bone = Hit.BoneName;
			CombatHit.Location = Hit.ImpactPoint;
			CombatHit.Direction = BulletDir;
			CombatHit.Damage = Loadout.Spec().Damage;
			CombatHit.DistanceM = static_cast<float>(FVector::Dist(Muzzle, Hit.ImpactPoint)) * 0.01f;
			Combat->ApplyHit(CombatHit);
		}
		else
		{
			Combat->SpawnImpact(Hit, BulletDir);
			if (!bFromPlayer)
			{
				Combat->HitThroughPlayerCar(Hit, BulletDir, Loadout.Spec().Damage, GetShooter());
			}
		}
	}
	return true;
}

void UGTPWeaponComponent::TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction)
{
	Super::TickComponent(DeltaTime, TickType, ThisTickFunction);
	if (Loadout.TickSwitch(DeltaTime))
	{
		UpdateMesh(); // the new gun appears in the hand
	}
	WatchBarrel(DeltaTime);
	if (bDrawn && GunMesh && GunMesh->IsVisible())
	{
		PlaceGun(); // follows the visible body's hand (the gap between the two hands moves with the pose)
	}
	const float Back = GTPWeapon::Tick(Loadout.State(), Loadout.Spec(), DeltaTime);
	if (bWasReloading && !Loadout.State().IsReloading())
	{
		bWasReloading = false;
		Broadcast(EGTPWeaponEvent::ReloadFinished);
	}

	APawn* Pawn = Cast<APawn>(GetOwner());
	APlayerController* PC = bPlayerControlled ? GetPlayerController() : nullptr;
	if (PC && Back > 0.f)
	{
		FRotator Control = PC->GetControlRotation();
		Control.Pitch -= Back;
		PC->SetControlRotation(Control);
	}

	// Automatic weapon: fires for as long as the player holds the trigger.
	if (bPlayerControlled && bDrawn && Loadout.Spec().bAutomatic && Loadout.State().bTriggerHeld)
	{
		TryFireFromView();
	}

	if (bPlayerControlled && bDrawn && !IsDriveBy())
	{
		ProbeHands(DeltaTime);
	}
	if (IsAiming() && Pawn)
	{
		KeepAimLoop(DeltaTime);
		const FRotator Aim = GetAimRotation();
		if (!IsDriveBy())
		{
			// Face where the view looks while aiming (seated: the body stays in the seat).
			FRotator Facing = Pawn->GetActorRotation();
			Facing.Yaw = FMath::FixedTurn(static_cast<float>(Facing.Yaw), static_cast<float>(Aim.Yaw), 720.f * DeltaTime);
			Pawn->SetActorRotation(Facing);
		}
		if (UGTPCombatSubsystem* Combat = UGTPCombatSubsystem::Get(this))
		{
			// The player on foot aims with the reticle (he shoots from the view too): the threat goes from his
			// eyes to what the reticle covers, whatever pose the visible body's hand is in.
			FVector Origin = GetMuzzle();
			FVector Direction = Aim.Vector();
			if (!IsDriveBy())
			{
				GetReticleAim(Origin, Direction);
			}
			Combat->NotifyAim(GetShooter(), Origin, Direction, true);
		}
	}
}

const FGTPWeaponClip* UGTPWeaponComponent::FindClip(const TCHAR* Suffix) const
{
	const FGTPWeaponLook* Look = GetLook();
	if (!Look || Look->ClipPrefix.IsEmpty())
	{
		return nullptr;
	}
	const FName Name(*(Look->ClipPrefix + Suffix));
	return Clips.FindByPredicate([Name](const FGTPWeaponClip& Clip) { return Clip.Name == Name; });
}

namespace
{
	/** The sequence a clip plays in an explicit slot: the clip itself, or a montage's first segment. */
	UAnimSequenceBase* WeaponClipSequence(UAnimSequenceBase* Clip)
	{
		if (UAnimMontage* Montage = Cast<UAnimMontage>(Clip))
		{
			if (Montage->SlotAnimTracks.Num() > 0 && Montage->SlotAnimTracks[0].AnimTrack.AnimSegments.Num() > 0)
			{
				return Montage->SlotAnimTracks[0].AnimTrack.AnimSegments[0].GetAnimReference().Get();
			}
			return nullptr;
		}
		return Clip;
	}
}

void UGTPWeaponComponent::PlayClip(const TCHAR* Suffix)
{
	const ACharacter* Character = Cast<ACharacter>(GetOwner());
	const FGTPWeaponClip* Entry = FindClip(Suffix);
	if (!Entry || !Character || !Character->GetMesh())
	{
		return;
	}
	const TObjectPtr<UAnimSequenceBase>* Found = LoadedClips.Find(Entry->Name);
	UAnimSequenceBase* Clip = Found ? Found->Get() : nullptr;
	UAnimInstance* Anim = Character->GetMesh()->GetAnimInstance();
	if (!Clip || !Anim)
	{
		return;
	}
	UAnimMontage* Montage = Cast<UAnimMontage>(Clip);
	if (Montage && Entry->Slot.IsNone())
	{
		// An additive montage in a full-pose slot the blueprint has (UpperBody, once the layer is there) would
		// twist the body: such a montage is not played.
		for (const FSlotAnimationTrack& Track : Montage->SlotAnimTracks)
		{
			const UAnimSequenceBase* First = Track.AnimTrack.AnimSegments.Num() > 0 ? Track.AnimTrack.AnimSegments[0].GetAnimReference().Get() : nullptr;
			if (First && First->IsValidAdditive() && !Track.SlotName.ToString().Contains(TEXT("Additive")))
			{
				return;
			}
		}
		// In its own slot, without stopping the others: Lyra's Fire montage would otherwise end the aim pose
		// at every shot (same montage group) while its additive slot is missing from the player's blueprint.
		Anim->Montage_Play(Montage, 1.f, EMontagePlayReturnType::MontageLength, 0.f, false);
		return;
	}
	const FName Slot = ClipSlot(Anim, Entry->Slot.IsNone() ? AnimSlot : Entry->Slot);
	UAnimSequenceBase* Sequence = WeaponClipSequence(Clip);
	if (!Sequence || (Sequence->IsValidAdditive() && !Slot.ToString().Contains(TEXT("Additive"))))
	{
		return; // an additive pose in a full-pose slot would twist the body
	}
	PlayInSlot(Sequence, Slot, 0.08f, 0.12f, 1);
}

UBlendProfile* UGTPWeaponComponent::GetUpperBodyMask()
{
	if (bUpperBodyMaskTried)
	{
		return UpperBodyMask;
	}
	bUpperBodyMaskTried = true;
	const ACharacter* Character = Cast<ACharacter>(GetOwner());
	USkeletalMesh* BodyMesh = Character && Character->GetMesh() ? Character->GetMesh()->GetSkeletalMeshAsset() : nullptr;
	USkeleton* Skeleton = BodyMesh ? BodyMesh->GetSkeleton() : nullptr;
	if (UpperBodyRoot.IsNone() || !Skeleton || Skeleton->GetReferenceSkeleton().FindBoneIndex(UpperBodyRoot) == INDEX_NONE)
	{
		GTP_TRACE(LogGTPCombat, TEXT("weapon: no upper-body mask (root %s), clips play on the full body"), *UpperBodyRoot.ToString());
		return nullptr;
	}
	// A WeightFactor profile (the mode a montage's slot supports: a BlendMask asserts in 5.8): per-bone weight =
	// montage weight x factor. Every bone gets an entry, 1 under UpperBodyRoot and 0 elsewhere (the legs), since a
	// bone left out of the profile would follow the montage. OwningSkeleton and Mode are set through reflection.
	UBlendProfile* Mask = NewObject<UBlendProfile>(Skeleton, NAME_None, RF_Transient);
	bool bSkeletonSet = false;
	bool bModeSet = false;
	if (FObjectPropertyBase* SkeletonProp = FindFProperty<FObjectPropertyBase>(UBlendProfile::StaticClass(), TEXT("OwningSkeleton")))
	{
		SkeletonProp->SetObjectPropertyValue_InContainer(Mask, Skeleton);
		bSkeletonSet = true;
	}
	const int64 WeightMode = static_cast<int64>(EBlendProfileMode::WeightFactor);
	if (FEnumProperty* ModeEnum = FindFProperty<FEnumProperty>(UBlendProfile::StaticClass(), TEXT("Mode")))
	{
		void* Value = ModeEnum->ContainerPtrToValuePtr<void>(Mask);
		ModeEnum->GetUnderlyingProperty()->SetIntPropertyValue(Value, WeightMode);
		bModeSet = ModeEnum->GetUnderlyingProperty()->GetSignedIntPropertyValue(Value) == WeightMode;
	}
	else if (FByteProperty* ModeByte = FindFProperty<FByteProperty>(UBlendProfile::StaticClass(), TEXT("Mode")))
	{
		void* Value = ModeByte->ContainerPtrToValuePtr<void>(Mask);
		ModeByte->SetIntPropertyValue(Value, WeightMode);
		bModeSet = ModeByte->GetSignedIntPropertyValue(Value) == WeightMode;
	}
	// Only the WeightFactor mode goes to a montage: anything else and the clips play on the full body.
	if (!bSkeletonSet || !bModeSet)
	{
		GTP_TRACE(LogGTPCombat, TEXT("weapon: blend mask not settable (skeleton %d, mode %d), clips play on the full body"), bSkeletonSet ? 1 : 0, bModeSet ? 1 : 0);
		return nullptr;
	}
	const FReferenceSkeleton& Ref = Skeleton->GetReferenceSkeleton();
	const int32 RootIndex = Ref.FindBoneIndex(UpperBodyRoot);
	int32 UpperBones = 0;
	for (int32 Bone = 0; Bone < Ref.GetNum(); ++Bone)
	{
		bool bUpper = false;
		for (int32 Up = Bone; Up != INDEX_NONE; Up = Ref.GetParentIndex(Up))
		{
			if (Up == RootIndex)
			{
				bUpper = true;
				break;
			}
		}
		Mask->SetBoneBlendScale(Bone, bUpper ? 1.f : 0.f, false, true);
		UpperBones += bUpper ? 1 : 0;
	}
	UpperBodyMask = Mask;
	GTP_TRACE(LogGTPCombat, TEXT("weapon: upper-body mask from %s (weight factor, %d of %d bones, %d entries)"),
		*UpperBodyRoot.ToString(), UpperBones, Ref.GetNum(), Mask->GetNumBlendEntries());
	return Mask;
}

FName UGTPWeaponComponent::ClipSlot(const UAnimInstance* Anim, FName Wanted)
{
	if (!Anim || Wanted != AnimSlot || UpperBodySlot.IsNone())
	{
		return Wanted;
	}
	// The slot node reports its weight in the graph once the blueprint runs it (registered at initialisation):
	// 0 means the blueprint has no such slot, or does not run it, and the clip stays in AnimSlot.
	const float LayerWeight = Anim->GetSlotNodeGlobalWeight(UpperBodySlot);
	const FName Slot = LayerWeight > 0.f ? UpperBodySlot : Wanted;
	if (bPlayerControlled && Slot != LoggedClipSlot)
	{
		LoggedClipSlot = Slot;
		GTP_TRACE(LogGTPCombat, TEXT("weapon: full-pose clips play in slot %s (%s, slot %s weight %.2f)"), *Slot.ToString(),
			Slot == UpperBodySlot ? TEXT("upper-body layer of the player's blueprint, legs and pelvis from the locomotion")
				: TEXT("no upper-body layer in the player's blueprint: full body, blend mask only"),
			*UpperBodySlot.ToString(), LayerWeight);
	}
	return Slot;
}

UAnimMontage* UGTPWeaponComponent::PlayInSlot(UAnimSequenceBase* Sequence, FName Slot, float BlendIn, float BlendOut, int32 LoopCount)
{
	const ACharacter* Character = Cast<ACharacter>(GetOwner());
	UAnimInstance* Anim = Character && Character->GetMesh() ? Character->GetMesh()->GetAnimInstance() : nullptr;
	if (!Anim || !Sequence)
	{
		return nullptr;
	}
	// The layer masks the upper body itself: the blend profile would only shape its blend in and out.
	UBlendProfile* Mask = Slot == UpperBodySlot ? nullptr : GetUpperBodyMask();
	if (!Mask)
	{
		return Anim->PlaySlotAnimationAsDynamicMontage(Sequence, Slot, BlendIn, BlendOut, 1.f, LoopCount);
	}
	FMontageBlendSettings In;
	In.Blend.BlendTime = BlendIn;
	In.BlendProfile = Mask;
	FMontageBlendSettings Out;
	Out.Blend.BlendTime = BlendOut;
	Out.BlendProfile = Mask;
	return Anim->PlaySlotAnimationAsDynamicMontage_WithBlendSettings(Sequence, Slot, In, Out, 1.f, LoopCount);
}

void UGTPWeaponComponent::KeepAimLoop(float DeltaTime)
{
	const ACharacter* Character = Cast<ACharacter>(GetOwner());
	USkeletalMeshComponent* Own = Character ? Character->GetMesh() : nullptr;
	UAnimInstance* Anim = Own ? Own->GetAnimInstance() : nullptr;
	if (!Anim || AimLoopSlot.IsNone() || IsDriveBy())
	{
		return;
	}
	// A reload, a draw or a dry click played in the same slot ended the aim pose: back to it once they are over
	// (at most a few times a second, in case the clip cannot play on this skeleton).
	AimRestartLeft -= DeltaTime;
	if (AimRestartLeft <= 0.f && !Anim->IsSlotActive(AimLoopSlot))
	{
		AimRestartLeft = 0.3f;
		SetAimLoop(true);
	}
}

void UGTPWeaponComponent::WatchPose()
{
	static const bool bOn = []
	{
		int32 Switch = 1;
		FParse::Value(FCommandLine::Get(), TEXT("AimLean="), Switch);
		return Switch != 0;
	}();
	const ACharacter* Character = Cast<ACharacter>(GetOwner());
	USkeletalMeshComponent* Own = Character ? Character->GetMesh() : nullptr;
	if (bOn && bPlayerControlled && Own && !LeanHandle.IsValid())
	{
		LeanHandle = Own->RegisterOnBoneTransformsFinalizedDelegate(FSimpleDelegate::CreateUObject(this, &UGTPWeaponComponent::LeanIntoAim));
	}
}

void UGTPWeaponComponent::LeanIntoAim()
{
	const ACharacter* Character = Cast<ACharacter>(GetOwner());
	USkeletalMeshComponent* Own = Character ? Character->GetMesh() : nullptr;
	const USkeletalMesh* Asset = Own ? Own->GetSkeletalMeshAsset() : nullptr;
	if (!Asset || !GetWorld())
	{
		return;
	}
	const bool bLeans = IsAiming() && !IsDriveBy() && !Own->IsSimulatingPhysics();
	const double Now = GetWorld()->GetTimeSeconds();
	const float Elapsed = static_cast<float>(FMath::Clamp(Now - LeanTime, 0.0, 0.1));
	LeanTime = Now;
	const float View = bLeans ? FMath::Clamp(static_cast<float>(FRotator::NormalizeAxis(GetAimRotation().Pitch)), -65.f, 60.f) : 0.f;
	LeanDeg = FMath::FInterpTo(LeanDeg, View, Elapsed, 14.f);
	const FReferenceSkeleton& Skeleton = Asset->GetRefSkeleton();
	// The pose just taken: read next by the visible body and by whatever hangs from a bone.
	TArray<FTransform>& Pose = const_cast<TArray<FTransform>&>(Own->GetComponentSpaceTransforms());
	const int32 Bones = FMath::Min(Pose.Num(), Skeleton.GetNum());
	const int32 ArmL = Skeleton.FindBoneIndex(TEXT("upperarm_l"));
	const int32 ArmR = Skeleton.FindBoneIndex(TEXT("upperarm_r"));
	const int32 Neck = Skeleton.FindBoneIndex(TEXT("neck_01"));
	const int32 Back[] = {Skeleton.FindBoneIndex(TEXT("spine_02")), Skeleton.FindBoneIndex(TEXT("spine_03")), Skeleton.FindBoneIndex(TEXT("spine_04"))};
	if (ArmL == INDEX_NONE || ArmR == INDEX_NONE || ArmL >= Bones || ArmR >= Bones)
	{
		return;
	}
	// A bone the mesh did not pose this time (not needed at its level of detail, or the same pose given twice) still holds
	// what was written here: without this it would lean a little more at every frame.
	int32 Turn = 1 - LeanTurn;
	for (int32 Before = 0; Before < 2; ++Before)
	{
		if (LeantPose[Before].Num() != Bones)
		{
			continue;
		}
		Turn = Pose[ArmR].Equals(LeantPose[Before][ArmR], 0.0) ? Before : Turn;
		for (int32 Bone = 0; Bone < Bones; ++Bone)
		{
			if (Pose[Bone].Equals(LeantPose[Before][Bone], 0.0))
			{
				Pose[Bone] = StraightPose[Before][Bone];
			}
		}
	}
	if (FMath::Abs(LeanDeg) < 0.5f)
	{
		return;
	}
	LeanTurn = Turn;
	StraightPose[Turn] = Pose;
	StraightPose[Turn].SetNum(Bones);
	// Of the whole angle, the back takes 0.45 (0.15 at each of three vertebrae) and the arms the rest, the two of them
	// round the middle of the shoulders so that the hands stay together on the gun. The head takes 0.35 more than the back.
	const FVector Side = Own->GetComponentTransform().InverseTransformVectorNoScale(Character->GetActorRightVector()).GetSafeNormal();
	const FVector Shoulders = (Pose[ArmL].GetLocation() + Pose[ArmR].GetLocation()) * 0.5;
	auto TurnRound = [this, &Side](const FVector& Pivot, float Share)
	{
		const FQuat Lean(Side, -FMath::DegreesToRadians(static_cast<double>(LeanDeg * Share)));
		return FTransform(Lean, Pivot - Lean.RotateVector(Pivot));
	};
	int32 Vertebrae = 0;
	for (const int32 Bone : Back)
	{
		Vertebrae += Bone != INDEX_NONE ? 1 : 0;
	}
	const float BackShare = Vertebrae > 0 ? 0.45f / static_cast<float>(Vertebrae) : 0.f;
	// Parents come before their children: each bone moves as its parent did, and the ones above turn some more.
	TArray<FTransform, TInlineAllocator<256>> Moved;
	Moved.SetNum(Bones);
	TArray<bool, TInlineAllocator<256>> bMoves;
	bMoves.SetNumZeroed(Bones);
	for (int32 Bone = 0; Bone < Bones; ++Bone)
	{
		const int32 Parent = Skeleton.GetParentIndex(Bone);
		const bool bWithParent = Parent != INDEX_NONE && bMoves[Parent];
		Moved[Bone] = bWithParent ? Moved[Parent] : FTransform::Identity;
		bMoves[Bone] = bWithParent;
		float Share = 0.f;
		FVector Pivot = Pose[Bone].GetLocation();
		if (Bone == ArmL || Bone == ArmR)
		{
			Share = 1.f - BackShare * static_cast<float>(Vertebrae);
			Pivot = Shoulders;
		}
		else if (Bone == Neck)
		{
			Share = 0.35f;
		}
		else if (Bone == Back[0] || Bone == Back[1] || Bone == Back[2])
		{
			Share = BackShare;
		}
		if (Share > 0.f)
		{
			Moved[Bone] = Moved[Bone] * TurnRound(Moved[Bone].TransformPosition(Pivot), Share);
			bMoves[Bone] = true;
		}
	}
	for (int32 Bone = 0; Bone < Bones; ++Bone)
	{
		if (bMoves[Bone])
		{
			Pose[Bone] = Pose[Bone] * Moved[Bone];
			Pose[Bone].NormalizeRotation();
		}
	}
	LeantPose[Turn] = Pose;
	LeantPose[Turn].SetNum(Bones);
}

void UGTPWeaponComponent::ProbeHands(float DeltaTime)
{
	// Every 2 s with a gun out (player on foot): does the visible body hold the pose the pawn's mesh has?
	// The right hand from the head (height, reach forward, side) on both, and the left hand's height.
	AimProbeLeft -= DeltaTime;
	if (AimProbeLeft > 0.f)
	{
		return;
	}
	AimProbeLeft = 2.f;
	const ACharacter* Character = Cast<ACharacter>(GetOwner());
	USkeletalMeshComponent* Own = Character ? Character->GetMesh() : nullptr;
	const UAnimInstance* Anim = Own ? Own->GetAnimInstance() : nullptr;
	if (!Anim)
	{
		return;
	}
	static const FName HandR(TEXT("hand_r"));
	static const FName HandL(TEXT("hand_l"));
	static const FName Head(TEXT("head"));
	const FVector Forward = Character->GetActorForwardVector();
	const FVector Right = Character->GetActorRightVector();
	auto Describe = [&Forward, &Right](const USkeletalMeshComponent* Mesh) -> FString
	{
		if (!Mesh || Mesh->GetBoneIndex(HandR) == INDEX_NONE || Mesh->GetBoneIndex(Head) == INDEX_NONE)
		{
			return TEXT("-");
		}
		const FVector HeadAt = Mesh->GetSocketLocation(Head);
		const FVector Delta = Mesh->GetSocketLocation(HandR) - HeadAt;
		const double Left = Mesh->GetBoneIndex(HandL) != INDEX_NONE ? (Mesh->GetSocketLocation(HandL) - HeadAt).Z : 0.0;
		return FString::Printf(TEXT("hand_r %.0f cm from head height, %.0f ahead, %.0f right; hand_l %.0f"),
			Delta.Z, FVector::DotProduct(Delta, Forward), FVector::DotProduct(Delta, Right), Left);
	};
	const FName Slot = AimLoopSlot.IsNone() ? AnimSlot : AimLoopSlot;
	GTP_TRACE(LogGTPCombat, TEXT("weapon: hand probe (%s): slot %s active %d weight %.2f (layer %s node weight %.2f); pawn %s; body %s"),
		IsAiming() ? TEXT("aim") : TEXT("hip"), *Slot.ToString(), Anim->IsSlotActive(Slot) ? 1 : 0,
		Anim->GetSlotMontageGlobalWeight(Slot), *UpperBodySlot.ToString(), Anim->GetSlotNodeGlobalWeight(UpperBodySlot),
		*Describe(Own), *Describe(FindVisibleBody()));

	// Do the arms point where he looks? From the middle of the shoulders to the right hand, against the view.
	if (IsAiming())
	{
		auto ArmPitch = [&Forward](const USkeletalMeshComponent* Mesh) -> double
		{
			static const FName ArmL(TEXT("upperarm_l"));
			static const FName ArmR(TEXT("upperarm_r"));
			if (!Mesh || Mesh->GetBoneIndex(ArmL) == INDEX_NONE || Mesh->GetBoneIndex(ArmR) == INDEX_NONE || Mesh->GetBoneIndex(HandR) == INDEX_NONE)
			{
				return 0.0;
			}
			const FVector Reach = Mesh->GetSocketLocation(HandR) - (Mesh->GetSocketLocation(ArmL) + Mesh->GetSocketLocation(ArmR)) * 0.5;
			return FMath::RadiansToDegrees(FMath::Atan2(Reach.Z, FVector::DotProduct(Reach, Forward)));
		};
		GTP_TRACE(LogGTPCombat, TEXT("weapon: aim lean: view %.0f degrees up, leans %.0f, arms at %.0f on the pawn and %.0f on the body"),
			FRotator::NormalizeAxis(GetAimRotation().Pitch), LeanDeg, ArmPitch(Own), ArmPitch(FindVisibleBody()));

		// The barrel as it was drawn, and the other hand: how far from the middle line of the gun, over its fore-end.
		const USkeletalMeshComponent* Holder = FindVisibleBody() ? FindVisibleBody() : Own;
		double OffHandCm = -1.0;
		if (GunMesh && GunMesh->IsVisible() && Holder->GetBoneIndex(HandL) != INDEX_NONE)
		{
			const FVector ToHand = Holder->GetSocketLocation(HandL) - GunMesh->GetComponentLocation();
			const FVector Barrel = GetBarrel();
			OffHandCm = (ToHand - Barrel * FMath::Clamp(FVector::DotProduct(ToHand, Barrel), 0.0, 45.0)).Size();
		}
		GTP_TRACE(LogGTPCombat, TEXT("weapon: barrel %.0f degrees off the view (%s, at most %.0f since the last line, %.0f %% on the view), left wrist %.0f cm from its line"),
			BarrelOffDeg, *GetWeaponKey().ToString(), BarrelWorstDeg, StraightShare * 100.f, OffHandCm);
		BarrelWorstDeg = 0.f;
	}

	// The framing: where the heads and the camera are from the capsule's centre (a head under the frame means a
	// camera too high or pitched up, or a body sunk under the capsule).
	const FVector Centre = Character->GetActorLocation();
	// Head, pelvis and left foot heights, and how far the spine leans from upright (forward, to the right), in
	// degrees, past 90 when bent over: a head that drops with a level pelvis is a bent spine; with the pelvis and
	// the feet on the ground, a crouch; with the feet under the ground, a pose sunk into it.
	const float HalfHeight = Character->GetCapsuleComponent() ? Character->GetCapsuleComponent()->GetScaledCapsuleHalfHeight() : 0.f;
	auto HeadHeight = [&Centre, &Forward, &Right, HalfHeight](const USkeletalMeshComponent* Mesh) -> FString
	{
		static const FName Pelvis(TEXT("pelvis"));
		static const FName Foot(TEXT("foot_l"));
		if (!Mesh || Mesh->GetBoneIndex(Head) == INDEX_NONE)
		{
			return FString(TEXT("-"));
		}
		const FVector HeadAt = Mesh->GetSocketLocation(Head);
		FString Text = FString::Printf(TEXT("%.0f"), (HeadAt - Centre).Z);
		if (Mesh->GetBoneIndex(Pelvis) != INDEX_NONE)
		{
			const FVector PelvisAt = Mesh->GetSocketLocation(Pelvis);
			const FVector Spine = HeadAt - PelvisAt;
			Text += FString::Printf(TEXT(" (pelvis %.0f, lean %.0f fwd %.0f right"), (PelvisAt - Centre).Z,
				FMath::RadiansToDegrees(FMath::Atan2(FVector::DotProduct(Spine, Forward), Spine.Z)),
				FMath::RadiansToDegrees(FMath::Atan2(FVector::DotProduct(Spine, Right), Spine.Z)));
			if (Mesh->GetBoneIndex(Foot) != INDEX_NONE)
			{
				Text += FString::Printf(TEXT(", foot_l %.0f above the ground"), (Mesh->GetSocketLocation(Foot) - Centre).Z + HalfHeight);
			}
			Text += TEXT(")");
		}
		return Text;
	};
	FString CameraText(TEXT("-"));
	if (const APlayerController* PC = GetPlayerController())
	{
		FVector View;
		FRotator ViewRotation;
		PC->GetPlayerViewPoint(View, ViewRotation);
		const FVector Delta = View - Centre;
		CameraText = FString::Printf(TEXT("%.0f up, %.0f behind, %.0f right, pitch %.0f, fov %.0f"), Delta.Z,
			-FVector::DotProduct(Delta, Forward), FVector::DotProduct(Delta, Right), ViewRotation.Pitch,
			PC->PlayerCameraManager ? PC->PlayerCameraManager->GetFOVAngle() : 0.f);
	}
	GTP_TRACE(LogGTPCombat, TEXT("weapon: frame probe: head above the capsule centre: pawn %s, body %s; camera %s"),
		*HeadHeight(Own), *HeadHeight(FindVisibleBody()), *CameraText);
}

void UGTPWeaponComponent::SetAimLoop(bool bOn)
{
	const ACharacter* Character = Cast<ACharacter>(GetOwner());
	UAnimInstance* Anim = Character && Character->GetMesh() ? Character->GetMesh()->GetAnimInstance() : nullptr;
	if (!Anim)
	{
		return;
	}
	if (!bOn)
	{
		if (!AimLoopSlot.IsNone())
		{
			Anim->StopSlotAnimation(0.15f, AimLoopSlot);
			AimLoopSlot = NAME_None;
		}
		return;
	}
	const FGTPWeaponClip* Entry = FindClip(TEXT("_AimLoop"));
	const TObjectPtr<UAnimSequenceBase>* Found = Entry ? LoadedClips.Find(Entry->Name) : nullptr;
	UAnimSequenceBase* Sequence = Found ? WeaponClipSequence(Found->Get()) : nullptr;
	const FName Slot = ClipSlot(Anim, Entry && !Entry->Slot.IsNone() ? Entry->Slot : AnimSlot);
	if (!Sequence || IsDriveBy() || (Sequence->IsValidAdditive() && !Slot.ToString().Contains(TEXT("Additive"))))
	{
		return;
	}
	// Held as long as the aim lasts (a large loop count), stopped by SetAimLoop(false).
	const UAnimMontage* Montage = PlayInSlot(Sequence, Slot, 0.12f, 0.15f, 100000);
	AimLoopSlot = Slot;
	if (bPlayerControlled)
	{
		GTP_TRACE(LogGTPCombat, TEXT("weapon: aim pose %s in slot %s: %s"), *Sequence->GetName(), *Slot.ToString(),
			Montage ? TEXT("playing") : TEXT("not played"));
	}
}
