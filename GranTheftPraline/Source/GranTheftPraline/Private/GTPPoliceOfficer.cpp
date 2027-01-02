#include "GTPPoliceOfficer.h"
#include "GTPOnFoot.h"

#include "Animation/AnimSequenceBase.h"
#include "CollisionQueryParams.h"
#include "CollisionShape.h"
#include "Components/CapsuleComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "Engine/StaticMesh.h"
#include "Engine/Texture.h"
#include "Engine/World.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/PlayerController.h"
#include "GTPDoorWalk.h"
#include "GTPHealth.h"
#include "GTPLog.h"
#include "GTPSkinMatch.h"
#include "GTPVehicle.h"
#include "GTPWanted.h"
#include "GTPWeapon.h"
#include "Kismet/GameplayStatics.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Misc/CommandLine.h"
#include "Misc/PackageName.h"
#include "Misc/Parse.h"

AGTPPoliceOfficer::AGTPPoliceOfficer(const FObjectInitializer& ObjectInitializer)
	: Super(ObjectInitializer)
{
	// The lite driver sleeps seated; an officer walks.
	PrimaryActorTick.bCanEverTick = true;
	PrimaryActorTick.bStartWithTickEnabled = true;
	if (UCharacterMovementComponent* Move = GetCharacterMovement())
	{
		Move->DefaultLandMovementMode = MOVE_Walking;
		Move->MaxWalkSpeed = Tactics.FootSpeedCmS;
		Move->bOrientRotationToMovement = false;
		Move->bRunPhysicsWithNoController = true;
		Move->SetComponentTickEnabled(true);
	}
	if (USkeletalMeshComponent* Body = GetMesh())
	{
		Body->SetCastShadow(true);
		// His feet at the bottom of the capsule. No blueprint does it for him, and the lite driver's body, always
		// seated, stands at its middle: he walked 88 cm above the street (pictures of 24/12).
		Body->SetRelativeLocation(FVector(0.0, 0.0, -GetCapsuleComponent()->GetUnscaledCapsuleHalfHeight()));
	}
	Weapon = CreateDefaultSubobject<UGTPWeaponComponent>(TEXT("Weapon"));
	Tags.AddUnique(GTPPolice::PoliceTag);
}

void AGTPPoliceOfficer::BeginPlay()
{
	Super::BeginPlay();
	if (UCharacterMovementComponent* Move = GetCharacterMovement())
	{
		Move->SetMovementMode(MOVE_Walking);
		Move->SetComponentTickEnabled(true);
	}
	// He runs to the player's car and along it: he must not throw it (gate 99, GTPOnFoot.h).
	GTPOnFoot::NoShoving(this);
	static bool bShovingTold = false;
	if (!bShovingTold)
	{
		bShovingTold = true;
		const UCharacterMovementComponent* Legs = GetCharacterMovement();
		GTP_TRACE(LogTemp, TEXT("police: officers on foot %s the cars they run into (-PeopleShoveCars to have them push)"),
			Legs && Legs->bEnablePhysicsInteraction ? TEXT("PUSH") : TEXT("do not push"));
	}
	SetActorTickEnabled(true);
	FireCooldown = 0.8f; // out of the car and the gun up first
	SpawnTime = GetWorld() ? static_cast<float>(GetWorld()->GetTimeSeconds()) : 0.f;
	// In uniform the body is another skeleton than the mannequin's: its own run loop, or none.
	const bool bUniform = WearUniform();
	FString AnimOverride;
	FSoftObjectPath Path = bUniform ? UniformRunAnimation : RunAnimation;
	if (FParse::Value(FCommandLine::Get(), TEXT("PoliceRunAnim="), AnimOverride) && !AnimOverride.IsEmpty())
	{
		Path = FSoftObjectPath(AnimOverride);
	}
	if (Path.IsValid() && GetMesh())
	{
		if (UAnimSequenceBase* Anim = Cast<UAnimSequenceBase>(Path.TryLoad()))
		{
			GetMesh()->SetAnimation(Anim);
			GetMesh()->Play(true);
			RunLoop = Anim;
		}
		else if (bUniform)
		{
			GTP_TRACE(LogTemp, TEXT("police: officer in uniform without a run loop: %s does not load (it slides in its reference pose)"), *Path.ToString());
		}
	}
	int32 StandSwitch = 1;
	FParse::Value(FCommandLine::Get(), TEXT("PoliceStand="), StandSwitch);
	bStandsStill = StandSwitch != 0;
	if (bStandsStill && bUniform && UniformIdleAnimation.IsValid())
	{
		StandLoop = Cast<UAnimSequenceBase>(UniformIdleAnimation.TryLoad());
		if (!StandLoop)
		{
			GTP_TRACE(LogTemp, TEXT("police: officer without a standing loop: %s does not load (his run is held still)"), *UniformIdleAnimation.ToString());
		}
	}
}

void AGTPPoliceOfficer::PlayStride()
{
	USkeletalMeshComponent* Body = GetMesh();
	if (!bStandsStill || !Body || !RunLoop)
	{
		return;
	}
	// Two thresholds: one step along a wall must not swap the loops at each frame.
	const double SpeedCmS = GetVelocity().Size2D();
	const bool bRun = SpeedCmS > (bRunLoopOn ? 40.0 : 90.0);
	if (bRun == bRunLoopOn)
	{
		return;
	}
	bRunLoopOn = bRun;
	if (StandLoop)
	{
		Body->SetAnimation(bRun ? RunLoop.Get() : StandLoop.Get());
		Body->Play(true);
	}
	else
	{
		Body->SetPlayRate(bRun ? 1.f : 0.f);
	}
}

void AGTPPoliceOfficer::WatchFeet()
{
	const USkeletalMeshComponent* Body = GetMesh();
	const UCharacterMovementComponent* Legs = GetCharacterMovement();
	const float Age = GetWorld() ? static_cast<float>(GetWorld()->GetTimeSeconds()) - SpawnTime : 0.f;
	// Once he has landed, over two seconds: running, each foot is on the ground a part of the time only.
	if (bFeetTold || Age < 1.f || !Body || !Legs)
	{
		return;
	}
	if (Legs->CurrentFloor.IsWalkableFloor())
	{
		for (const FName Bone : {FName(TEXT("ball_l")), FName(TEXT("ball_r"))})
		{
			if (Body->GetBoneIndex(Bone) != INDEX_NONE)
			{
				const float Over = static_cast<float>(Body->GetSocketLocation(Bone).Z - Legs->CurrentFloor.HitResult.ImpactPoint.Z);
				LowestFootCm = FeetLooks == 0 ? Over : FMath::Min(LowestFootCm, Over);
				++FeetLooks;
			}
		}
	}
	if (Age > 3.f)
	{
		bFeetTold = true;
		if (FeetLooks > 0)
		{
			// The bone at the ball of the foot is 2 to 4 cm over the sole.
			GTP_TRACE(LogTemp, TEXT("police: officer feet %.0f cm above the ground (lowest of %d looks at the balls of his feet)"), LowestFootCm, FeetLooks);
		}
		else
		{
			GTP_TRACE(LogTemp, TEXT("police: officer feet not measured (no ground under him, or no such bones)"));
		}
	}
}

bool AGTPPoliceOfficer::IsEmptyHanded() const
{
	return !Weapon || !Weapon->HasAmmo();
}

void AGTPPoliceOfficer::StandDown()
{
	if (bStoodDown)
	{
		return;
	}
	bStoodDown = true;
	if (UCharacterMovementComponent* Legs = GetCharacterMovement())
	{
		Legs->StopMovementImmediately();
	}
	const bool bArmed = Weapon && Weapon->IsDrawn();
	if (bArmed)
	{
		Weapon->SetDrawn(false);
	}
	GTP_TRACE(LogTemp, TEXT("police: officer stands down (slot %d/%d), weapon %s"), SlotIndex, SlotCount, bArmed ? TEXT("put away") : TEXT("was not out"));
}

bool AGTPPoliceOfficer::WearUniform()
{
	USkeletalMeshComponent* Body = GetMesh();
	int32 Switch = 1;
	FParse::Value(FCommandLine::Get(), TEXT("PoliceUniform="), Switch);
	if (!Body || Switch == 0 || !UniformBody.IsValid())
	{
		return false;
	}
	USkeletalMesh* BodyMesh = Cast<USkeletalMesh>(UniformBody.TryLoad());
	if (!BodyMesh)
	{
		GTP_TRACE(LogTemp, TEXT("police: officer without uniform: the body %s does not load"), *UniformBody.ToString());
		return false;
	}
	// The crowd's bodies have no head of their own: without the face asked for, the old body is better than a headless one.
	if (UniformFace.IsValid() && !Cast<USkeletalMesh>(UniformFace.TryLoad()))
	{
		GTP_TRACE(LogTemp, TEXT("police: officer without uniform: the face %s does not load"), *UniformFace.ToString());
		return false;
	}
	Body->SetSkeletalMesh(BodyMesh);
	Body->SetRelativeRotation(FRotator(0.f, UniformYawOffset, 0.f));

	// Garments and face: skeletal meshes on the body's skeleton that take its pose (as AGTPPedestrian::Dress does).
	FString Missing;
	int32 Garments = 0;
	auto AddFollower = [this, Body, &Missing](const FSoftObjectPath& PartPath, const FString& PartName) -> USkeletalMeshComponent*
	{
		USkeletalMesh* PartMesh = PartPath.IsValid() ? Cast<USkeletalMesh>(PartPath.TryLoad()) : nullptr;
		if (!PartMesh)
		{
			if (PartPath.IsValid())
			{
				Missing += FString::Printf(TEXT(" %s"), *PartPath.GetAssetName());
			}
			return nullptr;
		}
		USkeletalMeshComponent* Part = NewObject<USkeletalMeshComponent>(this, *PartName);
		Part->SetSkeletalMesh(PartMesh);
		Part->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		Part->SetGenerateOverlapEvents(false);
		Part->SetCanEverAffectNavigation(false);
		Part->bReceivesDecals = false;
		Part->bUseAttachParentBound = true;
		Part->bSyncAttachParentLOD = true;
		Part->PrimaryComponentTick.bCanEverTick = false;
		Part->AttachToComponent(Body, FAttachmentTransformRules::SnapToTargetNotIncludingScale);
		Part->RegisterComponent();
		Part->SetLeaderPoseComponent(Body);
		UniformParts.Add(Part);
		return Part;
	};
	int32 Coloured = 0;
	int32 OwnMaterials = 0;
	for (int32 Index = 0; Index < UniformClothes.Num(); ++Index)
	{
		USkeletalMeshComponent* Part = AddFollower(UniformClothes[Index], FString::Printf(TEXT("UniformGarment%d"), Index));
		if (!Part)
		{
			continue;
		}
		++Garments;
		// The uniform's own materials, slot by slot, where the editor script made them.
		const FString GarmentName = UniformClothes[Index].GetAssetName();
		for (int32 Slot = 0; !UniformMaterialFolder.IsEmpty() && Slot < Part->GetNumMaterials(); ++Slot)
		{
			const FString MaterialName = FString::Printf(TEXT("MI_GTP_Uniform_%s_%d"), *GarmentName, Slot);
			if (UMaterialInterface* Own = LoadObject<UMaterialInterface>(nullptr, *FString::Printf(TEXT("%s/%s.%s"), *UniformMaterialFolder, *MaterialName, *MaterialName),
				nullptr, LOAD_NoWarn | LOAD_Quiet))
			{
				Part->SetMaterial(Slot, Own);
				++OwnMaterials;
			}
		}
		// The colour goes to the garments only, never to the skin.
		if (UniformColourDataIndex >= 0)
		{
			Part->SetCustomPrimitiveDataVector4(UniformColourDataIndex, FVector4(UniformColour.R, UniformColour.G, UniformColour.B, UniformColour.A));
			++Coloured;
		}
		if (UniformColourParameters.Num() > 0)
		{
			for (int32 Slot = 0; Slot < Part->GetNumMaterials(); ++Slot)
			{
				if (UMaterialInstanceDynamic* Material = Part->CreateAndSetMaterialInstanceDynamic(Slot))
				{
					// A parameter the material does not have is ignored.
					for (const FName& Parameter : UniformColourParameters)
					{
						Material->SetVectorParameterValue(Parameter, UniformColour);
					}
				}
			}
			++Coloured;
		}
	}
	USkeletalMeshComponent* Face = AddFollower(UniformFace, TEXT("UniformFace"));
	const bool bFace = Face != nullptr;
	int32 Hair = 0;
	if (Face)
	{
		UTexture* Scalp = nullptr;
		for (const FSoftObjectPath* Path : {&UniformScalpHair, &UniformScalpHairElse})
		{
			if (!Scalp && Path->IsValid() && FPackageName::DoesPackageExist(Path->GetLongPackageName()))
			{
				Scalp = Cast<UTexture>(Path->TryLoad());
			}
		}
		Hair = GTPSkin::DressHead(Face, Scalp, 0.85f, UniformNeckTuckCm);
		// The hands in the colour of the face (the crowd's body has another tone than most of its heads).
		TArray<USkeletalMeshComponent*> Skins;
		GetComponents(Skins);
		float Tone = -1.f;
		GTPSkin::MatchToFace(Face, Skins, Tone);
	}

	// Rigid pieces on the bones.
	FString Worn;
	for (int32 Index = 0; Index < UniformAccessories.Num(); ++Index)
	{
		const FGTPOfficerAccessory& Piece = UniformAccessories[Index];
		UStaticMesh* PieceMesh = Piece.Mesh.IsValid() ? Cast<UStaticMesh>(Piece.Mesh.TryLoad()) : nullptr;
		if (!PieceMesh || Body->GetBoneIndex(Piece.Bone) == INDEX_NONE)
		{
			const FString Why = PieceMesh ? FString::Printf(TEXT("no bone %s"), *Piece.Bone.ToString()) : FString(TEXT("does not load"));
			Missing += FString::Printf(TEXT(" %s (%s)"), *Piece.Mesh.GetAssetName(), *Why);
			continue;
		}
		UStaticMeshComponent* Part = NewObject<UStaticMeshComponent>(this, *FString::Printf(TEXT("UniformPiece%d"), Index));
		Part->SetMobility(EComponentMobility::Movable);
		Part->SetStaticMesh(PieceMesh);
		Part->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		Part->SetGenerateOverlapEvents(false);
		Part->SetCanEverAffectNavigation(false);
		Part->bReceivesDecals = false;
		Part->PrimaryComponentTick.bCanEverTick = false;
		Part->AttachToComponent(Body, FAttachmentTransformRules::SnapToTargetNotIncludingScale, Piece.Bone);
		Part->SetRelativeTransform(FTransform(Piece.Rotation, Piece.Location, FVector(Piece.Scale)));
		Part->RegisterComponent();
		UniformParts.Add(Part);
		Worn += FString::Printf(TEXT(" %s on %s"), *Piece.Mesh.GetAssetName(), *Piece.Bone.ToString());
	}
	const FString FaceName = bFace ? UniformFace.GetAssetName() : FString(TEXT("none"));
	const FString LoopName = UniformRunAnimation.IsValid() ? UniformRunAnimation.GetAssetName() : FString(TEXT("none"));
	GTP_TRACE(LogTemp, TEXT("police: officer in uniform: body %s, %d garment(s) of %d (%d given the colour, %d slot(s) given the uniform's own material), face %s (short hair on %d of its materials), run loop %s; pieces:%s; left out:%s"),
		*BodyMesh->GetName(), Garments, UniformClothes.Num(), Coloured, OwnMaterials, *FaceName, Hair, *LoopName, Worn.IsEmpty() ? TEXT(" none") : *Worn,
		Missing.IsEmpty() ? TEXT(" nothing") : *Missing);
	return true;
}

void AGTPPoliceOfficer::EndPlay(const EEndPlayReason::Type EndPlayReason)
{
	GTP_TRACE(LogTemp, TEXT("police: officer ends (reason %d) at %s after %.1f s"), static_cast<int32>(EndPlayReason), *GetActorLocation().ToCompactString(),
		GetWorld() ? GetWorld()->GetTimeSeconds() - SpawnTime : 0.0);
	Super::EndPlay(EndPlayReason);
}

bool AGTPPoliceOfficer::HasLineOfSight(const FVector& From, const AActor& Target) const
{
	FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPOfficerSight), false, this);
	Params.AddIgnoredActor(&Target);
	FHitResult Hit;
	return !GetWorld()->LineTraceSingleByChannel(Hit, From, Target.GetActorLocation() + FVector(0.f, 0.f, 60.f), ECC_Visibility, Params);
}

bool AGTPPoliceOfficer::IsWayBlocked(const FVector& Direction, const AActor* Ignored, FVector& OutNormal) const
{
	FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPOfficerWay), false, this);
	if (Ignored)
	{
		Params.AddIgnoredActor(Ignored);
	}
	FCollisionObjectQueryParams Objects;
	Objects.AddObjectTypesToQuery(ECC_WorldStatic);
	Objects.AddObjectTypesToQuery(ECC_WorldDynamic);
	Objects.AddObjectTypesToQuery(ECC_Vehicle);
	// A ball at his waist, a step and a half ahead: the ground and the kerbs pass under it.
	const FVector Start = GetActorLocation();
	FHitResult Hit;
	if (!GetWorld()->SweepSingleByObjectType(Hit, Start, Start + Direction * 150.f, FQuat::Identity, Objects, FCollisionShape::MakeSphere(30.f), Params))
	{
		return false;
	}
	// The ground he walks up is not in his way.
	if (Hit.ImpactNormal.Z > 0.6f)
	{
		return false;
	}
	FVector Face(Hit.ImpactNormal.X, Hit.ImpactNormal.Y, 0.f);
	if (Hit.bStartPenetrating || Face.IsNearlyZero())
	{
		Face = -Direction;
	}
	OutNormal = Face.GetSafeNormal2D();
	return true;
}

bool AGTPPoliceOfficer::IsOutOfAction() const
{
	const UGTPHealthComponent* Health = FindComponentByClass<UGTPHealthComponent>();
	return (Health && Health->IsDead()) || (GetCharacterMovement() && GetCharacterMovement()->MovementMode == MOVE_None);
}

void AGTPPoliceOfficer::GetOffCars()
{
	const UCharacterMovementComponent* Legs = GetCharacterMovement();
	const float Now = static_cast<float>(GetWorld()->GetTimeSeconds());
	if (!Legs || Legs->MovementMode != MOVE_Walking || Now < NextJumpOffTime)
	{
		return;
	}
	const AGTPVehicle* Under = Cast<AGTPVehicle>(Legs->CurrentFloor.HitResult.GetActor());
	if (!Under)
	{
		return;
	}
	NextJumpOffTime = Now + 1.5f;
	// To the side he is nearer to; the other one when that did not get him off (a wall, another car).
	const FVector Side = Under->GetActorRightVector().GetSafeNormal2D();
	const double Nearer = FVector::DotProduct(GetActorLocation() - Under->GetActorLocation(), Side) >= 0.0 ? 1.0 : -1.0;
	LaunchCharacter(Side * (JumpsOff % 2 == 0 ? Nearer : -Nearer) * 320.0 + FVector(0.0, 0.0, 180.0), true, true);
	++JumpsOff;
	GTP_TRACE(LogTemp, TEXT("police: officer stood on %s, jumps off it (%d)"), *Under->GetName(), JumpsOff);
}

void AGTPPoliceOfficer::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);
	PlayStride();
	WatchFeet();
	APlayerController* PC = UGameplayStatics::GetPlayerController(this, 0);
	UGTPWantedComponent* Wanted = PC ? PC->FindComponentByClass<UGTPWantedComponent>() : nullptr;
	const APawn* Pawn = PC ? PC->GetPawn() : nullptr;
	const UGTPHealthComponent* Health = UGTPHealthComponent::Find(this);
	if (Health && Health->IsDead())
	{
		// Lying there, he went on seeing the player, arresting him and shooting at him.
		if (!bDeadTold)
		{
			bDeadTold = true;
			if (Weapon)
			{
				Weapon->SetDrawn(false);
			}
			if (Wanted)
			{
				Wanted->UnregisterOfficer(this);
			}
			GTP_TRACE(LogTemp, TEXT("police: officer dead (slot %d/%d): sees and shoots no more"), SlotIndex, SlotCount);
		}
		return;
	}
	if (GetCharacterMovement() && GetCharacterMovement()->MovementMode == MOVE_None)
	{
		return; // Knocked down (GTPRagdoll.h gives his legs back when he is up).
	}
	GetOffCars();
	if (Wanted && Wanted->GetStars() <= 0 && bStandsStill)
	{
		StandDown();
	}
	if (!Wanted || !Pawn || Wanted->GetStars() <= 0)
	{
		return;
	}
	// Back after him: the weapon comes out again with the first shot (FireAt).
	bStoodDown = false;
	const int32 Stars = Wanted->GetStars();
	const FVector Here = GetActorLocation();
	const FVector Player = Pawn->GetActorLocation();
	const float Distance = static_cast<float>(FVector::Dist2D(Here, Player));

	// Line of sight is traced at 5 Hz.
	const float Now = static_cast<float>(GetWorld()->GetTimeSeconds());
	if (Now >= NextLosTime)
	{
		NextLosTime = Now + 0.2f;
		bLosCached = Distance <= Wanted->NoticeRange || HasLineOfSight(Here + FVector(0.f, 0.f, 80.f), *Pawn);
	}
	const bool bSees = bLosCached;

	FVector Goal = Player;
	if (bSees)
	{
		SearchSeconds = 0.f;
	}
	else
	{
		if (SearchSeconds <= 0.f)
		{
			GTP_TRACE(LogTemp, TEXT("police: officer lost sight, searching (slot %d/%d)"), SlotIndex, SlotCount);
		}
		SearchSeconds += DeltaSeconds;
		float Ox = 0.f, Oy = 0.f;
		GTPPoliceTactics::SearchOffset(Tactics, SlotIndex, SlotCount, SearchSeconds, Ox, Oy);
		const FVector Last = Wanted->GetLastKnownLocation();
		// Go to the last known position first, then sweep the circle around it.
		const bool bAtLast = FVector::Dist2D(Here, Last) < Tactics.ArriveRadius * 3.f;
		FVector Sweep = Last + FVector(Ox, Oy, 0.f);
		if (SearchPoints.Num() > 0)
		{
			// EQS points: each officer starts on a different one and moves to the next every 8 s.
			const int32 Pick = (SlotIndex + static_cast<int32>(SearchSeconds / 8.f)) % SearchPoints.Num();
			Sweep = FVector(SearchPoints[Pick].X, SearchPoints[Pick].Y, Here.Z);
		}
		Goal = SearchSeconds > 4.f && bAtLast ? Sweep : Last;
	}

	// He does not see him: along the pavements and over the crossings, for a building may stand between.
	if (bSees || !Walkways.IsValid())
	{
		if (bSees && !bWalkTold && Walk.Points.size() > 1)
		{
			bWalkTold = true;
			GTP_TRACE(LogTemp, TEXT("police on foot: officer sees him, %.0f m away, %.0f s after getting out (%d point(s) of his way skipped)"),
				Distance * 0.01f, Now - SpawnTime, Walk.Skipped);
		}
		Walk.Clear();
	}
	else
	{
		const GTPWalk::FPoint To = Walk.Step(FootSettings, *Walkways, {static_cast<float>(Here.X), static_cast<float>(Here.Y)},
			{static_cast<float>(Goal.X), static_cast<float>(Goal.Y)}, DeltaSeconds);
		Goal = FVector(To.X, To.Y, Goal.Z);
	}

	// A car that stands: to the driver's door, every other one of them; the others stay beside it.
	const AGTPVehicle* HisCar = Cast<AGTPVehicle>(Pawn);
	const bool bToTheDoor = bSees && HisCar && SlotIndex % 2 == 0 && Distance < 1500.f && Wanted->DoesPlayerGiveUp() && Wanted->GoToTheDoor();
	if (bToTheDoor)
	{
		const USkeletalMesh* Body = HisCar->GetMesh() ? HisCar->GetMesh()->GetSkeletalMeshAsset() : nullptr;
		const FVector Size = Body ? Body->GetBounds().BoxExtent : FVector(220.0, 90.0, 80.0);
		const FTransform Frame(FRotator(0.f, HisCar->GetActorRotation().Yaw, 0.f), Player);
		const FVector Mine = Frame.InverseTransformPosition(Here);
		const FVector Door = Frame.InverseTransformPosition(HisCar->GetDriverDoor());
		const GTPDoorWalk::FPoint To = GTPDoorWalk::Next({static_cast<float>(Size.X) * 0.01f, static_cast<float>(Size.Y) * 0.01f, 0.6f},
			{static_cast<float>(Mine.X) * 0.01f, static_cast<float>(Mine.Y) * 0.01f}, {static_cast<float>(Door.X) * 0.01f, static_cast<float>(Door.Y) * 0.01f});
		Goal = Frame.TransformPosition(FVector(To.X * 100.0, To.Y * 100.0, 0.0));
		Goal.Z = Player.Z;
	}

	// Close in until about two metres, then hold (the arrest is the wanted component's, by proximity). A man he shoots
	// at he shoots from further, and comes up to him once he gives up.
	const bool bEmpty = IsEmptyHanded();
	if (bEmpty && !bEmptyTold)
	{
		// He stayed a metre or two from a running player, neither shooting nor arresting him: now he seizes him.
		bEmptyTold = true;
		if (Weapon)
		{
			Weapon->SetDrawn(false);
		}
		GTP_TRACE(LogTemp, TEXT("police: officer has nothing left to shoot with, %.0f m away: goes to seize him (slot %d/%d)"), Distance * 0.01f, SlotIndex, SlotCount);
	}
	const bool bShoots = bSees && !bEmpty && GTPPoliceTactics::ShootsOnSight(Tactics, Stars, Wanted->IsPlayerAggressive());
	const bool bFar = FVector::Dist2D(Here, Goal) > (bToTheDoor ? 60.f : GTPPoliceTactics::HoldRange(Tactics, bShoots, Wanted->DoesPlayerGiveUp(), bHoldsFire, bSees && bEmpty));
	bHoldsFire = bShoots && !bFar;
	if (bFar)
	{
		FVector Direction = (Goal - Here).GetSafeNormal2D();
		// Something in the way (a wall, a car, his own, the street's furniture): along it, the same hand on it,
		// until the way is free. At gate 75 the one officer stayed 36 m from the stopped player for 25 s: he
		// walked straight at his goal, whatever stood between.
		FVector Wall = FVector::ZeroVector;
		FVector NextWall = FVector::ZeroVector;
		const bool bBlocked = IsWayBlocked(Direction, Pawn, Wall);
		bool bAlongBlocked = false;
		if (bBlocked)
		{
			float AlongX = 0.f;
			float AlongY = 0.f;
			Detour.Along(static_cast<float>(Direction.X), static_cast<float>(Direction.Y), static_cast<float>(Wall.X), static_cast<float>(Wall.Y), AlongX, AlongY);
			bAlongBlocked = IsWayBlocked(FVector(AlongX, AlongY, 0.f), Pawn, NextWall);
		}
		float WalkX = 0.f;
		float WalkY = 0.f;
		const int32 TurnsBefore = Detour.Detours + Detour.Flips;
		Detour.Step(DeltaSeconds, static_cast<float>(Here.X) * 0.01f, static_cast<float>(Here.Y) * 0.01f, static_cast<float>(Direction.X),
			static_cast<float>(Direction.Y), bBlocked, static_cast<float>(Wall.X), static_cast<float>(Wall.Y), bAlongBlocked,
			static_cast<float>(NextWall.X), static_cast<float>(NextWall.Y), WalkX, WalkY);
		if (Detour.Detours + Detour.Flips != TurnsBefore)
		{
			GTP_TRACE(LogTemp, TEXT("police: officer goes round something (hand %d, %d detour(s), %d change(s) of hand), %.0f m from his goal"), Detour.Hand,
				Detour.Detours, Detour.Flips, FVector::Dist2D(Here, Goal) * 0.01);
		}
		Direction = FVector(WalkX, WalkY, 0.f);
		AddMovementInput(Direction, 1.f);
		const FRotator Face = Direction.Rotation();
		SetActorRotation(FRotator(0.f, Face.Yaw, 0.f));
	}
	else if (bSees)
	{
		SetActorRotation(FRotator(0.f, (Player - Here).Rotation().Yaw, 0.f));
	}

	FireCooldown = FMath::Max(0.f, FireCooldown - DeltaSeconds);
	if (Weapon && !bEmpty && bSees && GTPPoliceTactics::MayFire(Tactics, Stars, Wanted->IsPlayerAggressive(), Distance, true, FireCooldown))
	{
		const bool bFired = Weapon->FireAt(Player + FVector(0.f, 0.f, 40.f), GTPPoliceTactics::SpreadFactor(Tactics, Stars)
			* GTPPoliceTactics::TargetSpread(Distance, static_cast<float>(Pawn->GetVelocity().Size2D())));
		GTP_TRACE(LogTemp, TEXT("police: officer %s at %.0f m stars=%d"), bFired ? TEXT("fires") : TEXT("dry"), Distance * 0.01f, Stars);
		FireCooldown = GTPPoliceTactics::FireInterval(Tactics, Stars);
	}
}
