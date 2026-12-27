#include "GTPRagdoll.h"

#include "Animation/AnimInstance.h"
#include "Animation/AnimMontage.h"
#include "Components/CapsuleComponent.h"
#include "CollisionQueryParams.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/GameInstance.h"
#include "Engine/HitResult.h"
#include "Engine/World.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "GameFramework/Character.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/PlayerController.h"
#include "GTPGraphicsProfile.h"
#include "GTPLog.h"
#include "GTPVehicle.h"
#include "TimerManager.h"

DEFINE_LOG_CATEGORY(LogGTPRagdoll);

namespace
{
GTPImpact::ESeverity ToLogic(EGTPImpactSeverity S)
{
	return static_cast<GTPImpact::ESeverity>(static_cast<int32>(S));
}
}

UGTPRagdollComponent::UGTPRagdollComponent()
{
	PrimaryComponentTick.bCanEverTick = true;
	PrimaryComponentTick.bStartWithTickEnabled = false;
	PrimaryComponentTick.TickGroup = TG_PostPhysics;
}

USkeletalMeshComponent* UGTPRagdollComponent::FindMesh() const
{
	if (const ACharacter* Character = Cast<ACharacter>(GetOwner()))
	{
		return Character->GetMesh();
	}
	return GetOwner() ? GetOwner()->FindComponentByClass<USkeletalMeshComponent>() : nullptr;
}

bool UGTPRagdollComponent::BeginRagdoll(FVector LaunchVelocity, EGTPImpactSeverity Severity, float HealthAfterHit, float SpinRadS)
{
	if (bActive || !UGTPRagdollSubsystem::IsEnabled())
	{
		return false;
	}
	// At the wheel: none. A seated body has no collision (AGTPVehicle::AttachToSeat): its parts would fall through the
	// car and the street, the capsule would follow the pelvis, and getting up would stand the driver where his pelvis
	// lay, still attached to the car (gate 86, long take, 75 to 91 s: a head and a shoulder out of the driver's door,
	// riding with the car).
	if (const AActor* SeatedIn = GetOwner() ? GetOwner()->GetAttachParentActor() : nullptr; SeatedIn && SeatedIn->IsA<AGTPVehicle>())
	{
		GTP_TRACE(LogGTPRagdoll, TEXT("ragdoll: %s is seated in %s, no ragdoll at the wheel"), *GetOwner()->GetName(), *SeatedIn->GetName());
		return false;
	}
	Mesh = FindMesh();
	if (!Mesh || !Mesh->GetPhysicsAsset())
	{
		return false;
	}
	// The player always falls: past the cap, Enforce freezes the farthest body, not his.
	const APawn* Falling = Cast<APawn>(GetOwner());
	const bool bPlayer = Falling && Falling->IsPlayerControlled();
	if (const UWorld* World = GetWorld(); World && !bPlayer)
	{
		const UGTPRagdollSubsystem* Subsystem = World->GetSubsystem<UGTPRagdollSubsystem>();
		if (Subsystem && !Subsystem->HasRoom())
		{
			return false;
		}
	}

	if (UGTPRagdollSubsystem::IsLite() && MaxStartDistance > 0.f)
	{
		if (const APlayerController* PC = GetWorld() ? GetWorld()->GetFirstPlayerController() : nullptr)
		{
			FVector Viewer;
			FRotator Rotation;
			PC->GetPlayerViewPoint(Viewer, Rotation);
			if (FVector::Dist(Viewer, GetOwner()->GetActorLocation()) > MaxStartDistance)
			{
				return false;
			}
		}
	}

	State = GTPImpact::StartRagdollState(ToLogic(Severity), HealthAfterHit);
	Timings = UGTPRagdollSubsystem::IsLite() ? GTPImpact::LiteTimings() : GTPImpact::FRagdollTimings();
	bActive = true;
	if (bPoseHeld)
	{
		bPoseHeld = false;
		Mesh->bNoSkeletonUpdate = false;
	}

	// Already lying there, apart from his capsule, and thrown again: what was noted the first time holds.
	if (Mesh->GetAttachParent() || !MeshParent.IsValid())
	{
		MeshParent = Mesh->GetAttachParent();
		MeshParentSocket = Mesh->GetAttachSocketName();
		MeshRelative = Mesh->GetRelativeTransform();
		MeshCollision = Mesh->GetCollisionEnabled();
		MeshProfile = Mesh->GetCollisionProfileName();
	}

	if (ACharacter* Character = Cast<ACharacter>(GetOwner()))
	{
		CapsuleHalfHeight = Character->GetCapsuleComponent()->GetScaledCapsuleHalfHeight();
		Character->GetCharacterMovement()->StopMovementImmediately();
		Character->GetCharacterMovement()->DisableMovement();
		Character->GetCapsuleComponent()->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	}

	int32 Apart = 1;
	FParse::Value(FCommandLine::Get(), TEXT("RagdollApart="), Apart);
	bApart = Apart != 0;
	bStreetKnown = false;
	PutBack = 0;
	const FVector PelvisNow = Mesh->GetSocketLocation(PelvisBone);
	StreetZ = CapsuleHalfHeight > 0.f ? GetOwner()->GetActorLocation().Z - CapsuleHalfHeight : GetOwner()->GetActorLocation().Z;
	bStreetKnown = FindStreet(PelvisNow);
	PelvisOver = LowestPelvis = HighestPelvis = static_cast<float>(PelvisNow.Z - StreetZ);
	if (bApart && MeshParent.IsValid() && Cast<ACharacter>(GetOwner()))
	{
		// A skeletal mesh that simulates stays attached. The capsule follows the pelvis (TickComponent) and took the
		// whole body along with it, which moved the pelvis again: officers knocked down on 24 December went 50 m under
		// the street in 1.7 s. Apart until he gets up (RestoreCharacter attaches it again).
		Mesh->DetachFromComponent(FDetachmentTransformRules::KeepWorldTransform);
	}
	CapsulePut = GetOwner()->GetActorLocation();

	Mesh->SetCollisionEnabled(ECollisionEnabled::QueryAndPhysics);
	Mesh->SetCollisionProfileName(RagdollProfile);
	Mesh->SetAllBodiesSimulatePhysics(true);
	Mesh->SetSimulatePhysics(true);
	if (UGTPRagdollSubsystem::IsLite())
	{
		for (const FName& Bone : LiteKinematicBones)
		{
			Mesh->SetAllBodiesBelowSimulatePhysics(Bone, false, true);
		}
		for (FBodyInstance* Body : Mesh->Bodies)
		{
			if (Body)
			{
				Body->PositionSolverIterationCount = static_cast<uint8>(FMath::Clamp(LiteSolverIterations, 1, 255));
				Body->VelocitySolverIterationCount = 1;
				Body->LinearDamping = LiteDamping;
				Body->AngularDamping = LiteDamping;
				Body->UpdateDampingProperties();
				Body->SleepFamily = ESleepFamily::Sensitive;
			}
		}
	}
	if (bApart)
	{
		// Feet a little in the ground, a hand in a car: pushed out gently, not thrown.
		for (FBodyInstance* Body : Mesh->Bodies)
		{
			if (Body)
			{
				Body->SetMaxDepenetrationVelocity(MaxPushOutCmS);
			}
		}
	}
	Mesh->WakeAllRigidBodies();
	Mesh->AddImpulse(LaunchVelocity, PelvisBone, true);
	if (SpinRadS > 0.f)
	{
		// Spin around the axis perpendicular to the launch, so the body tumbles forward.
		const FVector Axis = FVector::CrossProduct(FVector::UpVector, LaunchVelocity.GetSafeNormal());
		Mesh->SetPhysicsAngularVelocityInRadians(Axis * SpinRadS, false, PelvisBone);
	}

	SetComponentTickEnabled(true);
	if (UWorld* World = GetWorld())
	{
		if (UGTPRagdollSubsystem* Subsystem = World->GetSubsystem<UGTPRagdollSubsystem>())
		{
			Subsystem->Register(this);
		}
	}
	return true;
}

void UGTPRagdollComponent::TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction)
{
	Super::TickComponent(DeltaTime, TickType, ThisTickFunction);
	if (!bActive || !Mesh)
	{
		return;
	}

	if (bApart)
	{
		// Somebody moved the character (an arrest, the way out of a wall): the body goes with him.
		if (const FVector Moved = GetOwner()->GetActorLocation() - CapsulePut; Cast<ACharacter>(GetOwner()) && Moved.SizeSquared() > FMath::Square(100.0))
		{
			Mesh->SetWorldLocation(Mesh->GetComponentLocation() + Moved, false, nullptr, ETeleportType::TeleportPhysics);
			StreetZ += Moved.Z;
		}
		KeepOverStreet(Mesh->GetSocketLocation(PelvisBone));
	}
	const float Speed = Mesh->GetPhysicsLinearVelocity(PelvisBone).Size();
	const FTransform Pelvis = Mesh->GetSocketTransform(PelvisBone);
	const float UpDot = static_cast<float>(FVector::DotProduct(Pelvis.TransformVectorNoScale(PelvisFrontAxis), FVector::UpVector));

	// The capsule follows the body so the camera and the world logic see it.
	if (ACharacter* Character = Cast<ACharacter>(GetOwner()))
	{
		Character->GetCapsuleComponent()->SetWorldLocation(Pelvis.GetLocation() + FVector(0.f, 0.f, CapsuleHalfHeight * 0.3f), false, nullptr,
			bApart ? ETeleportType::None : ETeleportType::TeleportPhysics);
		CapsulePut = Character->GetActorLocation();
	}

	const GTPImpact::EOutcome Outcome = GTPImpact::StepRagdoll(State, Speed, UpDot, DeltaTime, Timings);
	if (Outcome == GTPImpact::EOutcome::StayDown)
	{
		Finish(false);
	}
	else if (Outcome != GTPImpact::EOutcome::Simulating)
	{
		const bool bFaceUp = Outcome == GTPImpact::EOutcome::GetUpFaceUp;
		RestoreCharacter();
		UAnimMontage* Montage = (bFaceUp ? GetUpFaceUp : GetUpFaceDown).LoadSynchronous();
		if (Montage && Mesh->GetAnimInstance())
		{
			Mesh->GetAnimInstance()->Montage_Play(Montage);
		}
		Finish(true);
	}
}

bool UGTPRagdollComponent::FindStreet(const FVector& Pelvis)
{
	const UWorld* World = GetWorld();
	if (!World)
	{
		return false;
	}
	// From just over the last street found: an awning or a balcony over him is not it. Down to 10 m under it: stairs, a quay.
	FHitResult Hit;
	const FVector From(Pelvis.X, Pelvis.Y, StreetZ + 100.0);
	const FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPRagdollStreet), false, GetOwner());
	if (!World->LineTraceSingleByObjectType(Hit, From, From - FVector(0.0, 0.0, 1100.0), FCollisionObjectQueryParams(ECC_WorldStatic), Params) || Hit.bStartPenetrating)
	{
		return false;
	}
	StreetZ = Hit.ImpactPoint.Z;
	return true;
}

bool UGTPRagdollComponent::KeepOverStreet(const FVector& Pelvis)
{
	bStreetKnown = FindStreet(Pelvis) || bStreetKnown;
	PelvisOver = static_cast<float>(Pelvis.Z - StreetZ);
	LowestPelvis = FMath::Min(LowestPelvis, PelvisOver);
	HighestPelvis = FMath::Max(HighestPelvis, PelvisOver);
	if (!bStreetKnown || PelvisOver > -ThroughStreetCm)
	{
		return false;
	}
	// Through the street: the whole body back over it, stopped, high enough for a leg that hangs under the pelvis.
	const float Lift = 60.f - PelvisOver;
	Mesh->SetWorldLocation(Mesh->GetComponentLocation() + FVector(0.0, 0.0, Lift), false, nullptr, ETeleportType::TeleportPhysics);
	Mesh->SetAllPhysicsLinearVelocity(FVector::ZeroVector, false);
	if (++PutBack <= 3)
	{
		GTP_TRACE(LogGTPRagdoll, TEXT("ragdoll: %s went through the street (pelvis %.0f cm under it, %.1f s after the fall began): put back on it"), *GetOwner()->GetName(), -PelvisOver, State.Elapsed);
	}
	PelvisOver += Lift;
	return true;
}

void UGTPRagdollComponent::TellFall(bool bGotUp) const
{
	GTP_TRACE(LogGTPRagdoll, TEXT("ragdoll: %s %s after %.1f s: pelvis %.0f cm over the street%s (lowest %.0f, highest %.0f), put back on it %d time(s)"), *GetOwner()->GetName(),
		bGotUp ? TEXT("gets up") : State.Health <= 0.f ? TEXT("stays down, dead") : TEXT("stays down"), State.Elapsed, PelvisOver,
		bStreetKnown ? TEXT("") : TEXT(" (street not found: over his feet)"), LowestPelvis, HighestPelvis, PutBack);
}

void UGTPRagdollComponent::RestoreCharacter()
{
	if (!Mesh)
	{
		return;
	}
	const FTransform Pelvis = Mesh->GetSocketTransform(PelvisBone);
	Mesh->SetSimulatePhysics(false);
	Mesh->SetCollisionEnabled(MeshCollision);
	Mesh->SetCollisionProfileName(MeshProfile);

	if (ACharacter* Character = Cast<ACharacter>(GetOwner()))
	{
		// Stand where the pelvis lies, facing where the belly or back looked, on the floor below.
		FVector Location = Pelvis.GetLocation();
		FHitResult Floor;
		const FVector Start = Location + FVector(0.f, 0.f, 50.f);
		if (GetWorld()->LineTraceSingleByChannel(Floor, Start, Start - FVector(0.f, 0.f, 400.f), ECC_Visibility))
		{
			Location.Z = Floor.ImpactPoint.Z + CapsuleHalfHeight;
		}
		if (bApart && bStreetKnown)
		{
			Location.Z = FMath::Max(Location.Z, StreetZ + CapsuleHalfHeight);
		}
		const FVector Forward = Pelvis.TransformVectorNoScale(PelvisFrontAxis).GetSafeNormal2D();
		const FRotator Yaw(0.f, Forward.IsNearlyZero() ? Character->GetActorRotation().Yaw : Forward.Rotation().Yaw, 0.f);
		Character->GetCapsuleComponent()->SetCollisionEnabled(ECollisionEnabled::QueryAndPhysics);
		Character->SetActorLocationAndRotation(Location, Yaw, false, nullptr, ETeleportType::TeleportPhysics);
		if (MeshParent.IsValid())
		{
			Mesh->AttachToComponent(MeshParent.Get(), FAttachmentTransformRules::KeepWorldTransform, MeshParentSocket);
			Mesh->SetRelativeTransform(MeshRelative, false, nullptr, ETeleportType::TeleportPhysics);
		}
		Character->GetCharacterMovement()->SetMovementMode(MOVE_Walking);
	}
}

void UGTPRagdollComponent::StandUp()
{
	if (bActive && State.Health > 0.f)
	{
		RestoreCharacter();
		Finish(true);
	}
}

void UGTPRagdollComponent::Freeze()
{
	if (bActive)
	{
		Finish(false);
	}
}

void UGTPRagdollComponent::Finish(bool bGotUp)
{
	if (!bActive)
	{
		return;
	}
	bActive = false;
	SetComponentTickEnabled(false);
	if (bApart)
	{
		TellFall(bGotUp);
	}
	if (!bGotUp && Mesh)
	{
		// Keep the pose; no more simulation cost. Without physics the animation takes the bones back on the next frame,
		// and the dead stood up again: the skeleton is left as it lies. Characters only: the people of the street come
		// back from a pool with the same body.
		if (State.Health <= 0.f && Cast<ACharacter>(GetOwner()))
		{
			bPoseHeld = true;
			Mesh->bNoSkeletonUpdate = true;
		}
		Mesh->SetSimulatePhysics(false);
		const APawn* OwnerPawn = Cast<APawn>(GetOwner());
		if (UGTPRagdollSubsystem::IsLite() && HideFrozenAfter > 0.f && !(OwnerPawn && OwnerPawn->IsPlayerControlled()) && GetWorld())
		{
			TWeakObjectPtr<USkeletalMeshComponent> Weak = Mesh;
			GetWorld()->GetTimerManager().SetTimer(HideTimer, FTimerDelegate::CreateLambda([Weak]() {
				if (Weak.IsValid())
				{
					Weak->SetVisibility(false, true);
				}
			}), HideFrozenAfter, false);
		}
	}
	if (UWorld* World = GetWorld())
	{
		if (UGTPRagdollSubsystem* Subsystem = World->GetSubsystem<UGTPRagdollSubsystem>())
		{
			Subsystem->Unregister(this);
		}
	}
	OnRagdollEnded.Broadcast(this, bGotUp);
}

void UGTPRagdollComponent::EndPlay(const EEndPlayReason::Type EndPlayReason)
{
	if (bActive)
	{
		bActive = false;
		if (UWorld* World = GetWorld())
		{
			if (UGTPRagdollSubsystem* Subsystem = World->GetSubsystem<UGTPRagdollSubsystem>())
			{
				Subsystem->Unregister(this);
			}
		}
	}
	Super::EndPlay(EndPlayReason);
}

// ---------------------------------------------------------------- subsystem

void UGTPRagdollSubsystem::OnWorldBeginPlay(UWorld& InWorld)
{
	Super::OnWorldBeginPlay(InWorld);
	GTP_TRACE(LogGTPRagdoll, TEXT("ragdoll: %s%s (cap %d)"), IsEnabled() ? TEXT("on") : TEXT("off"), IsLite() ? TEXT(" lite") : TEXT(""), ChooseCap());
	InWorld.GetTimerManager().SetTimer(EnforceTimer, this, &UGTPRagdollSubsystem::Enforce, 0.5f, true);
}

void UGTPRagdollSubsystem::Deinitialize()
{
	if (UWorld* World = GetWorld())
	{
		World->GetTimerManager().ClearTimer(EnforceTimer);
	}
	Active.Reset();
	Super::Deinitialize();
}

void UGTPRagdollSubsystem::Register(UGTPRagdollComponent* Ragdoll)
{
	Active.AddUnique(Ragdoll);
}

bool UGTPRagdollSubsystem::IsEnabled()
{
	int32 Value = 1;
	FParse::Value(FCommandLine::Get(), TEXT("-Ragdoll="), Value);
	return Value != 0;
}

bool UGTPRagdollSubsystem::IsLite()
{
	int32 Value = 0;
	FParse::Value(FCommandLine::Get(), TEXT("-RagdollLite="), Value);
	return Value != 0;
}

bool UGTPRagdollSubsystem::HasRoom() const
{
	int32 Running = 0;
	for (const TWeakObjectPtr<UGTPRagdollComponent>& P : Active)
	{
		Running += P.IsValid() ? 1 : 0;
	}
	for (const TWeakObjectPtr<AActor>& A : External)
	{
		Running += A.IsValid() ? 1 : 0;
	}
	return Running < ChooseCap();
}

bool UGTPRagdollSubsystem::TryClaimExternal(AActor* Body)
{
	if (!IsEnabled() || !Body)
	{
		return false;
	}
	External.RemoveAll([](const TWeakObjectPtr<AActor>& A) { return !A.IsValid(); });
	if (External.Contains(Body))
	{
		return true;
	}
	if (!HasRoom())
	{
		return false;
	}
	External.Add(Body);
	return true;
}

void UGTPRagdollSubsystem::ReleaseExternal(AActor* Body)
{
	External.Remove(Body);
}

void UGTPRagdollSubsystem::Unregister(UGTPRagdollComponent* Ragdoll)
{
	Active.Remove(Ragdoll);
}

int32 UGTPRagdollSubsystem::ChooseCap() const
{
	int32 Override = 0;
	if (FParse::Value(FCommandLine::Get(), TEXT("-MaxRagdolls="), Override))
	{
		return FMath::Max(0, Override);
	}
	const bool bLite = IsLite();
	FString Profile = TEXT("m1");
	if (const UGameInstance* GI = GetWorld()->GetGameInstance())
	{
		if (const UGTPGraphicsProfile* Gfx = GI->GetSubsystem<UGTPGraphicsProfile>())
		{
			Profile = Gfx->GetActiveProfile();
		}
	}
	if (Profile == TEXT("ultra"))
	{
		return bLite ? MaxRagdollsLiteOther : MaxRagdollsUltra;
	}
	if (bLite)
	{
		return Profile == TEXT("fidelity") ? MaxRagdollsLiteOther : MaxRagdollsLiteM1;
	}
	return Profile == TEXT("fidelity") ? MaxRagdollsFidelity : MaxRagdollsM1;
}

void UGTPRagdollSubsystem::Enforce()
{
	Active.RemoveAll([](const TWeakObjectPtr<UGTPRagdollComponent>& P) { return !P.IsValid(); });
	const int32 Cap = ChooseCap();
	if (Active.Num() <= Cap)
	{
		return;
	}
	FVector Viewer = FVector::ZeroVector;
	if (const APlayerController* PC = GetWorld()->GetFirstPlayerController())
	{
		FRotator Rotation;
		PC->GetPlayerViewPoint(Viewer, Rotation);
	}
	std::vector<GTPImpact::FRagdollEntry> Entries;
	for (const TWeakObjectPtr<UGTPRagdollComponent>& P : Active)
	{
		Entries.push_back({static_cast<float>(FVector::Dist(Viewer, P->GetOwner()->GetActorLocation())), P->GetAge()});
	}
	TArray<TWeakObjectPtr<UGTPRagdollComponent>> ToFreeze;
	for (int32 Index : GTPImpact::ChooseToFreeze(Entries, Cap))
	{
		ToFreeze.Add(Active[Index]);
	}
	for (const TWeakObjectPtr<UGTPRagdollComponent>& P : ToFreeze)
	{
		if (P.IsValid())
		{
			P->Freeze();
		}
	}
}
