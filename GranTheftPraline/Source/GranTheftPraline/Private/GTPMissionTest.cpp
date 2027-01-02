#include "GTPMissionTest.h"

#include "CollisionQueryParams.h"
#include "CollisionShape.h"
#include "Components/CapsuleComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/HitResult.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/Character.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "ChaosVehicleMovementComponent.h"
#include "GTPFlightPedals.h"
#include "GTPHealth.h"
#include "GTPLog.h"
#include "GTPMissionSubsystem.h"
#include "GTPPedestrians.h"
#include "GTPPlayerController.h"
#include "GTPStory.h"
#include "GTPVehicle.h"
#include "GTPVehicleInteractionComponent.h"
#include "GTPWalkRoute.h"
#include "GTPWallet.h"
#include "GTPWanted.h"
#include "InputKeyEventArgs.h"
#include "Kismet/GameplayStatics.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"

DEFINE_LOG_CATEGORY_STATIC(LogGTPMissionTest, Log, All);

namespace
{
	constexpr double FirstWait = 12.0;
	/** Longest walk to a start, longest wait for its offer (an activity rests 60 s after it was done), longest play (s). */
	constexpr double LongestWalk = 420.0;
	constexpr double LongestOffer = 90.0;
	constexpr double LongestPlay = 700.0;
	constexpr double NearStartCm = 6000.0;
	/** In the chase for this long before it goes wrong (s), and how long he waits at most for the police to take him. */
	constexpr double TripAfter = 8.0;
	constexpr double LongestArrest = 90.0;
	/** Past a queue: this much free beside it (m), this fast, this long at most, and not again before that (s). */
	constexpr float PassRoomM = 18.f;
	constexpr float PassKmh = 18.f;
	constexpr double LongestPass = 14.0;
	constexpr double NextPassAfter = 3.0;
	/** With the police after him he stops this much further from the car ahead (m), to be able to turn out. */
	constexpr float PassGapM = 3.5f;
	/** This near the hideout the police are after him, whatever happened on the way (cm). */
	constexpr double ChasedInCm = 6000.0;
	/** The slowing down before a stop (cm/s2). */
	constexpr double SlowsBy = 350.0;
	/** Held up for this long he does something about it; with less than PressingClock on the clock, in a queue too (s). */
	constexpr double HeldUpAfter = 4.0;
	constexpr float PressingClock = 180.f;
	/** The way is walked from point to point; one is reached this near (cm). */
	constexpr double PointReachedCm = 120.0;
	constexpr int32 MostWalkTries = 30;
	/** Dead, his pelvis is lower than this (cm): standing it is at 95, over a kerb or on somebody's legs well under. */
	constexpr float MostLyingCm = 75.f;
	constexpr double TurnsRound[] = {0.0, 45.0, -45.0, 90.0, -90.0, 135.0, -135.0, 180.0};
}

void UGTPMissionTest::Initialize(FSubsystemCollectionBase& Collection)
{
	Super::Initialize(Collection);
	if (FParse::Param(FCommandLine::Get(), TEXT("MissionTest")))
	{
		FParse::Value(FCommandLine::Get(), TEXT("MissionTestRuns="), Rounds);
		FParse::Value(FCommandLine::Get(), TEXT("MissionTestOnly="), Only);
		FParse::Value(FCommandLine::Get(), TEXT("MissionTestPatience="), LongestInQueue);
		FParse::Value(FCommandLine::Get(), TEXT("MissionTestKmh="), DriveKmh);
		DriveKmh = FMath::Clamp(DriveKmh, 10.f, 90.f);
		int32 Pass = 1;
		FParse::Value(FCommandLine::Get(), TEXT("MissionTestPass="), Pass);
		bPasses = Pass != 0;
		int32 Trips = 1;
		FParse::Value(FCommandLine::Get(), TEXT("MissionTestTrips="), Trips);
		bTrips = Trips != 0;
		bQuit = FParse::Param(FCommandLine::Get(), TEXT("MissionTestQuit"));
		Rounds = FMath::Clamp(Rounds, 1, 50);
		Handle = FTSTicker::GetCoreTicker().AddTicker(FTickerDelegate::CreateUObject(this, &UGTPMissionTest::Tick), 0.f);
	}
}

void UGTPMissionTest::Deinitialize()
{
	FTSTicker::GetCoreTicker().RemoveTicker(Handle);
	Super::Deinitialize();
}

AGTPPlayerController* UGTPMissionTest::GetController() const
{
	const UWorld* World = GetWorld();
	return World ? Cast<AGTPPlayerController>(World->GetFirstPlayerController()) : nullptr;
}

double UGTPMissionTest::Since() const
{
	return LastTime - PhaseStart;
}

void UGTPMissionTest::Go(EPhase Next)
{
	Phase = Next;
	PhaseStart = LastTime;
	NextKey = LastTime;
	KeyTries = 0;
	Way.Reset();
	WayPoint = 0;
	WalkTries = 0;
	RoundUntil = 0.0;
}

void UGTPMissionTest::TapKey(const FKey& Key)
{
	LetKeyGo();
	if (AGTPPlayerController* PC = GetController())
	{
		KeyDown = Key;
		KeyUpAt = LastTime + 0.1;
		PC->InputKey(FInputKeyEventArgs::CreateSimulated(Key, EInputEvent::IE_Pressed, 1.f));
	}
}

void UGTPMissionTest::LetKeyGo()
{
	AGTPPlayerController* PC = GetController();
	if (PC && KeyDown.IsValid())
	{
		PC->InputKey(FInputKeyEventArgs::CreateSimulated(KeyDown, EInputEvent::IE_Released, 0.f));
	}
	KeyDown = FKey();
}

void UGTPMissionTest::NextPlay()
{
	++Turn;
	if (Turn >= Ids.Num() && Aim == EAim::Finish)
	{
		Turn = 0;
		if (++Round >= Rounds)
		{
			Aim = EAim::GiveUp;
		}
	}
	else if (Aim == EAim::GiveUp)
	{
		Aim = EAim::Death;
		Turn = 0;
	}
	else if (Aim == EAim::Death)
	{
		Over();
		return;
	}
	if (Aim != EAim::Finish)
	{
		// The one played on foot when there is one: nothing else than the keys and the death is looked at.
		Turn = FMath::Max(0, Ids.IndexOfByKey(FName(TEXT("act_courier"))));
	}
	Go(EPhase::Leave);
}

void UGTPMissionTest::Finish(bool bOk, const FString& Why)
{
	const FString Id = Ids.IsValidIndex(Turn) ? Ids[Turn].ToString() : FString();
	if (Aim == EAim::Finish)
	{
		const UGTPWalletSubsystem* Wallet = UGTPWalletSubsystem::Get(this);
		const int32 Paid = Wallet ? Wallet->GetMoney() - MoneyBefore : 0;
		if (bOk)
		{
			++Wins.FindOrAdd(Ids[Turn]);
			GTP_TRACE(LogGTPMissionTest, TEXT("mission test: %s %d/%d done in %.0f s, %.0f s of them from the chase to the new try, paid %d euros"), *Id, Round + 1, Rounds, LastTime - PlayStart, LostOnPurpose, Paid);
		}
		else
		{
			const APawn* Pawn = GetController() ? GetController()->GetPawn() : nullptr;
			GTP_TRACE(LogGTPMissionTest, TEXT("mission test: %s %d/%d FAILED: %s, at %s"), *Id, Round + 1, Rounds, *Why, Pawn ? *Pawn->GetActorLocation().ToCompactString() : TEXT("-"));
		}
	}
	else
	{
		(Aim == EAim::GiveUp ? bGiveUpOk : bDeathOk) = bOk;
		GTP_TRACE(LogGTPMissionTest, TEXT("mission test: %s %s%s"), Aim == EAim::GiveUp ? TEXT("give up") : TEXT("death"), bOk ? TEXT("ok") : TEXT("FAILED: "), bOk ? TEXT("") : *Why);
	}
	if (UGTPMissionSubsystem* Missions = UGTPMissionSubsystem::Get(this); Missions && Missions->HasActiveMission())
	{
		Missions->AbortMission();
	}
	NextPlay();
}

void UGTPMissionTest::Over()
{
	int32 Won = 0;
	for (const FName& Id : Ids)
	{
		const int32 Done = Wins.FindRef(Id);
		Won += Done;
		GTP_TRACE(LogGTPMissionTest, TEXT("mission test: %s %d/%d %s"), *Id.ToString(), Done, Rounds, Done == Rounds ? TEXT("done") : TEXT("NOT SURE"));
	}
	GTP_TRACE(LogGTPMissionTest, TEXT("mission test: over, %d/%d plays done, give up %s, death %s"), Won, Ids.Num() * Rounds, bGiveUpOk ? TEXT("ok") : TEXT("FAILED"), bDeathOk ? TEXT("ok") : TEXT("FAILED"));
	int32 NumTaken = 0;
	FString Causes;
	for (const TPair<FString, int32>& Each : Taken)
	{
		NumTaken += Each.Value;
		Causes += FString::Printf(TEXT("%s%s=%d"), Causes.IsEmpty() ? TEXT("") : TEXT(", "), *Each.Key, Each.Value);
	}
	GTP_TRACE(LogGTPMissionTest, TEXT("mission test: %d car(s) taken off the road before him, %d of them with the clock running, %d by his own choice after %.0f s in a queue; the first car of the queue stood for: %s; queues waited out: %d, longest %.0f s"),
		NumTaken, TakenOnClock, NumTaken - TakenOnClock, LongestInQueue, Causes.IsEmpty() ? TEXT("none") : *Causes, QueuesWaited, LongestStood);
	GTP_TRACE(LogGTPMissionTest, TEXT("mission test: with the police after him, %d queue(s) passed of %d tried"), PassesDone, PassesTried);
	Go(EPhase::Done);
	if (bQuit)
	{
		if (AGTPPlayerController* PC = GetController())
		{
			PC->ConsoleCommand(TEXT("quit"));
		}
	}
}

FVector UGTPMissionTest::FreeWay(const ACharacter& Character, const FVector& Towards)
{
	const UCapsuleComponent* Capsule = Character.GetCapsuleComponent();
	const UCharacterMovementComponent* Movement = Character.GetCharacterMovement();
	const UWorld* World = GetWorld();
	if (!Capsule || !Movement || !World)
	{
		return Towards;
	}
	// His own shape without what he steps over.
	const float StepUp = Movement->MaxStepHeight;
	const float Radius = Capsule->GetScaledCapsuleRadius();
	const FCollisionShape Shape = FCollisionShape::MakeCapsule(Radius, FMath::Max(Radius, Capsule->GetScaledCapsuleHalfHeight() - StepUp * 0.5f));
	const FVector From = Character.GetActorLocation() + FVector(0.0, 0.0, StepUp * 0.5 + 2.0);
	const FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPMissionTestRound), false, &Character);
	const FCollisionResponseParams Responses(Capsule->GetCollisionResponseToChannels());
	// One side then the other, try after try: the same corner is not walked into for ever.
	const double Side = WalkTries % 2 == 0 ? 1.0 : -1.0;
	for (const double Angle : TurnsRound)
	{
		const FVector Try = FRotator(0.0, Angle * Side, 0.0).RotateVector(Towards);
		FHitResult Hit;
		const bool bHit = World->SweepSingleByChannel(Hit, From, From + Try * 80.0, FQuat::Identity, Capsule->GetCollisionObjectType(), Shape, Params, Responses);
		if (Angle == 0.0)
		{
			WalkBlocker = bHit ? FString::Printf(TEXT("%s (%s)"), *GetNameSafe(Hit.GetActor()), *GetNameSafe(Hit.GetComponent())) : FString(TEXT("nothing seen"));
		}
		else if (!bHit)
		{
			return Try;
		}
	}
	return -Towards;
}

UGTPMissionTest::EWalk UGTPMissionTest::WalkTo(ACharacter& Character, const FVector& Goal, float RadiusCm)
{
	const FVector At = Character.GetActorLocation();
	if (FVector::Dist2D(At, Goal) <= RadiusCm)
	{
		return EWalk::There;
	}
	if (Way.Num() == 0 || FVector::Dist2D(Goal, WayGoal) > 200.0)
	{
		if (!bWalkwaysRead)
		{
			bWalkwaysRead = true;
			const int32 Edges = UGTPPedestrianSubsystem::LoadWalkwaysFromCsv(UGTPPedestrianSubsystem::WalkwaysFileFor(UGameplayStatics::GetCurrentLevelName(GetWorld(), true)), Walkways);
			GTP_TRACE(LogGTPMissionTest, TEXT("mission test: %d walkways read"), Edges);
		}
		Way.Reset();
		for (const GTPWalk::FPoint& Point : GTPWalkRoute::Way(Walkways, {static_cast<float>(At.X), static_cast<float>(At.Y)}, {static_cast<float>(Goal.X), static_cast<float>(Goal.Y)}))
		{
			Way.Add(FVector(Point.X, Point.Y, At.Z));
		}
		WayPoint = 0;
		WayGoal = Goal;
		WalkTries = 0;
		LeastLeft = TNumericLimits<float>::Max();
		NextWalkLook = LastTime + 1.0;
		LookedFrom = At;
	}
	while (WayPoint < Way.Num() - 1 && FVector::Dist2D(At, Way[WayPoint]) < PointReachedCm)
	{
		++WayPoint;
	}
	const FVector Towards = (Way[WayPoint] - At).GetSafeNormal2D();
	if (LastTime >= NextWalkLook)
	{
		NextWalkLook = LastTime + 1.0;
		double Left = FVector::Dist2D(At, Way[WayPoint]);
		for (int32 Index = WayPoint; Index + 1 < Way.Num(); ++Index)
		{
			Left += FVector::Dist2D(Way[Index], Way[Index + 1]);
		}
		if (Left < LeastLeft - 300.0)
		{
			LeastLeft = static_cast<float>(Left);
			WalkTries = 0;
		}
		const bool bHeld = FVector::Dist2D(At, LookedFrom) < 60.0;
		LookedFrom = At;
		if (bHeld && LastTime >= RoundUntil)
		{
			RoundWay = FreeWay(Character, Towards);
			// Longer each time, so that he gets past the end of what is wider than a step aside.
			RoundUntil = LastTime + FMath::Min(0.7 + 0.25 * WalkTries, 3.5);
			++WalkTries;
			if (WalkTries % 6 == 0 && WayPoint < Way.Num() - 1)
			{
				++WayPoint; // that point stands in something: on to the next one
			}
			if (WalkTries > MostWalkTries)
			{
				return EWalk::Stuck;
			}
		}
	}
	if (AGTPPlayerController* PC = GetController())
	{
		// He looks where he goes: the car the key takes depends on it.
		PC->SetControlRotation(FMath::RInterpTo(PC->GetControlRotation(), FRotator(-10.0, Towards.Rotation().Yaw, 0.0), GetWorld()->GetDeltaSeconds(), 4.f));
	}
	Character.AddMovementInput(LastTime < RoundUntil ? RoundWay : Towards, 1.f);
	return EWalk::Going;
}

void UGTPMissionTest::Pedals(AGTPVehicle& Car, float Throttle, float Brake, float Steering, bool bReverse) const
{
	if (UChaosVehicleMovementComponent* Move = Car.GetVehicleMovementComponent())
	{
		// The brake brakes; reverse only when it is asked (UGTPDemoRoute::DriveInputs).
		Move->bReverseAsBrake = bReverse;
		if (!bReverse && Throttle > 0.05f && Move->GetCurrentGear() <= 0 && FMath::Abs(Car.GetSpeedKmh()) < 3.f)
		{
			Move->SetTargetGear(1, true);
		}
		Move->SetThrottleInput(Throttle);
		Move->SetBrakeInput(Brake);
		Move->SetSteeringInput(Steering);
		Move->SetHandbrakeInput(false);
		Car.NoteScriptedSteering();
	}
}

void UGTPMissionTest::LeaveCar(AGTPVehicle& Car)
{
	Pedals(Car, 0.f, 0.f, 0.f, true); // as AGTPVehicle::PossessedBy sets them
	TapKey(EKeys::F);
}

bool UGTPMissionTest::WaitsInQueue(const AGTPVehicle& Other) const
{
	// Thirty seconds of red light were nine cars taken away, one every six seconds (26 December). A player stays behind them.
	const bool bPressed = ClockLeft >= 0.f && ClockLeft < PressingClock;
	return !bPressed && Other.HasAIDriver() && LastTime - (QueueSince > 0.0 ? QueueSince : SlowSince) < LongestInQueue;
}

double UGTPMissionTest::LeaveQueue()
{
	const double Stood = QueueSince > 0.0 ? LastTime - QueueSince : 0.0;
	LongestStood = FMath::Max(LongestStood, Stood);
	QueueSince = 0.0;
	return Stood;
}

float UGTPMissionTest::FreeBeside(const AGTPVehicle& Car, float To) const
{
	// A car's box over the height of a kerb, from beside him forwards. Anything in it counts: a wall, a post, a car, a person.
	FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPMissionTestPass), false, &Car);
	Params.AddIgnoredActor(Car.GetDriver());
	const FVector Along = Car.GetActorForwardVector().GetSafeNormal2D();
	const FVector From = Car.GetActorLocation() + Car.GetActorRightVector().GetSafeNormal2D() * To + Along * 250.0 + FVector(0.0, 0.0, 95.0);
	constexpr double Reach = 3000.0;
	FHitResult Hit;
	const bool bHit = GetWorld()->SweepSingleByObjectType(Hit, From, From + Along * Reach, Along.Rotation().Quaternion(), FCollisionObjectQueryParams(FCollisionObjectQueryParams::InitType::AllObjects),
		FCollisionShape::MakeBox(FVector(100.0, 105.0, 55.0)), Params);
	return static_cast<float>(bHit ? Hit.Distance : Reach) / 100.f;
}

bool UGTPMissionTest::FindWayPast(const AGTPVehicle& Car, float& OutAside) const
{
	float Most = PassRoomM;
	bool bFound = false;
	for (const float To : {-300.f, 300.f, -380.f, 380.f, -460.f, 460.f})
	{
		if (const float Free = FreeBeside(Car, To); Free > Most)
		{
			Most = Free;
			OutAside = To;
			bFound = true;
		}
	}
	return bFound;
}

void UGTPMissionTest::DriveTo(AGTPVehicle& Car, const FVector& Goal)
{
	const FVector At = Car.GetActorLocation();
	const float Yaw = static_cast<float>(Car.GetActorRotation().Yaw);
	const float Kmh = Car.GetSpeedKmh();
	if (AtWheelSince <= 0.0)
	{
		AtWheelSince = LastTime;
		SlowSince = 0.0;
		QueueSince = 0.0;
		BackUntil = 0.0;
		HeldUps = 0;
		Aside = 0.f;
		NextPass = 0.0;
		NextJoin = 0.0;
		JoinYaw = Yaw;
		Follower = FGTPLaneFollower();
		Follower.bRouteToGoal = true;
		Follower.bIgnoreLaneLimit = true;
		// On the street that ends at the edge of the map west of place Bellecour he went to its end again and again.
		Follower.bGoesOnOnly = true;
	}
	TActorIterator<AGTPTrafficNetwork> Network(GetWorld());
	if (LastTime < BackUntil)
	{
		Pedals(Car, 0.f, 0.8f, -BackSteer, true);
		return;
	}
	Follower.SetGoal(Goal);
	if (!Follower.IsActive() && LastTime >= NextJoin && Network)
	{
		NextJoin = LastTime + 0.5;
		FVector Join;
		if (Follower.StartNear(*Network, At, Yaw, 900.f))
		{
			GTP_TRACE(LogGTPMissionTest, TEXT("mission test: on lane %d"), Follower.GetLane());
		}
		else if (Network->FindJoinPoint(At, 60000.f, 1500.f, Join, true))
		{
			JoinYaw = static_cast<float>((Join - At).Rotation().Yaw);
		}
	}
	// The police behind and a queue ahead: he does not wait to be arrested (27 December, twice at the same red light).
	const UGTPWantedComponent* Police = UGTPWantedComponent::Find(this);
	const bool bChased = bPasses && Police && Police->GetStars() > 0;
	if (Aside != 0.f)
	{
		const double Gone = FVector::Dist2D(At, PassFrom);
		const bool bPast = Gone > 1000.0 && FreeBeside(Car, -Aside) > PassRoomM;
		const bool bHeld = LastTime - PassSince > 4.0 && FMath::Abs(Kmh) < 1.f;
		if (bPast || bHeld || LastTime - PassSince > LongestPass)
		{
			PassesDone += bPast ? 1 : 0;
			GTP_TRACE(LogGTPMissionTest, TEXT("mission test: %s after %.0f m and %.0f s"), bPast ? TEXT("past the queue") : TEXT("NOT past the queue"), Gone / 100.0, LastTime - PassSince);
			Aside = 0.f;
			NextPass = LastTime + NextPassAfter;
			if (!bPast && Gone < 100.0)
			{
				// His nose is against it: straight back first, else he turns his wheels there until he is arrested.
				GTP_TRACE(LogGTPMissionTest, TEXT("mission test: he has not moved, straight back first"));
				BackUntil = LastTime + 1.8;
				BackSteer = 0.f;
				NextPass = BackUntil + 0.3;
			}
		}
		SlowSince = 0.0;
	}
	else if (bChased && Follower.IsActive() && LastTime - AtWheelSince > 3.0 && LastTime >= NextPass && FMath::Abs(Kmh) < 4.f)
	{
		NextPass = LastTime + 1.0;
		AActor* Before = nullptr;
		UGTPAIDriverComponent::ProbeAhead(&Car, 1000.f, 90.f, &Before);
		float Beside = 0.f;
		if (Cast<AGTPVehicle>(Before) && FindWayPast(Car, Beside))
		{
			Aside = Beside;
			PassRight = Car.GetActorRightVector().GetSafeNormal2D();
			PassSince = LastTime;
			PassFrom = At;
			++PassesTried;
			GTP_TRACE(LogGTPMissionTest, TEXT("mission test: %d star(s) and a queue at %s, he passes it on the %s, %.1f m aside"), Police->GetStars(), *At.ToCompactString(),
				Beside < 0.f ? TEXT("left") : TEXT("right"), FMath::Abs(Beside) / 100.f);
		}
		else if (Cast<AGTPVehicle>(Before))
		{
			GTP_TRACE(LogGTPMissionTest, TEXT("mission test: %d star(s) and a queue at %s, no way past it: free for %.0f m ahead on the left, %.0f m on the right"), Police->GetStars(), *At.ToCompactString(),
				FreeBeside(Car, -380.f), FreeBeside(Car, 380.f));
		}
	}
	// Held up: behind the traffic he waits as a player does, unless the clock presses. Else he backs off with the wheels
	// turned; what still stands there of the traffic then goes, the rest is said.
	if (Aside == 0.f && LastTime - AtWheelSince > 3.0 && FMath::Abs(Kmh) < 3.f)
	{
		SlowSince = SlowSince <= 0.0 ? LastTime : SlowSince;
		AActor* Ahead = nullptr;
		if (LastTime - SlowSince > HeldUpAfter)
		{
			UGTPAIDriverComponent::ProbeAhead(&Car, 1100.f, 90.f, &Ahead);
		}
		AGTPVehicle* Other = Cast<AGTPVehicle>(Ahead);
		if (Other && WaitsInQueue(*Other))
		{
			// His pedals go on as on the road, so that he follows it when it leaves; what holds him up after that counts anew.
			QueueSince = QueueSince > 0.0 ? QueueSince : SlowSince;
			SlowSince = LastTime - HeldUpAfter * 0.5;
		}
		else if (LastTime - SlowSince > HeldUpAfter)
		{
			const double Stood = FMath::Max(LeaveQueue(), LastTime - SlowSince);
			++HeldUps;
			FString Said;
			const UGTPAIDriverComponent* Head = Other && Network ? Network->FindQueueHead(Other, &Said) : nullptr;
			const FString Cause = !Head ? FString(TEXT("something else")) : (Head->GetLimit() == GTPTrafficStop::ELimit::RedLight ? FString(TEXT("a red light"))
				: (Head->GetLimit() == GTPTrafficStop::ELimit::Junction ? FString(TEXT("a junction in use"))
				: (Head->GetLimit() == GTPTrafficStop::ELimit::PersonAhead ? FString(TEXT("a person")) : FString(TEXT("something else")))));
			const bool bTaken = (HeldUps >= 2 || Stood > 2.0 * HeldUpAfter) && Other && Network && Other->HasAIDriver() && Network->Recycle(Other);
			GTP_TRACE(LogGTPMissionTest, TEXT("mission test: held up at %s by %s%s after %.0f s%s%s"), *At.ToCompactString(), Ahead ? *Ahead->GetName() : TEXT("something fixed"),
				bTaken ? TEXT(", taken off the road") : TEXT(", backing off"), Stood, Said.IsEmpty() ? TEXT("") : TEXT("; first of the queue: "), *Said);
			if (bTaken)
			{
				++Taken.FindOrAdd(Cause);
				TakenOnClock += ClockLeft >= 0.f && ClockLeft < PressingClock ? 1 : 0;
			}
			SlowSince = 0.0;
			if (!bTaken)
			{
				BackUntil = LastTime + 1.8;
				BackSteer = HeldUps % 2 == 0 ? 1.f : -1.f;
				const float ToTurn = static_cast<float>(FRotator::NormalizeAxis(JoinYaw - Yaw));
				if (!Follower.IsActive() && FMath::Abs(ToTurn) > 45.f)
				{
					// On his way to a lane, turning round: backwards the nose goes on turning the same way.
					BackSteer = ToTurn > 0.f ? 1.f : -1.f;
				}
			}
			return;
		}
	}
	else
	{
		if (QueueSince > 0.0)
		{
			++QueuesWaited;
			GTP_TRACE(LogGTPMissionTest, TEXT("mission test: the queue moves again after %.0f s, at %s"), LeaveQueue(), *At.ToCompactString());
		}
		SlowSince = 0.0;
	}
	FGTPDriveCommand Command;
	float Free = LastTime - AtWheelSince < 3.0 ? 1000.f : UGTPAIDriverComponent::ProbeAhead(&Car, 3000.f, 80.f, nullptr, true);
	if (Aside != 0.f)
	{
		// Turning out, the car ahead is before his nose until he is beside it: he stops short of touching only. Once there he
		// brakes for whatever comes in the way, as on the road.
		const bool bBeside = FMath::Abs(FVector::DotProduct(At - PassFrom, PassRight)) > 0.7 * FMath::Abs(Aside);
		Free = bBeside || (Free >= 0.f && Free < 1.5f) ? Free : 1000.f;
	}
	else if (bChased && Free >= 0.f && Free < 30.f)
	{
		Free = FMath::Max(0.f, Free - PassGapM);
	}
	// The lane is followed from as far beside it as he wants to be.
	const FVector Seen = At - PassRight * Aside;
	if (Follower.IsActive() && Follower.Step(Seen, Yaw, Kmh, FMath::Min3(DriveKmh, CapKmh, Aside != 0.f ? PassKmh : 1000.f), Free, Command))
	{
		Pedals(Car, Command.Throttle, Command.Brake, GTPFlightPedals::SteeringSent(Command.Steering, Kmh), false);
	}
	else
	{
		const float Error = FRotator::NormalizeAxis(JoinYaw - Yaw);
		const bool bClose = Free >= 0.f && Free < 6.f;
		Pedals(Car, !bClose && Kmh < 20.f ? 0.5f : 0.f, bClose ? 1.f : 0.f, FMath::Clamp(Error / 25.f, -1.f, 1.f), false);
	}
	if (LastTime >= NextSaid)
	{
		NextSaid = LastTime + 5.0;
		GTP_TRACE(LogGTPMissionTest, TEXT("mission test: at the wheel, %s, %.0f km/h, lane %d, %.0f m to go, free %.0f m"), *At.ToCompactString(), Kmh, Follower.GetLane(), FVector::Dist2D(At, Goal) / 100.0, Free);
	}
}

bool UGTPMissionTest::StepTrip(UGTPMissionSubsystem& Missions, APawn& Pawn)
{
	const int32 Kind = bTrips && Aim == EAim::Finish ? Round % 3 : 0;
	GTPMission::FObjective Objective;
	AGTPVehicle* Car = Cast<AGTPVehicle>(&Pawn);
	if (Kind == 0 || Trip == ETrip::Lost || Trip == ETrip::Over || (!Car && Trip == ETrip::None) || !Missions.GetObjective(Objective)
		|| Objective.Type != GTPMission::EObjectiveType::LoseWanted || !Missions.RetriesAtCheckpoint())
	{
		return false;
	}
	if (Trip == ETrip::None)
	{
		Trip = ETrip::Asked;
		TripSince = LastTime;
	}
	const double In = LastTime - TripSince;
	if (In < TripAfter)
	{
		return false;
	}
	if (Kind == 1)
	{
		UGTPHealthComponent* Health = Car && Car->GetDriver() ? UGTPHealthComponent::Find(Car->GetDriver(), true) : nullptr;
		if (Health && !Health->IsDead())
		{
			GTP_TRACE(LogGTPMissionTest, TEXT("mission test: he dies in the chase, at the wheel"));
			Health->ApplyDamage(100000.f, EGTPDamageCause::Other, nullptr, true);
		}
	}
	else if (UGTPWantedComponent* Police = UGTPWantedComponent::Find(this); Police && Police->GetStars() < 2 && !Missions.HasFailedMission())
	{
		// They had lost him before they came: he would wait for nobody.
		GTP_TRACE(LogGTPMissionTest, TEXT("mission test: %d star(s) while he gives himself up, the police put after him again"), Police->GetStars());
		Police->EnsureMinStars(2);
	}
	if (Kind == 2 && In > TripAfter + LongestArrest)
	{
		Finish(false, FString::Printf(TEXT("he gives himself up and nobody arrests him in %.0f s"), LongestArrest));
	}
	// Pulled out of the car, he stays where he is.
	if (Car)
	{
		Pedals(*Car, 0.f, 1.f, 0.f, false);
	}
	return true;
}

bool UGTPMissionTest::IsBeingTaken()
{
	// The end of an arrest puts him at the station. Moved to a start before it, he was taken away from there and waited for an
	// offer 190 m further (26 December, by night): getting out of the car gives him his feet back sooner than the police do.
	const UGTPWantedComponent* Police = UGTPWantedComponent::Find(this);
	TakenUntil = Police && Police->GetBustedBannerTime() > 0.f ? LastTime + 1.0 : TakenUntil;
	return LastTime < TakenUntil;
}

void UGTPMissionTest::StepRetry(APawn& Pawn)
{
	AGTPPlayerController* PC = GetController();
	const ACharacter* Character = Cast<ACharacter>(&Pawn);
	const UGTPHealthComponent* Health = Character ? Character->FindComponentByClass<UGTPHealthComponent>() : nullptr;
	if (!IsBeingTaken() && PC && Character && !(Health && Health->IsDead()) && !PC->IsMoveInputIgnored() && LastTime - LostAt > 2.5 && LastTime >= NextKey)
	{
		NextKey = LastTime + 2.0;
		TapKey(EKeys::Enter);
	}
}

bool UGTPMissionTest::StopsAt(AGTPVehicle& Car, const FVector& Goal, float RadiusCm)
{
	const double Left = FVector::Dist2D(Car.GetActorLocation(), Goal) - 0.6 * RadiusCm;
	if (Left > 0.0)
	{
		// As fast as he can still stop from.
		CapKmh = FMath::Max(8.f, static_cast<float>(FMath::Sqrt(2.0 * SlowsBy * Left)) * 0.036f);
		return false;
	}
	Pedals(Car, 0.f, 1.f, 0.f, false);
	return true;
}

void UGTPMissionTest::StepPlay(UGTPMissionSubsystem& Missions, APawn& Pawn)
{
	CapKmh = 1000.f;
	if (Trip == ETrip::Asked && Missions.HasFailedMission())
	{
		Trip = ETrip::Lost;
		LostAt = LastTime;
		NextKey = LastTime;
		GTP_TRACE(LogGTPMissionTest, TEXT("mission test: lost in the chase (%s), he tries again"), *Missions.GetResultReason().ToString());
	}
	if (Trip == ETrip::Lost)
	{
		if (Missions.HasFailedMission())
		{
			StepRetry(Pawn);
			return;
		}
		Trip = ETrip::Over;
		LostOnPurpose = LastTime - TripSince;
		AtWheelSince = 0.0;
		KeyTries = 0;
		Way.Reset();
		GTP_TRACE(LogGTPMissionTest, TEXT("mission test: taken up again at objective %d after %.0f s, a car there: %s"), Missions.GetObjectiveIndex(), LastTime - LostAt,
			Missions.GetMissionCar() ? *Missions.GetMissionCar()->GetActorLocation().ToCompactString() : TEXT("NO"));
	}
	if (Missions.HasResult())
	{
		const bool bDone = Missions.ResultIsSuccess();
		const FString Why = Missions.GetResultReason().ToString();
		if (bDone && Missions.GetResultReward() > 0 && UGTPWalletSubsystem::Get(this) && UGTPWalletSubsystem::Get(this)->GetMoney() <= MoneyBefore)
		{
			Finish(false, TEXT("done and not paid"));
			return;
		}
		if (bDone && Trip == ETrip::Asked)
		{
			GTP_TRACE(LogGTPMissionTest, TEXT("mission test: the chase was over before anything went wrong in it, trying again was NOT seen this round"));
		}
		Finish(bDone, Why);
		return;
	}
	if (!Missions.HasActiveMission())
	{
		Finish(false, TEXT("it stopped without a result"));
		return;
	}
	if (Since() > LongestPlay)
	{
		Finish(false, TEXT("never ends"));
		return;
	}
	if (Missions.IsBehindCurtain())
	{
		AtWheelSince = 0.0; // he may come out elsewhere: on his way from there
		return; // the picture is dark, he has no pedals
	}
	if (Missions.IsTalking())
	{
		// He listens; every other round he passes the lines with the key.
		HeardSince = HeardSince > 0.0 ? HeardSince : LastTime;
		if (Round % 2 == 1 && LastTime >= NextSkip)
		{
			NextSkip = LastTime + 1.0;
			TapKey(EKeys::Enter);
		}
		return;
	}
	if (HeardSince > 0.0)
	{
		const UGTPStorySubsystem* Story = UGTPStorySubsystem::Get(this);
		GTP_TRACE(LogGTPMissionTest, TEXT("mission test: heard out in %.0f s, %d person(s) there"), LastTime - HeardSince, Story ? Story->CountPeople() : 0);
		HeardSince = 0.0;
	}
	if (StepTrip(Missions, Pawn))
	{
		return;
	}
	FVector Goal;
	float Radius = 0.f;
	if (!Missions.GetWaypoint(Goal, Radius))
	{
		return; // nothing to go to: the police to shake off, an event to come
	}
	GTPMission::FObjective Objective;
	const bool bObjective = Missions.GetObjective(Objective);
	if (AGTPVehicle* Car = Cast<AGTPVehicle>(&Pawn))
	{
		ClockLeft = Missions.GetTimeLeft();
		if (bObjective && Objective.Type == GTPMission::EObjectiveType::Talk)
		{
			// There he is awaited on foot.
			Pedals(*Car, 0.f, 1.f, 0.f, false);
			if (FMath::Abs(Car->GetSpeedKmh()) < 3.f && LastTime >= NextKey)
			{
				NextKey = LastTime + 6.0;
				if (++KeyTries > 5)
				{
					Finish(false, TEXT("cannot get out of the car"));
					return;
				}
				LeaveCar(*Car);
			}
			return;
		}
		KeyTries = 0;
		UGTPWantedComponent* Police = UGTPWantedComponent::Find(this);
		const bool bAlways = bObjective && Objective.Param("hide_always", 0.f) > 0.f;
		const bool bHides = bObjective && !Objective.ParamStr("hideout").empty() && Police && (Police->GetStars() > 0 || bAlways);
		if (bHides && bTrips && !bChasedIn && FVector::Dist2D(Car->GetActorLocation(), Goal) < ChasedInCm)
		{
			// The hideout is to be seen with the police after him: they had lost him before it in the first game played.
			bChasedIn = true;
			const int32 Stars = Police->GetStars();
			Police->EnsureMinStars(2);
			GTP_TRACE(LogGTPMissionTest, TEXT("mission test: near the hideout with %d star(s)%s"), Stars, Stars < 2 ? TEXT(", the police put after him again") : TEXT(""));
		}
		if (!(bHides && StopsAt(*Car, Goal, Radius)))
		{
			DriveTo(*Car, Goal);
		}
		return;
	}
	AtWheelSince = 0.0;
	ACharacter* Character = Cast<ACharacter>(&Pawn);
	if (!Character)
	{
		return;
	}
	const bool bToCar = bObjective
		&& (Objective.Type == GTPMission::EObjectiveType::EnterVehicle || Objective.Type == GTPMission::EObjectiveType::DeliverVehicle
			|| Objective.Type == GTPMission::EObjectiveType::LoseWanted || Objective.Param("in_vehicle", 0.f) > 0.f);
	AGTPVehicle* Wanted = bToCar ? Missions.GetMissionCar() : nullptr;
	if (bToCar && !Wanted)
	{
		Finish(false, TEXT("no car to take"));
		return;
	}
	if (Wanted)
	{
		const UGTPVehicleInteractionComponent* Interaction = GetController() ? GetController()->GetVehicleInteraction() : nullptr;
		if (Interaction && Interaction->FindBestVehicle() == Wanted)
		{
			if (LastTime >= NextKey)
			{
				NextKey = LastTime + 4.0;
				if (++KeyTries > 5)
				{
					Finish(false, TEXT("beside the car and cannot get in"));
					return;
				}
				TapKey(EKeys::F);
			}
			return;
		}
		Goal = Wanted->GetDoorLocation(EGTPVehicleSide::Left);
		Radius = 60.f;
	}
	const EWalk Walk = WalkTo(*Character, Goal, FMath::Max(Radius * 0.5f, 60.f));
	if (Walk == EWalk::There && Wanted && LastTime >= NextKey)
	{
		// At its door and the key would take another car: that one does when any car does.
		NextKey = LastTime + 4.0;
		if (Objective.Target == "any")
		{
			TapKey(EKeys::F);
		}
		if (++KeyTries > 5)
		{
			Finish(false, TEXT("at the door of the car and the key takes another one"));
			return;
		}
	}
	if (Walk == EWalk::Stuck)
	{
		Finish(false, FString::Printf(TEXT("stuck on foot, in front of him: %s"), *WalkBlocker));
	}
}

bool UGTPMissionTest::Tick(float DeltaTime)
{
	UWorld* World = GetWorld();
	AGTPPlayerController* PC = GetController();
	if (!World || !PC || PC->IsPaused() || World->GetTimeSeconds() == LastTime)
	{
		return true;
	}
	LastTime = World->GetTimeSeconds();
	if (KeyDown.IsValid() && LastTime >= KeyUpAt)
	{
		LetKeyGo();
	}
	APawn* Pawn = PC->GetPawn();
	UGTPMissionSubsystem* Missions = UGTPMissionSubsystem::Get(this);
	if (Phase == EPhase::Wait)
	{
		if (LastTime < FirstWait || !Pawn)
		{
			return true;
		}
		for (const FName& Id : Missions ? Missions->GetPlayableMissions() : TArray<FName>())
		{
			if (Only.IsEmpty() || Id == FName(*Only))
			{
				Ids.Add(Id);
			}
		}
		GTP_TRACE(LogGTPMissionTest, TEXT("mission test: %d activities, %d plays each"), Ids.Num(), Rounds);
		if (Ids.Num() == 0)
		{
			Over();
			return true;
		}
		if (Missions->HasActiveMission() || Missions->HasResult())
		{
			Missions->AbortMission(); // one kept from the last game
		}
		NextPlay();
		return true;
	}
	if (Phase == EPhase::Done || !Missions || !Ids.IsValidIndex(Turn))
	{
		return true;
	}
	if (!Pawn)
	{
		return true;
	}
	ACharacter* Character = Cast<ACharacter>(Pawn);
	const FName Id = Ids[Turn];

	switch (Phase)
	{
	case EPhase::Leave:
	{
		// On foot, with nobody after him, the card of the last one gone (by itself, or with its key every other time).
		if (AGTPVehicle* Car = Cast<AGTPVehicle>(Pawn))
		{
			if (LastTime >= NextKey)
			{
				NextKey = LastTime + 6.0;
				if (++KeyTries > 5)
				{
					Finish(false, TEXT("cannot get out of the car"));
					return true;
				}
				LeaveCar(*Car);
			}
			return true;
		}
		if (Missions->HasResult())
		{
			if (Turn % 2 == 0 && Since() > 2.0)
			{
				TapKey(EKeys::BackSpace);
			}
			if (Since() > 40.0)
			{
				Finish(false, TEXT("the card of the last one stays"));
			}
			return true;
		}
		const UGTPHealthComponent* Health = Character ? UGTPHealthComponent::Find(Character) : nullptr;
		if (IsBeingTaken())
		{
			return true;
		}
		if (!Character || (Health && Health->IsDead()) || PC->IsMoveInputIgnored() || Since() < 2.0)
		{
			return true;
		}
		if (UGTPWantedComponent* Police = UGTPWantedComponent::Find(this); Police && Police->GetStars() > 0)
		{
			GTP_TRACE(LogGTPMissionTest, TEXT("mission test: %d star(s) dropped before the next play"), Police->GetStars());
			Police->ForceStars(0);
		}
		if (const FVector* Spot = StartSpots.Find(Id); Spot && FVector::Dist2D(*Spot, Pawn->GetActorLocation()) > NearStartCm)
		{
			Character->TeleportTo(*Spot + FVector(0.0, 0.0, 10.0), Character->GetActorRotation(), false, true);
		}
		GTP_TRACE(LogGTPMissionTest, TEXT("mission test: %s, going to its start"), *Id.ToString());
		Go(EPhase::ToStart);
		return true;
	}

	case EPhase::ToStart:
	{
		const UGTPMissionSubsystem::FStartMarker* Marker = nullptr;
		const TArray<UGTPMissionSubsystem::FStartMarker> Markers = Missions->GetStartMarkers();
		for (const UGTPMissionSubsystem::FStartMarker& M : Markers)
		{
			Marker = M.MissionId == Id ? &M : Marker;
		}
		if (!Character || !Marker)
		{
			Finish(false, TEXT("no start on the map, or not on foot"));
			return true;
		}
		const EWalk Walk = WalkTo(*Character, Marker->LocationCm, FMath::Min(Marker->RadiusCm * 0.5f, 300.f));
		if (Walk == EWalk::There)
		{
			GTP_TRACE(LogGTPMissionTest, TEXT("mission test: %s, at its start after %.0f s"), *Id.ToString(), Since());
			StartSpots.Add(Id, Character->GetActorLocation());
			Go(EPhase::Begin);
		}
		else if (Walk == EWalk::Stuck || Since() > LongestWalk)
		{
			Finish(false, FString::Printf(TEXT("its start is not reached on foot, in front of him: %s"), *WalkBlocker));
		}
		return true;
	}

	case EPhase::Begin:
		if (const FVector* Spot = StartSpots.Find(Id); Spot && !Missions->HasActiveMission() && Character && FVector::Dist2D(*Spot, Character->GetActorLocation()) > 1500.0)
		{
			GTP_TRACE(LogGTPMissionTest, TEXT("mission test: %s, moved %.0f m from its start while he waits there, back to it"), *Id.ToString(), FVector::Dist2D(*Spot, Character->GetActorLocation()) / 100.0);
			Go(EPhase::Leave);
			return true;
		}
		if (Missions->HasActiveMission())
		{
			const UGTPWalletSubsystem* Wallet = UGTPWalletSubsystem::Get(this);
			MoneyBefore = Wallet ? Wallet->GetMoney() : 0;
			PlayStart = LastTime;
			AtWheelSince = 0.0;
			Trip = ETrip::None;
			HeardSince = 0.0;
			Go(Aim == EAim::GiveUp ? EPhase::GiveUp : Aim == EAim::Death ? EPhase::Die : EPhase::Play);
			return true;
		}
		if (Since() > LongestOffer)
		{
			Finish(false, TEXT("not offered at its start"));
			return true;
		}
		if (LastTime >= NextKey && Since() > 1.5)
		{
			NextKey = LastTime + 2.0;
			TapKey(EKeys::E);
		}
		return true;

	case EPhase::Play:
		StepPlay(*Missions, *Pawn);
		return true;

	case EPhase::GiveUp:
		// Two presses, a second apart, as the screen says.
		if (!Missions->HasActiveMission())
		{
			WalkedFrom = Pawn->GetActorLocation();
			Go(EPhase::WalkOff);
		}
		else if (Since() > 10.0)
		{
			Finish(false, TEXT("two presses and still on"));
		}
		else if (LastTime >= NextKey && Since() > 3.0)
		{
			NextKey = LastTime + 1.0;
			TapKey(EKeys::BackSpace);
		}
		return true;

	case EPhase::Die:
		if (Missions->HasResult())
		{
			if (Missions->ResultIsSuccess() || Missions->GetResultReason() != FName(TEXT("player.died")))
			{
				Finish(false, FString::Printf(TEXT("ended by %s"), *Missions->GetResultReason().ToString()));
				return true;
			}
			Go(EPhase::Card);
		}
		else if (Since() > 20.0)
		{
			Finish(false, TEXT("a death and it goes on"));
		}
		else if (LastTime >= NextKey && Since() > 3.0 && Character)
		{
			NextKey = LastTime + 4.0;
			if (UGTPHealthComponent* Health = UGTPHealthComponent::Find(Character))
			{
				LyingCm = -1.f;
				Health->ApplyDamage(100000.f, EGTPDamageCause::Other, nullptr, true);
			}
		}
		return true;

	case EPhase::Card:
	{
		// Back on his feet, the card given up with its key.
		const UGTPHealthComponent* Health = Character ? UGTPHealthComponent::Find(Character) : nullptr;
		if (Aim == EAim::Death && Character && Health && Health->IsDead() && Since() > 2.0 && Character->GetMesh())
		{
			// Dead, he lies: the highest his pelvis is seen over the street from two seconds on, until the respawn.
			const FVector Pelvis = Character->GetMesh()->GetSocketLocation(TEXT("pelvis"));
			FHitResult Street;
			if (GetWorld()->LineTraceSingleByObjectType(Street, Pelvis + FVector(0.0, 0.0, 20.0), Pelvis - FVector(0.0, 0.0, 400.0), FCollisionObjectQueryParams(ECC_WorldStatic),
				FCollisionQueryParams(SCENE_QUERY_STAT(GTPDeadPelvis), false, Character)))
			{
				LyingCm = FMath::Max(LyingCm, static_cast<float>(Pelvis.Z - Street.ImpactPoint.Z));
			}
		}
		if (Since() > 40.0)
		{
			Finish(false, TEXT("not back on his feet"));
		}
		else if (Character && Health && !Health->IsDead() && !PC->IsMoveInputIgnored() && Since() > 3.0)
		{
			if (Aim == EAim::Death && !(LyingCm >= 0.f && LyingCm < MostLyingCm))
			{
				Finish(false, FString::Printf(TEXT("dead on his feet: pelvis up to %.0f cm over the street (-1: not seen)"), LyingCm));
				return true;
			}
			if (Missions->HasResult())
			{
				if (LastTime >= NextKey)
				{
					NextKey = LastTime + 1.0;
					TapKey(EKeys::BackSpace);
				}
				return true;
			}
			if (Aim == EAim::Death)
			{
				GTP_TRACE(LogGTPMissionTest, TEXT("mission test: dead, he lay (pelvis at most %.0f cm over the street)"), LyingCm);
			}
			WalkedFrom = Pawn->GetActorLocation();
			Go(EPhase::WalkOff);
		}
		return true;
	}

	case EPhase::WalkOff:
		if (FVector::Dist2D(WalkedFrom, Pawn->GetActorLocation()) > 300.0)
		{
			Finish(true, FString());
		}
		else if (Since() > 15.0 || !Character)
		{
			Finish(false, FString::Printf(TEXT("cannot walk afterwards, in front of him: %s"), *WalkBlocker));
		}
		else
		{
			WalkTo(*Character, WalkedFrom + FVector(1500.0, 0.0, 0.0), 100.f);
		}
		return true;

	default:
		return true;
	}
}
