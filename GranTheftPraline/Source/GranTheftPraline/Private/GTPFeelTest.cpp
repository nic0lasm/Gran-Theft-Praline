#include "GTPFeelTest.h"

#include "Components/BoxComponent.h"
#include "Components/CapsuleComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "CollisionQueryParams.h"
#include "Engine/CollisionProfile.h"
#include "Engine/HitResult.h"
#include "Engine/SkeletalMesh.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/Character.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/WorldSettings.h"
#include "GTPCombatInput.h"
#include "GTPLog.h"
#include "GTPPlayerController.h"
#include "GTPShutIn.h"
#include "GTPTraffic.h"
#include "GTPVehicle.h"
#include "GTPWeapon.h"
#include "InputKeyEventArgs.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"

DEFINE_LOG_CATEGORY_STATIC(LogGTPFeel, Log, All);

namespace
{
	/** First sample at Share of the highest value or above it (s), -1 without. */
	float TimeTo(const TArray<TPair<float, float>>& Samples, float Share, float& OutMost)
	{
		OutMost = 0.f;
		for (const TPair<float, float>& Sample : Samples)
		{
			OutMost = FMath::Max(OutMost, Sample.Value);
		}
		for (const TPair<float, float>& Sample : Samples)
		{
			if (OutMost > 0.f && Sample.Value >= Share * OutMost)
			{
				return Sample.Key;
			}
		}
		return -1.f;
	}

	/** First sample at or under Limit (s), -1 without. */
	float TimeUnder(const TArray<TPair<float, float>>& Samples, float Limit)
	{
		for (const TPair<float, float>& Sample : Samples)
		{
			if (Sample.Value <= Limit)
			{
				return Sample.Key;
			}
		}
		return -1.f;
	}

	/** Last sample above Limit (s): from then on it stays under it. 0 when it never was above. */
	float TimeLastOver(const TArray<TPair<float, float>>& Samples, float Limit)
	{
		float Last = 0.f;
		for (const TPair<float, float>& Sample : Samples)
		{
			Last = Sample.Value > Limit ? Sample.Key : Last;
		}
		return Last;
	}

	constexpr float FloorHalfCm = 25000.f;
	constexpr float FloorHalfThickCm = 200.f;
	constexpr double FloorAboveCm = 20000.0;

	float SlipOf(const AGTPVehicle& Car)
	{
		const FVector Velocity = Car.GetVelocity();
		if (Velocity.Size2D() < 300.0)
		{
			return 0.f;
		}
		const FVector Nose = Car.GetActorForwardVector().GetSafeNormal2D();
		const FVector Heading = Velocity.GetSafeNormal2D();
		return static_cast<float>(FMath::RadiansToDegrees(FMath::Acos(FMath::Clamp(FVector::DotProduct(Nose, Heading), -1.0, 1.0))));
	}

	float YawRateOf(const AGTPVehicle& Car)
	{
		const USkeletalMeshComponent* Body = Car.GetMesh();
		return Body ? static_cast<float>(Body->GetPhysicsAngularVelocityInDegrees().Z) : 0.f;
	}
}

void UGTPFeelTest::Initialize(FSubsystemCollectionBase& Collection)
{
	Super::Initialize(Collection);
	if (FParse::Param(FCommandLine::Get(), TEXT("FeelTest")))
	{
		Handle = FTSTicker::GetCoreTicker().AddTicker(FTickerDelegate::CreateUObject(this, &UGTPFeelTest::Tick), 0.f);
	}
}

void UGTPFeelTest::Deinitialize()
{
	FTSTicker::GetCoreTicker().RemoveTicker(Handle);
	Super::Deinitialize();
}

AGTPPlayerController* UGTPFeelTest::GetController() const
{
	const UWorld* World = GetWorld();
	return World ? Cast<AGTPPlayerController>(World->GetFirstPlayerController()) : nullptr;
}

void UGTPFeelTest::Go(EStep Next)
{
	Step = Next;
	StepStart = GetWorld() ? GetWorld()->GetTimeSeconds() : 0.0;
	Samples.Reset();
}

void UGTPFeelTest::Press(const FKey& Key, bool bDown)
{
	AGTPPlayerController* PC = GetController();
	if (!PC || Down.Contains(Key) == bDown)
	{
		return;
	}
	if (bDown)
	{
		Down.Add(Key);
	}
	else
	{
		Down.Remove(Key);
	}
	PC->InputKey(FInputKeyEventArgs::CreateSimulated(Key, bDown ? EInputEvent::IE_Pressed : EInputEvent::IE_Released, bDown ? 1.f : 0.f));
}

void UGTPFeelTest::ReleaseAll()
{
	const TArray<FKey> Held = Down;
	for (const FKey& Key : Held)
	{
		Press(Key, false);
	}
}

void UGTPFeelTest::MakeFloor(const FVector& At)
{
	UWorld* World = GetWorld();
	AActor* Holder = World ? World->SpawnActor<AActor>() : nullptr;
	if (!Holder)
	{
		return;
	}
	Floor = At + FVector(0.0, 0.0, FloorAboveCm);
	UBoxComponent* Box = NewObject<UBoxComponent>(Holder, TEXT("FeelTestFloor"));
	Box->InitBoxExtent(FVector(FloorHalfCm, FloorHalfCm, FloorHalfThickCm));
	Box->SetCollisionProfileName(UCollisionProfile::BlockAll_ProfileName);
	Box->SetGenerateOverlapEvents(false);
	Box->CanCharacterStepUpOn = ECB_Yes;
	Box->SetWorldLocation(Floor - FVector(0.0, 0.0, FloorHalfThickCm));
	Holder->SetRootComponent(Box);
	Box->RegisterComponent();
	GTP_TRACE(LogGTPFeel, TEXT("feel: floor of %.0f m made at %s"), FloorHalfCm * 0.02f, *Floor.ToCompactString());
}

void UGTPFeelTest::MakeWalls(const ACharacter& Character, bool bPen, float AheadCm)
{
	AActor* Holder = GetWorld()->SpawnActor<AActor>();
	WallHolder = Holder;
	if (!Holder)
	{
		return;
	}
	constexpr double HalfThick = 5.0;
	const FVector Middle(Character.GetActorLocation().X, Character.GetActorLocation().Y, Floor.Z + 150.0);
	const double Room = Character.GetCapsuleComponent()->GetScaledCapsuleRadius() + 3.0;
	const double HalfWide = bPen ? Room + 2.0 * HalfThick : 300.0;
	for (int32 Index = 0; Index < (bPen ? 4 : 1); ++Index)
	{
		const FRotator Facing(0.0, Character.GetActorRotation().Yaw + 90.0 * Index, 0.0);
		UBoxComponent* Box = NewObject<UBoxComponent>(Holder, *FString::Printf(TEXT("FeelTestWall%d"), Index));
		Box->SetMobility(EComponentMobility::Static);
		Box->InitBoxExtent(FVector(HalfThick, HalfWide, 150.0));
		Box->SetCollisionProfileName(UCollisionProfile::BlockAll_ProfileName);
		Box->SetGenerateOverlapEvents(false);
		Box->SetRelativeLocationAndRotation(Middle + Facing.RotateVector(FVector(bPen ? Room + HalfThick : AheadCm, 0.0, 0.0)), Facing);
		Box->RegisterComponent();
	}
}

FString UGTPFeelTest::InHand(const ACharacter& Character) const
{
	const UGTPWeaponComponent* Weapon = Character.FindComponentByClass<UGTPWeaponComponent>();
	return Weapon && Weapon->IsDrawn() ? Weapon->GetWeaponKey().ToString() : FString(TEXT("fists"));
}

void UGTPFeelTest::Cruise(float Kmh, float WantedKmh)
{
	Press(Forward, Kmh < WantedKmh);
}

bool UGTPFeelTest::Tick(float DeltaTime)
{
	const UWorld* World = GetWorld();
	AGTPPlayerController* PC = GetController();
	if (!World || !PC || PC->IsPaused() || World->GetTimeSeconds() == LastTime)
	{
		return true;
	}
	LastTime = World->GetTimeSeconds();
	if (Step == EStep::Done)
	{
		return false;
	}
	if (ACharacter* Character = Cast<ACharacter>(PC->GetPawn()))
	{
		StepFoot(*Character);
	}
	else if (AGTPVehicle* Car = Cast<AGTPVehicle>(PC->GetPawn()))
	{
		StepCar(*Car);
	}
	return true;
}

void UGTPFeelTest::StepFoot(ACharacter& Character)
{
	AGTPPlayerController* PC = GetController();
	const float Since = static_cast<float>(LastTime - StepStart);
	const FVector Velocity = Character.GetVelocity();
	const float Speed = static_cast<float>(Velocity.Size2D());
	const double Metres = FVector::Dist2D(Character.GetActorLocation(), From) * 0.01;
	float Most = 0.f;
	if (Step != EStep::Wait && Step < EStep::GetIn)
	{
		// The view held straight ahead, as a hand on the mouse does: it swings behind the player on its own otherwise.
		PC->SetControlRotation(FRotator(-10.0, 0.0, 0.0));
	}
	switch (Step)
	{
	case EStep::Wait:
		// The streets and the body load first.
		if (LastTime > 12.0)
		{
			const bool bQwerty = PC->IsUsingQwerty();
			Forward = bQwerty ? EKeys::W : EKeys::Z;
			Back = EKeys::S;
			Left = bQwerty ? EKeys::A : EKeys::Q;
			Right = EKeys::D;
			GTP_TRACE(LogGTPFeel, TEXT("feel: start, %s at %s"), *Character.GetClass()->GetName(), *Character.GetActorLocation().ToCompactString());
			Home = Character.GetActorLocation();
			MakeFloor(Home);
			Character.TeleportTo(Floor + FVector(0.0, 0.0, Character.GetCapsuleComponent()->GetScaledCapsuleHalfHeight() + 5.0), FRotator::ZeroRotator, false, true);
			Go(EStep::FootSettle);
		}
		break;
	case EStep::FootSettle:
		if (Since > 2.f)
		{
			GTP_TRACE(LogGTPFeel, TEXT("feel: on the floor: %.0f cm above it, %s"), Character.GetActorLocation().Z - Floor.Z,
				Character.GetCharacterMovement()->IsMovingOnGround() ? TEXT("standing") : TEXT("NOT standing, the lines on foot are worth nothing"));
			From = Character.GetActorLocation();
			Press(Forward, true);
			Go(EStep::FootRun);
		}
		break;
	case EStep::FootRun:
		Samples.Emplace(Since, Speed);
		if (Since > 1.8f)
		{
			const float T = TimeTo(Samples, 0.9f, Most);
			GTP_TRACE(LogGTPFeel, TEXT("feel: foot run: 90 %% of %.0f cm/s after %.2f s, %.1f m in %.1f s"), Most, T, Metres, Since);
			TopSpeed = Most;
			From = Character.GetActorLocation();
			Press(Forward, false);
			Go(EStep::FootStop);
		}
		break;
	case EStep::FootStop:
		Samples.Emplace(Since, Speed);
		if (Since > 1.2f)
		{
			GTP_TRACE(LogGTPFeel, TEXT("feel: foot stop: under 20 cm/s after %.2f s, %.0f cm further"), TimeUnder(Samples, 20.f), Metres * 100.0);
			Press(Forward, true);
			Go(EStep::FootAgain);
		}
		break;
	case EStep::FootAgain:
		if (Since > 1.8f)
		{
			// Turned round from a run: the opposite key.
			Way = Velocity.GetSafeNormal2D();
			TopSpeed = Speed;
			Press(Forward, false);
			Press(Back, true);
			Go(EStep::FootTurn);
		}
		break;
	case EStep::FootTurn:
		Samples.Emplace(Since, static_cast<float>(-FVector::DotProduct(Velocity, Way)));
		if (Since > 1.5f)
		{
			const float T = TimeTo(Samples, 0.9f, Most);
			GTP_TRACE(LogGTPFeel, TEXT("feel: foot turn round: from %.0f cm/s one way to 90 %% of %.0f cm/s the other after %.2f s, the body %.0f deg off its way"), TopSpeed, Most, T,
				FMath::RadiansToDegrees(FMath::Acos(FMath::Clamp(FVector::DotProduct(Character.GetActorForwardVector(), Velocity.GetSafeNormal2D()), -1.0, 1.0))));
			ReleaseAll();
			Go(EStep::FootRest);
		}
		break;
	case EStep::FootRest:
		if (Since > 1.2f)
		{
			From = Character.GetActorLocation();
			Press(EKeys::LeftShift, true);
			Press(Forward, true);
			Go(EStep::FootSprint);
		}
		break;
	case EStep::FootSprint:
		Samples.Emplace(Since, Speed);
		if (Since > 2.f)
		{
			const float T = TimeTo(Samples, 0.9f, Most);
			GTP_TRACE(LogGTPFeel, TEXT("feel: foot sprint: 90 %% of %.0f cm/s after %.2f s, %.1f m in %.1f s"), Most, T, Metres, Since);
			ReleaseAll();
			Go(EStep::WheelTap);
		}
		break;
	case EStep::WheelTap:
		Press(EKeys::Tab, Since > 1.f && Since < 1.08f);
		if (Since > 1.6f)
		{
			GTP_TRACE(LogGTPFeel, TEXT("feel: weapon key tapped: %s in hand"), *InHand(Character));
			RealStart = FPlatformTime::Seconds();
			OpenAfter = -1.0;
			Go(EStep::WheelHold);
		}
		break;
	case EStep::WheelHold:
	{
		const double Real = FPlatformTime::Seconds() - RealStart;
		const UGTPCombatInput* Combat = PC->GetCombatInput();
		if (OpenAfter < 0.0 && Combat && Combat->GetWheel().IsOpen())
		{
			OpenAfter = Real;
			SlowedTo = GetWorld()->GetWorldSettings()->GetEffectiveTimeDilation();
		}
		Press(EKeys::Tab, Real < 1.0);
		Press(EKeys::MouseScrollDown, Real > 0.5 && Real < 0.6);
		if (Real > 2.0)
		{
			GTP_TRACE(LogGTPFeel, TEXT("feel: weapon key held: wheel open after %.2f s (-1: never), game at %.0f %%, one notch: %s in hand, game back at %.0f %%"),
				OpenAfter, SlowedTo * 100.f, *InHand(Character), GetWorld()->GetWorldSettings()->GetEffectiveTimeDilation() * 100.f);
			Press(EKeys::Two, true);
			Go(EStep::WheelKey);
		}
		break;
	}
	case EStep::WheelKey:
		if (Since > 1.f)
		{
			GTP_TRACE(LogGTPFeel, TEXT("feel: key 2: %s in hand"), *InHand(Character));
			Press(EKeys::Two, false);
			Press(EKeys::One, true);
			Go(EStep::WheelAway);
		}
		break;
	case EStep::WheelAway:
		if (Since > 1.f)
		{
			GTP_TRACE(LogGTPFeel, TEXT("feel: key 1: %s in hand"), *InHand(Character));
			ReleaseAll();
			FrenchKey = 0;
			FrenchLine.Reset();
			Go(EStep::WheelFrench);
		}
		break;
	case EStep::WheelFrench:
	{
		// The number row of a French keyboard, as the engine names it: second slot, third slot, and back to the fists.
		const FKey Row[] = {EKeys::E_AccentAigu, EKeys::Quote, EKeys::Ampersand};
		const TCHAR* const Typed[] = {TEXT("2"), TEXT("3"), TEXT("1")};
		Press(Row[FrenchKey], Since < 0.1f);
		if (Since > 1.f)
		{
			FrenchLine += FString::Printf(TEXT(" %s: %s in hand;"), Typed[FrenchKey], *InHand(Character));
			if (++FrenchKey < 3)
			{
				Go(EStep::WheelFrench);
				break;
			}
			GTP_TRACE(LogGTPFeel, TEXT("feel: French number row,%s"), *FrenchLine);
			ReleaseAll();
			// Walls first: a few steps, for him to have a place to go back to.
			Character.GetCharacterMovement()->StopMovementImmediately();
			Character.TeleportTo(Floor + FVector(6000.0, -6000.0, Character.GetCapsuleComponent()->GetScaledCapsuleHalfHeight() + 5.0), FRotator::ZeroRotator, false, true);
			From = Character.GetActorLocation();
			Press(Forward, true);
			Go(EStep::WallWalk);
		}
		break;
	}
	case EStep::WallWalk:
		if (Metres > 4.0 || Since > 4.f)
		{
			ReleaseAll();
			Go(EStep::WallStop);
		}
		break;
	case EStep::WallStop:
		if (Since > 1.f)
		{
			const UGTPShutInGuard* Guard = GetWorld()->GetSubsystem<UGTPShutInGuard>();
			PutBackBefore = Guard ? Guard->GetTimesPutBack() : 0;
			MakeWalls(Character, true, 0.f);
			From = Character.GetActorLocation();
			Press(Forward, true);
			Go(EStep::WallPen);
		}
		break;
	case EStep::WallPen:
	{
		const UGTPShutInGuard* Guard = GetWorld()->GetSubsystem<UGTPShutInGuard>();
		const bool bOut = Guard && Guard->GetTimesPutBack() > PutBackBefore;
		if (bOut || Since > 10.f)
		{
			GTP_TRACE(LogGTPFeel, TEXT("feel: shut in between four walls, one key held: %s after %.2f s (4 at most), %.1f m away"), bOut ? TEXT("out") : TEXT("STILL SHUT IN"), Since, Metres);
			ReleaseAll();
			if (AActor* Pen = WallHolder.Get())
			{
				Pen->Destroy();
			}
			// Then one wall in front of him, and he is moved to the other side of it, as if it had let him through.
			MakeWalls(Character, false, 80.f);
			PutBackBefore = Guard ? Guard->GetTimesPutBack() : 0;
			From = Character.GetActorLocation();
			Character.SetActorLocation(From + Character.GetActorForwardVector().GetSafeNormal2D() * 160.0, false, nullptr, ETeleportType::TeleportPhysics);
			Go(EStep::WallThrough);
		}
		break;
	}
	case EStep::WallThrough:
		if (Since > 0.5f)
		{
			const UGTPShutInGuard* Guard = GetWorld()->GetSubsystem<UGTPShutInGuard>();
			const bool bBack = Guard && Guard->GetTimesPutBack() > PutBackBefore;
			const double Ahead = FVector::DotProduct(Character.GetActorLocation() - From, Character.GetActorForwardVector().GetSafeNormal2D());
			GTP_TRACE(LogGTPFeel, TEXT("feel: let through a wall: %s, %.0f cm ahead of where he was (the wall is at 80), put back %d time(s) (1 wanted)"),
				bBack && Ahead < 80.0 ? TEXT("back on his side") : TEXT("LEFT BEHIND IT"), Ahead, Guard ? Guard->GetTimesPutBack() - PutBackBefore : 0);
			if (AActor* Plate = WallHolder.Get())
			{
				Plate->Destroy();
			}
			Hole = Floor + FVector(6000.0, 6000.0, 0.0);
			BoxIn(Character, Hole, nullptr);
			Go(EStep::ShutPlace);
		}
		break;
	case EStep::ShutPlace:
	{
		// The cars are held where they are put for half a second, then stand on their wheels.
		bool bHeld = false;
		for (const TWeakObjectPtr<AGTPVehicle>& Wall : Walls)
		{
			bHeld |= Wall.IsValid() && Wall->StepLaunchHold();
		}
		HoldBorrowed();
		if (Walls.Num() < 4)
		{
			GTP_TRACE(LogGTPFeel, TEXT("feel: shut in: %d car(s) made instead of 4, left out"), Walls.Num());
			BackHome(Character);
		}
		else if (!bHeld && Since > 2.f)
		{
			Character.GetCharacterMovement()->StopMovementImmediately();
			Character.TeleportTo(Hole + FVector(0.0, 0.0, Character.GetCapsuleComponent()->GetScaledCapsuleHalfHeight() + 5.0), FRotator::ZeroRotator, false, true);
			Go(EStep::ShutHold);
		}
		break;
	}
	case EStep::ShutHold:
		HoldBorrowed();
		if (Since > 0.5f)
		{
			const UGTPShutInGuard* Guard = GetWorld()->GetSubsystem<UGTPShutInGuard>();
			OpenedBefore = Guard ? Guard->GetTimesOpened() : 0;
			BorrowedFrom = Borrowed.IsValid() ? Borrowed->GetActorLocation() : FVector::ZeroVector;
			From = Character.GetActorLocation();
			Press(Forward, true);
			Go(EStep::ShutPush);
		}
		break;
	case EStep::ShutPush:
		// Out: past the car in front of him.
		if (Metres > 3.0 || Since > 10.f)
		{
			const UGTPShutInGuard* Guard = GetWorld()->GetSubsystem<UGTPShutInGuard>();
			const int32 LetThrough = Guard ? Guard->GetTimesOpened() - OpenedBefore : 0;
			const TCHAR* Ending = Metres > 3.0 ? TEXT("out") : TEXT("STILL SHUT IN");
			ReleaseAll();
			if (AGTPVehicle* Lent = Borrowed.Get())
			{
				GTP_TRACE(LogGTPFeel, TEXT("feel: shut in with the nose of a traffic car in front, one key held: %s after %.2f s (5 at most), %.1f m away, %s went back %.0f cm (100 at least), cars that let him through %d time(s) (0 wanted)"),
					Ending, Since, Metres, *Lent->GetName(), FVector::DotProduct(BorrowedFrom - Lent->GetActorLocation(), Lent->GetActorForwardVector()), LetThrough);
				BackHome(Character);
				break;
			}
			GTP_TRACE(LogGTPFeel, TEXT("feel: shut in between four standing cars, one key held: %s after %.2f s (5 at most), %.1f m away, cars that let him through %d time(s)"),
				Ending, Since, Metres, LetThrough);
			AGTPVehicle* Lent = Borrow();
			if (!Lent)
			{
				GTP_TRACE(LogGTPFeel, TEXT("feel: shut in: no traffic car near by to borrow, that round is left out"));
				BackHome(Character);
				break;
			}
			// Again, thirty metres off, with a driver in the car he pushes against.
			ClearBox();
			Hole = Floor + FVector(6000.0, 3000.0, 0.0);
			BoxIn(Character, Hole, Lent);
			Borrowed = Lent;
			Go(EStep::ShutPlace);
		}
		break;
	case EStep::GetIn:
		if (!bAsked && Since > 1.5f)
		{
			bAsked = true;
			double Nearest = TNumericLimits<double>::Max();
			for (TActorIterator<AGTPVehicle> It(GetWorld()); It; ++It)
			{
				const double Distance = FVector::DistSquared(It->GetActorLocation(), Character.GetActorLocation());
				if (Distance < Nearest && !It->GetDriver() && It->CanEnter(&Character))
				{
					Nearest = Distance;
					Wanted = *It;
				}
			}
			AGTPVehicle* Car = Wanted.Get();
			GTP_TRACE(LogGTPFeel, TEXT("feel: car %s, %.0f m away"), *GetNameSafe(Car), Car ? FMath::Sqrt(Nearest) * 0.01 : 0.0);
			if (!Car || !Car->BeginEnter(&Character, PC))
			{
				GTP_TRACE(LogGTPFeel, TEXT("feel: no car to get in, end"));
				Go(EStep::Done);
			}
		}
		else if (Since > 15.f)
		{
			GTP_TRACE(LogGTPFeel, TEXT("feel: still on foot after 15 s, end"));
			Go(EStep::Done);
		}
		break;
	default:
		// Out of the car in the middle of the runs.
		if (Since > 5.f)
		{
			GTP_TRACE(LogGTPFeel, TEXT("feel: on foot again before the end"));
			ReleaseAll();
			Go(EStep::Done);
		}
		break;
	}
	if (Step == EStep::Done && FParse::Param(FCommandLine::Get(), TEXT("FeelTestQuit")))
	{
		PC->QuitToDesktop();
	}
}

void UGTPFeelTest::BoxIn(const ACharacter& Character, const FVector& Middle, AGTPVehicle* InFront)
{
	UWorld* World = GetWorld();
	const AGTPVehicle* Model = nullptr;
	double Nearest = TNumericLimits<double>::Max();
	for (TActorIterator<AGTPVehicle> It(World); It; ++It)
	{
		const double Distance = FVector::DistSquared(It->GetActorLocation(), Home);
		if (Distance < Nearest)
		{
			Nearest = Distance;
			Model = *It;
		}
	}
	if (!Model)
	{
		return;
	}
	const double Half = Character.GetCapsuleComponent()->GetScaledCapsuleRadius() + 3.0;
	FActorSpawnParameters Params;
	Params.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn;
	for (int32 Index = 0; Index < 4; ++Index)
	{
		// Made apart, facing X, to be measured: then put on its side of the hole, turned by a quarter more than the last.
		const FVector Apart = Middle + FVector(2000.0 + 800.0 * Index, 3000.0, 100.0);
		// The last one is the one he pushes against. A borrowed car has its nose to him, so that it has to back off.
		const bool bBorrowed = InFront && Index == 3;
		if (bBorrowed)
		{
			InFront->PlaceAt(Apart, 0.f);
		}
		AGTPVehicle* Wall = bBorrowed ? InFront : World->SpawnActor<AGTPVehicle>(Model->GetClass(), Apart, FRotator::ZeroRotator, Params);
		if (!Wall || !Wall->GetMesh())
		{
			continue;
		}
		const FVector Offset = Wall->GetMesh()->Bounds.Origin - Wall->GetActorLocation();
		const FVector Extent = Wall->GetMesh()->Bounds.BoxExtent;
		const FRotator Quarter(0.0, 90.0 * Index, 0.0);
		const FVector Centre(Extent.X - Half, Half + Extent.Y, 0.0);
		const FRotator Facing(0.0, Quarter.Yaw + (bBorrowed ? 180.0 : 0.0), 0.0);
		const FVector At = Quarter.RotateVector(Centre) - Facing.RotateVector(FVector(Offset.X, Offset.Y, 0.0));
		Wall->PlaceAt(Middle + At, static_cast<float>(Facing.Yaw));
		Walls.Add(Wall);
	}
}

AGTPVehicle* UGTPFeelTest::Borrow()
{
	AGTPVehicle* Found = nullptr;
	double Nearest = TNumericLimits<double>::Max();
	for (TActorIterator<AGTPVehicle> It(GetWorld()); It; ++It)
	{
		const UGTPAIDriverComponent* Driver = It->FindComponentByClass<UGTPAIDriverComponent>();
		const USkeletalMesh* Shape = It->GetMesh() ? It->GetMesh()->GetSkeletalMeshAsset() : nullptr;
		// A car or a van really driven, on its wheels: not a bus.
		if (!Driver || !Shape || !Driver->IsDriving() || Driver->IsGhost() || !It->HasAIDriver() || It->IsWrecked() || It->GetActorUpVector().Z < 0.9
			|| Shape->GetBounds().BoxExtent.X > 320.0)
		{
			continue;
		}
		const double Distance = FVector::DistSquared(It->GetActorLocation(), Home);
		if (Distance < Nearest)
		{
			Nearest = Distance;
			Found = *It;
		}
	}
	if (!Found)
	{
		return nullptr;
	}
	const UGTPAIDriverComponent* Driver = Found->FindComponentByClass<UGTPAIDriverComponent>();
	LentLane = Driver->GetLane();
	LentPoint = Driver->GetLanePoint();
	LentYaw = static_cast<float>(Found->GetActorRotation().Yaw);
	LentGround = Found->GetActorLocation();
	FHitResult Hit;
	const FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPFeelTestLent), false, Found);
	if (GetWorld()->LineTraceSingleByObjectType(Hit, LentGround + FVector(0.0, 0.0, 100.0), LentGround - FVector(0.0, 0.0, 400.0), FCollisionObjectQueryParams(ECC_WorldStatic), Params))
	{
		LentGround = Hit.ImpactPoint;
	}
	return Found;
}

void UGTPFeelTest::HoldBorrowed()
{
	UGTPAIDriverComponent* Driver = Borrowed.IsValid() ? Borrowed->FindComponentByClass<UGTPAIDriverComponent>() : nullptr;
	if (Driver)
	{
		// Longer than the player pushes before the guard looks round.
		Driver->StandStill(1.f);
	}
}

void UGTPFeelTest::ClearBox()
{
	for (const TWeakObjectPtr<AGTPVehicle>& Wall : Walls)
	{
		AGTPVehicle* Car = Wall.Get();
		if (!Car)
		{
			continue;
		}
		// Back on its lane, still a ghost: the traffic wakes it once the place is clear.
		UGTPAIDriverComponent* Driver = Car == Borrowed.Get() && Car->HasAIDriver() ? Car->FindComponentByClass<UGTPAIDriverComponent>() : nullptr;
		if (!Driver || !Driver->PlaceGhost(LentLane, LentPoint, LentGround, LentYaw, 0.f))
		{
			Car->Destroy();
		}
	}
	Walls.Reset();
	Borrowed.Reset();
}

void UGTPFeelTest::BackHome(ACharacter& Character)
{
	ClearBox();
	Character.GetCharacterMovement()->StopMovementImmediately();
	Character.TeleportTo(Home, Character.GetActorRotation(), false, true);
	bAsked = false;
	Go(EStep::GetIn);
}

void UGTPFeelTest::NextRun()
{
	ReleaseAll();
	Run = static_cast<ERun>(static_cast<uint8>(Run) + 1);
	if (Run == ERun::Count)
	{
		GTP_TRACE(LogGTPFeel, TEXT("feel: done"));
		Go(EStep::Done);
		if (FParse::Param(FCommandLine::Get(), TEXT("FeelTestQuit")))
		{
			GetController()->QuitToDesktop();
		}
		return;
	}
	Go(EStep::Place);
	bAsked = false;
}

void UGTPFeelTest::StepCar(AGTPVehicle& Car)
{
	USkeletalMeshComponent* Body = Car.GetMesh();
	const float Since = static_cast<float>(LastTime - StepStart);
	const float Kmh = Car.GetSpeedKmh();
	const float Up = static_cast<float>(Car.GetActorUpVector().Z);
	const float Rate = YawRateOf(Car);
	const float RunKmh = Run == ERun::Corner50 || Run == ERun::Power50 || Run == ERun::Handbrake50 ? 50.f : (Run == ERun::Corner100 ? 100.f : 80.f);
	LeastUp = FMath::Min(LeastUp, Up);
	MostSlip = FMath::Max(MostSlip, SlipOf(Car));
	const float Yaw = static_cast<float>(Car.GetActorRotation().Yaw);
	Turned += static_cast<float>(FRotator::NormalizeAxis(Yaw - YawBefore));
	YawBefore = Yaw;
	float Most = 0.f;
	auto Lost = [this, &Car]() { return HealthBefore - Car.GetHealth(); };
	switch (Step)
	{
	case EStep::GetIn:
		if (Since > 1.f && Car.IsEngineRunning())
		{
			Run = ERun::Launch;
			bAsked = false;
			Go(EStep::Place);
		}
		break;
	case EStep::Place:
		if (!bAsked)
		{
			bAsked = true;
			Car.PlaceAt(Floor + FVector(-18000.0, -10000.0, 0.0), 0.f);
			return;
		}
		if (Car.StepLaunchHold())
		{
			return;
		}
		Go(EStep::Settle);
		break;
	case EStep::Settle:
		if (Since < 1.5f)
		{
			return;
		}
		LeastUp = 1.f;
		MostSlip = 0.f;
		Turned = 0.f;
		HealthBefore = Car.GetHealth();
		From = Car.GetActorLocation();
		Press(Forward, true);
		if (Run == ERun::Launch)
		{
			Go(EStep::Launch);
		}
		else if (Body)
		{
			// Sent off at the speed of the run, the wheels catch up in the half second before the key.
			Body->SetPhysicsLinearVelocity(Car.GetActorForwardVector() * (RunKmh / 0.036f));
			Go(Run == ERun::Slalom80 ? EStep::Slalom : (Run == ERun::Handbrake50 ? EStep::Handbrake : EStep::Hold));
		}
		break;
	case EStep::Launch:
		if (Kmh >= 50.f || Since > 12.f)
		{
			GTP_TRACE(LogGTPFeel, TEXT("feel: car launch: %.0f km/h after %.2f s, %.0f m, up.Z %.2f"), Kmh, Since,
				FVector::Dist2D(From, Car.GetActorLocation()) * 0.01, LeastUp);
			From = Car.GetActorLocation();
			Press(Forward, false);
			Press(Back, true);
			TopSpeed = Kmh;
			Go(EStep::Brake);
		}
		break;
	case EStep::Brake:
		if (Kmh < 2.f || Since > 8.f)
		{
			GTP_TRACE(LogGTPFeel, TEXT("feel: car brake: from %.0f km/h to %.0f in %.2f s and %.1f m, up.Z %.2f"), TopSpeed, Kmh, Since,
				FVector::Dist2D(From, Car.GetActorLocation()) * 0.01, LeastUp);
			NextRun();
		}
		break;
	case EStep::Hold:
		if (Run != ERun::Power50 || Since < 0.6f)
		{
			Cruise(Kmh, RunKmh);
		}
		else
		{
			Press(Forward, true);
		}
		if (Since < 0.6f)
		{
			TopSpeed = Kmh;
			MostSlip = 0.f;
			return;
		}
		Press(Right, true);
		Samples.Emplace(Since - 0.6f, Rate);
		if (Since > 1.8f)
		{
			const float T = TimeTo(Samples, 0.9f, Most);
			GTP_TRACE(LogGTPFeel, TEXT("feel: car corner at %.0f km/h%s, key held 1.2 s (then %.0f km/h): %.0f deg/s, 90 %% after %.2f s, turned %.0f deg, slip up to %.0f deg, up.Z %.2f, health lost %.0f"),
				TopSpeed, Run == ERun::Power50 ? TEXT(", throttle held") : TEXT(""), Kmh, Most, T, Turned, MostSlip, LeastUp, Lost());
			RateHeld = Rate;
			Press(Right, false);
			Go(EStep::Release);
		}
		break;
	case EStep::Release:
		Samples.Emplace(Since, FMath::Abs(Rate));
		if (Since > 1.2f)
		{
			GTP_TRACE(LogGTPFeel, TEXT("feel: car straight again: from %.0f deg/s to a tenth after %.2f s, up.Z %.2f, health lost %.0f"), RateHeld,
				TimeUnder(Samples, FMath::Max(3.f, FMath::Abs(RateHeld) * 0.1f)), LeastUp, Lost());
			NextRun();
		}
		break;
	case EStep::Slalom:
	{
		Cruise(Kmh, RunKmh);
		if (Since < 0.6f)
		{
			return;
		}
		const int32 Half = FMath::FloorToInt32((Since - 0.6f) / 0.5f);
		Press(Right, Half % 2 == 0 && Half < 6);
		Press(Left, Half % 2 == 1 && Half < 6);
		if (Since > 4.6f)
		{
			GTP_TRACE(LogGTPFeel, TEXT("feel: car slalom from 80 km/h, right and left three times: %.0f km/h, off by %.0f deg at the end, slip up to %.0f deg, up.Z %.2f, health lost %.0f"),
				Kmh, Turned, MostSlip, LeastUp, Lost());
			NextRun();
		}
		break;
	}
	case EStep::Handbrake:
		if (Since < 0.6f)
		{
			Cruise(Kmh, RunKmh);
			return;
		}
		Press(Forward, false);
		Press(Right, true);
		Press(EKeys::SpaceBar, true);
		if (Since > 1.5f)
		{
			Press(EKeys::SpaceBar, false);
			Press(Right, false);
			Press(Forward, true);
			RateHeld = Turned;
			Go(EStep::Recover);
		}
		break;
	case EStep::Recover:
		Samples.Emplace(Since, SlipOf(Car));
		if (Since > 2.5f)
		{
			GTP_TRACE(LogGTPFeel, TEXT("feel: car handbrake turn from 50 km/h: %.0f deg in 0.9 s, %.0f deg in all, slip up to %.0f deg and under 10 for good after %.2f s, then %.0f km/h, up.Z %.2f, health lost %.0f"),
				RateHeld, Turned, MostSlip, TimeLastOver(Samples, 10.f), Kmh, LeastUp, Lost());
			NextRun();
		}
		break;
	default:
		break;
	}
}
