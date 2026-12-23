#include "GTPShutIn.h"

#include "Components/CapsuleComponent.h"
#include "Components/PrimitiveComponent.h"
#include "CollisionQueryParams.h"
#include "CollisionShape.h"
#include "Engine/HitResult.h"
#include "Engine/OverlapResult.h"
#include "Engine/World.h"
#include "GameFramework/Character.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/PlayerController.h"
#include "GTPLog.h"
#include "GTPParkedCars.h"
#include "GTPTraffic.h"
#include "GTPVehicle.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"

DEFINE_LOG_CATEGORY_STATIC(LogGTPShutIn, Log, All);

namespace
{
	/** How far each way must be free (cm), and how many ways are tried: a way out may lie between two of eight. */
	constexpr double ShutInWayCm = 80.0;
	constexpr int32 ShutInWays = 16;
	/** A car faster than this (cm/s) is passing, it does not shut anybody in. */
	constexpr double ShutInStandingSpeed = 100.0;
	/** A car he is being let through stands still this long (s). */
	constexpr float ShutInHoldSeconds = 3.f;
}

bool UGTPShutInGuard::ShouldCreateSubsystem(UObject* Outer) const
{
	int32 Value = 1;
	FParse::Value(FCommandLine::Get(), TEXT("ShutInGuard="), Value);
	const UWorld* World = Cast<UWorld>(Outer);
	return Value != 0 && World && World->IsGameWorld() && Super::ShouldCreateSubsystem(Outer);
}

TStatId UGTPShutInGuard::GetStatId() const
{
	RETURN_QUICK_DECLARE_CYCLE_STAT(UGTPShutInGuard, STATGROUP_Tickables);
}

void UGTPShutInGuard::Tick(float DeltaTime)
{
	Super::Tick(DeltaTime);
	const UWorld* World = GetWorld();
	const APlayerController* PC = World ? World->GetFirstPlayerController() : nullptr;
	const ACharacter* Character = PC ? Cast<ACharacter>(PC->GetPawn()) : nullptr;
	OpenLeft -= DeltaTime;
	if (Opened.Num() > 0 && OpenLeft <= 0.f)
	{
		CloseBehind(Character);
	}
	const UCharacterMovementComponent* Movement = Character ? Character->GetCharacterMovement() : nullptr;
	if (!Movement || !Character->GetActorEnableCollision() || Character->GetAttachParentActor())
	{
		State = GTPShutIn::FState();
		return;
	}
	const FVector Here = Character->GetActorLocation();
	const bool bPushing = Movement->GetCurrentAcceleration().Size2D() > 10.0;
	if (!GTPShutIn::Step(State, static_cast<float>(Here.X), static_cast<float>(Here.Y), bPushing, DeltaTime, Settings))
	{
		return;
	}
	TArray<UPrimitiveComponent*> Cars;
	const bool bShut = LookRound(*Character, Cars);
	switch (GTPShutIn::Answer(State, bShut && Cars.Num() > 0, Settings))
	{
	case GTPShutIn::EAction::AskForRoom:
		AskForRoom(*Character, Cars);
		break;
	case GTPShutIn::EAction::Open:
		Open(*Character, Cars);
		break;
	default:
		break;
	}
}

bool UGTPShutInGuard::LookRound(const ACharacter& Character, TArray<UPrimitiveComponent*>& OutCars) const
{
	const UCapsuleComponent* Capsule = Character.GetCapsuleComponent();
	const float StepUp = Character.GetCharacterMovement()->MaxStepHeight;
	const float Radius = Capsule->GetScaledCapsuleRadius();
	// His own shape without what he steps over.
	const FCollisionShape Shape = FCollisionShape::MakeCapsule(Radius, FMath::Max(Radius, Capsule->GetScaledCapsuleHalfHeight() - StepUp * 0.5f));
	const FVector Start = Character.GetActorLocation() + FVector(0.0, 0.0, StepUp * 0.5f + 2.f);
	const FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPShutIn), false, &Character);
	const FCollisionResponseParams Responses(Capsule->GetCollisionResponseToChannels());
	for (int32 Index = 0; Index < ShutInWays; ++Index)
	{
		const FVector Direction = FRotator(0.0, 360.0 * Index / ShutInWays, 0.0).Vector();
		FHitResult Hit;
		if (!GetWorld()->SweepSingleByChannel(Hit, Start, Start + Direction * ShutInWayCm, FQuat::Identity, Capsule->GetCollisionObjectType(), Shape, Params, Responses))
		{
			return false;
		}
		UPrimitiveComponent* Body = Hit.GetComponent();
		const AActor* Thing = Hit.GetActor();
		if (Body && Thing && (Thing->IsA<AGTPVehicle>() || Thing->IsA<AGTPParkedCars>()) && Thing->GetVelocity().Size2D() < ShutInStandingSpeed)
		{
			OutCars.AddUnique(Body);
		}
	}
	return true;
}

void UGTPShutInGuard::AskForRoom(const ACharacter& Character, const TArray<UPrimitiveComponent*>& Cars)
{
	FString Told;
	for (const UPrimitiveComponent* Body : Cars)
	{
		const AActor* Car = Body->GetOwner();
		UGTPAIDriverComponent* Driver = Car ? Car->FindComponentByClass<UGTPAIDriverComponent>() : nullptr;
		Told += FString::Printf(TEXT(" %s (%s)"), *GetNameSafe(Car), Driver && Driver->MakeRoom(Character.GetActorLocation()) ? TEXT("makes room") : TEXT("stays"));
	}
	GTP_TRACE(LogGTPShutIn, TEXT("shut in: no way out at %.0f %.0f, %d car(s) standing against him:%s"), Character.GetActorLocation().X, Character.GetActorLocation().Y,
		Cars.Num(), *Told);
}

void UGTPShutInGuard::Open(const ACharacter& Character, const TArray<UPrimitiveComponent*>& Cars)
{
	++TimesOpened;
	OpenLeft = 1.f;
	FString Told;
	for (const UPrimitiveComponent* Seen : Cars)
	{
		const AActor* Car = Seen->GetOwner();
		if (!Car)
		{
			continue;
		}
		if (UGTPAIDriverComponent* Driver = Car->FindComponentByClass<UGTPAIDriverComponent>())
		{
			Driver->StandStill(ShutInHoldSeconds);
		}
		Told += TEXT(" ") + Car->GetName();
		TInlineComponentArray<UPrimitiveComponent*> Bodies(Car);
		for (UPrimitiveComponent* Body : Bodies)
		{
			if (Body->GetCollisionEnabled() != ECollisionEnabled::NoCollision && Body->GetCollisionResponseToChannel(ECC_Pawn) == ECR_Block)
			{
				Body->SetCollisionResponseToChannel(ECC_Pawn, ECR_Ignore);
				Opened.Add(Body);
			}
		}
	}
	GTP_TRACE(LogGTPShutIn, TEXT("shut in: still no way out at %.0f %.0f after %.1f s, let through (%d time(s) so far):%s"), Character.GetActorLocation().X,
		Character.GetActorLocation().Y, State.Pushed, TimesOpened, *Told);
}

void UGTPShutInGuard::CloseBehind(const ACharacter* Character)
{
	TArray<FOverlapResult> Touching;
	if (Character && Character->GetActorEnableCollision())
	{
		// By object type: what does not block him any more is still found. A little wider than he is.
		const UCapsuleComponent* Capsule = Character->GetCapsuleComponent();
		const FCollisionShape Shape = FCollisionShape::MakeCapsule(Capsule->GetScaledCapsuleRadius() + 3.f, Capsule->GetScaledCapsuleHalfHeight());
		const FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPShutInClose), false, Character);
		GetWorld()->OverlapMultiByObjectType(Touching, Character->GetActorLocation(), FQuat::Identity,
			FCollisionObjectQueryParams(FCollisionObjectQueryParams::AllObjects), Shape, Params);
	}
	for (int32 Index = Opened.Num() - 1; Index >= 0; --Index)
	{
		UPrimitiveComponent* Body = Opened[Index].Get();
		if (Body && Touching.ContainsByPredicate([Body](const FOverlapResult& Overlap) { return Overlap.GetComponent() == Body; }))
		{
			continue;
		}
		if (Body)
		{
			Body->SetCollisionResponseToChannel(ECC_Pawn, ECR_Block);
		}
		Opened.RemoveAtSwap(Index);
		if (Opened.Num() == 0)
		{
			GTP_TRACE(LogGTPShutIn, TEXT("shut in: he is out, the cars block people again"));
		}
	}
}
