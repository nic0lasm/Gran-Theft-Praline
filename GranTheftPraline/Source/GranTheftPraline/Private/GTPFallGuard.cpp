#include "GTPFallGuard.h"

#include "Camera/PlayerCameraManager.h"
#include "CollisionQueryParams.h"
#include "CollisionShape.h"
#include "Components/CapsuleComponent.h"
#include "Components/PrimitiveComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/HitResult.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/Character.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/PlayerController.h"
#include "GTPHealth.h"
#include "GTPLog.h"
#include "GTPPlayerController.h"
#include "GTPPoliceOfficer.h"
#include "GTPRagdoll.h"
#include "GTPRiverRecovery.h"
#include "GTPTraffic.h"
#include "GTPVehicle.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"

DEFINE_LOG_CATEGORY_STATIC(LogGTPFall, Log, All);

namespace
{
	/** Ground is looked for this far down (cm): the whole height of the map. */
	constexpr float FallDeepCm = 20000.f;
	/** A car whose origin is this far over the ground, or less, stands or drives on it (cm). */
	constexpr float FallCarOverCm = 130.f;
	/** Moved further than this in one frame, besides its own speed, it was sent somewhere (cm). */
	constexpr double FallSentCm = 300.0;
	constexpr float FallPictureBackSeconds = 0.4f;
	/** The streets' height is read from the lanes this far round (cm). */
	constexpr double FallLaneCm = 15000.0;
	/** Somewhere low after a fall: a safe place once he has stood there this long. */
	constexpr float FallLowSeconds = 2.f;
	/** Further than this from the player the ground of a car or an officer is only missed when it falls this fast (cm, cm/s). */
	constexpr double FallNearCm = 40000.0;
	constexpr double FallFastCmS = 2000.0;
	/** The river is flat: this many of eight looks 10 m round find ground, and at this height (cm). */
	constexpr int32 FallFlatLeast = 7;
	constexpr double FallFlatCm = 25.0;

	FVector FallWay(int32 Index)
	{
		return FRotator(0.0, 45.0 * Index, 0.0).Vector();
	}

	/** The height a fall is counted from: his soles, or the middle of the car on its wheels. */
	double FallLevel(const APawn& Pawn)
	{
		const ACharacter* Character = Cast<ACharacter>(&Pawn);
		return Pawn.GetActorLocation().Z - (Character ? Character->GetCapsuleComponent()->GetScaledCapsuleHalfHeight() : 0.f);
	}

	ACharacter* FallMan(APawn& Pawn)
	{
		const AGTPVehicle* Car = Cast<AGTPVehicle>(&Pawn);
		return Car ? Car->GetDriver() : Cast<ACharacter>(&Pawn);
	}
}

bool UGTPFallGuard::ShouldCreateSubsystem(UObject* Outer) const
{
	int32 Value = 1;
	FParse::Value(FCommandLine::Get(), TEXT("FallNet="), Value);
	const UWorld* World = Cast<UWorld>(Outer);
	return Value != 0 && World && World->IsGameWorld() && Super::ShouldCreateSubsystem(Outer);
}

void UGTPFallGuard::Initialize(FSubsystemCollectionBase& Collection)
{
	Super::Initialize(Collection);
	bTest = FParse::Param(FCommandLine::Get(), TEXT("FallTest"));
	GTP_TRACE(LogGTPFall, TEXT("fall: who falls %.1f m through the street or out of the city is brought back in %.1f s, out of the river in %.1f s (-FallNet=0: he is not)"),
		Settings.DropCm / 100.f, GTPFallNet::SecondsToReturn(Settings), Settings.SwimSeconds + Settings.FadeSeconds + Settings.BlackSeconds);
}

TStatId UGTPFallGuard::GetStatId() const
{
	RETURN_QUICK_DECLARE_CYCLE_STAT(UGTPFallGuard, STATGROUP_Tickables);
}

void UGTPFallGuard::Tick(float DeltaTime)
{
	Super::Tick(DeltaTime);
	for (int32 Index = Held.Num() - 1; Index >= 0; --Index)
	{
		AGTPVehicle* Car = Held[Index].Get();
		if (!Car || !Car->StepLaunchHold())
		{
			Held.RemoveAtSwap(Index);
		}
	}
	const UWorld* World = GetWorld();
	APlayerController* PC = World ? World->GetFirstPlayerController() : nullptr;
	APawn* Pawn = PC ? PC->GetPawn() : nullptr;
	LookAtOthers(Pawn);
	StageTime += DeltaTime;
	SinceBack += DeltaTime;
	if (!Pawn)
	{
		return;
	}
	ACharacter* Man = FallMan(*Pawn);
	const UGTPHealthComponent* Body = Man ? UGTPHealthComponent::Find(Man) : nullptr;
	const bool bDead = Body && Body->IsDead();
	switch (Stage)
	{
	case EStage::Watch:
		if (!bDead)
		{
			Watch(*PC, *Pawn, DeltaTime);
		}
		break;
	case EStage::Swims:
		if (StageTime >= Settings.SwimSeconds)
		{
			Begin(*PC, *Pawn, Fall);
		}
		break;
	case EStage::Fades:
		if (bDead)
		{
			// The way back of the dead has its own picture (GTPCombat).
			Stage = EStage::Watch;
			if (PC->PlayerCameraManager)
			{
				PC->PlayerCameraManager->StartCameraFade(1.f, 0.f, FallPictureBackSeconds, FLinearColor::Black, false, false);
			}
		}
		else if (StageTime >= Settings.FadeSeconds)
		{
			if (PutBack(*Pawn))
			{
				Stage = EStage::Settles;
				StageTime = 0.f;
			}
			else if (!bToldNoPlace)
			{
				bToldNoPlace = true;
				GTP_TRACE(LogGTPFall, TEXT("fall: NO PLACE with ground to bring %s back to, looked for again every frame"), *Pawn->GetName());
			}
		}
		break;
	case EStage::Settles:
		if (StageTime >= Settings.BlackSeconds)
		{
			Stage = EStage::Watch;
			SinceBack = 0.f;
			if (PC->PlayerCameraManager)
			{
				PC->PlayerCameraManager->StartCameraFade(1.f, 0.f, FallPictureBackSeconds, FLinearColor::Black, false, false);
			}
		}
		break;
	}
	if (bTest)
	{
		StepTest(*PC, *Pawn, DeltaTime);
	}
}

bool UGTPFallGuard::Ground(const FVector& From, float DownCm, const AActor* Without, FHitResult& OutHit) const
{
	const FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPFallGround), false, Without);
	return GetWorld()->LineTraceSingleByObjectType(OutHit, From, From - FVector(0.0, 0.0, DownCm), FCollisionObjectQueryParams(ECC_WorldStatic), Params)
		&& !OutHit.bStartPenetrating;
}

void UGTPFallGuard::Watch(APlayerController& PC, APawn& Pawn, float DeltaTime)
{
	const FVector Here = Pawn.GetActorLocation();
	ACharacter* Character = Cast<ACharacter>(&Pawn);
	AGTPVehicle* Car = Cast<AGTPVehicle>(&Pawn);
	const double Level = FallLevel(Pawn);
	if (Watched.Get() != &Pawn)
	{
		// From his feet to the wheel or back: the places stay good, and the height too when he is where he was.
		Watched = &Pawn;
		bHasSafeZ = bHasSafeZ && FVector::Dist(Here, LastAt) < 1000.0;
		LastAt = Here;
	}
	LastCar = Car ? Car : LastCar.Get();
	if (FVector::Dist(Here, LastAt) > FallSentCm + Pawn.GetVelocity().Size() * DeltaTime * 2.0)
	{
		// Sent home, arrested, out of the hospital: a new way begins there.
		Trail.Clear();
		bHasSafeZ = false;
		bWent = false;
		Airborne = 0.f;
	}
	LastAt = Here;
	bool bOnGround = false;
	bool bFirm = false;
	if (Character)
	{
		const UCharacterMovementComponent* Movement = Character->GetCharacterMovement();
		const UGTPRagdollComponent* Lying = Character->FindComponentByClass<UGTPRagdollComponent>();
		if (!Movement || Movement->MovementMode == MOVE_None || (!Character->GetActorEnableCollision() && !bTest) || Character->GetAttachParentActor() || (Lying && Lying->IsRagdoll()))
		{
			// Getting into a car, or thrown to the ground: his body is kept over the street there (UGTPRagdollComponent).
			Airborne = 0.f;
			return;
		}
		bOnGround = Movement->IsMovingOnGround();
		const UPrimitiveComponent* Floor = bOnGround ? Movement->CurrentFloor.HitResult.GetComponent() : nullptr;
		bFirm = Floor && Floor->GetCollisionObjectType() == ECC_WorldStatic && Floor->Mobility != EComponentMobility::Movable;
	}
	else if (Car)
	{
		FHitResult Road;
		bOnGround = Ground(Here + FVector(0.0, 0.0, 50.0), 50.f + FallCarOverCm, Car, Road);
		bFirm = bOnGround && Car->GetActorUpVector().Z > 0.85 && !Car->IsWrecked();
	}
	else
	{
		return;
	}
	if (!bHasSafeZ)
	{
		Airborne = bOnGround ? 0.f : Airborne + DeltaTime;
		double Lane = 0.0;
		if (bFirm)
		{
			bHasSafeZ = true;
			SafeZ = Level;
		}
		else if (Airborne >= Settings.LongSeconds)
		{
			// Falling since he was sent here, never on any ground: the streets give the height.
			bHasSafeZ = true;
			SafeZ = LaneHeight(Here, FallLaneCm, Lane) ? Lane : Level + Settings.UnderStreetCm;
		}
		bWasOnGround = bOnGround;
		return;
	}

	GTPFallNet::FSeen Seen;
	Seen.Drop = static_cast<float>(SafeZ - Level);
	Airborne = bOnGround ? 0.f : Airborne + DeltaTime;
	// Landed since the last frame: looked at once more as in the air.
	Seen.bAirborne = !bOnGround || !bWasOnGround;
	Seen.Airborne = Airborne;
	bWasOnGround = bOnGround;
	if (!bOnGround && !bWent && Seen.Drop > 60.f)
	{
		bWent = true;
		Went = {Here.X, Here.Y, SafeZ, static_cast<float>(Pawn.GetActorRotation().Yaw), Car != nullptr};
	}
	if (Seen.bAirborne && Seen.Drop >= Settings.DropCm)
	{
		LookRound(Pawn, Seen);
	}
	else if (bOnGround && bWent && Seen.Drop >= Settings.RiverDropCm)
	{
		Seen.bAtRiverLevel = IsAtRiverLevel(FVector(Here.X, Here.Y, Level));
	}
	const GTPFallNet::EFall Why = GTPFallNet::Judge(Seen, Settings);
	if (Why != GTPFallNet::EFall::None)
	{
		GTP_TRACE(LogGTPFall, TEXT("fall: %s %s at %s, %.1f m under its last safe place (%.0f), %.1f s in the air; street over it: %s, round it %d of 8, walls %d of 8"), *Pawn.GetName(),
			UTF8_TO_TCHAR(GTPFallNet::FallName(Why)), *Here.ToCompactString(), Seen.Drop / 100.f, SafeZ, Seen.Airborne, Seen.bOverhead ? TEXT("yes") : TEXT("no"), Seen.Round, Seen.Walls);
		Begin(PC, Pawn, Why);
		return;
	}
	if (!bOnGround)
	{
		return;
	}
	// Where a fall took him, far under his last safe place, is one only after he has stood there for a moment.
	LowTime = bWent && Seen.Drop >= Settings.RiverDropCm ? LowTime + DeltaTime : FallLowSeconds;
	if (LowTime < FallLowSeconds)
	{
		return;
	}
	LowTime = 0.f;
	bWent = false;
	if (bFirm)
	{
		SafeZ = Level;
		if (const ACharacter* Man = FallMan(Pawn))
		{
			const UGTPHealthComponent* Body = Man->FindComponentByClass<UGTPHealthComponent>();
			Health = Body ? Body->GetHealth() : -1.f;
		}
		const UGTPRiverRecovery* River = GetWorld()->GetSubsystem<UGTPRiverRecovery>();
		if (!River || !River->IsInWater(Here))
		{
			(void)Trail.Keep({Here.X, Here.Y, Level, static_cast<float>(Pawn.GetActorRotation().Yaw), Car != nullptr}, Settings);
		}
	}
}

void UGTPFallGuard::LookRound(const APawn& Pawn, GTPFallNet::FSeen& Seen) const
{
	FHitResult Hit;
	const FVector Here = Pawn.GetActorLocation();
	Seen.bGroundBelow = Ground(Here, FallDeepCm, &Pawn, Hit);
	double Lane = 0.0;
	Seen.UnderStreet = LaneHeight(Here, FallLaneCm, Lane) ? static_cast<float>(Lane - FallLevel(Pawn)) : 0.f;
	if (!bWent)
	{
		return;
	}
	const FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPFallRound), false, &Pawn);
	const auto IsStreetAt = [&](const FVector& Aside)
	{
		const FVector From = FVector(Went.X, Went.Y, SafeZ + 60.0) + Aside;
		return Ground(From, 160.f, &Pawn, Hit) && Hit.ImpactNormal.Z > 0.6;
	};
	Seen.bOverhead = IsStreetAt(FVector::ZeroVector);
	const double Reach = Went.bCar ? 350.0 : 200.0;
	const FVector Under(Went.X, Went.Y, SafeZ - 150.0);
	for (int32 Index = 0; Index < 8; ++Index)
	{
		const FVector Way = FallWay(Index);
		Seen.Round += IsStreetAt(Way * Reach) ? 1 : 0;
		Seen.Walls += GetWorld()->LineTraceSingleByObjectType(Hit, Under, Under + Way * (Reach + 100.0), FCollisionObjectQueryParams(ECC_WorldStatic), Params) ? 1 : 0;
	}
}

bool UGTPFallGuard::IsAtRiverLevel(const FVector& Feet) const
{
	double River = 0.0;
	const UGTPRiverRecovery* Water = GetWorld()->GetSubsystem<UGTPRiverRecovery>();
	if (Water && Water->FindLevel(Feet, River) && Feet.Z <= River + Settings.RiverAboveCm && Feet.Z >= River - 400.0)
	{
		return true;
	}
	// Away from the boxes the rivers are only painted on the ground: far under the streets, and flat ten metres round.
	double Lane = 0.0;
	if (!LaneHeight(Feet, FallLaneCm, Lane) || Lane - Feet.Z < Settings.RiverDropCm)
	{
		return false;
	}
	int32 Flat = 0;
	for (int32 Index = 0; Index < 8; ++Index)
	{
		FHitResult Hit;
		Flat += Ground(Feet + FallWay(Index) * 1000.0 + FVector(0.0, 0.0, 100.0), 200.f, nullptr, Hit) && FMath::Abs(Hit.ImpactPoint.Z - Feet.Z) <= FallFlatCm ? 1 : 0;
	}
	return Flat >= FallFlatLeast;
}

bool UGTPFallGuard::LaneHeight(const FVector& At, double WithinCm, double& OutZ) const
{
	double Nearest = TNumericLimits<double>::Max();
	if (const TActorIterator<AGTPTrafficNetwork> It(GetWorld()); It)
	{
		for (const FGTPTrafficLane& Lane : It->GetLanes())
		{
			for (const FVector& Point : Lane.Points)
			{
				const double Apart = FMath::Abs(Point.Z - At.Z);
				if (Apart < Nearest && FVector::DistSquared2D(Point, At) < WithinCm * WithinCm)
				{
					Nearest = Apart;
					OutZ = Point.Z;
				}
			}
		}
	}
	return Nearest < TNumericLimits<double>::Max();
}

void UGTPFallGuard::EnteredWater(APawn& Pawn)
{
	if (Stage == EStage::Swims || Stage == EStage::Fades)
	{
		return;
	}
	const FVector Here = Pawn.GetActorLocation();
	if (!bWent)
	{
		bWent = true;
		Went = {Here.X, Here.Y, Here.Z, static_cast<float>(Pawn.GetActorRotation().Yaw), Pawn.IsA<AGTPVehicle>()};
	}
	GTP_TRACE(LogGTPFall, TEXT("fall: %s in the river at %s"), *Pawn.GetName(), *Here.ToCompactString());
	Fall = GTPFallNet::EFall::River;
	Stage = EStage::Swims;
	StageTime = 0.f;
}

void UGTPFallGuard::Begin(APlayerController& PC, APawn& Pawn, GTPFallNet::EFall Why)
{
	Fall = Why;
	Stage = EStage::Fades;
	StageTime = 0.f;
	bToldNoPlace = false;
	Passed = SinceBack < Settings.AgainSeconds ? Passed + Settings.OlderBy : 0;
	if (!bWent)
	{
		const FVector Here = Pawn.GetActorLocation();
		bWent = true;
		Went = {Here.X, Here.Y, Here.Z, static_cast<float>(Pawn.GetActorRotation().Yaw), Pawn.IsA<AGTPVehicle>()};
	}
	if (PC.PlayerCameraManager)
	{
		PC.PlayerCameraManager->StartCameraFade(0.f, 1.f, Settings.FadeSeconds, FLinearColor::Black, false, true);
	}
	// What he lands on meanwhile does not hurt him.
	if (ACharacter* Man = FallMan(Pawn))
	{
		if (UGTPHealthComponent* Body = UGTPHealthComponent::Find(Man))
		{
			Body->SetInvulnerableFor(Settings.FadeSeconds + Settings.BlackSeconds + 0.5f);
		}
	}
}

bool UGTPFallGuard::IsGood(const GTPFallNet::FPlace& Place, const APawn& Pawn, FVector& OutAt) const
{
	FHitResult Hit;
	if (!Ground(FVector(Place.X, Place.Y, Place.Z + 100.0), 300.f, &Pawn, Hit) || Hit.ImpactNormal.Z < 0.7)
	{
		return false;
	}
	OutAt = Hit.ImpactPoint;
	FCollisionObjectQueryParams Objects;
	Objects.AddObjectTypesToQuery(ECC_Pawn);
	Objects.AddObjectTypesToQuery(ECC_Vehicle);
	Objects.AddObjectTypesToQuery(ECC_PhysicsBody);
	FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPFallRoom), false, &Pawn);
	const FCollisionShape Shape = Pawn.IsA<AGTPVehicle>() ? FCollisionShape::MakeBox(FVector(250.f, 105.f, 50.f)) : FCollisionShape::MakeSphere(45.f);
	return !GetWorld()->OverlapAnyTestByObjectType(OutAt + FVector(0.0, 0.0, 100.0), FRotator(0.f, Place.Yaw, 0.f).Quaternion(), Objects, Shape, Params);
}

bool UGTPFallGuard::FindLane(const APawn& Pawn, FVector& OutAt, float& OutYaw) const
{
	struct FSpot
	{
		GTPFallNet::FPlace Place;
		double Away;
	};
	TArray<FSpot> Spots;
	const bool bCar = Pawn.IsA<AGTPVehicle>();
	if (const TActorIterator<AGTPTrafficNetwork> It(GetWorld()); It)
	{
		for (const FGTPTrafficLane& Lane : It->GetLanes())
		{
			for (int32 Index = 0; Index + 1 < Lane.Points.Num(); ++Index)
			{
				const FVector Along = (Lane.Points[Index + 1] - Lane.Points[Index]).GetSafeNormal2D();
				// On foot beside the lane, on the kerb if there is one.
				const FVector At = Lane.Points[Index] + FVector(-Along.Y, Along.X, 0.0) * (bCar ? 0.0 : 350.0);
				const double Away = FMath::Square(At.X - Went.X) + FMath::Square(At.Y - Went.Y);
				Spots.Add({{At.X, At.Y, At.Z, static_cast<float>(Along.Rotation().Yaw), bCar}, Away});
			}
		}
	}
	Spots.Sort([](const FSpot& A, const FSpot& B) { return A.Away < B.Away; });
	for (int32 Index = 0; Index < FMath::Min(Spots.Num(), 60); ++Index)
	{
		if (IsGood(Spots[Index].Place, Pawn, OutAt))
		{
			OutYaw = Spots[Index].Place.Yaw;
			return true;
		}
	}
	return false;
}

bool UGTPFallGuard::PutBack(APawn& Pawn)
{
	AGTPVehicle* Car = Cast<AGTPVehicle>(&Pawn);
	ACharacter* Character = Cast<ACharacter>(&Pawn);
	Went.bCar = Car != nullptr;
	FVector At = FVector::ZeroVector;
	float Yaw = Went.Yaw;
	const TCHAR* Kind = TEXT("a place he was at");
	bool bFound = false;
	for (int32 Index = Trail.Next(0, Passed, Went, Settings); Index >= 0 && !bFound; Index = Trail.Next(Index + 1, 0, Went, Settings))
	{
		const GTPFallNet::FPlace& Place = Trail.Back(Index);
		bFound = IsGood(Place, Pawn, At);
		Yaw = Place.Yaw;
	}
	UGTPRiverRecovery* River = GetWorld()->GetSubsystem<UGTPRiverRecovery>();
	if (!bFound)
	{
		Kind = TEXT("the nearest lane, for want of a place he was at");
		bFound = FindLane(Pawn, At, Yaw);
	}
	FTransform Exit;
	if (!bFound && !Car && River && River->FindExit(Pawn.GetActorLocation(), Exit))
	{
		Kind = TEXT("the way out of the river, for want of a place he was at");
		At = Exit.GetLocation() - FVector(0.0, 0.0, 100.0);
		Yaw = static_cast<float>(Exit.Rotator().Yaw);
		bFound = true;
	}
	if (!bFound)
	{
		return false;
	}
	const FVector Was = Pawn.GetActorLocation();
	const FRotator Facing(0.f, Yaw, 0.f);
	if (Car)
	{
		Car->PlaceAt(At, Yaw, TEXT("brought back from a fall"));
		Held.AddUnique(Car);
	}
	else if (Character)
	{
		if (UGTPRagdollComponent* Lying = Character->FindComponentByClass<UGTPRagdollComponent>())
		{
			Lying->StandUp();
		}
		Character->SetActorEnableCollision(true);
		Character->TeleportTo(At + FVector(0.0, 0.0, Character->GetCapsuleComponent()->GetScaledCapsuleHalfHeight() + 5.0), Facing, false, true);
		if (UCharacterMovementComponent* Movement = Character->GetCharacterMovement())
		{
			Movement->StopMovementImmediately();
			Movement->SetMovementMode(MOVE_Walking);
		}
		if (AController* Controller = Character->GetController())
		{
			Controller->SetControlRotation(Facing);
		}
	}
	if (River)
	{
		River->Forget(Pawn);
	}
	if (ACharacter* Man = FallMan(Pawn))
	{
		UGTPHealthComponent* Body = UGTPHealthComponent::Find(Man);
		if (Body && Health > Body->GetHealth())
		{
			(void)Body->Heal(Health - Body->GetHealth());
		}
	}
	++TimesBack;
	GTP_TRACE(LogGTPFall, TEXT("fall: %s brought back from %s to %s (%s, %.0f m away), %d time(s) so far"), *Pawn.GetName(), *Was.ToCompactString(), *At.ToCompactString(), Kind,
		FVector::Dist2D(Was, At) / 100.0, TimesBack);
	// Watched from here at once: this ground may give way too.
	bHasSafeZ = true;
	SafeZ = At.Z;
	bWent = false;
	bWasOnGround = false;
	Airborne = 0.f;
	LowTime = 0.f;
	LastAt = Pawn.GetActorLocation();
	return true;
}

// --- The others -----------------------------------------------------------------------

void UGTPFallGuard::LookAtOthers(const APawn* Player)
{
	const UWorld* World = GetWorld();
	if (!World)
	{
		return;
	}
	if (Others.Num() > 0)
	{
		if (AActor* Other = Others.Pop().Get())
		{
			LookAtOther(*Other, Player);
		}
		return;
	}
	const float Now = static_cast<float>(World->GetTimeSeconds());
	if (Now < NextRound)
	{
		return;
	}
	NextRound = Now + 1.5f;
	for (auto It = OthersSeen.CreateIterator(); It; ++It)
	{
		if (!It->Key.IsValid())
		{
			It.RemoveCurrent();
		}
	}
	for (TActorIterator<AGTPVehicle> It(World); It; ++It)
	{
		Others.Add(*It);
	}
	for (TActorIterator<AGTPPoliceOfficer> It(World); It; ++It)
	{
		Others.Add(*It);
	}
}

void UGTPFallGuard::LookAtOther(AActor& Other, const APawn* Player)
{
	AGTPVehicle* Car = Cast<AGTPVehicle>(&Other);
	const UGTPAIDriverComponent* Driver = Car && Car->HasAIDriver() ? Car->FindComponentByClass<UGTPAIDriverComponent>() : nullptr;
	// Put away, on its way in the far traffic, or somebody at the wheel: not looked at.
	if (&Other == Player || Other.IsHidden() || Other.GetAttachParentActor() || (Driver && Driver->IsGhost()) || (Car && Held.Contains(Car)))
	{
		OthersSeen.Remove(&Other);
		return;
	}
	const FVector Here = Other.GetActorLocation();
	FHitResult Hit;
	GTPFallNet::FOther& Seen = OthersSeen.FindOrAdd(&Other);
	const bool bNear = Player && FVector::Dist2D(Here, Player->GetActorLocation()) < FallNearCm;
	Seen.bGroundBelow = (!bNear && Other.GetVelocity().Z > -FallFastCmS) || Ground(Here + FVector(0.0, 0.0, 100.0), FallDeepCm, &Other, Hit);
	Seen.bSurfaceOver = false;
	double Lane = 0.0;
	const bool bHis = Car && Car == LastCar.Get();
	Seen.UnderLanes = !bHis && LaneHeight(Here, 1200.0, Lane) ? static_cast<float>(Lane - Here.Z) : -1.f;
	if (Seen.UnderLanes >= Settings.UnderStreetCm)
	{
		const FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPFallOver), false, &Other);
		Seen.bSurfaceOver = GetWorld()->LineTraceSingleByObjectType(Hit, FVector(Here.X, Here.Y, Lane + 60.0), Here + FVector(0.0, 0.0, 200.0), FCollisionObjectQueryParams(ECC_WorldStatic), Params);
	}
	const UGTPRiverRecovery* River = GetWorld()->GetSubsystem<UGTPRiverRecovery>();
	// The cars of the others in the river are the river's (UGTPRiverRecovery).
	const bool bDrowns = (!Car || bHis) && River && River->IsInWater(Here);
	if (!GTPFallNet::IsGone(Seen, Settings) && !bDrowns)
	{
		return;
	}
	const TCHAR* const Why = bDrowns ? TEXT("in the river") : Seen.bGroundBelow ? TEXT("under the street") : TEXT("no ground under it");
	// Seen is gone with it.
	OthersSeen.Remove(&Other);
	if (bHis)
	{
		// The car he left, a mission's perhaps: at the last place he drove it over.
		const GTPFallNet::FPlace Fell{Here.X, Here.Y, Here.Z, static_cast<float>(Other.GetActorRotation().Yaw), true};
		for (int32 Index = Trail.Next(0, 0, Fell, Settings); Index >= 0; Index = Trail.Next(Index + 1, 0, Fell, Settings))
		{
			FVector At;
			if (IsGood(Trail.Back(Index), *Car, At))
			{
				Car->PlaceAt(At, Trail.Back(Index).Yaw, TEXT("brought back from a fall"));
				Held.AddUnique(Car);
				GTP_TRACE(LogGTPFall, TEXT("fall: %s, the car he left, %s at %s: put back at %s"), *Other.GetName(), Why, *Here.ToCompactString(), *At.ToCompactString());
				return;
			}
		}
	}
	GTP_TRACE(LogGTPFall, TEXT("fall: %s %s at %s: taken away"), *Other.GetName(), Why, *Here.ToCompactString());
	if (Car)
	{
		UGTPRiverRecovery::TakeAway(*Car);
	}
	else
	{
		if (const APawn* Walker = Cast<APawn>(&Other))
		{
			if (AController* Brain = Walker->GetController())
			{
				Brain->Destroy();
			}
		}
		Other.Destroy();
	}
}

// --- -FallTest --------------------------------------------------------------------------

void UGTPFallGuard::StepTest(APlayerController& PC, APawn& Pawn, float DeltaTime)
{
	constexpr int32 Falls = 4;
	static const TCHAR* const Names[Falls] = {TEXT("on foot, through the street"), TEXT("on foot, into the river"), TEXT("at the wheel, through the street"), TEXT("at the wheel, into the river")};
	TestTime += DeltaTime;
	const int32 Which = TestStep;
	if (Which >= Falls)
	{
		return;
	}
	ACharacter* Character = Cast<ACharacter>(&Pawn);
	AGTPVehicle* Car = Cast<AGTPVehicle>(&Pawn);
	if (bTestDropped)
	{
		if (Stage == EStage::Watch && TimesBack > TestBacks)
		{
			FHitResult Hit;
			const bool bStands = Ground(Pawn.GetActorLocation() + FVector(0.0, 0.0, 50.0), 300.f, &Pawn, Hit);
			const bool bGood = TestTime <= 3.f && bStands && (Which < 2 ? Character != nullptr : Car != nullptr && !Car->IsWrecked());
			TestGood += bGood ? 1 : 0;
			GTP_TRACE(LogGTPFall, TEXT("fall test: %s: %s, back after %.1f s, %s"), Names[Which], bGood ? TEXT("ok") : TEXT("FAILED"), TestTime, bStands ? TEXT("on the ground") : TEXT("NOT on the ground"));
		}
		else if (TestTime > 12.f)
		{
			Pawn.SetActorEnableCollision(true);
			GTP_TRACE(LogGTPFall, TEXT("fall test: %s: FAILED, not back after %.0f s, at %s"), Names[Which], TestTime, *Pawn.GetActorLocation().ToCompactString());
		}
		else
		{
			return;
		}
		bTestDropped = false;
		TestTime = 0.f;
		if (++TestStep == Falls)
		{
			GTP_TRACE(LogGTPFall, TEXT("fall test: %s %d/%d"), TestGood == Falls ? TEXT("PASS") : TEXT("FAIL"), TestGood, Falls);
			if (AGTPPlayerController* Player = Cast<AGTPPlayerController>(&PC); Player && FParse::Param(FCommandLine::Get(), TEXT("FallTestQuit")))
			{
				Player->QuitToDesktop();
			}
		}
		return;
	}
	if (Which >= 2 && !Car)
	{
		// The nearest spot beside a lane, and he gets in.
		if (Character && TestTime > 2.f && !TestCar.IsValid())
		{
			for (TActorIterator<AGTPTrafficNetwork> It(GetWorld()); It && !TestCar.IsValid(); ++It)
			{
				TestCar = It->SpawnParkedVehicle(FName(TEXT("GTPFallTest")), Character->GetActorLocation(), 15000.f);
			}
			if (TestCar.IsValid())
			{
				(void)TestCar->BeginEnter(Character, &PC);
			}
		}
		if (TestTime > 20.f)
		{
			GTP_TRACE(LogGTPFall, TEXT("fall test: no car to fall with, FAIL %d/%d"), TestGood, Falls);
			TestStep = Falls;
		}
		return;
	}
	if (Car && !bTestAtWheel)
	{
		bTestAtWheel = true;
		TestTime = 0.f;
	}
	// A few steps first, for a place to come back to.
	if (TestTime < (Which == 0 ? 11.f : 1.5f))
	{
		return;
	}
	if (TestTime < (Which == 0 ? 15.f : 4.5f))
	{
		if (Character)
		{
			Character->AddMovementInput(Character->GetActorForwardVector(), 1.f);
		}
		else if (Car && Car->GetMesh())
		{
			Car->GetMesh()->SetPhysicsLinearVelocity(Car->GetActorForwardVector().GetSafeNormal2D() * 600.0 + FVector(0.0, 0.0, Car->GetMesh()->GetPhysicsLinearVelocity().Z));
		}
		return;
	}
	if (Stage != EStage::Watch || !bHasSafeZ)
	{
		return;
	}
	TestBacks = TimesBack;
	FVector To = Pawn.GetActorLocation() - FVector(0.0, 0.0, 400.0);
	if (Which % 2 == 1)
	{
		const UGTPRiverRecovery* River = GetWorld()->GetSubsystem<UGTPRiverRecovery>();
		FVector Water;
		if (River && River->FindWater(Pawn.GetActorLocation(), Water))
		{
			To = Water + FVector(0.0, 0.0, 100.0 + (Character ? Character->GetCapsuleComponent()->GetScaledCapsuleHalfHeight() : 0.f));
		}
		else
		{
			GTP_TRACE(LogGTPFall, TEXT("fall test: no river in this map, through the street once more"));
		}
	}
	if (Character && Which == 0)
	{
		// The ground lets him through, as a hole in it would.
		Character->SetActorEnableCollision(false);
		Character->GetCharacterMovement()->SetMovementMode(MOVE_Falling);
	}
	else if (Character)
	{
		Character->SetActorLocation(To, false, nullptr, ETeleportType::TeleportPhysics);
		Character->GetCharacterMovement()->SetMovementMode(MOVE_Falling);
	}
	else if (Car)
	{
		Car->PlaceAt(To, static_cast<float>(Car->GetActorRotation().Yaw), TEXT("fall test"));
		Held.AddUnique(Car);
	}
	// Not sent there: the places he comes back to are kept.
	LastAt = Pawn.GetActorLocation();
	bTestDropped = true;
	TestTime = 0.f;
	GTP_TRACE(LogGTPFall, TEXT("fall test: %s, from %s"), Names[Which], *Pawn.GetActorLocation().ToCompactString());
}
