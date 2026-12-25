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
/** Places are looked for this far from him, so many a frame. */
constexpr float PlacesWithin = 5500.f;
constexpr int32 PlacesAFrame = 8;
/** Nobody else this near to the two of them: the fist takes the nearest. */
constexpr double Alone = 350.0;
constexpr double LooksFor = 40.0;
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

void UGTPPunchTestSubsystem::ListPlaces(const UGTPCrowdSubsystem& Crowd, const FVector& Around)
{
	Places.Reset();
	NextPlace = 0;
	const GTPWalk::FGraph& Graph = Crowd.GetGraph();
	const GTPWalk::FPoint From{static_cast<float>(Around.X), static_cast<float>(Around.Y)};
	for (int32 Edge = 0; Edge < static_cast<int32>(Graph.Edges.size()); ++Edge)
	{
		const GTPWalk::FEdge& E = Graph.Edges[static_cast<std::size_t>(Edge)];
		if ((E.Kind != GTPWalk::EKind::Sidewalk && E.Kind != GTPWalk::EKind::Pedestrian) || E.Length < 600.f)
		{
			continue;
		}
		for (float S = 250.f; S <= E.Length - 250.f; S += 150.f)
		{
			GTPWalk::FPoint At, Way;
			GTPWalk::SampleEdge(E, S, At, Way);
			const float Far = GTPWalk::Distance(At, From);
			// Within the bodies' reach, and not so far that the crowd takes him for somebody who has just come.
			const bool bNew = !UsedPlaces.ContainsByPredicate([&At](const FVector& Used) { return FVector::Dist2D(Used, FVector(At.X, At.Y, Used.Z)) < 700.0; });
			if (Far > 500.f && Far < GTPPunchTestLocal::PlacesWithin && bNew)
			{
				Places.Add(FPlace{Edge, S, Far});
			}
		}
	}
	Places.Sort([](const FPlace& A, const FPlace& B) { return A.Far < B.Far; });
}

bool UGTPPunchTestSubsystem::IsClear(const UGTPCrowdSubsystem& Crowd, const ACharacter& Hero, const FPlace& Place, FVector& OutAt, FVector& OutAlong) const
{
	const UWorld* World = GetWorld();
	const float Half = Hero.GetCapsuleComponent()->GetScaledCapsuleHalfHeight();
	const float Radius = Hero.GetCapsuleComponent()->GetScaledCapsuleRadius();
	GTPWalk::FPoint At, Way;
	GTPWalk::SampleEdge(Crowd.GetGraph().Edges[static_cast<std::size_t>(Place.Edge)], Place.S, At, Way);
	OutAlong = FVector(Way.X, Way.Y, 0.0);
	OutAt = FVector(At.X, At.Y, 0.0);
	OutAt.Z = Crowd.GroundAt(OutAt);
	const FVector Stands = OutAt + OutAlong * GTPPunchTestLocal::Away;
	if (FMath::Abs(Crowd.GroundAt(Stands) - OutAt.Z) > 12.0)
	{
		return false;
	}
	// Room for both of them and a step around, as high as they are.
	const FCollisionShape Shape = FCollisionShape::MakeCapsule(Radius * 1.5f, FMath::Max(Radius * 1.5f, Half - 15.f));
	const FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPPunchTestRoom), false, &Hero);
	const FVector Up(0.0, 0.0, Half + 15.0);
	if (World->OverlapBlockingTestByChannel(OutAt + Up, FQuat::Identity, ECC_Pawn, Shape, Params) || World->OverlapBlockingTestByChannel(Stands + Up, FQuat::Identity, ECC_Pawn, Shape, Params))
	{
		return false;
	}
	// And for the camera on one side.
	const FVector Middle = (OutAt + Stands) * 0.5 + FVector(0.0, 0.0, 110.0);
	const FVector Aside = FVector::CrossProduct(FVector::UpVector, OutAlong) * 340.0 + FVector(0.0, 0.0, 25.0);
	FHitResult Wall;
	return !World->LineTraceSingleByChannel(Wall, Middle, Middle + Aside, ECC_Visibility, Params)
		|| !World->LineTraceSingleByChannel(Wall, Middle, Middle + Aside * FVector(-1.0, -1.0, 1.0), ECC_Visibility, Params);
}

bool UGTPPunchTestSubsystem::Choose(UGTPCrowdSubsystem& Crowd, ACharacter& Hero)
{
	FVector At = FVector::ZeroVector, Along = FVector::ForwardVector;
	int32 Found = INDEX_NONE;
	for (int32 Each = 0; Each < GTPPunchTestLocal::PlacesAFrame && NextPlace < Places.Num() && Found == INDEX_NONE; ++Each, ++NextPlace)
	{
		Found = IsClear(Crowd, Hero, Places[NextPlace], At, Along) ? NextPlace : INDEX_NONE;
	}
	if (Found == INDEX_NONE)
	{
		return false;
	}
	// Anybody who has a body: the nearest to that place, whatever he is at.
	int32 Index = INDEX_NONE;
	double Nearest = 0.0;
	for (int32 Slot = 0; Slot < Crowd.NearActors.Num(); ++Slot)
	{
		AGTPPedestrian* Body = Crowd.NearActors[Slot];
		const int32 Who = Crowd.NearEntity.IsValidIndex(Slot) ? Crowd.NearEntity[Slot] : INDEX_NONE;
		if (!Body || Who == INDEX_NONE || Struck.Contains(Who) || Body->IsRagdoll() || !Crowd.WalkerOf(Who))
		{
			continue;
		}
		const double Far = FVector::Dist2D(Body->GetActorLocation(), At);
		if (Index == INDEX_NONE || Far < Nearest)
		{
			Index = Who;
			Nearest = Far;
			Person = Body;
		}
	}
	if (Index == INDEX_NONE)
	{
		--NextPlace; // the same place again, once somebody is near
		return false;
	}
	FGTPCrowdWalkerFragment& W = *Crowd.WalkerOf(Index);
	PersonIndex = Index;
	W.Walker = GTPWalk::FWalker();
	W.Walker.Edge = Places[Found].Edge;
	// Somebody who is hit from behind looks the other way.
	W.Walker.bForward = Case != ECase::FromBehind;
	W.Walker.S = W.Walker.bForward ? Places[Found].S : Crowd.GetGraph().Edges[static_cast<std::size_t>(Places[Found].Edge)].Length - Places[Found].S;
	if (Case == ECase::HitsBack)
	{
		W.Own = GTPNature::OwnWith(GTPNature::ENature::Bold, W.Own);
		if (UGTPThreatResponseComponent* Fear = Person->FindComponentByClass<UGTPThreatResponseComponent>())
		{
			Fear->SetTemperament(static_cast<EGTPTemperament>(static_cast<int32>(GTPNature::TemperamentOf(GTPNature::NatureOf(W.Own)))));
		}
	}
	Crowd.Settle(W);
	W.bNewHere = false;
	Kept = W.Walker;
	// He stands there: let go, he does not finish a step.
	Kept.Pace = 0.f;
	PersonPlace = At;
	UsedPlaces.Add(At);
	const FVector Looks = At + Along * (Case == ECase::FromBehind ? -1000.0 : 1000.0);
	LooksAt = GTPWalk::FPoint{static_cast<float>(Looks.X), static_cast<float>(Looks.Y)};
	HeroPlace = At + Along * GTPPunchTestLocal::Away + FVector(0.0, 0.0, Hero.GetCapsuleComponent()->GetScaledCapsuleHalfHeight() + 3.0);
	HeroYaw = static_cast<float>((-Along).Rotation().Yaw);
	GTP_TRACE(LogGTPPunchTest, TEXT("PunchTest: %s brought %.0f cm, to (%.0f %.0f), place %d of %d tried"), *Person->GetName(), Nearest, At.X, At.Y, Found + 1, Places.Num());
	return true;
}

void UGTPPunchTestSubsystem::KeepOthersOff(UGTPCrowdSubsystem& Crowd) const
{
	for (int32 Index = 0; Index < Crowd.Entities.Num(); ++Index)
	{
		FGTPCrowdWalkerFragment* W = Index != PersonIndex && !Struck.Contains(Index) ? Crowd.WalkerOf(Index) : nullptr;
		if (W && W->Walker.Edge >= 0 && FVector::Dist2D(W->Location, PersonPlace) < GTPPunchTestLocal::Alone)
		{
			// Somewhere else around, where nobody looks.
			Crowd.PutBack(*W, Crowd.PassByRng);
		}
	}
}

void UGTPPunchTestSubsystem::Hold(FGTPCrowdWalkerFragment& W) const
{
	W.Walker = Kept;
	GTPWalk::Freeze(W.Walker, LooksAt, 5.f, GTPWalk::EPause::Gawk);
	W.Act = GTPNature::FAct();
	W.Errand = GTPErrand::FErrand();
	UGTPThreatResponseComponent* Fear = Person.IsValid() ? Person->FindComponentByClass<UGTPThreatResponseComponent>() : nullptr;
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
	const FVector At = PersonPlace;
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
	if (Listens.IsValid())
	{
		PC.SetIgnoreMoveInput(false);
		PC.SetIgnoreLookInput(false);
		PC.EnableInput(&PC);
		Listens->EnableInput(&PC);
		Listens.Reset();
	}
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
			// Nothing else moves him, nor hits for him, whatever is pressed meanwhile.
			PC->SetIgnoreMoveInput(true);
			PC->SetIgnoreLookInput(true);
			PC->DisableInput(PC);
			Hero->DisableInput(PC);
			Listens = Hero;
			GTP_TRACE(LogGTPPunchTest, TEXT("PunchTest: on (%d cases), the hero listens to the test only"), static_cast<int32>(ECase::Count));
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
		if (Places.IsEmpty())
		{
			ListPlaces(*Crowd, Hero->GetActorLocation());
		}
		if (Choose(*Crowd, *Hero))
		{
			Struck.Add(PersonIndex);
			Blows.Reset();
			BlowsBack = 0;
			ThrownBefore = Crowd->BlowsBack;
			DamageBack = 0.f;
			bHeld = true;
			Places.Reset();
			PlaceHero(*PC, *Hero);
			PlaceCamera(*PC, *Hero);
			Go(EStage::Settles);
		}
		else if (Since > GTPPunchTestLocal::LooksFor)
		{
			Close(false, FString::Printf(TEXT("%s, %d places looked at"), NextPlace < Places.Num() ? TEXT("nobody near has a body") : TEXT("no clear place around"), NextPlace));
			Places.Reset();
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
	const int32 Slot = Crowd->NearEntity.IndexOfByKey(PersonIndex);
	AGTPPedestrian* Body = Crowd->NearActors.IsValidIndex(Slot) ? Crowd->NearActors[Slot].Get() : nullptr;
	FGTPCrowdWalkerFragment* W = Crowd->WalkerOf(PersonIndex);
	if (W && !Body && Stage == EStage::Settles && Since < 1.0)
	{
		Hold(*W); // brought from further than the bodies go: he is given one
		return;
	}
	if (!W || !Body || (Stage == EStage::Hits && Body != Person.Get()))
	{
		Close(false, TEXT("his body was given to somebody else"));
		return;
	}
	Person = Body;
	if (Stage == EStage::Settles || Case != ECase::HitsBack || Blows.Num() == 0)
	{
		KeepOthersOff(*Crowd);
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
		Close(false, FString::Printf(TEXT("%s; he stands, %.0f cm away, does %d, runs %.1f s, fear state %d, %d blow(s) thrown back, %d on the hero"), *Told, Away, static_cast<int32>(W->Act.Do), W->Walker.FleeTimeLeft,
			Fear ? static_cast<int32>(Fear->GetState()) : -1, Crowd->BlowsBack - ThrownBefore, BlowsBack));
	}
}
