#include "GTPVaultComponent.h"

#include "GTPCombatMelee.h"
#include "GTPLog.h"
#include "GTPRagdoll.h"
#include "GTPVehicle.h"
#include "GTPWeapon.h"
#include "Animation/AnimInstance.h"
#include "Animation/AnimMontage.h"
#include "CollisionQueryParams.h"
#include "CollisionShape.h"
#include "Components/CapsuleComponent.h"
#include "Components/PrimitiveComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/HitResult.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "GameFramework/Character.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "MotionWarpingComponent.h"

DEFINE_LOG_CATEGORY_STATIC(LogGTPVault, Log, All);

namespace
{
	/** Felt from this far over his feet, with a ball this big: the slats of a bench are no gap. */
	constexpr double VaultFeelFromCm = 185.0;
	constexpr double VaultFeelToCm = 20.0;
	constexpr float VaultFeelBallCm = 5.f;
	/** What he meets is looked for with this much of his body, its foot higher than a step. */
	constexpr float VaultLookRadius = 18.f;
	constexpr float VaultLookHalf = 40.f;
	constexpr double VaultLookMiddleCm = 91.0;
	/** Bent over the top he takes this much room. */
	constexpr float VaultBentRadius = 22.f;
	constexpr float VaultBentHalf = 45.f;
	constexpr double VaultSideCm = 22.0;
	/** Whatever happens, he is his own master again after this long. */
	constexpr float VaultLongestSeconds = 3.5f;

	const FName VaultFrontLedge(TEXT("FrontLedge"));
	const FName VaultBackLedge(TEXT("BackLedge"));
	const FName VaultBackFloor(TEXT("BackFloor"));

	bool VaultIsOn()
	{
		static const bool bOn = [] {
			int32 Value = 1;
			FParse::Value(FCommandLine::Get(), TEXT("Vault="), Value);
			return Value != 0;
		}();
		return bOn;
	}

	/** Nobody climbs a passer-by, a car, or a thing that rolls. */
	bool VaultIsThing(const FHitResult& Hit)
	{
		const UPrimitiveComponent* Body = Hit.GetComponent();
		const AActor* Owner = Hit.GetActor();
		return Body && !Body->IsSimulatingPhysics() && !(Owner && (Owner->IsA<APawn>() || Owner->IsA<AGTPVehicle>() || Owner->GetVelocity().SizeSquared() > 25.0));
	}

	FString VaultName(const UPrimitiveComponent* Body)
	{
		const UStaticMeshComponent* Mesh = Cast<UStaticMeshComponent>(Body);
		return Mesh && Mesh->GetStaticMesh() ? Mesh->GetStaticMesh()->GetName() : Body ? Body->GetName() : FString(TEXT("something"));
	}

	FString VaultPath(const GTPVault::FClip& Clip, bool bLeft)
	{
		const FString Name(UTF8_TO_TCHAR(Clip.Name));
		const FString Full = FString::Printf(TEXT("AM_M_Neutral_Traversal_%s_%s"), *Name, bLeft ? TEXT("Lfoot") : TEXT("Rfoot"));
		return FString::Printf(TEXT("/Game/Characters/UEFN_Mannequin/Animations/Traversal/%s/%s.%s"), Name.StartsWith(TEXT("Hurdle")) ? TEXT("Hurdle") : TEXT("Mantle"), *Full, *Full);
	}
}

UGTPVaultComponent::UGTPVaultComponent()
{
	PrimaryComponentTick.bCanEverTick = true;
	PrimaryComponentTick.TickGroup = TG_PrePhysics;
	PrimaryComponentTick.bStartWithTickEnabled = false;
}

void UGTPVaultComponent::SetPawn(APawn* Pawn)
{
	Finish(false);
	Character = Cast<ACharacter>(Pawn);
	if (!VaultIsOn() || !Character.IsValid() || Clips.Num() > 0)
	{
		return;
	}
	int32 Missing = 0;
	for (const GTPVault::FClip* Clip : {&GTPVault::OverRun, &GTPVault::OverWalk, &GTPVault::OverStand, &GTPVault::OnRun, &GTPVault::OnWalk, &GTPVault::OnStand})
	{
		for (const bool bLeft : {true, false})
		{
			UAnimMontage* Loaded = LoadObject<UAnimMontage>(nullptr, *VaultPath(*Clip, bLeft));
			Missing += Loaded ? 0 : 1;
			if (Loaded)
			{
				Clips.Add(Loaded);
			}
		}
	}
	GTP_TRACE(LogGTPVault, TEXT("vault: the jump key takes him over what is %.0f to %.0f cm high, or up on it: %d clips%s, motion warping %s (-Vault=0: only jumps)"), Settings.LeastCm,
		Settings.MostCm, Clips.Num(), Missing > 0 ? *FString::Printf(TEXT(", %d MISSING"), Missing) : TEXT(""), Character->FindComponentByClass<UMotionWarpingComponent>() ? TEXT("there") : TEXT("MISSING"));
}

void UGTPVaultComponent::EndPlay(const EEndPlayReason::Type EndPlayReason)
{
	Finish(false);
	Super::EndPlay(EndPlayReason);
}

bool UGTPVaultComponent::MayGo(const ACharacter& Body) const
{
	const UCharacterMovementComponent* Movement = Body.GetCharacterMovement();
	const UGTPWeaponComponent* Weapon = Body.FindComponentByClass<UGTPWeaponComponent>();
	const UGTPCombatMeleeComponent* Fists = Body.FindComponentByClass<UGTPCombatMeleeComponent>();
	const UGTPRagdollComponent* Ragdoll = Body.FindComponentByClass<UGTPRagdollComponent>();
	return Movement && Movement->IsMovingOnGround() && !Movement->HasAnimRootMotion() && !Body.bIsCrouched && Body.GetActorEnableCollision() && !Body.GetAttachParentActor()
		// While he aims or fights the same key dodges.
		&& !(Weapon && Weapon->IsAiming()) && !(Fists && (Fists->IsBusy() || Fists->IsGuarding())) && !(Ragdoll && Ragdoll->IsRagdoll());
}

bool UGTPVaultComponent::IsFree(const ACharacter& Body, const FVector& Feet, float ThinnerCm) const
{
	const UWorld* World = GetWorld();
	const UCapsuleComponent* Capsule = Body.GetCapsuleComponent();
	if (!World || !Capsule)
	{
		return false;
	}
	const float HalfHeight = Capsule->GetScaledCapsuleHalfHeight();
	const FCollisionShape Shape = FCollisionShape::MakeCapsule(FMath::Max(5.f, Capsule->GetScaledCapsuleRadius() - ThinnerCm), HalfHeight);
	const FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPVaultRoom), false, &Body);
	const FCollisionResponseParams Responses(Capsule->GetCollisionResponseToChannels());
	return !World->OverlapBlockingTestByChannel(Feet + FVector(0.0, 0.0, HalfHeight + 5.0), FQuat::Identity, Capsule->GetCollisionObjectType(), Shape, Params, Responses);
}

UGTPVaultComponent::FPlan UGTPVaultComponent::Look(const ACharacter& Body, const FVector& Way, float SpeedCmS) const
{
	using namespace GTPVault;
	FPlan Plan;
	const UWorld* World = GetWorld();
	const UCapsuleComponent* Capsule = Body.GetCapsuleComponent();
	const UCharacterMovementComponent* Movement = Body.GetCharacterMovement();
	if (!World || !Capsule || !Movement)
	{
		return Plan;
	}
	const ECollisionChannel Channel = Capsule->GetCollisionObjectType();
	const FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPVaultLook), false, &Body);
	const FCollisionResponseParams Responses(Capsule->GetCollisionResponseToChannels());
	const FVector Here = Body.GetActorLocation();
	const FVector Feet = Here - FVector(0.0, 0.0, Capsule->GetScaledCapsuleHalfHeight());

	// What stands in his way.
	const FVector Chest = Feet + FVector(0.0, 0.0, VaultLookMiddleCm);
	FHitResult Front;
	if (!World->SweepSingleByChannel(Front, Chest, Chest + Way * LookCm(SpeedCmS, Settings), FQuat::Identity, Channel, FCollisionShape::MakeCapsule(VaultLookRadius, VaultLookHalf), Params, Responses)
		|| Front.bStartPenetrating || !VaultIsThing(Front))
	{
		return Plan;
	}
	const FVector Into = -Front.Normal.GetSafeNormal2D();
	if (Into.IsNearlyZero() || FVector::DotProduct(Into, Way) < FMath::Cos(FMath::DegreesToRadians(Settings.SquareDeg)))
	{
		return Plan;
	}
	Plan.Into = Into;
	Plan.Things.AddUnique(Front.GetComponent());

	// Its top, felt from above.
	const FCollisionShape Ball = FCollisionShape::MakeSphere(VaultFeelBallCm);
	const FVector Face(Front.ImpactPoint.X, Front.ImpactPoint.Y, Feet.Z);
	bool bAlive = false;
	const auto Feel = [&](const FVector& At) -> float {
		FHitResult Hit;
		if (!World->SweepSingleByChannel(Hit, At + FVector(0.0, 0.0, VaultFeelFromCm), At + FVector(0.0, 0.0, VaultFeelToCm), FQuat::Identity, Channel, Ball, Params, Responses))
		{
			return Nothing;
		}
		if (Hit.bStartPenetrating)
		{
			return TooHigh;
		}
		const float HeightCm = static_cast<float>(Hit.ImpactPoint.Z - Feet.Z);
		if (HeightCm >= Settings.LeastCm)
		{
			bAlive = bAlive || !VaultIsThing(Hit);
			Plan.Things.AddUnique(Hit.GetComponent());
		}
		return HeightCm;
	};
	float Heights[Feels];
	for (int32 Index = 0; Index < Feels; ++Index)
	{
		Heights[Index] = Feel(Face + Into * FeelAt(Index));
	}
	if (bAlive)
	{
		return Plan;
	}
	const FVector Right(Into.Y, -Into.X, 0.0);
	const auto TakeEdge = [&](const FTop& Top) {
		Plan.Top = Top;
		Plan.Edge = Face + Into * Top.EdgeCm + FVector(0.0, 0.0, Top.HeightCm);
		Plan.GapCm = static_cast<float>(FVector::DotProduct(Plan.Edge - Here, Into));
		const FVector Hand = Face + Into * HandCm(Top);
		return IsWide(Feel(Hand - Right * VaultSideCm), Feel(Hand + Right * VaultSideCm), Top);
	};
	const auto IsOpen = [&](const FVector& To) {
		FHitResult Hit;
		const double Z = Plan.Edge.Z + VaultBentHalf + 8.0;
		return !World->SweepSingleByChannel(Hit, FVector(Here.X, Here.Y, Z), FVector(To.X, To.Y, Z), FQuat::Identity, Channel, FCollisionShape::MakeCapsule(VaultBentRadius, VaultBentHalf), Params, Responses);
	};

	const FTop Over = TopToGoOver(Heights, Settings);
	if (Over.bGood && TakeEdge(Over))
	{
		const FClip& Clip = ClipFor(EDoes::Over, SpeedCmS, Plan.GapCm, Settings);
		for (const float Cm : {LandCm(Clip, Over, Settings), NearestLandCm(Over, Settings)})
		{
			const FVector There = Plan.Edge + Into * Cm;
			FHitResult Floor;
			if (!IsOpen(There)
				|| !World->SweepSingleByChannel(Floor, There + FVector(0.0, 0.0, 10.0), There - FVector(0.0, 0.0, Settings.BackUnderTopCm + 20.0), FQuat::Identity, Channel, FCollisionShape::MakeSphere(20.f), Params, Responses)
				|| Floor.bStartPenetrating || Floor.ImpactNormal.Z < Movement->GetWalkableFloorZ() || !IsGroundGood(static_cast<float>(Floor.ImpactPoint.Z - Feet.Z), Over, Settings))
			{
				continue;
			}
			const FVector Land(There.X, There.Y, Floor.ImpactPoint.Z);
			if (IsFree(Body, Land))
			{
				Plan.Does = EDoes::Over;
				Plan.Land = Land;
				return Plan;
			}
		}
	}
	const FTop Up = TopToGetOn(Heights, Settings);
	if (Up.bGood && TakeEdge(Up))
	{
		const FVector Land = Plan.Edge + Into * Up.DepthCm;
		if (IsOpen(Land) && IsFree(Body, Land))
		{
			Plan.Does = EDoes::On;
			Plan.Land = Land;
		}
	}
	return Plan;
}

UAnimMontage* UGTPVaultComponent::FindClip(const ACharacter& Body, const GTPVault::FClip& Clip, const FVector& Into) const
{
	static const FName FootLeft(TEXT("foot_l"));
	static const FName FootRight(TEXT("foot_r"));
	const USkeletalMeshComponent* Skin = Body.GetMesh();
	const bool bLeft = Skin && FVector::DotProduct(Skin->GetSocketLocation(FootLeft) - Skin->GetSocketLocation(FootRight), Into) >= 0.0;
	UAnimMontage* Other = nullptr;
	const FString Start = FString::Printf(TEXT("AM_M_Neutral_Traversal_%s_"), UTF8_TO_TCHAR(Clip.Name));
	for (UAnimMontage* Each : Clips)
	{
		// "…_run_F_" is also how "…_run_F_V2_" begins; only the whole name counts.
		const FString Name = Each ? Each->GetName() : FString();
		if (Name == Start + (bLeft ? TEXT("Lfoot") : TEXT("Rfoot")))
		{
			return Each;
		}
		Other = Name == Start + (bLeft ? TEXT("Rfoot") : TEXT("Lfoot")) ? Each : Other;
	}
	return Other;
}

bool UGTPVaultComponent::TryStart()
{
	ACharacter* Body = Character.Get();
	if (!VaultIsOn() || !Body || IsGoing() || !MayGo(*Body))
	{
		return false;
	}
	const FVector Asked = Body->GetLastMovementInputVector().GetSafeNormal2D();
	const FVector Way = Asked.IsNearlyZero() ? Body->GetActorForwardVector().GetSafeNormal2D() : Asked;
	const float Speed = static_cast<float>(Body->GetVelocity().Size2D());
	if (Way.IsNearlyZero())
	{
		return false;
	}
	FPlan Plan = Look(*Body, Way, Speed);
	if (Plan.Does == GTPVault::EDoes::Jump)
	{
		return false;
	}
	const GTPVault::FClip& Clip = GTPVault::ClipFor(Plan.Does, Speed, Plan.GapCm, Settings);
	UMotionWarpingComponent* Warping = Body->FindComponentByClass<UMotionWarpingComponent>();
	UAnimInstance* Anim = Body->GetMesh() ? Body->GetMesh()->GetAnimInstance() : nullptr;
	UAnimMontage* Montage = FindClip(*Body, Clip, Plan.Into);
	if (!Warping || !Anim || !Montage)
	{
		return false;
	}
	const FRotator Facing = Plan.Into.Rotation();
	const FVector Up(0.0, 0.0, 0.5);
	Warping->AddOrUpdateWarpTargetFromLocationAndRotation(VaultFrontLedge, Plan.Edge + Up, Facing);
	if (Plan.Does == GTPVault::EDoes::Over)
	{
		Warping->AddOrUpdateWarpTargetFromLocationAndRotation(VaultBackLedge, Plan.Edge + Plan.Into * Plan.Top.DepthCm + Up, Facing);
		Warping->AddOrUpdateWarpTargetFromLocationAndRotation(VaultBackFloor, Plan.Land, Facing);
	}
	const float From = GTPVault::StartSeconds(Clip, Plan.GapCm);
	if (Anim->Montage_Play(Montage, 1.f, EMontagePlayReturnType::MontageLength, From) <= 0.f)
	{
		Warping->RemoveWarpTarget(VaultFrontLedge);
		Warping->RemoveWarpTarget(VaultBackLedge);
		Warping->RemoveWarpTarget(VaultBackFloor);
		return false;
	}
	Doing = Plan.Does;
	Playing = Montage;
	Through = Plan.Things;
	UCapsuleComponent* Capsule = Body->GetCapsuleComponent();
	for (const TWeakObjectPtr<UPrimitiveComponent>& Thing : Through)
	{
		Capsule->IgnoreComponentWhenMoving(Thing.Get(), true);
	}
	CameFrom = Body->GetActorLocation();
	GoesTo = Plan.Land + FVector(0.0, 0.0, Capsule->GetScaledCapsuleHalfHeight() + 3.0);
	GoneSeconds = 0.f;
	++Times;
	// Carried by the clip, and by nothing else; the jump of the same key finds him off the ground and does nothing.
	Body->GetCharacterMovement()->SetMovementMode(MOVE_Flying);
	SetComponentTickEnabled(true);
	GTP_TRACE(LogGTPVault, TEXT("vault: %s %s, top %.0f cm, %.0f deep, hand in %.0f cm, at %.0f cm/s: %s from %.2f s, down %.0f cm behind the edge, %.0f over his feet, at %s"),
		Doing == GTPVault::EDoes::Over ? TEXT("over") : TEXT("up on"), *VaultName(Through[0].Get()), Plan.Top.HeightCm, Plan.Top.DepthCm, Plan.GapCm, Speed, *Montage->GetName(), From,
		FVector::Dist2D(Plan.Land, Plan.Edge), Plan.Land.Z - CameFrom.Z + Capsule->GetScaledCapsuleHalfHeight(), *CameFrom.ToCompactString());
	return true;
}

void UGTPVaultComponent::TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction)
{
	Super::TickComponent(DeltaTime, TickType, ThisTickFunction);
	ACharacter* Body = Character.Get();
	const UCharacterMovementComponent* Movement = Body ? Body->GetCharacterMovement() : nullptr;
	if (!IsGoing() || !Movement)
	{
		Finish(false);
		return;
	}
	GoneSeconds += DeltaTime;
	// The key is still held when he lands: it must not make him jump there.
	Body->StopJumping();
	if (Movement->MovementMode != MOVE_Flying || Body->GetAttachParentActor())
	{
		Finish(false);
		return;
	}
	const UAnimInstance* Anim = Body->GetMesh() ? Body->GetMesh()->GetAnimInstance() : nullptr;
	// The clip lets go of him by itself, from the moment he can run on.
	if (!Anim || !Playing.IsValid() || !Anim->Montage_IsActive(Playing.Get()) || GoneSeconds > VaultLongestSeconds)
	{
		Finish(true);
	}
}

void UGTPVaultComponent::Finish(bool bHis)
{
	SetComponentTickEnabled(false);
	const GTPVault::EDoes Did = Doing;
	Doing = GTPVault::EDoes::Jump;
	ACharacter* Body = Character.Get();
	if (Did == GTPVault::EDoes::Jump || !Body)
	{
		Through.Reset();
		return;
	}
	if (UMotionWarpingComponent* Warping = Body->FindComponentByClass<UMotionWarpingComponent>())
	{
		Warping->RemoveWarpTarget(VaultFrontLedge);
		Warping->RemoveWarpTarget(VaultBackLedge);
		Warping->RemoveWarpTarget(VaultBackFloor);
	}
	UCapsuleComponent* Capsule = Body->GetCapsuleComponent();
	for (const TWeakObjectPtr<UPrimitiveComponent>& Thing : Through)
	{
		if (Thing.IsValid())
		{
			Capsule->IgnoreComponentWhenMoving(Thing.Get(), false);
		}
	}
	Through.Reset();
	if (!bHis)
	{
		if (Body->GetCharacterMovement()->MovementMode == MOVE_Flying)
		{
			Body->GetCharacterMovement()->SetMovementMode(MOVE_Walking);
		}
		GTP_TRACE(LogGTPVault, TEXT("vault: taken from him after %.2f s"), GoneSeconds);
		return;
	}
	UAnimInstance* Anim = Body->GetMesh() ? Body->GetMesh()->GetAnimInstance() : nullptr;
	if (Anim && Playing.IsValid() && Anim->Montage_IsActive(Playing.Get()))
	{
		Anim->Montage_Stop(0.2f, Playing.Get());
	}
	// Cut short on the way (a blow, somebody behind the barrier): never left inside what he was going over.
	const FVector Half(0.0, 0.0, Capsule->GetScaledCapsuleHalfHeight());
	const TCHAR* End = TEXT("by himself");
	if (!IsFree(*Body, Body->GetActorLocation() - Half, 8.f))
	{
		const bool bThere = IsFree(*Body, GoesTo - Half);
		End = bThere ? TEXT("PUT where he was to land") : TEXT("PUT BACK where he came from");
		Body->SetActorLocation(bThere ? GoesTo : CameFrom, false, nullptr, ETeleportType::TeleportPhysics);
	}
	Body->GetCharacterMovement()->SetMovementMode(MOVE_Walking);
	GTP_TRACE(LogGTPVault, TEXT("vault: done after %.2f s, %s, %.0f cm from where he was to land, %.0f cm/s"), GoneSeconds, End, FVector::Dist2D(Body->GetActorLocation(), GoesTo),
		Body->GetVelocity().Size2D());
}
