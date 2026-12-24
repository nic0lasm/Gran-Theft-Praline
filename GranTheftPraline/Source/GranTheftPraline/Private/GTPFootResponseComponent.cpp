#include "GTPFootResponseComponent.h"

#include "GTPCameraModeComponent.h"
#include "GTPCombatMelee.h"
#include "GTPLog.h"
#include "GTPPlayerController.h"
#include "GTPWeapon.h"
#include "Components/SkeletalMeshComponent.h"
#include "GameFramework/Character.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "UObject/UnrealType.h"

DEFINE_LOG_CATEGORY_STATIC(LogGTPFootResponse, Log, All);

UGTPFootResponseComponent::UGTPFootResponseComponent()
{
	PrimaryComponentTick.bCanEverTick = true;
	PrimaryComponentTick.TickGroup = TG_PrePhysics;
	PrimaryComponentTick.bStartWithTickEnabled = false;
}

void UGTPFootResponseComponent::SetPawn(APawn* Pawn)
{
	Unlink();
	Character = Cast<ACharacter>(Pawn);
	const bool bWork = bEnabled && Character.IsValid() && Character->GetCharacterMovement();
	// The Blueprint adds its own update in front of the movement when it begins to play, which may come after this: the
	// order is looked at again on the first frames.
	LinksLeft = bWork ? 5 : 0;
	SetComponentTickEnabled(bWork);
}

void UGTPFootResponseComponent::LinkTicks()
{
	UCharacterMovementComponent* Movement = Character.IsValid() ? Character->GetCharacterMovement() : nullptr;
	if (!Movement)
	{
		return;
	}
	const TArray<FTickPrerequisite> Before = Movement->PrimaryComponentTick.GetPrerequisites();
	for (const FTickPrerequisite& Prerequisite : Before)
	{
		UObject* Object = Prerequisite.PrerequisiteObject.Get();
		if (Object && Prerequisite.PrerequisiteTickFunction && Prerequisite.PrerequisiteTickFunction != &PrimaryComponentTick)
		{
			PrimaryComponentTick.AddPrerequisite(Object, *Prerequisite.PrerequisiteTickFunction);
		}
	}
	Movement->PrimaryComponentTick.AddPrerequisite(this, PrimaryComponentTick);
}

void UGTPFootResponseComponent::Unlink()
{
	if (UCharacterMovementComponent* Movement = Character.IsValid() ? Character->GetCharacterMovement() : nullptr)
	{
		Movement->PrimaryComponentTick.RemovePrerequisite(this, PrimaryComponentTick);
	}
	const TArray<FTickPrerequisite> Mine = PrimaryComponentTick.GetPrerequisites();
	for (const FTickPrerequisite& Prerequisite : Mine)
	{
		UObject* Object = Prerequisite.PrerequisiteObject.Get();
		if (Object && Prerequisite.PrerequisiteTickFunction)
		{
			PrimaryComponentTick.RemovePrerequisite(Object, *Prerequisite.PrerequisiteTickFunction);
		}
	}
	Character.Reset();
}

void UGTPFootResponseComponent::TurnBody(float DeltaTime)
{
	ACharacter* Body = Character.Get();
	void* State = nullptr;
	const FBoolProperty* Strafe = bTurnToMove && Body ? UGTPCameraModeComponent::FindWantsToStrafe(Body, State) : nullptr;
	if (!Strafe)
	{
		return;
	}
	const AGTPPlayerController* PC = Cast<AGTPPlayerController>(GetOwner());
	const UGTPWeaponComponent* Weapon = Body->FindComponentByClass<UGTPWeaponComponent>();
	const UGTPCombatMeleeComponent* Fists = Body->FindComponentByClass<UGTPCombatMeleeComponent>();
	const bool bFaces = GTPFootFeel::FacesView(PC && PC->GetCameraMode() && PC->GetCameraMode()->IsFirstPerson(), Weapon && Weapon->IsAiming(),
		Fists && (Fists->IsBusy() || Fists->IsGuarding()), Weapon ? Weapon->GetSecondsSinceShot() : -1.f);
	if (Strafe->GetPropertyValue_InContainer(State) != bFaces)
	{
		Strafe->SetPropertyValue_InContainer(State, bFaces);
		if (!bTurnTold)
		{
			bTurnTold = true;
			GTP_TRACE(LogGTPFootResponse, TEXT("on foot: the body now %s (the character came with the other way)"), bFaces ? TEXT("faces the view") : TEXT("turns to where it goes"));
		}
	}
	TurnFeet(*Body, Weapon && Weapon->IsAiming(), DeltaTime);
}

void UGTPFootResponseComponent::TurnFeet(ACharacter& Body, bool bAims, float DeltaTime)
{
	// The sample's animation keeps the feet where they are while the body turns on the spot, and turns them with a step of
	// its own from 50 degrees on, but only for somebody who "wants to aim". Nobody told it: the chest followed the view and
	// the hips did not, up to a waist wrung round.
	static const bool bTurnFeet = [] {
		int32 Value = 1;
		FParse::Value(FCommandLine::Get(), TEXT("AimTurn="), Value);
		return Value != 0;
	}();
	void* State = nullptr;
	const FBoolProperty* Aim = bTurnFeet ? UGTPCameraModeComponent::FindInputFlag(&Body, TEXT("WantsToAim"), State) : nullptr;
	if (Aim && Aim->GetPropertyValue_InContainer(State) != bAims)
	{
		Aim->SetPropertyValue_InContainer(State, bAims);
	}

	// Measured all the same: the hips (across the two thighs) against the view, while he aims without walking.
	static const FName ThighLeft(TEXT("thigh_l"));
	static const FName ThighRight(TEXT("thigh_r"));
	const USkeletalMeshComponent* Skin = Body.GetMesh();
	if (bAims && Skin && Body.GetVelocity().SizeSquared2D() < 100.0 && Skin->DoesSocketExist(ThighLeft) && Skin->DoesSocketExist(ThighRight))
	{
		const FVector Across = Skin->GetSocketLocation(ThighRight) - Skin->GetSocketLocation(ThighLeft);
		const FVector Hips = FVector::CrossProduct(Across, FVector::UpVector).GetSafeNormal2D();
		const FVector View = FRotator(0.0, Body.GetControlRotation().Yaw, 0.0).Vector();
		const float Twist = static_cast<float>(FMath::RadiansToDegrees(FMath::Acos(FMath::Clamp(FVector::DotProduct(Hips, View), -1.0, 1.0))));
		AimStillSeconds += DeltaTime;
		AimTwistMost = FMath::Max(AimTwistMost, Twist);
		AimTwistSeconds += Twist > 70.f ? DeltaTime : 0.f;
	}
	else if (!bAims && AimStillSeconds > 0.f)
	{
		if (AimStillSeconds > 1.f && AimTwistsTold < 20)
		{
			++AimTwistsTold;
			GTP_TRACE(LogGTPFootResponse, TEXT("on foot: aimed %.1f s on the spot, hips %.0f degrees off the view at most, %.1f s beyond 70 (feet %s)"), AimStillSeconds, AimTwistMost,
				AimTwistSeconds, Aim ? TEXT("told to turn") : bTurnFeet ? TEXT("NOT told: no WantsToAim") : TEXT("left alone, -AimTurn=0"));
		}
		AimStillSeconds = AimTwistMost = AimTwistSeconds = 0.f;
	}
}

void UGTPFootResponseComponent::TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction)
{
	Super::TickComponent(DeltaTime, TickType, ThisTickFunction);
	UCharacterMovementComponent* Movement = Character.IsValid() ? Character->GetCharacterMovement() : nullptr;
	if (!Movement)
	{
		return;
	}
	if (LinksLeft > 0)
	{
		--LinksLeft;
		LinkTicks();
	}
	TurnBody(DeltaTime);
	if (!Movement->IsMovingOnGround())
	{
		return;
	}
	GTPFootFeel::FSettings Settings;
	Settings.RunAcceleration = RunAcceleration;
	Settings.SprintAcceleration = SprintAcceleration;
	const float Wanted = GTPFootFeel::Acceleration(static_cast<float>(Movement->Velocity.Size2D()), Settings);
	if (!bTold && Movement->GetCurrentAcceleration().SizeSquared() > 1.0)
	{
		bTold = true;
		GTP_TRACE(LogGTPFootResponse, TEXT("on foot: acceleration %.0f -> %.0f cm/s2, ground friction %.1f -> %.1f, top speed %.0f cm/s"), Movement->MaxAcceleration,
			FMath::Max(Movement->MaxAcceleration, Wanted), Movement->GroundFriction, FMath::Max(Movement->GroundFriction, GroundFriction), Movement->GetMaxSpeed());
	}
	Movement->MaxAcceleration = FMath::Max(Movement->MaxAcceleration, Wanted);
	Movement->GroundFriction = FMath::Max(Movement->GroundFriction, GroundFriction);
}

void UGTPFootResponseComponent::EndPlay(const EEndPlayReason::Type EndPlayReason)
{
	Unlink();
	Super::EndPlay(EndPlayReason);
}
