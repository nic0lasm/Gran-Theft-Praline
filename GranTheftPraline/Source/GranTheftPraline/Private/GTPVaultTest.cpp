#include "GTPVaultTest.h"

#include "GTPLog.h"
#include "GTPPlayerController.h"
#include "GTPVaultComponent.h"
#include "CollisionQueryParams.h"
#include "CollisionShape.h"
#include "Components/CapsuleComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/CollisionProfile.h"
#include "Engine/HitResult.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "GameFramework/Character.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "InputCoreTypes.h"
#include "InputKeyEventArgs.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"

DEFINE_LOG_CATEGORY_STATIC(LogGTPVaultTest, Log, All);

namespace
{
	struct FVaultCase
	{
		const TCHAR* Name;
		float DeepCm;
		float WideCm;
		float HighCm;
		bool bRuns;
		/** A wall this far behind its far side; 0: none. */
		float WallCm;
		GTPVault::EDoes Want;
	};

	const FVaultCase VaultCases[] = {
		{TEXT("barrier, running"), 10.f, 200.f, 100.f, true, 0.f, GTPVault::EDoes::Over},
		{TEXT("barrier, from a stand"), 10.f, 200.f, 100.f, false, 0.f, GTPVault::EDoes::Over},
		{TEXT("bench, running"), 50.f, 180.f, 60.f, true, 0.f, GTPVault::EDoes::Over},
		{TEXT("crate, running"), 200.f, 200.f, 95.f, true, 0.f, GTPVault::EDoes::On},
		{TEXT("crate, from a stand"), 200.f, 200.f, 95.f, false, 0.f, GTPVault::EDoes::On},
		{TEXT("barrier before a wall, from a stand"), 10.f, 200.f, 100.f, false, 40.f, GTPVault::EDoes::Jump},
		{TEXT("post, from a stand"), 12.f, 12.f, 90.f, false, 0.f, GTPVault::EDoes::Jump},
	};
	constexpr int32 VaultCaseCount = UE_ARRAY_COUNT(VaultCases);
	constexpr float VaultRunUpCm = 450.f;
	constexpr float VaultStandCm = 80.f;
	constexpr float VaultKeyCm = 190.f;
	constexpr double VaultWayCm = 900.0;
}

bool UGTPVaultTest::ShouldCreateSubsystem(UObject* Outer) const
{
	const UWorld* World = Cast<UWorld>(Outer);
	return FParse::Param(FCommandLine::Get(), TEXT("VaultTest")) && World && World->IsGameWorld() && Super::ShouldCreateSubsystem(Outer);
}

TStatId UGTPVaultTest::GetStatId() const
{
	RETURN_QUICK_DECLARE_CYCLE_STAT(UGTPVaultTest, STATGROUP_Tickables);
}

void UGTPVaultTest::Press(AGTPPlayerController& PC, bool bDown) const
{
	PC.InputKey(FInputKeyEventArgs::CreateSimulated(EKeys::SpaceBar, bDown ? EInputEvent::IE_Pressed : EInputEvent::IE_Released, bDown ? 1.f : 0.f));
}

bool UGTPVaultTest::FindWay(const ACharacter& Body)
{
	const UWorld* World = GetWorld();
	const UCapsuleComponent* Capsule = Body.GetCapsuleComponent();
	const float Half = Capsule->GetScaledCapsuleHalfHeight();
	const FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPVaultTestWay), false, &Body);
	const FCollisionResponseParams Responses(Capsule->GetCollisionResponseToChannels());
	const ECollisionChannel Channel = Capsule->GetCollisionObjectType();
	Place = Body.GetActorLocation();
	FeetZ = Place.Z - Half;
	for (int32 Index = 0; Index < 24; ++Index)
	{
		const FVector Try = FRotator(0.0, Body.GetActorRotation().Yaw + 15.0 * Index, 0.0).Vector();
		const FVector From = Place + FVector(0.0, 0.0, 20.0);
		FHitResult Hit;
		bool bGood = !World->SweepSingleByChannel(Hit, From, From + Try * VaultWayCm, FQuat::Identity, Channel, FCollisionShape::MakeCapsule(60.f, Half), Params, Responses);
		for (double Ahead = 100.0; bGood && Ahead <= VaultWayCm; Ahead += 100.0)
		{
			const FVector At = From + Try * Ahead;
			bGood = World->LineTraceSingleByChannel(Hit, At, At - FVector(0.0, 0.0, Half + 60.0), Channel, Params, Responses) && FMath::Abs(Hit.ImpactPoint.Z - (Place.Z - Half)) < 15.0;
		}
		if (bGood)
		{
			Way = Try;
			return true;
		}
	}
	return false;
}

void UGTPVaultTest::PutThing(float AheadCm, float DeepCm, float WideCm, float HighCm)
{
	UStaticMesh* Cube = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Cube.Cube"));
	AActor* Holder = GetWorld()->SpawnActor<AActor>();
	if (!Holder || !Cube)
	{
		return;
	}
	UStaticMeshComponent* Box = NewObject<UStaticMeshComponent>(Holder, TEXT("VaultTestThing"));
	Box->SetStaticMesh(Cube);
	Box->SetCollisionProfileName(UCollisionProfile::BlockAll_ProfileName);
	Box->SetGenerateOverlapEvents(false);
	Box->SetWorldScale3D(FVector(DeepCm, WideCm, HighCm + 20.0) * 0.01);
	// 20 cm of it in the ground: the street is not quite flat.
	Box->SetWorldLocationAndRotation(FVector(Place.X, Place.Y, FeetZ + HighCm * 0.5 - 10.0) + Way * (AheadCm + DeepCm * 0.5), Way.Rotation());
	Holder->SetRootComponent(Box);
	Box->RegisterComponent();
	Things.Add(Holder);
}

void UGTPVaultTest::TakeThings()
{
	for (AActor* Thing : Things)
	{
		if (Thing)
		{
			Thing->Destroy();
		}
	}
	Things.Reset();
}

void UGTPVaultTest::Begin(AGTPPlayerController& PC, ACharacter& Body)
{
	const FVaultCase& Case = VaultCases[Which];
	const double Ahead = Case.bRuns ? 0.0 : VaultRunUpCm - VaultStandCm;
	TakeThings();
	Body.SetActorLocationAndRotation(Place + Way * Ahead + FVector(0.0, 0.0, 5.0), Way.Rotation(), false, nullptr, ETeleportType::TeleportPhysics);
	PC.SetControlRotation(Way.Rotation());
	PutThing(VaultRunUpCm, Case.DeepCm, Case.WideCm, Case.HighCm);
	if (Case.WallCm > 0.f)
	{
		PutThing(VaultRunUpCm + Case.DeepCm + Case.WallCm, 20.f, 300.f, 260.f);
	}
	Stage = EStage::Stands;
	StageTime = WentSeconds = Fastest = 0.f;
	bWentUp = false;
}

void UGTPVaultTest::Judge(const ACharacter& Body)
{
	const FVaultCase& Case = VaultCases[Which];
	const AGTPPlayerController* PC = Cast<AGTPPlayerController>(Body.GetController());
	const int32 Went = PC && PC->GetVault() ? PC->GetVault()->GetTimes() - TimesBefore : 0;
	const double Ahead = FVector::DotProduct(Body.GetActorLocation() - Place, Way);
	const double Over = Body.GetActorLocation().Z - Place.Z;
	const bool bStands = Body.GetCharacterMovement()->IsMovingOnGround();
	const bool bBehind = Ahead > VaultRunUpCm + Case.DeepCm;
	const bool bGood = Case.Want == GTPVault::EDoes::Jump ? Went == 0 && bStands : Went == 1 && bStands && (Case.Want == GTPVault::EDoes::Over ? bBehind && !bWentUp : bWentUp);
	Good += bGood ? 1 : 0;
	GTP_TRACE(LogGTPVaultTest, TEXT("vault test: %s: %s, %s%s in %.2f s, came at %.0f cm/s, now %.0f cm behind its front, %.0f cm up, %s"), Case.Name, bGood ? TEXT("ok") : TEXT("FAILED"),
		Went == 0 ? TEXT("jumped") : TEXT("went"), bWentUp ? TEXT(" and stood on it") : TEXT(""), WentSeconds, Fastest, Ahead - VaultRunUpCm, Over, bStands ? TEXT("on his feet") : TEXT("NOT on his feet"));
}

void UGTPVaultTest::Tick(float DeltaTime)
{
	Super::Tick(DeltaTime);
	UWorld* World = GetWorld();
	AGTPPlayerController* PC = World ? Cast<AGTPPlayerController>(World->GetFirstPlayerController()) : nullptr;
	ACharacter* Body = PC ? Cast<ACharacter>(PC->GetPawn()) : nullptr;
	if (Stage == EStage::Done || !Body || !PC->GetVault() || PC->IsMenuOpen())
	{
		return;
	}
	StageTime += DeltaTime;
	const UCharacterMovementComponent* Movement = Body->GetCharacterMovement();
	const bool bGoing = PC->GetVault()->IsGoing();
	if (Stage == EStage::Waits)
	{
		if (StageTime < 12.f || !Movement->IsMovingOnGround())
		{
			return;
		}
		if (FindWay(*Body))
		{
			GTP_TRACE(LogGTPVaultTest, TEXT("vault test: %d things in front of him at %s"), VaultCaseCount, *Place.ToCompactString());
			Begin(*PC, *Body);
		}
		else if (StageTime > 30.f)
		{
			GTP_TRACE(LogGTPVaultTest, TEXT("vault test: FAIL, no 9 m free and flat round %s"), *Place.ToCompactString());
			Stage = EStage::Done;
		}
		return;
	}
	const FVaultCase& Case = VaultCases[Which];
	const double Gap = VaultRunUpCm - FVector::DotProduct(Body->GetActorLocation() - Place, Way);
	if (Stage == EStage::Stands)
	{
		if (StageTime >= 1.2f)
		{
			TimesBefore = PC->GetVault()->GetTimes();
			Stage = EStage::Goes;
			StageTime = 0.f;
		}
		return;
	}
	if (Case.bRuns)
	{
		Body->AddMovementInput(Way, 1.f);
	}
	if (Stage == EStage::Goes)
	{
		Fastest = static_cast<float>(Body->GetVelocity().Size2D());
		if (!Case.bRuns || Gap <= VaultKeyCm || StageTime > 4.f)
		{
			Press(*PC, true);
			Stage = EStage::Looks;
			StageTime = 0.f;
		}
		return;
	}
	if (StageTime > 0.15f && StageTime - DeltaTime <= 0.15f)
	{
		Press(*PC, false);
	}
	WentSeconds += bGoing ? DeltaTime : 0.f;
	bWentUp = bWentUp || (!bGoing && Movement->IsMovingOnGround() && Body->GetActorLocation().Z - Place.Z > Case.HighCm - 15.0);
	if (StageTime < 2.8f)
	{
		return;
	}
	Judge(*Body);
	if (++Which < VaultCaseCount)
	{
		Begin(*PC, *Body);
		return;
	}
	TakeThings();
	Stage = EStage::Done;
	GTP_TRACE(LogGTPVaultTest, TEXT("vault test: %s %d/%d"), Good == VaultCaseCount ? TEXT("PASS") : TEXT("FAIL"), Good, VaultCaseCount);
	if (FParse::Param(FCommandLine::Get(), TEXT("VaultTestQuit")))
	{
		PC->QuitToDesktop();
	}
}
