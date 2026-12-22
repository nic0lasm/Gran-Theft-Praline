#include "GTPFootResponseComponent.h"

#include "GTPLog.h"
#include "GameFramework/Character.h"
#include "GameFramework/CharacterMovementComponent.h"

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
