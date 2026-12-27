#include "GTPShutIn.h"

#include "Components/CapsuleComponent.h"
#include "Components/PrimitiveComponent.h"
#include "Components/StaticMeshComponent.h"
#include "CollisionQueryParams.h"
#include "CollisionShape.h"
#include "Engine/HitResult.h"
#include "Engine/OverlapResult.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/Character.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/PlayerController.h"
#include "GTPFootResponseComponent.h"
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
	/** A place he stood at is kept with this much room round him (cm). */
	constexpr float WallTrailRoomCm = 8.f;

	/** A thing that never moves and stops people: a building, the ground, a post. Not a car, a door or a bin. */
	bool IsWall(const UPrimitiveComponent* Body)
	{
		return Body && Body->GetCollisionObjectType() == ECC_WorldStatic && Body->Mobility != EComponentMobility::Movable
			&& Body->GetCollisionResponseToChannel(ECC_Pawn) == ECR_Block;
	}

	GTPWallTrail::FPlace ToPlace(const FVector& At)
	{
		return {At.X, At.Y, At.Z};
	}

	FVector ToVector(const GTPWallTrail::FPlace& At)
	{
		return FVector(At.X, At.Y, At.Z);
	}

	/** His own shape without what he steps over, and how much higher its middle is. */
	FCollisionShape ShapeOverSteps(const ACharacter& Character, float GrowCm, FVector& OutUp)
	{
		const UCapsuleComponent* Capsule = Character.GetCapsuleComponent();
		const float StepUp = Character.GetCharacterMovement()->MaxStepHeight;
		const float Radius = Capsule->GetScaledCapsuleRadius() + GrowCm;
		OutUp = FVector(0.0, 0.0, StepUp * 0.5f + 2.f);
		return FCollisionShape::MakeCapsule(Radius, FMath::Max(Radius, Capsule->GetScaledCapsuleHalfHeight() - StepUp * 0.5f));
	}
}

bool UGTPShutInGuard::ShouldCreateSubsystem(UObject* Outer) const
{
	int32 Value = 1;
	FParse::Value(FCommandLine::Get(), TEXT("ShutInGuard="), Value);
	const UWorld* World = Cast<UWorld>(Outer);
	return Value != 0 && World && World->IsGameWorld() && Super::ShouldCreateSubsystem(Outer);
}

void UGTPShutInGuard::Initialize(FSubsystemCollectionBase& Collection)
{
	Super::Initialize(Collection);
	int32 Value = 1;
	FParse::Value(FCommandLine::Get(), TEXT("WallGuard="), Value);
	bWallGuard = Value != 0;
}

TStatId UGTPShutInGuard::GetStatId() const
{
	RETURN_QUICK_DECLARE_CYCLE_STAT(UGTPShutInGuard, STATGROUP_Tickables);
}

void UGTPShutInGuard::Tick(float DeltaTime)
{
	Super::Tick(DeltaTime);
	const UWorld* World = GetWorld();
	APlayerController* PC = World ? World->GetFirstPlayerController() : nullptr;
	ACharacter* Character = PC ? Cast<ACharacter>(PC->GetPawn()) : nullptr;
	OpenLeft -= DeltaTime;
	if (Opened.Num() > 0 && OpenLeft <= 0.f)
	{
		CloseBehind(Character);
	}
	const UCharacterMovementComponent* Movement = Character ? Character->GetCharacterMovement() : nullptr;
	if (!Movement || !Character->GetActorEnableCollision() || Character->GetAttachParentActor())
	{
		State = GTPShutIn::FState();
		WallState.Moved();
		Trail.Clear();
		bLastKnown = false;
		return;
	}
	WatchWalls(*PC, *Character, *Movement, DeltaTime);
	const FVector Here = Character->GetActorLocation();
	const bool bPushing = UGTPFootResponseComponent::GetPush(*Character).Size2D() > 10.0;
	if (!GTPShutIn::Step(State, static_cast<float>(Here.X), static_cast<float>(Here.Y), bPushing, DeltaTime, Settings))
	{
		return;
	}
	TArray<UPrimitiveComponent*> Cars;
	const bool bShut = LookRound(*Character, Cars);
	bWallsAllRound = bShut && Cars.Num() == 0;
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
	FVector Up;
	const FCollisionShape Shape = ShapeOverSteps(Character, 0.f, Up);
	const FVector Start = Character.GetActorLocation() + Up;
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

const UPrimitiveComponent* UGTPShutInGuard::WallBetween(const ACharacter& Character, const FVector& A, const FVector& B) const
{
	const UCapsuleComponent* Capsule = Character.GetCapsuleComponent();
	const FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPWallBetween), false, &Character);
	const FCollisionResponseParams Responses(Capsule->GetCollisionResponseToChannels());
	for (int32 Way = 0; Way < 2; ++Way)
	{
		FHitResult Hit;
		if (GetWorld()->LineTraceSingleByChannel(Hit, Way == 0 ? A : B, Way == 0 ? B : A, Capsule->GetCollisionObjectType(), Params, Responses) && IsWall(Hit.GetComponent()))
		{
			return Hit.GetComponent();
		}
	}
	return nullptr;
}

const UPrimitiveComponent* UGTPShutInGuard::WallInside(const ACharacter& Character) const
{
	// Less than half as wide as he is, from above what he steps over to under his head.
	const UCapsuleComponent* Capsule = Character.GetCapsuleComponent();
	const float StepUp = Character.GetCharacterMovement()->MaxStepHeight;
	const float Radius = Capsule->GetScaledCapsuleRadius() * 0.4f;
	const float HalfHeight = Capsule->GetScaledCapsuleHalfHeight();
	const FCollisionShape Core = FCollisionShape::MakeCapsule(Radius, FMath::Max(Radius, HalfHeight - StepUp * 0.5f - 15.f));
	const FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPWallInside), false, &Character);
	TArray<FOverlapResult> Met;
	GetWorld()->OverlapMultiByObjectType(Met, Character.GetActorLocation() + FVector(0.0, 0.0, StepUp * 0.5f), FQuat::Identity,
		FCollisionObjectQueryParams(ECC_WorldStatic), Core, Params);
	for (const FOverlapResult& Overlap : Met)
	{
		if (IsWall(Overlap.GetComponent()))
		{
			return Overlap.GetComponent();
		}
	}
	return nullptr;
}

bool UGTPShutInGuard::StandsFree(const ACharacter& Character, const FVector& At, float GrowCm) const
{
	const UCapsuleComponent* Capsule = Character.GetCapsuleComponent();
	FVector Up;
	const FCollisionShape Shape = ShapeOverSteps(Character, GrowCm, Up);
	const FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPWallFree), false, &Character);
	const FCollisionResponseParams Responses(Capsule->GetCollisionResponseToChannels());
	// Grown, it is lifted as much: the ground is not in his way.
	return !GetWorld()->OverlapBlockingTestByChannel(At + Up + FVector(0.0, 0.0, GrowCm), FQuat::Identity, Capsule->GetCollisionObjectType(), Shape, Params, Responses);
}

void UGTPShutInGuard::WatchWalls(APlayerController& PC, ACharacter& Character, const UCharacterMovementComponent& Movement, float DeltaTime)
{
	if (!bWallGuard)
	{
		return;
	}
	const FVector Here = Character.GetActorLocation();
	const bool bOnFeet = Movement.MovementMode == MOVE_Walking || Movement.MovementMode == MOVE_NavWalking || Movement.MovementMode == MOVE_Falling;
	if (!bOnFeet)
	{
		// Swimming, or moved by something else: where he goes then says nothing of walls.
		WallState.Moved();
		bLastKnown = false;
		return;
	}
	if (!bLastKnown || FVector::Dist(Here, LastPlace) > WallSettings.JumpCm)
	{
		// Out of a car, off a ladder of the script, sent home: a new trail.
		Trail.Clear();
		WallState.Moved();
		bWallsAllRound = false;
		InsideWall = nullptr;
		bLastKnown = true;
		LastPlace = Here;
		return;
	}
	const UPrimitiveComponent* Through = FVector::DistSquared(Here, LastPlace) > 0.01 ? WallBetween(Character, LastPlace, Here) : nullptr;
	InsideLookIn -= DeltaTime;
	if (InsideLookIn <= 0.f)
	{
		InsideLookIn = 0.25f;
		InsideWall = Character.bIsCrouched ? nullptr : WallInside(Character);
	}
	GTPWallTrail::FSeen Seen;
	Seen.bThrough = Through != nullptr;
	Seen.bInside = InsideWall.IsValid();
	// The look round him is the other part's: only as fresh as his pushing from here.
	Seen.bShutByWalls = bWallsAllRound && State.Pushed >= Settings.LookAfter;
	const FVector Push = UGTPFootResponseComponent::GetPush(Character);
	if (Push.Size2D() > 10.0 && Movement.GetMaxSpeed() > 10.f && !PC.IsMoveInputIgnored())
	{
		Seen.PushX = static_cast<float>(Push.X);
		Seen.PushY = static_cast<float>(Push.Y);
	}
	const GTPWallTrail::EWhy Why = GTPWallTrail::Step(WallState, ToPlace(Here), Seen, DeltaTime, WallSettings);
	if (Why != GTPWallTrail::EWhy::None)
	{
		if (PutBack(Character, Why, Through ? Through : InsideWall.Get()))
		{
			return;
		}
		// Nowhere to put him: asked again after as long.
		WallState.Moved();
	}
	LastPlace = Here;
	KeepLookIn -= DeltaTime;
	if (KeepLookIn <= 0.f && Movement.IsMovingOnGround() && !Seen.bInside && Trail.Wants(ToPlace(Here), WallSettings))
	{
		KeepLookIn = 0.1f;
		if (StandsFree(Character, Here, WallTrailRoomCm))
		{
			Trail.Keep(ToPlace(Here));
		}
	}
}

bool UGTPShutInGuard::PutBack(ACharacter& Character, GTPWallTrail::EWhy Why, const UPrimitiveComponent* Wall)
{
	const FVector Was = Character.GetActorLocation();
	FVector Place = FVector::ZeroVector;
	const TCHAR* Kind = TEXT("where he last stood free");
	bool bFound = false;
	for (int32 Index = GTPWallTrail::PassOver(WallState, Why); Index < Trail.Count && !bFound; ++Index)
	{
		Place = ToVector(Trail.Back(Index));
		if (StandsFree(Character, Place, 0.f))
		{
			bFound = true;
			Trail.Drop(Index);
		}
	}
	if (!bFound && Why != GTPWallTrail::EWhy::WentThrough)
	{
		bFound = FindStreet(Character, Place);
		Kind = TEXT("beside the nearest lane, for want of a place he stood at");
		if (bFound)
		{
			Trail.Clear();
		}
	}
	++TimesPutBack;
	if (TimesPutBack <= 20 || TimesPutBack % 50 == 0)
	{
		// What let him in, by name: the map is mended from these lines.
		const UStaticMeshComponent* Built = Cast<UStaticMeshComponent>(Wall);
		const UStaticMesh* Shape = Built ? Built->GetStaticMesh() : nullptr;
		GTP_TRACE(LogGTPShutIn, TEXT("wall: %s at %s (%s of %s, mesh %s): %s %s, %.0f cm away (%d time(s) so far)"), UTF8_TO_TCHAR(GTPWallTrail::WhyName(Why)),
			*Was.ToCompactString(), *GetNameSafe(Wall), *GetNameSafe(Wall ? Wall->GetOwner() : nullptr), *GetNameSafe(Shape),
			bFound ? TEXT("put back") : TEXT("NO PLACE FOUND"), bFound ? Kind : TEXT(""), bFound ? FVector::Dist(Was, Place) : 0.0, TimesPutBack);
	}
	if (!bFound)
	{
		return false;
	}
	Character.GetCharacterMovement()->StopMovementImmediately();
	Character.TeleportTo(Place, Character.GetActorRotation(), false, true);
	GTPWallTrail::PutBack(WallState, ToPlace(Place), Why);
	State = GTPShutIn::FState();
	bWallsAllRound = false;
	InsideWall = nullptr;
	LastPlace = Character.GetActorLocation();
	return true;
}

bool UGTPShutInGuard::FindStreet(const ACharacter& Character, FVector& OutPlace) const
{
	const FVector Here = Character.GetActorLocation();
	const double HalfHeight = Character.GetCapsuleComponent()->GetScaledCapsuleHalfHeight();
	struct FSpot
	{
		FVector At;
		FVector Side;
		double Away;
	};
	TArray<FSpot> Spots;
	for (TActorIterator<AGTPTrafficNetwork> It(GetWorld()); It; ++It)
	{
		for (const FGTPTrafficLane& Lane : It->GetLanes())
		{
			for (int32 Index = 0; Index + 1 < Lane.Points.Num(); ++Index)
			{
				const double Away = FVector::Dist2D(Lane.Points[Index], Here);
				if (Away < 8000.0)
				{
					const FVector Along = (Lane.Points[Index + 1] - Lane.Points[Index]).GetSafeNormal2D();
					Spots.Add({Lane.Points[Index], FVector(-Along.Y, Along.X, 0.0), Away});
				}
			}
		}
		break;
	}
	Spots.Sort([](const FSpot& A, const FSpot& B) { return A.Away < B.Away; });
	const FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPWallStreet), false, &Character);
	// The kerb first, on either side, then the road itself.
	for (int32 Index = 0; Index < FMath::Min(Spots.Num(), 40); ++Index)
	{
		for (const double Aside : {350.0, -350.0, 0.0})
		{
			const FVector At = Spots[Index].At + Spots[Index].Side * Aside;
			FHitResult Ground;
			if (!GetWorld()->LineTraceSingleByObjectType(Ground, At + FVector(0.0, 0.0, 200.0), At - FVector(0.0, 0.0, 600.0), FCollisionObjectQueryParams(ECC_WorldStatic), Params)
				|| Ground.ImpactNormal.Z < 0.7)
			{
				continue;
			}
			OutPlace = Ground.ImpactPoint + FVector(0.0, 0.0, HalfHeight + 5.0);
			if (StandsFree(Character, OutPlace, 0.f) && !WallBetween(Character, OutPlace, Spots[Index].At + FVector(0.0, 0.0, 150.0)))
			{
				return true;
			}
		}
	}
	return false;
}
