#include "GTPFootResponseComponent.h"

#include "GTPBreakableLogic.h"
#include "GTPCameraModeComponent.h"
#include "GTPCombatMelee.h"
#include "GTPLog.h"
#include "GTPPlayerController.h"
#include "GTPWeapon.h"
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
#include "GameFramework/Controller.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "UObject/UnrealType.h"

DEFINE_LOG_CATEGORY_STATIC(LogGTPFootResponse, Log, All);

namespace
{
	/** What the hero weighs for the street furniture he runs into (UGTPBreakableSubsystem::PlayerMassKg). */
	constexpr float FootBlockHeroKg = 80.f;

	/** The way ahead is looked at in lengths of this much (cm), the floor under each: a stair is no wall. */
	constexpr double FootBlockStrideCm = 40.0;

	/** Gives way to him: a bin he knocks over, a thing that already rolls, a car that is passing. */
	bool FootBlockGivesWay(const FHitResult& Hit, float Speed)
	{
		const UPrimitiveComponent* Body = Hit.GetComponent();
		if (!Body || Body->IsSimulatingPhysics() || (Hit.GetActor() && Hit.GetActor()->GetVelocity().Size2D() > 100.0))
		{
			return true;
		}
		const bool bTips = Body->ComponentHasTag(TEXT("GTP_Breakable_R"));
		const bool bBreaks = Body->ComponentHasTag(TEXT("GTP_Breakable_C"));
		if (!bTips && !bBreaks)
		{
			return false;
		}
		float MassKg = bBreaks ? 100.f : 20.f;
		for (const FName& Tag : Body->ComponentTags)
		{
			const FString Text = Tag.ToString();
			if (Text.StartsWith(TEXT("GTP_MassKg=")))
			{
				MassKg = FMath::Max(1.f, FCString::Atof(*Text.RightChop(11)));
			}
		}
		const GTPBreak::FResult Result = GTPBreak::Resolve(bBreaks ? GTPBreak::EKind::Breakable : GTPBreak::EKind::Tippable, MassKg, FootBlockHeroKg, FMath::Max(Speed, 200.f));
		return Result.Outcome == GTPBreak::EOutcome::Topple || Result.Outcome == GTPBreak::EOutcome::Break;
	}

	/** One look with a shape, past what gives way. */
	bool FootBlockSweep(const UWorld& World, const UCapsuleComponent& Capsule, const FCollisionShape& Shape, const FVector& From, const FVector& To, float Speed, FCollisionQueryParams& Params, FHitResult& OutHit)
	{
		const FCollisionResponseParams Responses(Capsule.GetCollisionResponseToChannels());
		for (int32 Try = 0; Try < 4; ++Try)
		{
			if (!World.SweepSingleByChannel(OutHit, From, To, FQuat::Identity, Capsule.GetCollisionObjectType(), Shape, Params, Responses))
			{
				return false;
			}
			if (!FootBlockGivesWay(OutHit, Speed) || !OutHit.GetComponent())
			{
				return OutHit.GetComponent() != nullptr;
			}
			Params.AddIgnoredComponent(OutHit.GetComponent());
		}
		return false;
	}

	FString FootBlockName(const UPrimitiveComponent* Body)
	{
		const UStaticMeshComponent* Mesh = Cast<UStaticMeshComponent>(Body);
		return Mesh && Mesh->GetStaticMesh() ? Mesh->GetStaticMesh()->GetName() : Body ? Body->GetName() : FString(TEXT("something unseen"));
	}
}

UGTPFootResponseComponent::UGTPFootResponseComponent()
{
	PrimaryComponentTick.bCanEverTick = true;
	PrimaryComponentTick.TickGroup = TG_PrePhysics;
	PrimaryComponentTick.bStartWithTickEnabled = false;
}

void UGTPFootResponseComponent::SetPawn(APawn* Pawn)
{
	Unlink();
	TellOnTheSpot();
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
	BlockState = GTPFootBlock::FState();
	LastDoes = GTPFootBlock::EDoes::Free;
	Wished = Asked = FVector::ZeroVector;
	AskedFor = SpotNow = LowLookLeft = 0.f;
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
	bFacesView = bFaces;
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
		Wished = Asked = FVector::ZeroVector;
		AskedFor = SpotNow = 0.f;
		return;
	}
	CountOnTheSpot(*Character, *Movement, DeltaTime);
	AnswerObstacles(*Character, *Movement, DeltaTime);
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

FVector UGTPFootResponseComponent::GetPush(const ACharacter& Body)
{
	const UCharacterMovementComponent* Movement = Body.GetCharacterMovement();
	if (!Movement)
	{
		return FVector::ZeroVector;
	}
	const AController* Driver = Body.GetController();
	const UGTPFootResponseComponent* Mine = Driver ? Driver->FindComponentByClass<UGTPFootResponseComponent>() : nullptr;
	return Mine && Mine->Character.Get() == &Body && Mine->LastDoes != GTPFootBlock::EDoes::Free ? Mine->Wished * Movement->GetMaxAcceleration() : Movement->GetCurrentAcceleration();
}

GTPFootBlock::FSeen UGTPFootResponseComponent::LookAhead(ACharacter& Body, const UCharacterMovementComponent& Movement, const FVector& Way, float LookCm, bool bLow)
{
	GTPFootBlock::FSeen Seen;
	const UWorld* World = GetWorld();
	const UCapsuleComponent* Capsule = Body.GetCapsuleComponent();
	if (!World || !Capsule)
	{
		return Seen;
	}
	// His own shape without what he steps over: what is left stops him.
	const float Speed = static_cast<float>(Movement.Velocity.Size2D());
	const float HalfHeight = Capsule->GetScaledCapsuleHalfHeight();
	const float Radius = Capsule->GetScaledCapsuleRadius();
	const float StepUp = FMath::Max(0.f, Movement.MaxStepHeight);
	const float Lift = bLow ? 6.f : StepUp + 4.f;
	const FCollisionShape Shape = FCollisionShape::MakeCapsule(Radius, FMath::Max(Radius, HalfHeight - Lift * 0.5f));
	const double MiddleUp = HalfHeight + Lift * 0.5;
	FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPFootLook), false, &Body);
	const FCollisionResponseParams Responses(Capsule->GetCollisionResponseToChannels());

	double FloorZ = Body.GetActorLocation().Z - HalfHeight;
	FVector At = Body.GetActorLocation();
	At.Z = FloorZ + MiddleUp;
	double Gone = 0.0;
	FHitResult Hit;
	bool bHit = false;
	while (Gone < LookCm)
	{
		const double Stride = FMath::Min(FootBlockStrideCm, LookCm - Gone);
		if (FootBlockSweep(*World, *Capsule, Shape, At, At + Way * Stride, Speed, Params, Hit))
		{
			bHit = true;
			break;
		}
		Gone += Stride;
		At += Way * Stride;
		// Stairs and slopes: the next length starts from the floor there, if he can step onto it.
		FHitResult Floor;
		if (World->LineTraceSingleByChannel(Floor, At, At - FVector(0.0, 0.0, MiddleUp + 100.0), Capsule->GetCollisionObjectType(), Params, Responses)
			&& FMath::Abs(Floor.ImpactPoint.Z - FloorZ) <= StepUp)
		{
			FloorZ = Floor.ImpactPoint.Z;
			At.Z = FloorZ + MiddleUp;
		}
	}
	const FVector Facing = Hit.Normal.GetSafeNormal2D();
	if (!bHit || Facing.IsNearlyZero() || Hit.ImpactNormal.Z >= Movement.GetWalkableFloorZ())
	{
		return Seen;
	}
	const double Room = Hit.bStartPenetrating ? 0.0 : static_cast<double>(Hit.Distance);
	Against = Hit.GetComponent();
	Seen.bHit = true;
	Seen.GapCm = static_cast<float>(Gone + Room);
	Seen.Facing = {static_cast<float>(Facing.X), static_cast<float>(Facing.Y)};

	// Under his chest, or higher than that: he does not go as far to get round a wall as round a bench.
	const FVector Chest(At.X, At.Y, FloorZ + 130.0);
	FHitResult Other;
	Seen.bLow = !FootBlockSweep(*World, *Capsule, FCollisionShape::MakeSphere(15.f), Chest, Chest + Way * (Room + Radius + 60.0), Speed, Params, Other);

	// The nearest place to each side from where the way he wants is free again, with a floor to stand on.
	if (Seen.GapCm > 80.f)
	{
		return Seen;
	}
	const GTPFootBlock::FSettings Settings;
	const float Most = Seen.bLow ? Settings.RoundLowCm : Settings.RoundHighCm;
	const FVector Before = At + Way * FMath::Max(0.0, Room - 2.0) + Facing * 3.0;
	const FVector Right(Facing.Y, -Facing.X, 0.0);
	for (const double Side : {-1.0, 1.0})
	{
		const double Free = FootBlockSweep(*World, *Capsule, Shape, Before, Before + Right * (Side * Most), Speed, Params, Other) ? (Other.bStartPenetrating ? 0.0 : static_cast<double>(Other.Distance)) : Most;
		for (const float Offset : {25.f, 50.f, 80.f, 120.f, 160.f})
		{
			if (Offset > Free)
			{
				break;
			}
			const FVector Place = Before + Right * (Side * Offset);
			if (!FootBlockSweep(*World, *Capsule, Shape, Place, Place + Way * 100.0, Speed, Params, Other)
				&& World->LineTraceSingleByChannel(Other, Place, Place - FVector(0.0, 0.0, MiddleUp + 100.0), Capsule->GetCollisionObjectType(), Params, Responses))
			{
				(Side < 0.0 ? Seen.LeftCm : Seen.RightCm) = Offset;
				break;
			}
		}
	}
	return Seen;
}

void UGTPFootResponseComponent::AnswerObstacles(ACharacter& Body, UCharacterMovementComponent& Movement, float DeltaTime)
{
	static const bool bOn = [] {
		int32 Value = 1;
		FParse::Value(FCommandLine::Get(), TEXT("FootBlock="), Value);
		return Value != 0;
	}();
	const FVector Pending = Body.GetPendingMovementInputVector();
	Wished = Asked = FVector(Pending.X, Pending.Y, 0.0).GetClampedToMaxSize(1.0);
	const GTPFootBlock::EDoes Did = LastDoes;
	LastDoes = GTPFootBlock::EDoes::Free;
	LowLookLeft -= DeltaTime;
	// A clip that carries him (a blow, a climb) knows where it goes.
	if (!bOn || !bAnswerObstacles || Movement.HasAnimRootMotion() || !Body.GetActorEnableCollision() || Body.GetAttachParentActor())
	{
		BlockState = GTPFootBlock::FState();
		return;
	}
	const GTPFootBlock::FSettings Settings;
	const GTPFootBlock::FFlat Wish{static_cast<float>(Wished.X), static_cast<float>(Wished.Y)};
	const float Speed = static_cast<float>(Movement.Velocity.Size2D());
	GTPFootBlock::Watch(BlockState, Wish, Speed, DeltaTime, Settings);
	const FVector Way = Wished.GetSafeNormal2D();
	if (Way.IsNearlyZero())
	{
		return;
	}
	const bool bHeld = GTPFootBlock::IsHeld(BlockState, Settings);
	const float LookCm = GTPFootBlock::LookCm(Speed, Settings);
	Against.Reset();
	GTPFootBlock::FSeen Seen = LookAhead(Body, Movement, Way, LookCm, false);
	if (!Seen.bHit && (bHeld || LowLookLeft > 0.f))
	{
		// Held by nothing the usual look finds: something as low as a step that is no step.
		Seen = LookAhead(Body, Movement, Way, LookCm, true);
		LowLookLeft = Seen.bHit && bHeld ? 0.6f : LowLookLeft;
	}
	const GTPFootBlock::FFlat Answer = GTPFootBlock::Answer(BlockState, Wish, Seen, Movement.GetMaxSpeed(), !bFacesView, Settings, LastDoes);
	if (LastDoes == GTPFootBlock::EDoes::Free)
	{
		return;
	}
	Asked = FVector(Answer.X, Answer.Y, 0.0);
	Body.ConsumeMovementInputVector();
	Body.AddMovementInput(Asked, 1.f, true);

	if (LastDoes != Did && LastDoes != GTPFootBlock::EDoes::Along)
	{
		TimesRound += LastDoes == GTPFootBlock::EDoes::Round ? 1 : 0;
		TimesStopped += LastDoes == GTPFootBlock::EDoes::Stop ? 1 : 0;
		TimesUnseen += LastDoes == GTPFootBlock::EDoes::Unseen ? 1 : 0;
		if (BlocksTold < 40)
		{
			++BlocksTold;
			GTP_TRACE(LogGTPFootResponse, TEXT("foot block: %s %s (%s, way round %.0f cm left, %.0f right, -1: none) at %.0f %.0f, %.0f cm/s"),
				LastDoes == GTPFootBlock::EDoes::Round ? TEXT("goes round") : LastDoes == GTPFootBlock::EDoes::Stop ? TEXT("stops against") : TEXT("held by"), *FootBlockName(Against.Get()),
				Seen.bLow ? TEXT("low") : TEXT("high"), Seen.LeftCm, Seen.RightCm, Body.GetActorLocation().X, Body.GetActorLocation().Y, Speed);
		}
	}
}

void UGTPFootResponseComponent::CountOnTheSpot(const ACharacter& Body, const UCharacterMovementComponent& Movement, float DeltaTime)
{
	// What the legs were told last frame against what the body did.
	const float Told = static_cast<float>(Asked.Size2D()) * Movement.GetMaxSpeed();
	const float Speed = static_cast<float>(Movement.Velocity.Size2D());
	AskedFor = Told > 75.f ? AskedFor + DeltaTime : 0.f;
	FootTotal += DeltaTime;
	SinceTold += DeltaTime;
	if (AskedFor > 0.25f && Speed < Told * 0.25f && !Movement.HasAnimRootMotion())
	{
		SpotNow += DeltaTime;
		SpotTotal += DeltaTime;
		if (SpotNow > SpotLongest)
		{
			SpotLongest = SpotNow;
			// With the answer off nobody has looked yet: one look, to name it.
			if (!Against.IsValid() && SpotNow > 0.5f && Character.IsValid())
			{
				LookAhead(*Character, Movement, Asked.GetSafeNormal2D(), 30.f, true);
			}
			SpotAgainst = FootBlockName(Against.Get());
		}
	}
	else if (SpotNow > 0.f)
	{
		if (SpotNow > 0.5f && SpotsTold < 40)
		{
			++SpotsTold;
			GTP_TRACE(LogGTPFootResponse, TEXT("foot block: ran on the spot for %.1f s against %s at %.0f %.0f"), SpotNow, *FootBlockName(Against.Get()), Body.GetActorLocation().X, Body.GetActorLocation().Y);
		}
		SpotNow = 0.f;
	}
	if (SinceTold > 60.f)
	{
		TellOnTheSpot();
	}
}

void UGTPFootResponseComponent::TellOnTheSpot()
{
	if (SinceTold < 1.f)
	{
		return;
	}
	SinceTold = 0.f;
	GTP_TRACE(LogGTPFootResponse, TEXT("foot block: %.0f s on foot, %.1f s of them running on the spot, longest %.1f s%s%s; went round %d, stopped %d, held by something unseen %d"), FootTotal, SpotTotal,
		SpotLongest, SpotLongest > 0.f ? TEXT(" against ") : TEXT(""), *SpotAgainst, TimesRound, TimesStopped, TimesUnseen);
}

void UGTPFootResponseComponent::EndPlay(const EEndPlayReason::Type EndPlayReason)
{
	TellOnTheSpot();
	Unlink();
	Super::EndPlay(EndPlayReason);
}
