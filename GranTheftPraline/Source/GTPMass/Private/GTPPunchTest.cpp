#include "GTPPunchTest.h"

#include "Camera/CameraActor.h"
#include "Camera/CameraComponent.h"
#include "CollisionQueryParams.h"
#include "CollisionShape.h"
#include "Components/CapsuleComponent.h"
#include "Engine/HitResult.h"
#include "Engine/World.h"
#include "GameFramework/Character.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/PlayerController.h"
#include "GTPCombat.h"
#include "GTPCombatMelee.h"
#include "GTPCrowd.h"
#include "GTPHealth.h"
#include "GTPFollowCameraComponent.h"
#include "GTPLog.h"
#include "GTPPedestrians.h"
#include "GTPPlayerController.h"
#include "GTPThreat.h"
#include "GTPWanted.h"
#include "GTPWeapon.h"
#include "Kismet/KismetSystemLibrary.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"

DEFINE_LOG_CATEGORY_STATIC(LogGTPPunchTest, Log, All);

namespace GTPPunchTestLocal
{
constexpr float Away = 90.f;
constexpr double LooksFor = 90.0;
constexpr double SettlesFor = 6.0;
/** A combo of three lasts 1.6 s at most; who hits back turns, puts his fists up and does it every second or two. */
constexpr double HitsFor[] = {4.0, 3.0, 14.0};
constexpr double LeavesFor = 3.5;
const TCHAR* const Names[] = {TEXT("three blows, face to face"), TEXT("one blow from behind"), TEXT("a bold one hits back")};
} // namespace GTPPunchTestLocal

bool UGTPPunchTestSubsystem::ShouldCreateSubsystem(UObject* Outer) const
{
	const UWorld* World = Cast<UWorld>(Outer);
	return World && World->IsGameWorld() && FParse::Param(FCommandLine::Get(), TEXT("PunchTest")) && UGTPCrowdSubsystem::IsRequested();
}

void UGTPPunchTestSubsystem::Deinitialize()
{
	if (UGTPCombatSubsystem* Combat = bListens ? UGTPCombatSubsystem::Get(this) : nullptr)
	{
		Combat->OnDamageDealt.RemoveAll(this);
	}
	Super::Deinitialize();
}

TStatId UGTPPunchTestSubsystem::GetStatId() const
{
	RETURN_QUICK_DECLARE_CYCLE_STAT(UGTPPunchTestSubsystem, STATGROUP_Tickables);
}

void UGTPPunchTestSubsystem::Go(EStage Next)
{
	Stage = Next;
	StageStart = GetWorld()->GetTimeSeconds();
}

void UGTPPunchTestSubsystem::OnDamage(AActor* Instigator, AActor* Victim, float Damage, bool bMelee)
{
	const AGTPPedestrian* Body = Person.Get();
	if (!Body || !bMelee || Stage != EStage::Hits)
	{
		return;
	}
	if (Victim == Body)
	{
		Blows.Add(Damage);
		LastBlow = GetWorld()->GetTimeSeconds();
	}
	else if (Instigator == Body)
	{
		++BlowsBack;
		DamageBack += Damage;
	}
}

bool UGTPPunchTestSubsystem::Choose(UGTPCrowdSubsystem& Crowd, ACharacter& Hero)
{
	const UWorld* World = GetWorld();
	const float Half = Hero.GetCapsuleComponent()->GetScaledCapsuleHalfHeight();
	const float Radius = Hero.GetCapsuleComponent()->GetScaledCapsuleRadius();
	const FCollisionShape Shape = FCollisionShape::MakeCapsule(Radius * 0.8f, FMath::Max(Radius, Half - 10.f));
	const FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPPunchTestRoom), false, &Hero);
	double Nearest = 0.0;
	int32 Best = INDEX_NONE;
	for (int32 Slot = 0; Slot < Crowd.NearActors.Num(); ++Slot)
	{
		AGTPPedestrian* Body = Crowd.NearActors[Slot];
		const int32 Index = Crowd.NearEntity.IsValidIndex(Slot) ? Crowd.NearEntity[Slot] : INDEX_NONE;
		const FGTPCrowdWalkerFragment* W = Body && Index != INDEX_NONE ? Crowd.WalkerOf(Index) : nullptr;
		if (!W || Struck.Contains(Index) || Body->IsRagdoll() || Body->IsHidden() || !Crowd.Graph.IsValidEdge(W->Walker.Edge))
		{
			continue;
		}
		const GTPWalk::FWalker& Walks = W->Walker;
		if (Crowd.Graph.Edges[Walks.Edge].Kind != GTPWalk::EKind::Sidewalk || Walks.WaitSlot >= 0 || Walks.FleeTimeLeft > 0.f || Walks.DodgeTimeLeft > 0.f
			|| Walks.Down > 0.f || Walks.Pause > 0.f || W->Act.IsOn() || W->Errand.IsOn())
		{
			continue;
		}
		const FVector At = Body->GetActorLocation();
		const double Far = FVector::Dist2D(At, Hero.GetActorLocation());
		if (Best != INDEX_NONE && Far >= Nearest)
		{
			continue;
		}
		// The fist takes the nearest: nobody else about.
		bool bAlone = true;
		for (int32 Other = 0; Other < Crowd.NearActors.Num() && bAlone; ++Other)
		{
			bAlone = Other == Slot || !Crowd.NearActors[Other] || FVector::Dist2D(Crowd.NearActors[Other]->GetActorLocation(), At) > 280.0;
		}
		if (!bAlone)
		{
			continue;
		}
		GTPWalk::FPoint Place, Way;
		GTPWalk::Locate(Crowd.Graph, Walks, Place, Way);
		for (const double Side : {1.0, -1.0})
		{
			const FVector Along(Way.X * Side, Way.Y * Side, 0.0);
			const FVector Stands = At + Along * GTPPunchTestLocal::Away + FVector(0.0, 0.0, Half + 5.0);
			if (World->OverlapBlockingTestByChannel(Stands, FQuat::Identity, ECC_Pawn, Shape, Params))
			{
				continue;
			}
			// Somebody who is hit from behind looks the other way.
			const FVector Looks = At + Along * (Case == ECase::FromBehind ? -1000.0 : 1000.0);
			Best = Index;
			Nearest = Far;
			Person = Body;
			PersonIndex = Index;
			Kept = Walks;
			LooksAt = GTPWalk::FPoint{static_cast<float>(Looks.X), static_cast<float>(Looks.Y)};
			HeroPlace = Stands;
			HeroYaw = static_cast<float>((-Along).Rotation().Yaw);
			break;
		}
	}
	if (Best == INDEX_NONE)
	{
		return false;
	}
	if (Case == ECase::HitsBack)
	{
		FGTPCrowdWalkerFragment* W = Crowd.WalkerOf(Best);
		W->Own = GTPNature::OwnWith(GTPNature::ENature::Bold, W->Own);
		if (UGTPThreatResponseComponent* Fear = Person->FindComponentByClass<UGTPThreatResponseComponent>())
		{
			Fear->SetTemperament(static_cast<EGTPTemperament>(static_cast<int32>(GTPNature::TemperamentOf(GTPNature::NatureOf(W->Own)))));
		}
	}
	return true;
}

void UGTPPunchTestSubsystem::Hold(FGTPCrowdWalkerFragment& W) const
{
	W.Walker = Kept;
	GTPWalk::Freeze(W.Walker, LooksAt, 5.f, GTPWalk::EPause::Gawk);
	W.Act = GTPNature::FAct();
	W.Errand = GTPErrand::FErrand();
	UGTPThreatResponseComponent* Fear = Person->FindComponentByClass<UGTPThreatResponseComponent>();
	if (Fear && !Fear->IsDead() && Fear->GetState() != EGTPThreatState::Calm)
	{
		Fear->Forget();
	}
}

void UGTPPunchTestSubsystem::PlaceHero(APlayerController& PC, ACharacter& Hero) const
{
	const FRotator Faces(0.f, HeroYaw, 0.f);
	Hero.GetCharacterMovement()->StopMovementImmediately();
	Hero.TeleportTo(HeroPlace, Faces, false, true);
	PC.SetControlRotation(Faces);
	if (UGTPWeaponComponent* Gun = Hero.FindComponentByClass<UGTPWeaponComponent>())
	{
		Gun->SetAiming(false);
		Gun->SetDrawn(false);
	}
	if (UGTPHealthComponent* Health = UGTPHealthComponent::Find(&Hero, true))
	{
		Health->Heal(1000.f);
	}
	if (UGTPWantedComponent* Wanted = UGTPWantedComponent::Find(this))
	{
		Wanted->ClearWanted();
		Wanted->SetArrestEnabled(false);
	}
}

void UGTPPunchTestSubsystem::PlaceCamera(APlayerController& PC, const ACharacter& Hero)
{
	UWorld* World = GetWorld();
	const FVector At = Person->GetActorLocation();
	const FVector Ahead = FRotator(0.f, HeroYaw, 0.f).Vector();
	const FVector Middle = At - Ahead * (0.5 * GTPPunchTestLocal::Away) + FVector(0.0, 0.0, 110.0);
	const FVector Aside = FVector::CrossProduct(FVector::UpVector, Ahead);
	const FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPPunchTestCamera), false, &Hero);
	FVector Eye = Middle;
	for (const double Side : {1.0, -1.0})
	{
		FVector Try = Middle + Aside * Side * 340.0 + FVector(0.0, 0.0, 25.0);
		FHitResult Wall;
		if (World->LineTraceSingleByChannel(Wall, Middle, Try, ECC_Visibility, Params))
		{
			Try = Wall.ImpactPoint - (Try - Middle).GetSafeNormal() * 30.0;
		}
		// The first side, unless the other sees more.
		if (FVector::Dist(Try, Middle) > FVector::Dist(Eye, Middle) + 5.0)
		{
			Eye = Try;
		}
	}
	if (!Camera)
	{
		FActorSpawnParameters Spawn;
		Spawn.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn;
		Camera = World->SpawnActor<ACameraActor>(ACameraActor::StaticClass(), FTransform(Eye), Spawn);
		if (UCameraComponent* Lens = Camera ? Camera->GetCameraComponent() : nullptr)
		{
			Lens->SetFieldOfView(65.f);
			Lens->SetConstraintAspectRatio(false);
		}
	}
	if (Camera)
	{
		Camera->SetActorLocationAndRotation(Eye, (Middle - FVector(0.0, 0.0, 15.0) - Eye).Rotation());
		// On foot the player's own camera takes the view back every frame.
		const AGTPPlayerController* Own = Cast<AGTPPlayerController>(&PC);
		if (UGTPFollowCameraComponent* Follow = Own ? Own->GetFollowCamera() : nullptr)
		{
			bPausedCamera |= Follow->IsComponentTickEnabled();
			Follow->SetDriving(false);
		}
		PC.SetViewTarget(Camera);
	}
}

void UGTPPunchTestSubsystem::GiveBack(APlayerController& PC)
{
	if (Camera && PC.GetPawn())
	{
		PC.SetViewTarget(PC.GetPawn());
	}
	const AGTPPlayerController* Own = Cast<AGTPPlayerController>(&PC);
	if (UGTPFollowCameraComponent* Follow = Own && bPausedCamera ? Own->GetFollowCamera() : nullptr)
	{
		Follow->SetDriving(true);
	}
	bPausedCamera = false;
	if (UGTPWantedComponent* Wanted = UGTPWantedComponent::Find(this))
	{
		Wanted->SetArrestEnabled(true);
	}
}

void UGTPPunchTestSubsystem::Close(bool bOk, const FString& Detail)
{
	bHeld = false;
	Passed += bOk ? 1 : 0;
	GTP_TRACE(LogGTPPunchTest, TEXT("PunchTest case %d (%s): %s: %s"), static_cast<int32>(Case) + 1, GTPPunchTestLocal::Names[static_cast<int32>(Case)], bOk ? TEXT("ok") : TEXT("FAILED"), *Detail);
	Go(EStage::Leaves);
}

void UGTPPunchTestSubsystem::Finish(APlayerController& PC)
{
	const int32 Cases = static_cast<int32>(ECase::Count);
	GTP_TRACE(LogGTPPunchTest, TEXT("PunchTest: %s (%d of %d)"), Passed == Cases ? TEXT("PASS") : TEXT("FAIL"), Passed, Cases);
	Go(EStage::Done);
	if (UGTPWantedComponent* Wanted = UGTPWantedComponent::Find(this))
	{
		Wanted->ClearWanted();
	}
	GiveBack(PC);
	if (FParse::Param(FCommandLine::Get(), TEXT("PunchTestQuit")))
	{
		UKismetSystemLibrary::QuitGame(GetWorld(), &PC, EQuitPreference::Quit, false);
	}
}

void UGTPPunchTestSubsystem::Tick(float DeltaTime)
{
	Super::Tick(DeltaTime);
	UWorld* World = GetWorld();
	if (Stage == EStage::Done || !World || !World->HasBegunPlay())
	{
		return;
	}
	APlayerController* PC = World->GetFirstPlayerController();
	ACharacter* Hero = PC ? Cast<ACharacter>(PC->GetPawn()) : nullptr;
	UGTPCrowdSubsystem* Crowd = World->GetSubsystem<UGTPCrowdSubsystem>();
	UGTPCombatMeleeComponent* Fists = Hero ? Hero->FindComponentByClass<UGTPCombatMeleeComponent>() : nullptr;
	const double Now = World->GetTimeSeconds();
	const double Since = Now - StageStart;
	if (Stage == EStage::Waits)
	{
		static const float After = [] {
			float Seconds = 12.f;
			FParse::Value(FCommandLine::Get(), TEXT("PunchTestAfter="), Seconds);
			return Seconds;
		}();
		if (Now >= After && Fists && Crowd && Crowd->bRunning)
		{
			if (UGTPCombatSubsystem* Combat = UGTPCombatSubsystem::Get(this))
			{
				bListens = true;
				Combat->OnDamageDealt.AddWeakLambda(this, [this](AActor* Instigator, AActor* Victim, float Damage, GTPDamage::EZone, bool bMelee, float)
				{
					OnDamage(Instigator, Victim, Damage, bMelee);
				});
			}
			GTP_TRACE(LogGTPPunchTest, TEXT("PunchTest: on (%d cases)"), static_cast<int32>(ECase::Count));
			Go(EStage::Looks);
		}
		else if (Now >= After + 60.0)
		{
			GTP_TRACE(LogGTPPunchTest, TEXT("PunchTest: FAIL (hero on foot %d, fists %d, crowd %d)"), Hero ? 1 : 0, Fists ? 1 : 0, Crowd && Crowd->bRunning ? 1 : 0);
			Go(EStage::Done);
		}
		return;
	}
	if (!Hero || !Fists || !Crowd)
	{
		GTP_TRACE(LogGTPPunchTest, TEXT("PunchTest: FAIL (the hero is not on foot any more, after %d ok)"), Passed);
		Go(EStage::Done);
		if (PC)
		{
			GiveBack(*PC);
		}
		return;
	}
	if (Stage == EStage::Looks)
	{
		if (Choose(*Crowd, *Hero))
		{
			Struck.Add(PersonIndex);
			Blows.Reset();
			BlowsBack = 0;
			DamageBack = 0.f;
			bHeld = true;
			PlaceHero(*PC, *Hero);
			PlaceCamera(*PC, *Hero);
			Go(EStage::Settles);
		}
		else if (Since > GTPPunchTestLocal::LooksFor)
		{
			Close(false, TEXT("nobody alone on a sidewalk with room beside him"));
		}
		return;
	}
	if (Camera && PC->GetViewTarget() != Camera.Get())
	{
		PC->SetViewTarget(Camera);
	}
	if (Stage == EStage::Leaves)
	{
		if (Since > GTPPunchTestLocal::LeavesFor)
		{
			Case = static_cast<ECase>(static_cast<uint8>(Case) + 1);
			if (Case == ECase::Count)
			{
				Finish(*PC);
			}
			else
			{
				Go(EStage::Looks);
			}
		}
		return;
	}
	// Settles, Hits: he is there, and still himself.
	AGTPPedestrian* Body = Person.Get();
	const int32 Slot = Body ? Crowd->NearActors.IndexOfByKey(Body) : INDEX_NONE;
	FGTPCrowdWalkerFragment* W = Slot != INDEX_NONE && Crowd->NearEntity[Slot] == PersonIndex ? Crowd->WalkerOf(PersonIndex) : nullptr;
	if (!W)
	{
		Close(false, TEXT("his body was given to somebody else"));
		return;
	}
	const bool bFell = Body->IsRagdoll();
	// Who is to hit back is let go by the first blow, the others are kept in place until they fall.
	bHeld = bHeld && !bFell && !(Case == ECase::HitsBack && Blows.Num() > 0);
	if (bHeld)
	{
		Hold(*W);
	}
	const FVector At = Body->GetActorLocation();
	const float Away = static_cast<float>(FVector::Dist2D(At, Hero->GetActorLocation()));
	if (Stage == EStage::Settles)
	{
		const float Wanted = static_cast<float>(FMath::RadiansToDegrees(FMath::Atan2(LooksAt.Y - At.Y, LooksAt.X - At.X)));
		const float Off = FMath::Abs(FMath::FindDeltaAngleDegrees(W->Yaw, Wanted));
		if (Since > 1.5 && Off < 10.f)
		{
			FirstAway = Away;
			NextPress = 0.0;
			Go(EStage::Hits);
		}
		else if (Since > GTPPunchTestLocal::SettlesFor)
		{
			Close(false, FString::Printf(TEXT("he does not turn the way he should, %.0f degrees off"), Off));
		}
		return;
	}
	// The hero stays turned to him.
	const float Turn = static_cast<float>((At - Hero->GetActorLocation()).Rotation().Yaw);
	Hero->SetActorRotation(FRotator(0.f, Turn, 0.f));
	PC->SetControlRotation(FRotator(0.f, Turn, 0.f));
	const int32 Asked = Case == ECase::ThreeBlows ? 3 : 1;
	if (!bFell && Blows.Num() < Asked && Now >= NextPress)
	{
		// As a player who clicks fast: the next blow of the combo is taken while the last one ends.
		Fists->Attack();
		NextPress = Now + 0.1;
	}
	FString Given;
	for (const float Damage : Blows)
	{
		Given += FString::Printf(TEXT("%s%.0f"), Given.IsEmpty() ? TEXT("") : TEXT(", "), Damage);
	}
	const FString Told = FString::Printf(TEXT("%s from %.0f cm, %d blow(s) on him (%s)"), *Body->GetName(), FirstAway, Blows.Num(), *Given);
	if (Case == ECase::HitsBack)
	{
		if (BlowsBack > 0)
		{
			Close(true, FString::Printf(TEXT("%s; his fist meets the hero %.1f s after it, %.0f damage, from %.0f cm"), *Told, Now - LastBlow, DamageBack, Away));
		}
		else if (bFell)
		{
			Close(false, FString::Printf(TEXT("%s; he fell"), *Told));
		}
	}
	else if (bFell)
	{
		const bool bInTime = Blows.Num() == Asked;
		Close(bInTime, FString::Printf(TEXT("%s; he falls %.2f s after the last%s"), *Told, Blows.Num() > 0 ? Now - LastBlow : -1.0, bInTime ? TEXT("") : TEXT(", not when he should")));
	}
	if (Stage == EStage::Hits && Since > GTPPunchTestLocal::HitsFor[static_cast<int32>(Case)])
	{
		const UGTPThreatResponseComponent* Fear = Body->FindComponentByClass<UGTPThreatResponseComponent>();
		Close(false, FString::Printf(TEXT("%s; he stands, %.0f cm away, does %d, runs %.1f s, fear state %d, %d blow(s) back"), *Told, Away, static_cast<int32>(W->Act.Do), W->Walker.FleeTimeLeft,
			Fear ? static_cast<int32>(Fear->GetState()) : -1, BlowsBack));
	}
}
