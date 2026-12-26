#include "GTPFleeTest.h"

#include "CollisionQueryParams.h"
#include "CollisionShape.h"
#include "Components/CapsuleComponent.h"
#include "Engine/World.h"
#include "GameFramework/Character.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GameFramework/PlayerController.h"
#include "GTPErrand.h"
#include "GTPHealth.h"
#include "GTPLog.h"
#include "GTPNature.h"
#include "GTPPedestrians.h"
#include "GTPThreat.h"
#include "GTPWanted.h"
#include "GTPWeapon.h"
#include "HAL/PlatformTime.h"
#include "Kismet/KismetSystemLibrary.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "ProfilingDebugging/CsvProfiler.h"
#include "RenderCore.h"
#include "RHI.h"
#if PLATFORM_WINDOWS
#include "Windows/WindowsHWrapper.h"
#endif

#include <algorithm>

DEFINE_LOG_CATEGORY_STATIC(LogGTPFleeTest, Log, All);

namespace GTPFleeTestLocal
{
/** The street appears around him, bodies are dressed. */
constexpr double ArrivesFor = 8.0;
/** Everybody back at his place: long enough for what that costs to be over before anything is counted. */
constexpr double StandsFor = 2.0;
constexpr double FleesFor = 8.0;
/** The engine finishes its CSV profile on a thread of its own once the capture is over (s), and never more than so long. */
constexpr double CsvTakes = 10.0;
constexpr double LeavesWithin = 40.0;
/** A shorter clear way than this says nothing (cm). */
constexpr float ShortestRun = 2500.f;
/** The count is worth something from so many people around him, and when he ran as far each time. */
constexpr float FewestRunners = 20.f;
constexpr float SameWay = 400.f;
} // namespace GTPFleeTestLocal

bool UGTPFleeTestSubsystem::ShouldCreateSubsystem(UObject* Outer) const
{
	const UWorld* World = Cast<UWorld>(Outer);
	return World && World->IsGameWorld() && FParse::Param(FCommandLine::Get(), TEXT("FleeTest")) && UGTPCrowdSubsystem::IsRequested();
}

TStatId UGTPFleeTestSubsystem::GetStatId() const
{
	RETURN_QUICK_DECLARE_CYCLE_STAT(UGTPFleeTestSubsystem, STATGROUP_Tickables);
}

void UGTPFleeTestSubsystem::Go(EStage Next)
{
	Stage = Next;
	StageStart = GetWorld()->GetTimeSeconds();
}

float UGTPFleeTestSubsystem::ClearFor(const UGTPCrowdSubsystem& Crowd, const ACharacter& Hero, const GTPFleeScene::FRun& Along, float Beside) const
{
	const UWorld* World = GetWorld();
	const float Half = Hero.GetCapsuleComponent()->GetScaledCapsuleHalfHeight();
	const float Radius = Hero.GetCapsuleComponent()->GetScaledCapsuleRadius();
	// What stands there: people do not count, they move.
	FCollisionResponseParams Things(ECR_Ignore);
	for (const ECollisionChannel Kind : {ECC_WorldStatic, ECC_WorldDynamic, ECC_PhysicsBody, ECC_Vehicle})
	{
		Things.CollisionResponse.SetResponse(Kind, ECR_Block);
	}
	const FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPFleeTestRoom), false, &Hero);
	const FCollisionShape Shape = FCollisionShape::MakeCapsule(Radius * 1.3f, FMath::Max(Radius * 1.3f, Half - 20.f));
	float Ground = 0.f;
	for (float Way = 0.f; Way <= Along.Length; Way += 50.f)
	{
		const GTPWalk::FPoint P = GTPFleeScene::PlaceOf(Along, Way, Beside);
		FVector At(P.X, P.Y, 0.0);
		const float Here = Way > 0.f ? Crowd.GroundUnder(At, Ground, 150.f) : Crowd.GroundAt(At);
		if (Way > 0.f && FMath::Abs(Here - Ground) > 25.f)
		{
			return Way;
		}
		Ground = Here;
		At.Z = Ground + Half + 20.0;
		if (World->OverlapBlockingTestByChannel(At, FQuat::Identity, ECC_Pawn, Shape, Params, Things))
		{
			return Way;
		}
	}
	return Along.Length;
}

bool UGTPFleeTestSubsystem::ChooseRun(const UGTPCrowdSubsystem& Crowd, const ACharacter& Hero)
{
	const std::vector<GTPFleeScene::FRun> Runs = GTPFleeScene::Runs(Crowd.GetGraph(), Scene);
	float Best = 0.f;
	int32 Tried = 0;
	for (const GTPFleeScene::FRun& Each : Runs)
	{
		if (++Tried > 40 || Best >= Scene.Longest)
		{
			break;
		}
		for (const float Beside : {0.f, 120.f, -120.f})
		{
			const float Clear = ClearFor(Crowd, Hero, Each, Beside);
			// A little short of what stands there. The first street that is long enough, or else the longest.
			const float Length = Clear < Each.Length ? Clear - 150.f : Clear;
			if (Length > Best)
			{
				Best = Length;
				Run = Each;
				Run.Length = Length;
				RunBeside = Beside;
			}
			if (Best >= Scene.Longest)
			{
				break;
			}
		}
	}
	const GTPWalk::FPoint To = GTPFleeScene::PlaceOf(Run, Run.Length);
	GTP_TRACE(LogGTPFleeTest, TEXT("FleeTest: he runs from (%.0f %.0f) to (%.0f %.0f), %.0f m along walkway %d, %.0f cm beside its middle; %d of %d streets looked at"),
		Run.Start.X, Run.Start.Y, To.X, To.Y, Run.Length / 100.f, Run.Edge, RunBeside, FMath::Min(Tried, static_cast<int32>(Runs.size())), static_cast<int32>(Runs.size()));
	return Run.Edge >= 0 && Best >= GTPFleeTestLocal::ShortestRun;
}

void UGTPFleeTestSubsystem::PlaceCrowd(UGTPCrowdSubsystem& Crowd)
{
	const GTPWalk::FGraph& Graph = Crowd.GetGraph();
	if (Kept.IsEmpty())
	{
		// The first people of the crowd are those of the scene, always the same: their clothes and natures too.
		std::vector<GTPWalk::FWalker> Places = GTPFleeScene::People(Graph, Scene, Run);
		Actors = FMath::Min(static_cast<int32>(Places.size()), Crowd.Entities.Num());
		const std::vector<GTPWalk::FWalker> Others = GTPFleeScene::Others(Graph, Scene, Run, Crowd.Entities.Num() - Actors);
		Places.insert(Places.end(), Others.begin(), Others.end());
		for (int32 Index = 0; Index < Crowd.Entities.Num() && Index < static_cast<int32>(Places.size()); ++Index)
		{
			FGTPCrowdWalkerFragment* W = Crowd.WalkerOf(Index);
			if (!W)
			{
				break;
			}
			W->Walker = Places[static_cast<std::size_t>(Index)];
			W->Speed = 0.f;
			W->Beside = GTPWalk::FPoint();
			Crowd.Settle(*W);
			W->bNewHere = false;
			Kept.Add(*W);
		}
	}
	else
	{
		for (int32 Index = 0; Index < Kept.Num(); ++Index)
		{
			if (FGTPCrowdWalkerFragment* W = Crowd.WalkerOf(Index))
			{
				*W = Kept[Index];
			}
		}
	}
	// Whoever had a fright forgets it.
	for (int32 Slot = 0; Slot < Crowd.NearActors.Num(); ++Slot)
	{
		AGTPPedestrian* Body = Crowd.NearActors[Slot];
		UGTPThreatResponseComponent* Fear = Body ? Body->FindComponentByClass<UGTPThreatResponseComponent>() : nullptr;
		if (Fear && !Fear->IsDead() && Fear->GetState() != EGTPThreatState::Calm)
		{
			Fear->Forget();
		}
	}
	Crowd.PanicSpread.Reset();
	Crowd.NatureRng = GTPWalk::FRng(90210u);
	Crowd.PassByRng = GTPWalk::FRng(77011u);
	Crowd.ErrandRng = GTPWalk::FRng(4242u);
	Crowd.ReactionRng = GTPWalk::FRng(777u);
}

void UGTPFleeTestSubsystem::Hold(UGTPCrowdSubsystem& Crowd) const
{
	const GTPWalk::FPoint Ahead = GTPFleeScene::PlaceOf(Run, 100000.f);
	for (int32 Index = 0; Index < Actors; ++Index)
	{
		if (FGTPCrowdWalkerFragment* W = Crowd.WalkerOf(Index))
		{
			W->Walker = Kept[Index].Walker;
			GTPWalk::Freeze(W->Walker, Ahead, 5.f, GTPWalk::EPause::Gawk);
			W->Act = GTPNature::FAct();
			W->Errand = GTPErrand::FErrand();
		}
	}
}

void UGTPFleeTestSubsystem::Frighten(UGTPCrowdSubsystem& Crowd) const
{
	const GTPWalk::FPoint Threat = GTPFleeScene::PlaceOf(Run, -Scene.Threat);
	for (int32 Index = 0; Index < Actors; ++Index)
	{
		FGTPCrowdWalkerFragment* W = Crowd.WalkerOf(Index);
		if (!W)
		{
			continue;
		}
		W->Walker = Kept[Index].Walker;
		GTPWalk::Flee(Crowd.GetGraph(), W->Walker, Threat, Crowd.GetSettings());
		// To the end of the flight, all of them.
		W->Walker.FleeTimeLeft = static_cast<float>(GTPFleeTestLocal::FleesFor) + 1.f;
		const int32 Slot = Crowd.NearEntity.IndexOfByKey(Index);
		AGTPPedestrian* Body = Crowd.NearActors.IsValidIndex(Slot) ? Crowd.NearActors[Slot].Get() : nullptr;
		if (UGTPThreatResponseComponent* Fear = Body ? Body->FindComponentByClass<UGTPThreatResponseComponent>() : nullptr)
		{
			Fear->Panic();
		}
	}
}

void UGTPFleeTestSubsystem::PlaceHero(APlayerController& PC, ACharacter& Hero) const
{
	const FRotator Faces(0.f, static_cast<float>(FVector(Run.Along.X, Run.Along.Y, 0.0).Rotation().Yaw), 0.f);
	const GTPWalk::FPoint At = GTPFleeScene::PlaceOf(Run, 0.f, RunBeside);
	Hero.GetCharacterMovement()->StopMovementImmediately();
	Hero.TeleportTo(FVector(At.X, At.Y, RunGroundZ + Hero.GetCapsuleComponent()->GetScaledCapsuleHalfHeight() + 3.f), Faces, false, true);
	PC.SetControlRotation(FRotator(-6.f, Faces.Yaw, 0.f));
	if (UGTPWeaponComponent* Gun = Hero.FindComponentByClass<UGTPWeaponComponent>())
	{
		Gun->SetAiming(false);
		Gun->SetDrawn(false);
	}
	if (UGTPHealthComponent* Health = UGTPHealthComponent::Find(&Hero, true))
	{
		Health->Heal(1000.f);
	}
	if (UGTPWantedComponent* Police = UGTPWantedComponent::Find(this))
	{
		Police->ClearWanted();
		Police->SetArrestEnabled(false);
	}
}

void UGTPFleeTestSubsystem::RunOn(APlayerController& PC, ACharacter& Hero)
{
	const FVector Place = Hero.GetActorLocation();
	const GTPWalk::FPoint At{static_cast<float>(Place.X), static_cast<float>(Place.Y)};
	const float Way = GTPFleeScene::AlongOf(Run, At);
	Ran.Last() = FMath::Max(Ran.Last(), Way);
	if (Way >= Run.Length)
	{
		return; // at the end of what is clear he stands
	}
	// Back to his line two metres ahead, whoever pushed him off it.
	const GTPWalk::FPoint Next = GTPFleeScene::PlaceOf(Run, Way + 200.f, RunBeside);
	const FVector To = FVector(Next.X - At.X, Next.Y - At.Y, 0.0).GetSafeNormal();
	PC.SetControlRotation(FRotator(-6.f, static_cast<float>(FVector(Run.Along.X, Run.Along.Y, 0.0).Rotation().Yaw), 0.f));
	Hero.AddMovementInput(To, 1.f, true);
}

int32 UGTPFleeTestSubsystem::CountRunners(UGTPCrowdSubsystem& Crowd, const FVector& Hero) const
{
	int32 Count = 0;
	for (int32 Index = 0; Index < Actors; ++Index)
	{
		const FGTPCrowdWalkerFragment* W = Crowd.WalkerOf(Index);
		Count += W && W->Walker.FleeTimeLeft > 0.f && FVector::Dist2D(W->Location, Hero) < 3000.0 ? 1 : 0;
	}
	return Count;
}

GTPFleeScene::FWork UGTPFleeTestSubsystem::WorkSoFar()
{
	GTPFleeScene::FWork Out;
#if PLATFORM_WINDOWS
	const auto Seconds = [](const ::FILETIME& Of)
	{
		return static_cast<double>((static_cast<uint64>(Of.dwHighDateTime) << 32) | static_cast<uint64>(Of.dwLowDateTime)) * 1.0e-7;
	};
	::FILETIME Idle = {}, Kernel = {}, User = {}, Born = {}, Ended = {}, GameKernel = {}, GameUser = {};
	if (::GetSystemTimes(&Idle, &Kernel, &User) && ::GetProcessTimes(::GetCurrentProcess(), &Born, &Ended, &GameKernel, &GameUser))
	{
		// The kernel's time has the idle time in it.
		Out.Whole = Seconds(Kernel) + Seconds(User);
		Out.Idle = Seconds(Idle);
		Out.Game = Seconds(GameKernel) + Seconds(GameUser);
	}
#endif
	return Out;
}

void UGTPFleeTestSubsystem::TimeSameWork()
{
	const double From = FPlatformTime::Seconds();
	SameWorkSaid += GTPFleeScene::SameWork(SameWorkTable);
	SameWorkMs.push_back(static_cast<float>((FPlatformTime::Seconds() - From) * 1000.0));
}

void UGTPFleeTestSubsystem::EndFlight()
{
	const float Elsewhere = GTPFleeScene::OthersShare(WorkAtStart, WorkSoFar());
	if (Flights == 0)
	{
		// The first one, for nothing: bodies, sounds and shaders are there from now on.
		GTP_TRACE(LogGTPFleeTest, TEXT("FleeTest: a flight for nothing: he ran %.1f m"), Ran.Last() / 100.f);
		Images.clear();
		Ran.Reset();
		FlightStarts.Reset();
		SameWorkMs.clear();
		CardVertices = CardDraws = CardShadowTriangles = CardShadowDraws = CardGrooms = 0.0;
		for (double& Level : CardLevels)
		{
			Level = 0.0;
		}
		CardReadings = 0;
	}
	else
	{
		OthersShares.push_back(Elsewhere);
		const GTPFleeScene::FCount C = GTPFleeScene::Count(Images, static_cast<std::size_t>(FlightStarts.Last()));
		GTP_TRACE(LogGTPFleeTest, TEXT("FleeTest: flight %d of %d: %d images in %.1f s; %.1f bodies posed an image (most %.1f); median %.2f ms, 99th centile %.2f ms, %.1f %% of the images under 58 a second; graphics card median %.2f ms; %.1f people ran within 30 m of him, he ran %.1f m; other programs took %.1f %% of the processor, the same work %.2f ms"),
			Flights, Wanted, C.Images, C.Seconds, C.Poses, C.MostPoses, C.Median, C.Worst99, C.SlowShare, C.CardMedian, C.Runners, Ran.Last() / 100.f,
			Elsewhere, SameWorkMs.empty() ? 0.f : SameWorkMs.back());
	}
	++Flights;
}

void UGTPFleeTestSubsystem::Tell(const UGTPCrowdSubsystem& Crowd)
{
	const GTPFleeScene::FCount C = GTPFleeScene::Count(Images);
	float Least = Ran.Num() > 0 ? Ran[0] : 0.f, Furthest = Least;
	for (const float Way : Ran)
	{
		Least = FMath::Min(Least, Way);
		Furthest = FMath::Max(Furthest, Way);
	}
	FString Why;
	if (C.Runners < GTPFleeTestLocal::FewestRunners)
	{
		Why = TEXT("too few people ran around him");
	}
	else if (Least < GTPFleeTestLocal::ShortestRun - 500.f)
	{
		Why = TEXT("something held him");
	}
	else if (Furthest - Least > GTPFleeTestLocal::SameWay)
	{
		Why = TEXT("he did not run as far each time");
	}
	GTP_TRACE(LogGTPFleeTest, TEXT("FleeTest: %s: %s: %d flights, %d images in %.1f s; %.1f bodies posed an image (most %.1f); median %.2f ms, 99th centile %.2f ms, %.1f %% of the images under 58 a second (%d); game thread median %.2f ms, 99th centile %.2f ms; graphics card median %.2f ms, 99th centile %.2f ms; %.1f people of %d ran within 30 m of him, he ran %.1f to %.1f m"),
		Why.IsEmpty() ? TEXT("done") : *FString::Printf(TEXT("VOID (%s)"), *Why),
		Crowd.PoseRules.Whole > 0 ? *FString::Printf(TEXT("-CrowdPoses=%d"), Crowd.PoseRules.Whole) : TEXT("-CrowdPoses=0"),
		Ran.Num(), C.Images, C.Seconds, C.Poses, C.MostPoses, C.Median, C.Worst99, C.SlowShare, C.Slow, C.GameMedian, C.Game99, C.CardMedian, C.Card99, C.Runners, Actors, Least / 100.f, Furthest / 100.f);
	std::sort(OthersShares.begin(), OthersShares.end());
	std::sort(SameWorkMs.begin(), SameWorkMs.end());
	const float Most = OthersShares.empty() ? 0.f : OthersShares.back();
	GTP_TRACE(LogGTPFleeTest, TEXT("FleeTest: the machine: %s: other programs took %.1f %% of the processor (most in a flight %.1f), the same work took %.2f ms (most %.2f): compare it between two launches before their images (%u)"),
		Most > GTPFleeScene::OthersMatter ? TEXT("BUSY ELSEWHERE, measure again") : TEXT("quiet"),
		GTPFleeScene::Centile(OthersShares, 0.5), Most, GTPFleeScene::Centile(SameWorkMs, 0.5), SameWorkMs.empty() ? 0.f : SameWorkMs.back(), SameWorkSaid);
	const double Of = FMath::Max(1, CardReadings);
	GTP_TRACE(LogGTPFleeTest, TEXT("FleeTest: the people on the card: %.0f thousand vertices posed, %.0f draws; in the shadows %.0f thousand triangles, %.0f draws; %.1f grooms; bodies at level 0 %.1f, 1 %.1f, 2 %.1f, coarser %.1f"),
		CardVertices / Of / 1000.0, CardDraws / Of, CardShadowTriangles / Of / 1000.0, CardShadowDraws / Of, CardGrooms / Of,
		CardLevels[0] / Of, CardLevels[1] / Of, CardLevels[2] / Of, CardLevels[3] / Of);
}

void UGTPFleeTestSubsystem::Finish(APlayerController* PC, UGTPCrowdSubsystem* Crowd)
{
	Go(EStage::Done);
	if (Crowd && bHeldStreet)
	{
		Crowd->bPassBy = bPassedBy;
		bHeldStreet = false;
	}
	if (PC && bAsked)
	{
		PC->SetIgnoreMoveInput(false);
		PC->SetIgnoreLookInput(false);
		PC->EnableInput(PC);
		if (Listens.IsValid())
		{
			Listens->EnableInput(PC);
		}
	}
	Listens.Reset();
	if (UGTPWantedComponent* Police = UGTPWantedComponent::Find(this))
	{
		Police->ClearWanted();
		Police->SetArrestEnabled(true);
	}
	if (FParse::Param(FCommandLine::Get(), TEXT("FleeTestQuit")))
	{
		Stage = EStage::Leaves;
		LeaveStart = CaptureEnd = FPlatformTime::Seconds();
#if CSV_PROFILER
		if (FCsvProfiler::Get()->IsCapturing())
		{
			GTP_TRACE(LogGTPFleeTest, TEXT("FleeTest: the engine writes its CSV profile before the game closes"));
			FCsvProfiler::Get()->EndCapture();
		}
#endif
	}
}

void UGTPFleeTestSubsystem::Leave()
{
	const double Clock = FPlatformTime::Seconds();
#if CSV_PROFILER
	if (FCsvProfiler::Get()->IsCapturing())
	{
		CaptureEnd = Clock; // it ends at the next image, not at once
	}
#endif
	if (Clock - CaptureEnd >= GTPFleeTestLocal::CsvTakes || Clock - LeaveStart >= GTPFleeTestLocal::LeavesWithin)
	{
		Stage = EStage::Done;
		UKismetSystemLibrary::QuitGame(GetWorld(), GetWorld()->GetFirstPlayerController(), EQuitPreference::Quit, false);
	}
}

void UGTPFleeTestSubsystem::Tick(float DeltaTime)
{
	Super::Tick(DeltaTime);
	UWorld* World = GetWorld();
	if (Stage == EStage::Done || !World || !World->HasBegunPlay())
	{
		return;
	}
	if (Stage == EStage::Leaves)
	{
		Leave();
		return;
	}
	// By the clock: the engine's own step may be cut short after a long image.
	const double Clock = FPlatformTime::Seconds();
	const float Took = static_cast<float>((Clock - LastImage) * 1000.0);
	LastImage = Clock;
	APlayerController* PC = World->GetFirstPlayerController();
	ACharacter* Hero = PC ? Cast<ACharacter>(PC->GetPawn()) : nullptr;
	UGTPCrowdSubsystem* Crowd = World->GetSubsystem<UGTPCrowdSubsystem>();
	const double Now = World->GetTimeSeconds();
	const double Since = Now - StageStart;
	if (Stage == EStage::Waits)
	{
		static const float After = [] {
			float Seconds = 12.f;
			FParse::Value(FCommandLine::Get(), TEXT("FleeTestAfter="), Seconds);
			return Seconds;
		}();
		if (Now >= After && Hero && Crowd && Crowd->bRunning)
		{
			FString Where, X, Y;
			if (FParse::Value(FCommandLine::Get(), TEXT("FleeTestAt="), Where, false) && Where.Split(TEXT(","), &X, &Y))
			{
				Scene.Place = GTPWalk::FPoint{FCString::Atof(*X), FCString::Atof(*Y)};
			}
			if (!ChooseRun(*Crowd, *Hero))
			{
				GTP_TRACE(LogGTPFleeTest, TEXT("FleeTest: VOID (no clear street to run along)"));
				Finish(PC, Crowd);
				return;
			}
			bAsked = true;
			PC->SetIgnoreMoveInput(true);
			PC->SetIgnoreLookInput(true);
			PC->DisableInput(PC);
			Hero->DisableInput(PC);
			Listens = Hero;
			// Nobody is sent into the street meanwhile.
			bPassedBy = Crowd->bPassBy;
			Crowd->bPassBy = false;
			bHeldStreet = true;
			RunGroundZ = Crowd->GroundAt(FVector(Run.Start.X, Run.Start.Y, 0.0));
			PlaceHero(*PC, *Hero);
			Go(EStage::Arrives);
		}
		else if (Now >= After + 60.0)
		{
			GTP_TRACE(LogGTPFleeTest, TEXT("FleeTest: VOID (hero on foot %d, crowd %d)"), Hero ? 1 : 0, Crowd && Crowd->bRunning ? 1 : 0);
			Finish(PC, Crowd);
		}
		return;
	}
	if (!Hero || !Crowd)
	{
		GTP_TRACE(LogGTPFleeTest, TEXT("FleeTest: VOID (the hero is not on foot any more, after %d flights)"), Flights);
		Finish(PC, Crowd);
		return;
	}
	if (Stage == EStage::Arrives)
	{
		if (Since >= GTPFleeTestLocal::ArrivesFor)
		{
			PlaceHero(*PC, *Hero);
			PlaceCrowd(*Crowd);
			Go(EStage::Stands);
		}
		return;
	}
	if (Stage == EStage::Stands)
	{
		Hold(*Crowd);
		if (!bSameWorkDone && Since >= 0.5 * GTPFleeTestLocal::StandsFor)
		{
			bSameWorkDone = true;
			TimeSameWork();
		}
		if (Since >= GTPFleeTestLocal::StandsFor)
		{
			bSameWorkDone = false;
			WorkAtStart = WorkSoFar();
			Frighten(*Crowd);
			FlightStarts.Add(static_cast<int32>(Images.size()));
			Ran.Add(0.f);
			Go(EStage::Flees);
			RunOn(*PC, *Hero);
		}
		return;
	}
	// The image that has just ended, and what the crowd did in it.
	GTPFleeScene::FImage& Image = Images.emplace_back();
	Image.Ms = Took;
	Image.GameMs = FPlatformTime::ToMilliseconds(GGameThreadTime);
	Image.CardMs = FPlatformTime::ToMilliseconds(RHIGetGPUFrameCycles(0));
	Image.Poses = Crowd->PosesNow;
	Image.Runners = CountRunners(*Crowd, Hero->GetActorLocation());
	if (Images.size() % 20 == 0)
	{
		const UGTPCrowdSubsystem::FCardCost Card = Crowd->CountCard();
		CardVertices += Card.Vertices;
		CardDraws += Card.Draws;
		CardShadowTriangles += Card.ShadowTriangles;
		CardShadowDraws += Card.ShadowDraws;
		CardGrooms += Card.Grooms;
		for (int32 Level = 0; Level < 4; ++Level)
		{
			CardLevels[Level] += Card.ByLevel[Level];
		}
		++CardReadings;
	}
	if (Since < GTPFleeTestLocal::FleesFor)
	{
		RunOn(*PC, *Hero);
		return;
	}
	EndFlight();
	if (Flights > Wanted)
	{
		Tell(*Crowd);
		Finish(PC, Crowd);
		return;
	}
	PlaceHero(*PC, *Hero);
	PlaceCrowd(*Crowd);
	Go(EStage::Stands);
}
