#include "GTPCombat.h"

#include "GTPBulletBody.h"
#include "GTPCombatInput.h"
#include "GTPCombatMelee.h"
#include "GTPHitReaction.h"
#include "GTPLog.h"
#include "GTPMinimap.h"
#include "GTPPedestrians.h"
#include "GTPPoliceOfficer.h"
#include "GTPRagdoll.h"
#include "GTPSurfaceLogic.h"
#include "GTPVehicle.h"
#include "GTPThreat.h"
#include "GTPWeapon.h"
#include "GTPWeaponPickup.h"
#include "Components/CapsuleComponent.h"
#include "Components/DecalComponent.h"
#include "Components/PrimitiveComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/TargetPoint.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/Character.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/GameModeBase.h"
#include "GameFramework/PlayerController.h"
#include "Kismet/GameplayStatics.h"
#include "Materials/MaterialInterface.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "NiagaraCommon.h"
#include "NiagaraComponent.h"
#include "NiagaraFunctionLibrary.h"
#include "NiagaraSystem.h"
#include "PhysicalMaterials/PhysicalMaterial.h"
#include "TimerManager.h"
#include "WheeledVehiclePawn.h"

DEFINE_LOG_CATEGORY(LogGTPCombat);

namespace
{
	const FName CombatHospitalTag(TEXT("GTPHospital"));
	constexpr float CombatHealthStepSeconds = 0.1f;

	uint8 CombatSurfaceOf(const FHitResult& Hit, bool& bGlass)
	{
		FString Name;
		if (const UPhysicalMaterial* Phys = Hit.PhysMaterial.Get())
		{
			Name = Phys->GetName();
		}
		if (const UPrimitiveComponent* Component = Hit.GetComponent())
		{
			if (const UMaterialInterface* Material = Component->GetMaterial(FMath::Max(0, int32(Hit.ElementIndex))))
			{
				Name += TEXT(" ") + Material->GetName();
			}
		}
		const FString Lower = Name.ToLower();
		bGlass = Lower.Contains(TEXT("glass")) || Lower.Contains(TEXT("vitre")) || Lower.Contains(TEXT("window"));
		const uint8 Id = GTPSurfaceFromName(TCHAR_TO_UTF8(*Lower));
		return Id == GTPSurfaceId::Unknown ? GTPSurfaceId::Asphalt : Id;
	}
}

bool UGTPCombatSubsystem::IsEnabled()
{
	int32 Value = 1;
	FParse::Value(FCommandLine::Get(), TEXT("-Combat="), Value);
	return Value != 0;
}

UGTPCombatSubsystem* UGTPCombatSubsystem::Get(const UObject* WorldContext)
{
	const UWorld* World = WorldContext ? WorldContext->GetWorld() : nullptr;
	return World ? World->GetSubsystem<UGTPCombatSubsystem>() : nullptr;
}

bool UGTPCombatSubsystem::ShouldCreateSubsystem(UObject* Outer) const
{
	return IsEnabled() && Super::ShouldCreateSubsystem(Outer);
}

void UGTPCombatSubsystem::OnWorldBeginPlay(UWorld& InWorld)
{
	Super::OnWorldBeginPlay(InWorld);
	if (!InWorld.IsGameWorld())
	{
		return;
	}
	GTP_TRACE(LogGTPCombat, TEXT("combat: on (-Combat=0 turns it off)"));
	InWorld.GetTimerManager().SetTimer(HealthTimer, FTimerDelegate::CreateUObject(this, &UGTPCombatSubsystem::StepHealth), CombatHealthStepSeconds, true);
	InWorld.GetTimerManager().SetTimer(EquipTimer, FTimerDelegate::CreateUObject(this, &UGTPCombatSubsystem::EquipPlayer), 0.5f, true, 0.2f);
	int32 Bench = 0;
	FParse::Value(FCommandLine::Get(), TEXT("-CombatBench="), Bench);
	if (Bench != 0)
	{
		BenchMode = Bench;
		GTP_TRACE(LogGTPCombat, TEXT("combat: firefight bench on (a shot every 0.45 s, %s)"),
			Bench == 2 ? TEXT("walking a circle, hip fire") : TEXT("standing, shoulder aim"));
		InWorld.GetTimerManager().SetTimer(BenchTimer, FTimerDelegate::CreateUObject(this, &UGTPCombatSubsystem::BenchShot), 0.45f, true, 3.0f);
		if (Bench == 2)
		{
			InWorld.GetTimerManager().SetTimer(BenchWalkTimer, FTimerDelegate::CreateUObject(this, &UGTPCombatSubsystem::BenchWalk), 0.02f, true, 3.0f);
		}
	}
	FTimerHandle WarmUp;
	InWorld.GetTimerManager().SetTimer(WarmUp, FTimerDelegate::CreateUObject(this, &UGTPCombatSubsystem::WarmUpEffects), 1.0f, false);
}

void UGTPCombatSubsystem::Deinitialize()
{
	if (UWorld* World = GetWorld())
	{
		World->GetTimerManager().ClearTimer(HealthTimer);
		World->GetTimerManager().ClearTimer(EquipTimer);
		World->GetTimerManager().ClearTimer(RespawnTimer);
		World->GetTimerManager().ClearTimer(BenchTimer);
		World->GetTimerManager().ClearTimer(BenchWalkTimer);
	}
	Bodies.Reset();
	Super::Deinitialize();
}

APawn* UGTPCombatSubsystem::GetPlayerPawn() const
{
	const APlayerController* PC = GetWorld() ? GetWorld()->GetFirstPlayerController() : nullptr;
	return PC ? PC->GetPawn() : nullptr;
}

bool UGTPCombatSubsystem::IsPlayer(const AActor* Actor) const
{
	if (!Actor)
	{
		return false;
	}
	const APawn* Pawn = Cast<APawn>(Actor);
	if (Pawn && Pawn->IsPlayerControlled())
	{
		return true;
	}
	// The player's body seated in the car the player drives (drive-by).
	const AGTPVehicle* Car = Cast<AGTPVehicle>(GetPlayerPawn());
	return Car && Car->GetDriver() == Actor;
}

AActor* UGTPCombatSubsystem::FindAimTarget(const FVector& Origin, const FVector& Direction, float ConeDeg, float MaxDistanceM, const AActor* Ignore) const
{
	UWorld* World = GetWorld();
	if (!World)
	{
		return nullptr;
	}
	GTPAimAssist::FSettings Settings;
	Settings.SnapConeDeg = ConeDeg;
	Settings.MaxDistanceM = MaxDistanceM;
	const FVector Dir = Direction.GetSafeNormal();
	const double MaxCm = static_cast<double>(MaxDistanceM) * 100.0;
	std::vector<GTPAimAssist::FTarget> Targets;
	TArray<AActor*> Actors;
	auto Consider = [&](AActor* Body)
	{
		if (!Body || Body == Ignore || IsPlayer(Body) || Body->IsHidden())
		{
			return;
		}
		// Chest height: a body's location is its middle (character capsule or pedestrian root at the feet).
		const FVector Chest = Body->GetActorLocation() + FVector(0.f, 0.f, Cast<ACharacter>(Body) ? 30.f : 130.f);
		// The angle to the point of the body's axis nearest to the aim line, not to the chest: up close a gun on
		// the legs is far from the chest in degrees (40 cm at 1.3 m is 17 degrees) and still on the person.
		FVector Bottom;
		FVector Top;
		GetBodyAxis(Body, Bottom, Top);
		FVector OnLine;
		FVector OnBody;
		FMath::SegmentDistToSegmentSafe(Origin, Origin + Dir * MaxCm, Bottom, Top, OnLine, OnBody);
		const FVector To = OnBody - Origin;
		const double Distance = To.Size();
		if (Distance > MaxCm || Distance < 1.0)
		{
			return;
		}
		const float Angle = static_cast<float>(FMath::RadiansToDegrees(FMath::Acos(FMath::Clamp(FVector::DotProduct(To / Distance, Dir), -1.0, 1.0))));
		if (Angle > ConeDeg)
		{
			return;
		}
		GTPAimAssist::FTarget Target;
		Target.AngleDeg = Angle;
		Target.DistanceM = static_cast<float>(Distance * 0.01);
		const UGTPHealthComponent* Health = Body->FindComponentByClass<UGTPHealthComponent>();
		Target.bExcluded = Health && Health->IsDead();
		Target.bHostile = Cast<AGTPPoliceOfficer>(Body) != nullptr;
		FHitResult Block;
		FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPAimTarget), false, Ignore);
		Params.AddIgnoredActor(Body);
		Params.AddIgnoredActor(GetPlayerPawn());
		Target.bVisible = !World->LineTraceSingleByChannel(Block, Origin, Chest, ECC_Visibility, Params);
		Targets.push_back(Target);
		Actors.Add(Body);
	};
	for (TActorIterator<ACharacter> It(World); It; ++It)
	{
		Consider(*It);
	}
	for (TActorIterator<AGTPPedestrian> It(World); It; ++It)
	{
		// Attached: the clothes of a driver on foot, already considered as a character (GTPDriverLook.h).
		if (!It->GetAttachParentActor())
		{
			Consider(*It);
		}
	}
	const int Best = GTPAimAssist::PickSnapTarget(Targets, Settings);
	return Best >= 0 ? Actors[Best] : nullptr;
}

AActor* UGTPCombatSubsystem::FindReticleTarget(const FVector& View, const FVector& Direction, double MaxCm, const AActor* Ignore, FVector& OutMiddle) const
{
	UWorld* World = GetWorld();
	const FVector Dir = Direction.GetSafeNormal();
	if (!World || Dir.IsNearlyZero() || MaxCm < 1.0)
	{
		return nullptr;
	}
	const FVector End = View + Dir * MaxCm;
	AActor* Best = nullptr;
	double BestAlong = MaxCm;
	auto Consider = [&](AActor* Body)
	{
		if (!Body || Body == Ignore || IsPlayer(Body) || Body->IsHidden())
		{
			return;
		}
		const UGTPHealthComponent* Health = Body->FindComponentByClass<UGTPHealthComponent>();
		if (Health && Health->IsDead())
		{
			return;
		}
		FVector Bottom;
		FVector Top;
		GetBodyAxis(Body, Bottom, Top);
		FVector OnLine;
		FVector OnBody;
		FMath::SegmentDistToSegmentSafe(View, End, Bottom, Top, OnLine, OnBody);
		const double Along = FVector::DotProduct(OnLine - View, Dir);
		if (Along > 1.0 && Along < BestAlong && FVector::Dist(OnLine, OnBody) <= ReticleBodyRadiusCm)
		{
			BestAlong = Along;
			Best = Body;
			OutMiddle = (Bottom + Top) * 0.5;
		}
	};
	for (TActorIterator<ACharacter> It(World); It; ++It)
	{
		Consider(*It);
	}
	for (TActorIterator<AGTPPedestrian> It(World); It; ++It)
	{
		// Attached: the clothes of a driver on foot, already considered as a character (GTPDriverLook.h).
		if (!It->GetAttachParentActor())
		{
			Consider(*It);
		}
	}
	return Best;
}

AActor* UGTPCombatSubsystem::FindBulletBody(const FVector& From, const FVector& Direction, double MinCm, double MaxCm, const AActor* Shooter, bool bFromPlayer, FHitResult& OutHit) const
{
	static const bool bHitPeople = [] {
		int32 Value = 1;
		FParse::Value(FCommandLine::Get(), TEXT("BulletsHitPeople="), Value);
		return Value != 0;
	}();
	static const bool bPoliceBullets = [] {
		int32 Value = 1;
		FParse::Value(FCommandLine::Get(), TEXT("PoliceBullets="), Value);
		return Value != 0;
	}();
	UWorld* World = GetWorld();
	const FVector Dir = Direction.GetSafeNormal();
	if (!World || Dir.IsNearlyZero() || !bHitPeople || (!bFromPlayer && !bPoliceBullets))
	{
		return nullptr;
	}
	AActor* Best = nullptr;
	GTPBulletBody::FHit BestHit;
	const GTPBulletBody::FVec Start{From.X, From.Y, From.Z};
	const GTPBulletBody::FVec Way{Dir.X, Dir.Y, Dir.Z};
	auto Consider = [&](AActor* Body)
	{
		// In a car the car is hit (HitThroughPlayerCar); a body on the ground is under the line of the gun.
		if (!Body || Body == Shooter || Body->IsHidden() || IsPlayer(Body) == bFromPlayer || Body->GetAttachParentActor())
		{
			return;
		}
		const AGTPPedestrian* Passer = Cast<AGTPPedestrian>(Body);
		const UGTPRagdollComponent* Fall = Body->FindComponentByClass<UGTPRagdollComponent>();
		const UGTPHealthComponent* Health = Body->FindComponentByClass<UGTPHealthComponent>();
		if ((Passer && Passer->IsRagdoll()) || (Fall && Fall->IsRagdoll()) || (Health && Health->IsDead()))
		{
			return;
		}
		FVector Bottom;
		FVector Top;
		GetBodyAxis(Body, Bottom, Top);
		const GTPBulletBody::FHit Found = GTPBulletBody::Find(Start, Way, {Bottom.X, Bottom.Y, Bottom.Z}, Top.Z, MinCm, Best ? BestHit.Along : MaxCm);
		if (Found.Part != GTPBulletBody::EPart::None)
		{
			Best = Body;
			BestHit = Found;
		}
	};
	if (bFromPlayer)
	{
		for (TActorIterator<ACharacter> It(World); It; ++It)
		{
			Consider(*It);
		}
		for (TActorIterator<AGTPPedestrian> It(World); It; ++It)
		{
			Consider(*It);
		}
	}
	else
	{
		Consider(Cast<ACharacter>(GetPlayerPawn())); // at the wheel the pawn is the car
	}
	if (!Best)
	{
		return nullptr;
	}
	OutHit = FHitResult(Best, Best->FindComponentByClass<USkeletalMeshComponent>(), FVector(BestHit.Point.X, BestHit.Point.Y, BestHit.Point.Z), -Dir);
	OutHit.bBlockingHit = true;
	OutHit.Distance = static_cast<float>(BestHit.Along);
	OutHit.TraceStart = From;
	OutHit.TraceEnd = From + Dir * MaxCm;
	OutHit.BoneName = FName(UTF8_TO_TCHAR(GTPBulletBody::BoneOf(BestHit.Part)));
	return Best;
}

void UGTPCombatSubsystem::HitThroughPlayerCar(const FHitResult& Hit, const FVector& Direction, const GTPDamage::FWeaponDamage& Damage, AActor* Shooter)
{
	const AGTPVehicle* Car = Cast<AGTPVehicle>(Hit.GetActor());
	ACharacter* Driver = Car && Car == GetPlayerPawn() ? Car->GetDriver() : nullptr;
	const USkeletalMeshComponent* Body = Driver ? Driver->GetMesh() : nullptr;
	static const FName PelvisBone(TEXT("pelvis"));
	static const FName HeadBone(TEXT("head"));
	UGTPHealthComponent* Health = Driver ? UGTPHealthComponent::Find(Driver, true) : nullptr;
	if (!Health || Health->IsDead() || !Body || !Body->DoesSocketExist(PelvisBone) || !Body->DoesSocketExist(HeadBone))
	{
		return;
	}
	// The line goes on through the door, the glass or the boot, 3 m at most.
	FVector OnLine;
	FVector OnBody;
	FMath::SegmentDistToSegmentSafe(Hit.ImpactPoint, Hit.ImpactPoint + Direction * 300.0, Body->GetSocketLocation(PelvisBone), Body->GetSocketLocation(HeadBone), OnLine, OnBody);
	if (FVector::Dist(OnLine, OnBody) > 25.0)
	{
		return;
	}
	GTPDamage::FDifficulty Difficulty;
	Difficulty.PlayerTakes = PlayerDamageTaken;
	FGTPCombatHit Through;
	Through.Instigator = Shooter;
	Through.Victim = Driver;
	Through.Location = OnBody;
	Through.Direction = Direction;
	Through.Damage = Damage;
	Through.FixedDamage = GTPBulletBody::DamageAtTheWheel(GTPDamage::ComputeDamage(Damage, GTPDamage::EZone::Torso, 0.f, true, Difficulty),
		Health->GetHealth01() * Health->GetSettings().MaxHealth);
	if (Through.FixedDamage > 0.f)
	{
		++BulletsThroughCar;
		ApplyHit(Through);
	}
}

void UGTPCombatSubsystem::ForgetBody(AActor* Body)
{
	if (!Body)
	{
		return;
	}
	if (UGTPHealthComponent* Health = Body->FindComponentByClass<UGTPHealthComponent>())
	{
		Health->Revive(0.f);
	}
	if (UGTPHitReactionComponent* Reaction = Body->FindComponentByClass<UGTPHitReactionComponent>())
	{
		Reaction->Forget();
	}
	if (BloodStains.Remove(Body) > 0)
	{
		if (USkeletalMeshComponent* Mesh = Body->FindComponentByClass<USkeletalMeshComponent>())
		{
			Mesh->SetScalarParameterValueOnMaterials(TEXT("GTPBlood"), 0.f);
		}
	}
}

float UGTPCombatSubsystem::GetSecondsSincePlayerHurt(FVector& OutFrom) const
{
	OutFrom = LastPlayerHurtFrom;
	return LastPlayerHurtTime >= 0.0 && GetWorld() ? static_cast<float>(GetWorld()->GetTimeSeconds() - LastPlayerHurtTime) : -1.f;
}

void UGTPCombatSubsystem::TellShotsAtPlayer()
{
	const double Now = GetWorld() ? GetWorld()->GetTimeSeconds() : 0.0;
	if (ShotsAtPlayer <= 0 || Now < NextShotsTold)
	{
		return;
	}
	NextShotsTold = Now + 10.0;
	const APawn* Pawn = GetPlayerPawn();
	const AGTPVehicle* Car = Cast<AGTPVehicle>(Pawn);
	const AActor* Man = Car ? static_cast<const AActor*>(Car->GetDriver()) : Pawn;
	const UGTPHealthComponent* Health = Man ? Man->FindComponentByClass<UGTPHealthComponent>() : nullptr;
	GTP_TRACE(LogGTPCombat, TEXT("police: %d shots at the player, %d on him (%d through his car), %.0f damage, health %.0f %%"), ShotsAtPlayer, BulletsOnPlayer, BulletsThroughCar,
		BulletDamageToPlayer, Health ? Health->GetHealth01() * 100.f : -1.f);
	ShotsAtPlayer = BulletsOnPlayer = BulletsThroughCar = 0;
	BulletDamageToPlayer = 0.f;
}

void UGTPCombatSubsystem::GetBodyAxis(const AActor* Body, FVector& OutBottom, FVector& OutTop) const
{
	const FVector At = Body ? Body->GetActorLocation() : FVector::ZeroVector;
	const ACharacter* Character = Cast<ACharacter>(Body);
	if (Character && Character->GetCapsuleComponent())
	{
		const FVector Half(0.f, 0.f, Character->GetCapsuleComponent()->GetScaledCapsuleHalfHeight());
		OutBottom = At - Half;
		OutTop = At + Half;
		return;
	}
	OutBottom = At;
	OutTop = At + FVector(0.f, 0.f, BodyHeightCm);
}

void UGTPCombatSubsystem::SnapPlayerAim(UGTPWeaponComponent* Weapon)
{
	APlayerController* PC = GetWorld() ? GetWorld()->GetFirstPlayerController() : nullptr;
	if (!PC || !Weapon || !bAimAssist)
	{
		return;
	}
	FVector Eye;
	FRotator View;
	PC->GetPlayerViewPoint(Eye, View);
	AActor* Target = FindAimTarget(Eye, View.Vector(), AimSnapConeDeg, AimSnapDistanceM, Weapon->GetOwner());
	if (!Target)
	{
		return;
	}
	const FVector Chest = Target->GetActorLocation() + FVector(0.f, 0.f, Cast<ACharacter>(Target) ? 30.f : 130.f);
	FRotator Snap = (Chest - Eye).Rotation();
	Snap.Roll = 0.f;
	PC->SetControlRotation(Snap);
	GTP_TRACE(LogGTPCombat, TEXT("combat: aim snapped to %s"), *Target->GetName());
}

void UGTPCombatSubsystem::RegisterHealth(UGTPHealthComponent* Health)
{
	if (Health)
	{
		Bodies.AddUnique(Health);
	}
}

void UGTPCombatSubsystem::UnregisterHealth(UGTPHealthComponent* Health)
{
	Bodies.Remove(Health);
}

void UGTPCombatSubsystem::StepHealth()
{
	for (int32 I = Bodies.Num() - 1; I >= 0; --I)
	{
		UGTPHealthComponent* Health = Bodies[I];
		if (!IsValid(Health))
		{
			Bodies.RemoveAtSwap(I);
			continue;
		}
		Health->Step(CombatHealthStepSeconds);
	}
	TellShotsAtPlayer();
}

void UGTPCombatSubsystem::EquipPlayer()
{
	APlayerController* PC = GetWorld() ? GetWorld()->GetFirstPlayerController() : nullptr;
	if (!PC)
	{
		return;
	}
	if (!Input)
	{
		Input = NewObject<UGTPCombatInput>(this, TEXT("GTPCombatInput"), RF_Transient);
	}
	Input->Bind(PC);

	ACharacter* Character = Cast<ACharacter>(PC->GetPawn());
	// At the wheel: the seated driver keeps the gun for drive-by (one-handed weapons only).
	AGTPVehicle* Car = Cast<AGTPVehicle>(PC->GetPawn());
	ACharacter* Driver = Car ? Car->GetDriver() : nullptr;
	const bool bDriving = Driver != nullptr && Driver == EquippedPawn.Get();
	Input->UpdateContext(DeadPawn.IsValid() ? UGTPCombatInput::EMode::None
		: (Character ? UGTPCombatInput::EMode::OnFoot : (bDriving ? UGTPCombatInput::EMode::Driving : UGTPCombatInput::EMode::None)));
	if (APawn* Equipped = EquippedPawn.Get())
	{
		if (UGTPWeaponComponent* Held = Equipped->FindComponentByClass<UGTPWeaponComponent>())
		{
			Held->SetDriveBy(bDriving ? Car : nullptr);
		}
	}
	if (!Character || EquippedPawn.Get() == Character)
	{
		return;
	}
	EquippedPawn = Character;
	UGTPHealthComponent* Health = UGTPHealthComponent::Find(Character, true);
	Health->OnDied.AddUObject(this, &UGTPCombatSubsystem::OnHealthDied);
	if (UGTPHitReactionComponent::IsEnabled() && !Character->FindComponentByClass<UGTPHitReactionComponent>())
	{
		UGTPHitReactionComponent* Reaction = NewObject<UGTPHitReactionComponent>(Character, TEXT("GTPHitReaction"));
		Reaction->RegisterComponent();
	}
	UGTPWeaponComponent* Weapon = Character->FindComponentByClass<UGTPWeaponComponent>();
	if (!Weapon)
	{
		Weapon = NewObject<UGTPWeaponComponent>(Character, TEXT("GTPWeapon"));
		Weapon->bPlayerControlled = true;
		Weapon->RegisterComponent();
	}
	if (!Character->FindComponentByClass<UGTPCombatMeleeComponent>())
	{
		UGTPCombatMeleeComponent* Fists = NewObject<UGTPCombatMeleeComponent>(Character, TEXT("GTPFists"));
		Fists->RegisterComponent();
	}
	GTP_TRACE(LogGTPCombat, TEXT("combat: player %s equipped (health %.0f, pistol %d/%d)"), *Character->GetName(), Health->GetHealth(),
		Weapon->GetMagazine(), Weapon->GetReserve());
}

FGTPDamageOutcome UGTPCombatSubsystem::ApplyHit(const FGTPCombatHit& Hit)
{
	FGTPDamageOutcome Outcome;
	Outcome.bIgnored = true;
	AActor* Victim = Hit.Victim.Get();
	AActor* Instigator = Hit.Instigator.Get();
	if (!Victim || Victim->IsActorBeingDestroyed())
	{
		return Outcome;
	}
	UGTPHealthComponent* Health = UGTPHealthComponent::Find(Victim, true);
	if (!Health || Health->IsDead())
	{
		return Outcome;
	}
	const bool bVictimIsPlayer = IsPlayer(Victim);
	const bool bFromPlayer = IsPlayer(Instigator);
	const GTPDamage::EZone Zone = GTPDamage::ZoneFromBone(TCHAR_TO_UTF8(*Hit.Bone.ToString()));
	GTPDamage::FDifficulty Difficulty;
	Difficulty.PlayerTakes = PlayerDamageTaken;
	const float Amount = Hit.FixedDamage >= 0.f ? Hit.FixedDamage
		: GTPDamage::ComputeDamage(Hit.Damage, Zone, Hit.DistanceM, bVictimIsPlayer && !bFromPlayer, Difficulty);
	Outcome = Health->ApplyDamage(Amount, Hit.bMelee ? EGTPDamageCause::Melee : EGTPDamageCause::Bullet, Instigator,
		Hit.bMelee || Hit.Damage.bIgnoresArmor);
	if (Outcome.bIgnored)
	{
		return Outcome;
	}

	if (bVictimIsPlayer && !bFromPlayer && Instigator)
	{
		LastPlayerHurtTime = GetWorld()->GetTimeSeconds();
		LastPlayerHurtFrom = Instigator->GetActorLocation();
		if (!Hit.bMelee)
		{
			++BulletsOnPlayer;
			BulletDamageToPlayer += Outcome.HealthLost + Outcome.ArmorLost;
		}
	}

	// Reaction (ragdoll thread): flinch, stagger, knockdown or death.
	if (UGTPHitReactionComponent::IsEnabled() && Victim->FindComponentByClass<USkeletalMeshComponent>())
	{
		UGTPHitReactionComponent* Reaction = Victim->FindComponentByClass<UGTPHitReactionComponent>();
		if (!Reaction)
		{
			Reaction = NewObject<UGTPHitReactionComponent>(Victim, MakeUniqueObjectName(Victim, UGTPHitReactionComponent::StaticClass(), TEXT("GTPHitReaction")));
			Reaction->RegisterComponent();
		}
		FGTPHitInfo Info;
		// Armour softens the blow the body feels, it does not cancel it.
		Info.Damage = Outcome.HealthLost + 0.5f * Outcome.ArmorLost;
		Info.HealthAfter = Outcome.HealthAfter;
		Info.Direction = Hit.Direction;
		Info.Bone = Hit.Bone;
		Info.bMelee = Hit.bMelee;
		Info.bHeavy = Hit.bHeavy;
		Reaction->ReactToHit(Info);
	}

	if (!Hit.bMelee)
	{
		FHitResult Fake;
		Fake.ImpactPoint = Hit.Location;
		Fake.Location = Hit.Location;
		Fake.ImpactNormal = -Hit.Direction;
		Fake.HitObjectHandle = FActorInstanceHandle(Victim);
		SpawnImpact(Fake, Hit.Direction);
		AddBloodStain(Victim);
	}
	if (Outcome.bKilled)
	{
		SpawnBloodPool(Victim);
	}

	if (bFromPlayer)
	{
		LastPlayerHitTime = GetWorld()->GetTimeSeconds();
		bLastPlayerHitKilled = Outcome.bKilled;
	}
	// Disarmed: an armed body that dies, or takes a heavy blow or a takedown gun in hand, drops its gun.
	if (!bVictimIsPlayer)
	{
		if (UGTPWeaponComponent* VictimGun = Victim->FindComponentByClass<UGTPWeaponComponent>())
		{
			// HasAmmo: a gun already dropped (stripped) does not drop a second time.
			if (GTPPickup::Disarms(Hit.bMelee, Hit.bHeavy, Outcome.bKilled, VictimGun->HasAmmo(), VictimGun->IsDrawn()))
			{
				DropWeapon(Victim, VictimGun);
			}
		}
	}
	OnDamageDealt.Broadcast(Instigator, Victim, Outcome.HealthLost + Outcome.ArmorLost, Zone, Hit.bMelee, Outcome.HealthAfter);
	if (Outcome.bKilled)
	{
		GTP_TRACE(LogGTPCombat, TEXT("combat: %s killed %s"), Instigator ? *Instigator->GetName() : TEXT("?"), *Victim->GetName());
		OnPawnKilled.Broadcast(Instigator, Victim, Hit.bMelee);
	}
	return Outcome;
}

void UGTPCombatSubsystem::NotifyShot(AActor* Shooter, const FVector& Origin, const FVector& Direction, FName Weapon, const FHitResult& Hit, bool bHit)
{
	if (UGTPThreatSubsystem* Threat = GetWorld() ? GetWorld()->GetSubsystem<UGTPThreatSubsystem>() : nullptr)
	{
		Threat->NotifyShot(Origin, bHit ? Hit.GetActor() : nullptr);
	}
	OnShotFired.Broadcast(Shooter, Origin, Direction, Weapon, Hit, bHit);
}

void UGTPCombatSubsystem::NotifyAim(AActor* Source, const FVector& Origin, const FVector& Aim, bool bAiming)
{
	UGTPThreatSubsystem* Threat = GetWorld() ? GetWorld()->GetSubsystem<UGTPThreatSubsystem>() : nullptr;
	if (bAiming)
	{
		if (Threat)
		{
			Threat->SetThreat(Source, true, Origin, Aim);
		}
		bThreatActive = true;
		// OnArmedThreat means someone is in the player's sights (the police crime table turns it into
		// an armed threat): aiming at an empty street is not one. Looked for twice a second, once per aim.
		const double Now = GetWorld()->GetTimeSeconds();
		if (!bThreatBroadcast && Now >= NextThreatCheckTime)
		{
			NextThreatCheckTime = Now + 0.5;
			if (!IsPlayer(Source) || FindAimTarget(Origin, Aim, ThreatConeDeg, ThreatDistanceM, Source))
			{
				bThreatBroadcast = true;
				OnArmedThreat.Broadcast(Source, Origin, Aim);
			}
		}
	}
	else if (bThreatActive)
	{
		bThreatActive = false;
		bThreatBroadcast = false;
		NextThreatCheckTime = 0.0;
		if (Threat && Threat->GetSource() == Source)
		{
			Threat->ClearThreat();
		}
	}
}

void UGTPCombatSubsystem::SpawnImpact(const FHitResult& Hit, const FVector& Direction)
{
	UWorld* World = GetWorld();
	if (!World)
	{
		return;
	}
	GTPDamage::FImpactContext Context;
	const AActor* HitActor = Hit.GetActor();
	Context.bHitPawn = Cast<ACharacter>(HitActor) != nullptr || Cast<AGTPPedestrian>(HitActor) != nullptr;
	Context.bHitVehicle = Cast<AWheeledVehiclePawn>(HitActor) != nullptr;
	bool bGlass = false;
	Context.SurfaceId = Context.bHitPawn ? GTPSurfaceId::Asphalt : CombatSurfaceOf(Hit, bGlass);
	Context.bGlass = bGlass;
	if (!Context.bHitPawn && !Context.bHitVehicle && Context.SurfaceId != GTPSurfaceId::Water)
	{
		SpawnBulletHole(Hit, bGlass);
	}
	const int32 Kind = static_cast<int32>(GTPDamage::ImpactFor(Context));
	UNiagaraSystem* System = LoadedImpacts.IsValidIndex(Kind) ? LoadedImpacts[Kind].Get() : nullptr;
	if (!System)
	{
		return; // no effect assigned yet: the hit still counts
	}

	// Hard cap: forget the effects that ended; over the cap, the oldest ends now.
	const double Now = World->GetTimeSeconds();
	LiveImpactEnds.RemoveAll([Now](double End) { return End <= Now; });
	if (LiveImpactEnds.Num() >= FMath::Max(1, MaxLiveImpacts))
	{
		return; // the budget is spent for this instant; nothing waits
	}
	UNiagaraFunctionLibrary::SpawnSystemAtLocation(World, System, Hit.ImpactPoint, Hit.ImpactNormal.Rotation(), FVector::OneVector, true, true,
		ENCPoolMethod::AutoRelease, true);
	LiveImpactEnds.Add(Now + ImpactLifeSeconds);
}

void UGTPCombatSubsystem::WarmUpEffects()
{
	UWorld* World = GetWorld();
	if (!World)
	{
		return;
	}
	LoadedImpacts.SetNum(static_cast<int32>(GTPDamage::EImpact::Count));
	int32 Loaded = 0;
	for (int32 I = 0; I < ImpactSystems.Num() && I < LoadedImpacts.Num(); ++I)
	{
		UNiagaraSystem* System = ImpactSystems[I].IsNull() ? nullptr : Cast<UNiagaraSystem>(ImpactSystems[I].TryLoad());
		LoadedImpacts[I] = System;
		if (System)
		{
			// One hidden spawn far below the street compiles the shaders and pipeline states before the first real shot.
			UNiagaraFunctionLibrary::SpawnSystemAtLocation(World, System, FVector(0.f, 0.f, -100000.f), FRotator::ZeroRotator, FVector::OneVector,
				true, true, ENCPoolMethod::AutoRelease, false);
			++Loaded;
		}
	}
	// Loaded here, never during a fight (a missing package would stall the game thread).
	LoadedBloodPool = BloodPoolMaterial.IsNull() ? nullptr : Cast<UMaterialInterface>(BloodPoolMaterial.TryLoad());
	LoadedBulletHole = BulletHoleMaterial.IsNull() ? nullptr : Cast<UMaterialInterface>(BulletHoleMaterial.TryLoad());
	LoadedGlassHole = GlassHoleMaterial.IsNull() ? nullptr : Cast<UMaterialInterface>(GlassHoleMaterial.TryLoad());
	for (UMaterialInterface* Decal : {LoadedBulletHole.Get(), LoadedGlassHole.Get(), LoadedBloodPool.Get()})
	{
		if (Decal)
		{
			// Far below the street for a moment: the decal shaders are ready before the first shot.
			UGameplayStatics::SpawnDecalAtLocation(World, Decal, FVector(4.f, 4.f, 4.f), FVector(0.f, 0.f, -100000.f), FRotator::ZeroRotator, 0.2f);
		}
	}
	GTP_TRACE(LogGTPCombat, TEXT("combat: bullet holes %s, glass holes %s"), LoadedBulletHole ? TEXT("on") : TEXT("off"),
		LoadedGlassHole ? TEXT("on") : TEXT("off"));
	GTP_TRACE(LogGTPCombat, TEXT("combat: %d impact effects loaded and warmed up, blood pool %s"), Loaded, LoadedBloodPool ? TEXT("on") : TEXT("off"));
}

void UGTPCombatSubsystem::OnHealthDied(UGTPHealthComponent* Health, EGTPDamageCause Cause, AActor* Killer)
{
	APawn* Pawn = Health ? Cast<APawn>(Health->GetOwner()) : nullptr;
	if (!Pawn || !IsPlayer(Pawn) || DeadPawn.IsValid())
	{
		return;
	}
	DeadPawn = Pawn;
	DeathLocation = Pawn->GetActorLocation();
	DiedAt = GetWorld()->GetTimeSeconds();
	if (UGTPWeaponComponent* Weapon = Pawn->FindComponentByClass<UGTPWeaponComponent>())
	{
		Weapon->SetDrawn(false);
	}
	if (Input)
	{
		Input->UpdateContext(UGTPCombatInput::EMode::None);
	}
	GTP_TRACE(LogGTPCombat, TEXT("combat: player died (cause %d)"), static_cast<int32>(Cause));
	OnPlayerDied.Broadcast(DeathLocation);
	GetWorld()->GetTimerManager().SetTimer(RespawnTimer, FTimerDelegate::CreateUObject(this, &UGTPCombatSubsystem::RespawnPlayer),
		FMath::Max(0.5f, Health->GetSettings().RespawnDelaySeconds), false);
	// On the next frame: whatever killed him may throw the body itself (a bullet, a car), with its own speed.
	GetWorld()->GetTimerManager().SetTimerForNextTick(FTimerDelegate::CreateUObject(this, &UGTPCombatSubsystem::DropDeadPlayer));
}

void UGTPCombatSubsystem::DropDeadPlayer()
{
	ACharacter* Body = Cast<ACharacter>(DeadPawn.Get());
	if (!Body)
	{
		return; // back already, or dead at the wheel (the car is the pawn)
	}
	UGTPRagdollComponent* Ragdoll = Body->FindComponentByClass<UGTPRagdollComponent>();
	const bool bThrown = Ragdoll && Ragdoll->IsRagdoll();
	bool bDropped = false;
	if (bThrown)
	{
		Ragdoll->StayDown(); // killed while already on the ground: the fall was that of a living man, who gets up
	}
	else
	{
		// A punch, a landing: only the health was touched, and he stood there dead until the respawn.
		if (!Ragdoll)
		{
			Ragdoll = NewObject<UGTPRagdollComponent>(Body, MakeUniqueObjectName(Body, UGTPRagdollComponent::StaticClass(), TEXT("GTPRagdoll")));
			Ragdoll->RegisterComponent();
		}
		bDropped = Ragdoll->BeginRagdoll(Body->GetActorForwardVector() * 120.0, EGTPImpactSeverity::Launch, 0.f);
		if (!bDropped && !Body->GetAttachParentActor())
		{
			// No body to drop: at least he does not walk about.
			Body->GetCharacterMovement()->StopMovementImmediately();
			Body->GetCharacterMovement()->DisableMovement();
		}
	}
	GTP_TRACE(LogGTPCombat, TEXT("combat: the dead player %s"), bThrown ? TEXT("falls with what killed him") : bDropped ? TEXT("falls where he stood") : TEXT("does NOT fall (no ragdoll)"));
}

void UGTPCombatSubsystem::RespawnPlayer()
{
	UWorld* World = GetWorld();
	APlayerController* PC = World ? World->GetFirstPlayerController() : nullptr;
	AGameModeBase* GameMode = World ? World->GetAuthGameMode() : nullptr;
	if (!PC || !GameMode)
	{
		return;
	}
	// Nearest fictional hospital, else the player start.
	std::vector<GTPHealth::FHospital> Hospitals;
	TArray<ATargetPoint*> Points;
	for (TActorIterator<ATargetPoint> It(World); It; ++It)
	{
		if (It->ActorHasTag(CombatHospitalTag))
		{
			const FVector L = It->GetActorLocation();
			Hospitals.push_back({static_cast<float>(L.X), static_cast<float>(L.Y), static_cast<float>(L.Z), static_cast<float>(It->GetActorRotation().Yaw)});
			Points.Add(*It);
		}
	}
	const int32 Index = GTPHealth::PickHospital(Hospitals, static_cast<float>(DeathLocation.X), static_cast<float>(DeathLocation.Y));
	FTransform Where;
	FName HospitalName = NAME_None;
	if (Points.IsValidIndex(Index))
	{
		Where = Points[Index]->GetActorTransform();
		HospitalName = Points[Index]->GetFName();
	}
	else if (const AActor* Start = GameMode->FindPlayerStart(PC))
	{
		Where = Start->GetActorTransform();
	}

	APawn* Old = DeadPawn.Get();
	DeadPawn.Reset();
	EquippedPawn.Reset();
	PC->UnPossess();
	// Killed on his way into a car: the lock of that walk is a counter nobody would take down, and he could not walk again.
	PC->ResetIgnoreMoveInput();
	// The dead body (and the visual on it) goes first, so that it is not in the way of the new pawn.
	if (Old)
	{
		// The player's visual would stay standing where the player died (only it: the test camera is attached too).
		TArray<AActor*> Attached;
		Old->GetAttachedActors(Attached);
		for (AActor* Child : Attached)
		{
			if (Child && Child->ActorHasTag(TEXT("GTPPlayerVisualActor")))
			{
				Child->Destroy();
			}
		}
		Old->Destroy();
	}
	GameMode->RestartPlayerAtTransform(PC, Where);
	const bool bAtSpot = PC->GetPawn() != nullptr;
	if (!bAtSpot)
	{
		// Gate 64: refused at the spot, the run stalled with no pawn. The player start, as at the beginning.
		GameMode->RestartPlayer(PC);
	}
	GTP_TRACE(LogGTPCombat, TEXT("combat: player pawn after death: %s"), PC->GetPawn()
		? *FString::Printf(TEXT("%s made %s"), *PC->GetPawn()->GetName(), bAtSpot ? TEXT("at the respawn spot") : TEXT("at the player start, the respawn spot refused it"))
		: *FString::Printf(TEXT("NONE, refused at the respawn spot and at the player start (controller state %s, pawn class %s, pending kill %d)"),
			*PC->GetStateName().ToString(), *GetNameSafe(GameMode->GetDefaultPawnClassForController(PC)), PC->IsPendingKillPending() ? 1 : 0));
	EquipPlayer();
	if (APawn* Fresh = PC->GetPawn())
	{
		if (UGTPHealthComponent* Health = UGTPHealthComponent::Find(Fresh, true))
		{
			Health->Revive(RespawnGraceSeconds);
		}
	}
	// "None" was read as a failure at gates 64 to 67: it only meant no hospital point in the map.
	GTP_TRACE(LogGTPCombat, TEXT("combat: player respawned at %s"), HospitalName.IsNone()
		? TEXT("the player start (no hospital point in the map)") : *HospitalName.ToString());
	// The place he really came back at: the player start may stand in for a refused spot.
	const UGTPMinimapSubsystem* Map = World->GetSubsystem<UGTPMinimapSubsystem>();
	RespawnStreet = Map ? Map->GetStreetAt(PC->GetPawn() ? PC->GetPawn()->GetActorLocation() : Where.GetLocation()) : FString();
	RespawnedAt = World->GetTimeSeconds();
	OnPlayerRespawned.Broadcast(Where.GetLocation(), HospitalName);
}

float UGTPCombatSubsystem::GetSecondsDead() const
{
	return DeadPawn.IsValid() && GetWorld() ? static_cast<float>(GetWorld()->GetTimeSeconds() - DiedAt) : -1.f;
}

float UGTPCombatSubsystem::GetSecondsSinceRespawn(FString& OutStreet) const
{
	OutStreet = RespawnStreet;
	return RespawnedAt >= 0.0 && GetWorld() ? static_cast<float>(GetWorld()->GetTimeSeconds() - RespawnedAt) : -1.f;
}

float UGTPCombatSubsystem::GetSecondsSincePlayerHit(bool& bKilled) const
{
	bKilled = bLastPlayerHitKilled;
	return GetWorld() ? static_cast<float>(GetWorld()->GetTimeSeconds() - LastPlayerHitTime) : 1000.f;
}

void UGTPCombatSubsystem::AddBloodStain(AActor* Body)
{
	USkeletalMeshComponent* Mesh = Body ? Body->FindComponentByClass<USkeletalMeshComponent>() : nullptr;
	if (!Mesh || BloodStainPerHit <= 0.f)
	{
		return;
	}
	if (BloodStains.Num() > 64)
	{
		for (auto It = BloodStains.CreateIterator(); It; ++It)
		{
			if (!It.Key().IsValid())
			{
				It.RemoveCurrent();
			}
		}
	}
	float& Amount = BloodStains.FindOrAdd(Body);
	Amount = FMath::Min(1.f, Amount + BloodStainPerHit);
	// Materials without the parameter ignore it (the realism thread adds it to the clothes).
	Mesh->SetScalarParameterValueOnMaterials(TEXT("GTPBlood"), Amount);
}

void UGTPCombatSubsystem::DropWeapon(AActor* Body, UGTPWeaponComponent* Gun)
{
	UWorld* World = GetWorld();
	if (!World || !Body || !Gun || MaxPickups <= 0)
	{
		return;
	}
	const GTPArsenal::EKind Kind = Gun->GetKind();
	const int32 Rounds = GTPPickup::DropRounds(Gun->GetMagazine(), Gun->GetReserve(), Gun->GetSpec().MagazineSize);
	USkeletalMesh* Mesh = Gun->GetMeshFor(Kind);
	// Out of the hand for good: holstered (the mesh hides) and empty.
	Gun->SetDrawn(false);
	Gun->StripAmmo();

	// On the ground beside the body, toward where the blow or the bullet came from.
	const FVector Side = Body->GetActorRightVector() * 70.f;
	const FVector From = Body->GetActorLocation() + Side;
	FHitResult Ground;
	FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPWeaponDrop), false, Body);
	const FVector Floor = World->LineTraceSingleByChannel(Ground, From, From - FVector(0.f, 0.f, 400.f), ECC_Visibility, Params)
		? FVector(Ground.ImpactPoint) : From - FVector(0.f, 0.f, 90.f);
	FActorSpawnParameters SpawnParams;
	SpawnParams.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn;
	AGTPWeaponPickup* Pickup = World->SpawnActor<AGTPWeaponPickup>(Floor + FVector(0.f, 0.f, 80.f), FRotator(0.f, Body->GetActorRotation().Yaw, 0.f), SpawnParams);
	if (!Pickup)
	{
		return;
	}
	Pickup->Setup(Kind, Rounds, Mesh, PickupLifeSeconds);
	Pickups.RemoveAll([](const TWeakObjectPtr<AGTPWeaponPickup>& P) { return !P.IsValid(); });
	while (Pickups.Num() >= MaxPickups)
	{
		if (AGTPWeaponPickup* Oldest = Pickups[0].Get())
		{
			Oldest->Destroy();
		}
		Pickups.RemoveAt(0);
	}
	Pickups.Add(Pickup);
	GTP_TRACE(LogGTPCombat, TEXT("combat: %s dropped weapon %d with %d rounds"), *Body->GetName(), static_cast<int32>(Kind), Rounds);
}

void UGTPCombatSubsystem::SpawnBulletHole(const FHitResult& Hit, bool bGlass)
{
	UWorld* World = GetWorld();
	UMaterialInterface* Material = bGlass && LoadedGlassHole ? LoadedGlassHole.Get() : LoadedBulletHole.Get();
	if (!World || !Material || MaxBulletHoles <= 0)
	{
		return; // loaded once in WarmUpEffects; missing asset = no holes
	}
	BulletHoles.RemoveAll([](const TWeakObjectPtr<UDecalComponent>& D) { return !D.IsValid(); });
	while (BulletHoles.Num() >= MaxBulletHoles)
	{
		if (UDecalComponent* Oldest = BulletHoles[0].Get())
		{
			Oldest->DestroyComponent();
		}
		BulletHoles.RemoveAt(0);
	}
	const float Size = BulletHoleSizeCm * (bGlass ? 2.5f : 1.f);
	FRotator Rotation = (-Hit.ImpactNormal).Rotation();
	Rotation.Roll = FMath::FRandRange(0.f, 360.f);
	// Attached to what was hit (a door, a bin that moves later), thin so it does not wrap round corners.
	UDecalComponent* Decal = nullptr;
	if (USceneComponent* Surface = Hit.GetComponent())
	{
		Decal = UGameplayStatics::SpawnDecalAttached(Material, FVector(4.f, Size, Size), Surface, NAME_None, Hit.ImpactPoint, Rotation,
			EAttachLocation::KeepWorldPosition, BulletHoleLifeSeconds);
	}
	if (Decal)
	{
		Decal->SetFadeOut(FMath::Max(0.f, BulletHoleLifeSeconds - 5.f), 5.f, false);
		Decal->SetFadeScreenSize(0.002f);
		BulletHoles.Add(Decal);
	}
}

void UGTPCombatSubsystem::SpawnBloodPool(AActor* Body)
{
	UWorld* World = GetWorld();
	if (!World || !Body || BloodPoolMaterial.IsNull() || MaxBloodPools <= 0)
	{
		return;
	}
	if (!LoadedBloodPool)
	{
		return; // loaded once in WarmUpEffects; missing asset = no pools
	}
	// On the ground under the body.
	const FVector From = Body->GetActorLocation();
	FHitResult Ground;
	FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPBloodPool), false, Body);
	if (!World->LineTraceSingleByChannel(Ground, From, From - FVector(0.f, 0.f, 300.f), ECC_Visibility, Params))
	{
		return;
	}
	BloodPools.RemoveAll([](const TWeakObjectPtr<UDecalComponent>& D) { return !D.IsValid(); });
	while (BloodPools.Num() >= MaxBloodPools)
	{
		if (UDecalComponent* Oldest = BloodPools[0].Get())
		{
			Oldest->DestroyComponent();
		}
		BloodPools.RemoveAt(0);
	}
	const float Size = 70.f + 30.f * static_cast<float>((GetTypeHash(Body->GetName()) % 100u)) / 100.f;
	// A decal projects along its X axis: into the ground.
	FRotator Rotation = (-Ground.ImpactNormal).Rotation();
	Rotation.Roll = static_cast<double>(GetTypeHash(Body->GetName()) % 360u);
	if (UDecalComponent* Decal = UGameplayStatics::SpawnDecalAtLocation(World, LoadedBloodPool, FVector(20.f, Size, Size), Ground.ImpactPoint,
			Rotation, BloodPoolLifeSeconds))
	{
		Decal->SetFadeOut(BloodPoolLifeSeconds - 10.f, 10.f, false);
		BloodPools.Add(Decal);
	}
}

void UGTPCombatSubsystem::BenchWalk()
{
	APlayerController* PC = GetWorld() ? GetWorld()->GetFirstPlayerController() : nullptr;
	APawn* Pawn = PC ? PC->GetPawn() : nullptr;
	if (!Pawn || !Cast<ACharacter>(Pawn))
	{
		return;
	}
	// Half speed on a slow turn (15 degrees a second): a circle of about 6 m, seen from every side by the camera.
	BenchWalkSeconds += 0.02f;
	const FRotator Heading(0.f, 15.f * BenchWalkSeconds, 0.f);
	Pawn->AddMovementInput(Heading.Vector(), 0.5f);
}

void UGTPCombatSubsystem::BenchShot()
{
	APlayerController* PC = GetWorld() ? GetWorld()->GetFirstPlayerController() : nullptr;
	APawn* Pawn = PC ? PC->GetPawn() : nullptr;
	UGTPWeaponComponent* Weapon = Pawn ? Pawn->FindComponentByClass<UGTPWeaponComponent>() : nullptr;
	if (!Weapon)
	{
		return;
	}
	if (!Weapon->IsDrawn())
	{
		Weapon->SetDrawn(true);
	}
	// Standing: shoulder aim held, as a player fires in GTA (aim pose, aim camera). Walking: from the hip, so
	// the wide camera shows the legs walking while the reload plays on the upper body.
	const bool bAim = BenchMode != 2;
	if (Weapon->IsAiming() != bAim)
	{
		Weapon->SetAiming(bAim);
	}
	if (Weapon->GetReserve() < 24)
	{
		Weapon->AddAmmo(96);
	}
	++BenchShots;
	// A fixed sweep: left-right across the street, down at the ground and up at the facades.
	FVector Eye;
	FRotator View;
	PC->GetPlayerViewPoint(Eye, View);
	const float T = static_cast<float>(BenchShots);
	const FRotator Aim(View.Pitch - 6.0 + 9.0 * FMath::Sin(T * 0.61f), View.Yaw + 40.0 * FMath::Sin(T * 0.37f), 0.0);
	Weapon->FireAt(Eye + Aim.Vector() * 3000.f, 1.f);

	if (BenchShots % 10 != 0)
	{
		return;
	}
	// Every tenth shot: the nearest living passer-by within 40 m falls (reaction, ragdoll, blood).
	AActor* Nearest = nullptr;
	double NearestD2 = FMath::Square(4000.0);
	for (TActorIterator<AActor> It(GetWorld()); It; ++It)
	{
		AActor* Other = *It;
		if (Other == Pawn || !(Cast<AGTPPedestrian>(Other) || (Cast<ACharacter>(Other) && !Cast<APawn>(Other)->IsPlayerControlled())))
		{
			continue;
		}
		const UGTPHealthComponent* Health = Other->FindComponentByClass<UGTPHealthComponent>();
		if (Health && Health->IsDead())
		{
			continue;
		}
		const double D2 = FVector::DistSquared(Other->GetActorLocation(), Pawn->GetActorLocation());
		if (D2 < NearestD2)
		{
			Nearest = Other;
			NearestD2 = D2;
		}
	}
	if (Nearest)
	{
		FGTPCombatHit Hit;
		Hit.Instigator = Pawn;
		Hit.Victim = Nearest;
		Hit.Location = Nearest->GetActorLocation();
		Hit.Direction = (Nearest->GetActorLocation() - Pawn->GetActorLocation()).GetSafeNormal();
		Hit.FixedDamage = 1000.f;
		ApplyHit(Hit);
	}
}
