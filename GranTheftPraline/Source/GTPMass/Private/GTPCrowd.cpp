#include "GTPCrowd.h"
#include "GTPCrowdSwitch.h"
#include "Materials/MaterialInstance.h"
#include "Materials/MaterialInterface.h"
#include "Materials/Material.h"
#include "Components/SkeletalMeshComponent.h"

#include "Components/InstancedStaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "GameFramework/Pawn.h"
#include "Animation/AnimSequenceBase.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "GameFramework/Character.h"
#include "GameFramework/PlayerController.h"
#include "Animation/AnimInstance.h"
#include "Animation/AnimSequence.h"
#include "Animation/AnimationAsset.h"
#include "Animation/Skeleton.h"
#include "Camera/PlayerCameraManager.h"
#include "AssetRegistry/AssetRegistryModule.h"
#include "Components/StaticMeshComponent.h"
#include "Components/DirectionalLightComponent.h"
#include "Engine/Texture.h"
#include "EngineUtils.h"
#include "GTPAudioWorld.h"
#include "GTPBodyKinds.h"
#include "GTPBodySpace.h"
#include "GTPCarriedThings.h"
#include "GTPCombat.h"
#include "GTPCombatMelee.h"
#include "GTPErrand.h"
#include "GTPGaze.h"
#include "GTPHealth.h"
#include "GTPLetGo.h"
#include "GTPPersonAhead.h"
#include "GTPPersonColours.h"
#include "GTPWalkFlow.h"
#include "GTPDriverLook.h"
#include "GTPStory.h"
#include "GTPLog.h"
#include "GTPImpactLogic.h"
#include "GTPPedestrians.h"
#include "GTPShopWindows.h"
#include "GTPSkinMatch.h"
#include "GTPStreetPeople.h"
#include "GTPThreat.h"
#include "GTPTraffic.h"
#include "GTPVehicle.h"
#include "GTPWalkSignalSubsystem.h"
#include "GTPWanted.h"
#include "GTPWeapon.h"
#include "GTPWalkRing.h"
#include "HAL/PlatformTime.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Kismet/GameplayStatics.h"
#include "MassCommonFragments.h"
#include "MassEntityManager.h"
#include "MassEntitySubsystem.h"
#include "MassExecutionContext.h"
#include "Misc/CommandLine.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "Misc/PackageName.h"
#include "Misc/Parse.h"
#include "Misc/ScopeExit.h"
#include "PhysicsEngine/PhysicsAsset.h"
#include "CollisionQueryParams.h"
#include "Engine/HitResult.h"
#include "UObject/UnrealType.h"
#if WITH_GTP_MASSTRAFFIC
#include "MassMovementFragments.h"
#include "MassTrafficFragments.h"
#endif

#include <algorithm>
#include <vector>

DEFINE_LOG_CATEGORY_STATIC(LogGTPCrowd, Log, All);

namespace GTPCrowdLocal
{
/**
 * A person seen by the MassTraffic cars: their radius (cm) in MassTraffic's sphere test, -CrowdObstacleRadius=<cm>.
 * A car's own sphere is its agent radius, which MassTraffic takes for half its length, on every side: a person on the
 * other half of a crossing (6 m long in walkways.csv, at the median) can stand inside it and stop the car. 0 keeps a
 * person a point and frees the next 40 cm (gate 57: the longest queues waited behind people 2 to 5 m beside their
 * path). 40 was Epic's walker radius.
 */
constexpr float TrafficObstacleRadius = 0.f;
/** The seed of the men; the women have the next one. */
constexpr int32 ColourSeed = 24122026;
}

// ---------------------------------------------------------------- subsystem

bool UGTPCrowdSubsystem::IsRequested()
{
	// The default: -Pedestrians=legacy or a number (legacy density) keeps the old pedestrian system.
	FString Mode;
	return !FParse::Value(FCommandLine::Get(), TEXT("Pedestrians="), Mode) || Mode.Equals(TEXT("mass"), ESearchCase::IgnoreCase);
}

bool UGTPCrowdSubsystem::ShouldCreateSubsystem(UObject* Outer) const
{
	const UWorld* World = Cast<UWorld>(Outer);
	return IsRequested() && World && World->IsGameWorld() && Super::ShouldCreateSubsystem(Outer);
}

TStatId UGTPCrowdSubsystem::GetStatId() const
{
	RETURN_QUICK_DECLARE_CYCLE_STAT(UGTPCrowdSubsystem, STATGROUP_Tickables);
}

/** The lanes alone, without the links over the junctions. */
static void AddDriven(const TArray<FGTPTrafficLane>& Lanes, GTPRoadway::FLanes& Driven)
{
	const auto Flat = [](const FVector& Point) { return GTPWalk::FPoint{static_cast<float>(Point.X), static_cast<float>(Point.Y)}; };
	for (const FGTPTrafficLane& Lane : Lanes)
	{
		for (int32 Point = 1; Point < Lane.Points.Num(); ++Point)
		{
			Driven.Add(Flat(Lane.Points[Point - 1]), Flat(Lane.Points[Point]), 50.f * FMath::Max(Lane.WidthM, 2.5f));
		}
	}
}

void UGTPCrowdSubsystem::OnWorldBeginPlay(UWorld& InWorld)
{
	Super::OnWorldBeginPlay(InWorld);
	const FString File = UGTPPedestrianSubsystem::WalkwaysFileFor(UGameplayStatics::GetCurrentLevelName(&InWorld, true));
	const int32 Edges = UGTPPedestrianSubsystem::LoadWalkwaysFromCsv(File, Graph);
	if (Edges == 0)
	{
		UE_LOG(LogGTPCrowd, Warning, TEXT("crowd: off, %s not found"), *File);
		return;
	}
	int32 Override = 0;
	if (FParse::Value(FCommandLine::Get(), TEXT("PedMass="), Override))
	{
		CrowdCount = FMath::Max(0, Override);
	}
	// A low quay put on the lanes of the street above: nobody walks there (CrowdOffLanes=0: as before).
	int32 OffLanes = 1;
	GTPCrowdSwitch::Read(TEXT("CrowdOffLanes"), OffLanes);
	// Nor along the strip between two lanes that are one road (CrowdMidRoad, LoadRoadway).
	GTPCrowdSwitch::Read(TEXT("CrowdMidRoad"), MidRoadGap);
	TArray<FGTPTrafficLane> CarLanes;
	if (OffLanes != 0 && AGTPTrafficNetwork::ReadLanesCsv(AGTPTrafficNetwork::LanesFileFor(UGameplayStatics::GetCurrentLevelName(&InWorld, true)), CarLanes))
	{
		const double Began = FPlatformTime::Seconds();
		GTPRoadway::FLanes Driven;
		AddDriven(CarLanes, Driven);
		const int32 TakenOut = GTPRoadway::TakeOffLanes(Graph, Driven, static_cast<float>(FMath::Max(MidRoadGap, 0)));
		GTP_TRACE(LogGTPCrowd, TEXT("crowd: walkways on the lanes: %d taken out, they lay on the cars' road or between two of its lanes for all their length, or beside one that did; in %.1f ms"), TakenOut, (FPlatformTime::Seconds() - Began) * 1000.0);
	}
	else
	{
		GTP_TRACE(LogGTPCrowd, TEXT("crowd: walkways on the lanes: %s"), OffLanes != 0 ? TEXT("no lanes known") : TEXT("people walk there (CrowdOffLanes=0)"));
	}
	// People go somewhere (-CrowdPurpose=0: a way drawn at every corner, as before). The file has several ends of
	// walkways for one corner, some not joined: made one first, or the way somewhere goes over the street and back.
	int32 Purpose = 1;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdPurpose="), Purpose);
	Settings.bPurpose = Purpose != 0;
	if (Settings.bPurpose)
	{
		const double Began = FPlatformTime::Seconds();
		const int32 Merged = GTPWalk::MergeNear(Graph);
		const int32 Split = GTPWalk::SplitNear(Graph);
		const int32 Joined = GTPWalk::JoinNear(Graph);
		GTPWalk::FindGoals(Graph);
		Settings.PauseMax = PurposePauseMax;
		GTP_TRACE(LogGTPCrowd, TEXT("crowd: people go somewhere: %d places to go to, %d ends of walkways made one with another, %d ways opened onto the one they end beside, %d joined, in %.1f ms"),
			static_cast<int32>(Graph.Goals.size()), Merged, Split, Joined, (FPlatformTime::Seconds() - Began) * 1000.0);
	}
	int32 Unseen = 1;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdUnseen="), Unseen);
	bUnseen = Unseen != 0;
	if (bUnseen)
	{
		MaxSpawnDistance = FMath::Max(MaxSpawnDistance, UnseenSpawnDistance);
		RecycleDistance = FMath::Max(RecycleDistance, UnseenRecycleDistance);
	}
	int32 SeeTraffic = 1;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdTraffic="), SeeTraffic);
	bSeeTraffic = SeeTraffic != 0;
	// Who goes over a road away from a crossing is seen by the drivers too (-CrowdTellAll=0: on the crossings only).
	int32 TellAll = 1;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdTellAll="), TellAll);
	bTellAll = TellAll != 0;
	GTP_TRACE(LogGTPCrowd, TEXT("crowd: people appear %s; legs %s; traffic and people %s"),
		bUnseen ? TEXT("out of the player's sight") : TEXT("anywhere (-CrowdUnseen=0)"),
		AGTPPedestrian::BlendsLoops() ? TEXT("at the pace of their speed") : TEXT("one loop at a time (-CrowdGait=0)"),
		bSeeTraffic ? TEXT("see each other") : TEXT("only at speed (-CrowdTraffic=0)"));
	int32 Through = 1;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdPassBy="), Through);
	bPassBy = bUnseen && Through != 0;
	// Off: on the same run there and back, filmed, no more people seen with it and more images under 60 a second.
	int32 RunAhead = 0;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdRunAhead="), RunAhead);
	PassBy.bRunAhead = RunAhead != 0;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdCloseMost="), PassBy.Full);
	FParse::Value(FCommandLine::Get(), TEXT("CrowdCare="), NearWholeCare);
	FParse::Value(FCommandLine::Get(), TEXT("CrowdPoses="), PoseRules.Whole);
	FParse::Value(FCommandLine::Get(), TEXT("CrowdLevels="), CostRules.Pixels);
	bLevels = CostRules.Pixels > 0.f;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdHairWithin="), CostRules.HairWithin);
	FParse::Value(FCommandLine::Get(), TEXT("CrowdShadowsWithin="), CostRules.ShadowsWithin);
	int32 ShadowMetres = 45;
	GTPCrowdSwitch::Read(TEXT("CrowdShadowMetres"), ShadowMetres);
	CostRules.WholeShadowWithin = 100.f * static_cast<float>(FMath::Clamp(ShadowMetres, 0, 200));
	GTPCrowdSwitch::Read(TEXT("CrowdLastLevel"), CostRules.CoarsestFar);
	CostRules.CoarsestFar = FMath::Clamp(CostRules.CoarsestFar, CostRules.Coarsest, 3);
	GTP_TRACE(LogGTPCrowd, TEXT("crowd: shadows of the clothes: %s"), CostRules.WholeShadowWithin > 0.f
		? *FString::Printf(TEXT("whole, within %.0f m of the camera"), CostRules.WholeShadowWithin / 100.f) : CostRules.ShadowsWithin > 0.f
		? *FString::Printf(TEXT("within %.0f m of the camera, further those of the body, the face and the skirts"), CostRules.ShadowsWithin / 100.f) : TEXT("wherever the body casts one (-CrowdShadowsWithin=0)"));
	GTP_TRACE(LogGTPCrowd, TEXT("crowd: hair in locks: %s"), CostRules.HairWithin > 0.f
		? *FString::Printf(TEXT("within %.0f m of the camera, a cap of hair further"), CostRules.HairWithin / 100.f) : TEXT("as far from the player as before (-CrowdHairWithin=0)"));
	GTP_TRACE(LogGTPCrowd, TEXT("crowd: levels of detail: %s"), bLevels
		? *FString::Printf(TEXT("from %.0f m on, the lightest whose outline is off by less than %.2f pixel"), CostRules.From / 100.f, CostRules.Pixels) : TEXT("by the engine's own sizes (-CrowdLevels=0)"));
	GTP_TRACE(LogGTPCrowd, TEXT("crowd: the street the player looks at: %s"), bPassBy ? TEXT("people are sent through it when it is empty") : TEXT("left as it is (-CrowdPassBy=0 or -CrowdUnseen=0)"));
	GTP_TRACE(LogGTPCrowd, TEXT("crowd: before a player who runs: %s"), PassBy.bRunAhead ? TEXT("more people, sent sooner") : TEXT("as before one who stands (-CrowdRunAhead=1: more people, sent sooner)"));
	GTP_TRACE(LogGTPCrowd, TEXT("crowd: close to the player: nobody more is sent from %d people seen within %.0f m on, or %d within %.0f m, and some of those unseen go elsewhere (-CrowdCloseMost=0: no limit); with more than %d around, hair in strands and full poses go less far (-CrowdCare=0: they do not)"),
		PassBy.Full, PassBy.Close / 100.f, PassBy.FullNear, PassBy.Within / 100.f, NearWholeCare);
	int32 LeaveCar = 1;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdLeaveCar="), LeaveCar);
	Settings.bLeaveCar = LeaveCar != 0;
	// Who stands in front of a car that waits for him steps out of its way (-CrowdStepOut=0: both wait).
	int32 StepOut = 1;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdStepOut="), StepOut);
	Settings.CarOutSeconds = StepOut != 0 ? Settings.CarOutSeconds : 0.f;
	int32 Things = 1;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdThings="), Things);
	bThings = Things != 0;
	int32 Life = 1;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdLife="), Life);
	bLife = Life != 0;
	if (bLife)
	{
		// The windows and the phones are errands now.
		Settings.PauseChancePerSecond = 0.f;
		LoadShopWindows(File.Replace(TEXT(".walkways.csv"), TEXT(".windows.csv")));
	}
	int32 Ease = 1;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdEase="), Ease);
	bEase = Ease != 0;
	Settings.bBrake = bEase;
	GTP_TRACE(LogGTPCrowd, TEXT("crowd: stops and turns: %s"), bEase ? TEXT("over a step") : TEXT("in one frame (-CrowdEase=0)"));
	int32 Sitting = 1;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdBenches="), Sitting);
	// A body that plays one loop at a time cannot be bent onto a seat.
	bBenches = bLife && bThings && Sitting != 0 && AGTPPedestrian::BlendsLoops();
	int32 SitLife = 1;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdSitLife="), SitLife);
	bSitLife = bBenches && SitLife != 0;
	StreetScan.SetWalkways(bBenches ? &Graph : nullptr);
	int32 Nature = 1;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdNature="), Nature);
	bNature = Nature != 0;
	int32 FleeWise = 1;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdFleeWise="), FleeWise);
	Settings.bFleeWise = FleeWise != 0;
	int32 Flinching = 1;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdFlinch="), Flinching);
	bFlinch = Flinching != 0 && AGTPPedestrian::BlendsLoops();
	int32 Staggering = 1;
	GTPCrowdSwitch::Read(TEXT("CrowdStagger"), Staggering);
	int32 TalkLife = 1;
	GTPCrowdSwitch::Read(TEXT("CrowdTalkLife"), TalkLife);
	int32 Pairing = 1;
	GTPCrowdSwitch::Read(TEXT("CrowdPairs"), Pairing);
	bPairs = bLife && Pairing != 0;
	bTalkLife = bLife && TalkLife != 0 && AGTPPedestrian::BlendsLoops();
	int32 LettingGo = 1;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdLetGo="), LettingGo);
	bLetGo = LettingGo != 0;
	int32 HitBack = 1;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdHitBack="), HitBack);
	bHitBack = bNature && bLife && HitBack != 0;
	int32 GunSeen = 1;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdGunSeen="), GunSeen);
	bGunSeen = bNature && GunSeen != 0;
	int32 Notice = 1;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdNotice="), Notice);
	bNotice = Notice != 0;
	int32 Colours = 1;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdColours="), Colours);
	bColours = Colours != 0;
	int32 LightClothes = 1;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdLightClothes="), LightClothes);
	bLightClothes = LightClothes != 0;
	int32 FewPinks = 1;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdFewPinks="), FewPinks);
	bFewPinks = bColours && FewPinks != 0;
	int32 Wardrobes = 1;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdWardrobes="), Wardrobes);
	bWardrobes = bFewPinks && bLightClothes && Wardrobes != 0;
	int32 Winter = 1;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdWinter="), Winter);
	bWinter = bColours && Winter != 0;
	int32 LessBlack = 1;
	GTPCrowdSwitch::Read(TEXT("CrowdLessBlack"), LessBlack);
	bLessBlack = LessBlack != 0;
	int32 AllHeads = 1;
	GTPCrowdSwitch::Read(TEXT("CrowdHeads"), AllHeads);
	bHeads = AllHeads != 0;
	GTPCrowdSwitch::Read(TEXT("CrowdFacesMost"), FaceRules.Most);
	FaceRules.Most = FMath::Clamp(FaceRules.Most, 0, 24);
	GTPCrowdSwitch::Read(TEXT("CrowdFeetHeld"), FeetHeld);
	FeetHeld = FMath::Clamp(FeetHeld, 0, 24);
	int32 WayLean = 1;
	GTPCrowdSwitch::Read(TEXT("CrowdWayLean"), WayLean);
	bWayLean = WayLean != 0;
	int32 StepBack = 1;
	GTPCrowdSwitch::Read(TEXT("CrowdStepBack"), StepBack);
	bStepBack = StepBack != 0;
	int32 HandsWorked = 1;
	GTPCrowdSwitch::Read(TEXT("CrowdHandsUp"), HandsWorked);
	bHandsWorked = HandsWorked != 0;
	GTPCrowdSwitch::Read(TEXT("CrowdArmedRoom"), ArmedRoom);
	ArmedRoom = FMath::Clamp(ArmedRoom, 0, 200);
	int32 SameSize = 1;
	GTPCrowdSwitch::Read(TEXT("CrowdSameSize"), SameSize);
	bSameSize = SameSize != 0;
	int32 Builds = 1;
	GTPCrowdSwitch::Read(TEXT("CrowdBuilds"), Builds);
	bBuilds = Builds != 0;
	int32 SameHair = 1;
	GTPCrowdSwitch::Read(TEXT("CrowdSameHair"), SameHair);
	bSameHair = SameHair != 0;
	int32 FarHairMetres = 90;
	GTPCrowdSwitch::Read(TEXT("CrowdFarHairMetres"), FarHairMetres);
	FarHairWithin = 100.f * static_cast<float>(FMath::Clamp(FarHairMetres, 0, 400));
	int32 Flow = 1;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdFlow="), Flow);
	bFlow = Flow != 0;
	int32 FirmGround = 1;
	GTPCrowdSwitch::Read(TEXT("CrowdFirmGround"), FirmGround);
	bFirmGround = FirmGround != 0;
	int32 WalkGround = 1;
	GTPCrowdSwitch::Read(TEXT("CrowdWalkGround"), WalkGround);
	bWalkGround = WalkGround != 0;
	// Crossings: in groups when a car is about to go over one (GTPCrowd.h, CrossingCycleSeconds).
	int32 CrossingWait = 1;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdCrossingWait="), CrossingWait);
	bCrossingWait = CrossingWait != 0;
	CrossingCars.Init(0, static_cast<int32>(Graph.Edges.size()));
	for (int32 Edge = 0; Edge < CrossingCars.Num(); ++Edge)
	{
		if (Graph.IsValidEdge(Edge) && Graph.Edges[Edge].Kind == GTPWalk::EKind::Crossing && Graph.Edges[Edge].Points.size() >= 2)
		{
			CrossingEdges.Add(Edge);
		}
	}
	if (bCrossingWait)
	{
		Settings.CrossingCycleSeconds = CrossingCycleSeconds;
		Settings.CrossingWalkSeconds = CrossingWalkSeconds;
		Settings.CrossingWaitMax = CrossingWaitMaxSeconds;
		// They wait apart on the pavement, a few at each kerb (-CrowdWaitRoom=0: all on the end of the walkway, often in
		// the middle of the road, as before 24 December).
		int32 WaitApart = 1;
		FParse::Value(FCommandLine::Get(), TEXT("CrowdWaitRoom="), WaitApart);
		bWaitRoom = WaitApart != 0;
		if (bWaitRoom)
		{
			GTPWalk::FindKerbs(Graph);
		}
		int32 InRoad = 0;
		for (const float Back : Graph.KerbBack)
		{
			InRoad += Back > 0.f ? 1 : 0;
		}
		GTP_TRACE(LogGTPCrowd, TEXT("crowd: waiting at crossings: %s, %d walkway ends in the road"), bWaitRoom ? TEXT("apart, on the pavement") : TEXT("on the end of the walkway"), InRoad);
	}
	// Cars standing on a walkway are walked round (-CrowdAvoidCars=0: walked through, as before candidate 64).
	int32 AvoidCars = 1;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdAvoidCars="), AvoidCars);
	bAvoidCars = AvoidCars != 0;
	// Nor pushed into one by the player, by one another or by their place at a kerb (-CrowdCarBody=0: as before).
	int32 CarBody = 1;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdCarBody="), CarBody);
	bCarBody = bAvoidCars && CarBody != 0;
	GTP_TRACE(LogGTPCrowd, TEXT("crowd: bodies and standing cars: %s"), bCarBody ? TEXT("kept out of them") : TEXT("off"));
	int32 OffRoad = 1, RoundCars = 1;
	GTPCrowdSwitch::Read(TEXT("CrowdOffRoad"), OffRoad);
	GTPCrowdSwitch::Read(TEXT("CrowdPlayerRoom"), PlayerRoom);
	GTPCrowdSwitch::Read(TEXT("CrowdRoundCars"), RoundCars);
	bOffRoad = bLife && OffRoad != 0;
	bRoundCars = bCarBody && bLife && RoundCars != 0;
	// Who made way for a car that waits for its turn goes round it, he does not stand between two lanes with it (CrowdPassHeld=0: until it has gone, as before).
	int32 PassHeld = 1;
	GTPCrowdSwitch::Read(TEXT("CrowdPassHeld"), PassHeld);
	Settings.CarOutStill = bRoundCars && PassHeld != 0 ? 1.f : 0.f;
	GTP_TRACE(LogGTPCrowd, TEXT("crowd: beside a car that waits for something else: %s"), Settings.CarOutStill > 0.f ? TEXT("people who made way for it go round it") : TEXT("people stand until it has gone (CrowdPassHeld=0)"));
	int32 AskedSides = 1, AskedGreen = 1;
	GTPCrowdSwitch::Read(TEXT("CrowdRoadSides"), AskedSides);
	GTPCrowdSwitch::Read(TEXT("CrowdGreenMan"), AskedGreen);
	const bool bSides = bWaitRoom && bLife && AskedSides != 0;
	bGreenMan = bWaitRoom && AskedGreen != 0;
	if (bOffRoad || bRoundCars || bSides)
	{
		LoadRoadway(UGameplayStatics::GetCurrentLevelName(&InWorld, true), bSides);
	}
	for (int32 Side = 0; Side < static_cast<int32>(RoadSides.Get().size()); ++Side)
	{
		CrossingEdges.Add(static_cast<int32>(Graph.Edges.size()) + Side);
		CrossingCars.Add(0);
	}
	GTP_TRACE(LogGTPCrowd, TEXT("crowd: road sides: %s"), bSides ? *FString::Printf(TEXT("%d places where a walkway goes over a lane without a crossing, people stop there as at a kerb"), static_cast<int32>(RoadSides.Get().size()))
		: TEXT("people walk on over the lanes away from the crossings (CrowdRoadSides=0)"));
	GTP_TRACE(LogGTPCrowd, TEXT("crowd: the road: %d pieces of lane known; %s; %s"), static_cast<int32>(Roadway.Num()),
		bOffRoad ? TEXT("nobody stops on it") : TEXT("people may stop on it (CrowdOffRoad=0)"),
		bRoundCars ? TEXT("people go round a car that stands on their crossing") : TEXT("people wait before a car that stands on their crossing (CrowdRoundCars=0)"));
	// A car that comes fast: people get out of its way, and who runs from something does not run under it at a
	// crossing (-CrowdDodgeCars=0: neither, as at gate 93, where the filmed flight ran 47 people over).
	int32 DodgeCars = 1;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdDodgeCars="), DodgeCars);
	bDodgeCars = DodgeCars != 0;
	UE_LOG(LogGTPCrowd, Log, TEXT("crowd: fast cars: %s"), bDodgeCars
		? *FString::Printf(TEXT("people get out of the way of the player's car from %.0f km/h and of any other from %.0f km/h, seen %.1f s and %.0f m ahead at most; they react in %.2f to %.2f s, one in %.0f in %.1f to %.1f s"),
			Settings.DodgeCarSpeed * 0.036f, Settings.DodgeTrafficSpeed * 0.036f, Settings.DodgeSeconds, Settings.DodgeReach / 100.f,
			Settings.DodgeReactMin, Settings.DodgeReactMax, Settings.DodgeSlowShare > 0.f ? 1.f / Settings.DodgeSlowShare : 0.f, Settings.DodgeSlowMin, Settings.DodgeSlowMax)
		: TEXT("nobody gets out of their way (-CrowdDodgeCars=0)"));
	// People keep clear of one another, of the player and of the walls (-CrowdSpace=0: one in the other, as before).
	int32 Space = 1;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdSpace="), Space);
	bBodySpace = Space != 0;
	// The steps back are room that a body takes beside its place.
	bStagger = bFlinch && bBodySpace && Staggering != 0;
	int32 Avoid = 1;
	GTPCrowdSwitch::Read(TEXT("CrowdAvoid"), Avoid);
	bAvoid = Avoid != 0;
	int32 Shoulders = 1;
	GTPCrowdSwitch::Read(TEXT("CrowdShoulders"), Shoulders);
	bShoulders = Shoulders != 0;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdNeckTuck="), CrowdNeckTuckCm);
	int32 Hair = 1;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdHair="), Hair);
	bHair = Hair != 0;
	int32 Grooms = 1;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdGrooms="), Grooms);
	bGrooms = Grooms != 0;
	UE_LOG(LogGTPCrowd, Log, TEXT("crowd: crossings: %d in the graph; %s"), CrossingEdges.Num() - static_cast<int32>(RoadSides.Get().size()), bCrossingWait
		? *FString::Printf(TEXT("with a car about to go over one, people step off the kerb for %.0f s every %.0f s and wait for the rest, %.0f s at most"),
			CrossingWalkSeconds, CrossingCycleSeconds, CrossingWaitMaxSeconds)
		: TEXT("nobody waits for a car (-CrowdCrossingWait=0)"));
	// People are put back on the walkways around the player (-CrowdRing=0: drawn in the whole city until one fits).
	int32 RingAsked = 1;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdRing="), RingAsked);
	bRing = RingAsked != 0;
	Ring.Measure(Graph);
	PeopleThere.assign(Ring.NumParts(), 0);
	PeopleCounted.assign(Ring.NumParts(), 0);
	Spawn(InWorld);
	// The drivers pulled out of their cars are dressed as these people are (GTPDriverLook.h).
	if (bAssembled)
	{
		UGTPDriverLookComponent::Dresser().BindUObject(this, &UGTPCrowdSubsystem::DressFromCitySample);
		UGTPStorySubsystem::Dresser().BindUObject(this, &UGTPCrowdSubsystem::DressCharacter);
		UGTPStorySubsystem::Ground().BindUObject(this, &UGTPCrowdSubsystem::StreetAt);
	}
	// Hear the shots even when no near character could be dressed (no mesh yet): the far crowd still runs.
	if (UGTPAudioWorld* Audio = InWorld.GetSubsystem<UGTPAudioWorld>())
	{
		LoudHandle = Audio->OnLoudSound.AddUObject(this, &UGTPCrowdSubsystem::OnLoud);
	}
}

void UGTPCrowdSubsystem::Deinitialize()
{
	bRunning = false;
	GTPStreetPeople::Tell(GetWorld(), {});
	if (UGTPDriverLookComponent::Dresser().IsBoundToObject(this))
	{
		UGTPDriverLookComponent::Dresser().Unbind();
	}
	if (UGTPStorySubsystem::Dresser().IsBoundToObject(this))
	{
		UGTPStorySubsystem::Dresser().Unbind();
		UGTPStorySubsystem::Ground().Unbind();
	}
	if (UGTPAudioWorld* Audio = GetWorld() ? GetWorld()->GetSubsystem<UGTPAudioWorld>() : nullptr)
	{
		Audio->OnLoudSound.Remove(LoudHandle);
	}
	for (AGTPPedestrian* A : NearActors)
	{
		if (A)
		{
			A->Destroy();
		}
	}
	NearActors.Reset();
	Entities.Reset();
	if (InstanceActor)
	{
		InstanceActor->Destroy();
		InstanceActor = nullptr;
	}
	FarInstances.Reset();
	FarHairInstances.Reset();
	FarHairFree.Reset();
	Super::Deinitialize();
}

float UGTPCrowdSubsystem::GroundAt(const FVector& Where) const
{
	// Somebody just placed: the town is flat around the player, so his ground is the surface nearest the player's.
	return GroundUnder(Where, PlayerGroundZ, 400.f);
}

float UGTPCrowdSubsystem::GroundUnder(const FVector& Where, float Reference, float Up, bool* bOutUnderSomething) const
{
	if (bOutUnderSomething)
	{
		*bOutUnderSomething = false;
	}
	const UWorld* World = GetWorld();
	if (!World)
	{
		return Reference;
	}
	// The town only (static objects), as the cars' own ground traces: a visibility trace also stopped on the roof or
	// the bonnet of a car (gate of candidate 59). And the first surface met from above is not always the ground: the
	// top of a tree, a parasol or a signal pole was taken for it and people walked in the air at that height (video of
	// gate 62, 96 to 140 s). So the surfaces are met one component after the other, down to one he can step onto.
	const FVector Start(Where.X, Where.Y, Reference + Up);
	const FVector End(Where.X, Where.Y, Reference - 1200.f);
	FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPCrowdGround), false);
	const FCollisionObjectQueryParams Town(ECC_WorldStatic);
	float Heights[4];
	int32 Count = 0;
	while (Count < 4)
	{
		FHitResult Hit;
		if (!World->LineTraceSingleByObjectType(Hit, Start, End, Town, Params))
		{
			break;
		}
		Heights[Count++] = static_cast<float>(Hit.ImpactPoint.Z);
		const UPrimitiveComponent* Met = Hit.GetComponent();
		if (Heights[Count - 1] <= Reference + GroundStepUp || !Met)
		{
			break;
		}
		Params.AddIgnoredComponent(Met);
	}
	const int32 Pick = GTPWalk::PickGround(Heights, Count, Reference, GroundStepUp);
	if (Pick < 0)
	{
		return Reference;
	}
	float Height = Heights[Pick];
	GTPFirmGround::EFound Found = GTPFirmGround::EFound::Picked;
	if (bFirmGround)
	{
		const FCollisionQueryParams Around(SCENE_QUERY_STAT(GTPCrowdGroundAround), false);
		const auto Look = [World, &Around, &Town](float X, float Y, float Top, float Bottom, float& OutHeight)
		{
			FHitResult Met;
			if (!World->LineTraceSingleByObjectType(Met, FVector(X, Y, Top), FVector(X, Y, Bottom), Town, Around))
			{
				return false;
			}
			OutHeight = static_cast<float>(Met.ImpactPoint.Z);
			return true;
		};
		Found = GTPFirmGround::Settle(static_cast<float>(Where.X), static_cast<float>(Where.Y), Heights, Pick, Reference, GroundStepUp, Look, Height);
		if (Found == GTPFirmGround::EFound::Hole)
		{
			++HolesPassed;
		}
		else if (Found == GTPFirmGround::EFound::Above)
		{
			++BroughtUp;
			LastBroughtUp = FVector(Where.X, Where.Y, Height);
		}
	}
	if (bOutUnderSomething)
	{
		*bOutUnderSomething = Pick > 0 && Found != GTPFirmGround::EFound::Above;
	}
	return Height;
}

float UGTPCrowdSubsystem::GroundOf(const FGTPCrowdWalkerFragment& Person, bool bPlaced, bool& bOutKnown, bool* bOutUnderSomething)
{
	bOutKnown = false;
	const GTPWalk::FWalker& Walker = Person.Walker;
	const int32 RaisedBefore = BroughtUp;
	float Ground = Person.GroundZ;
	if (bWalkGround && Graph.IsValidEdge(Walker.Edge))
	{
		AskWalkway(Walker.Edge);
		const GTPWalkGround::FProfile& Profile = WalkHeights[static_cast<size_t>(Walker.Edge)].Profile;
		if (Profile.IsKnown())
		{
			bOutKnown = true;
			const float Along = Walker.bForward ? Walker.S : Graph.Edges[static_cast<size_t>(Walker.Edge)].Length - Walker.S;
			const float Found = GroundUnder(Person.Location, Profile.At(Along), 150.f, bOutUnderSomething);
			bool bHeld = false;
			Ground = GTPWalkGround::Hold(Profile, Along, Found, bHeld);
			if (bHeld)
			{
				++HeldAtHeight;
				if (FMath::Abs(Found - Ground) > HeldMost)
				{
					HeldMost = FMath::Abs(Found - Ground);
					HeldMostPlace = FVector(Person.Location.X, Person.Location.Y, Found);
				}
			}
		}
	}
	if (!bOutKnown)
	{
		Ground = bPlaced ? GroundAt(Person.Location) : GroundUnder(Person.Location, Person.GroundZ, 150.f, bOutUnderSomething);
		PlacedUnknown += bPlaced ? 1 : 0;
	}
	if (bPlaced)
	{
		// Not somebody who had sunk while he walked.
		PlacedRaised += BroughtUp - RaisedBefore;
		BroughtUp = RaisedBefore;
	}
	return Ground;
}

float UGTPCrowdSubsystem::DistanceToWalkway(int32 Edge) const
{
	float Least = 1.e9f;
	for (const GTPWalk::FPoint& Point : Graph.Edges[static_cast<size_t>(Edge)].Points)
	{
		Least = FMath::Min(Least, GTPWalk::Distance(Point, GTPWalk::FPoint{static_cast<float>(PlayerLocation.X), static_cast<float>(PlayerLocation.Y)}));
	}
	return Least;
}

void UGTPCrowdSubsystem::AskWalkway(int32 Edge)
{
	if (WalkHeights.size() != Graph.Edges.size())
	{
		WalkHeights.assign(Graph.Edges.size(), FWalkHeight());
	}
	FWalkHeight& Height = WalkHeights[static_cast<size_t>(Edge)];
	const double Now = GetWorld() ? GetWorld()->GetTimeSeconds() : 0.0;
	if (Height.bAsked || Now < Height.NextTry)
	{
		return;
	}
	// Known: once more only when it was seen from afar, where the town may not all be there, and the player is near now.
	if (Height.bWhole && (Height.MadeFrom < 5000.f || DistanceToWalkway(Edge) > 4000.f))
	{
		return;
	}
	Height.bAsked = true;
	AskedWalkways.push_back(Edge);
}

void UGTPCrowdSubsystem::LookAlongWalkways(double Seconds)
{
	if (!bWalkGround || (LookingAlong == INDEX_NONE && AskedWalkways.empty()))
	{
		return;
	}
	const double Started = FPlatformTime::Seconds();
	const GTPWalkGround::FSettings Rules;
	do
	{
		if (LookingAlong == INDEX_NONE)
		{
			size_t Nearest = 0;
			float Least = 1.e9f;
			for (size_t Index = 0; Index < AskedWalkways.size(); ++Index)
			{
				const float Away = DistanceToWalkway(AskedWalkways[Index]);
				if (Away < Least)
				{
					Least = Away;
					Nearest = Index;
				}
			}
			LookingAlong = AskedWalkways[Nearest];
			LookingFrom = Least;
			AskedWalkways[Nearest] = AskedWalkways.back();
			AskedWalkways.pop_back();
			WalkLooks.clear();
		}
		const float Length = Graph.Edges[static_cast<size_t>(LookingAlong)].Length;
		const int32 Looks = FMath::Clamp(FMath::CeilToInt(Length / Rules.Step), 1, Rules.Most - 1) + 1;
		LookAtWalkway(LookingAlong, Length * static_cast<float>(WalkLooks.size()) / static_cast<float>(Looks - 1));
		if (static_cast<int32>(WalkLooks.size()) >= Looks)
		{
			EndWalkway(LookingAlong);
			LookingAlong = INDEX_NONE;
		}
	}
	while ((LookingAlong != INDEX_NONE || !AskedWalkways.empty()) && FPlatformTime::Seconds() - Started < Seconds);
	if (bRunning)
	{
		MostWalkGround = FMath::Max(MostWalkGround, FPlatformTime::Seconds() - Started);
	}
}

void UGTPCrowdSubsystem::LookAtWalkway(int32 Edge, float Along)
{
	GTPWalkGround::FSample& Sample = WalkLooks.emplace_back();
	Sample.Along = Along;
	const UWorld* World = GetWorld();
	if (!World)
	{
		return;
	}
	GTPWalk::FPoint Where, Way;
	GTPWalk::SampleEdge(Graph.Edges[static_cast<size_t>(Edge)], Along, Where, Way);
	// Every surface of the town over and under the walkway, as for the lanes of the cars (AGTPTrafficNetwork::RoadHeight).
	const FCollisionObjectQueryParams Town(ECC_WorldStatic);
	FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPCrowdWalkway), false);
	for (int32 Met = 0; Met < 8; ++Met)
	{
		FHitResult Hit;
		if (!World->LineTraceSingleByObjectType(Hit, FVector(Where.X, Where.Y, 500.0), FVector(Where.X, Where.Y, -2000.0), Town, Params))
		{
			break;
		}
		Sample.Surfaces.push_back({static_cast<float>(Hit.ImpactPoint.Z), false});
		const UPrimitiveComponent* Component = Hit.GetComponent();
		if (!Component)
		{
			break;
		}
		Params.AddIgnoredComponent(Component);
	}
	GTPWalkGround::Merge(Sample.Surfaces);
	const FCollisionQueryParams Around(SCENE_QUERY_STAT(GTPCrowdWalkwayAround), false);
	const auto Look = [World, &Around, &Town](float X, float Y, float Top, float Bottom, float& OutHeight)
	{
		FHitResult Met;
		if (!World->LineTraceSingleByObjectType(Met, FVector(X, Y, Top), FVector(X, Y, Bottom), Town, Around))
		{
			return false;
		}
		OutHeight = static_cast<float>(Met.ImpactPoint.Z);
		return true;
	};
	for (size_t Index = 0; Index < Sample.Surfaces.size(); ++Index)
	{
		Sample.Surfaces[Index].bThing = GTPWalkGround::IsAsked(Sample.Surfaces, Index) && !GTPFirmGround::GoesOn(Where.X, Where.Y, Sample.Surfaces[Index].Height, Look);
	}
}

void UGTPCrowdSubsystem::EndWalkway(int32 Edge)
{
	FWalkHeight& Height = WalkHeights[static_cast<size_t>(Edge)];
	GTPWalkGround::FProfile Profile = GTPWalkGround::Work(WalkLooks);
	Height.bAsked = false;
	const bool bWhole = Profile.IsKnown() && Profile.Met * 10 >= static_cast<int32>(WalkLooks.size()) * 9;
	if (Profile.IsKnown() && (bWhole || Profile.Met >= Height.Profile.Met))
	{
		WalkwaysKnown += Height.Profile.IsKnown() ? 0 : 1;
		Height.Profile = MoveTemp(Profile);
		Height.MadeFrom = LookingFrom;
		Height.bWhole = bWhole;
	}
	else if (Height.bWhole)
	{
		// Seen worse than before: what is known stays, and is not asked again at every step.
		Height.MadeFrom = LookingFrom;
	}
	WalkwaysFailed += bWhole ? 0 : 1;
	// Not all there: again later, each time after a longer while.
	Height.NextTry = (GetWorld() ? GetWorld()->GetTimeSeconds() : 0.0) + (bWhole ? 0.0 : 5.0 * (1 << FMath::Min(Height.Tries, 4)));
	Height.Tries = bWhole ? 0 : Height.Tries + 1;
}

void UGTPCrowdSubsystem::LookThroughCamera()
{
	const APlayerCameraManager* Camera = UGameplayStatics::GetPlayerCameraManager(GetWorld(), 0);
	if (!Camera)
	{
		return;
	}
	const FVector Eye = Camera->GetCameraLocation();
	const FVector Look = Camera->GetCameraRotation().Vector().GetSafeNormal2D();
	// Moved elsewhere at once (a mission, a hospital): the street there is empty and is filled before he sees it.
	if (FVector2D::Distance(FVector2D(Eye), FVector2D(Sight.Eye.X, Sight.Eye.Y)) > 6000.0)
	{
		PutAnywhereUntil = GetWorld()->GetTimeSeconds() + 1.0;
	}
	Sight.Eye = GTPWalk::FPoint{static_cast<float>(Eye.X), static_cast<float>(Eye.Y)};
	EyeZ = static_cast<float>(Eye.Z);
	if (!Look.IsNearlyZero())
	{
		Sight.Look = GTPWalk::FPoint{static_cast<float>(Look.X), static_cast<float>(Look.Y)};
	}
	// A little wider than the picture: he turns his head.
	Sight.CosHalf = FMath::Cos(FMath::DegreesToRadians(FMath::Clamp(Camera->GetFOVAngle() * 0.5f + 12.f, 30.f, 85.f)));
	Sight.Far = AppearDistance;
	const APlayerController* Viewer = Camera->GetOwningPlayerController();
	int32 Width = 0, Height = 0;
	if (Viewer)
	{
		Viewer->GetViewportSize(Width, Height);
	}
	PixelsAtMetre = GTPPersonCost::PixelsAtOneMetre(Width > 0 ? static_cast<float>(Width) : 1920.f, Camera->GetFOVAngle());
	PictureCosHalf = FMath::Cos(FMath::DegreesToRadians(FMath::Clamp(Camera->GetFOVAngle() * 0.5f, 20.f, 75.f)));
}

bool UGTPCrowdSubsystem::IsSeen(const GTPWalk::FPoint& Where) const
{
	const UWorld* World = GetWorld();
	if (!World || !GTPWalk::IsLookedAt(Sight, Where))
	{
		return false;
	}
	// Hidden when the head is, seen from either shoulder: the corner of a wall hides half a person only.
	const FVector Eye(Sight.Eye.X, Sight.Eye.Y, EyeZ);
	const FVector Head(Where.X, Where.Y, PlayerGroundZ + 165.f);
	const FVector Aside = FVector(-(Head.Y - Eye.Y), Head.X - Eye.X, 0.0).GetSafeNormal() * 50.0;
	const FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPCrowdSight), true);
	const FCollisionObjectQueryParams Town(ECC_WorldStatic);
	FHitResult Hit;
	return !World->LineTraceSingleByObjectType(Hit, Eye, Head + Aside, Town, Params) || !World->LineTraceSingleByObjectType(Hit, Eye, Head - Aside, Town, Params);
}

bool UGTPCrowdSubsystem::PlaceAroundPlayer(GTPWalk::FWalker& Walker, GTPWalk::FRng& Rng, float Least)
{
	if (bRing)
	{
		const GTPWalk::FPoint Player{static_cast<float>(PlayerLocation.X), static_cast<float>(PlayerLocation.Y)};
		if (!Ring.Serves(Player, 200.f))
		{
			Ring.Cut(Graph, Player, MinSpawnDistance, MaxSpawnDistance);
		}
		int Tries = 0;
		std::function<bool(const GTPWalk::FPoint&)> bMayStand;
		if (bUnseen && bRunning && GetWorld() && GetWorld()->GetTimeSeconds() > PutAnywhereUntil)
		{
			bMayStand = [this, Player, Least](const GTPWalk::FPoint& Where) { return GTPWalk::Distance(Where, Player) >= Least && !IsSeen(Where); };
		}
		const bool bPut = Ring.Put(Graph, Player, PeopleThere, PlaceSpacing, 12, Rng, Settings, Walker, Tries, bMayStand);
		TriesNow += Tries;
		return bPut;
	}
	for (int32 Try = 0; Try < 60; ++Try)
	{
		++TriesNow;
		if (!GTPWalk::Place(Graph, Walker, Rng, Settings))
		{
			return false;
		}
		GTPWalk::FPoint P, D;
		GTPWalk::Locate(Graph, Walker, P, D);
		const float Distance = FVector::Dist2D(FVector(P.X, P.Y, 0.f), FVector(PlayerLocation.X, PlayerLocation.Y, 0.f));
		if (Distance >= FMath::Max(MinSpawnDistance, Least) && Distance <= MaxSpawnDistance)
		{
			return true;
		}
	}
	return false;
}

GTPWalk::FPoint UGTPCrowdSubsystem::Settle(FGTPCrowdWalkerFragment& Person)
{
	GTPWalk::FPoint Where, Heading;
	GTPWalk::Locate(Graph, Person.Walker, Where, Heading);
	Person.Aside = GTPStreetThings::FAside();
	Person.Errand = GTPErrand::FErrand();
	Person.Round = GTPRoundCar::FRound();
	Person.Pair.bTogether = false;
	Person.bNewHere = true;
	Person.bBagGone = Person.bPhoneGone = false;
	Person.Act = GTPNature::FAct();
	if (bLife)
	{
		Person.Walker.SpeedScale *= GTPErrand::PaceOf(GTPErrand::WaysOf(Person.Own));
	}
	Person.Location = FVector(Where.X, Where.Y, 0.f);
	bool bKnown = false;
	Person.GroundZ = GroundOf(Person, true, bKnown);
	Person.Yaw = FMath::RadiansToDegrees(FMath::Atan2(Heading.Y, Heading.X));
	return Where;
}

bool UGTPCrowdSubsystem::PutBack(FGTPCrowdWalkerFragment& Person, GTPWalk::FRng& Rng, float Least)
{
	// While the crowd is being made (bRunning still false) everybody is put at once, behind the loading screen.
	const double WorldNow = GetWorld() ? GetWorld()->GetTimeSeconds() : 0.0;
	if (bRing && bRunning && (PutNow >= PlaceMostPerFrame || WorldNow < NextPutting))
	{
		++WithoutRoomNow;
		return false;
	}
	const double Started = FPlatformTime::Seconds();
	const bool bPut = PlaceAroundPlayer(Person.Walker, Rng, Least);
	if (bPut)
	{
		const GTPWalk::FPoint Where = Settle(Person);
		Person.Stand = GTPRoadSide::FStand();
		++Person.Visits;
		++PeopleThere[Ring.PartOf(Graph, Person.Walker)];
		++PutNow;
		if (bRunning && WorldNow > PutAnywhereUntil && IsSeen(Where))
		{
			const float Away = GTPWalk::Distance(Where, Sight.Eye);
			NearestPutInSight = PutInSight > 0 ? FMath::Min(NearestPutInSight, Away) : Away;
			++PutInSight;
		}
	}
	else
	{
		++WithoutRoomNow;
		NextPutting = WorldNow + PlacePauseSeconds;
	}
	PuttingNow += FPlatformTime::Seconds() - Started;
	return bPut;
}

bool UGTPCrowdSubsystem::WalkWith(FGTPCrowdWalkerFragment& W, float Dt, double Now, TConstArrayView<GTPWalk::FCarBox> CarBoxes, GTPErrand::FMoved& Out)
{
	GTPPairs::FPair& Pair = W.Pair;
	if (!bPairs || Pair.Index < 0 || Pair.bLeads || static_cast<std::size_t>(Pair.Index) >= PairLeads.size())
	{
		return false;
	}
	const double Began = FPlatformTime::Seconds();
	ON_SCOPE_EXIT
	{
		if (PairFrame != GFrameCounter)
		{
			PairFrame = GFrameCounter;
			SlowestPairs = FMath::Max(SlowestPairs, PairSeconds);
			PairSeconds = 0.0;
		}
		PairSeconds += FPlatformTime::Seconds() - Began;
	};
	GTPPairs::FLead& Lead = PairLeads[static_cast<std::size_t>(Pair.Index)];
	const float Late = static_cast<float>(Now - Lead.When);
	if (!Lead.bFree || Late > 0.25f || W.Errand.IsOn() || W.Act.IsOn() || W.Round.IsOn() || W.Staggers > 0.f || !GTPPairs::IsFree(W.Walker))
	{
		PairsParted += Pair.bTogether ? 1 : 0;
		Pair.bTogether = false;
		return false;
	}
	const GTPWalk::FPoint At{static_cast<float>(W.Location.X), static_cast<float>(W.Location.Y)};
	const float Apart = GTPWalk::Distance(At, Lead.At);
	const bool bNear = Apart < PairRules.Near && W.Walker.Edge == Lead.Walker.Edge && W.Walker.bForward == Lead.Walker.bForward;
	if (!Pair.bTogether && !bNear && Now < Pair.NextTry)
	{
		return false;
	}
	PairThings.clear();
	if (bThings)
	{
		StreetScan.GetStore().Near(Lead.At.X, Lead.At.Y, 400.f, PairThings);
	}
	for (const GTPWalk::FCarBox& Car : CarBoxes)
	{
		if (GTPWalk::Distance(Car.Center, Lead.At) < Car.HalfLength + 400.f)
		{
			PairThings.push_back(GTPRoundCar::AsThing(Car, Settings));
		}
	}
	const GTPPairs::FIsTaken IsTaken = [this](const GTPWalk::FPoint& Where, float Gap)
	{
		return std::any_of(PairThings.begin(), PairThings.end(), [&Where, Gap](const GTPStreetThings::FThing& Thing) { return GTPStreetThings::Within(Thing, Where.X, Where.Y, Gap); });
	};
	if (!Pair.bTogether && bNear)
	{
		GTPPairs::Join(Pair, Graph, Lead, &At, IsTaken, PairRules);
		++PairsJoined;
	}
	else if (!Pair.bTogether)
	{
		// Put beside him where nobody sees it, neither him go nor him come; near the player he may have a body.
		Pair.NextTry = Now + 0.8 + 0.4 * static_cast<double>(W.Own);
		const bool bAnywhere = Now <= PutAnywhereUntil;
		if (!bAnywhere && (FVector::Dist2D(W.Location, PlayerLocation) < NearRadius + 500.f || IsSeen(At)))
		{
			return false;
		}
		GTPPairs::FPair Asked = Pair;
		GTPPairs::Join(Asked, Graph, Lead, nullptr, IsTaken, PairRules);
		const GTPWalk::FPoint Off = GTPPairs::OffsetAt(Asked.Angle, Asked.Heading, PairRules);
		const GTPWalk::FPoint Where{Lead.At.X + Off.X, Lead.At.Y + Off.Y};
		if (!bAnywhere && IsSeen(Where))
		{
			return false;
		}
		GTPPairs::Level(Graph, W.Walker, Asked, Lead, PairRules);
		Settle(W);
		W.Stand = GTPRoadSide::FStand();
		W.bNewHere = false;
		++W.Visits;
		W.Location = FVector(Where.X, Where.Y, 0.f);
		W.Yaw = Lead.Yaw;
		Pair = Asked;
		++PairsPut;
	}
	const GTPWalk::FPoint From{static_cast<float>(W.Location.X), static_cast<float>(W.Location.Y)};
	GTPPairs::FMoved Moved;
	if (!GTPPairs::Step(Pair, Graph, Lead, From, FMath::Clamp(Late, 0.f, 0.1f), Dt, IsTaken, PairRules, Moved))
	{
		++PairsParted;
		return false;
	}
	GTPPairs::Level(Graph, W.Walker, Pair, Lead, PairRules);
	GTPWalk::FPoint Place, Way;
	GTPWalk::Locate(Graph, W.Walker, Place, Way);
	W.Aside.X = W.Aside.ToX = Moved.At.X - Place.X;
	W.Aside.Y = W.Aside.ToY = Moved.At.Y - Place.Y;
	W.Aside.bFresh = false;
	W.Aside.bNoWay = false;
	// Held up by people in his way: the other one waits for him.
	Lead.Among = FMath::Min(1.f, W.Walker.Among);
	W.Walker.Among = FMath::Min(1.f, W.Walker.Among + Dt);
	Lead.Other = Moved.At;
	Lead.With = Now;
	Out.Way = Moved.Way;
	Out.Speed = Moved.Speed;
	return true;
}

void UGTPCrowdSubsystem::HoldPair(FGTPCrowdWalkerFragment& W)
{
	if (bPairs && W.Pair.bLeads && W.Pair.Index >= 0)
	{
		GTPPairs::FLead& Lead = PairLeads[static_cast<std::size_t>(W.Pair.Index)];
		W.Walker.Among = FMath::Min(W.Walker.Among, Lead.Among);
		Lead.Among = 1.f;
	}
}

void UGTPCrowdSubsystem::TellPair(const FGTPCrowdWalkerFragment& W, double Now)
{
	if (bPairs && W.Pair.bLeads && W.Pair.Index >= 0)
	{
		GTPPairs::FLead& Lead = PairLeads[static_cast<std::size_t>(W.Pair.Index)];
		Lead.Walker = W.Walker;
		Lead.At = GTPWalk::FPoint{static_cast<float>(W.Location.X), static_cast<float>(W.Location.Y)};
		Lead.Yaw = W.Yaw;
		Lead.Speed = W.Speed;
		Lead.bFree = GTPPairs::IsFree(W.Walker) && !W.Errand.IsOn() && !W.Act.IsOn() && !W.Round.IsOn() && W.Staggers <= 0.f;
		Lead.When = Now;
	}
}

bool UGTPCrowdSubsystem::IsWithSomebody(const FGTPCrowdWalkerFragment& W) const
{
	if (!bPairs || W.Pair.Index < 0 || !GetWorld())
	{
		return false;
	}
	return W.Pair.bLeads ? GetWorld()->GetTimeSeconds() - PairLeads[static_cast<std::size_t>(W.Pair.Index)].With < 0.25 : W.Pair.bTogether;
}

bool UGTPCrowdSubsystem::SpeaksWalking(const FGTPCrowdWalkerFragment& W, bool& bOutTalk) const
{
	const int32 Who = IsWithSomebody(W) ? GTPPairs::WhoSpeaks(W.Pair.Index, GetWorld()->GetTimeSeconds()) : INDEX_NONE;
	bOutTalk = Who != INDEX_NONE;
	return bOutTalk && Who == (W.Pair.bLeads ? 0 : 1);
}

void UGTPCrowdSubsystem::SayPairs()
{
	int32 Pairs = 0, Near = 0;
	const double Now = GetWorld() ? GetWorld()->GetTimeSeconds() : 0.0;
	double ApartSum = 0.0;
	for (const GTPPairs::FLead& Lead : PairLeads)
	{
		if (Lead.With > 0.0 && Now - Lead.With < 0.25)
		{
			++Pairs;
			ApartSum += GTPWalk::Distance(Lead.At, Lead.Other);
			Near += FMath::Square(Lead.At.X - PlayerLocation.X) + FMath::Square(Lead.At.Y - PlayerLocation.Y) < FMath::Square(3000.0) ? 1 : 0;
		}
	}
	GTP_TRACE(LogGTPCrowd, TEXT("crowd: pairs: %s; %d pairs walk together now, %d of them within 30 m of the player, %.0f cm from each other on average; since the start %d joined as they met, %d put together out of sight, %d parted; %.3f ms in a frame at most"),
		bPairs ? TEXT("on") : TEXT("off (CrowdPairs=0)"), Pairs, Near, Pairs > 0 ? ApartSum / Pairs : 0.0, PairsJoined, PairsPut, PairsParted, SlowestPairs * 1000.0);
	SlowestPairs = 0.0;
}

void UGTPCrowdSubsystem::StartPutting()
{
	std::fill(PeopleCounted.begin(), PeopleCounted.end(), 0);
	PutNow = 0;
	TriesNow = 0;
	WithoutRoomNow = 0;
	PuttingNow = 0.0;
}

void UGTPCrowdSubsystem::CountPerson(const GTPWalk::FWalker& Walker)
{
	if (Graph.IsValidEdge(Walker.Edge))
	{
		++PeopleCounted[Ring.PartOf(Graph, Walker)];
	}
}

void UGTPCrowdSubsystem::EndPutting(double Seconds)
{
	PeopleThere.swap(PeopleCounted);
	++FramesSince;
	PutSince += PutNow;
	TriesSince += TriesNow;
	MostTriesInFrame = FMath::Max(MostTriesInFrame, TriesNow);
	PuttingSince += PuttingNow;
	MostPuttingInFrame = FMath::Max(MostPuttingInFrame, PuttingNow);
	MovingSince += Seconds;
	MostMovingInFrame = FMath::Max(MostMovingInFrame, Seconds);
	const double LogNow = FPlatformTime::Seconds();
	if (LogNow - LastPuttingLog < 10.0)
	{
		return;
	}
	LastPuttingLog = LogNow;
	UE_LOG(LogGTPCrowd, Log, TEXT("crowd: put back: %s; %d people in %d frames, %.1f tries a frame (most %d), %.3f ms a frame (most %.2f); all the walking %.3f ms a frame (most %.2f); %.0f m of walkway in %d pieces within %.0f to %.0f m of the player (%.0f %.0f), %d people further than %.0f m left walking where they are"),
		bRing ? TEXT("on the walkways around the player") : TEXT("drawn in the whole city (-CrowdRing=0)"), PutSince, FramesSince,
		static_cast<double>(TriesSince) / FramesSince, MostTriesInFrame, PuttingSince / FramesSince * 1000.0, MostPuttingInFrame * 1000.0,
		MovingSince / FramesSince * 1000.0, MostMovingInFrame * 1000.0, Ring.GetLength() / 100.f, static_cast<int32>(Ring.Num()),
		MinSpawnDistance / 100.f, MaxSpawnDistance / 100.f, PlayerLocation.X, PlayerLocation.Y, WithoutRoomNow, RecycleDistance / 100.f);
	GTP_TRACE(LogGTPCrowd, TEXT("crowd: appeared before the player's eyes within %.0f m: %d, the nearest at %.0f m"), AppearDistance / 100.f, PutInSight, NearestPutInSight / 100.f);
	PutInSight = 0;
	NearestPutInSight = 0.f;
	PutSince = 0;
	FramesSince = 0;
	TriesSince = 0;
	MostTriesInFrame = 0;
	PuttingSince = 0.0;
	MostPuttingInFrame = 0.0;
	MovingSince = 0.0;
	MostMovingInFrame = 0.0;
}

void UGTPCrowdSubsystem::MakeFarPlain(UInstancedStaticMeshComponent* Made) const
{
	if (bFarPlain)
	{
		// The material moves these people: a distance field knows the pose of the mesh alone, arms out, and all of them
		// were written into its scene again at each frame. The full characters near the player are not in it either.
		Made->bAffectDistanceFieldLighting = false;
		Made->bAffectDynamicIndirectLighting = false;
	}
}

UInstancedStaticMeshComponent* UGTPCrowdSubsystem::MakeInstances(const FString& Name, UStaticMesh* Mesh, bool bWoman, int32 Wardrobe)
{
	UInstancedStaticMeshComponent* Made = NewObject<UInstancedStaticMeshComponent>(InstanceActor, FName(*Name));
	Made->SetStaticMesh(Mesh);
	Made->SetMobility(EComponentMobility::Movable);
	Made->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	Made->SetCastShadow(true);
	Made->bCastContactShadow = false;
	if (bFarPeople)
	{
		// The five numbers the material reads (GTPFarPeople::FPlayback), allocated before the first instance.
		Made->NumCustomDataFloats = bWinter ? GTPWinterClothes::CustomFloats : GTPFarPeople::CustomFloats;
		if (bWinter)
		{
			for (int32 Slot = 0; Slot < Made->GetNumMaterials(); ++Slot)
			{
				Made->SetMaterial(Slot, bWoman ? WinterWoman : WinterMan);
			}
		}
		// The body is moved by the material: ray tracing would keep the pose of the mesh, arms out, and pay for it.
		Made->bVisibleInRayTracing = false;
		if (bColours)
		{
			// The engine draws one number for each instance from this seed, in their order, and the material takes all his
			// colours from it: known here, they are given to his near body too (Spawn, GiveColours).
			Made->InstancingRandomSeed = GTPCrowdLocal::ColourSeed + (bWoman ? 1 : 0) + 100 * Wardrobe;
			GTPPersonColours::FRange Range = GTPPersonColours::InWardrobe(GTPPersonColours::RangeOf(bWoman, bLightClothes, bFewPinks), Wardrobe);
			if (bWinter)
			{
				// Only the shoes still go by this.
				Range.Darkest = GTPWinterClothes::ShoesDarkest;
				Range.Lightest = GTPWinterClothes::ShoesLightest;
			}
			for (int32 Slot = 0; Slot < Made->GetNumMaterials(); ++Slot)
			{
				if (UMaterialInstanceDynamic* Lighter = Made->CreateDynamicMaterialInstance(Slot, Made->GetMaterial(Slot)))
				{
					Lighter->SetScalarParameterValue(TEXT("ClothingHueShift"), Range.HueShift);
					Lighter->SetScalarParameterValue(TEXT("ClothingLightnessMin"), Range.Darkest);
					Lighter->SetScalarParameterValue(TEXT("ClothingLightnessMax"), Range.Lightest);
				}
			}
		}
	}
	if (bFarPeople)
	{
		MakeFarPlain(Made);
	}
	if (InstanceActor->GetRootComponent())
	{
		Made->SetupAttachment(InstanceActor->GetRootComponent());
	}
	else
	{
		InstanceActor->SetRootComponent(Made);
	}
	Made->RegisterComponent();
	return Made;
}

bool UGTPCrowdSubsystem::FindWinterClothes(const UStaticMesh* ManMesh, const UStaticMesh* WomanMesh)
{
	WinterMan = Cast<UMaterialInterface>(FarManClothes.TryLoad());
	WinterWoman = Cast<UMaterialInterface>(FarWomanClothes.TryLoad());
	// One material each: with more, a copy of the first would be put on the others too.
	bool bOneEach = true;
	for (const UStaticMesh* Mesh : {ManMesh, WomanMesh})
	{
		for (const FStaticMaterial& Surface : Mesh->GetStaticMaterials())
		{
			bOneEach = bOneEach && Surface.MaterialInterface == Mesh->GetMaterial(0);
		}
	}
	if (!WinterMan || !WinterWoman || !bOneEach)
	{
		UE_LOG(LogGTPCrowd, Warning, TEXT("crowd: winter clothes: OFF, %s %s, %s %s, %s: tools/pedestrians/make_far_clothes.py makes them"),
			*FarManClothes.GetAssetName(), WinterMan ? TEXT("found") : TEXT("MISSING"), *FarWomanClothes.GetAssetName(), WinterWoman ? TEXT("found") : TEXT("MISSING"),
			bOneEach ? TEXT("one material a mesh") : TEXT("SEVERAL materials a mesh"));
		return false;
	}
	return true;
}

void UGTPCrowdSubsystem::SayClothesParameters(const UStaticMesh* Mesh) const
{
	// What else the far material could be told, for the next step: its numbers and their values, once.
	const UMaterialInterface* Material = Mesh ? Mesh->GetMaterial(0) : nullptr;
	if (!Material)
	{
		return;
	}
	TArray<FMaterialParameterInfo> Infos;
	TArray<FGuid> Ids;
	Material->GetAllScalarParameterInfo(Infos, Ids);
	FString Names;
	for (const FMaterialParameterInfo& Info : Infos)
	{
		float Value = 0.f;
		if (Material->GetScalarParameterValue(FHashedMaterialParameterInfo(Info), Value))
		{
			Names += FString::Printf(TEXT(" %s=%.3g"), *Info.Name.ToString(), Value);
		}
	}
	GTP_TRACE(LogGTPCrowd, TEXT("crowd: clothes: %s; the far material %s takes%s"),
		bWinter ? TEXT("winter coats and trousers") : bWardrobes ? TEXT("four wardrobes") : TEXT("one wardrobe (-CrowdWardrobes=0)"), *Material->GetName(), *Names);
}

void UGTPCrowdSubsystem::Spawn(UWorld& InWorld)
{
	if (const APawn* Pawn = UGameplayStatics::GetPlayerPawn(&InWorld, 0))
	{
		PlayerLocation = Pawn->GetActorLocation();
		PlayerGroundZ = GTPFirmGround::StreetUnder(static_cast<float>(PlayerLocation.Z), Pawn->IsA<AGTPVehicle>());
	}
	UMassEntitySubsystem* Mass = InWorld.GetSubsystem<UMassEntitySubsystem>();
	if (!Mass)
	{
		UE_LOG(LogGTPCrowd, Warning, TEXT("crowd: off, no Mass entity subsystem"));
		return;
	}
	FMassEntityManager& EntityManager = Mass->GetMutableEntityManager();

	// Distant people: a dressed man and a dressed woman who walk, else one still stand-in, else a capsule.
	InstanceActor = InWorld.SpawnActor<AActor>(FVector::ZeroVector, FRotator::ZeroRotator);
	BaseScale = FVector(1.f);
	FString FarMode;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdFar="), FarMode);
	const bool bStillAsked = FarMode.Equals(TEXT("still"), ESearchCase::IgnoreCase);
	UStaticMesh* ManMesh = bStillAsked ? nullptr : Cast<UStaticMesh>(FarManMesh.TryLoad());
	UStaticMesh* WomanMesh = bStillAsked ? nullptr : Cast<UStaticMesh>(FarWomanMesh.TryLoad());
	bFarPeople = ManMesh && WomanMesh && FarIdleFrames > 0 && FarWalkFrames > 0 && FarFrameRate > 0.f;
	int32 Redraw = 0, Plain = 1, OnlyWhatShows = 1;
	GTPCrowdSwitch::Read(TEXT("CrowdRedraw"), Redraw);
	GTPCrowdSwitch::Read(TEXT("CrowdFarPlain"), Plain);
	GTPCrowdSwitch::Read(TEXT("CrowdFarSend"), OnlyWhatShows);
	bFarRedraw = Redraw != 0;
	bFarPlain = Plain != 0;
	FarSending.bOnlyWhatShows = OnlyWhatShows != 0;
	bWinter = bWinter && bFarPeople && FindWinterClothes(ManMesh, WomanMesh);
	bWardrobes = bWardrobes && !bWinter;
	if (bFarPeople)
	{
		for (int32 Wardrobe = 0; Wardrobe < (bWardrobes ? static_cast<int32>(GTPPersonColours::NumWardrobes) : 1); ++Wardrobe)
		{
			FarInstances.Add(MakeInstances(FString::Printf(TEXT("CrowdInstances%d"), Wardrobe), ManMesh, false, Wardrobe));
			FarInstances.Add(MakeInstances(FString::Printf(TEXT("CrowdWomenInstances%d"), Wardrobe), WomanMesh, true, Wardrobe));
		}
		SayClothesParameters(ManMesh);
		UE_LOG(LogGTPCrowd, Log, TEXT("crowd: distant people: dressed, standing or walking (%s, %s)%s"), *ManMesh->GetName(), *WomanMesh->GetName(),
			bFarRedraw ? TEXT(", made again whole for the renderer at each frame (CrowdRedraw=1)") : TEXT(""));
	}
	else
	{
		UE_LOG(LogGTPCrowd, Log, TEXT("crowd: distant people: one still stand-in for everybody (%s)"), bStillAsked
			? TEXT("-CrowdFar=still")
			: *FString::Printf(TEXT("%s %s, %s %s: tools/pedestrians/far_people_files.txt"), *FarManMesh.GetAssetName(), ManMesh ? TEXT("found") : TEXT("MISSING"),
				*FarWomanMesh.GetAssetName(), WomanMesh ? TEXT("found") : TEXT("MISSING")));
		UStaticMesh* StandIn = Cast<UStaticMesh>(CrowdMesh.TryLoad());
		if (!StandIn)
		{
			// The engine cylinder is 100 cm wide and 100 cm high: a person is 60 cm wide and 170 cm tall.
			StandIn = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Cylinder.Cylinder"));
			BaseScale = FVector(0.6f, 0.6f, 1.7f);
			UE_LOG(LogGTPCrowd, Log, TEXT("crowd: no %s, drawing capsule stand-ins"), *CrowdMesh.ToString());
		}
		FarInstances.Add(MakeInstances(TEXT("CrowdInstances"), StandIn, false, 0));
	}

	TArray<const UScriptStruct*> Composition{
		FGTPCrowdWalkerFragment::StaticStruct(), FGTPCrowdLookFragment::StaticStruct(), FGTPCrowdTag::StaticStruct()};
#if WITH_GTP_MASSTRAFFIC
	// With MassTraffic cars in the map, a person also carries what Epic's "Traffic Obstacle" trait
	// gives (UMassTrafficObstacleTrait: transform, velocity, radius), so that the cars can brake for
	// them. The tag FMassTrafficObstacleTag itself is worn on a crossing only (UGTPCrowdMoveProcessor).
	const bool bTrafficObstacles = AGTPTrafficNetwork::IsMassTrafficWanted(&InWorld);
	if (bTrafficObstacles)
	{
		Composition.Append({FTransformFragment::StaticStruct(), FMassVelocityFragment::StaticStruct(), FAgentRadiusFragment::StaticStruct()});
	}
#endif
	Archetype = EntityManager.CreateArchetype(Composition);
	float ObstacleRadius = GTPCrowdLocal::TrafficObstacleRadius;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdObstacleRadius="), ObstacleRadius);
	ObstacleRadius = FMath::Max(ObstacleRadius, 0.f);
	GTPWalk::FRng Rng(987654321u);
	int32 Placed = 0;
	// The numbers the engine will draw for the instances of the two far meshes (FInstanceDataHelpers::GenerateInstanceRandomIDs).
	TArray<FRandomStream> Drawn;
	TArray<GTPPersonColours::FKeeper> Keeper;
	for (int32 Body = 0; Body < FMath::Max(2, FarInstances.Num()); ++Body)
	{
		const UInstancedStaticMeshComponent* Far = FarInstances.IsValidIndex(Body) ? FarInstances[Body].Get() : nullptr;
		Drawn.Emplace(Far ? Far->InstancingRandomSeed : Body + 1);
		Keeper.Emplace(GTPPersonColours::InWardrobe(GTPPersonColours::RangeOf(Body % 2 == 1, bLightClothes, bFewPinks), Body / 2));
	}
	bBuilds = bBuilds && bFarPeople && bUnseen;
	if (bBuilds)
	{
		FindBuilds();
	}
	bSameHair = bSameHair && bHair && bColours && bFarPeople && bUnseen && FindSameHair();
	int32 PeopleOf[GTPBodyKinds::NumBuilds] = {0, 0, 0};
	const FVector Nowhere(0.f, 0.f, -100000.f);
	FRandomStream Kept(GTPCrowdLocal::ColourSeed + 7);
	LooksPassedOver = 0;
	int32 CoatsWorn[3] = {0, 0, 0};
	PairLeads.assign(static_cast<std::size_t>(CrowdCount / 8 + 1), GTPPairs::FLead());
	for (int32 Index = 0; Index < CrowdCount; ++Index)
	{
		const FMassEntityHandle Entity = EntityManager.CreateEntity(Archetype);
		FGTPCrowdWalkerFragment& WalkFrag = EntityManager.GetFragmentDataChecked<FGTPCrowdWalkerFragment>(Entity);
		FGTPCrowdLookFragment& Look = EntityManager.GetFragmentDataChecked<FGTPCrowdLookFragment>(Entity);
		// Spread evenly over the crowd, no two neighbours alike.
		WalkFrag.Own = FMath::Frac(0.31f + 0.6180340f * static_cast<float>(Index));
		WalkFrag.Pair.Index = bPairs ? GTPPairs::PairOf(Index) : -1;
		WalkFrag.Pair.bLeads = GTPPairs::LeadsPair(Index);
		if (PutBack(WalkFrag, Rng))
		{
			++Placed;
		}
		Look.Scale = Rng.Range(1.f - HeightSpread, 1.f + HeightSpread);
		Look.Size = bSameSize ? GTPBodyKinds::SizeOf(static_cast<uint32>(Index), Look.Scale) : GTPBodyKinds::FSize{Look.Scale, Look.Scale, Look.Scale};
		// A man or a woman, by a rule of their own: the draws of the walkers stay what they were.
		Look.FarBody = static_cast<uint8>(bFarPeople && GTPFarPeople::FirstPhase(Index * 7 + 3) < 0.5f ? 1 : 0);
		Look.Build = bBuilds ? GTPBodyKinds::BuildOf(static_cast<uint32>(Index), bBuildThere[Look.FarBody][1], bBuildThere[Look.FarBody][2]) : GTPBodyKinds::EBuild::Normal;
		++PeopleOf[static_cast<int32>(Look.Build)];
		// His clothes by another: neighbours of the crowd are not dressed alike.
		Look.Wardrobe = static_cast<uint8>(bFarPeople && bWardrobes ? GTPPersonColours::WardrobeOf(FMath::Frac(0.17f + 0.7548777f * static_cast<float>(Index))) : 0);
		Look.Outfit = GTPWinterClothes::OutfitOf(static_cast<uint32>(Index), Look.FarBody == 1, bLessBlack);
		++CoatsWorn[static_cast<int32>(GTPWinterClothes::Tops[Look.Outfit.TopIs].Kind)];
		const int32 Worn = Look.FarBody + 2 * Look.Wardrobe;
		UInstancedStaticMeshComponent* Far = GetInstances(Look.FarBody, Look.Wardrobe);
		Look.Colours = Drawn[Worn].GetFraction();
		// The numbers come in the order of the instances: to pass one over, an instance nobody uses takes it, with no size.
		for (int32 Try = 0; bFarPeople && bFewPinks && !bWinter && Try < 12 && Kept.GetFraction() >= Keeper[Worn].KeptOf(Look.Colours); ++Try)
		{
			Far->AddInstance(FTransform(FRotator::ZeroRotator, PlayerLocation, FVector::ZeroVector), false);
			Look.Colours = Drawn[Worn].GetFraction();
			++LooksPassedOver;
		}
		Look.InstanceIndex = Far->AddInstance(FTransform(FRotator::ZeroRotator, Nowhere, BaseScale * Look.Scale), false);
		if (bSameHair)
		{
			Look.HairShade = static_cast<uint8>(GTPCrowdHair::ShadeOf(Look.Colours));
			WearFarHair(Look, DrawHair(Look.FarBody, GTPCrowdHair::DrawnBy(static_cast<uint32>(Index))));
		}
		if (FAgentRadiusFragment* Radius = EntityManager.GetFragmentDataPtr<FAgentRadiusFragment>(Entity))
		{
			Radius->Radius = ObstacleRadius;
		}
		Entities.Add(Entity);
	}
	if (bWinter)
	{
		GTP_TRACE(LogGTPCrowd, TEXT("crowd: winter clothes: on, coats dark %d, neutral %d, vivid %d, on two far meshes (-CrowdWinter=0: as before)"), CoatsWorn[0], CoatsWorn[1], CoatsWorn[2]);
	}
	GTP_TRACE(LogGTPCrowd, TEXT("crowd: builds: %s; people normal %d, strong %d, thin %d"), bBuilds ? TEXT("on (-CrowdBuilds=0: one body for all)") : TEXT("off"), PeopleOf[0], PeopleOf[1], PeopleOf[2]);
	SetupNearActors(InWorld);
	// Behind the loading screen: the ground of the walkways around the player, before anybody walks.
	LookAlongWalkways(0.2);
	bRunning = true;
	UE_LOG(LogGTPCrowd, Log, TEXT("crowd: %d people (%d placed) on %d walkway edges"), CrowdCount, Placed, static_cast<int32>(Graph.Edges.size()));
#if WITH_GTP_MASSTRAFFIC
	UE_LOG(LogGTPCrowd, Log, TEXT("crowd: %s, radius %.0f cm (-CrowdObstacleRadius=<cm>)"), bTrafficObstacles
		? TEXT("traffic obstacles on crossings (MassTraffic cars brake for people crossing)")
		: TEXT("no traffic obstacles (no MassTraffic cars in this map)"), ObstacleRadius);
#endif
}

void UGTPCrowdSubsystem::Tick(float DeltaTime)
{
	Super::Tick(DeltaTime);
	if (!bRunning)
	{
		return;
	}
	if (const APawn* Pawn = UGameplayStatics::GetPlayerPawn(GetWorld(), 0))
	{
		PlayerLocation = Pawn->GetActorLocation();
		PlayerGroundZ = GTPFirmGround::StreetUnder(static_cast<float>(PlayerLocation.Z), Pawn->IsA<AGTPVehicle>());
	}
	LookThroughCamera();
	LookAlongWalkways(0.0003);
	if (bPassBy)
	{
		SendThrough(DeltaTime);
	}
	if (bThings && GetWorld())
	{
		StreetScan.Update(*GetWorld(), PlayerLocation, PlayerGroundZ);
	}
	if (bNature)
	{
		StepNatures(DeltaTime);
		LookForGun(DeltaTime);
	}
	if (bHairLooked && !bHairOffLamps && !bLampsOnHair && GetWorld() && GetWorld()->GetTimeSeconds() >= NextSunLook)
	{
		KeepLampsOffHair();
	}
	UpdateNear(DeltaTime);
	SinceFlow += DeltaTime;
	if (bFlow && SinceFlow >= 0.1f)
	{
		LetPass(FMath::Min(SinceFlow, 0.5f));
		SinceFlow = 0.f;
	}
	SinceErrands += DeltaTime;
	if (bLife && SinceErrands >= (NewLeft > 0 ? 0.05f : 0.2f))
	{
		GiveErrands(FMath::Min(SinceErrands, 1.f));
		SinceErrands = 0.f;
	}
	NextCarLook -= DeltaTime;
	if ((bCrossingWait || bAvoidCars || bDodgeCars) && NextCarLook <= 0.f)
	{
		NextCarLook = 0.25f;
		LookAtCars();
	}
	NextPanicSpread -= DeltaTime;
	if (NextPanicSpread <= 0.f)
	{
		NextPanicSpread = 0.2f;
		SpreadPanic();
	}
	for (UInstancedStaticMeshComponent* Far : FarInstances)
	{
		if (Far && bFarRedraw)
		{
			Far->MarkRenderStateDirty();
		}
	}
}

void UGTPCrowdSubsystem::SendThrough(float DeltaTime)
{
	const UWorld* World = GetWorld();
	if (!World || Entities.IsEmpty() || DeltaTime <= 0.f)
	{
		return;
	}
	const double Started = FPlatformTime::Seconds();
	const double Now = World->GetTimeSeconds();
	const GTPWalk::FPoint Player{static_cast<float>(PlayerLocation.X), static_cast<float>(PlayerLocation.Y)};
	const auto PlaceOf = [](const FGTPCrowdWalkerFragment& W) { return GTPWalk::FPoint{static_cast<float>(W.Location.X), static_cast<float>(W.Location.Y)}; };
	if (Watch.Num() != static_cast<std::size_t>(Entities.Num()))
	{
		Watch.Resize(static_cast<std::size_t>(Entities.Num()));
		NextSending = Now + 3.0; // everybody is looked at first
	}
	// A few of them a frame, each one about twice a second; all of them at once when he has just come.
	const bool bJustCome = Now <= PutAnywhereUntil;
	for (int32 Each = 0; Each < (bJustCome ? 20 : 8); ++Each)
	{
		const std::size_t Who = Watch.Next();
		const FGTPCrowdWalkerFragment* W = WalkerOf(static_cast<int32>(Who));
		if (W && W->Walker.Edge >= 0)
		{
			const GTPWalk::FPoint At = PlaceOf(*W);
			const float Away = GTPWalk::Distance(At, Player);
			const float Before = (At.X - Sight.Eye.X) * Sight.Look.X + (At.Y - Sight.Eye.Y) * Sight.Look.Y;
			const bool bInPicture = Before > PictureCosHalf * GTPWalk::Distance(At, Sight.Eye);
			Watch.Saw(Who, IsSeen(At), Away < PassBy.Within && bInPicture, Away < PassBy.Close, Now);
		}
	}
	const int32 SeenNow = Watch.CountNear();
	SeenLeast = SeenFrames > 0 ? FMath::Min(SeenLeast, SeenNow) : SeenNow;
	SeenSum += SeenNow;
	++SeenFrames;
	CloseMost = FMath::Max(CloseMost, static_cast<int32>(Watch.CountClose()));
	const APawn* Pawn = UGameplayStatics::GetPlayerPawn(World, 0);
	const float PlayerSpeed = Pawn ? static_cast<float>(Pawn->GetVelocity().Size2D()) : 0.f;
	const GTPPassBy::FSettings Rules = GTPPassBy::AtSpeed(PassBy, bJustCome ? 0.f : PlayerSpeed);
	// He has just come: once the crowd is put back around him, the street is filled before he sees it, one a frame.
	if ((bJustCome ? Now >= PutAnywhereUntil - 0.6 : Now >= NextSending) && PlayerSpeed < PassBy.TooFast)
	{
		NextSending = Now + static_cast<double>(Rules.Every);
		const GTPWalk::FPoint Place = GTPPassBy::PlaceLookedAt(Player, Sight.Look, PlayerSpeed, Rules);
		const GTPWalk::FSight Picture{Sight.Eye, Sight.Look, PictureCosHalf, FMath::Max(PassBy.Within, GTPWalk::Distance(Place, Player))};
		if (GTPWalk::Distance(Place, PlaceAsked) > 400.f)
		{
			PlaceAsked = Place;
			WaysThere.Look(Graph, GTPPassBy::PlaceSeen(Graph, Picture, Place, 1000.f, PassBy.Looks, [this](const GTPWalk::FPoint& Where) { return IsSeen(Where); }), Rules.Longest);
		}
		// The furthest of those nobody has seen for a while, who are at nothing and do not run from anything.
		int32 Taken = INDEX_NONE;
		float Furthest = PassBy.TakenFrom;
		for (int32 Index = 0; Index < Entities.Num(); ++Index)
		{
			const std::size_t Who = static_cast<std::size_t>(Index);
			const FGTPCrowdWalkerFragment* W = WalkerOf(Index);
			if (!W || W->Walker.Edge < 0)
			{
				continue;
			}
			if (Watch.IsOnHisWay(Who, Now, Rules) && WaysThere.WayFrom(Graph, W->Walker) > Rules.Longest)
			{
				Watch.GiveUp(Who);
			}
			const float Away = GTPWalk::Distance(PlaceOf(*W), Player);
			if (Away <= Furthest || !Watch.MayTake(Who, Now, Rules, bJustCome) || W->Errand.IsOn() || W->Walker.FleeTimeLeft > 0.f || W->Walker.Pause > 0.f
				|| W->Walker.Down > 0.f || W->HasPlaceAtKerb() || W->Pair.bTogether)
			{
				continue;
			}
			const FGTPCrowdLookFragment* Look = LookOf(Index);
			if (Look && !Look->bNear)
			{
				Furthest = Away;
				Taken = Index;
			}
		}
		if (!bJustCome && Watch.IsFull(Rules))
		{
			MakeRoom(Now, Rules);
		}
		if (!WaysThere.IsEmpty() && Watch.IsShort(Now, Rules))
		{
			FGTPCrowdWalkerFragment* W = Taken != INDEX_NONE ? WalkerOf(Taken) : nullptr;
			const auto MayStand = [this, &PlaceOf, &Player, &Picture, bJustCome](const GTPWalk::FPoint& Where)
			{
				for (int32 Index = 0; Index < Entities.Num(); ++Index)
				{
					const FGTPCrowdWalkerFragment* Other = WalkerOf(Index);
					if (Other && GTPWalk::Distance(PlaceOf(*Other), Where) < 150.f)
					{
						return false;
					}
				}
				return bJustCome ? GTPWalk::Distance(Where, Player) < PassBy.Within && GTPWalk::IsLookedAt(Picture, Where) && IsSeen(Where) : !IsSeen(Where);
			};
			if (!W || (!bJustCome && IsSeen(PlaceOf(*W))))
			{
				++NobodyToSend;
			}
			else if (WaysThere.Put(Graph, Player, bJustCome ? PassBy.AtOnceFrom : MinSpawnDistance, Rules, PassByRng, Settings, MayStand, W->Walker))
			{
				Settle(*W);
				if (bJustCome)
				{
					Watch.PutNear(static_cast<std::size_t>(Taken), Now);
					++PutAtOnce;
				}
				else
				{
					W->bNewHere = false; // he walks there, he is not put before a window
					Watch.Sent(static_cast<std::size_t>(Taken), Now);
					++SentThrough;
				}
			}
			else
			{
				++NoPlaceToSend;
			}
		}
	}
	const double Took = FPlatformTime::Seconds() - Started;
	SendingSeconds += Took;
	SlowestSending = FMath::Max(SlowestSending, Took);
	if (Now - LastSendingLog < 10.0)
	{
		return;
	}
	LastSendingLog = Now;
	GTP_TRACE(LogGTPCrowd, TEXT("crowd: street: %.1f people seen in the picture within %.0f m (least %d, %d wanted), %d on their way; within %.0f m %d at most, %d put elsewhere to leave room; %d put there as he came, %d sent through it, %d times nobody to send, %d times no place out of sight; %.3f ms a frame (most %.2f)"),
		static_cast<double>(SeenSum) / FMath::Max(1, SeenFrames), PassBy.Within / 100.f, SeenLeast, Rules.Wanted, Watch.CountOnTheirWay(Now, Rules),
		PassBy.Close / 100.f, CloseMost, SentElsewhere, PutAtOnce, SentThrough, NobodyToSend, NoPlaceToSend, SendingSeconds / FMath::Max(1, SeenFrames) * 1000.0, SlowestSending * 1000.0);
	SeenSum = 0;
	SeenFrames = 0;
	SentThrough = 0;
	CloseMost = 0;
	SentElsewhere = 0;
	PutAtOnce = 0;
	NobodyToSend = 0;
	NoPlaceToSend = 0;
	SendingSeconds = 0.0;
	SlowestSending = 0.0;
}

void UGTPCrowdSubsystem::MakeRoom(double Now, const GTPPassBy::FSettings& Rules)
{
	// The nearest of those nobody has seen for a while: he is the next to come round the corner. Nobody who is at something,
	// runs, lies or waits at a kerb, and nobody nearer than people are put back.
	int32 Next = INDEX_NONE;
	float Nearest = Rules.ComingFrom;
	for (int32 Index = 0; Index < Entities.Num(); ++Index)
	{
		const FGTPCrowdWalkerFragment* W = WalkerOf(Index);
		if (!W || W->Walker.Edge < 0 || !Watch.MayGoElsewhere(static_cast<std::size_t>(Index), Now, Rules) || W->Errand.IsOn() || W->Walker.FleeTimeLeft > 0.f
			|| W->Walker.Pause > 0.f || W->Walker.Down > 0.f || W->HasPlaceAtKerb())
		{
			continue;
		}
		const float Away = static_cast<float>(FVector::Dist2D(W->Location, PlayerLocation));
		if (Away >= MinSpawnDistance && Away < Nearest)
		{
			Nearest = Away;
			Next = Index;
		}
	}
	FGTPCrowdWalkerFragment* W = Next != INDEX_NONE ? WalkerOf(Next) : nullptr;
	// The watch looks at each of them twice a second only: once more before he goes.
	if (W && !IsSeen(GTPWalk::FPoint{static_cast<float>(W->Location.X), static_cast<float>(W->Location.Y)}) && PutBack(*W, PassByRng, Rules.FurtherOff))
	{
		Watch.Forget(static_cast<std::size_t>(Next));
		++SentElsewhere;
	}
}

void UGTPCrowdSubsystem::LetPass(float Seconds)
{
	const GTPWalkFlow::FSettings Flow;
	FlowPeople.assign(static_cast<std::size_t>(Entities.Num()), GTPWalkFlow::FPerson());
	TArray<GTPWalk::FWalker*, TInlineAllocator<512>> Who;
	Who.SetNumZeroed(Entities.Num());
	for (int32 Index = 0; Index < Entities.Num(); ++Index)
	{
		FGTPCrowdWalkerFragment* W = WalkerOf(Index);
		if (!W || W->Walker.Edge < 0)
		{
			continue;
		}
		Who[Index] = &W->Walker;
		GTPWalkFlow::FPerson& P = FlowPeople[static_cast<std::size_t>(Index)];
		const float Heading = FMath::DegreesToRadians(W->Yaw);
		P.At = GTPWalk::FPoint{static_cast<float>(W->Location.X), static_cast<float>(W->Location.Y)};
		P.Way = GTPWalk::FPoint{FMath::Cos(Heading), FMath::Sin(Heading)};
		P.Pace = Settings.WalkSpeed * W->Walker.SpeedScale;
		P.bWalks = W->Speed > 20.f && W->Walker.FleeTimeLeft <= 0.f && W->Walker.DodgeTimeLeft <= 0.f && W->Walker.Pause <= 0.f
			&& W->Walker.Down <= 0.f && !W->HasPlaceAtKerb() && !W->Errand.IsOn();
		P.Part = W->Walker.Yield;
		P.Given = W->Walker.Given;
		P.Pair = IsWithSomebody(*W) ? W->Pair.Index : -1;
	}
	GTPWalkFlow::Look(FlowPeople, Seconds, Flow);
	GivingWay = 0;
	for (int32 Index = 0; Index < Entities.Num(); ++Index)
	{
		if (Who[Index])
		{
			const GTPWalkFlow::FPerson& P = FlowPeople[static_cast<std::size_t>(Index)];
			GivingWay += P.Part < 0.7f ? 1 : 0;
			HeldLong += P.Given < 0.f && Who[Index]->Given >= 0.f ? 1 : 0;
			GTPWalkFlow::Follow(Graph, *Who[Index], P);
		}
	}
}

void UGTPCrowdSubsystem::LoadShopWindows(const FString& File)
{
	int32 Windows = 1;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdWindows="), Windows);
	TArray<FString> Rows;
	if (Windows != 0 && FPaths::FileExists(File))
	{
		FFileHelper::LoadFileToStringArray(Rows, *File);
	}
	for (int32 Row = 1; Row < Rows.Num(); ++Row)
	{
		// block,x_ue_cm,y_ue_cm,out_x,out_y,width_cm
		TArray<FString> Cells;
		Rows[Row].ParseIntoArray(Cells, TEXT(","), false);
		if (Cells.Num() < 6)
		{
			continue;
		}
		GTPShopWindows::FWindow& Window = ShopWindows.emplace_back();
		Window.At = GTPWalk::FPoint{FCString::Atof(*Cells[1]), FCString::Atof(*Cells[2])};
		Window.Out = GTPWalk::FPoint{FCString::Atof(*Cells[3]), FCString::Atof(*Cells[4])};
		Window.Width = FCString::Atof(*Cells[5]);
	}
	GTP_TRACE(LogGTPCrowd, TEXT("crowd: windows of the photographed fronts: %d (%s)"), static_cast<int32>(ShopWindows.size()),
		Windows == 0 ? TEXT("off, -CrowdWindows=0: anywhere before them") : (Rows.Num() > 1 ? *File : *(File + TEXT(" not found: anywhere before them"))));
}

bool UGTPCrowdSubsystem::FindWindow(const GTPWalk::FPoint& From, const GTPWalk::FPoint& Way, float Side, GTPWalk::FPoint& OutSpot, GTPWalk::FPoint& OutFaces) const
{
	const UWorld* World = GetWorld();
	if (!World)
	{
		return false;
	}
	const FVector Middle(From.X, From.Y, 0.f);
	const FVector Along(Way.X, Way.Y, 0.f);
	// The left of (x, y) is (y, -x), as in GTPWalk::Locate.
	const FVector Out = FVector(Way.Y, -Way.X, 0.f) * Side;
	const float Ground = GroundAt(Middle);
	const FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPCrowdWindow), false);
	const FCollisionObjectQueryParams Town(ECC_WorldStatic);
	// Two looks side by side at the height of the chest and one above a shelter: the flat front of a building.
	const FVector Starts[3] = {Middle - Along * 45.0 + FVector(0.0, 0.0, Ground + 120.0), Middle + Along * 45.0 + FVector(0.0, 0.0, Ground + 120.0), Middle + FVector(0.0, 0.0, Ground + 260.0)};
	double Depth[3] = {0.0, 0.0, 0.0};
	bool bPhoto = false;
	for (int32 Look = 0; Look < 3; ++Look)
	{
		FHitResult Hit;
		if (!World->LineTraceSingleByObjectType(Hit, Starts[Look], Starts[Look] + Out * 1200.0, Town, Params) || Hit.bStartPenetrating
			|| FMath::Abs(Hit.ImpactNormal.Z) > 0.5 || FVector::DotProduct(Hit.ImpactNormal, Out) > -0.8)
		{
			return false;
		}
		Depth[Look] = Hit.Distance;
		// The kit of facades says which of its modules are shops; the fronts made of photos are one mesh each, and their
		// windows are in a file.
		const UStaticMeshComponent* Front = Look < 2 ? Cast<UStaticMeshComponent>(Hit.GetComponent()) : nullptr;
		const FString Name = Front && Front->GetStaticMesh() ? Front->GetStaticMesh()->GetName() : FString();
		if (Name.Contains(TEXT("Closed")) || (Name.StartsWith(TEXT("SM_Facade_")) && !Name.Contains(TEXT("Shop"))))
		{
			return false;
		}
		bPhoto |= !ShopWindows.empty() && Front && Front->GetStaticMesh() && Front->GetStaticMesh()->GetPathName().Contains(TEXT("/PhotoFronts/"));
	}
	const double Near = FMath::Min(Depth[0], Depth[1]);
	if (FMath::Abs(Depth[0] - Depth[1]) > 40.0 || FMath::Abs(Depth[2] - Near) > 120.0 || Near < Errands.WindowGap)
	{
		return false;
	}
	const FVector Glass = Middle + Out * Near;
	if (bPhoto)
	{
		return GTPShopWindows::Find(ShopWindows, GTPWalk::FPoint{static_cast<float>(Glass.X), static_cast<float>(Glass.Y)},
			GTPWalk::FPoint{static_cast<float>(-Out.X), static_cast<float>(-Out.Y)}, Errands.WindowGap, OutSpot, OutFaces);
	}
	const FVector Spot = Glass - Out * static_cast<double>(Errands.WindowGap);
	OutSpot = GTPWalk::FPoint{static_cast<float>(Spot.X), static_cast<float>(Spot.Y)};
	OutFaces = GTPWalk::FPoint{static_cast<float>(Glass.X), static_cast<float>(Glass.Y)};
	return true;
}

void UGTPCrowdSubsystem::LoadRoadway(const FString& MapName, bool bFindSides)
{
	TArray<FGTPTrafficLane> Lanes;
	if (!AGTPTrafficNetwork::ReadLanesCsv(AGTPTrafficNetwork::LanesFileFor(MapName), Lanes))
	{
		return;
	}
	const auto Flat = [](const FVector& Point) { return GTPWalk::FPoint{static_cast<float>(Point.X), static_cast<float>(Point.Y)}; };
	for (const FGTPTrafficLane& Lane : Lanes)
	{
		for (int32 Point = 1; Point < Lane.Points.Num(); ++Point)
		{
			Roadway.Add(Flat(Lane.Points[Point - 1]), Flat(Lane.Points[Point]), 50.f * FMath::Max(Lane.WidthM, 2.5f));
		}
		for (const int32 Next : Lane.Next)
		{
			if (Lanes.IsValidIndex(Next) && !Lane.Points.IsEmpty() && !Lanes[Next].Points.IsEmpty())
			{
				GTPRoadway::AddLink(Roadway, Flat(Lane.Points.Last()), Flat(Lanes[Next].Points[0]));
			}
		}
	}
	if (bFindSides)
	{
		// The lanes alone: the links over a junction go over its pavements where a road bends.
		GTPRoadway::FLanes Driven;
		AddDriven(Lanes, Driven);
		// Two carriageways with paint or a narrow strip between them are one road: people wait before it, not in the middle
		// (CrowdMidRoad=0: wherever the walkway ends, as before).
		GTPRoadSide::FSettings Sides;
		Sides.Refuge = static_cast<float>(FMath::Max(MidRoadGap, 0));
		const double Began = FPlatformTime::Seconds();
		const int32 Moved = MidRoadGap > 0 ? GTPRoadSide::MoveKerbs(Graph, Driven, Sides.Refuge) : 0;
		RoadSides.Find(Graph, Driven, Sides);
		GTP_TRACE(LogGTPCrowd, TEXT("crowd: middle of the road: %s; found in %.1f ms"), MidRoadGap > 0
			? *FString::Printf(TEXT("nobody waits between two lanes less than %d cm apart, %d kerbs put before the whole road"), MidRoadGap, Moved)
			: TEXT("people wait where their walkway ends, between two lanes too (CrowdMidRoad=0)"), (FPlatformTime::Seconds() - Began) * 1000.0);
	}
}

const GTPWalk::FEdge& UGTPCrowdSubsystem::RoadAt(int32 Road) const
{
	const size_t Edges = Graph.Edges.size();
	const size_t Index = static_cast<size_t>(Road);
	return Index < Edges ? Graph.Edges[Index] : RoadSides.Get()[Index - Edges].Over;
}

void UGTPCrowdSubsystem::FindLights(const UWorld& World)
{
	TActorIterator<AGTPTrafficNetwork> It(&World);
	const AGTPTrafficNetwork* Network = It ? *It : nullptr;
	if (!Network || Network->GetTrafficLights().NumSignalledJunctions() == 0)
	{
		return;
	}
	bLightsFound = true;
	LightsOf = Network;
	LightRules.Clear = GetDefault<UGTPWalkSignalSubsystem>()->GetSecondsToCross();
	const double Began = FPlatformTime::Seconds();
	const int32 Edges = static_cast<int32>(Graph.Edges.size());
	RoadSignals.Init(GTPCrossingLight::FSignal(), CrossingCars.Num());
	RoadLights.Init(GTPCrossingLight::FNow(), CrossingCars.Num());
	GreenSince.Init(-1.0, CrossingCars.Num());
	RoadLengths.Init(0.f, CrossingCars.Num());
	int32 Lit[2] = {0, 0}, All[2] = {0, 0};
	for (const int32 Road : CrossingEdges)
	{
		const GTPWalk::FEdge& Over = RoadAt(Road);
		const FVector A(Over.Points.front().X, Over.Points.front().Y, 0.f), B(Over.Points.back().X, Over.Points.back().Y, 0.f);
		RoadSignals[Road] = Network->FindCrossedLight(A, B);
		RoadLengths[Road] = Road < Edges ? GTPCrossingLight::LengthOver(Graph, Road) : Over.Length;
		++All[Road < Edges ? 0 : 1];
		Lit[Road < Edges ? 0 : 1] += RoadSignals[Road].IsSet() ? 1 : 0;
	}
	GTP_TRACE(LogGTPCrowd, TEXT("crowd: the green man: %d of %d crossings and %d of %d places elsewhere have a light, %d junctions; people go by it, green until %.0f s before the cars go, one in %.0f crosses at the red man when the road is empty; found in %.1f ms"),
		Lit[0], All[0], Lit[1], All[1], Network->GetTrafficLights().NumSignalledJunctions(), LightRules.Clear, 1.f / FMath::Max(LightRules.RunShare, 0.001f), (FPlatformTime::Seconds() - Began) * 1000.0);
}

void UGTPCrowdSubsystem::LookAtLight(int32 Road, const FVector& Mid, double Now)
{
	GTPCrossingLight::FNow& Light = RoadLights[Road];
	const AGTPTrafficNetwork* Network = LightsOf.Get();
	const GTPCrossingLight::FSignal& Signal = RoadSignals[Road];
	Light.Red = Network && Signal.IsSet() ? Network->GetTrafficLights().SecondsOfRed(Signal.Junction, Signal.Group, Network->GetLightTime()) : -1.f;
	Light.bEmpty = false;
	if (Light.Red < 0.f)
	{
		return;
	}
	++LitAround;
	if (GTPCrossingLight::IsGreen(Light, LightRules))
	{
		++GreenAround;
		GreenSince[Road] = GreenSince[Road] < 0.0 ? Now : GreenSince[Road];
		Light.Green = static_cast<float>(Now - GreenSince[Road]);
		return;
	}
	GreenSince[Road] = -1.0;
	Light.Green = 0.f;
	// Who does not wait for the green man looks further, and at the cars held by their light too: they may be let go.
	GTPWalk::FSettings Further = Settings;
	Further.CrossingCarSeconds = LightRules.RunSeconds;
	Further.CrossingCarNear = LightRules.RunNear;
	const GTPWalk::FEdge& Over = RoadAt(Road);
	const double Reach = FMath::Square(static_cast<double>(1400.f * LightRules.RunSeconds + Over.Length));
	bool bAny = false;
	for (const TArray<FGTPMassTrafficCar>* Cars : {&CarsSeen, &CarsHeld})
	{
		for (const FGTPMassTrafficCar& Car : *Cars)
		{
			const FVector Forward = Car.Forward.GetSafeNormal2D();
			if (bAny || Forward.IsNearlyZero() || FVector::DistSquared2D(Car.Location, Mid) > Reach)
			{
				continue;
			}
			bool bDangerous = false;
			GTPWalk::LookAtCar(Over, GTPWalk::FPoint{static_cast<float>(Car.Location.X), static_cast<float>(Car.Location.Y)},
				GTPWalk::FPoint{static_cast<float>(Forward.X), static_cast<float>(Forward.Y)}, Car.SpeedCmS, Car.RadiusCm, Further, bAny, bDangerous);
		}
	}
	Light.bEmpty = !bAny;
}

bool UGTPCrowdSubsystem::MustWait(int32 Road, const FGTPCrowdWalkerFragment& W, float Before, double Now) const
{
	const uint8 Cars = GetCrossingCars(Road);
	const bool bDangerous = (Cars & CrossingHasCarDangerous) != 0;
	if (RoadLights.IsValidIndex(Road) && RoadLights[Road].Red >= 0.f)
	{
		return bDangerous || GTPCrossingLight::Waits(RoadLights[Road], RoadLengths[Road] + Before, Settings.WalkSpeed * W.Walker.SpeedScale, W.Own, W.Walker.CrossingWait > 0.f, LightRules);
	}
	if (!bDangerous && Road != W.Walker.Edge && !Graph.HasKerb(W.Walker.Edge, W.Walker.bForward))
	{
		// Between two lanes already, and no light to wait for: he goes on.
		return false;
	}
	return Cars != 0 && GTPWalk::CrossingUnsafe(Road, Now, (Cars & CrossingHasCarNear) != 0, bDangerous, Settings);
}

bool UGTPCrowdSubsystem::HaveSameLight(int32 Road, int32 Other) const
{
	return MidRoadGap > 0 && RoadSignals.IsValidIndex(Road) && RoadSignals.IsValidIndex(Other) && RoadSignals[Road].IsSet()
		&& RoadSignals[Road].Junction == RoadSignals[Other].Junction && RoadSignals[Road].Group == RoadSignals[Other].Group;
}

UGTPCrowdSubsystem::ECrosses UGTPCrowdSubsystem::HowHeCrosses(int32 Road, const FGTPCrowdWalkerFragment& W) const
{
	if (!RoadLights.IsValidIndex(Road) || RoadLights[Road].Red < 0.f)
	{
		return ECrosses::NoLight;
	}
	// The light goes on while he makes the last steps from his place at the kerb.
	if (RoadLights[Road].Red > 1.f)
	{
		return ECrosses::Green;
	}
	return RoadLights[Road].bEmpty && GTPCrossingLight::Runs(W.Own, LightRules) ? ECrosses::Empty : ECrosses::Late;
}

void UGTPCrowdSubsystem::ReportLights(int32 Green, int32 Empty, int32 Late, int32 AtSides, double Milliseconds)
{
	WentAtGreen += Green;
	WentAtEmpty += Empty;
	WentLate += Late;
	AtSidesNow = AtSides;
	MostAtSides = FMath::Max(MostAtSides, AtSides);
	SlowestLights = FMath::Max(SlowestLights, Milliseconds);
}

void UGTPCrowdSubsystem::GiveErrands(float Seconds)
{
	const UWorld* World = GetWorld();
	if (!World)
	{
		return;
	}
	const double Started = FPlatformTime::Seconds();
	const double Now = World->GetTimeSeconds();
	std::vector<GTPErrand::FSomebody> People;
	std::vector<FGTPCrowdWalkerFragment*> Who;
	People.reserve(static_cast<std::size_t>(Entities.Num()));
	Who.reserve(static_cast<std::size_t>(Entities.Num()));
	// What stands on the pavement around the player, the cars that stand, and who stands there already.
	std::vector<GTPStreetThings::FThing> Things;
	if (bThings)
	{
		StreetScan.GetStore().Near(static_cast<float>(PlayerLocation.X), static_cast<float>(PlayerLocation.Y), 9000.f, Things);
	}
	for (const GTPWalk::FCarBox& Car : StandingCars)
	{
		GTPStreetThings::FThing& Box = Things.emplace_back();
		Box.X = Car.Center.X;
		Box.Y = Car.Center.Y;
		Box.FX = Car.Forward.X;
		Box.FY = Car.Forward.Y;
		Box.HalfLength = Car.HalfLength;
		Box.HalfWidth = Car.HalfWidth;
	}
	const GTPWalk::FPoint Player{static_cast<float>(PlayerLocation.X), static_cast<float>(PlayerLocation.Y)};
	// Three hundred people come at once at the start and after a jump: a few of them at a time.
	int32 New = 0;
	NewLeft = 0;
	LinesForErrands = 0;
	const bool bAnywhere = Now <= PutAnywhereUntil;
	for (int32 Index = 0; Index < Entities.Num(); ++Index)
	{
		FGTPCrowdWalkerFragment* W = WalkerOf(Index);
		if (!W || !Graph.IsValidEdge(W->Walker.Edge))
		{
			continue;
		}
		if (IsWithSomebody(*W))
		{
			// They walk on: a window or a phone would part them.
			W->bNewHere = false;
			continue;
		}
		GTPErrand::FSomebody& Somebody = People.emplace_back();
		Somebody.Walker = &W->Walker;
		Somebody.Errand = &W->Errand;
		Somebody.Aside = &W->Aside;
		Somebody.At = GTPWalk::FPoint{static_cast<float>(W->Location.X), static_cast<float>(W->Location.Y)};
		// He may be put somewhere at once: just come, or behind the player and far enough not to be missed.
		Somebody.bUnseen = W->bNewHere || (GTPWalk::Distance(Somebody.At, Player) > 5000.f && !GTPWalk::IsLookedAt(Sight, Somebody.At));
		Somebody.bNew = W->bNewHere && New < NewAtOnce;
		New += Somebody.bNew ? 1 : 0;
		NewLeft += W->bNewHere && !Somebody.bNew ? 1 : 0;
		Somebody.bLoaded = HasBag(*W) || HasPack(*W);
		W->bNewHere = W->bNewHere && !Somebody.bNew;
		Who.push_back(W);
		if (W->Errand.IsOn())
		{
			Things.push_back(GTPErrand::AsThing(W->Errand.Spot));
		}
	}
	GTPErrand::Decide(Graph, People, Groups, Things, Now, Seconds, ErrandRng, Errands,
		[this](const GTPWalk::FPoint& From, const GTPWalk::FPoint& Way, float Side, GTPWalk::FPoint& OutSpot, GTPWalk::FPoint& OutFaces)
		{
			return FindWindow(From, Way, Side, OutSpot, OutFaces);
		}, ErrandTally, bBenches ? &StreetScan.GetBenches() : nullptr, [this, bAnywhere](const GTPWalk::FPoint& Where)
		{
			return bAnywhere || !GTPWalk::IsLookedAt(Sight, Where) || (++LinesForErrands <= MostLinesForErrands && !IsSeen(Where));
		}, [this, Player](const GTPWalk::FPoint& Where)
		{
			return !(bOffRoad && Roadway.IsOn(Where, 40.f)) && !GTPErrand::IsInPlayersWay(Where, Player, Sight.Eye, static_cast<float>(PlayerRoom));
		});
	StandingPeople.clear();
	for (std::size_t Index = 0; Index < People.size(); ++Index)
	{
		FGTPCrowdWalkerFragment* W = Who[Index];
		if (People[Index].bPut)
		{
			W->Location = FVector(People[Index].At.X, People[Index].At.Y, 0.f);
			bool bKnown = false;
			W->GroundZ = GroundOf(*W, true, bKnown);
			W->Yaw = static_cast<float>(FMath::RadiansToDegrees(FMath::Atan2(W->Errand.Faces.Y - W->Errand.Spot.Y, W->Errand.Faces.X - W->Errand.Spot.X)));
		}
		if (W->Errand.IsOn() && W->Errand.Phase == GTPErrand::EPhase::There)
		{
			StandingPeople.push_back(GTPErrand::AsThing(W->Errand.Spot));
		}
	}
	SlowestErrands = FMath::Max(SlowestErrands, (FPlatformTime::Seconds() - Started) * 1000.0);
}

bool UGTPCrowdSubsystem::HasBag(const FGTPCrowdWalkerFragment& W)
{
	return GTPErrand::WaysOf(W.Own).bBag && !W.bBagGone;
}

bool UGTPCrowdSubsystem::HasPack(const FGTPCrowdWalkerFragment& W)
{
	return GTPCarriedThings::IsOn() && GTPErrand::WaysOf(W.Own).bPack;
}

void UGTPCrowdSubsystem::LetGo(AGTPPedestrian* Actor, FGTPCrowdWalkerFragment& W, GTPArms::EGesture Gesture)
{
	if (!bLetGo || (!Actor->ShowsBag() && !Actor->ShowsPhone()))
	{
		return;
	}
	const bool bUp = (W.Walker.Pause > 0.f && W.Walker.PauseKind == GTPWalk::EPause::HandsUp) || Gesture == GTPArms::EGesture::Easy || Gesture == GTPArms::EGesture::Fists;
	const GTPLetGo::FHands Opens = GTPLetGo::LetsGo(bUp || Actor->IsRagdoll(), W.Walker.FleeTimeLeft > 0.f, W.Own);
	const bool bPhone = Opens.bPhone && Actor->ShowsPhone();
	const bool bBag = Opens.bBag && Actor->ShowsBag();
	// A shot in a crowd: a few each frame.
	if ((!bPhone && !bBag) || LetGoNow >= 2)
	{
		return;
	}
	++LetGoNow;
	Actor->LetGo(bPhone, bBag, static_cast<float>(Actor->IsRagdoll() ? W.Location.Z : Actor->GetActorLocation().Z), Actor->IsRagdoll() ? FVector::ZeroVector : Actor->GetActorForwardVector() * W.Speed * 0.6);
	W.bPhoneGone |= bPhone;
	W.bBagGone |= bBag;
	PhonesLetGo += bPhone ? 1 : 0;
	BagsLetGo += bBag ? 1 : 0;
}

GTPArms::EGesture UGTPCrowdSubsystem::GestureOf(const FGTPCrowdWalkerFragment& W, bool& bOutSpeaks) const
{
	const GTPArms::EGesture Gesture = GestureWanted(W, bOutSpeaks);
	const bool bNeedsPhone = Gesture == GTPArms::EGesture::ReadPhone || Gesture == GTPArms::EGesture::Call || Gesture == GTPArms::EGesture::Film;
	if (bNeedsPhone && W.bPhoneGone)
	{
		return GTPArms::EGesture::None;
	}
	const bool bWalks = W.Speed > 60.f && W.Walker.Pause <= 0.f && W.Walker.FleeTimeLeft <= 0.f && W.Walker.DodgeTimeLeft <= 0.f && W.Walker.Down <= 0.f;
	return HasPack(W) ? GTPErrand::WithPack(Gesture, W.Own, bWalks) : Gesture;
}

GTPArms::EGesture UGTPCrowdSubsystem::GestureWanted(const FGTPCrowdWalkerFragment& W, bool& bOutSpeaks) const
{
	bOutSpeaks = false;
	const bool bStops = W.Walker.Pause > 0.f;
	if (bStops && W.Walker.PauseKind == GTPWalk::EPause::HandsUp && W.Walker.FleeTimeLeft <= 0.f && W.Walker.Down <= 0.f)
	{
		return WorksHandsUp() ? GTPArms::EGesture::HandsUp : GTPArms::EGesture::None;
	}
	if (W.Walker.FleeTimeLeft > 0.f || W.Walker.DodgeTimeLeft > 0.f || W.Walker.Down > 0.f || (bStops && W.Walker.PauseKind != GTPWalk::EPause::Gawk))
	{
		return GTPArms::EGesture::None;
	}
	if (bStops && W.Act.Stands())
	{
		switch (W.Act.Do)
		{
		case GTPNature::EDo::Film: return GTPArms::EGesture::Film;
		case GTPNature::EDo::Call: return GTPArms::EGesture::Call;
		case GTPNature::EDo::Protest: return GTPArms::EGesture::Protest;
		case GTPNature::EDo::Easy: return GTPArms::EGesture::Easy;
		case GTPNature::EDo::Fight: return GTPArms::EGesture::Fists;
		default: return GTPArms::EGesture::None;
		}
	}
	if (bStops)
	{
		// An accident, a fight: some film it.
		return FMath::Frac(W.Own * 7.f) < 0.4f ? GTPArms::EGesture::Film : GTPArms::EGesture::None;
	}
	const GTPErrand::FErrand& E = W.Errand;
	if (!E.IsOn() || E.Phase != GTPErrand::EPhase::There)
	{
		GTPArms::EGesture Walking = GTPErrand::WaysOf(W.Own).Walking;
		if (IsWithSomebody(W))
		{
			bool bTalk = false;
			bOutSpeaks = SpeaksWalking(W, bTalk);
			if (bOutSpeaks && FMath::Frac(W.Own * 29.f) < 0.75f)
			{
				return GTPArms::EGesture::SpeakWalking;
			}
			// Nobody reads his phone beside somebody he walks with.
			Walking = Walking == GTPArms::EGesture::ReadPhone || Walking == GTPArms::EGesture::Call ? GTPArms::EGesture::None : Walking;
		}
		// Once he stands at the crossing, and not at the same moment as the others.
		const bool bWaits = bOwnStands && W.HasPlaceAtKerb() && W.Speed < 5.f && W.Walker.CrossingWait > 0.4f + 1.2f * FMath::Frac(W.Own * 53.f);
		return Walking == GTPArms::EGesture::None && bWaits
			? GTPErrand::WaitsWith(W.Walker.WaitSlot >= 0 ? W.Walker.WaitEnd : W.Stand.End, W.Walker.WaitSlot >= 0 ? W.Walker.WaitSlot : W.Stand.Slot, HasBag(W)) : Walking;
	}
	if (E.Kind == GTPErrand::EKind::Talk)
	{
		const bool bGroup = E.Group >= 0 && static_cast<std::size_t>(E.Group) < Groups.size();
		if (!bGroup || Groups[static_cast<std::size_t>(E.Group)].There < 2)
		{
			// The first to come, or they are saying goodbye.
			return GTPArms::EGesture::None;
		}
		bOutSpeaks = SpeakerOf(E.Group) == E.Seat;
		if (bOutSpeaks && bTalkLife)
		{
			return GTPArms::EGesture::Speak;
		}
	}
	const GTPArms::EGesture Gesture = GTPErrand::GestureAt(E.Kind, W.Own);
	if (bOwnStands && !bOutSpeaks && (Gesture == GTPArms::EGesture::None || Gesture == GTPArms::EGesture::Talk))
	{
		const GTPArms::EGesture Stands = GTPErrand::StandsWith(E.Kind, W.Own, HasBag(W));
		return Stands != GTPArms::EGesture::None ? Stands : Gesture;
	}
	return Gesture;
}

int32 UGTPCrowdSubsystem::SpeakerOf(int32 Group) const
{
	if (!GetWorld() || Group < 0 || static_cast<std::size_t>(Group) >= Groups.size())
	{
		return INDEX_NONE;
	}
	const int32 Size = Groups[static_cast<std::size_t>(Group)].Size;
	const double Now = GetWorld()->GetTimeSeconds();
	return bTalkLife ? GTPTalkLife::WhoSpeaks(Size, Group, Now) : GTPErrand::WhoSpeaks(Size, Group, Now);
}

void UGTPCrowdSubsystem::LiveStand(int32 Slot, AGTPPedestrian& Actor, const FGTPCrowdWalkerFragment& W, bool bStands)
{
	GTPGaze::FGaze& Gaze = NearLegs[Slot].Gaze;
	Gaze.bTalks = false;
	const GTPErrand::FErrand& E = W.Errand;
	const bool bThere = bStands && E.IsOn() && E.Phase == GTPErrand::EPhase::There && E.Kind != GTPErrand::EKind::Bench && !GTPErrand::MustLeave(W.Walker);
	const GTPErrand::FGroup* Group = bThere && E.Kind == GTPErrand::EKind::Talk && E.Group >= 0 && static_cast<std::size_t>(E.Group) < Groups.size() ? &Groups[static_cast<std::size_t>(E.Group)] : nullptr;
	int32 Speaker = INDEX_NONE;
	if (Group && Group->There >= 2 && Group->Size >= 2)
	{
		// Where the others stand, seen from him, in the order of their seats.
		float To[4] = {0.f, 0.f, 0.f, 0.f};
		int32 Others = 0, Who = INDEX_NONE;
		Speaker = SpeakerOf(E.Group);
		const GTPErrand::FSettings Rules;
		for (int32 Seat = 0; Seat < Group->Size && Others < 4; ++Seat)
		{
			if (Seat == E.Seat)
			{
				continue;
			}
			const GTPWalk::FPoint At = GTPErrand::SpotIn(*Group, Seat, Rules);
			Who = Seat == Speaker ? Others : Who;
			To[Others++] = static_cast<float>(FMath::FindDeltaAngleDegrees(static_cast<double>(W.Yaw), FMath::RadiansToDegrees(FMath::Atan2(static_cast<double>(At.Y - E.Spot.Y), static_cast<double>(At.X - E.Spot.X)))));
		}
		Gaze.bTalks = Others > 0;
		Gaze.TalkSide = GTPTalkLife::Looks(GetWorld()->GetTimeSeconds(), W.Own, To, Others, Who);
		if (Who != INDEX_NONE)
		{
			TalkListened += 1.0;
			TalkLooked += FMath::Abs(Gaze.Yaw - To[Who]) < 12.f ? 1.0 : 0.0;
		}
		++TalksNow;
	}
	StandsNow += bThere ? 1 : 0;
	const bool bHisWord = Speaker != INDEX_NONE && Speaker == E.Seat;
	Actor.SetStand(bThere, bHisWord, Speaker != INDEX_NONE && !bHisWord, W.Own);
}

void UGTPCrowdSubsystem::SayTalkLife()
{
	GTP_TRACE(LogGTPCrowd, TEXT("crowd: who stands lives: %s; with a body now: %d people stand for something, %d of them talk; who listens looks at the one who speaks %.0f %% of the time"),
		bTalkLife ? TEXT("on") : TEXT("off (CrowdTalkLife=0)"), StandsNow, TalksNow, TalkListened > 0.0 ? 100.0 * TalkLooked / TalkListened : 0.0);
	TalkLooked = TalkListened = 0.0;
}

int32 UGTPCrowdSubsystem::PickStand(int32 Slot, const FGTPCrowdWalkerFragment& W) const
{
	if (!bOwnStands || !NearWoman.IsValidIndex(Slot) || !NearBuild.IsValidIndex(Slot))
	{
		return INDEX_NONE;
	}
	// The nearest within five metres of the same sex and build: the others stand their own way already.
	int32 Avoid = INDEX_NONE;
	double Nearest = 500.0;
	for (int32 Other = 0; Other < NearActors.Num(); ++Other)
	{
		if (Other == Slot || NearLegs[Other].Stand == INDEX_NONE || !NearLegs[Other].bPlaced || NearWoman[Other] != NearWoman[Slot] || NearBuild[Other] != NearBuild[Slot])
		{
			continue;
		}
		const double Away = FVector::Dist2D(NearLegs[Other].Place, W.Location);
		if (Away < Nearest)
		{
			Nearest = Away;
			Avoid = NearLegs[Other].Stand;
		}
	}
	return GTPBodyKinds::StandOf(FMath::FloorToInt32(W.Own * 997.f) + NearLegs[Slot].Stops, NearWoman[Slot], NearBuild[Slot], StandThere, Avoid);
}

void UGTPCrowdSubsystem::SayStands()
{
	// Within thirty metres: how many stand, and in how many ways (the loop and what the hands do).
	TSet<int32> Ways, Hands;
	int32 Standing = 0, Alike = 0, People = 0, Bags = 0, Packs = 0;
	TArray<TPair<FVector, int32>> Seen;
	for (int32 Slot = 0; Slot < NearActors.Num(); ++Slot)
	{
		const FGTPCrowdWalkerFragment* W = NearEntity[Slot] != INDEX_NONE ? WalkerOf(NearEntity[Slot]) : nullptr;
		const FLegs& Legs = NearLegs[Slot];
		if (!W || !Legs.bPlaced || FVector::Dist2D(Legs.Place, PlayerLocation) > 3000.0)
		{
			continue;
		}
		++People;
		Bags += HasBag(*W) ? 1 : 0;
		Packs += HasPack(*W) ? 1 : 0;
		if (Legs.bWalks || W->Walker.Down > 0.f || GTPErrand::Sits(W->Errand))
		{
			continue;
		}
		bool bSpeaks = false;
		const int32 Hand = static_cast<int32>(GestureOf(*W, bSpeaks)) + (HasBag(*W) ? 100 : 0);
		const int32 Way = (Legs.Stand + 1) * 1000 + Hand;
		for (const TPair<FVector, int32>& Before : Seen)
		{
			Alike += Before.Value == Way && FVector::Dist2D(Before.Key, Legs.Place) < 300.0 ? 1 : 0;
		}
		Seen.Emplace(Legs.Place, Way);
		Ways.Add(Way);
		Hands.Add(Hand);
		++Standing;
	}
	GTP_TRACE(LogGTPCrowd, TEXT("crowd: ways to stand: %s; %d people stand within 30 m, in %d ways (%d with the hands), %d pairs alike within 3 m"),
		bOwnStands ? TEXT("each his own") : TEXT("off (CrowdOwnStands=0)"), Standing, Ways.Num(), Hands.Num(), Alike);
	GTP_TRACE(LogGTPCrowd, TEXT("crowd: carried: of %d people within 30 m, %d have a bag in the hand and %d a backpack"), People, Bags, Packs);
}

UAnimSequenceBase* UGTPCrowdSubsystem::StillOf(const FGTPCrowdWalkerFragment& W, int32 Stand) const
{
	if (Cower && W.Act.Stands() && W.Act.Do == GTPNature::EDo::Cower)
	{
		return Cower;
	}
	if (OwnStands.IsValidIndex(Stand) && OwnStands[Stand] && W.Errand.Kind != GTPErrand::EKind::Bench)
	{
		return OwnStands[Stand];
	}
	if (Stills.IsEmpty() || !GetWorld() || W.Walker.Pause > 0.f || W.Errand.Kind == GTPErrand::EKind::Bench)
	{
		return Idle;
	}
	// Every seven seconds, each at his own time: half of the time the common loop, else one of the others.
	const double Turn = FMath::FloorToDouble(GetWorld()->GetTimeSeconds() / 7.0 + 5.0 * W.Own);
	const double Draw = FMath::Frac(0.7548776662 * Turn + 13.0 * W.Own);
	return Draw < 0.5 ? Idle.Get() : Stills[FMath::Clamp(static_cast<int32>((Draw - 0.5) * 2.0 * Stills.Num()), 0, Stills.Num() - 1)].Get();
}

void UGTPCrowdSubsystem::TellErrands()
{
	int32 AtKind[5] = {0, 0, 0, 0, 0};
	int32 Going = 0, Near = 0, NearBusy = 0, NearHands = 0;
	for (int32 Index = 0; Index < Entities.Num(); ++Index)
	{
		const FGTPCrowdWalkerFragment* W = WalkerOf(Index);
		if (!W || W->Walker.Edge < 0)
		{
			continue;
		}
		const bool bThere = W->Errand.IsOn() && W->Errand.Phase == GTPErrand::EPhase::There;
		Going += W->Errand.IsOn() && !bThere ? 1 : 0;
		AtKind[bThere ? static_cast<int32>(W->Errand.Kind) : 0] += 1;
		if (FVector::Dist2D(W->Location, PlayerLocation) < 3000.0)
		{
			bool bSpeaks = false;
			++Near;
			NearBusy += bThere ? 1 : 0;
			NearHands += !bThere && (GestureOf(*W, bSpeaks) != GTPArms::EGesture::None || HasBag(*W)) ? 1 : 0;
		}
	}
	GTP_TRACE(LogGTPCrowd, TEXT("crowd: life: %s; %d at a window, %d with their phone, %d talking, %d on their way to it, the others walk; within 30 m of the player %d people, %d at something, %d walking with a bag, a phone or a hand in a pocket; begun since the start: %d windows, %d phones, %d talks (%d people), %d found no place; %.2f ms at most; %d other ways to stand, %d to walk"),
		bLife ? TEXT("on") : TEXT("off (-CrowdLife=0)"), AtKind[1], AtKind[2], AtKind[3], Going, Near, NearBusy, bLife ? NearHands : 0,
		ErrandTally.Window, ErrandTally.Phone, ErrandTally.Groups, ErrandTally.Talk, ErrandTally.NoPlace, SlowestErrands, Stills.Num(), OtherWalk ? 1 : 0);
	int32 OnWay = 0, BenchPlaces = 0;
	for (const GTPSeat::FBench& Bench : StreetScan.GetBenches())
	{
		OnWay += Bench.Edge >= 0 ? 1 : 0;
		BenchPlaces += Bench.Edge >= 0 ? Bench.Places() * ((Bench.Shape.bOpen[0] ? 1 : 0) + (Bench.Shape.bOpen[1] ? 1 : 0)) : 0;
	}
	GTP_TRACE(LogGTPCrowd, TEXT("crowd: benches: %s; %d people sit on one now, %d sat down since the start; %d benches around the player, %d by a walkway with %d places, seat %.0f cm high on the first; %d times one was looked at and no seat was read; they %s"),
		bBenches ? TEXT("on") : TEXT("off (-CrowdBenches=0, -CrowdLife=0, -CrowdThings=0 or -CrowdGait=0)"), AtKind[4], ErrandTally.Bench, static_cast<int32>(StreetScan.GetBenches().size()), OnWay, BenchPlaces,
		StreetScan.GetBenches().empty() ? 0.f : StreetScan.GetBenches().front().Shape.Height, StreetScan.GetNoSeat(),
		bSitLife ? TEXT("move on their seat") : TEXT("sit still (-CrowdSitLife=0)"));
}

namespace GTPCrowdCars
{
/** The car's own box seen from above (as AGTPTrafficNetwork::FindCarAt reads it). */
static bool BoxOf(const AActor& Car, const UPrimitiveComponent& Body, GTPWalk::FCarBox& Box)
{
	const FTransform& Transform = Car.GetActorTransform();
	const FVector Forward = Transform.GetUnitAxis(EAxis::X).GetSafeNormal2D();
	if (Forward.IsNearlyZero())
	{
		return false;
	}
	const FBox Local = Body.CalcBounds(FTransform::Identity).GetBox();
	const FVector Centre = Transform.TransformPosition(Local.GetCenter());
	const FVector Extent = Local.GetExtent() * Transform.GetScale3D().GetAbs();
	Box.Center = GTPWalk::FPoint{static_cast<float>(Centre.X), static_cast<float>(Centre.Y)};
	Box.Forward = GTPWalk::FPoint{static_cast<float>(Forward.X), static_cast<float>(Forward.Y)};
	Box.HalfLength = FMath::Clamp(static_cast<float>(Extent.X), 150.f, 450.f);
	Box.HalfWidth = FMath::Clamp(static_cast<float>(Extent.Y), 60.f, 150.f);
	return true;
}
} // namespace GTPCrowdCars

void UGTPCrowdSubsystem::LookAtCars()
{
	UWorld* World = GetWorld();
	if (!World)
	{
		return;
	}
	// The driving MassTraffic cars around the player, as far as the crowd goes plus what a fast car covers in the time
	// people look ahead. Asked here, between two frames of Mass, never from a processor (GTPMassTrafficCars.h).
	const float FastCarReach = 1400.f * Settings.CrossingCarSeconds + 500.f;
	CarsSeen.Reset();
	CarsHeld.Reset();
	bCarsToSee = GTPMassTrafficCars::Find(*World, PlayerLocation, RecycleDistance + FastCarReach, CarsSeen);
	// And the car the player drives: nobody steps in front of it either.
	if (const APawn* Pawn = UGameplayStatics::GetPlayerPawn(World, 0); Pawn && !Pawn->IsA<ACharacter>())
	{
		const FVector Velocity = Pawn->GetVelocity();
		if (Velocity.SizeSquared2D() > FMath::Square(Settings.CrossingCarFastSpeed))
		{
			FGTPMassTrafficCar& Car = CarsSeen.AddDefaulted_GetRef();
			Car.Location = Pawn->GetActorLocation();
			Car.Forward = Velocity.GetSafeNormal2D();
			Car.SpeedCmS = Velocity.Size2D();
			Car.RadiusCm = 250.f;
		}
	}
	// The cars that come fast, whoever drives them: people get out of their way (GTPWalk::Dodge, in the move
	// processor), and nobody steps onto a crossing in front of one. Until gate 93 only MassTraffic's cars and the
	// player's were looked at, for the crossings alone: a police car in a chase was not seen at all.
	FastCars.Reset();
	FastCarsTime = World->GetTimeSeconds();
	bPlayerCarFast = false;
	if (bDodgeCars)
	{
		const APawn* Driven = UGameplayStatics::GetPlayerPawn(World, 0);
		if (Driven && !Driven->IsA<ACharacter>())
		{
			const FVector DrivenVelocity = Driven->GetVelocity();
			const float DrivenSpeed = static_cast<float>(DrivenVelocity.Size2D());
			if (DrivenSpeed >= Settings.DodgeCarSpeed)
			{
				const FVector DrivenWay = DrivenVelocity.GetSafeNormal2D();
				GTPWalk::FFastCar& Fast = FastCars.AddDefaulted_GetRef();
				Fast.Location = GTPWalk::FPoint{static_cast<float>(Driven->GetActorLocation().X), static_cast<float>(Driven->GetActorLocation().Y)};
				Fast.Forward = GTPWalk::FPoint{static_cast<float>(DrivenWay.X), static_cast<float>(DrivenWay.Y)};
				Fast.Speed = DrivenSpeed;
				bPlayerCarFast = true;
			}
		}
		const double FastWithin = FMath::Square(static_cast<double>(RecycleDistance + FastCarReach));
		for (TActorIterator<AGTPVehicle> It(World); It; ++It)
		{
			if (*It == Driven || FVector::DistSquared2D(It->GetActorLocation(), PlayerLocation) > FastWithin)
			{
				continue;
			}
			const FVector OtherVelocity = It->GetVelocity();
			const float OtherSpeed = static_cast<float>(OtherVelocity.Size2D());
			if (OtherSpeed < Settings.DodgeTrafficSpeed)
			{
				continue;
			}
			const FVector OtherWay = OtherVelocity.GetSafeNormal2D();
			GTPWalk::FFastCar& Fast = FastCars.AddDefaulted_GetRef();
			Fast.Location = GTPWalk::FPoint{static_cast<float>(It->GetActorLocation().X), static_cast<float>(It->GetActorLocation().Y)};
			Fast.Forward = GTPWalk::FPoint{static_cast<float>(OtherWay.X), static_cast<float>(OtherWay.Y)};
			Fast.Speed = OtherSpeed;
			// For the crossings too, as the player's car above.
			FGTPMassTrafficCar& Seen = CarsSeen.AddDefaulted_GetRef();
			Seen.Location = It->GetActorLocation();
			Seen.Forward = OtherWay;
			Seen.SpeedCmS = OtherSpeed;
			Seen.RadiusCm = 250.f;
		}
	}
	// The rest of the traffic, at any speed: nobody steps onto a crossing a car is about to go over. Only the fast ones
	// were seen here, and in the middle of town none is: nobody ever waited. A car held by a red light lets people go.
	if (bSeeTraffic)
	{
		const double Within = FMath::Square(static_cast<double>(RecycleDistance + FastCarReach));
		for (TActorIterator<AGTPVehicle> It(World); It; ++It)
		{
			if (!It->HasAIDriver() || It->IsWrecked() || FVector::DistSquared2D(It->GetActorLocation(), PlayerLocation) > Within)
			{
				continue;
			}
			const UGTPAIDriverComponent* Driver = It->FindComponentByClass<UGTPAIDriverComponent>();
			const float Speed = Driver && Driver->IsGhost() ? Driver->GetGhostSpeed() * 100.f : static_cast<float>(It->GetVelocity().Size2D());
			const bool bSeenAlready = bDodgeCars && It->GetVelocity().Size2D() >= Settings.DodgeTrafficSpeed;
			if (bSeenAlready)
			{
				continue;
			}
			const bool bHeld = Speed < 30.f && Driver && Driver->GetLimit() == GTPTrafficStop::ELimit::RedLight;
			FGTPMassTrafficCar& Seen = (bHeld ? CarsHeld : CarsSeen).AddDefaulted_GetRef();
			Seen.Location = It->GetActorLocation();
			Seen.Forward = It->GetActorForwardVector().GetSafeNormal2D();
			Seen.SpeedCmS = Speed;
			Seen.RadiusCm = 230.f;
		}
	}
	// The cars people walk round: every vehicle of the game standing or rolling slowly near the player (his own, the
	// traffic's, the police's), as the box of its body seen from above, and the slow MassTraffic cars that have no
	// such actor. A fast car is not walked round: people run from it or are knocked down.
	StandingCars.Reset();
	bCarComes = false;
	PlayerCarBox = INDEX_NONE;
	if (bAvoidCars)
	{
		const double Reach = FMath::Square(static_cast<double>(CarAvoidDistance));
		const double Slow = FMath::Square(static_cast<double>(Settings.CrossingCarFastSpeed));
		const double SlowAmongPeople = FMath::Square(300.0);
		for (TActorIterator<AGTPVehicle> It(World); It; ++It)
		{
			const UPrimitiveComponent* Body = Cast<UPrimitiveComponent>(It->GetRootComponent());
			if (!Body || FVector::DistSquared2D(It->GetActorLocation(), PlayerLocation) > Reach)
			{
				continue;
			}
			// Its driver has waited long enough: people let him through (GTPPersonAhead::Wait), at his pace too.
			const UGTPAIDriverComponent* Driver = It->HasAIDriver() ? It->FindComponentByClass<UGTPAIDriverComponent>() : nullptr;
			const GTPPersonAhead::FWaitRules* const Rules = Driver && Driver->GetNetwork() ? &Driver->GetNetwork()->PersonRules : nullptr;
			const bool bComes = Rules && Driver->GetPersonWait().Comes(*Rules);
			if (It->GetVelocity().SizeSquared2D() > (bComes && Rules->bAllWaits ? SlowAmongPeople : Slow))
			{
				continue;
			}
			GTPWalk::FCarBox Box;
			if (GTPCrowdCars::BoxOf(**It, *Body, Box))
			{
				PlayerCarBox = *It == UGameplayStatics::GetPlayerPawn(World, 0) ? StandingCars.Num() : PlayerCarBox;
				Box.bComes = bComes;
				bCarComes |= bComes;
				Settings.CarComesKerb = Rules && !Rules->bAllWaits ? 0.f : Settings.CarComesKerb;
				StandingCars.Add(Box);
			}
		}
		const int32 Actors = StandingCars.Num();
		for (const FGTPMassTrafficCar& Car : CarsSeen)
		{
			const FVector Forward = Car.Forward.GetSafeNormal2D();
			if (Car.Id == 0 || Car.SpeedCmS > Settings.CrossingCarFastSpeed || Forward.IsNearlyZero() || FVector::DistSquared2D(Car.Location, PlayerLocation) > Reach)
			{
				continue;
			}
			bool bHasActor = false;
			for (int32 Index = 0; Index < Actors && !bHasActor; ++Index)
			{
				bHasActor = FMath::Square(StandingCars[Index].Center.X - Car.Location.X) + FMath::Square(StandingCars[Index].Center.Y - Car.Location.Y) < FMath::Square(200.0);
			}
			if (!bHasActor)
			{
				GTPWalk::FCarBox& Box = StandingCars.AddDefaulted_GetRef();
				Box.Center = GTPWalk::FPoint{static_cast<float>(Car.Location.X), static_cast<float>(Car.Location.Y)};
				Box.Forward = GTPWalk::FPoint{static_cast<float>(Forward.X), static_cast<float>(Forward.Y)};
				Box.HalfLength = FMath::Clamp(Car.RadiusCm, 150.f, 450.f);
			}
		}
	}
	const double LogNow = World->GetTimeSeconds();
	const bool bLogNow = LogNow - LastCrossingLog >= 10.0;
	if (bLogNow && bAvoidCars)
	{
		UE_LOG(LogGTPCrowd, Log, TEXT("crowd: cars: %d standing or slow within %.0f m of the player; people going round one %d, standing in front of one %d, within the body of one %d; since the start: most within a body at once %d, turned back at one %d, stepped out of the way of one that waited %d, something high not taken for the ground %d times"),
			StandingCars.Num(), CarAvoidDistance / 100.f, GoingRoundCar, StandingAtCar, InsideCar, MostInsideCar, TurnedBackAtCar, SteppedOutOfWay, GroundRefusals);
	}
	if (bLogNow && bCarBody)
	{
		GTP_TRACE(LogGTPCrowd, TEXT("crowd: bodies and standing cars: %d drawn within one now (most at once %d), %d held back from one now (most %d)"),
			DrawnInCar, MostDrawnInCar, HeldOutOfCar, MostHeldOutOfCar);
	}
	if (bLogNow && bDodgeCars)
	{
		UE_LOG(LogGTPCrowd, Log, TEXT("crowd: fast cars: %d coming fast within %.0f m of the player now (his own: %s); people with one coming at them %d now (most %d); since the start: %d leapt aside, %d ran off along their walkway; people who run from something kept at a kerb by a car about to pass %d now (most %d)"),
			FastCars.Num(), (RecycleDistance + FastCarReach) / 100.f, bPlayerCarFast ? TEXT("yes") : TEXT("no"), InWayNow, MostInWay, LeaptAside, RanOffAlong, RunnersAtKerbNow, MostRunnersAtKerb);
	}
	if (bLogNow)
	{
		UE_LOG(LogGTPCrowd, Log, TEXT("crowd: ground: %d people standing more than 1.5 m above the player's ground within 60 m of him now (highest %.1f m); since the start: most at once %d, highest %.1f m, a surface above the ground left aside %d times"),
			HighNow, HighestNow / 100.f, MostHigh, HighestEver / 100.f, UnderSomething);
		GTP_TRACE(LogGTPCrowd, TEXT("crowd: firm ground: %s; lower than the people around them within 60 m of the player: %d now, %d at most, the lowest since the start by %.0f cm at (%.0f, %.0f, %.0f); since the start: %d looks into a hole not followed, %d brought up onto the ground, the last at (%.0f, %.0f, %.0f), and %d as they were placed"),
			bFirmGround ? TEXT("on") : TEXT("off (CrowdFirmGround=0)"), LowerNow, MostLower, LowerMost, LowestPlace.X, LowestPlace.Y, LowestPlace.Z,
			HolesPassed, BroughtUp, LastBroughtUp.X, LastBroughtUp.Y, LastBroughtUp.Z, PlacedRaised);
		GTP_TRACE(LogGTPCrowd, TEXT("crowd: ground along the walkways: %s; known for %d of %d walkways, %d asked for now, %d looks along one that did not meet it all; %d people placed before it was known; %d times somebody was kept at the height of his walkway, the furthest from a ground %.0f cm away at (%.0f, %.0f, %.0f); at most %.2f ms in a frame"),
			bWalkGround ? TEXT("on") : TEXT("off (CrowdWalkGround=0)"), WalkwaysKnown, static_cast<int32>(Graph.Edges.size()), static_cast<int32>(AskedWalkways.size()), WalkwaysFailed, PlacedUnknown,
			HeldAtHeight, HeldMost, HeldMostPlace.X, HeldMostPlace.Y, HeldMostPlace.Z, MostWalkGround * 1000.0);
		MostWalkGround = 0.0;
		UE_LOG(LogGTPCrowd, Log, TEXT("crowd: bodies: %d full characters; people within %.0f m of the player without one %d now (most %d), of whom not drawn because nearer than %.0f m %d now (most %d); hair in strands to %.0f m and full poses to %.0f m now (shortest %.0f and %.0f)"),
			NearActors.Num(), NearRadius / 100.f, WithoutBodyNow, MostWithoutBody, GetStandInMinDistance() / 100.f, NotDrawnNow, MostNotDrawn,
			CrowdGroomDistance * Care / 100.f, 15.f * Care, CrowdGroomDistance * LeastCare / 100.f, 15.f * LeastCare);
	}
	if (bLogNow && PosesFrames > 0)
	{
		GTP_TRACE(LogGTPCrowd, TEXT("crowd: poses: %s; %.1f bodies posed a frame on average (most %.1f) of %d; %.0f %% of the frames counted ran under 58 a second"),
			PoseRules.Whole > 0 ? *FString::Printf(TEXT("the %d nearest in the picture at every image, %d at every second one, the others less"), PoseRules.Whole, PoseRules.Half) : TEXT("by distance alone (-CrowdPoses=0)"),
			PosesSum / PosesFrames, MostPoses, NearActors.Num(), 100.0 * SlowFrames / PosesFrames);
		PosesSum = 0.0;
		PosesFrames = SlowFrames = 0;
		MostPoses = 0.f;
	}
	if (bLogNow)
	{
		const FCardCost Card = CountCard();
		GTP_TRACE(LogGTPCrowd, TEXT("crowd: on the card: %d full characters drawn, %d at level 0, %d at 1, %d at 2, %d coarser: %d thousand vertices posed, %d thousand triangles in %d draws; in the shadows %d thousand triangles in %d draws; %d grooms"),
			Card.People, Card.ByLevel[0], Card.ByLevel[1], Card.ByLevel[2], Card.ByLevel[3], Card.Vertices / 1000, Card.Triangles / 1000, Card.Draws,
			Card.ShadowTriangles / 1000, Card.ShadowDraws, Card.Grooms);
		GTP_TRACE(LogGTPCrowd, TEXT("crowd: shadows: %d full characters, %d of them cast the shadow of all they wear%s; %d at the last level%s"), ShadowSeen, ShadowWhole,
			CostRules.WholeShadowWithin > 0.f ? TEXT("") : TEXT(" (CrowdShadowMetres=0: past 9 m those of the head and the hands alone, past 20 m none)"), AtLastLevel,
			CostRules.CoarsestFar > CostRules.Coarsest ? TEXT("") : TEXT(" (CrowdLastLevel=2: as before)"));
	}
	if (bLogNow && bFarPeople)
	{
		UE_LOG(LogGTPCrowd, Log, TEXT("crowd: distant people: %d walking, %d standing; since the start: %d changes of loop or of pace"), FarWalkingNow, FarStandingNow, FarChanges);
		const double Frames = FMath::Max(FarFrames, 1);
		GTP_TRACE(LogGTPCrowd, TEXT("crowd: far people for the renderer: %.0f bodies and %.0f heads of hair sent a frame, of %.0f people%s; %s%s"), static_cast<double>(FarBodiesSent) / Frames, static_cast<double>(FarHairSent) / Frames, static_cast<double>(FarPeopleAsked) / Frames,
			FarSending.bOnlyWhatShows ? TEXT("") : TEXT(" (CrowdFarSend=0: all)"),
			bFarPlain ? TEXT("out of the distance fields") : TEXT("in the distance fields (CrowdFarPlain=0)"),
			bFarRedraw ? TEXT("; the bodies made again whole at each frame (CrowdRedraw=1)") : TEXT(""));
		FarBodiesSent = FarHairSent = FarPeopleAsked = 0;
		FarFrames = 0;
	}
	if (bLogNow && bAssembled)
	{
		UE_LOG(LogGTPCrowd, Log, TEXT("crowd: dressed %d times: groom on the head %d (not made %d), far hair mesh %d, hair painted on the scalp %d, eyebrows painted %d, left bald %d, no head material that takes hair %d; grooms shown now %d (most at once %d); without a top %d, without trousers or a skirt %d, without shoes %d (women %d), without a face %d; hands put in the tone of the face %d (no tone found %d)"),
			Dressed, HairGrooms, GroomsNotMade, HairMeshes, HairPainted, BrowsPainted, LeftBald, NoHeadMaterial, GroomsShown, MostGroomsShown, WithoutTop, WithoutBottom, WithoutShoes, WithoutShoesWomen, WithoutFace, SkinsMatched, SkinsUnknown);
	}
	if (!bCrossingWait)
	{
		LastCrossingLog = bLogNow ? LogNow : LastCrossingLog;
		return;
	}
	CrossingsLookedAt = CrossingsWithCarNear = CrossingsWithCarDangerous = 0;
	LitAround = GreenAround = 0;
	if (bGreenMan && !bLightsFound)
	{
		FindLights(*World);
	}
	for (const int32 Edge : CrossingEdges)
	{
		CrossingCars[Edge] = 0;
		const GTPWalk::FEdge& Crossing = RoadAt(Edge);
		const GTPWalk::FPoint& A = Crossing.Points.front();
		const GTPWalk::FPoint& B = Crossing.Points.back();
		const FVector Mid((A.X + B.X) * 0.5f, (A.Y + B.Y) * 0.5f, 0.f);
		if (FVector::DistSquared2D(Mid, PlayerLocation) > FMath::Square(RecycleDistance))
		{
			if (bLightsFound)
			{
				RoadLights[Edge].Red = -1.f;
				GreenSince[Edge] = -1.0;
			}
			continue;
		}
		if (bLightsFound)
		{
			LookAtLight(Edge, Mid, LogNow);
		}
		++CrossingsLookedAt;
		bool bNear = false, bDangerous = false;
		const double Reach = FMath::Square(static_cast<double>(FastCarReach + Crossing.Length));
		for (const FGTPMassTrafficCar& Car : CarsSeen)
		{
			if (FVector::DistSquared2D(Car.Location, Mid) > Reach)
			{
				continue;
			}
			const FVector Forward = Car.Forward.GetSafeNormal2D();
			if (Forward.IsNearlyZero())
			{
				continue;
			}
			GTPWalk::LookAtCar(Crossing, GTPWalk::FPoint{static_cast<float>(Car.Location.X), static_cast<float>(Car.Location.Y)},
				GTPWalk::FPoint{static_cast<float>(Forward.X), static_cast<float>(Forward.Y)}, Car.SpeedCmS, Car.RadiusCm, Settings, bNear, bDangerous);
			if (bDangerous)
			{
				break;
			}
		}
		for (int32 Car = 0; bCarComes && !bDangerous && Car < StandingCars.Num(); ++Car)
		{
			const GTPWalk::FCarBox& Box = StandingCars[Car];
			if (Box.bComes && FVector::DistSquared2D(FVector(Box.Center.X, Box.Center.Y, 0.f), Mid) < Reach)
			{
				GTPWalk::LookAtCarThatComes(Crossing, Box.Center, Box.Forward, Box.HalfLength, Settings, bNear, bDangerous);
			}
		}
		CrossingCars[Edge] = static_cast<uint8>((bNear ? CrossingHasCarNear : 0) | (bDangerous ? CrossingHasCarDangerous : 0));
		CrossingsWithCarNear += bNear ? 1 : 0;
		CrossingsWithCarDangerous += bDangerous ? 1 : 0;
	}
	// Every 10 s: who waits at a kerb, for the gate to read that a queue of cars is let through and that nobody
	// stays there (docs/gameplay/pedestrians-mass.md).
	const double Now = World->GetTimeSeconds();
	if (Now - LastCrossingLog >= 10.0)
	{
		LastCrossingLog = Now;
		if (bGreenMan || !RoadSides.Get().empty())
		{
			GTP_TRACE(LogGTPCrowd, TEXT("crowd: the lights: %s; around the player %d roads to cross have one, the man is green at %d; since the start: %d people went over at the green man, %d at the red one on an empty road, %d as it changed; waiting where there is no crossing %d now (most %d); %.3f ms a frame at most"),
				!bGreenMan ? TEXT("nobody looks at them (CrowdGreenMan=0)") : bLightsFound ? TEXT("people go by them") : TEXT("NO LIGHT FOUND, people go by the cars"),
				LitAround, GreenAround, WentAtGreen, WentAtEmpty, WentLate, AtSidesNow, MostAtSides, SlowestLights);
		}
		GTP_TRACE(LogGTPCrowd, TEXT("crowd: waiting at crossings: %d now, %d at once at most, %d sent another way for want of a place"), WaitingAtKerb, MostWaitingAtKerb, WaitRoom.SentAway);
		UE_LOG(LogGTPCrowd, Log, TEXT("crowd: crossings: %d waiting at the kerb (longest wait now %.0f s), %d on a crossing; since the start: most waiting at once %d, longest wait %.0f s, %d stepped off after the longest wait allowed (%.0f s); cars: %d seen%s, %d of the %d crossings around have one near (%d dangerous)"),
			WaitingAtKerb, LongestWaitNow, OnCrossing, MostWaitingAtKerb, LongestWaitEver, GaveUpWaiting, Settings.CrossingWaitMax,
			CarsSeen.Num(), bCarsToSee ? TEXT("") : TEXT(" (no MassTraffic cars to ask for)"), CrossingsWithCarNear, CrossingsLookedAt, CrossingsWithCarDangerous);
	}
}

void UGTPCrowdSubsystem::ReportCars(int32 Round, int32 Standing, int32 Inside, int32 TurnedBack, int32 SteppedOut, int32 GroundRefused)
{
	GoingRoundCar = Round;
	StandingAtCar = Standing;
	InsideCar = Inside;
	MostInsideCar = FMath::Max(MostInsideCar, Inside);
	TurnedBackAtCar += TurnedBack;
	SteppedOutOfWay += SteppedOut;
	GroundRefusals += GroundRefused;
}

void UGTPCrowdSubsystem::ReportDodges(int32 InWay, int32 Leapt, int32 Ran, int32 HeldAtKerb)
{
	InWayNow = InWay;
	MostInWay = FMath::Max(MostInWay, InWay);
	LeaptAside += Leapt;
	RanOffAlong += Ran;
	RunnersAtKerbNow = HeldAtKerb;
	MostRunnersAtKerb = FMath::Max(MostRunnersAtKerb, HeldAtKerb);
}

void UGTPCrowdSubsystem::ReportFar(int32 Walking, int32 Standing, int32 Changed, int32 HairShown)
{
	FarHairNow = HairShown;
	FarWalkingNow = Walking;
	FarStandingNow = Standing;
	FarChanges += Changed;
}

void UGTPCrowdSubsystem::ReportSent(int32 Bodies, int32 Hair, int32 People)
{
	FarBodiesSent += Bodies;
	FarHairSent += Hair;
	FarPeopleAsked += People;
	++FarFrames;
}

GTPFarPeople::FEye UGTPCrowdSubsystem::GetFarEye() const
{
	GTPFarPeople::FEye Eye;
	Eye.X = Sight.Eye.X;
	Eye.Y = Sight.Eye.Y;
	Eye.LookX = Sight.Look.X;
	Eye.LookY = Sight.Look.Y;
	Eye.HalfAngle = FMath::RadiansToDegrees(FMath::Acos(FMath::Clamp(PictureCosHalf, -1.f, 1.f)));
	Eye.PixelsAtMetre = PixelsAtMetre;
	return Eye;
}

void UGTPCrowdSubsystem::ReportGround(int32 High, float Highest, int32 Under)
{
	HighNow = High;
	MostHigh = FMath::Max(MostHigh, High);
	HighestNow = Highest;
	HighestEver = FMath::Max(HighestEver, Highest);
	UnderSomething += Under;
}

void UGTPCrowdSubsystem::ReportStanders(const std::vector<GTPFirmGround::FStander>& People, double Now)
{
	NextStanders = Now + 2.0;
	int32 Lowest = INDEX_NONE;
	float By = 0.f;
	LowerNow = GTPFirmGround::CountLower(People, 250.f, 22.f, Lowest, By);
	MostLower = FMath::Max(MostLower, LowerNow);
	if (Lowest != INDEX_NONE && By > LowerMost)
	{
		const GTPFirmGround::FStander& One = People[static_cast<size_t>(Lowest)];
		LowerMost = By;
		LowestPlace = FVector(One.X, One.Y, One.Z);
	}
}

void UGTPCrowdSubsystem::ReportCrossings(int32 Waiting, int32 Crossing, float LongestWait, int32 GaveUp)
{
	WaitingAtKerb = Waiting;
	OnCrossing = Crossing;
	LongestWaitNow = LongestWait;
	MostWaitingAtKerb = FMath::Max(MostWaitingAtKerb, Waiting);
	LongestWaitEver = FMath::Max(LongestWaitEver, LongestWait);
	GaveUpWaiting += GaveUp;
}

// ---------------------------------------------------------------- processors

UGTPCrowdMoveProcessor::UGTPCrowdMoveProcessor()
	: Query(*this)
{
	ExecutionFlags = static_cast<int32>(EProcessorExecutionFlags::All);
	bRequiresGameThreadExecution = true;
}

void UGTPCrowdMoveProcessor::ConfigureQueries(const TSharedRef<FMassEntityManager>& EntityManager)
{
	Query.AddRequirement<FGTPCrowdWalkerFragment>(EMassFragmentAccess::ReadWrite);
	Query.AddTagRequirement<FGTPCrowdTag>(EMassFragmentPresence::All);
#if WITH_GTP_MASSTRAFFIC
	Query.AddRequirement<FTransformFragment>(EMassFragmentAccess::ReadWrite, EMassFragmentPresence::Optional);
	Query.AddRequirement<FMassVelocityFragment>(EMassFragmentAccess::ReadWrite, EMassFragmentPresence::Optional);
#endif
	Query.RegisterWithProcessor(*this);
}

void UGTPCrowdMoveProcessor::Execute(FMassEntityManager& EntityManager, FMassExecutionContext& Context)
{
	UGTPCrowdSubsystem* Crowd = Context.GetWorld() ? Context.GetWorld()->GetSubsystem<UGTPCrowdSubsystem>() : nullptr;
	if (!Crowd)
	{
		return;
	}
	const GTPWalk::FGraph& Graph = Crowd->GetGraph();
	const GTPWalk::FSettings& Settings = Crowd->GetSettings();
	const FVector Player = Crowd->GetPlayerLocation();
	const float Recycle = Crowd->GetRecycleDistance();
	const double Now = Context.GetWorld()->GetTimeSeconds();
	int32 Waiting = 0, OnCrossing = 0, GaveUp = 0;
	float LongestWait = 0.f;
	const TArray<GTPWalk::FCarBox>& CarBoxes = Crowd->GetStandingCars();
	int32 RoundCar = 0, AtCar = 0, InCar = 0, BackAtCar = 0, SteppedOut = 0, GroundRefused = 0, HeldOut = 0;
	const bool bCarBody = Crowd->KeepsOutOfCars();
	int32 High = 0, UnderSomething = 0;
	std::vector<GTPFirmGround::FStander> Standers;
	const bool bStanders = Crowd->WantsStanders(Now);
	float Highest = 0.f;
	const float PlayerGround = Crowd->GetPlayerGroundZ();
	// The cars that come fast, put where they are now: they were looked at up to a quarter of a second ago, and a
	// car at 99 km/h is 7 m further on.
	TArray<GTPWalk::FFastCar, TInlineAllocator<16>> FastCars;
	const float CarsAge = FMath::Clamp(static_cast<float>(Now - Crowd->GetFastCarsTime()), 0.f, 0.5f);
	for (const GTPWalk::FFastCar& Seen : Crowd->GetFastCars())
	{
		GTPWalk::FFastCar& Placed = FastCars.Add_GetRef(Seen);
		Placed.Location.X += Placed.Forward.X * Placed.Speed * CarsAge;
		Placed.Location.Y += Placed.Forward.Y * Placed.Speed * CarsAge;
	}
	const bool bDodge = Crowd->DodgesCars();
	GTPWalk::FWaitRoom* const WaitRoom = Crowd->GetWaitRoom();
	if (WaitRoom)
	{
		WaitRoom->NewStep(Graph);
	}
	const double DodgeWithin = FMath::Square(static_cast<double>(Settings.DodgeReach) + 800.0);
	int32 InWay = 0, Leapt = 0, Ran = 0, HeldAtKerb = 0;
	std::vector<GTPPersonAhead::FPerson> OnRoad;
	const bool bTellDrivers = Crowd->TellsDrivers(), bTellAll = Crowd->TellsAll();
	const double Started = FPlatformTime::Seconds();
	const GTPStreetThings::FStore* const Things = Crowd->GetStreetThings();
	const GTPStreetThings::FSettings PastThings;
	const GTPStreetThings::FStore NoThings;
	const bool bLife = Crowd->HasLife();
	const bool bEase = Crowd->HasEase();
	std::vector<GTPStreetThings::FThing> Scratch;
	int32 RoundThing = 0, NoWayPast = 0;
	// The cars that stand, and the player on foot, for who goes round them on a crossing. He turns back by himself there.
	const bool bRounds = Crowd->GoesRoundCars() && !CarBoxes.IsEmpty();
	const GTPRoadway::FLanes& Roadway = Crowd->GetRoadway();
	const GTPRoundCar::FSettings RoundRules;
	const GTPRoundCar::FMayGo MayGo = [&Roadway](const GTPWalk::FPoint& Where) { return Roadway.Num() == 0 || Roadway.IsOn(Where, 100.f); };
	GTPWalk::FSettings RoadSettings = Settings;
	RoadSettings.CarWaitSeconds = 1.e6f;
	GTPRoundCar::FTally Rounds;
	int32 GoingRound = 0;
	double RoundSeconds = 0.0;
	std::vector<GTPStreetThings::FThing> InRoad;
	if (bRounds)
	{
		for (const GTPWalk::FCarBox& Car : CarBoxes)
		{
			InRoad.push_back(GTPRoundCar::AsThing(Car, Settings));
		}
		if (const APawn* OnFoot = UGameplayStatics::GetPlayerPawn(Context.GetWorld(), 0); OnFoot && OnFoot->IsA<ACharacter>())
		{
			GTPStreetThings::FThing& Him = InRoad.emplace_back();
			Him.X = static_cast<float>(OnFoot->GetActorLocation().X);
			Him.Y = static_cast<float>(OnFoot->GetActorLocation().Y);
			Him.HalfLength = Him.HalfWidth = 25.f;
		}
	}
	const GTPRoadSide::FPlaces* const RoadSides = WaitRoom ? Crowd->GetRoadSides() : nullptr;
	GTPRoadSide::FRoom& SideRoom = Crowd->GetRoadSideRoom();
	if (RoadSides)
	{
		SideRoom.NewStep(RoadSides->Get().size());
	}
	int32 AtSides = 0, Crossed[4] = {0, 0, 0, 0};
	double SideSeconds = 0.0;
	Crowd->StartPutting();
	Query.ForEachEntityChunk(Context, [this, Crowd, &Graph, &Settings, Player, Recycle, Now, &Waiting, &OnCrossing, &GaveUp, &LongestWait,
		&CarBoxes, &RoundCar, &AtCar, &InCar, &BackAtCar, &SteppedOut, &GroundRefused, &HeldOut, bCarBody, &High, &UnderSomething, &Highest, PlayerGround, &Standers, bStanders,
		&FastCars, bDodge, WaitRoom, DodgeWithin, &InWay, &Leapt, &Ran, &HeldAtKerb, &OnRoad, bTellDrivers, bTellAll,
		Things, &NoThings, bLife, bEase, &PastThings, &Scratch, &RoundThing, &NoWayPast,
		bRounds, &Roadway, &RoundRules, &MayGo, &RoadSettings, &Rounds, &GoingRound, &RoundSeconds, &InRoad,
		RoadSides, &SideRoom, &AtSides, &Crossed, &SideSeconds](FMassExecutionContext& Chunk)
	{
		const float Dt = Chunk.GetDeltaTimeSeconds();
		const TArrayView<FGTPCrowdWalkerFragment> Walkers = Chunk.GetMutableFragmentView<FGTPCrowdWalkerFragment>();
#if WITH_GTP_MASSTRAFFIC
		// Epic's traffic obstacle: where the person is and how fast they go, for MassTraffic
		// (UMassTrafficFindObstaclesProcessor binds an obstacle to the car behind it on the nearby
		// lanes, UpdateDistanceToNearestObstacle brakes that car for it). The tag is worn on a
		// crossing only: on the sidewalk a car passing 2 m away would brake for nothing, and every
		// obstacle costs a lane search a frame. Adding or removing it moves the person to another
		// chunk at the end of the phase, once per crossing. Who waits at the kerb for a car does not
		// wear it: the car would wait for them as they wait for it.
		const TArrayView<FTransformFragment> Transforms = Chunk.GetMutableFragmentView<FTransformFragment>();
		const TArrayView<FMassVelocityFragment> Velocities = Chunk.GetMutableFragmentView<FMassVelocityFragment>();
		const bool bObstacleChunk = Chunk.DoesArchetypeHaveTag<FMassTrafficObstacleTag>();
		auto Publish = [&Chunk, &Graph, &Transforms, &Velocities, bObstacleChunk](int32 Index, const FGTPCrowdWalkerFragment& W, const FVector& Velocity, bool bWaitingAtKerb)
		{
			if (Transforms.IsEmpty() || Velocities.IsEmpty())
			{
				return;
			}
			const bool bOnCrossing = !bWaitingAtKerb && W.Walker.Edge >= 0 && W.Walker.Edge < static_cast<int>(Graph.Edges.size())
				&& Graph.Edges[W.Walker.Edge].Kind == GTPWalk::EKind::Crossing;
			Transforms[Index].GetMutableTransform() = FTransform(FRotator(0.f, W.Yaw, 0.f), FVector(W.Location.X, W.Location.Y, W.GroundZ));
			Velocities[Index].Value = Velocity;
			if (bOnCrossing && !bObstacleChunk)
			{
				Chunk.Defer().AddTag<FMassTrafficObstacleTag>(Chunk.GetEntity(Index));
			}
			else if (!bOnCrossing && bObstacleChunk)
			{
				Chunk.Defer().RemoveTag<FMassTrafficObstacleTag>(Chunk.GetEntity(Index));
			}
		};
#endif
		for (int32 Index = 0; Index < Chunk.GetNumEntities(); ++Index)
		{
			FGTPCrowdWalkerFragment& W = Walkers[Index];
			if (W.Walker.Edge < 0)
			{
				// Not placed yet (no room on a walkway near the player at spawn): try again.
				if (Crowd->PutBack(W, Rng))
				{
					Crowd->CountPerson(W.Walker);
				}
#if WITH_GTP_MASSTRAFFIC
				Publish(Index, W, FVector::ZeroVector, false);
#endif
				continue;
			}
			// Beside somebody who leads the way (GTPPairs.h), he neither chooses his own nor waits for himself.
			GTPErrand::FMoved WithHim;
			const bool bWith = Crowd->WalkWith(W, Dt, Now, CarBoxes, WithHim);
			Crowd->HoldPair(W);
			// About to step onto a crossing: is a car about to go over it, and is it this crossing's turn to walk?
			// And a car that comes fast keeps at the kerb even somebody who runs from something (GTPWalk::Step).
			bool bCrossingUnsafe = false;
			bool bCrossingDangerous = false;
			int32 StepsOnto = !bWith && Graph.IsValidEdge(W.Walker.Edge) && Graph.Edges[W.Walker.Edge].Kind == GTPWalk::EKind::Crossing && W.Walker.S < 30.f ? W.Walker.Edge : INDEX_NONE;
			if (WaitRoom && !bWith && StepsOnto == INDEX_NONE && !W.Errand.IsOn())
			{
				StepsOnto = GTPWalk::LookAhead(Graph, W.Walker, Rng, Settings);
			}
			if (StepsOnto != INDEX_NONE)
			{
				bCrossingUnsafe = Crowd->MustWait(StepsOnto, W, StepsOnto != W.Walker.Edge ? Graph.KerbBefore(W.Walker.Edge, W.Walker.bForward) : 0.f, Now);
				bCrossingDangerous = bDodge && (Crowd->GetCrossingCars(StepsOnto) & UGTPCrowdSubsystem::CrossingHasCarDangerous) != 0;
				// His kerb is before another road that the same light holds: the green man has to last for both.
				const int32 Between = RoadSides && StepsOnto != W.Walker.Edge ? RoadSides->BeforeCrossing(Graph, W.Walker) : INDEX_NONE;
				const int32 BetweenRoad = static_cast<int32>(Graph.Edges.size()) + Between;
				if (Between != INDEX_NONE && !bCrossingUnsafe && Crowd->HaveSameLight(StepsOnto, BetweenRoad))
				{
					bCrossingUnsafe = Crowd->MustWait(BetweenRoad, W, Graph.KerbBefore(W.Walker.Edge, W.Walker.bForward), Now);
				}
			}
			// A car that comes fast at him, or that his walk would take him in front of: out of its way, the one
			// that will be on him first (GTPWalk::ComesAt and Dodge). The player's car knocks down whoever stays.
			{
				const GTPWalk::FFastCar* Coming = nullptr;
				float ComingSide = 0.f, ComingSeconds = 0.f;
				for (const GTPWalk::FFastCar& Fast : FastCars)
				{
					if (FMath::Square(Fast.Location.X - W.Location.X) + FMath::Square(Fast.Location.Y - W.Location.Y) > DodgeWithin)
					{
						continue;
					}
					float Side = 0.f, Seconds = 0.f;
					if (GTPWalk::ComesAt(Graph, W.Walker, Fast, Settings, Side, Seconds) && (!Coming || Seconds < ComingSeconds))
					{
						Coming = &Fast;
						ComingSide = Side;
						ComingSeconds = Seconds;
					}
				}
				if (Coming)
				{
					const GTPWalk::FDodgeResult Dodged = GTPWalk::Dodge(Graph, W.Walker, *Coming, ComingSide, ComingSeconds, Settings, Rng, Dt);
					InWay += Dodged.What != GTPWalk::EDodge::None ? 1 : 0;
					Leapt += Dodged.bStarted && Dodged.What == GTPWalk::EDodge::Sideways ? 1 : 0;
					Ran += Dodged.bStarted && Dodged.What == GTPWalk::EDodge::Along ? 1 : 0;
				}
				else
				{
					W.Walker.DodgeReact = -1.f;
				}
			}
			// At a window, with his phone or with others: he goes to his spot and stands there, unless a car or a fright
			// has just come before it.
			GTPErrand::FMoved Moved;
			// Sent back by a blow: his place waits, wherever he was going.
			const bool bSentBack = W.Staggers > 0.f;
			W.Staggers = FMath::Max(0.f, W.Staggers - Dt);
			bool bAtErrand = bLife && GTPErrand::Walk(Graph, W.Walker, W.Errand, W.Aside, bSentBack ? 0.f : Settings.WalkSpeed * W.Walker.SpeedScale, Dt, Crowd->GetErrands(), Moved);
			if (bWith && !bAtErrand)
			{
				bAtErrand = true;
				Moved = WithHim;
			}
			// Or a car stands on his crossing, which is too narrow to pass it: over the road round it (GTPRoundCar.h).
			const bool bOnRoad = bRounds && Graph.IsValidEdge(W.Walker.Edge) && (Graph.Edges[W.Walker.Edge].Kind == GTPWalk::EKind::Crossing
				|| Roadway.IsOn(GTPWalk::FPoint{static_cast<float>(W.Location.X), static_cast<float>(W.Location.Y)}, 0.f));
			if (bAtErrand || W.Walker.WaitSlot >= 0 || !bRounds)
			{
				W.Round.End();
			}
			else if (bOnRoad && (W.Round.IsOn() || W.Walker.BlockedTime > 0.f || W.Walker.HeldTime > 0.f))
			{
				const double RoundBegan = FPlatformTime::Seconds();
				GTPRoundCar::FMoved Round;
				if (GTPRoundCar::Take(Graph, W.Walker, W.Round, W.Aside, InRoad, MayGo, Settings.WalkSpeed * W.Walker.SpeedScale, Dt, RoundRules, Round, Rounds))
				{
					bAtErrand = true;
					Moved.Way = Round.Way;
					Moved.Speed = Round.Speed;
					++GoingRound;
				}
				RoundSeconds += FPlatformTime::Seconds() - RoundBegan;
			}
			const GTPWalk::FSettings& CarRules = bOnRoad ? RoadSettings : Settings;
			// A car standing in the way: round it on the walkway, never through it; right in front of it he stands
			// (GTPWalk::AvoidBox). Not for somebody who stands for another reason (hands up, a window, a crash).
			GTPWalk::EAround Around = GTPWalk::EAround::Clear;
			// Nor for who has his place at a kerb: the cars before him are on the road he waits to cross.
			// The one whose driver waits for him while he waits for it: out of its way (GTPWalk::StepOutOfWay).
			const bool bWasOut = W.Walker.bOut;
			GTPWalk::FPoint Beside{W.Aside.X, W.Aside.Y};
			const bool bStepsOut = !bAtErrand && (bWasOut || W.Walker.AtCarTime > 0.f || Crowd->HasCarThatComes()) && GTPWalk::StepOutOfWay(Graph, W.Walker, CarBoxes.GetData(), CarBoxes.Num(), Settings, Dt, &Beside);
			W.Aside.X = Beside.X;
			W.Aside.Y = Beside.Y;
			SteppedOut += bStepsOut && !bWasOut ? 1 : 0;
			// Where his walkway goes over a road without a crossing, he waits as at one (GTPRoadSide.h).
			int32 RoadSide = INDEX_NONE;
			float SideFar = 0.f;
			bool bAtSide = false;
			if (RoadSides)
			{
				const double SideBegan = FPlatformTime::Seconds();
				if (!bAtErrand && !W.Errand.IsOn() && !bStepsOut && !bOnRoad && W.Walker.Pause <= 0.f && W.Walker.DodgeTimeLeft <= 0.f && W.Walker.DodgeReact < 0.f
					&& W.Walker.FleeTimeLeft <= 0.f && W.Walker.Down <= 0.f && W.Walker.WaitSlot < 0)
				{
					RoadSide = RoadSides->Ahead(Graph, W.Walker, 450.f, SideFar);
				}
				const int32 SideRoad = static_cast<int32>(Graph.Edges.size()) + RoadSide;
				const bool bGivesUp = W.Walker.CrossingWait >= Settings.CrossingWaitMax;
				if (RoadSide != INDEX_NONE && !bGivesUp && Crowd->MustWait(SideRoad, W, SideFar, Now))
				{
					bAtSide = GTPRoadSide::Holds(Graph, W.Walker, W.Stand, SideRoom, RoadSide, SideFar, W.Own, Dt, Settings);
				}
				else
				{
					GTPRoadSide::Leave(Graph, W.Walker, W.Stand);
				}
				AtSides += bAtSide ? 1 : 0;
				if (!bAtSide && W.Walker.WaitSlot < 0 && (RoadSide != INDEX_NONE ? !bGivesUp : StepsOnto == INDEX_NONE))
				{
					W.Walker.CrossingWait = 0.f;
				}
				SideSeconds += FPlatformTime::Seconds() - SideBegan;
			}
			if (!bAtErrand && !bStepsOut && !bAtSide && W.Walker.Pause <= 0.f && W.Walker.DodgeTimeLeft <= 0.f && W.Walker.WaitSlot < 0)
			{
				for (const GTPWalk::FCarBox& Car : CarBoxes)
				{
					const double Reach = static_cast<double>(Car.HalfLength) + Settings.CarLookAhead + 150.0;
					if (FMath::Square(Car.Center.X - W.Location.X) + FMath::Square(Car.Center.Y - W.Location.Y) > FMath::Square(Reach))
					{
						continue;
					}
					const bool bWasForward = W.Walker.bForward;
					const GTPWalk::EAround This = GTPWalk::AvoidBox(Graph, W.Walker, Car, CarRules, Dt);
					BackAtCar += W.Walker.bForward != bWasForward ? 1 : 0;
					if (This == GTPWalk::EAround::Wait)
					{
						Around = This;
						break;
					}
					Around = static_cast<int>(This) > static_cast<int>(Around) ? This : Around;
				}
			}
			if (bOnRoad && Around != GTPWalk::EAround::Wait)
			{
				// The car has gone, or he is past it: he does not count what he waited for it before the next one.
				W.Walker.BlockedTime = FMath::Max(0.f, W.Walker.BlockedTime - Dt);
			}
			RoundCar += Around == GTPWalk::EAround::Around ? 1 : 0;
			AtCar += Around == GTPWalk::EAround::Wait ? 1 : 0;
			InCar += Around == GTPWalk::EAround::Inside ? 1 : 0;
			const float WaitedBefore = W.Walker.CrossingWait;
			const GTPWalk::FWalker BeforeStep = W.Walker;
			GTPWalk::FStepResult R = bAtErrand || bStepsOut || bAtSide || bSentBack || Around == GTPWalk::EAround::Wait ? GTPWalk::FStepResult() : GTPWalk::Step(Graph, W.Walker, Dt, Rng, Settings, bCrossingUnsafe, bCrossingDangerous, WaitRoom);
			R.bWaitingToCross |= bAtSide;
			if (W.Walker.FleeTimeLeft <= 0.f)
			{
				if (StepsOnto != INDEX_NONE && W.Walker.Edge == StepsOnto && BeforeStep.Edge != StepsOnto)
				{
					++Crossed[static_cast<int32>(Crowd->HowHeCrosses(StepsOnto, W))];
				}
				else if (RoadSide != INDEX_NONE && R.bMoving && R.Speed * Dt >= SideFar)
				{
					++Crossed[static_cast<int32>(Crowd->HowHeCrosses(static_cast<int32>(Graph.Edges.size()) + RoadSide, W))];
				}
			}
			R.bStandsAside |= bStepsOut;
			if (bCarBody && !bAtErrand && !bStepsOut)
			{
				bool bHeld = false;
				for (const GTPWalk::FCarBox& Car : CarBoxes)
				{
					const double Reach = static_cast<double>(Car.HalfLength) + Car.HalfWidth + 200.0;
					if (FMath::Square(Car.Center.X - W.Location.X) + FMath::Square(Car.Center.Y - W.Location.Y) < FMath::Square(Reach))
					{
						bHeld |= GTPWalk::HoldOutOfCar(Graph, W.Walker, BeforeStep, Car, Settings, Dt);
					}
				}
				W.Walker.HeldTime = bHeld ? W.Walker.HeldTime + Dt : FMath::Max(0.f, W.Walker.HeldTime - Dt);
				if (bHeld)
				{
					++HeldOut;
					R.Speed = 0.f;
					R.bMoving = false;
					if (W.Walker.HeldTime >= CarRules.CarWaitSeconds && W.Walker.Pause <= 0.f)
					{
						W.Walker.HeldTime = 0.f;
						GTPWalk::TurnBack(Graph, W.Walker);
						++BackAtCar;
					}
				}
			}
			if (R.bWaitingToCross)
			{
				++Waiting;
				HeldAtKerb += R.bFleeing && bCrossingDangerous ? 1 : 0;
				LongestWait = FMath::Max(LongestWait, W.Walker.CrossingWait);
				GaveUp += WaitedBefore < Settings.CrossingWaitMax && W.Walker.CrossingWait >= Settings.CrossingWaitMax ? 1 : 0;
			}
			else if (Graph.IsValidEdge(W.Walker.Edge) && Graph.Edges[W.Walker.Edge].Kind == GTPWalk::EKind::Crossing)
			{
				++OnCrossing;
			}
			GTPWalk::FPoint P, D;
			GTPWalk::Locate(Graph, W.Walker, P, D);
			if (bAtErrand)
			{
				P.X += W.Aside.X;
				P.Y += W.Aside.Y;
				R.Speed = Moved.Speed;
				const float Heading = FMath::DegreesToRadians(W.Yaw);
				D = FMath::Abs(Moved.Way.X) + FMath::Abs(Moved.Way.Y) > 0.1f ? Moved.Way : GTPWalk::FPoint{FMath::Cos(Heading), FMath::Sin(Heading)};
			}
			else if (bStepsOut)
			{
				P.X += W.Aside.X;
				P.Y += W.Aside.Y;
			}
			else if (Things || bLife)
			{
				// Beside his place where a bench, a bin or a post stands on it.
				const GTPWalk::FEdge& Edge = Graph.Edges[W.Walker.Edge];
				GTPWalk::FPoint Middle, Along;
				GTPWalk::SampleEdge(Edge, W.Walker.bForward ? W.Walker.S : Edge.Length - W.Walker.S, Middle, Along);
				const float Side = (P.X - Middle.X) * D.Y - (P.Y - Middle.Y) * D.X;
				GTPStreetThings::Step(Things ? *Things : NoThings, W.Aside, P, D, R.Speed, Side, Edge.Width * 0.5f, Dt, PastThings, Scratch, bLife ? &Crowd->GetStandingPeople() : nullptr);
				P.X += W.Aside.X;
				P.Y += W.Aside.Y;
				RoundThing += W.Aside.IsAside() ? 1 : 0;
				NoWayPast += W.Aside.bNoWay ? 1 : 0;
			}
			// Who hits back comes at the player, turned to him, while his walk waits (GTPNature::ComeAt).
			W.Speed = bSentBack ? 0.f : W.Act.Do == GTPNature::EDo::Fight && !R.bMoving ? W.Act.Comes : R.Speed;
			const FVector Previous = W.Location;
			if (R.bStandsAside)
			{
				// Out of a car's way he moves across his walkway, not along it: turned the way he goes and at the speed
				// he goes, a run to the side; then he stands as he is until the car has passed.
				const FVector2D Step2D(P.X - Previous.X, P.Y - Previous.Y);
				const float StepLength = static_cast<float>(Step2D.Size());
				if (Dt > UE_KINDA_SMALL_NUMBER && StepLength > 20.f * Dt)
				{
					W.Speed = FMath::Min(StepLength / Dt, 700.f);
					D = GTPWalk::FPoint{static_cast<float>(Step2D.X) / StepLength, static_cast<float>(Step2D.Y) / StepLength};
				}
				else
				{
					W.Speed = 0.f;
					D = GTPWalk::FPoint{FMath::Cos(FMath::DegreesToRadians(W.Yaw)), FMath::Sin(FMath::DegreesToRadians(W.Yaw))};
				}
			}
			else if (Settings.bPurpose && R.bMoving)
			{
				D = GTPWalk::WayGone(GTPWalk::FPoint{static_cast<float>(Previous.X), static_cast<float>(Previous.Y)}, P, D, Dt, W.Speed);
			}
			else if (bLife && !bAtErrand && W.Walker.Pause > 0.f)
			{
				// Who stops for an accident or a gun looks at it, from where he is seen.
				D = GTPWalk::Facing(Graph, W.Walker, GTPWalk::FPoint{W.Aside.X + W.Beside.X, W.Aside.Y + W.Beside.Y});
			}
			const float Target = FMath::RadiansToDegrees(FMath::Atan2(D.Y, D.X));
			if (bEase)
			{
				// On the spot, along a corner, and running from something.
				const bool bStill = W.Speed <= 0.f;
				const bool bHurries = W.Walker.FleeTimeLeft > 0.f || W.Walker.DodgeTimeLeft > 0.f;
				W.Yaw = FMath::UnwindDegrees(GTPGait::TurnTo(W.Yaw, Target, Dt, bStill && !bHurries ? 4.f : 8.f, bHurries ? 720.f : bStill ? 170.f : 330.f));
			}
			else
			{
				W.Yaw = FMath::RInterpTo(FRotator(0.f, W.Yaw, 0.f), FRotator(0.f, Target, 0.f), Dt, bAtErrand && Moved.Speed <= 0.f ? 4.f : 8.f).Yaw;
			}
			W.Location = FVector(P.X, P.Y, 0.f);
			// Too far from the player: put back around him, or, without room there, left to walk on where he is.
			Crowd->TellPair(W, Now);
			if (!bWith && FVector::Dist2D(W.Location, Player) > Recycle && Crowd->PutBack(W, Rng))
			{
				GTPWalk::Locate(Graph, W.Walker, P, D);
			}
			else if (FVector::DistSquared2D(Previous, W.Location) > 2500.f || Rng.Next() < Dt * 0.5f)
			{
				// New ground height after a long step and, now and then, as the ground changes along the walk. Something
				// more than 40 cm higher than the ground 60 cm behind him is not ground (a bench, a planter, a parked
				// car that is part of the town): he does not step up onto it. Stairs and ramps rise less than that.
				// The ground is looked for from head height above his own: what hangs higher is never met, and what
				// stands on the ground under him (a bench, a bin) is left for the ground beneath it (GroundUnder).
				// Once the height of his walkway is known it is looked for from there: nothing led him to a wrong one.
				bool bUnder = false, bKnown = false;
				const float Ground = Crowd->GroundOf(W, false, bKnown, &bUnder);
				UnderSomething += bUnder ? 1 : 0;
				if (!bKnown && Ground > W.GroundZ + 40.f && Ground > Crowd->GroundUnder(W.Location - FVector(D.X, D.Y, 0.f) * 60.f, W.GroundZ, 150.f) + 40.f)
				{
					++GroundRefused;
				}
				else
				{
					W.GroundZ = Ground;
				}
			}
			Crowd->CountPerson(W.Walker);
			if (bTellDrivers && !R.bWaitingToCross && W.Walker.Down <= 0.f && Graph.IsValidEdge(W.Walker.Edge) && (bTellAll || Graph.Edges[W.Walker.Edge].Kind == GTPWalk::EKind::Crossing))
			{
				// On his pavement he counts only where he is, for a car whose body would touch him: four in ten of the places
				// where a walkway of the map goes over a lane are no crossing.
				const bool bCrosses = GTPWalk::IsOnRoad(Graph, W.Walker);
				const FVector Way = bCrosses ? FVector(D.X, D.Y, 0.f).GetSafeNormal2D() * W.Speed * 0.01 : FVector::ZeroVector;
				const char* const Does = bStepsOut ? "stands aside for a car" : bAtErrand ? "is at something" : Around == GTPWalk::EAround::Wait ? "stands at a car" : W.Walker.HeldTime > 0.f && !R.bMoving ? "is held back by a car"
					: W.Walker.Pause > 0.f ? "has stopped" : W.Speed <= 5.f ? "stands" : "walks";
				OnRoad.push_back({static_cast<float>(W.Location.X * 0.01), static_cast<float>(W.Location.Y * 0.01), static_cast<float>(Way.X), static_cast<float>(Way.Y), Chunk.GetEntity(Index).Index, Does, bStepsOut || !bCrosses});
			}
			// For the log: somebody standing well above the player's ground near him walks in the air or on something.
			if (W.GroundZ > PlayerGround + 150.f && FVector::DistSquared2D(W.Location, Player) < FMath::Square(6000.0))
			{
				++High;
				Highest = FMath::Max(Highest, W.GroundZ - PlayerGround);
			}
			if (bStanders && FVector::DistSquared2D(W.Location, Player) < FMath::Square(6000.0))
			{
				Standers.push_back({static_cast<float>(W.Location.X), static_cast<float>(W.Location.Y), W.GroundZ});
			}
#if WITH_GTP_MASSTRAFFIC
			Publish(Index, W, FVector(D.X, D.Y, 0.f).GetSafeNormal2D() * W.Speed, R.bWaitingToCross);
#endif
		}
	});
	GTPStreetPeople::Tell(Context.GetWorld(), MoveTemp(OnRoad));
	Crowd->EndPutting(FPlatformTime::Seconds() - Started);
	Crowd->ReportCrossings(Waiting, OnCrossing, LongestWait, GaveUp);
	Crowd->ReportCars(RoundCar, AtCar, InCar, BackAtCar, SteppedOut, GroundRefused);
	Crowd->ReportHeldOut(HeldOut);
	Crowd->ReportLights(Crossed[1], Crossed[2], Crossed[3], AtSides, SideSeconds * 1000.0);
	Crowd->ReportRounds(Rounds, GoingRound, RoundSeconds * 1000.0);
	Crowd->ReportThings(RoundThing, NoWayPast);
	Crowd->ReportGround(High, Highest, UnderSomething);
	if (bStanders)
	{
		Crowd->ReportStanders(Standers, Now);
	}
	Crowd->ReportDodges(InWay, Leapt, Ran, HeldAtKerb);
}

UGTPCrowdRepresentationProcessor::UGTPCrowdRepresentationProcessor()
	: Query(*this)
{
	ExecutionFlags = static_cast<int32>(EProcessorExecutionFlags::All);
	ExecutionOrder.ExecuteAfter.Add(UGTPCrowdMoveProcessor::StaticClass()->GetFName());
	bRequiresGameThreadExecution = true;
}

void UGTPCrowdRepresentationProcessor::ConfigureQueries(const TSharedRef<FMassEntityManager>& EntityManager)
{
	Query.AddRequirement<FGTPCrowdWalkerFragment>(EMassFragmentAccess::ReadOnly);
	Query.AddRequirement<FGTPCrowdLookFragment>(EMassFragmentAccess::ReadWrite);
	Query.AddTagRequirement<FGTPCrowdTag>(EMassFragmentPresence::All);
	Query.RegisterWithProcessor(*this);
}

void UGTPCrowdRepresentationProcessor::Execute(FMassEntityManager& EntityManager, FMassExecutionContext& Context)
{
	UGTPCrowdSubsystem* Crowd = Context.GetWorld() ? Context.GetWorld()->GetSubsystem<UGTPCrowdSubsystem>() : nullptr;
	if (!Crowd || !Crowd->GetInstances(0))
	{
		return;
	}
	const float YawOffset = Crowd->GetMeshYawOffset();
	const FVector BaseScale = Crowd->GetBaseScale();
	// No stand-in near the player: a still mannequin a few metres from the camera is what the far mesh must never be
	// (video of gate 62: more people fled round the player than there were full characters).
	const FVector Player = Crowd->GetPlayerLocation();
	const double TooNear = FMath::Square(static_cast<double>(Crowd->GetStandInMinDistance()));
	const bool bMoves = Crowd->HasFarPeople();
	const GTPFarPeople::FClip Standing = Crowd->GetFarIdle();
	const GTPFarPeople::FClip Walking = Crowd->GetFarWalk();
	const float FrameRate = Crowd->GetFarFrameRate();
	const float ClipSpeed = Crowd->GetFarWalkSpeed();
	const double Now = Context.GetWorld()->GetTimeSeconds();
	const double HairWithin = FMath::Square(static_cast<double>(Crowd->GetFarHairWithin()));
	const GTPFarPeople::FSending& Sending = Crowd->GetFarSending();
	const GTPFarPeople::FEye Eye = Crowd->GetFarEye();
	const FTransform PutAway(FRotator::ZeroRotator, FVector(0.f, 0.f, -100000.f), FVector(0.01f));
	int32 WalkingCount = 0, StandingCount = 0, ChangedCount = 0, HairShown = 0;
	int32 BodiesSent = 0, HairSent = 0, People = 0;
	Query.ForEachEntityChunk(Context, [&](FMassExecutionContext& Chunk)
	{
		const TConstArrayView<FGTPCrowdWalkerFragment> Walkers = Chunk.GetFragmentView<FGTPCrowdWalkerFragment>();
		const TArrayView<FGTPCrowdLookFragment> Looks = Chunk.GetMutableFragmentView<FGTPCrowdLookFragment>();
		for (int32 Index = 0; Index < Chunk.GetNumEntities(); ++Index)
		{
			const FGTPCrowdWalkerFragment& W = Walkers[Index];
			FGTPCrowdLookFragment& L = Looks[Index];
			UInstancedStaticMeshComponent* Body = Crowd->GetInstances(L.FarBody, L.Wardrobe);
			if (L.InstanceIndex == INDEX_NONE || W.Walker.Edge < 0 || !Body)
			{
				continue;
			}
			if (L.DressedFor != W.Visits && !L.bNear)
			{
				L.DressedFor = W.Visits;
				if (Crowd->DressesApart())
				{
					Crowd->DressApart(L, W.Location);
					// Told again below, with what he does.
					L.bFarPlaying = false;
				}
			}
			const bool bHidden = L.bNear || FVector::DistSquared2D(W.Location, Player) < TooNear;
			const GTPBodyKinds::FSize Size = GTPBodyKinds::FarSizeOf(L.Size, L.Build);
			const FTransform Transform = bHidden ? PutAway : FTransform(FRotator(0.f, W.Yaw + YawOffset, 0.f), FVector(W.Location.X, W.Location.Y, W.GroundZ), BaseScale * FVector(Size.Side, Size.Front, Size.Up));
			// His hair goes with him, moved by the same numbers in its own material; put away once when he is near or far off.
			UInstancedStaticMeshComponent* Hair = bMoves ? Crowd->GetFarHair(L) : nullptr;
			const bool bHairHere = Hair && !bHidden && FVector::DistSquared2D(W.Location, Player) < HairWithin;
			const bool bHairNew = bHairHere && !L.bHairShown;
			// Sent when it shows, body and hair together: a head never leaves its hair behind (GTPFarPeople::MustSend).
			GTPFarPeople::FDrawn Drawn;
			Drawn.X = static_cast<float>(W.Location.X);
			Drawn.Y = static_cast<float>(W.Location.Y);
			Drawn.Z = static_cast<float>(W.GroundZ);
			Drawn.Yaw = W.Yaw;
			Drawn.Side = Size.Side;
			Drawn.Up = Size.Up;
			Drawn.bThere = !bHidden;
			Drawn.bEver = true;
			const bool bSend = bHairNew || GTPFarPeople::MustSend(Sending, Eye, L.FarSent, Drawn);
			++People;
			if (bSend)
			{
				L.FarSent = Drawn;
				Body->UpdateInstanceTransform(L.InstanceIndex, Transform, true, false, true);
				++BodiesSent;
			}
			if (Hair && (bHairHere ? bSend : L.bHairShown))
			{
				Hair->UpdateInstanceTransform(L.HairInstance, bHairHere ? Transform : PutAway, true, false, true);
				++HairSent;
			}
			L.bHairShown = bHairHere;
			HairShown += bHairHere ? 1 : 0;
			if (!bMoves || bHidden)
			{
				continue;
			}
			const auto TellHair = [&L, Hair]()
			{
				const TArray<float, TInlineAllocator<GTPFarPeople::CustomFloats>> Told{L.FarPlayback.FirstFrame, L.FarPlayback.Frames, L.FarPlayback.Rate, L.FarPlayback.Looping, L.FarPlayback.StartTime};
				Hair->SetCustomData(L.HairInstance, Told, false);
			};
			// What he does, told to the material only when it changes (GTPFarPeople.h). Who runs away walks very fast:
			// there is no run in the textures.
			const bool bStands = W.Speed < GTPFarPeople::StandingSpeed;
			(bStands ? StandingCount : WalkingCount)++;
			const GTPFarPeople::FClip& Clip = bStands ? Standing : Walking;
			const float Rate = bStands ? 1.f : GTPFarPeople::WalkRate(W.Speed, ClipSpeed, Size.Front);
			if (L.bFarPlaying && !GTPFarPeople::MustChange(L.FarPlayback, Clip, Rate))
			{
				if (bHairNew)
				{
					TellHair();
				}
				continue;
			}
			const float Phase = L.bFarPlaying ? GTPFarPeople::PhaseAt(L.FarPlayback, Now, FrameRate) : GTPFarPeople::FirstPhase(L.InstanceIndex);
			L.FarPlayback = GTPFarPeople::Play(Clip, Rate, Phase, Now, FrameRate);
			L.bFarPlaying = true;
			++ChangedCount;
			TArray<float, TInlineAllocator<GTPWinterClothes::CustomFloats>> Told{L.FarPlayback.FirstFrame, L.FarPlayback.Frames, L.FarPlayback.Rate, L.FarPlayback.Looping, L.FarPlayback.StartTime};
			if (Crowd->TellsClothes())
			{
				const GTPPersonColours::FColour& Top = L.Outfit.Top;
				const GTPPersonColours::FColour& Bottom = L.Outfit.Bottom;
				Told.Append({Top.R, Top.G, Top.B, Bottom.R, Bottom.G, Bottom.B});
			}
			Body->SetCustomData(L.InstanceIndex, Told, false);
			if (bHairHere)
			{
				TellHair();
			}
		}
	});
	if (bMoves)
	{
		Crowd->ReportFar(WalkingCount, StandingCount, ChangedCount, HairShown);
		Crowd->ReportSent(BodiesSent, HairSent, People);
	}
}

// ---------------------------------------------------------------- near people (full characters)

void UGTPCrowdSubsystem::DressApart(FGTPCrowdLookFragment& Look, const FVector& Where)
{
	constexpr double Round = 2500.0;
	TArray<const GTPWinterClothes::FOutfit*, TInlineAllocator<48>> Others;
	for (int32 Index = 0; Index < Entities.Num(); ++Index)
	{
		const FGTPCrowdWalkerFragment* Person = WalkerOf(Index);
		const FGTPCrowdLookFragment* Theirs = Person && Person->Walker.Edge >= 0 && FVector::DistSquared2D(Person->Location, Where) < Round * Round ? LookOf(Index) : nullptr;
		if (Theirs && Theirs != &Look)
		{
			Others.Add(&Theirs->Outfit);
		}
	}
	int32 Fewest = MAX_int32;
	for (int32 Try = 0; Try < GTPWinterClothes::OutfitTries && Fewest > 0; ++Try)
	{
		const GTPWinterClothes::FOutfit Drawn = GTPWinterClothes::OutfitOf(100000u + DressedAnew++, Look.FarBody == 1, bLessBlack);
		int32 Alike = 0;
		for (const GTPWinterClothes::FOutfit* Other : Others)
		{
			Alike += GTPWinterClothes::AreAlike(Drawn, *Other) ? 1 : 0;
		}
		AlikeAvoided += Alike > 0 && Try + 1 < GTPWinterClothes::OutfitTries ? 1 : 0;
		if (Alike < Fewest)
		{
			Fewest = Alike;
			Look.Outfit = Drawn;
		}
	}
}

bool UGTPCrowdSubsystem::WearsHis(int32 Slot, const GTPWinterClothes::FOutfit& Outfit) const
{
	if (!bWinter || !NearOutfit.IsValidIndex(Slot))
	{
		return true;
	}
	const GTPWinterClothes::FOutfit& Worn = NearOutfit[Slot];
	return Worn.TopIs == Outfit.TopIs && Worn.BottomIs == Outfit.BottomIs && FMath::IsNearlyEqual(Worn.Top.G, Outfit.Top.G) && FMath::IsNearlyEqual(Worn.Bottom.G, Outfit.Bottom.G);
}

bool UGTPCrowdSubsystem::WouldBeDouble(int32 Slot, const FVector& Where, const GTPWinterClothes::FOutfit& Outfit) const
{
	if (!bWinter || !bLessBlack || !NearTop.IsValidIndex(Slot))
	{
		return false;
	}
	for (int32 Other = 0; Other < NearEntity.Num(); ++Other)
	{
		if (Other != Slot && NearEntity[Other] != INDEX_NONE && NearActors[Other] && NearTop[Other] == NearTop[Slot]
			&& FVector::DistSquared2D(NearActors[Other]->GetActorLocation(), Where) < FMath::Square(1500.0) && GTPWinterClothes::AreAlike(NearOutfit[Other], Outfit))
		{
			return true;
		}
	}
	return false;
}

void UGTPCrowdSubsystem::SayClothes() const
{
	if (!bWinter)
	{
		return;
	}
	int32 People = 0, AllDark = 0, Alike = 0;
	for (int32 Slot = 0; Slot < NearEntity.Num(); ++Slot)
	{
		if (NearEntity[Slot] == INDEX_NONE || !NearActors.IsValidIndex(Slot) || !NearActors[Slot] || !NearOutfit.IsValidIndex(Slot))
		{
			continue;
		}
		++People;
		AllDark += GTPWinterClothes::IsAllDark(NearOutfit[Slot]) ? 1 : 0;
		for (int32 Other = 0; Other < Slot; ++Other)
		{
			Alike += NearEntity[Other] != INDEX_NONE && NearActors[Other] && FVector::Dist2D(NearActors[Slot]->GetActorLocation(), NearActors[Other]->GetActorLocation()) < 800.0
				&& GTPWinterClothes::AreAlike(NearOutfit[Slot], NearOutfit[Other]) ? 1 : 0;
		}
	}
	GTP_TRACE(LogGTPCrowd, TEXT("crowd: outfits: %d full characters, %d dark from head to foot, %d pairs dressed alike within 8 m; %d outfits passed over for a neighbour's since the start%s"), People, AllDark, Alike,
		AlikeAvoided, bLessBlack ? TEXT("") : TEXT(" (CrowdLessBlack=0: the first list)"));
}

FGTPCrowdWalkerFragment* UGTPCrowdSubsystem::WalkerOf(int32 EntityIndex)
{
	UMassEntitySubsystem* Mass = GetWorld() ? GetWorld()->GetSubsystem<UMassEntitySubsystem>() : nullptr;
	if (!Mass || !Entities.IsValidIndex(EntityIndex))
	{
		return nullptr;
	}
	return Mass->GetMutableEntityManager().GetFragmentDataPtr<FGTPCrowdWalkerFragment>(Entities[EntityIndex]);
}

FGTPCrowdLookFragment* UGTPCrowdSubsystem::LookOf(int32 EntityIndex)
{
	UMassEntitySubsystem* Mass = GetWorld() ? GetWorld()->GetSubsystem<UMassEntitySubsystem>() : nullptr;
	if (!Mass || !Entities.IsValidIndex(EntityIndex))
	{
		return nullptr;
	}
	return Mass->GetMutableEntityManager().GetFragmentDataPtr<FGTPCrowdLookFragment>(Entities[EntityIndex]);
}

void UGTPCrowdSubsystem::SetupNearActors(UWorld& InWorld)
{
	// Assembled characters (City Sample Crowds) use the animations baked for the MetaHuman skeleton.
	{
		// On by default since candidate 43 (gate of candidate 42: game p50 11.49 ms with it, no material error);
		// -CrowdCitySample=0 brings the mannequins of before back, and so does a project without the pack.
		bool Probe = false;
		int32 CitySampleOn = 1;
		FParse::Value(FCommandLine::Get(), TEXT("CrowdCitySample="), CitySampleOn);
		if (!CrowdCharacterRoot.IsEmpty() && CitySampleOn != 0)
		{
			// Asked of the registry, not loaded: loading the male body here pulled its materials in before anything was
			// dressed (suspected of the two packaged "uncooked shader map" errors that come right at this line).
			const FString BodyPath = CrowdCharacterRoot + TEXT("/Male/NormalWeight/Meshes/m_tal_nrw_body.m_tal_nrw_body");
			Probe = FModuleManager::LoadModuleChecked<FAssetRegistryModule>(TEXT("AssetRegistry")).Get().GetAssetByObjectPath(FSoftObjectPath(BodyPath)).IsValid();
		}
		const UAnimSequenceBase* BakedWalk = Probe ? Cast<UAnimSequenceBase>(CrowdWalkAnimation.TryLoad()) : nullptr;
		bAssembled = Probe && BakedWalk;
		if (bAssembled)
		{
			WalkAnimation = CrowdWalkAnimation;
			IdleAnimation = CrowdIdleAnimation;
			RunAnimation = CrowdRunAnimation;
			// The hands-up loop too, when it has been baked for this skeleton (the mannequin's own stays otherwise,
			// and the line at the end of this function says the skeletons differ).
			// Asked of the files, not of the asset registry: the registry of an editor run did not know the loop baked
			// a few minutes before (candidate 46: "ANOTHER SKELETON" with MH_A_HandsUp on the disk).
			const bool bBakedHandsUp = FPackageName::DoesPackageExist(CrowdHandsUpAnimation.GetLongPackageName());
			if (bBakedHandsUp)
			{
				HandsUpAnimation = CrowdHandsUpAnimation;
			}
			UE_LOG(LogGTPCrowd, Log, TEXT("crowd: hands-up loop baked for the City Sample skeleton (%s): %s"), *CrowdHandsUpAnimation.GetLongPackageName(),
				bBakedHandsUp ? TEXT("found") : TEXT("no such package, the mannequin's is used"));
		}
		UE_LOG(LogGTPCrowd, Log, TEXT("crowd: assembled City Sample characters %s (body %s, baked walk %s)"),
			bAssembled ? TEXT("on") : TEXT("off, mannequins"), Probe ? TEXT("found") : TEXT("missing"), BakedWalk ? TEXT("found") : TEXT("missing"));
	}
	// -CrowdOwnLoops=0 keeps the loops baked on the MetaHuman skeleton (to tell one from the other in a test).
	int32 OwnLoops = 1;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdOwnLoops="), OwnLoops);
	if (bAssembled && OwnLoops != 0 && !CrowdSkeletonAnimationFolder.IsEmpty())
	{
		// The loops above are baked on the skeleton of /Game/MetaHumans, the bodies of the pack have their own (same
		// name, another asset). The same loops baked on the pack's skeleton (retarget_player_animations.py with
		// GTP_RTG_TARGET_MESH, prefix CS_) are taken when they are there: an animation on its own skeleton.
		int32 Taken = 0;
		for (FSoftObjectPath* Loop : {&WalkAnimation, &IdleAnimation, &RunAnimation, &HandsUpAnimation})
		{
			const FString Name = Loop->GetAssetName();
			const FString Own = TEXT("CS_") + (Name.StartsWith(TEXT("MH_")) ? Name.RightChop(3) : Name);
			const FString Package = CrowdSkeletonAnimationFolder / Own;
			if (FPackageName::DoesPackageExist(Package))
			{
				*Loop = FSoftObjectPath(Package + TEXT(".") + Own);
				++Taken;
			}
		}
		UE_LOG(LogGTPCrowd, Log, TEXT("crowd: loops baked on the pack's own skeleton (%s/CS_*): %d of 4 taken"), *CrowdSkeletonAnimationFolder, Taken);
	}
	int32 Moves = 1;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdMoves="), Moves);
	const auto LoadMove = [this, Moves](const TCHAR* Name) -> UAnimSequenceBase*
	{
		// Made by tools/pedestrians/make_crowd_animations.py on the skeleton of the pack; the game does without.
		const FString Own = FString(TEXT("CS_")) + Name;
		const FString Package = CrowdSkeletonAnimationFolder / Own;
		return Moves != 0 && bAssembled && !CrowdSkeletonAnimationFolder.IsEmpty() && FPackageName::DoesPackageExist(Package)
			? Cast<UAnimSequenceBase>(FSoftObjectPath(Package + TEXT(".") + Own).TryLoad()) : nullptr;
	};
	Walk = Cast<UAnimSequenceBase>(WalkAnimation.TryLoad());
	Idle = Cast<UAnimSequenceBase>(IdleAnimation.TryLoad());
	Run = Cast<UAnimSequenceBase>(RunAnimation.TryLoad());
	HandsUp = Cast<UAnimSequenceBase>(HandsUpAnimation.TryLoad());
	if (UAnimSequenceBase* Straight = LoadMove(TEXT("M_Neutral_Walk_Loop_F")))
	{
		Walk = Straight;
		// The way each goes on the skeleton of the pack, as make_crowd_animations.py says when it makes them (cm/s).
		WalkFeet[0].Set(206.f);
	}
	if (UAnimSequenceBase* Straight = LoadMove(TEXT("M_Neutral_Run_Loop_F")))
	{
		Run = Straight;
		RunFeet.Set(515.f);
	}
	OtherWalk = LoadMove(TEXT("M_Relaxed_Walk_Loop_F"));
	if (OtherWalk)
	{
		WalkFeet[1].Set(170.f);
	}
	int32 WantOwnWalks = 1;
	GTPCrowdSwitch::Read(TEXT("CrowdOwnWalks"), WantOwnWalks);
	OwnWalks.Reset();
	OwnWalkFeet.Reset();
	bool bWalkThere[GTPBodyKinds::NumWalks] = {};
	int32 WalksFound = 0;
	for (int32 Each = 0; Each < GTPBodyKinds::NumWalks; ++Each)
	{
		const FString Clip = ANSI_TO_TCHAR(GTPBodyKinds::Walks[Each].Clip);
		const FString Package = CrowdCharacterRoot / TEXT("Anims/Loco") / Clip;
		UAnimSequence* Own = WantOwnWalks != 0 && bAssembled && FPackageName::DoesPackageExist(Package)
			? Cast<UAnimSequence>(FSoftObjectPath(Package + TEXT(".") + FPaths::GetBaseFilename(Clip)).TryLoad()) : nullptr;
		if (Own)
		{
			// The clip goes forward by its root, the crowd moves the actor: the root is held where it is.
			Own->bForceRootLock = true;
			++WalksFound;
		}
		bWalkThere[Each] = Own != nullptr;
		OwnWalks.Add(Own);
		GTPGait::FFootSpeed& Feet = OwnWalkFeet.AddDefaulted_GetRef();
		if (GTPBodyKinds::Walks[Each].Speed > 0.f)
		{
			Feet.Set(GTPBodyKinds::Walks[Each].Speed);
		}
	}
	GTP_TRACE(LogGTPCrowd, TEXT("crowd: own walks: %s; %d of %d in the project"), WantOwnWalks != 0 ? TEXT("each sex and build its own") : TEXT("off (-CrowdOwnWalks=0)"), WalksFound, static_cast<int32>(GTPBodyKinds::NumWalks));
	int32 WantOwnStands = 1;
	GTPCrowdSwitch::Read(TEXT("CrowdOwnStands"), WantOwnStands);
	bOwnStands = WantOwnStands != 0;
	OwnStands.Reset();
	int32 StandsFound = 0;
	for (int32 Each = 0; Each < GTPBodyKinds::NumStands; ++Each)
	{
		const FString Clip = ANSI_TO_TCHAR(GTPBodyKinds::Stands[Each].Clip);
		const FString Package = CrowdCharacterRoot / TEXT("Anims/Loco") / Clip;
		UAnimSequence* Own = bOwnStands && bAssembled && FPackageName::DoesPackageExist(Package)
			? Cast<UAnimSequence>(FSoftObjectPath(Package + TEXT(".") + FPaths::GetBaseFilename(Clip)).TryLoad()) : nullptr;
		if (Own)
		{
			Own->bForceRootLock = true;
			++StandsFound;
		}
		StandThere[Each] = Own != nullptr;
		OwnStands.Add(Own);
	}
	GTP_TRACE(LogGTPCrowd, TEXT("crowd: own ways to stand: %s; %d of %d in the project"), bOwnStands ? TEXT("each sex and build its own") : TEXT("off (CrowdOwnStands=0)"), StandsFound, static_cast<int32>(GTPBodyKinds::NumStands));
	int32 ThingsWanted = 0;
	const int32 ThingsFound = GTPCarriedThings::Prepare(CarriedMeshes, ThingsWanted);
	GTP_TRACE(LogGTPCrowd, TEXT("crowd: bags: %s; %d of %d meshes of the pack in the project%s"), GTPCarriedThings::IsOn() ? TEXT("on") : TEXT("off (CrowdBags=0)"), ThingsFound, ThingsWanted,
		GTPCarriedThings::IsOn() && CarriedMeshes.Num() == ThingsFound ? TEXT(": THE PAPER BAG COULD NOT BE MADE") : TEXT(""));
	Stills.Reset();
	for (int32 Each = 1; Each <= 8; ++Each)
	{
		if (UAnimSequenceBase* Still = LoadMove(*FString::Printf(TEXT("M_Relaxed_Stand_Idle_Break_v%02d"), Each)))
		{
			Stills.Add(Still);
		}
	}
	GTP_TRACE(LogGTPCrowd, TEXT("crowd: moves: %s; walk %s, another walk %s, run %s, %d other ways to stand"), Moves != 0 ? TEXT("on") : TEXT("off (-CrowdMoves=0)"),
		Walk ? *Walk->GetName() : TEXT("none"), OtherWalk ? *OtherWalk->GetName() : TEXT("none"), Run ? *Run->GetName() : TEXT("none"), Stills.Num());
	// Fear animations baked from MoCap Online (tools/pedestrians/bake_fear_animations.py, prefix MF_), found by name.
	if (bAssembled)
	{
		FAssetRegistryModule& Reg = FModuleManager::LoadModuleChecked<FAssetRegistryModule>(TEXT("AssetRegistry"));
		TArray<FAssetData> Anims;
		Reg.Get().GetAssetsByPath(FName(TEXT("/Game/MetaHumans/GTP/Anims")), Anims, false);
		auto Find = [&Anims](std::initializer_list<const TCHAR*> Words) -> UAnimSequenceBase*
		{
			for (const FAssetData& A : Anims)
			{
				const FString N = A.AssetName.ToString();
				bool bAll = N.StartsWith(TEXT("MF_"));
				for (const TCHAR* W : Words)
				{
					bAll = bAll && N.Contains(W);
				}
				if (bAll)
				{
					return Cast<UAnimSequenceBase>(A.GetAsset());
				}
			}
			return nullptr;
		};
		FearRun = Find({TEXT("Scared"), TEXT("Run")});
		if (!FearRun)
		{
			FearRun = Find({TEXT("Run")});
		}
		if (FearRun)
		{
			RunFeet = GTPGait::FFootSpeed(); // another loop: its feet are to be read
		}
		Cower = Find({TEXT("Cower")});
		if (!Cower)
		{
			Cower = Find({TEXT("Crouch")});
		}
		UE_LOG(LogGTPCrowd, Log, TEXT("crowd: fear animations: run %s, cower %s"), FearRun ? *FearRun->GetName() : TEXT("none"), Cower ? *Cower->GetName() : TEXT("none"));
	}
	USkeletalMesh* Mesh = nullptr;
	if (const ACharacter* Player = Cast<ACharacter>(UGameplayStatics::GetPlayerPawn(&InWorld, 0)))
	{
		Mesh = Player->GetMesh() ? Player->GetMesh()->GetSkeletalMeshAsset() : nullptr;
	}
	if (bAssembled && !Mesh)
	{
		Mesh = LoadObject<USkeletalMesh>(nullptr, *(CrowdCharacterRoot + TEXT("/Male/NormalWeight/Meshes/m_tal_nrw_body.m_tal_nrw_body")));
	}
	if (!Mesh || !Walk)
	{
		UE_LOG(LogGTPCrowd, Warning, TEXT("crowd: no near characters (mesh %s, walk %s)"), Mesh ? TEXT("ok") : TEXT("none"), Walk ? TEXT("ok") : TEXT("none"));
		return;
	}
	if (!Idle)
	{
		Idle = Walk;
	}
	if (!bAssembled)
	{
		// The mannequins (-CrowdCitySample=0, or no pack): which body and which materials they really are, so a
		// material the cook failed can be told from one they do not use.
		UE_LOG(LogGTPCrowd, Log, TEXT("crowd: mannequin body %s"), *Mesh->GetPathName());
		const TArray<FSkeletalMaterial>& Slots = Mesh->GetMaterials();
		for (int32 Slot = 0; Slot < Slots.Num(); ++Slot)
		{
			const UMaterialInterface* Material = Slots[Slot].MaterialInterface;
			const UMaterialInstance* Instance = Cast<UMaterialInstance>(Material);
			UE_LOG(LogGTPCrowd, Log, TEXT("crowd: mannequin material slot %d = %s (parent %s)"), Slot, Material ? *Material->GetPathName() : TEXT("none"),
				Instance && Instance->Parent ? *Instance->Parent->GetPathName() : TEXT("-"));
		}
	}
	FActorSpawnParameters Params;
	Params.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn;
	// -CrowdNear=N: the number of full characters, to measure what they cost without a new build (24 until candidate 65).
	FParse::Value(FCommandLine::Get(), TEXT("CrowdNear="), NearCount);
	NearCount = FMath::Clamp(NearCount, 0, 96);
	float BodyYaw = MeshYawOffset;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdBodyYaw="), BodyYaw);
	const bool bSexes = bUnseen && bAssembled && bFarPeople;
	const int32 Bodies = NearCount > 0 && bSexes ? NearCount + FMath::Clamp(NearSpare, 0, 32) : NearCount;
	int32 BodiesOf[2][GTPBodyKinds::NumBuilds] = {};
	for (int32 Slot = 0; Slot < Bodies; ++Slot)
	{
		AGTPPedestrian* Actor = InWorld.SpawnActor<AGTPPedestrian>(FVector(0.f, 0.f, -100000.f), FRotator::ZeroRotator, Params);
		if (!Actor)
		{
			continue;
		}
		Actor->GetBody()->SetSkeletalMesh(Mesh);
		bLastWoman = false;
		if (bAssembled)
		{
			NextSex = bSexes ? Slot % 2 : INDEX_NONE;
			NextBuild = bSexes && bBuilds ? GTPBodyKinds::BuildOfBody(Slot / 2, bBuildThere[Slot % 2][1], bBuildThere[Slot % 2][2]) : GTPBodyKinds::EBuild::Normal;
			NextHair = bSameHair && bSexes ? DrawHair(Slot % 2, GTPCrowdHair::DrawnByBody(Slot / 2)) : GTPCrowdHair::None;
			DressFromCitySample(Actor);
			NextSex = INDEX_NONE;
		}
		// The mannequin and the bodies of the pack face +Y, as the officers in the same bodies (UniformYawOffset). The
		// pack's were taken to face +X: everybody near the player walked a quarter turn off his way, like a crab
		// (film of 24/12). -CrowdBodyYaw=0 goes back; the line "crowd: bodies look" tells.
		Actor->GetBody()->SetRelativeRotation(FRotator(0.f, bAssembled ? BodyYaw : MeshYawOffset, 0.f));
		Actor->ApplyLook(ReactionRng.Range(1.f - HeightSpread, 1.f + HeightSpread), FLinearColor::White, {FName(TEXT("Tint"))}, ReactionRng.Range(0.92f, 1.08f));
		Actor->SetDetail(false, false, -1);
		if (UGTPThreatSubsystem::IsEnabled())
		{
			if (UGTPThreatResponseComponent* Fear = NewObject<UGTPThreatResponseComponent>(Actor, TEXT("Fear")))
			{
				const float Pick = ReactionRng.Next();
				Fear->SetTemperament(Pick < 0.45f ? EGTPTemperament::Fleeing : (Pick < 0.85f ? EGTPTemperament::Compliant : EGTPTemperament::Frozen));
				Fear->RegisterComponent();
				Fear->OnThreatState.AddWeakLambda(this, [this](AActor* Body, EGTPThreatState /*Old*/, EGTPThreatState New)
				{
					OnActorThreat(Body, static_cast<int32>(New));
				});
			}
		}
		NearActors.Add(Actor);
		NearEntity.Add(INDEX_NONE);
		NearWoman.Add(bLastWoman);
		NearFaces.AddDefaulted();
		FaceAlive.Add(false);
		NearBuild.Add(NextBuild);
		NearOwnWalk.Add(GTPBodyKinds::WalkOfBody(BodiesOf[bLastWoman ? 1 : 0][static_cast<int32>(NextBuild)]++, bLastWoman, NextBuild, bWalkThere));
		NextBuild = GTPBodyKinds::EBuild::Normal;
		NearHair.Add(NextHair);
		NextHair = GTPCrowdHair::None;
		NearTrim.AddDefaulted();
		NearLast.Add(INDEX_NONE);
		NearOutfit.AddDefaulted();
		NearTop.Add(LastTop);
		NearFreeSince.Add(0.0);
		NearLegs.AddDefaulted();
	}
	// An animation plays right only on its own skeleton: the mannequin's hands-up on a City Sample body is the case to see.
	const USkeleton* BodySkeleton = NearActors.Num() > 0 && NearActors[0]->GetBody() && NearActors[0]->GetBody()->GetSkeletalMeshAsset()
		? NearActors[0]->GetBody()->GetSkeletalMeshAsset()->GetSkeleton() : nullptr;
	const USkeleton* HandsSkeleton = HandsUp ? HandsUp->GetSkeleton() : nullptr;
	const USkeleton* WalkSkeleton = Walk ? Walk->GetSkeleton() : nullptr;
	// Full paths: two skeletons of the same name live in the project (/Game/MetaHumans and the City Sample pack).
	UE_LOG(LogGTPCrowd, Log, TEXT("crowd: %d near characters, hands-up animation %s (skeleton %s, body skeleton %s: %s); walk %s (skeleton %s: %s)"), NearActors.Num(),
		HandsUp ? *HandsUp->GetName() : TEXT("missing"), HandsSkeleton ? *HandsSkeleton->GetPathName() : TEXT("none"),
		BodySkeleton ? *BodySkeleton->GetPathName() : TEXT("none"),
		!HandsUp ? TEXT("no hands shown") : (HandsSkeleton == BodySkeleton ? TEXT("same") : TEXT("ANOTHER SKELETON")),
		Walk ? *Walk->GetName() : TEXT("missing"), WalkSkeleton ? *WalkSkeleton->GetPathName() : TEXT("none"),
		WalkSkeleton == BodySkeleton ? TEXT("same") : TEXT("ANOTHER SKELETON"));
}

void UGTPCrowdSubsystem::SayWhatIsPlayed(const AGTPPedestrian* Actor, const UAnimSequenceBase* Asked, const TCHAR* What)
{
	// Once per kind: the animation the body really plays after the ask. An animation of another skeleton may be
	// refused by the engine, and then the body keeps the previous one (or none): the readback tells.
	if (!Actor || !Asked || SaidPlayed.Contains(FString(What)))
	{
		return;
	}
	SaidPlayed.Add(FString(What));
	const UAnimSequenceBase* Played = Actor->GetLoop();
	UE_LOG(LogGTPCrowd, Log, TEXT("crowd: %s asked %s, the body plays %s (%s)"), What, *Asked->GetName(), Played ? *Played->GetName() : TEXT("nothing"),
		Played == Asked ? TEXT("taken") : TEXT("REFUSED"));
	// The pose itself is read 2 s later (PoseToSay): the animation needs a few frames on screen before its bones say anything.
	PoseToSay.Add({Actor, FString(What), GetWorld() ? GetWorld()->GetTimeSeconds() + 2.0 : 0.0});
}

bool UGTPCrowdSubsystem::TellOne(FGTPCrowdWalkerFragment& W, GTPNature::EEvent Event, const GTPWalk::FPoint& Where, float Away)
{
	const bool bOnRoad = Graph.IsValidEdge(W.Walker.Edge) && Graph.Edges[W.Walker.Edge].Kind == GTPWalk::EKind::Crossing;
	const float Draw = NatureRng.Next();
	const float Other = NatureRng.Next();
	const bool bDoes = GTPNature::Tell(W.Act, W.Walker, Event, GTPNature::NatureOf(W.Own), Where, Away, bOnRoad, Draw, Other);
	if (bDoes)
	{
		++DoneAboutIt[static_cast<int32>(W.Act.Do)];
	}
	else
	{
		++WentOn;
	}
	return bDoes;
}

int32 UGTPCrowdSubsystem::TellAround(GTPNature::EEvent Event, const FVector& Where, float Radius, int32 But)
{
	const GTPWalk::FPoint Point{static_cast<float>(Where.X), static_cast<float>(Where.Y)};
	int32 Moved = 0;
	++Happened[static_cast<int32>(Event)];
	for (int32 Index = 0; Index < Entities.Num(); ++Index)
	{
		FGTPCrowdWalkerFragment* W = Index != But ? WalkerOf(Index) : nullptr;
		const float Away = W ? static_cast<float>(FVector::Dist2D(W->Location, Where)) : 0.f;
		if (W && W->Walker.Edge >= 0 && Away <= Radius)
		{
			Moved += TellOne(*W, Event, Point, Away) ? 1 : 0;
		}
	}
	return Moved;
}

void UGTPCrowdSubsystem::StepNatures(float DeltaTime)
{
	NextCrimeLook -= DeltaTime;
	if (!CrimesOf.IsValid() && NextCrimeLook <= 0.f)
	{
		// The player's controller may come after the crowd, or be made anew.
		NextCrimeLook = 1.f;
		CrimesOf = UGTPWantedComponent::Find(this);
		if (UGTPWantedComponent* Crimes = CrimesOf.Get())
		{
			Crimes->OnCrime.AddUObject(this, &UGTPCrowdSubsystem::OnCrime);
		}
	}
	if ((bHitBack || bFlinch) && !BlowsOf.IsValid())
	{
		BlowsOf = UGTPCombatSubsystem::Get(this);
		if (UGTPCombatSubsystem* Combat = BlowsOf.Get())
		{
			Combat->OnDamageDealt.AddWeakLambda(this, [this](AActor* Instigator, AActor* Victim, float Damage, GTPDamage::EZone, bool bMelee, float HealthAfter)
			{
				OnBlow(Instigator, Victim, Damage, bMelee, HealthAfter);
			});
		}
	}
	// Nobody to hit once he is down, or in a car.
	const APawn* Pawn = UGameplayStatics::GetPlayerPawn(GetWorld(), 0);
	const UGTPHealthComponent* Health = Pawn ? Pawn->FindComponentByClass<UGTPHealthComponent>() : nullptr;
	const bool bThere = Pawn && Pawn->IsA<ACharacter>() && !(Health && Health->IsDead());
	const GTPWalk::FPoint Player{static_cast<float>(PlayerLocation.X), static_cast<float>(PlayerLocation.Y)};
	UGTPPedestrianSubsystem* Voices = GetWorld() ? GetWorld()->GetSubsystem<UGTPPedestrianSubsystem>() : nullptr;
	RanUpToPlayer.SetNumZeroed(Entities.Num());
	for (int32 Index = 0; Index < Entities.Num(); ++Index)
	{
		FGTPCrowdWalkerFragment* W = WalkerOf(Index);
		if (!W)
		{
			continue;
		}
		const GTPWalk::FPoint At{static_cast<float>(W->Location.X), static_cast<float>(W->Location.Y)};
		if (!bThere && W->Act.Do == GTPNature::EDo::Fight)
		{
			W->Act.For = FMath::Min(W->Act.For, 0.8f);
		}
		if (Settings.bFleeWise)
		{
			// Whom they run from does not stay where he was: a shot or a theft was his if he stood there.
			if (W->Walker.FleeTimeLeft > 0.f && GTPWalk::Distance(W->Walker.Threat, Player) < 500.f)
			{
				W->Walker.Threat = Player;
			}
			if (W->Act.IsWaiting() && (W->Act.Do == GTPNature::EDo::Run || W->Act.Do == GTPNature::EDo::Hurry) && GTPWalk::Distance(W->Act.At, Player) < 500.f)
			{
				W->Act.At = Player;
			}
		}
		if (W->Walker.FleeTimeLeft <= 0.f)
		{
			RanUpToPlayer[Index] = 0;
		}
		else if (!RanUpToPlayer[Index] && GTPWalk::Distance(At, Player) < 250.f && Graph.IsValidEdge(W->Walker.Edge))
		{
			GTPWalk::FPoint Place, Way;
			GTPWalk::Locate(Graph, W->Walker, Place, Way);
			if ((Player.X - At.X) * Way.X + (Player.Y - At.Y) * Way.Y > 0.5f * GTPWalk::Distance(At, Player))
			{
				RanUpToPlayer[Index] = 1;
				++RunawaysAtPlayer;
			}
		}
		const GTPWalk::FPoint Seen{At.X + W->Beside.X, At.Y + W->Beside.Y};
		// Sent back by a blow he neither comes at the player nor hits before he has both feet on the ground.
		const bool bReels = W->Staggers > 0.f && W->Act.Do == GTPNature::EDo::Fight && !W->Act.IsWaiting();
		const GTPNature::EWent Went = bReels ? GTPNature::EWent::Nothing : GTPNature::Go(Graph, W->Act, W->Walker, Seen, Player, DeltaTime, Settings);
		if (Went == GTPNature::EWent::Hits)
		{
			HitPlayer(Index, *W);
		}
		if (Went != GTPNature::EWent::RanOff)
		{
			continue;
		}
		// One fear told everywhere: his body says "fleeing" too. And some scream (GTPStreetReactions.h).
		const int32 Slot = NearEntity.IndexOfByKey(Index);
		if (UGTPThreatResponseComponent* Fear = NearActors.IsValidIndex(Slot) && NearActors[Slot] ? NearActors[Slot]->FindComponentByClass<UGTPThreatResponseComponent>() : nullptr)
		{
			Fear->Panic();
		}
		if (Voices)
		{
			Voices->OnPedestrianScared.Broadcast(FVector(W->Location.X, W->Location.Y, W->GroundZ), nullptr);
		}
	}
}

void UGTPCrowdSubsystem::OnBlow(AActor* Instigator, AActor* Victim, float Damage, bool bMelee, float HealthAfter)
{
	// Who falls is his body's business (UpdateNear), and a shot is heard by everybody (OnLoud).
	const int32 Slot = Victim ? NearActors.IndexOfByKey(Victim) : INDEX_NONE;
	FGTPCrowdWalkerFragment* W = Slot != INDEX_NONE && NearEntity[Slot] != INDEX_NONE ? WalkerOf(NearEntity[Slot]) : nullptr;
	if (W && bFlinch && HealthAfter > 0.f && Instigator && !NearActors[Slot]->IsRagdoll())
	{
		NearActors[Slot]->Flinch(Victim->GetActorLocation() - Instigator->GetActorLocation(), !bMelee ? GTPFlinch::Bullet() : (Damage > 14.f ? GTPFlinch::HeavyBlow() : GTPFlinch::LightBlow()));
		++Flinches;
		if (bMelee)
		{
			SendBack(Slot, *W, Victim->GetActorLocation() - Instigator->GetActorLocation(), GTPStagger::Blow(Damage > 14.f, NatureRng.Next()), true);
		}
	}
	if (!W || !bHitBack || !bMelee || HealthAfter <= 0.f || !Instigator || Instigator != UGameplayStatics::GetPlayerPawn(GetWorld(), 0) || NearActors[Slot]->IsRagdoll())
	{
		return;
	}
	++Happened[static_cast<int32>(GTPNature::EEvent::Struck)];
	const FVector From = Instigator->GetActorLocation();
	const bool bDoes = TellOne(*W, GTPNature::EEvent::Struck, GTPWalk::FPoint{static_cast<float>(From.X), static_cast<float>(From.Y)}, static_cast<float>(FVector::Dist2D(W->Location, From)));
	UE_LOG(LogGTPCrowd, Log, TEXT("crowd: %s is hit by the player: nature %d, does %d%s"), *Victim->GetName(), static_cast<int32>(GTPNature::NatureOf(W->Own)), static_cast<int32>(W->Act.Do),
		bDoes ? TEXT("") : TEXT(" (nothing new)"));
}

bool UGTPCrowdSubsystem::SendBack(int32 Slot, FGTPCrowdWalkerFragment& W, const FVector& Towards, const GTPStagger::FPush& Push, bool bBlow)
{
	const UWorld* World = GetWorld();
	const FVector Way = Towards.GetSafeNormal2D();
	if (!bStagger || !World || Way.IsNearlyZero() || !NearLegs.IsValidIndex(Slot) || !NearActors.IsValidIndex(Slot) || !NearActors[Slot])
	{
		return false;
	}
	FLegs& Legs = NearLegs[Slot];
	const bool bCowers = W.Act.Stands() && W.Act.Do == GTPNature::EDo::Cower;
	if (W.Walker.Down > 0.f || W.Walker.DodgeTimeLeft > 0.f || bCowers || (W.Errand.Kind == GTPErrand::EKind::Bench && W.Errand.Phase == GTPErrand::EPhase::There))
	{
		return false;
	}
	// The fighter has his fists up again soon; the others hold their face for a while.
	Legs.Hands = bBlow ? GTPArms::EGesture::Hurt : GTPArms::EGesture::Balance;
	Legs.HandsLeft = !bBlow ? 0.5f : W.Act.Do == GTPNature::EDo::Fight && W.Act.Stands() ? 0.55f : 1.1f + 0.6f * W.Own;
	if (Legs.Steps.IsGoing())
	{
		return false;
	}
	// How far the way is free behind him, at the height of a bench and of his chest: the town only, the cars have their own rule.
	const FVector From = NearActors[Slot]->GetActorLocation();
	const FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPCrowdStagger), false);
	const FCollisionObjectQueryParams Town(ECC_WorldStatic);
	float Free = Push.Far + GTPStagger::FromWall;
	for (const double Height : {45.0, 110.0})
	{
		const FVector Start(From.X, From.Y, W.GroundZ + Height);
		FHitResult Hit;
		if (World->LineTraceSingleByObjectType(Hit, Start, Start + Way * static_cast<double>(Push.Far + GTPStagger::FromWall), Town, Params))
		{
			Free = FMath::Min(Free, static_cast<float>(Hit.Distance));
		}
	}
	GTPStagger::FPush Goes = Push;
	Goes.Far = GTPStagger::Room(Push.Far, Free);
	if (Goes.Far <= 0.f)
	{
		++AtWall;
		return false;
	}
	const FVector Ahead = NearActors[Slot]->GetActorForwardVector().GetSafeNormal2D();
	Legs.Steps.Begin(static_cast<float>(Way.X), static_cast<float>(Way.Y), static_cast<float>(Ahead.X), static_cast<float>(Ahead.Y), Goes, static_cast<float>(From.X), static_cast<float>(From.Y), NatureRng.Next() < 0.5f);
	Legs.HeldYaw = static_cast<float>(NearActors[Slot]->GetActorRotation().Yaw);
	W.Staggers = 0.1f;
	W.Act.Blow = -1.f;
	++SentBack;
	SentFar += Legs.Steps.GetFar();
	SentFurthest = FMath::Max(SentFurthest, static_cast<double>(Legs.Steps.GetFar()));
	return true;
}

void UGTPCrowdSubsystem::HitPlayer(int32 Index, const FGTPCrowdWalkerFragment& W)
{
	const int32 Slot = NearEntity.IndexOfByKey(Index);
	AGTPPedestrian* Actor = NearActors.IsValidIndex(Slot) ? NearActors[Slot].Get() : nullptr;
	ACharacter* Player = Cast<ACharacter>(UGameplayStatics::GetPlayerPawn(GetWorld(), 0));
	if (!Actor || !Player || Actor->IsRagdoll())
	{
		return;
	}
	++BlowsBack;
	// From where he is seen, before him: a step back in time or behind him, and the fist meets nobody.
	const FVector From = Actor->GetActorLocation();
	const FVector Where = Player->GetActorLocation();
	const GTPNature::FBlows Rules;
	float Away = 0.f, Side = 0.f;
	const bool bMeets = GTPNature::Meets(GTPWalk::FPoint{static_cast<float>(From.X), static_cast<float>(From.Y)}, W.Yaw,
		GTPWalk::FPoint{static_cast<float>(Where.X), static_cast<float>(Where.Y)}, Rules, &Away, &Side) && FMath::Abs(Where.Z - From.Z) < 200.0;
	const bool bHit = bMeets && UGTPCombatMeleeComponent::Strike(*Actor, *Player, Rules.Damage, false);
	BlowsBackHit += bHit ? 1 : 0;
	UE_LOG(LogGTPCrowd, Log, TEXT("crowd: %s hits back from %.0f cm, %.0f degrees off: %s"), *Actor->GetName(), Away, Side, bHit ? TEXT("on the player") : TEXT("missed"));
}

void UGTPCrowdSubsystem::LookForGun(float DeltaTime)
{
	NextGunLook -= DeltaTime;
	if (!bGunSeen || NextGunLook > 0.f)
	{
		return;
	}
	NextGunLook = GTPNature::GunLook;
	const UWorld* World = GetWorld();
	const APawn* Pawn = UGameplayStatics::GetPlayerPawn(World, 0);
	const UGTPWeaponComponent* Weapon = Pawn && Pawn->IsA<ACharacter>() && !Pawn->IsHidden() ? Pawn->FindComponentByClass<UGTPWeaponComponent>() : nullptr;
	if (!Weapon || !Weapon->IsDrawn())
	{
		return;
	}
	const GTPWalk::FPoint Player{static_cast<float>(PlayerLocation.X), static_cast<float>(PlayerLocation.Y)};
	const FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPCrowdGun), false);
	const FCollisionObjectQueryParams Town(ECC_WorldStatic);
	for (int32 Index = 0; Index < Entities.Num(); ++Index)
	{
		FGTPCrowdWalkerFragment* W = WalkerOf(Index);
		const float Away = W ? static_cast<float>(FVector::Dist2D(W->Location, PlayerLocation)) : GTPNature::GunSeen;
		if (!W || Away >= GTPNature::GunSeen || W->Walker.Edge < 0 || W->Walker.FleeTimeLeft > 0.f || W->Walker.Down > 0.f || W->Act.IsOn() || W->Act.RestLeft > 0.f)
		{
			continue;
		}
		const float Side = static_cast<float>(FMath::FindDeltaAngleDegrees(static_cast<double>(W->Yaw), FMath::RadiansToDegrees(FMath::Atan2(PlayerLocation.Y - W->Location.Y, PlayerLocation.X - W->Location.X))));
		if (!GTPNature::SeesGun(Away, Side, NatureRng.Next()))
		{
			continue;
		}
		// Not through a wall.
		FHitResult Hit;
		if (World->LineTraceSingleByObjectType(Hit, FVector(W->Location.X, W->Location.Y, W->GroundZ + 160.f), PlayerLocation, Town, Params))
		{
			continue;
		}
		++Happened[static_cast<int32>(GTPNature::EEvent::Gun)];
		TellOne(*W, GTPNature::EEvent::Gun, Player, Away);
	}
}

void UGTPCrowdSubsystem::LookForBump(int32 Slot, FGTPCrowdWalkerFragment& W, const FVector& Drawn)
{
	const APawn* Pawn = UGameplayStatics::GetPlayerPawn(GetWorld(), 0);
	if (!Pawn || !Pawn->IsA<ACharacter>() || Pawn->IsHidden())
	{
		return;
	}
	const float Touch = GTPBodySpace::FSettings().PlayerGap + 6.f;
	const FVector To = Drawn - Pawn->GetActorLocation();
	const float Away = static_cast<float>(To.Size2D());
	bool& bTouched = NearLegs[Slot].bTouched;
	if (Away > Touch + (bTouched ? 20.f : 0.f) || FMath::Abs(To.Z) > 200.0)
	{
		bTouched = false;
		return;
	}
	// How fast he comes at him: who walks along beside somebody does not bump into him.
	const float Closing = static_cast<float>(FVector::DotProduct(Pawn->GetVelocity(), To.GetSafeNormal2D()));
	if (bTouched || Closing < 120.f)
	{
		return;
	}
	bTouched = true;
	const GTPNature::EEvent Event = Closing > 330.f ? GTPNature::EEvent::HardBump : GTPNature::EEvent::Bump;
	if (bFlinch && NearActors[Slot])
	{
		NearActors[Slot]->Flinch(To, GTPFlinch::Bump(Event == GTPNature::EEvent::HardBump));
		++Flinches;
		if (Event == GTPNature::EEvent::HardBump)
		{
			// Out of the runner's way rather than before him: half of the way he runs, half to the side he is on.
			const FVector Runs = Pawn->GetVelocity().GetSafeNormal2D();
			const FVector Out = To.GetSafeNormal2D() - Runs * FVector::DotProduct(To.GetSafeNormal2D(), Runs);
			const FVector Side = Out.Size2D() > 0.05 ? Out.GetSafeNormal2D() : FVector(-Runs.Y, Runs.X, 0.0);
			SendBack(Slot, W, Side + Runs * 0.6, GTPStagger::RunInto(NatureRng.Next()), false);
		}
	}
	++Happened[static_cast<int32>(Event)];
	TellOne(W, Event, GTPWalk::FPoint{static_cast<float>(PlayerLocation.X), static_cast<float>(PlayerLocation.Y)}, Away);
}

void UGTPCrowdSubsystem::OnCrime(EGTPCrimeKind Kind, const FVector& Where, bool bVictimInvolved, const AActor* /*Scene*/)
{
	// Shots and crashes are heard (OnLoud), who is run over is told by HitByPlayerVehicle.
	GTPNature::EEvent Event = GTPNature::EEvent::Fight;
	float Radius = 1800.f;
	switch (Kind)
	{
	case EGTPCrimeKind::CarTheft:
		Event = GTPNature::EEvent::Theft;
		Radius = bVictimInvolved ? 2000.f : 1000.f;
		break;
	case EGTPCrimeKind::Assault:
	case EGTPCrimeKind::HitPolice:
		break;
	case EGTPCrimeKind::Killing:
	case EGTPCrimeKind::KillPolice:
		Event = GTPNature::EEvent::Killing;
		Radius = 2500.f;
		break;
	default:
		return;
	}
	// Not the one it is done to: his body answers for him.
	int32 Victim = INDEX_NONE;
	if (Event != GTPNature::EEvent::Theft)
	{
		double Nearest = 120.0;
		for (int32 Slot = 0; Slot < NearActors.Num(); ++Slot)
		{
			const double Away = NearActors[Slot] && NearEntity[Slot] != INDEX_NONE ? FVector::Dist2D(NearActors[Slot]->GetActorLocation(), Where) : Nearest;
			if (Away < Nearest)
			{
				Nearest = Away;
				Victim = NearEntity[Slot];
			}
		}
	}
	const int32 Moved = TellAround(Event, Where, Radius, Victim);
	UE_LOG(LogGTPCrowd, Log, TEXT("crowd: %s seen: %d people do something about it"),
		Event == GTPNature::EEvent::Theft ? TEXT("a car taken") : (Event == GTPNature::EEvent::Fight ? TEXT("a fight") : TEXT("a killing")), Moved);
}

void UGTPCrowdSubsystem::TellNatures() const
{
	int32 Now[GTPNature::Doings] = {};
	for (int32 Index = 0; Index < Entities.Num(); ++Index)
	{
		if (const FGTPCrowdWalkerFragment* W = const_cast<UGTPCrowdSubsystem*>(this)->WalkerOf(Index))
		{
			++Now[W->Act.Stands() ? static_cast<int32>(W->Act.Do) : 0];
		}
	}
	GTP_TRACE(LogGTPCrowd, TEXT("crowd: natures: %s; happened since the start: %d shots, %d crashes, %d run over, %d thefts, %d fights, %d killings, %d bumps, %d hard bumps, %d hit by the player's fists, %d saw a gun in his hand; people ran %d times, hurried off %d, looked %d, filmed %d, called %d, protested %d, crouched %d, hit back %d (%d blows, %d on the player), went on %d; now %d look, %d film, %d call, %d protest, %d with their hands before them, %d crouch, %d fight"),
		bNature ? TEXT("on") : TEXT("off (-CrowdNature=0)"), Happened[0], Happened[1], Happened[2], Happened[3], Happened[4], Happened[5], Happened[6], Happened[7], Happened[10], Happened[11],
		DoneAboutIt[1], DoneAboutIt[2], DoneAboutIt[3], DoneAboutIt[4], DoneAboutIt[5], DoneAboutIt[6], DoneAboutIt[8], DoneAboutIt[9], BlowsBack, BlowsBackHit, WentOn, Now[3], Now[4], Now[5], Now[6], Now[7], Now[8], Now[9]);
	GTP_TRACE(LogGTPCrowd, TEXT("crowd: running away: %s; %d ran up to within 2.5 m of the player since the start"),
		Settings.bFleeWise ? TEXT("they look where the street leads") : TEXT("as before (-CrowdFleeWise=0)"), RunawaysAtPlayer);
	GTP_TRACE(LogGTPCrowd, TEXT("crowd: bodies that give way to a blow or a bump: %s, %d times since the start"), bFlinch ? TEXT("on") : TEXT("off (-CrowdFlinch=0)"), Flinches);
	GTP_TRACE(LogGTPCrowd, TEXT("crowd: steps back from a blow or a runner: %s, %d since the start, %.0f cm on average, %.0f at most; %d had no room behind them"),
		bStagger ? TEXT("on") : TEXT("off (CrowdStagger=0)"), SentBack, SentBack > 0 ? SentFar / SentBack : 0.0, SentFurthest, AtWall);
	GTP_TRACE(LogGTPCrowd, TEXT("crowd: what they hold falls when they are afraid: %s; %d bags and %d phones since the start"), bLetGo ? TEXT("on") : TEXT("off (-CrowdLetGo=0)"), BagsLetGo, PhonesLetGo);
}

void UGTPCrowdSubsystem::OnLoud(const FVector& Where, float Radius, AActor* Cause)
{
	// Everybody within earshot runs from the noise, near or far.
	// Sirens and engines re-emit every frame: one pass per half second is plenty.
	const double Now = FPlatformTime::Seconds();
	// One reaction per source and half second at most, wherever the source moves to (crashes re-emit every frame in a pile-up).
	double& Last = LastLoudBySource.FindOrAdd(Cause);
	if (Now - Last < 0.5)
	{
		return;
	}
	Last = Now;
	if (bNature)
	{
		const bool bCrash = Cause && Cause->IsA<AGTPVehicle>();
		const int32 Moved = TellAround(bCrash ? GTPNature::EEvent::Crash : GTPNature::EEvent::Shot, Where, Radius);
		if (Now - LastLoudLog > 2.0)
		{
			LastLoudLog = Now;
			UE_LOG(LogGTPCrowd, Log, TEXT("crowd: %s r=%.0f cm, %d of %d do something about it"), bCrash ? TEXT("a crash") : TEXT("a shot"), Radius, Moved, Entities.Num());
		}
		return;
	}
	const GTPWalk::FPoint Point{float(Where.X), float(Where.Y)};
	int32 Fled = 0;
	for (int32 Index = 0; Index < Entities.Num(); ++Index)
	{
		FGTPCrowdWalkerFragment* W = WalkerOf(Index);
		// Not the one held at gunpoint: his fear is his body's to decide (it runs when it is afraid enough); a siren
		// passing sent him running with his state still "hands up" (gate of candidate 48).
		if (W && W->Walker.Edge >= 0 && FVector::Dist2D(W->Location, Where) <= Radius
			&& !(W->Walker.PauseKind == GTPWalk::EPause::HandsUp && W->Walker.Pause > 0.f))
		{
			GTPWalk::Flee(Graph, W->Walker, Point, Settings);
			++Fled;
			// One fear told everywhere: the body of somebody who runs from a noise says "fleeing" too (it said "calm",
			// and the hold-up test chased for 90 s a calm person who ran at 16 m; gate of candidate 49).
			const int32 Slot = NearEntity.IndexOfByKey(Index);
			if (UGTPThreatResponseComponent* Fear = NearActors.IsValidIndex(Slot) && NearActors[Slot] ? NearActors[Slot]->FindComponentByClass<UGTPThreatResponseComponent>() : nullptr)
			{
				Fear->Panic();
			}
		}
	}
	if (Now - LastLoudLog > 2.0)
	{
		LastLoudLog = Now;
		UE_LOG(LogGTPCrowd, Log, TEXT("crowd: loud sound r=%.0f cm, %d of %d flee"), Radius, Fled, Entities.Num());
	}
}

void UGTPCrowdSubsystem::OnActorThreat(AActor* Body, int32 NewState)
{
	const UGTPThreatSubsystem* Threat = GetWorld() ? GetWorld()->GetSubsystem<UGTPThreatSubsystem>() : nullptr;
	const int32 Slot = NearActors.IndexOfByKey(Body);
	if (!Threat || Slot == INDEX_NONE || NearEntity[Slot] == INDEX_NONE)
	{
		return;
	}
	FGTPCrowdWalkerFragment* W = WalkerOf(NearEntity[Slot]);
	if (!W)
	{
		return;
	}
	UE_LOG(LogGTPCrowd, Log, TEXT("crowd: %s threat state %d"), *Body->GetName(), NewState);
	const FVector Origin = Threat->GetOrigin();
	const GTPWalk::FPoint From{float(Origin.X), float(Origin.Y)};
	switch (static_cast<EGTPThreatState>(NewState))
	{
	case EGTPThreatState::Alarmed:
		if (bNature)
		{
			// Not who runs or does something about it already.
			TellOne(*W, GTPNature::EEvent::Threat, From, static_cast<float>(FVector::Dist2D(W->Location, Origin)));
			break;
		}
		GTPWalk::Freeze(W->Walker, From, 3.f, GTPWalk::EPause::Gawk);
		break;
	case EGTPThreatState::HandsUp:
	case EGTPThreatState::Complying:
		GTPWalk::Freeze(W->Walker, From, 60.f, GTPWalk::EPause::HandsUp);
		break;
	case EGTPThreatState::Backing:
		if (bNature)
		{
			break; // he stands up to the gun: UpdateNear
		}
		[[fallthrough]];
	case EGTPThreatState::Fleeing:
		GTPWalk::Flee(Graph, W->Walker, From, Settings);
		break;
	case EGTPThreatState::Calm:
		if (W->Walker.PauseKind == GTPWalk::EPause::HandsUp)
		{
			W->Walker.Pause = 0.f;
		}
		break;
	default:
		break;
	}
}

void UGTPCrowdSubsystem::ReadPlayerCar()
{
	PlayerCar = FPlayerCar();
	const APawn* Pawn = GetWorld() ? UGameplayStatics::GetPlayerPawn(GetWorld(), 0) : nullptr;
	// A car, not the player on foot: he runs at 500 cm/s, right on this threshold, and knocked down like a car the
	// people he walked up to (candidate 49 in the editor: "walking at 500 cm/s", people upright then lying).
	if (!Pawn || Pawn->IsA<ACharacter>() || Pawn->GetVelocity().Size2D() <= 500.f)
	{
		return;
	}
	const FTransform& Transform = Pawn->GetActorTransform();
	const FVector Forward = Transform.GetUnitAxis(EAxis::X).GetSafeNormal2D();
	const UPrimitiveComponent* Hull = Cast<UPrimitiveComponent>(Pawn->GetRootComponent());
	if (Forward.IsNearlyZero() || !Hull)
	{
		return;
	}
	// The car's own box, as for the cars standing on a walkway. Its bounds are often wider than its body: held to
	// what a car or a van can be.
	const FBox Local = Hull->CalcBounds(FTransform::Identity).GetBox();
	const FVector Extent = Local.GetExtent() * Transform.GetScale3D().GetAbs();
	PlayerCar.bValid = true;
	PlayerCar.Centre = Transform.TransformPosition(Local.GetCenter());
	PlayerCar.Forward = Forward;
	PlayerCar.HalfLength = FMath::Clamp(static_cast<float>(Extent.X), 150.f, 300.f);
	PlayerCar.HalfWidth = FMath::Clamp(static_cast<float>(Extent.Y), 70.f, 115.f);
	PlayerCar.AlongSpeed = static_cast<float>(FVector::DotProduct(Pawn->GetVelocity(), Forward));
}

bool UGTPCrowdSubsystem::PlayerCarReaches(const FVector& Person) const
{
	if (!PlayerCar.bValid)
	{
		return false;
	}
	const FVector To = Person - PlayerCar.Centre;
	if (To.SizeSquared2D() > FMath::Square(900.0))
	{
		return false;
	}
	const float Along = static_cast<float>(To.X * PlayerCar.Forward.X + To.Y * PlayerCar.Forward.Y);
	const float Side = static_cast<float>(To.Y * PlayerCar.Forward.X - To.X * PlayerCar.Forward.Y);
	return GTPImpact::CarReaches(Along, Side, PlayerCar.HalfLength, PlayerCar.HalfWidth, PlayerCar.AlongSpeed);
}

void UGTPCrowdSubsystem::HitByPlayerVehicle(int32 Slot)
{
	AGTPPedestrian* Actor = NearActors.IsValidIndex(Slot) ? NearActors[Slot].Get() : nullptr;
	if (!IsValid(Actor) || !NearEntity.IsValidIndex(Slot))
	{
		return;
	}
	FGTPCrowdWalkerFragment* W = WalkerOf(NearEntity[Slot]);
	const APawn* Pawn = UGameplayStatics::GetPlayerPawn(GetWorld(), 0);
	if (!Actor || !W || !Pawn)
	{
		return;
	}
	// How hard, and what the body leaves with: the rule shared with the player run over (GTPImpactLogic.h). The
	// car's own collision then keeps pushing the body, within the bounds AGTPPedestrian holds it to.
	const FVector Velocity = Pawn->GetVelocity();
	const FVector ToCar = Pawn->GetActorLocation() - W->Location;
	GTPImpact::FCarHitInput In;
	In.CarVelocity = {static_cast<float>(Velocity.X), static_cast<float>(Velocity.Y), 0.f};
	In.ToCar = {static_cast<float>(ToCar.X), static_cast<float>(ToCar.Y), 0.f};
	const GTPImpact::FCarHitResult Hit = GTPImpact::ClassifyCarHit(In, GTPImpact::FSettings());
	// Brushed by a flank, the car is hardly coming at him: he is still shoved over, the way the car goes.
	const FVector Launch = Hit.Severity >= GTPImpact::ESeverity::Knock
		? FVector(Hit.LaunchVelocity.X, Hit.LaunchVelocity.Y, Hit.LaunchVelocity.Z)
		: Velocity.GetSafeNormal2D() * 150.0 + FVector(0.0, 0.0, 40.0);
	if (Actor->StartRagdoll(Launch, Pawn))
	{
		++CarHits;
		UE_LOG(LogGTPCrowd, Log, TEXT("crowd: %s hit by the player's car at %.0f km/h (closing %.0f, severity %d): leaves at %.0f cm/s along the ground, %.0f up; he was %.0f cm from the car's centre"),
			*Actor->GetName(), Velocity.Size2D() * 0.036, Hit.RelativeKmh, static_cast<int32>(Hit.Severity), Launch.Size2D(), Launch.Z, ToCar.Size2D());
		// The ones around stop and look.
		const GTPWalk::FPoint Point{float(W->Location.X), float(W->Location.Y)};
		if (bNature)
		{
			TellAround(GTPNature::EEvent::RunOver, W->Location, 2500.f, NearEntity[Slot]);
			if (UGTPPedestrianSubsystem* Voices = GetWorld()->GetSubsystem<UGTPPedestrianSubsystem>())
			{
				Voices->OnPedestrianHit.Broadcast(Actor->GetActorLocation(), nullptr);
			}
		}
		for (int32 Index = 0; Index < Entities.Num() && !bNature; ++Index)
		{
			FGTPCrowdWalkerFragment* Other = WalkerOf(Index);
			if (Other && Other != W && Other->Walker.Edge >= 0 && FVector::Dist2D(Other->Location, W->Location) < 2500.f)
			{
				GTPWalk::Gawk(Other->Walker, Point, ReactionRng, Settings);
			}
		}
		GTPWalk::Freeze(W->Walker, Point, 10.f, GTPWalk::EPause::None);
	}
}

void UGTPCrowdSubsystem::LookForWall(const FGTPCrowdWalkerFragment& W, GTPBodySpace::FBody& Body) const
{
	Body.bWall = false;
	const UWorld* World = GetWorld();
	if (!World || !Graph.IsValidEdge(W.Walker.Edge) || Graph.Edges[W.Walker.Edge].Kind == GTPWalk::EKind::Crossing)
	{
		return;
	}
	GTPWalk::FPoint Place, Way;
	GTPWalk::Locate(Graph, W.Walker, Place, Way);
	// The way out of the wall: away from the facades of this walkway, or back to its line where it has none.
	const FVector2D Left(Way.Y, -Way.X);
	const int32 Facade = Graph.Edges[W.Walker.Edge].FacadeSide * (W.Walker.bForward ? 1 : -1);
	double From = 200.0;
	FVector2D Out = Left * static_cast<double>(-Facade);
	if (Facade == 0)
	{
		const float Aside = W.Walker.Lateral;
		if (FMath::Abs(Aside) < 60.f)
		{
			return;
		}
		Out = Left * (Aside > 0.f ? -1.0 : 1.0);
		From = FMath::Abs(Aside);
	}
	// Two looks side by side, from the street: a wall stops both at about the same place, a post or a sign does not.
	// The town only (static objects), as for the ground: neither cars nor people.
	const GTPBodySpace::FSettings Room;
	const FVector2D Here(W.Location.X, W.Location.Y);
	const FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPCrowdWall), false);
	const FCollisionObjectQueryParams Town(ECC_WorldStatic);
	double Depth[2] = {0.0, 0.0};
	for (int32 Look = 0; Look < 2; ++Look)
	{
		const FVector2D Beside = Here + FVector2D(Way.X, Way.Y) * (Look == 0 ? -25.0 : 25.0);
		const FVector2D Start = Beside + Out * From;
		const FVector2D End = Beside - Out * static_cast<double>(Room.WallGap);
		FHitResult Hit;
		if (!World->LineTraceSingleByObjectType(Hit, FVector(Start.X, Start.Y, W.GroundZ + 110.0), FVector(End.X, End.Y, W.GroundZ + 110.0), Town, Params)
			|| Hit.bStartPenetrating || FMath::Abs(Hit.ImpactNormal.Z) > 0.5)
		{
			return;
		}
		Depth[Look] = FVector2D::DotProduct(FVector2D(Hit.ImpactPoint.X, Hit.ImpactPoint.Y) - Here, Out);
	}
	if (FMath::Abs(Depth[0] - Depth[1]) > 40.0)
	{
		return;
	}
	const FVector2D Face = Here + Out * FMath::Max(Depth[0], Depth[1]);
	Body.bWall = true;
	Body.WallX = static_cast<float>(Face.X);
	Body.WallY = static_cast<float>(Face.Y);
	Body.OutX = static_cast<float>(Out.X);
	Body.OutY = static_cast<float>(Out.Y);
}

void UGTPCrowdSubsystem::KeepApart(float DeltaTime)
{
	const std::size_t Slots = static_cast<std::size_t>(NearActors.Num());
	NearSpace.resize(Slots);
	NearWallLook.resize(Slots, 0.0);
	NearAtCamera.resize(Slots, false);
	const UWorld* World = GetWorld();
	if (!bBodySpace || !World)
	{
		return;
	}
	const double Now = World->GetTimeSeconds();
	GTPBodySpace::FSettings Room;
	Room.bInTime = bAvoid;
	Room.ShoulderMost = bShoulders ? Room.ShoulderMost : 0.f;
	std::vector<GTPBodySpace::FBody> Standing;
	std::vector<std::size_t> SlotOf;
	for (int32 Slot = 0; Slot < NearActors.Num(); ++Slot)
	{
		const std::size_t At = static_cast<std::size_t>(Slot);
		const FGTPCrowdWalkerFragment* W = NearEntity[Slot] != INDEX_NONE ? WalkerOf(NearEntity[Slot]) : nullptr;
		if (!W || !NearActors[Slot] || NearActors[Slot]->IsRagdoll())
		{
			continue;
		}
		GTPBodySpace::FBody& Body = NearSpace[At];
		Body.X = static_cast<float>(W->Location.X);
		Body.Y = static_cast<float>(W->Location.Y);
		const float Heading = FMath::DegreesToRadians(W->Yaw);
		Body.VX = W->Speed * FMath::Cos(Heading);
		Body.VY = W->Speed * FMath::Sin(Heading);
		Body.PlayerGap = W->Act.Do == GTPNature::EDo::Fight && !W->Act.IsWaiting() ? GTPNature::FBlows().Room : 0.f;
		Body.OwnPace = Settings.WalkSpeed * W->Walker.SpeedScale;
		Body.bLeaps = W->Walker.DodgeTimeLeft > 0.f;
		Body.bStays = W->Walker.Down > 0.f || (W->Act.Stands() && W->Act.Do == GTPNature::EDo::Cower);
		if (Body.bFresh || Now >= NearWallLook[At])
		{
			// Four times a second each, not all in the same frame.
			NearWallLook[At] = Now + 0.2 + 0.1 * (Slot % 7) / 7.0;
			const bool bWasIn = GTPBodySpace::InWall(Body, Room) > 0.f;
			LookForWall(*W, Body);
			PutOutOfWalls += !bWasIn && GTPBodySpace::InWall(Body, Room) > 0.f ? 1 : 0;
		}
		// The way a blow sends him, before the walls, the cars and the others have their say.
		GTPStagger::FStagger& Steps = NearLegs[Slot].Steps;
		const float Goes = Steps.Advance(DeltaTime);
		Body.PushX += Steps.GetWayX() * Goes;
		Body.PushY += Steps.GetWayY() * Goes;
		Body.bStaggers = Steps.Stays();
		Standing.push_back(Body);
		SlotOf.push_back(At);
	}
	// The player on foot; at the wheel, his car has its own rules (Dodge, PlayerCarReaches).
	GTPBodySpace::FPlayer Player;
	const ACharacter* OnFoot = Cast<ACharacter>(UGameplayStatics::GetPlayerPawn(World, 0));
	if (OnFoot && !OnFoot->IsHidden())
	{
		Player.bHere = true;
		Player.X = static_cast<float>(OnFoot->GetActorLocation().X);
		Player.Y = static_cast<float>(OnFoot->GetActorLocation().Y);
		if (bNotice)
		{
			Player.VX = static_cast<float>(OnFoot->GetVelocity().X);
			Player.VY = static_cast<float>(OnFoot->GetVelocity().Y);
		}
		// He aims: everybody leaves him room, until a moment after he lowers the gun.
		const UGTPThreatSubsystem* Threat = ArmedRoom > 0 && UGTPThreatSubsystem::IsEnabled() ? World->GetSubsystem<UGTPThreatSubsystem>() : nullptr;
		if (Threat && Threat->HasThreat() && Threat->IsArmed() && Threat->GetSource() == OnFoot)
		{
			ArmedSince = ArmedSince < 0.0 ? Now : ArmedSince;
			ArmedUntil = Now + 1.5;
			AimedFor += DeltaTime;
		}
		else if (Now >= ArmedUntil)
		{
			ArmedSince = -1.0;
		}
		Player.Room = ArmedSince >= 0.0 ? static_cast<float>(ArmedRoom) : 0.f;
	}
	// The cars that stand; the player's own where it is now, he may roll among people slower than what knocks them down.
	std::vector<GTPBodySpace::FCar> Cars;
	if (bCarBody)
	{
		auto AddCar = [&Cars](const GTPWalk::FCarBox& Box, bool bRolls)
		{
			GTPBodySpace::FCar& Car = Cars.emplace_back();
			Car.X = Box.Center.X;
			Car.Y = Box.Center.Y;
			Car.FX = Box.Forward.X;
			Car.FY = Box.Forward.Y;
			Car.HalfLength = Box.HalfLength;
			Car.HalfWidth = Box.HalfWidth;
			Car.bRolls = bRolls;
		};
		const APawn* Driven = UGameplayStatics::GetPlayerPawn(World, 0);
		const UPrimitiveComponent* Hull = Driven && !Driven->IsA<ACharacter>() ? Cast<UPrimitiveComponent>(Driven->GetRootComponent()) : nullptr;
		const double DrivenSpeed = Hull ? Driven->GetVelocity().Size2D() : 0.0;
		GTPWalk::FCarBox Own;
		const bool bOwn = Hull && DrivenSpeed < 300.0 && GTPCrowdCars::BoxOf(*Driven, *Hull, Own);
		if (bOwn)
		{
			AddCar(Own, DrivenSpeed > 50.0);
		}
		for (int32 Index = 0; Index < StandingCars.Num(); ++Index)
		{
			// Just out of his car he drives nothing: it stands among the others.
			if (!bOwn || Index != PlayerCarBox)
			{
				AddCar(StandingCars[Index], false);
			}
		}
	}
	// And nobody is pushed into what stands on the pavement.
	std::vector<GTPBodySpace::FCar> Solid = Cars;
	std::vector<GTPBodySpace::FCar> OnPavement;
	if (bThings)
	{
		if (Now >= NextThingsNear)
		{
			NextThingsNear = Now + 0.5;
			ThingsNear.clear();
			StreetScan.GetStore().Near(static_cast<float>(PlayerLocation.X), static_cast<float>(PlayerLocation.Y), 3000.f, ThingsNear);
		}
		for (const GTPStreetThings::FThing& Thing : ThingsNear)
		{
			GTPBodySpace::FCar& Box = OnPavement.emplace_back();
			Box.X = Thing.X;
			Box.Y = Thing.Y;
			Box.FX = Thing.FX;
			Box.FY = Thing.FY;
			Box.HalfLength = Thing.HalfLength;
			Box.HalfWidth = Thing.HalfWidth;
		}
		Solid.insert(Solid.end(), OnPavement.begin(), OnPavement.end());
	}
	const double Before = FPlatformTime::Seconds();
	GTPBodySpace::Step(Standing, Player, DeltaTime, Room, Solid);
	const double Took = (FPlatformTime::Seconds() - Before) * 1000.0;
	SpaceSum += Took;
	SpaceMost = FMath::Max(SpaceMost, Took);
	++SpaceCount;
	DrawnInThing = GTPBodySpace::WithinCars(Standing, OnPavement);
	MostDrawnInThing = FMath::Max(MostDrawnInThing, DrawnInThing);
	DrawnInCar = GTPBodySpace::WithinCars(Standing, Cars);
	MostDrawnInCar = FMath::Max(MostDrawnInCar, DrawnInCar);
	PairsWithoutSpace = GTPBodySpace::PairsNearer(Standing, 40.f, true);
	PairsInOneAnother = GTPBodySpace::PairsNearer(Standing, 40.f, false);
	MostPairsInOneAnother = FMath::Max(MostPairsInOneAnother, PairsInOneAnother);
	// The same where the player can see it, the most at once and the nearest two came.
	int32 PairsHere = 0;
	const auto IsHere = [this](const GTPBodySpace::FBody& Body)
	{
		return FMath::Square(Body.X + Body.PushX - PlayerLocation.X) + FMath::Square(Body.Y + Body.PushY - PlayerLocation.Y) < FMath::Square(2500.0);
	};
	for (std::size_t One = 0; One < Standing.size(); ++One)
	{
		if (!IsHere(Standing[One]))
		{
			continue;
		}
		for (std::size_t Other = One + 1; Other < Standing.size(); ++Other)
		{
			const double Apart = GTPBodySpace::Distance(Standing[One], Standing[Other]);
			if (Apart < 200.0 && IsHere(Standing[Other]))
			{
				NearestPair = FMath::Min(NearestPair, Apart);
				PairsHere += Apart < 40.0 ? 1 : 0;
			}
		}
	}
	PairsNearPlayer = FMath::Max(PairsNearPlayer, PairsHere);
	HeldUpNow = 0;
	// Somebody the camera stands in is not drawn: his hair filled the picture.
	const APlayerCameraManager* Camera = UGameplayStatics::GetPlayerCameraManager(World, 0);
	const FVector Eye = Camera ? Camera->GetCameraLocation() : FVector(0.0, 0.0, 1.e6);
	for (std::size_t Index = 0; Index < Standing.size(); ++Index)
	{
		const std::size_t At = SlotOf[Index];
		GTPBodySpace::FBody& Body = Standing[Index];
		FGTPCrowdWalkerFragment* W = WalkerOf(NearEntity[static_cast<int32>(At)]);
		if (W && bAvoid)
		{
			// Held up by others: his place on the graph waits for his body.
			W->Walker.Among = Body.Part;
			HeldUpNow += Body.Part < 0.5f ? 1 : 0;
			MostShoulders = FMath::Max(MostShoulders, static_cast<double>(FMath::Abs(Body.Shoulders)));
		}
		if (W && W->Errand.Kind == GTPErrand::EKind::Bench && W->Errand.Phase == GTPErrand::EPhase::There)
		{
			// Who sits is not pushed along his bench by whoever walks past.
			const float Kept = FMath::Exp(-6.f * DeltaTime);
			Body.PushX = NearSpace[At].PushX * Kept;
			Body.PushY = NearSpace[At].PushY * Kept;
		}
		if (Player.Room > 0.f && Body.PlayerGap <= 0.f && !Body.bStays)
		{
			// He has had two seconds to step back.
			const double Away = FMath::Sqrt(FMath::Square(Body.X + Body.PushX - Player.X) + FMath::Square(Body.Y + Body.PushY - Player.Y));
			NearestToGun = Now - ArmedSince > 2.0 ? FMath::Min(NearestToGun, Away) : NearestToGun;
			WithinGun += Now - ArmedSince > 2.0 && Away < Player.Room - 10.f ? DeltaTime : 0.f;
		}
		NearSpace[At] = Body;
		const double Aside = FVector::Dist2D(Eye, FVector(Body.X + Body.PushX, Body.Y + Body.PushY, 0.0));
		const bool bWas = NearAtCamera[At];
		const bool bIn = W && Aside < (bWas ? 55.0 : 42.0) && Eye.Z > W->GroundZ - 20.0 && Eye.Z < W->GroundZ + 200.0;
		HiddenAtCamera += bIn && !bWas ? 1 : 0;
		NearAtCamera[At] = bIn;
	}
	MostHeldUp = FMath::Max(MostHeldUp, HeldUpNow);
}

void UGTPCrowdSubsystem::UpdateNear(float DeltaTime)
{
	if (NearActors.Num() == 0)
	{
		return;
	}
	// A near actor destroyed under us (level change, kill volume, recycling) leaves its slot: purge it, free its person.
	for (int32 Slot = NearActors.Num() - 1; Slot >= 0; --Slot)
	{
		if (!IsValid(NearActors[Slot]))
		{
			if (NearEntity.IsValidIndex(Slot) && NearEntity[Slot] != INDEX_NONE)
			{
				if (FGTPCrowdLookFragment* Look = LookOf(NearEntity[Slot]))
				{
					Look->bNear = false;
				}
			}
			UE_LOG(LogGTPCrowd, Warning, TEXT("crowd: near actor %d was destroyed, slot dropped"), Slot);
			NearActors.RemoveAt(Slot);
			// The slots move up by one: everybody's room is worked out again.
			NearSpace.clear();
			NearWallLook.clear();
			NearAtCamera.clear();
			if (NearEntity.IsValidIndex(Slot))
			{
				NearEntity.RemoveAt(Slot);
			}
			if (NearWoman.IsValidIndex(Slot))
			{
				NearWoman.RemoveAt(Slot);
				NearFaces.RemoveAt(Slot);
				FaceAlive.RemoveAt(Slot);
				LidOf = INDEX_NONE;
				NearBuild.RemoveAt(Slot);
				NearHair.RemoveAt(Slot);
				NearOwnWalk.RemoveAt(Slot);
				NearTrim.RemoveAt(Slot);
				NearLast.RemoveAt(Slot);
				NearOutfit.RemoveAt(Slot);
				NearTop.RemoveAt(Slot);
				NearFreeSince.RemoveAt(Slot);
				NearLegs.RemoveAt(Slot);
			}
		}
	}
	if (NearActors.Num() == 0 || NearEntity.Num() != NearActors.Num() || NearLegs.Num() != NearActors.Num() || NearWoman.Num() != NearActors.Num())
	{
		return;
	}
	const FVector2D Player2D(PlayerLocation.X, PlayerLocation.Y);
	// Candidates within the radius, the closest first, one per near actor.
	TArray<TPair<float, int32>> Candidates;
	for (int32 Index = 0; Index < Entities.Num(); ++Index)
	{
		const FGTPCrowdWalkerFragment* W = WalkerOf(Index);
		if (W && W->Walker.Edge >= 0)
		{
			const float D = FVector2D::Distance(FVector2D(W->Location.X, W->Location.Y), Player2D);
			if (D <= NearRadius)
			{
				// Who has a body keeps it for another as far as him: two people side by side took it from each other in turn.
				Candidates.Emplace(bUnseen && NearEntity.Contains(Index) ? D - NearKeepDistance : D, Index);
			}
		}
	}
	Candidates.Sort([](const TPair<float, int32>& A, const TPair<float, int32>& B) { return A.Key < B.Key; });
	// More people around than the whole care is for: it goes as far as that one of them, no further.
	float Reach = 1.f;
	if (NearWholeCare > 0 && Candidates.Num() > NearWholeCare)
	{
		const TPair<float, int32>& Last = Candidates[NearWholeCare];
		const float Away = Last.Key + (bUnseen && NearEntity.Contains(Last.Value) ? NearKeepDistance : 0.f);
		Reach = Away / FMath::Max(1.f, CrowdGroomDistance);
	}
	Care = GTPPassBy::CareShare(Care, Reach, DeltaTime);
	LeastCare = FMath::Min(LeastCare, Care);
	TSet<int32> Wanted;
	const int32 WithBody = FMath::Min(NearActors.Num(), NearCount);
	for (int32 I = 0; I < FMath::Min(Candidates.Num(), WithBody); ++I)
	{
		Wanted.Add(Candidates[I].Value);
	}
	// More people near the player than full characters: those left without one, and those of them too near to be
	// shown as a stand-in (UGTPCrowdRepresentationProcessor does not draw them).
	WithoutBodyNow = FMath::Max(0, Candidates.Num() - WithBody);
	NotDrawnNow = 0;
	for (int32 I = WithBody; I < Candidates.Num(); ++I)
	{
		NotDrawnNow += Candidates[I].Key < GetStandInMinDistance() ? 1 : 0;
	}
	MostWithoutBody = FMath::Max(MostWithoutBody, WithoutBodyNow);
	MostNotDrawn = FMath::Max(MostNotDrawn, NotDrawnNow);
	// Release the actors whose person left the closest set, then give free actors to the new ones.
	for (int32 Slot = 0; Slot < NearActors.Num(); ++Slot)
	{
		if (NearEntity[Slot] != INDEX_NONE && !Wanted.Contains(NearEntity[Slot]))
		{
			// Not a body that is falling (AGTPPedestrian::CanBeTaken): the person run over keeps it until it lies still.
			if (!NearActors[Slot]->CanBeTaken())
			{
				NearActors[Slot]->NoteKeptFalling();
				continue;
			}
			if (FGTPCrowdLookFragment* Look = LookOf(NearEntity[Slot]))
			{
				Look->bNear = false;
			}
			// The person goes on without a body that feels fear: nothing would ever lower his hands (measured in the
			// code: 60 s standing, on a crossing the cars wait all that time). And the body's fear, state and death
			// stay with nobody: the next person it is given to starts calm.
			++BodiesReleased;
			if (FGTPCrowdWalkerFragment* Gone = WalkerOf(NearEntity[Slot]))
			{
				if (Gone->Walker.PauseKind == GTPWalk::EPause::HandsUp)
				{
					Gone->Walker.Pause = 0.f;
					Gone->Walker.PauseKind = GTPWalk::EPause::None;
					++HandsUpReset;
				}
			}
			if (UGTPThreatResponseComponent* Fear = NearActors[Slot]->FindComponentByClass<UGTPThreatResponseComponent>())
			{
				FearReset += Fear->GetState() != EGTPThreatState::Calm || Fear->GetFear() > 0.f ? 1 : 0;
				DeadReset += Fear->IsDead() ? 1 : 0;
				Fear->Forget();
			}
			NearActors[Slot]->ResetBody();
			NearActors[Slot]->ForgetLoop();
			NearLegs[Slot] = FLegs();
			NearActors[Slot]->SetDetail(false, false, -1);
			NearActors[Slot]->SetActorLocation(FVector(0.f, 0.f, -100000.f), false, nullptr, ETeleportType::TeleportPhysics);
			NearLast[Slot] = NearEntity[Slot];
			if (FGTPCrowdWalkerFragment* Left = WalkerOf(NearEntity[Slot]))
			{
				Left->Beside = GTPWalk::FPoint();
			}
			NearFreeSince[Slot] = GetWorld() ? GetWorld()->GetTimeSeconds() : 0.0;
			NearEntity[Slot] = INDEX_NONE;
		}
	}
	for (const int32 EntityIndex : Wanted)
	{
		if (NearEntity.Contains(EntityIndex))
		{
			continue;
		}
		int32 Free = NearEntity.IndexOfByKey(INDEX_NONE);
		if (Free == INDEX_NONE)
		{
			break;
		}
		// A body of the sex he has from afar, when one is free.
		if (FGTPCrowdLookFragment* Far = bUnseen && bFarPeople ? LookOf(EntityIndex) : nullptr)
		{
			// His own if he had one, else one of his build and his hair, else the one that nobody has had for longest: the last one left may be
			// asked for again.
			int32 Best = INDEX_NONE;
			int32 BestMisfit = 0;
			const FGTPCrowdWalkerFragment* Person = WalkerOf(EntityIndex);
			for (int32 Slot = Free; Slot < NearEntity.Num(); ++Slot)
			{
				if (NearEntity[Slot] != INDEX_NONE || NearWoman[Slot] != (Far->FarBody == 1))
				{
					continue;
				}
				if (bColours && NearLast[Slot] == EntityIndex)
				{
					Best = Slot;
					++SameBodyAgain;
					break;
				}
				const int32 Misfit = 2 * GTPBodyKinds::Misfit(Far->Build, NearBuild[Slot]) + (bSameHair ? HairMisfit(Far->FarBody, Far->Hair, NearHair[Slot]) : 0)
					+ (Person && WouldBeDouble(Slot, Person->Location, Far->Outfit) ? 3 : 0);
				if (Best == INDEX_NONE || Misfit < BestMisfit || (Misfit == BestMisfit && bColours && NearFreeSince[Slot] < NearFreeSince[Best]))
				{
					Best = Slot;
					BestMisfit = Misfit;
				}
			}
			Free = Best != INDEX_NONE ? Best : Free;
			if (bColours && (NearLast[Free] != EntityIndex || !WearsHis(Free, Far->Outfit)))
			{
				NearOutfit[Free] = Far->Outfit;
				GiveColours(NearActors[Free], Far->Colours, NearWoman[Free], Far->Wardrobe, Far->Outfit);
			}
			if (bSameSize && NearLast[Free] != EntityIndex)
			{
				// The body looks along +Y as the far mesh does, and the engine multiplies the scales axis by axis, each in its own
				// space: the first number of the actor is the width of the body.
				const GTPBodyKinds::FSize Size = GTPBodyKinds::NearSizeOf(Far->Size, Far->Build, NearBuild[Free]);
				HairWasOff = FMath::Max(HairWasOff, NearActors[Free]->SetSize(FVector(Size.Side, Size.Front, Size.Up)));
			}
			++BodiesGiven;
			BodiesOfAnotherBuild += Far->Build != NearBuild[Free] ? 1 : 0;
			if (bSameHair)
			{
				const int32 Fit = HairMisfit(Far->FarBody, Far->Hair, NearHair[Free]);
				(Fit == 0 ? HairAsAfar : Fit == 1 ? HairSameShape : HairOther)++;
				if (Fit != 0 && NearWoman[Free] == (Far->FarBody == 1))
				{
					// He goes on with the hair he was seen with near by.
					WearFarHair(*Far, NearHair[Free]);
				}
			}
		}
		NearEntity[Free] = EntityIndex;
		NearFaces[Free].Begin(static_cast<uint32>(EntityIndex));
		if (static_cast<std::size_t>(Free) < NearSpace.size())
		{
			NearSpace[static_cast<std::size_t>(Free)] = GTPBodySpace::FBody();
			NearAtCamera[static_cast<std::size_t>(Free)] = false;
		}
		if (FGTPCrowdLookFragment* Look = LookOf(EntityIndex))
		{
			Look->bNear = true;
		}
		NearActors[Free]->SetDetail(true, true, -1);
		if (bNature)
		{
			// How he takes a gun held on him is his, not the body's.
			const FGTPCrowdWalkerFragment* Person = WalkerOf(EntityIndex);
			if (UGTPThreatResponseComponent* Fear = Person ? NearActors[Free]->FindComponentByClass<UGTPThreatResponseComponent>() : nullptr)
			{
				Fear->SetTemperament(static_cast<EGTPTemperament>(static_cast<int32>(GTPNature::TemperamentOf(GTPNature::NatureOf(Person->Own)))));
			}
		}
	}
	// The bones of a body 2 s after it began a kind of animation: standing or not, where the head and the hands are.
	for (int32 Index = PoseToSay.Num() - 1; Index >= 0; --Index)
	{
		const FPoseToSay Ask = PoseToSay[Index];
		if (GetWorld() && GetWorld()->GetTimeSeconds() >= Ask.When)
		{
			PoseToSay.RemoveAtSwap(Index);
			const AGTPPedestrian* Actor = Ask.Actor.Get();
			const USkeletalMeshComponent* Body = Actor ? Actor->GetBody() : nullptr;
			if (Body && Body->GetBoneIndex(TEXT("head")) != INDEX_NONE)
			{
				const FVector Root = Body->GetComponentLocation();
				const FVector Head = Body->GetSocketLocation(TEXT("head"));
				const UAnimSequenceBase* Played = Actor->GetLoop();
				UE_LOG(LogGTPCrowd, Log, TEXT("crowd: pose of %s 2 s after \"%s\": head %.0f above its root and %.0f beside it (%s), pelvis %.0f, hands %.0f %.0f from the head, now plays %s, rendered %.1f s ago, %.0f cm from the player"),
					*Actor->GetName(), *Ask.What, Head.Z - Root.Z, FVector::Dist2D(Head, Root), Head.Z - Root.Z > 100.f ? TEXT("upright") : TEXT("NOT UPRIGHT"),
					Body->GetSocketLocation(TEXT("pelvis")).Z - Root.Z, Body->GetSocketLocation(TEXT("hand_l")).Z - Head.Z, Body->GetSocketLocation(TEXT("hand_r")).Z - Head.Z,
					Played ? *Played->GetName() : TEXT("nothing"), GetWorld()->GetTimeSeconds() - Body->GetLastRenderTime(), FVector::Dist(Root, PlayerLocation));
			}
		}
	}
	// Every 10 s, the proof of the above: nobody stands with his hands up, without a body, more than 30 m from the player.
	if (const UWorld* World = GetWorld())
	{
		const double Now = World->GetTimeSeconds();
		if (Now - LastReleaseLog >= 10.0)
		{
			LastReleaseLog = Now;
			int32 FrozenFar = 0;
			for (int32 Index = 0; Index < Entities.Num(); ++Index)
			{
				const FGTPCrowdWalkerFragment* Person = WalkerOf(Index);
				FrozenFar += Person && Person->Walker.Edge >= 0 && Person->Walker.PauseKind == GTPWalk::EPause::HandsUp && Person->Walker.Pause > 0.f
					&& !NearEntity.Contains(Index) && FVector::Dist2D(Person->Location, PlayerLocation) > 3000.f ? 1 : 0;
			}
			// And of the body put back upright: a body that lies without physics is one that fell for somebody before.
			int32 Fallen = 0, LyingStill = 0;
			for (const AGTPPedestrian* Near : NearActors)
			{
				if (Near && Near->GetBody() && Near->GetActorLocation().Z > -50000.0)
				{
					Fallen += Near->IsRagdoll() ? 1 : 0;
					LyingStill += !Near->IsRagdoll() && Near->GetBody()->GetUpVector().Z < 0.7 ? 1 : 0;
				}
			}
			UE_LOG(LogGTPCrowd, Log, TEXT("crowd: bodies released %d (hands up reset %d, fear reset %d, dead reset %d), frozen far from the player %d, held up put back standing %d, fallen %d, lying without physics %d"),
				BodiesReleased, HandsUpReset, FearReset, DeadReset, FrozenFar, HeldPutBack, Fallen, LyingStill);
			if (SlideCount > 0)
			{
				GTP_TRACE(LogGTPCrowd, TEXT("crowd: feet: an ankle over a foot on the ground is %.0f cm/s off the ground's speed on average, %+.0f with its sign (%d looked at); the walk is made for %.0f cm/s, the run for %.0f"),
					SlideSum / SlideCount, SlideAhead / SlideCount, SlideCount, WalkFeet[0].Get(WalkAnimationSpeed), RunFeet.Get(RunAnimationSpeed));
				SlideSum = 0.0;
				SlideAhead = 0.0;
				SlideCount = 0;
			}
			if (StepCount > 0)
			{
				GTP_TRACE(LogGTPCrowd, TEXT("crowd: steps: the ball of a foot slips %.1f cm in the street from landing to leaving on average (%+.1f along, %.1f across), %.0f %% of the steps over 10 cm (%d looked at, %.2f s each)"),
					SlipSum / StepCount, SlipAlong / StepCount, SlipAcross / StepCount, 100.0 * StepsSlipped / StepCount, StepCount, StepSeconds / StepCount);
				SlipSum = SlipAlong = SlipAcross = StepSeconds = 0.0;
				StepCount = StepsSlipped = 0;
			}
			GTP_TRACE(LogGTPCrowd, TEXT("crowd: feet held: %s; %d people now of %d at most; their feet slip %.1f cm a step (%.0f %% over 10 cm, %d steps), left alone they would %.1f; bodies turned the way they go: %s, %.1f degrees on average, %.0f at most"),
				FeetHeld > 0 ? TEXT("on") : TEXT("off (CrowdFeetHeld=0)"), HeldNow, FeetHeld, HeldSteps > 0 ? HeldSlip / HeldSteps : 0.0, HeldSteps > 0 ? 100.0 * HeldSlipped / HeldSteps : 0.0, HeldSteps,
				HeldAloneSteps > 0 ? HeldAlone / HeldAloneSteps : 0.0, bWayLean ? TEXT("on") : TEXT("off (CrowdWayLean=0)"), LeanCount > 0 ? LeanSum / LeanCount : 0.0, LeanMost);
			HeldSlip = HeldAlone = LeanSum = LeanMost = 0.0;
			HeldSteps = HeldAloneSteps = HeldSlipped = LeanCount = 0;
			TellErrands();
			TellNatures();
			GTP_TRACE(LogGTPCrowd, TEXT("crowd: notice: %s; somebody turned his head to the player %d times since the start"),
				bNotice ? TEXT("on") : TEXT("off (-CrowdNotice=0)"), LookedAtPlayer);
			GTP_TRACE(LogGTPCrowd, TEXT("crowd: colours: %s; %d bodies put in the colours of their person since the start, %d garments dyed, %d times somebody found his own body again; %d outfits passed over (pink, lilac, lime)"),
				bColours ? TEXT("the same from afar and near") : TEXT("those of the body (-CrowdColours=0)"), BodiesColoured, GarmentsDyed, SameBodyAgain, LooksPassedOver);
			SayClothes();
			SayStands();
			SayTalkLife();
			SayPairs();
			GTP_TRACE(LogGTPCrowd, TEXT("crowd: builds: %s; %d bodies given since the start, %d of another build for want of a free one"),
				bBuilds ? TEXT("on") : TEXT("off (-CrowdBuilds=0)"), BodiesGiven, BodiesOfAnotherBuild);
			GTP_TRACE(LogGTPCrowd, TEXT("crowd: same hair: %s; bodies given with the hair he had from afar %d, with the same outline %d, with another %d; %d wear far hair now, within %.0f m"),
				bSameHair ? TEXT("on") : TEXT("off (CrowdSameHair=0, or see the line crowd: same hair of the start)"), HairAsAfar, HairSameShape, HairOther, FarHairNow, FarHairWithin / 100.f);
			int32 HairLit = 0;
			const int32 HairThere = CountHairUnderLamps(HairLit);
			GTP_TRACE(LogGTPCrowd, TEXT("crowd: hair and lamps: %s; %d hair meshes near and far, %d lit by lamps%s"), bLampsOnHair ? TEXT("lit by them (CrowdHairLamps=1)") : TEXT("kept off them"),
				HairThere, HairLit, !bLampsOnHair && HairLit > 0 ? TEXT(": HAIR WILL SHINE AT NIGHT") : TEXT(""));
			GTP_TRACE(LogGTPCrowd, TEXT("crowd: hair on the head: for the width of the bodies it was up to %.1f cm off, put right unless CrowdHairOnHead=0"), HairWasOff);
			GTP_TRACE(LogGTPCrowd, TEXT("crowd: faces: %s; %d live now, %d at most of %d, within %.0f m; woken %d times, %.2f ms the slowest; an upper lid went %.2f cm when it shut%s"),
				AGTPPedestrian::FacesLive() ? TEXT("on") : TEXT("off (-CrowdFaces=0)"), FacesNow, MostFaces, FaceRules.Most, FaceRules.Within / 100.f, FacesWoken, SlowestWake, LidMoved,
				FacesWoken > 20 && LidMoved < 0.2 ? TEXT(": THE FACES DO NOT ANSWER") : TEXT(""));
			GTP_TRACE(LogGTPCrowd, TEXT("crowd: faces waking: %s; the first pose takes %.2f ms of the game thread on average (%.2f at most), it is there after %.2f (%.2f at most); %d of the %d frames that made one were under 58 a second; %d faces made one at the start, there after %.2f ms (%.2f at most)"),
				AGTPPedestrian::FacesReady() ? TEXT("prepared, one at a time") : TEXT("all at once (CrowdFacesReady=0)"), WakesTimed > 0 ? WakeSum / WakesTimed : 0.0, SlowestWake,
				WakesTimed > 0 ? WakeWhole / WakesTimed : 0.0, SlowestWhole, SlowWakes, WakesTimed, AheadTimed, AheadTimed > 0 ? AheadSum / AheadTimed : 0.0, SlowestAhead);
			int32 StandOnRoad = 0, StandByPlayer = 0, StandAll = 0;
			for (int32 Index = 0; Index < Entities.Num(); ++Index)
			{
				const FGTPCrowdWalkerFragment* W = WalkerOf(Index);
				if (W && W->Errand.IsOn() && W->Errand.Phase == GTPErrand::EPhase::There)
				{
					++StandAll;
					StandOnRoad += Roadway.IsOn(W->Errand.Spot, 0.f) ? 1 : 0;
					StandByPlayer += GTPErrand::IsInPlayersWay(W->Errand.Spot, GTPWalk::FPoint{static_cast<float>(PlayerLocation.X), static_cast<float>(PlayerLocation.Y)}, Sight.Eye, static_cast<float>(PlayerRoom)) ? 1 : 0;
				}
			}
			GTP_TRACE(LogGTPCrowd, TEXT("crowd: off the road: %s; %d stand at something now, %d of them on a lane, %d within %d cm of the player and the camera; round a standing car: %s, %d on their way now, since the start %d went round one, %d turned back for want of a way, %d looks, %.2f ms at most in a frame"),
				bOffRoad ? TEXT("on") : TEXT("off (CrowdOffRoad=0)"), StandAll, StandOnRoad, StandByPlayer, PlayerRoom, bRoundCars ? TEXT("on") : TEXT("off (CrowdRoundCars=0)"),
				RoundNow, RoundTally.Round, RoundTally.Back, RoundTally.Looks, SlowestRounds);
			int32 HeadsAsleep = 0, HeadsBehind = 0;
			for (const AGTPPedestrian* Whose : NearActors)
			{
				HeadsAsleep += Whose && Whose->GetFace() && !Whose->IsFaceAlive() ? 1 : 0;
				HeadsBehind += Whose && Whose->IsHeadLeftBehind() ? 1 : 0;
			}
			GTP_TRACE(LogGTPCrowd, TEXT("crowd: heads kept: %s; %d faces asleep now, %d of them drawn in an old pose%s"),
				AGTPPedestrian::HeadsKept() ? TEXT("on") : TEXT("off (CrowdHeadsKept=0)"), HeadsAsleep, HeadsBehind,
				HeadsBehind > 0 ? TEXT(": A HEAD MAY BE BESIDE ITS NECK") : TEXT(""));
			GTP_TRACE(LogGTPCrowd, TEXT("crowd: street things: %s; %d known around the player in %d squares, looking for them takes %.2f ms at most; %d people beside their line for one now, %d without a way past; %d drawn within one now (most at once %d)"),
				bThings ? TEXT("walked round") : TEXT("walked through (-CrowdThings=0)"), static_cast<int32>(StreetScan.GetStore().Num()), static_cast<int32>(StreetScan.GetStore().NumSquares()),
				StreetScan.GetSlowest(), GoingRoundThing, NoWayPastThing, DrawnInThing, MostDrawnInThing);
			GTP_TRACE(LogGTPCrowd, TEXT("crowd: letting others pass: %s; %d slowed down for somebody now, %d times since the start somebody had enough of it"),
				bFlow ? TEXT("on") : TEXT("off (-CrowdFlow=0)"), GivingWay, HeldLong);
			if (LookCount > 0)
			{
				GTP_TRACE(LogGTPCrowd, TEXT("crowd: bodies look %.0f degrees off the way they go on average, by their shoulders (%d looked at, %.1f %% over 45)"),
					LookSum / LookCount, LookCount, 100.0 * LookAstray / LookCount);
				LookSum = 0.0;
				LookCount = 0;
				LookAstray = 0;
			}
			UE_LOG(LogGTPCrowd, Log, TEXT("crowd: room: %s; pairs of people one in the other (under 40 cm) %d now (most %d), %d where the graph has them; since the start: %d put out of a wall, %d not drawn because the camera was in them"),
				bBodySpace ? TEXT("on") : TEXT("off (-CrowdSpace=0)"), PairsInOneAnother, MostPairsInOneAnother, PairsWithoutSpace, PutOutOfWalls, HiddenAtCamera);
			GTP_TRACE(LogGTPCrowd, TEXT("crowd: stepping aside: %s, shoulders %s; within 25 m of the player since the last line: %d pairs under 40 cm at most, the nearest two %.0f cm apart; %d held up by others now (%d at most); shoulders turned %.0f degrees at most; it takes %.3f ms a frame, %.3f at most"),
				bAvoid ? TEXT("two seconds ahead") : TEXT("when they are there (CrowdAvoid=0)"), bShoulders ? TEXT("turned") : TEXT("as the walk has them (CrowdShoulders=0)"),
				PairsNearPlayer, NearestPair < 1.e8 ? NearestPair : 0.0, HeldUpNow, MostHeldUp, MostShoulders, SpaceCount > 0 ? SpaceSum / SpaceCount : 0.0, SpaceMost);
			PairsNearPlayer = 0;
			NearestPair = 1.e9;
			MostHeldUp = 0;
			MostShoulders = 0.0;
			SpaceSum = SpaceMost = 0.0;
			SpaceCount = 0;
			GTP_TRACE(LogGTPCrowd, TEXT("crowd: before the gun: %s; the player aimed for %.1f s since the last line; two seconds later the nearest was at %.0f cm (0: nobody near), %.1f people on average nearer than they should; hands up: %s; %d step back now, %d at most"),
				ArmedRoom > 0 ? *FString::Printf(TEXT("people leave him %d cm"), ArmedRoom) : TEXT("the room of everybody (CrowdArmedRoom=0)"), AimedFor, NearestToGun < 1.e8 ? NearestToGun : 0.0,
				AimedFor > 0.0 ? WithinGun / AimedFor : 0.0, WorksHandsUp() ? TEXT("elbows at the shoulders") : TEXT("the baked loop (CrowdHandsUp=0 or -CrowdLife=0)"), SteppingBack, MostSteppingBack);
			AimedFor = 0.0;
			NearestToGun = 1.e9;
			WithinGun = 0.0;
			MostSteppingBack = 0;
			// And of the bodies thrown by the player's car: none higher than a car's roof, none left lying on a car.
			const AGTPPedestrian::FRagdollTally& Thrown = AGTPPedestrian::GetRagdollTally();
			UE_LOG(LogGTPCrowd, Log, TEXT("crowd: run over: %d people hit by the player's car, %d bodies fell; highest a pelvis went above its ground %.0f cm (bound %.0f), fastest part found %.0f cm/s, %d frames brought back within bounds, %d bodies slid off a car, %d dropped through one; %d kept with their person while they fell, %d taken still moving"),
				CarHits, Thrown.Started, Thrown.HighestCm, GTPImpact::FBodyBounds().MaxHeightCm, Thrown.FastestCmS, Thrown.Bounded, Thrown.SlidOff, Thrown.Dropped,
				Thrown.KeptFalling, Thrown.TakenMoving);
		}
	}
	const UGTPThreatSubsystem* HoldUp = UGTPThreatSubsystem::IsEnabled() && GetWorld() ? GetWorld()->GetSubsystem<UGTPThreatSubsystem>() : nullptr;
	// The player's car, once for everybody: its box and its speed, to know whom it reaches this frame.
	ReadPlayerCar();
	KeepApart(DeltaTime);
	SharePoses(DeltaTime);
	// Follow the entities: position, and the animation that matches what the person does.
	int32 ShownGrooms = 0;
	ShadowSeen = ShadowWhole = AtLastLevel = 0;
	SteppingBack = 0;
	LetGoNow = 0;
	StandsNow = TalksNow = 0;
	for (int32 Slot = 0; Slot < NearActors.Num(); ++Slot)
	{
		AGTPPedestrian* Actor = NearActors[Slot];
		const int32 EntityIndex = NearEntity[Slot];
		FGTPCrowdWalkerFragment* W = EntityIndex != INDEX_NONE ? WalkerOf(EntityIndex) : nullptr;
		if (!Actor || !W)
		{
			continue;
		}
		if (Actor->IsRagdoll())
		{
			// Run over: the person stays where his body lies, down, until the body is given to somebody else. He used to
			// walk on unseen after 10 s while the body stayed on the road, and his state could go "hands up" under a gun.
			W->Walker.Pause = FMath::Max(W->Walker.Pause, 1.f);
			// ...and he does not leap out of the way of the next car (GTPWalk::Dodge): his body lies where it fell.
			W->Walker.Down = 1.f;
			W->Walker.DodgeTimeLeft = 0.f;
			W->Speed = 0.f;
			LetGo(Actor, *W, GTPArms::EGesture::None);
			if (UGTPThreatResponseComponent* Fear = Actor->FindComponentByClass<UGTPThreatResponseComponent>())
			{
				Fear->StayDown();
			}
			continue;
		}
		const GTPBodySpace::FBody& Room = NearSpace[static_cast<std::size_t>(Slot)];
		const FVector Drawn(W->Location.X + Room.PushX, W->Location.Y + Room.PushY, W->GroundZ);
		W->Beside = GTPWalk::FPoint{Room.PushX, Room.PushY};
		if (PlayerCarReaches(Drawn))
		{
			HitByPlayerVehicle(Slot);
			continue;
		}
		// One authority for a person who has a body: the body's fear. The walker is put in line with it every frame,
		// whatever happened in between (an event missed while the body was changing hands, a panic that overrode
		// the pause): held up = standing with the hands up, fleeing = running, neither = no hands-up pause left.
		if (const UGTPThreatResponseComponent* Fear = HoldUp ? Actor->FindComponentByClass<UGTPThreatResponseComponent>() : nullptr)
		{
			const EGTPThreatState State = Fear->GetState();
			const bool bHeld = State == EGTPThreatState::HandsUp || State == EGTPThreatState::Complying;
			const bool bStands = W->Walker.PauseKind == GTPWalk::EPause::HandsUp && W->Walker.Pause > 0.f && W->Walker.FleeTimeLeft <= 0.f;
			// Away from the gun when there is one; from what he already ran from otherwise (a noise).
			const FVector Origin = HoldUp->GetOrigin();
			const GTPWalk::FPoint From = HoldUp->HasThreat() ? GTPWalk::FPoint{float(Origin.X), float(Origin.Y)} : W->Walker.Threat;
			if (bHeld && !bStands)
			{
				GTPWalk::Freeze(W->Walker, From, 60.f, GTPWalk::EPause::HandsUp);
				++HeldPutBack;
			}
			else if (!bHeld && W->Walker.PauseKind == GTPWalk::EPause::HandsUp)
			{
				W->Walker.Pause = 0.f;
				W->Walker.PauseKind = GTPWalk::EPause::None;
			}
			else if (bNature && State == EGTPThreatState::Backing)
			{
				// The bold does not run from a gun held on him: he faces it, his hands before him.
				if (W->Walker.FleeTimeLeft <= 0.f && !W->Act.IsWaiting())
				{
					const bool bAlready = W->Act.Do == GTPNature::EDo::Easy;
					W->Act = GTPNature::FAct();
					W->Act.Do = GTPNature::EDo::Easy;
					W->Act.About = GTPNature::EEvent::Threat;
					W->Act.At = From;
					W->Act.For = 1.2f;
					DoneAboutIt[static_cast<int32>(GTPNature::EDo::Easy)] += bAlready ? 0 : 1;
				}
			}
			else if ((State == EGTPThreatState::Fleeing || State == EGTPThreatState::Backing) && W->Walker.FleeTimeLeft <= 0.f)
			{
				GTPWalk::Flee(Graph, W->Walker, From, Settings);
			}
			if (bHeld)
			{
				if (WorksHandsUp() && HoldUp->HasThreat())
				{
					// He keeps his eyes on whoever holds the gun, who walks round him.
					const FVector Holder = HoldUp->GetSource()->GetActorLocation();
					W->Walker.Threat = GTPWalk::FPoint{static_cast<float>(Holder.X), static_cast<float>(Holder.Y)};
				}
				// Standing since this very frame: the pose must not wait for the walker's next step.
				W->Speed = 0.f;
			}
		}
		if (bNature)
		{
			LookForBump(Slot, *W, Drawn);
		}
		FLegs& Own = NearLegs[Slot];
		if (bWayLean && Own.bPlaced && DeltaTime > UE_KINDA_SMALL_NUMBER)
		{
			// Let past or on his way back to his line he goes a little aside: he looks where he goes, he is not a crab.
			const double Heading = FMath::DegreesToRadians(static_cast<double>(W->Yaw));
			const FVector Went = (Drawn - Own.Place) / DeltaTime;
			const bool bGoes = Own.bWalks && Went.Size2D() < 700.0;
			Own.Lean = GTPFootHold::TurnTowards(Own.Lean, bGoes ? static_cast<float>(Went.X * FMath::Cos(Heading) + Went.Y * FMath::Sin(Heading)) : 0.f,
				bGoes ? static_cast<float>(Went.Y * FMath::Cos(Heading) - Went.X * FMath::Sin(Heading)) : 0.f, DeltaTime);
			if (bGoes)
			{
				LeanSum += FMath::Abs(Own.Lean);
				LeanMost = FMath::Max(LeanMost, static_cast<double>(FMath::Abs(Own.Lean)));
				++LeanCount;
			}
		}
		if (Own.Steps.IsOn())
		{
			// His place waits for him. Turned as he was when it came: his feet do not turn in the air.
			W->Staggers = 0.1f;
			Own.Kept = static_cast<float>(FMath::FindDeltaAngleDegrees(static_cast<double>(W->Yaw + Own.Lean), static_cast<double>(Own.HeldYaw)));
		}
		else
		{
			Own.Kept = FMath::FInterpConstantTo(Own.Kept, 0.f, DeltaTime, 240.f);
		}
		Actor->SetActorLocationAndRotation(Drawn, FRotator(0.f, W->Yaw + Own.Lean + Own.Kept, 0.f), false, nullptr, ETeleportType::None);
		// The economy of the legacy pedestrians and of the AI cars, which the near characters of the crowd never had:
		// beyond NearDetailDistance a coarser level (and no shadow, with CrowdShadowMetres=0), and a pose refreshed less often with distance (the
		// garments and the face follow the body's pose, so they are refreshed at the body's rate).
		const float PlayerDistance = FVector::Dist2D(W->Location, PlayerLocation);
		const bool bDetail = NearDetailDistance <= 0.f || PlayerDistance <= NearDetailDistance;
		const USkeletalMesh* BodyMesh = Actor->GetBody() ? Actor->GetBody()->GetSkeletalMeshAsset() : nullptr;
		const bool bAtCamera = NearAtCamera[static_cast<std::size_t>(Slot)];
		// From the camera, not from the player: that is where he is looked at from.
		const float SeenFrom = GTPWalk::Distance(GTPWalk::FPoint{static_cast<float>(Drawn.X), static_cast<float>(Drawn.Y)}, Sight.Eye);
		const int32 Coarsest = GTPPersonCost::CoarsestAt(CostRules, SeenFrom, PixelsAtMetre, Own.bLastLevel);
		const int32 FarLevel = FMath::Clamp(bLevels && Own.bLastLevel ? Coarsest : NearFarLOD, 0, FMath::Max(0, (BodyMesh ? BodyMesh->GetLODNum() : 1) - 1));
		// The shadow of all he wears, from his feet up, as long as he has a body; the far one that follows casts its own.
		const bool bWholeShadow = CostRules.WholeShadowWithin > 0.f && GTPPersonCost::IsWithin(CostRules, CostRules.WholeShadowWithin, SeenFrom, PixelsAtMetre, true);
		Actor->SetDetail(!bAtCamera, bDetail || bWholeShadow, bDetail ? -1 : FarLevel);
		ShadowSeen += bAtCamera ? 0 : 1;
		ShadowWhole += !bAtCamera && bWholeShadow ? 1 : 0;
		AtLastLevel += !bAtCamera && bLevels && Own.bLastLevel ? 1 : 0;
		if (bLevels)
		{
			Actor->SetLevels(GTPPersonCost::LevelAt(CostRules, Actor->GetWornTriangles(), SeenFrom, PixelsAtMetre, Actor->GetLeastLevel(), 0, Coarsest, CostRules.Skin, CostRules.Round),
				GTPPersonCost::LevelAt(CostRules, Actor->GetFaceTriangles(), SeenFrom, PixelsAtMetre, Actor->GetFaceLevel(), AGTPPedestrian::FaceNearLevel, CostRules.FaceCoarsest, CostRules.FaceSkin, CostRules.FaceRound));
		}
		Actor->SetClothesShadow(bWholeShadow || GTPPersonCost::IsWithin(CostRules, CostRules.ShadowsWithin, SeenFrom, PixelsAtMetre, Actor->HasClothesShadow()));
		// A groom only near the player (its tick is its cost); further away the far hair mesh and the painted scalp.
		ShownGrooms += Actor->SetHairNear(!bAtCamera && bGrooms && PlayerDistance <= CrowdGroomDistance * Care
			&& GTPPersonCost::IsWithin(CostRules, CostRules.HairWithin, SeenFrom, PixelsAtMetre, Actor->IsHairNear())) ? 1 : 0;
		if (bNearReduceAnimRate)
		{
			Actor->SetAnimInterval(NearPoses[static_cast<std::size_t>(Slot)].Every);
		}
		if (AGTPPedestrian::BlendsLoops())
		{
			Own.bLooked = false;
			MoveLegs(Slot, Actor, *W, Drawn, PlayerDistance, DeltaTime);
			Actor->TurnShoulders(Room.Shoulders);
			for (int32 Side = 0; Side < 2 && !Own.bLooked; ++Side)
			{
				// He stands, runs or is not one of those held: his feet go back to where the loops have them.
				Own.Hold[Side].Forget();
				if (Own.Hold[Side].IsOff())
				{
					Own.Hold[Side].Let(DeltaTime);
					Actor->HoldFoot(Side, FVector(Own.Hold[Side].GetX(), Own.Hold[Side].GetY(), 0.0));
				}
			}
			if (bStagger)
			{
				// After the feet held as he walks: he does not walk now.
				const bool bSteps = Own.Steps.IsOn();
				if (bSteps)
				{
					Own.Steps.Look(static_cast<float>(Drawn.X), static_cast<float>(Drawn.Y), DeltaTime);
				}
				for (int32 Side = 0; Side < 2 && (bSteps || Own.bStepped); ++Side)
				{
					Own.Hold[Side] = GTPFootHold::FHold();
					Actor->HoldFoot(Side, bSteps ? FVector(Own.Steps.OffX(Side), Own.Steps.OffY(Side), Own.Steps.Up(Side)) : FVector::ZeroVector);
				}
				Actor->LowerHips(bSteps ? Own.Steps.Down() : 0.f);
				Own.bStepped = bSteps;
			}
			bool bSpeaks = false;
			GTPArms::EGesture Gesture = bLife ? GestureOf(*W, bSpeaks) : GTPArms::EGesture::None;
			Own.HandsLeft = FMath::Max(0.f, Own.HandsLeft - DeltaTime);
			if (Own.HandsLeft > 0.f && Gesture != GTPArms::EGesture::HandsUp && W->Walker.Down <= 0.f)
			{
				Gesture = Own.Hands;
				bSpeaks = false;
			}
			if (bTalkLife)
			{
				LiveStand(Slot, *Actor, *W, !Own.bWalks);
			}
			if (bPairs && W->Pair.Index >= 0)
			{
				// He looks at the one he walks and talks with, now and then.
				bool bTalk = false;
				const bool bHisWord = SpeaksWalking(*W, bTalk);
				Own.Gaze.bTalks = bTalk || (bTalkLife && Own.Gaze.bTalks);
				if (bTalk)
				{
					const GTPPairs::FLead& Lead = PairLeads[static_cast<std::size_t>(W->Pair.Index)];
					const GTPWalk::FPoint& There = W->Pair.bLeads ? Lead.Other : Lead.At;
					const float To = static_cast<float>(FMath::FindDeltaAngleDegrees(static_cast<double>(W->Yaw), FMath::RadiansToDegrees(FMath::Atan2(There.Y - W->Location.Y, There.X - W->Location.X))));
					Own.Gaze.TalkSide = GTPPairs::Looks(GetWorld()->GetTimeSeconds(), W->Own, bHisWord, To);
				}
			}
			if (bNotice)
			{
				MoveHead(NearLegs[Slot], Actor, *W, Drawn, Gesture == GTPArms::EGesture::ReadPhone || Gesture == GTPArms::EGesture::Film, DeltaTime);
			}
			if (bLife)
			{
				// Down once he has turned his back to the bench and stands where he should.
				const GTPErrand::FErrand& At = W->Errand;
				const float Turned = static_cast<float>(FMath::RadiansToDegrees(FMath::Atan2(At.Faces.Y - At.Spot.Y, At.Faces.X - At.Spot.X)));
				const bool bSits = bBenches && GTPErrand::Sits(At) && FMath::Abs(FMath::FindDeltaAngleDegrees(W->Yaw, Turned)) < 10.f
					&& FMath::Abs(Room.PushX) + FMath::Abs(Room.PushY) < 4.f;
				Actor->SetSeat(bSits, At.SeatBack, At.SeatHeight, !At.IsOn(), bSitLife ? W->Own : -1.f);
				// The hand with the bag does not hit.
				LetGo(Actor, *W, Gesture);
				const bool bBag = HasBag(*W);
				Actor->Carry(GTPCarry::LoadOf(W->Own, NearWoman[Slot]), NearWoman[Slot], NearBuild[Slot]);
				Actor->SetGesture(Gesture, W->Own, bSpeaks, bBag, bSits, W->Act.FistOut() * (W->Act.bLeft && !bBag ? -1.f : 1.f));
			}
			continue;
		}
		const bool bMoving = W->Speed > 1.f;
		if (!bMoving)
		{
			const bool bHandsUp = W->Walker.PauseKind == GTPWalk::EPause::HandsUp && HandsUp;
			const bool bGawk = W->Walker.PauseKind == GTPWalk::EPause::Gawk && Cower;
			UAnimSequenceBase* Still = bHandsUp ? HandsUp.Get() : (bGawk ? Cower.Get() : Idle.Get());
			Actor->PlayLoop(Still, 1.f);
			SayWhatIsPlayed(Actor, Still, bHandsUp ? TEXT("hands up") : (bGawk ? TEXT("cower") : TEXT("idle")));
		}
		else if ((W->Walker.FleeTimeLeft > 0.f || W->Walker.DodgeTimeLeft > 0.f) && Run)
		{
			Actor->PlayLoop(FearRun ? FearRun.Get() : Run.Get(), W->Speed / RunAnimationSpeed);
		}
		else
		{
			Actor->PlayLoop(Walk, W->Speed / WalkAnimationSpeed);
			SayWhatIsPlayed(Actor, Walk, TEXT("walk"));
		}
	}
	GroomsShown = ShownGrooms;
	MostSteppingBack = FMath::Max(MostSteppingBack, SteppingBack);
	MostGroomsShown = FMath::Max(MostGroomsShown, ShownGrooms);
	if (AGTPPedestrian::FacesLive() && AGTPPedestrian::BlendsLoops() && FaceRules.Most > 0)
	{
		LiveFaces(DeltaTime);
	}
}

void UGTPCrowdSubsystem::LiveFaces(float DeltaTime)
{
	const int32 Count = NearActors.Num();
	FaceAway.SetNum(Count);
	for (int32 Slot = 0; Slot < Count; ++Slot)
	{
		const AGTPPedestrian* Actor = NearActors[Slot];
		const FGTPCrowdWalkerFragment* W = Actor && NearEntity[Slot] != INDEX_NONE ? WalkerOf(NearEntity[Slot]) : nullptr;
		// Who lies where a car threw him has his eyes open: his body follows the physics, his face with it.
		const bool bMay = W && Actor->GetFace() && !Actor->IsRagdoll() && !Actor->IsHidden();
		const GTPWalk::FPoint At = bMay ? GTPWalk::FPoint{static_cast<float>(Actor->GetActorLocation().X), static_cast<float>(Actor->GetActorLocation().Y)} : GTPWalk::FPoint();
		const float Away = bMay ? GTPWalk::Distance(At, Sight.Eye) : -1.f;
		FaceAway[Slot] = bMay && (Away < 200.f || GTPWalk::IsLookedAt(Sight, At)) ? Away : -1.f;
	}
	const bool bTurns = AGTPPedestrian::FacesReady();
	FaceHad = FaceAlive;
	FacesNow = GTPFaceLife::Choose(FaceRules, FaceAway, FaceAlive, Count);
	if (bTurns)
	{
		FacesNow = FaceTurns.Let(DeltaTime, FaceAway, FaceHad, FaceAlive, Count);
	}
	// The frame that made a first pose is the one after it was asked for, and its length is known in the one after that.
	SlowWakes += ++WokenAgo == 2 && DeltaTime > 1.f / 58.f ? 1 : 0;
	MostFaces = FMath::Max(MostFaces, FacesNow);
	for (int32 Slot = 0; Slot < Count; ++Slot)
	{
		AGTPPedestrian* Actor = NearActors[Slot];
		if (!Actor || (!FaceAlive[Slot] && !Actor->IsFaceAlive()))
		{
			continue;
		}
		double WakeGame = 0.0, WakeAll = 0.0;
		if (Actor->TakeFaceCost(WakeGame, WakeAll))
		{
			TellWake(*Actor, WakeGame, WakeAll, !FaceAlive[Slot]);
		}
		if (FaceAlive[Slot] != Actor->IsFaceAlive())
		{
			const double Began = FPlatformTime::Seconds();
			const bool bLives = Actor->SetFaceAlive(FaceAlive[Slot]);
			if (bLives)
			{
				++FacesWoken;
				WokenAgo = 0;
				if (!bTurns)
				{
					const double Took = 1000.0 * (FPlatformTime::Seconds() - Began);
					TellWake(*Actor, Took, Took, false);
				}
			}
			if (LidOf == Slot)
			{
				LidOf = INDEX_NONE;
			}
		}
		const FGTPCrowdWalkerFragment* W = NearEntity[Slot] != INDEX_NONE ? WalkerOf(NearEntity[Slot]) : nullptr;
		if (!W || !Actor->IsFaceAlive())
		{
			continue;
		}
		GTPFaceLife::FAsked Asked;
		GestureOf(*W, Asked.bSpeaks);
		const bool bHandsUp = W->Walker.PauseKind == GTPWalk::EPause::HandsUp && W->Walker.Pause > 0.f;
		const bool bCowers = W->Act.Stands() && (W->Act.Do == GTPNature::EDo::Cower || W->Act.Do == GTPNature::EDo::Easy);
		const bool bCross = W->Act.Stands() && (W->Act.Do == GTPNature::EDo::Fight || W->Act.Do == GTPNature::EDo::Protest);
		Asked.Mood = W->Walker.FleeTimeLeft > 0.f || bHandsUp || bCowers ? GTPFaceLife::EMood::Afraid : (bCross ? GTPFaceLife::EMood::Angry : GTPFaceLife::EMood::Calm);
		Asked.ToTurn = bNotice ? NearLegs[Slot].Gaze.Want - NearLegs[Slot].Gaze.Yaw : 0.f;
		// What the face showed until now, against where its lid was: the proof in the log that the rig answers.
		FVector Lid = FVector::ZeroVector;
		const float Shut = NearFaces[Slot].Get().Blink;
		if ((LidOf == INDEX_NONE || LidOf == Slot) && Actor->GetLid(Lid))
		{
			if (Shut <= 0.f)
			{
				LidOpen = Lid;
				LidOf = Slot;
			}
			else if (Shut >= 1.f && LidOf == Slot)
			{
				LidMoved = FMath::Max(LidMoved, FVector::Dist(Lid, LidOpen));
			}
		}
		NearFaces[Slot].Advance(DeltaTime, Asked);
		Actor->SetFace(NearFaces[Slot].Get());
	}
	// The bodies are dressed once, at the start: each face makes one pose then, a body a frame, and the rig is ready long
	// before anybody comes near. The next frame finds it awake for nobody and puts it back to sleep, above.
	if (bTurns && FacesPrepared < Count)
	{
		AGTPPedestrian* Next = NearActors[FacesPrepared++];
		if (Next && !Next->IsFaceAlive())
		{
			Next->SetFaceAlive(true);
		}
	}
}

void UGTPCrowdSubsystem::TellWake(const AGTPPedestrian& Actor, double Game, double Whole, bool bAhead)
{
	if (!bFaceSaid)
	{
		bFaceSaid = true;
		GTP_TRACE(LogGTPCrowd, TEXT("crowd: faces: the first that lives: %s"), *Actor.SayFace());
	}
	if (bAhead)
	{
		++AheadTimed;
		AheadSum += Whole;
		SlowestAhead = FMath::Max(SlowestAhead, Whole);
		return;
	}
	++WakesTimed;
	WakeSum += Game;
	WakeWhole += Whole;
	SlowestWake = FMath::Max(SlowestWake, Game);
	SlowestWhole = FMath::Max(SlowestWhole, Whole);
}

void UGTPCrowdSubsystem::ReadFeet(FLegs& Legs, GTPGait::FTrim* Trim, AGTPPedestrian& Actor, GTPGait::FFootSpeed& Feet, const TCHAR* What, bool bHolds, float DeltaTime)
{
	static const FName Bones[2] = {FName(TEXT("foot_l")), FName(TEXT("foot_r"))};
	const USkeletalMeshComponent* Body = Actor.GetBody();
	if (!Body || Body->GetBoneIndex(Bones[0]) == INDEX_NONE || Body->GetBoneIndex(Bones[1]) == INDEX_NONE)
	{
		return;
	}
	// From the body to the foot, along the way he faces: how he moves in the world is not in it.
	const FVector Forward = Actor.GetActorForwardVector();
	const FVector Root = Body->GetComponentLocation();
	const float Tall = FMath::Max(static_cast<float>(Actor.GetActorScale3D().Z), 0.5f);
	static const FName Balls[2] = {FName(TEXT("ball_l")), FName(TEXT("ball_r"))};
	const bool bBalls = Body->GetBoneIndex(Balls[0]) != INDEX_NONE && Body->GetBoneIndex(Balls[1]) != INDEX_NONE;
	const bool bHeld = bHolds && bBalls;
	Legs.bLooked = bHeld;
	HeldNow += bHeld ? 1 : 0;
	for (int32 Side = 0; Side < 2; ++Side)
	{
		// What this pose had of it: the loop is read without.
		const FVector Had = bHeld ? Actor.GetFootOff(Side) : FVector::ZeroVector;
		if (bBalls)
		{
			// As it is seen: the body is where it is drawn in this frame, and so is the pose.
			const FVector Ball = Body->GetSocketLocation(Balls[Side]);
			GTPGait::FPlanted::FStep Step;
			if (bHeld)
			{
				GTPFootHold::FHold& Hold = Legs.Hold[Side];
				if (Hold.Look(static_cast<float>(Ball.X), static_cast<float>(Ball.Y), static_cast<float>(Had.X), static_cast<float>(Had.Y), static_cast<float>(Ball.Z - Root.Z) / Tall,
					static_cast<float>(Forward.X), static_cast<float>(Forward.Y), Legs.Speed, DeltaTime, Step))
				{
					HeldAlone += FMath::Sqrt(FMath::Square(Step.Along) + FMath::Square(Step.Across));
					++HeldAloneSteps;
					if (Trim && Feet.IsKnown())
					{
						Trim->Step(Legs.Speed * Step.Seconds - Step.Along, Legs.Speed * Step.Seconds);
					}
				}
				Actor.HoldFoot(Side, FVector(Hold.GetX(), Hold.GetY(), 0.0));
			}
			if (Legs.Planted[Side].Look(static_cast<float>(Ball.X), static_cast<float>(Ball.Y), static_cast<float>(Ball.Z - Root.Z) / Tall,
				static_cast<float>(Forward.X), static_cast<float>(Forward.Y), Legs.Speed, DeltaTime, Step))
			{
				const double Slip = FMath::Sqrt(FMath::Square(Step.Along) + FMath::Square(Step.Across));
				SlipSum += Slip;
				SlipAlong += Step.Along;
				SlipAcross += Step.Across;
				StepSeconds += Step.Seconds;
				StepsSlipped += Slip > 10.0 ? 1 : 0;
				++StepCount;
				HeldSlip += bHeld ? Slip : 0.0;
				HeldSteps += bHeld ? 1 : 0;
				HeldSlipped += bHeld && Slip > 10.0 ? 1 : 0;
				if (Trim && !bHeld && Feet.IsKnown())
				{
					// What his feet went back under him during the step, against what he went over the ground.
					Trim->Step(Legs.Speed * Step.Seconds - Step.Along, Legs.Speed * Step.Seconds);
				}
			}
		}
		const FVector Foot = Body->GetSocketLocation(Bones[Side]) - Root - Had;
		const float Ahead = static_cast<float>(FVector::DotProduct(Foot, Forward)) / Tall;
		const float Height = static_cast<float>(Foot.Z) / Tall;
		if (Legs.bFeet && DeltaTime > 0.f)
		{
			if (Feet.IsDown(Legs.Height[Side]) && Feet.IsDown(Height))
			{
				const float Back = (Legs.Ahead[Side] - Ahead) * Tall / DeltaTime;
				SlideSum += FMath::Abs(Back - Legs.Speed);
				SlideAhead += Back - Legs.Speed;
				++SlideCount;
				if (Trim && !bBalls && Feet.IsKnown())
				{
					Trim->Add(Back, Legs.Speed);
				}
			}
			if (Feet.Add(Legs.Ahead[Side], Legs.Height[Side], Ahead, Height, DeltaTime, Legs.Rate, Legs.Share))
			{
				GTP_TRACE(LogGTPCrowd, TEXT("crowd: feet: the %s loop is made for %.0f cm/s, read on the feet of those who play it"), What, Feet.Get(0.f));
			}
		}
		Legs.Ahead[Side] = Ahead;
		Legs.Height[Side] = Height;
	}
	Legs.bFeet = true;
}

void UGTPCrowdSubsystem::ReadShoulders(const AGTPPedestrian& Actor, const FVector& Way)
{
	static const FName Bones[2] = {FName(TEXT("clavicle_l")), FName(TEXT("clavicle_r"))};
	const USkeletalMeshComponent* Body = Actor.GetBody();
	if (!Body || !Body->WasRecentlyRendered(0.1f) || Body->GetBoneIndex(Bones[0]) == INDEX_NONE || Body->GetBoneIndex(Bones[1]) == INDEX_NONE)
	{
		return;
	}
	// From the left shoulder to the right one; what is before him is at a right angle to it (x forward, y right, z up).
	const FVector Side = (Body->GetSocketLocation(Bones[1]) - Body->GetSocketLocation(Bones[0])).GetSafeNormal2D();
	const FVector Look = FVector::CrossProduct(Side, FVector::UpVector);
	const FVector Goes = Way.GetSafeNormal2D();
	if (Look.IsNearlyZero() || Goes.IsNearlyZero())
	{
		return;
	}
	const double Off = FMath::RadiansToDegrees(FMath::Acos(FMath::Clamp(FVector::DotProduct(Look, Goes), -1.0, 1.0)));
	LookSum += Off;
	++LookCount;
	LookAstray += Off > 45.0 ? 1 : 0;
}

void UGTPCrowdSubsystem::MoveHead(FLegs& Legs, AGTPPedestrian* Actor, const FGTPCrowdWalkerFragment& W, const FVector& Drawn, bool bReads, float DeltaTime)
{
	const APawn* Player = UGameplayStatics::GetPlayerPawn(GetWorld(), 0);
	GTPGaze::FSeen Seen;
	if (Player && !Player->IsHidden())
	{
		const FVector To = Player->GetActorLocation() - Drawn;
		Seen.bPlayer = true;
		Seen.Away = static_cast<float>(To.Size2D());
		Seen.Side = FMath::FindDeltaAngleDegrees(W.Yaw, static_cast<float>(FMath::RadiansToDegrees(FMath::Atan2(To.Y, To.X))));
		Seen.Speed = static_cast<float>(Player->GetVelocity().Size2D());
	}
	const bool bBusy = bReads || W.Walker.FleeTimeLeft > 0.f || W.Walker.DodgeTimeLeft > 0.f || W.Walker.Down > 0.f
		|| (W.Walker.Pause > 0.f && (W.Walker.PauseKind == GTPWalk::EPause::HandsUp || W.Walker.PauseKind == GTPWalk::EPause::Gawk));
	LookedAtPlayer += GTPGaze::Step(Legs.Gaze, Seen, Legs.bWalks || W.Errand.IsOn(), bBusy, ReactionRng.Next(), DeltaTime, GTPGaze::FSettings()) ? 1 : 0;
	// The body is turned a little already: the head has that much less to do.
	Actor->TurnHead(Legs.Gaze.Yaw - Legs.Lean);
}

UGTPCrowdSubsystem::FCardCost UGTPCrowdSubsystem::CountCard() const
{
	FCardCost Sum;
	for (int32 Slot = 0; Slot < NearActors.Num(); ++Slot)
	{
		AGTPPedestrian::FDrawnCost One;
		const AGTPPedestrian* Actor = NearActors[Slot];
		if (!Actor || !NearEntity.IsValidIndex(Slot) || NearEntity[Slot] == INDEX_NONE || !Actor->GetDrawnCost(One))
		{
			continue;
		}
		++Sum.People;
		Sum.Vertices += One.Vertices;
		Sum.Triangles += One.Triangles;
		Sum.Draws += One.Draws;
		Sum.ShadowTriangles += One.ShadowTriangles;
		Sum.ShadowDraws += One.ShadowDraws;
		Sum.Grooms += One.bGroom ? 1 : 0;
		++Sum.ByLevel[FMath::Clamp(One.BodyLevel, 0, 3)];
	}
	return Sum;
}

void UGTPCrowdSubsystem::SharePoses(float DeltaTime)
{
	NearPoses.resize(static_cast<std::size_t>(NearActors.Num()));
	for (int32 Slot = 0; Slot < NearActors.Num(); ++Slot)
	{
		GTPPoseShare::FPerson& Pose = NearPoses[static_cast<std::size_t>(Slot)];
		const AGTPPedestrian* Actor = NearActors[Slot];
		const FGTPCrowdWalkerFragment* W = NearEntity[Slot] != INDEX_NONE ? WalkerOf(NearEntity[Slot]) : nullptr;
		if (!Actor || !W || Actor->IsRagdoll())
		{
			// Nobody, or a body that falls: it has its own pace, and takes nobody's place.
			Pose.Distance = NearRadius * 2.f;
			Pose.bInPicture = false;
			continue;
		}
		Pose.Distance = static_cast<float>(FVector::Dist2D(W->Location, PlayerLocation));
		Pose.Every = Actor->GetAnimInterval();
		// Sight is a little wider than the picture; who touches the camera is in it whatever the side he stands on.
		const GTPWalk::FPoint At{static_cast<float>(W->Location.X), static_cast<float>(W->Location.Y)};
		Pose.bInPicture = GTPWalk::IsLookedAt(Sight, At) || GTPWalk::Distance(At, Sight.Eye) < 200.f;
	}
	PoseShare.Give(PoseRules, NearPoses, Care);
	// The nearest of those in the picture: their feet are looked at.
	HeldNow = 0;
	std::vector<float> Far;
	for (const GTPPoseShare::FPerson& Pose : NearPoses)
	{
		if (Pose.bInPicture)
		{
			Far.push_back(Pose.Distance);
		}
	}
	float Within = FeetHeld > 0 ? NearRadius * 2.f : -1.f;
	if (FeetHeld > 0 && static_cast<int32>(Far.size()) > FeetHeld)
	{
		std::nth_element(Far.begin(), Far.begin() + (FeetHeld - 1), Far.end());
		Within = Far[static_cast<std::size_t>(FeetHeld - 1)];
	}
	for (int32 Slot = 0; Slot < NearActors.Num(); ++Slot)
	{
		const GTPPoseShare::FPerson& Pose = NearPoses[static_cast<std::size_t>(Slot)];
		NearLegs[Slot].bMayHold = Pose.bInPicture && Pose.Distance <= Within;
	}
	const float Poses = GTPPoseShare::PosesAnImage(NearPoses, DeltaTime);
	PosesNow = Poses;
	PosesSum += Poses;
	MostPoses = FMath::Max(MostPoses, Poses);
	SlowFrames += DeltaTime > 1.f / 58.f ? 1 : 0;
	++PosesFrames;
}

void UGTPCrowdSubsystem::MoveLegs(int32 Slot, AGTPPedestrian* Actor, const FGTPCrowdWalkerFragment& W, const FVector& Drawn, float PlayerDistance, float DeltaTime)
{
	FLegs& Legs = NearLegs[Slot];
	// The speed he is seen going at: who is pushed aside by a neighbour or by the player takes steps, he does not slide.
	if (!Legs.bPlaced)
	{
		Legs.Speed = W.Speed;
		Legs.Yaw = W.Yaw + Legs.Kept;
		Legs.Stand = PickStand(Slot, W);
		Legs.bPlaced = true;
	}
	else if (DeltaTime > UE_KINDA_SMALL_NUMBER)
	{
		const float Went = FMath::Min(static_cast<float>(FVector::Dist2D(Drawn, Legs.Place)) / DeltaTime, 700.f);
		if (Went > 60.f && Legs.bWalks && !Legs.bBack && PlayerDistance < 2500.f)
		{
			ReadShoulders(*Actor, Drawn - Legs.Place);
		}
		if (Went > 20.f)
		{
			const double Heading = FMath::DegreesToRadians(static_cast<double>(W.Yaw));
			const float Before = static_cast<float>((Drawn.X - Legs.Place.X) * FMath::Cos(Heading) + (Drawn.Y - Legs.Place.Y) * FMath::Sin(Heading)) / (Went * DeltaTime);
			Legs.Way += (FMath::Clamp(Before, -1.f, 1.f) - Legs.Way) * (1.f - FMath::Exp(-DeltaTime / 0.12f));
		}
		else if (Legs.Speed < 12.f)
		{
			Legs.Way = 1.f;
		}
		Legs.bBack = bStepBack && Legs.Way < (Legs.bBack ? -0.1f : -0.35f);
		Legs.Speed += (Went - Legs.Speed) * (1.f - FMath::Exp(-DeltaTime / 0.12f));
		Legs.Turns += (FMath::FindDeltaAngleDegrees(Legs.Yaw, W.Yaw + Legs.Kept) / DeltaTime - Legs.Turns) * (1.f - FMath::Exp(-DeltaTime / 0.1f));
		Legs.Yaw = W.Yaw + Legs.Kept;
	}
	Legs.Place = Drawn;
	if (Legs.Steps.IsOn())
	{
		// His feet are put where they go one by one (GTPStagger.h), on top of the way he stands.
		Legs.Speed = 0.f;
		Legs.Way = 1.f;
		Legs.bWalks = Legs.bBack = false;
		Legs.bFeet = false;
		Legs.Planted[0].Forget();
		Legs.Planted[1].Forget();
		Actor->PlayLoop(StillOf(W, Legs.Stand), 1.f);
		return;
	}
	Legs.bWalks = Legs.Speed > (Legs.bWalks ? 12.f : 25.f);
	const float Tall = FMath::Max(static_cast<float>(Actor->GetActorScale3D().Z), 0.5f);
	// The way of walking stays with the body, as its trim does: one recorded for its sex and build, else one of the two of
	// everybody (the bodies go by sex in turn).
	const int32 Own = NearOwnWalk.IsValidIndex(Slot) && OwnWalks.IsValidIndex(NearOwnWalk[Slot]) && OwnWalks[NearOwnWalk[Slot]] ? NearOwnWalk[Slot] : INDEX_NONE;
	const bool bOther = OtherWalk && (Slot / 2) % 2 == 1;
	UAnimSequenceBase* HisWalk = Own != INDEX_NONE ? OwnWalks[Own].Get() : (bOther ? OtherWalk.Get() : Walk.Get());
	Legs.bStood |= !Legs.bWalks;
	const bool bComes = W.HasPlaceAtKerb() && !Legs.bComes;
	if ((Legs.bStood || bComes) && Legs.Speed > 90.f)
	{
		// At his pace nothing of it is seen yet: the way he will stand next, again when he comes to those who wait.
		Legs.Stops += Legs.bStood ? 1 : 0;
		Legs.bStood = false;
		Legs.Stand = PickStand(Slot, W);
	}
	Legs.bComes = W.HasPlaceAtKerb();
	UAnimSequenceBase* Under = OwnStands.IsValidIndex(Legs.Stand) && OwnStands[Legs.Stand] ? OwnStands[Legs.Stand].Get() : Idle.Get();
	// Worked out by the arms alone, the legs are free to step back; else the baked loop, which stands.
	const bool bHandsUp = !WorksHandsUp() && W.Walker.PauseKind == GTPWalk::EPause::HandsUp && W.Walker.Pause > 0.f && HandsUp;
	const bool bRuns = (W.Walker.FleeTimeLeft > 0.f || W.Walker.DodgeTimeLeft > 0.f) && Run && Legs.Speed > 170.f;
	if (bHandsUp || !Legs.bWalks)
	{
		// Who stops to look at an accident looks at it: he is not the one who cowers.
		UAnimSequenceBase* Still = bHandsUp ? HandsUp.Get() : StillOf(W, Legs.Stand);
		const GTPGait::FStride Steps = bEase && !bHandsUp && Still != Cower ? GTPGait::TurningSteps(Legs.Turns) : GTPGait::FStride{1.f, 0.f};
		if (Steps.Share > 0.04f)
		{
			// He turns on his feet, not on a plate.
			Actor->PlayLoop(Own != INDEX_NONE ? HisWalk : Walk.Get(), Steps.Rate, Still, Steps.Share);
		}
		else
		{
			Actor->PlayLoop(Still, 1.f);
			SayWhatIsPlayed(Actor, Still, bHandsUp ? TEXT("hands up") : TEXT("idle"));
		}
		Legs.bFeet = false;
		Legs.Planted[0].Forget();
		Legs.Planted[1].Forget();
		return;
	}
	UAnimSequenceBase* Loop = bRuns ? (FearRun ? FearRun.Get() : Run.Get()) : HisWalk;
	GTPGait::FFootSpeed& Feet = bRuns ? RunFeet : (Own != INDEX_NONE ? OwnWalkFeet[Own] : WalkFeet[bOther ? 1 : 0]);
	const float Natural = Feet.Get(bRuns ? RunAnimationSpeed : WalkAnimationSpeed) * Tall / (bRuns ? 1.f : NearTrim[Slot].Get());
	// The two loops are made for a brisk walk and are toned down with the standing loop; his own goes at the pace of the street.
	const GTPGait::FStride Stride = bRuns ? GTPGait::RunFor(Legs.Speed, Natural) : (Own != INDEX_NONE ? GTPGait::StrideFor(Legs.Speed, Natural, 1.f) : GTPGait::StrideFor(Legs.Speed, Natural));
	const bool bSame = Actor->GetLoop() == Loop && Actor->IsLoopSettled();
	SteppingBack += Legs.bBack && !bRuns ? 1 : 0;
	Actor->PlayLoop(Loop, Legs.bBack && !bRuns ? -Stride.Rate : Stride.Rate, Under, Stride.Share);
	if (!bRuns)
	{
		SayWhatIsPlayed(Actor, Loop, TEXT("walk"));
	}
	// Read where the pose is made anew every frame, and once he is at his pace.
	if (bSame && !Legs.bBack && PlayerDistance < 1400.f && Actor->GetAnimInterval() <= 0.f && Actor->GetBody() && Actor->GetBody()->WasRecentlyRendered(0.1f) && FMath::Abs(Stride.Rate - Legs.Rate) < 0.05f)
	{
		ReadFeet(Legs, bRuns ? nullptr : &NearTrim[Slot], *Actor, Feet, bRuns ? TEXT("run") : TEXT("walk"), Legs.bMayHold && !bRuns, DeltaTime);
	}
	else
	{
		Legs.bFeet = false;
		Legs.Planted[0].Forget();
		Legs.Planted[1].Forget();
	}
	Legs.Rate = Stride.Rate;
	Legs.Share = Stride.Share;
}

void UGTPCrowdSubsystem::SpreadPanic()
{
	// Each person who starts running passes the panic on once to the quiet people around, a few steps at most
	// (same rule as the legacy pedestrians: GTPWalk::CatchPanic).
	PanicSpread.SetNumZeroed(Entities.Num());
	for (int32 Index = 0; Index < Entities.Num(); ++Index)
	{
		FGTPCrowdWalkerFragment* W = WalkerOf(Index);
		if (!W || W->Walker.Edge < 0)
		{
			continue;
		}
		if (W->Walker.FleeTimeLeft <= 0.f)
		{
			PanicSpread[Index] = 0;
			continue;
		}
		if (PanicSpread[Index])
		{
			continue;
		}
		PanicSpread[Index] = 1;
		const GTPWalk::FPoint Source{float(W->Location.X), float(W->Location.Y)};
		for (int32 Other = 0; Other < Entities.Num(); ++Other)
		{
			FGTPCrowdWalkerFragment* O = Other != Index ? WalkerOf(Other) : nullptr;
			if (O && O->Walker.Edge >= 0 && FVector::Dist2D(O->Location, W->Location) <= Settings.PanicRadius
				&& !(O->Walker.PauseKind == GTPWalk::EPause::HandsUp && O->Walker.Pause > 0.f))
			{
				if (bNature && O->Walker.FleeTimeLeft <= 0.f && !GTPNature::CatchesPanic(GTPNature::NatureOf(O->Own), NatureRng.Next()))
				{
					// He does not run because others do: he turns to see what they run from.
					TellOne(*O, GTPNature::EEvent::Panic, W->Walker.Threat, static_cast<float>(FVector::Dist2D(O->Location, W->Location)));
					continue;
				}
				if (GTPWalk::CatchPanic(Graph, O->Walker, W->Walker.Generation, Source, Settings, ReactionRng, &W->Walker.Threat))
				{
					const int32 Slot = NearEntity.IndexOfByKey(Other);
					if (UGTPThreatResponseComponent* Fear = NearActors.IsValidIndex(Slot) && NearActors[Slot] ? NearActors[Slot]->FindComponentByClass<UGTPThreatResponseComponent>() : nullptr)
					{
						Fear->Panic();
					}
				}
			}
		}
	}
}

void UGTPCrowdSubsystem::FindHair()
{
	bHairLooked = true;
	// Whoever asks for the hair first: the bodies near the player were last to, and the lamps were back on it (26/12).
	KeepLampsOffHair();
	if (CrowdCharacterRoot.IsEmpty())
	{
		return;
	}
	// What the project holds of City Sample's hair, asked of the registry (nothing is loaded here): the grooms of its
	// heads (Hair_<size>_<style>) with their cards (Hair_<size>_<style>_CardsMesh_…), the bindings Epic made of each
	// groom for each face (GB_<face mesh>_<groom>), the hair meshes it shows from a distance (…_Helmet_LOD5 or
	// …_Mesh_LOD5), the baked textures its head material paints on the scalp (…_baked) and the baked eyebrows. The
	// styles of City Sample's female heads go to the women. Classes by name: HairStrands is not a dependency.
	static const TCHAR* const FemaleStyles[] = {TEXT("Coil"), TEXT("Pixie"), TEXT("LowPonytail"), TEXT("Updo"), TEXT("BobCurly"), TEXT("Ponytail")};
	TArray<FAssetData> Found;
	FModuleManager::LoadModuleChecked<FAssetRegistryModule>(TEXT("AssetRegistry")).Get().GetAssetsByPath(FName(*CrowdCharacterRoot), Found, true);
	const FTopLevelAssetPath FixedMeshClass = UStaticMesh::StaticClass()->GetClassPathName();
	const FTopLevelAssetPath SkinnedMeshClass = USkeletalMesh::StaticClass()->GetClassPathName();
	int32 Kept = 0;
	for (const FAssetData& Asset : Found)
	{
		const FString Name = Asset.AssetName.ToString();
		const FString ClassName = Asset.AssetClassPath.GetAssetName().ToString();
		if (ClassName == TEXT("GroomBindingAsset"))
		{
			HairBindings.Add(Name, Asset.GetSoftObjectPath());
			continue;
		}
		if (Asset.AssetClassPath == SkinnedMeshClass && Name.EndsWith(TEXT("_nrw_FaceMesh")) && Name.Len() > 5)
		{
			// m_005_nrw_FaceMesh: the head 5 of the men.
			HeadsInProject[Name.StartsWith(TEXT("f_")) ? 1 : 0].AddUnique(FCString::Atoi(*Name.Mid(2, 3)));
			continue;
		}
		if (Asset.AssetClassPath == SkinnedMeshClass && Name.Mid(1, 5) == TEXT("_tal_"))
		{
			PackMeshes.Add(Name);
			continue;
		}
		const bool bBaked = Name.EndsWith(TEXT("_baked"));
		if (bBaked && Name.StartsWith(TEXT("Eyebrows_")))
		{
			EyebrowTextures.Add(Asset.GetSoftObjectPath());
			continue;
		}
		// Hair_S_AfroFade, Hair_S_AfroFade_baked, Hair_S_AfroFade_Helmet_LOD5: the style is the third word.
		TArray<FString> Words;
		Name.ParseIntoArray(Words, TEXT("_"));
		const bool bGroom = ClassName == TEXT("GroomAsset") && Words.Num() == 3;
		const bool bCards = Name.Contains(TEXT("_CardsMesh_"));
		const bool bMesh = !bCards && Name.EndsWith(TEXT("_LOD5")) && (Asset.AssetClassPath == FixedMeshClass || Asset.AssetClassPath == SkinnedMeshClass);
		if (!Name.StartsWith(TEXT("Hair_")) || Words.Num() < 3 || (!bBaked && !bMesh && !bGroom && !bCards))
		{
			continue;
		}
		const FString Style = Words[2];
		if (!CrowdHairKeptForPlayer.IsEmpty() && Style.Contains(CrowdHairKeptForPlayer))
		{
			++Kept;
			continue;
		}
		bool bFemale = false;
		for (const TCHAR* Female : FemaleStyles)
		{
			bFemale |= Style.Equals(Female, ESearchCase::IgnoreCase);
		}
		TArray<FHairStyle>& Styles = HairStyles[bFemale ? 1 : 0];
		FHairStyle* Entry = Styles.FindByPredicate([&Style](const FHairStyle& Other) { return Other.Style == Style; });
		if (!Entry)
		{
			Entry = &Styles.AddDefaulted_GetRef();
			Entry->Style = Style;
			Entry->GroomName = FString::Printf(TEXT("%s_%s_%s"), *Words[0], *Words[1], *Words[2]);
		}
		if (bGroom)
		{
			Entry->Groom = Asset.GetSoftObjectPath();
		}
		else if (bCards)
		{
			Entry->bHasCards = true;
		}
		else if (bBaked)
		{
			Entry->Baked = Asset.GetSoftObjectPath();
		}
		else
		{
			Entry->Mesh = Asset.GetSoftObjectPath();
			Entry->bMeshIsSkinned = Asset.AssetClassPath == SkinnedMeshClass;
		}
	}
	// The hair of a balding man does not hold at the distance people are seen from in the street: its cards let the skull
	// through in dots, its far mesh in a square patch (film of 26/12, 3 m from the camera). He has another style.
	int32 HairLoss = 0;
	GTPCrowdSwitch::Read(TEXT("CrowdHairLoss"), HairLoss);
	const int32 NotWorn = HairLoss != 0 ? 0 : HairStyles[0].RemoveAll([](const FHairStyle& Style) { return Style.Style == TEXT("HairLoss"); });
	GTP_TRACE(LogGTPCrowd, TEXT("crowd hair: balding men: %s"), HairLoss != 0 ? TEXT("in the street (CrowdHairLoss=1)") : NotWorn > 0 ? TEXT("none, the style is left out (CrowdHairLoss=1: in the street)") : TEXT("the style is not in the project"));
	for (int32 Sex = 0; Sex < 2; ++Sex)
	{
		FString List;
		for (const FHairStyle& Style : HairStyles[Sex])
		{
			int32 Bindings = 0;
			for (const TPair<FString, FSoftObjectPath>& Binding : HairBindings)
			{
				Bindings += Binding.Key.EndsWith(TEXT("_") + Style.GroomName) ? 1 : 0;
			}
			List += FString::Printf(TEXT("%s%s (groom %s, cards %s, bindings %d, far mesh %s, painted %s)"), List.IsEmpty() ? TEXT("") : TEXT(", "), *Style.Style,
				Style.Groom.IsValid() ? TEXT("yes") : TEXT("no"), Style.bHasCards ? TEXT("yes") : TEXT("no"), Bindings,
				Style.Mesh.IsValid() ? (Style.bMeshIsSkinned ? TEXT("skinned") : TEXT("yes")) : TEXT("no"), Style.Baked.IsValid() ? TEXT("yes") : TEXT("no"));
		}
		UE_LOG(LogGTPCrowd, Log, TEXT("crowd hair: %s: %d styles in the project under %s: %s"), Sex == 1 ? TEXT("women") : TEXT("men"), HairStyles[Sex].Num(), *CrowdCharacterRoot,
			List.IsEmpty() ? TEXT("NONE, they stay bald") : *List);
	}
	UE_LOG(LogGTPCrowd, Log, TEXT("crowd hair: %d groom bindings and %d baked eyebrows in the project; %d assets left to the player (style \"%s\"), %d assets looked at; grooms %s, shown within %.0f m of the player"),
		HairBindings.Num(), EyebrowTextures.Num(), Kept, *CrowdHairKeptForPlayer, Found.Num(),
		!bGrooms ? TEXT("off (-CrowdGrooms=0)") : (bCrowdGroomCards ? TEXT("as hair cards, only those that have cards") : TEXT("as the asset's own levels")), CrowdGroomDistance / 100.f);
}

namespace GTPCrowdLocal
{
	/** What a person wears, by the last word of the pack's names: tops, trousers and skirts, shoes. */
	TArray<FString> Garments(bool bFemale, int32 Kind)
	{
		if (Kind == 0)
		{
			return bFemale
				? TArray<FString>{TEXT("buttonDown"), TEXT("buttonOpen"), TEXT("scoopneck"), TEXT("turtleneck"), TEXT("buttonDown_blazer"), TEXT("scoopneck_croppedJacket")}
				: TArray<FString>{TEXT("buttonDown"), TEXT("buttonOpen"), TEXT("crewneck"), TEXT("turtleneck"), TEXT("buttonDown_tie"), TEXT("crewneck_blazer")};
		}
		if (Kind == 1)
		{
			return bFemale
				? TArray<FString>{TEXT("jeans"), TEXT("slacks"), TEXT("skirt"), TEXT("jeans_belt")}
				: TArray<FString>{TEXT("jeans"), TEXT("jeansLong"), TEXT("slacks"), TEXT("slacks_belt")};
		}
		return bFemale ? TArray<FString>{TEXT("loafers"), TEXT("oxfords"), TEXT("dressFlats")} : TArray<FString>{TEXT("loafers"), TEXT("oxfords")};
	}
}

void UGTPCrowdSubsystem::FindBuilds()
{
	if (!bHairLooked)
	{
		FindHair();
	}
	for (int32 Sex = 0; Sex < 2; ++Sex)
	{
		for (int32 Build = 1; Build < GTPBodyKinds::NumBuilds; ++Build)
		{
			// A body and, of each kind of garment, one at least: nobody walks out half dressed.
			const FString Start = FString::Printf(TEXT("%s_tal_%s_"), Sex == 1 ? TEXT("f") : TEXT("m"), ANSI_TO_TCHAR(GTPBodyKinds::Tags[Build]));
			FString Lacks = PackMeshes.Contains(Start + TEXT("body")) ? TEXT("") : TEXT(" body");
			int32 Of[3] = {0, 0, 0};
			static const TCHAR* const Kinds[3] = {TEXT(" tops"), TEXT(" trousers"), TEXT(" shoes")};
			for (int32 Kind = 0; Kind < 3; ++Kind)
			{
				for (const FString& Garment : GTPCrowdLocal::Garments(Sex == 1, Kind))
				{
					Of[Kind] += PackMeshes.Contains(Start + Garment) ? 1 : 0;
				}
				Lacks += Of[Kind] == 0 ? Kinds[Kind] : TEXT("");
			}
			bBuildThere[Sex][Build] = Lacks.IsEmpty();
			UE_LOG(LogGTPCrowd, Log, TEXT("crowd: builds: %s %s: %s (tops %d, trousers %d, shoes %d)%s%s"), Build == 1 ? TEXT("strong") : TEXT("thin"), Sex == 1 ? TEXT("women") : TEXT("men"),
				Lacks.IsEmpty() ? TEXT("in the street") : TEXT("NOT in the street"), Of[0], Of[1], Of[2], Lacks.IsEmpty() ? TEXT("") : TEXT(", the project lacks:"), *Lacks);
		}
	}
}

void UGTPCrowdSubsystem::FindHeads()
{
	bHeadsLooked = true;
	if (!bHairLooked)
	{
		FindHair();
	}
	for (int32 Sex = 0; Sex < 2; ++Sex)
	{
		HeadsInProject[Sex].Sort();
		FString Taken, Hairless;
		for (const int32 Head : HeadsInProject[Sex])
		{
			const FString Name = FString::Printf(TEXT("%s_%03d"), Sex == 1 ? TEXT("f") : TEXT("m"), Head);
			if (Head < 1 || Head > GTPBodyKinds::MostHeads || Name == CrowdHeadKeptForPlayer)
			{
				continue;
			}
			// A groom holds only on a head it was bound to: without any, he would wear another head's hair near the player.
			int32 Bound = 0;
			for (const FHairStyle& Style : HairStyles[Sex])
			{
				Bound += (Style.bHasCards || !bCrowdGroomCards) && HairBindings.Contains(FString::Printf(TEXT("GB_%s_nrw_FaceMesh_%s"), *Name, *Style.GroomName)) ? 1 : 0;
			}
			const bool bWithout = bHair && bGrooms && Bound == 0;
			FString& List = bWithout ? Hairless : Taken;
			List += (List.IsEmpty() ? TEXT("") : TEXT(" ")) + Name + (bWithout ? FString() : FString::Printf(TEXT(" (%d)"), Bound));
			if (!bWithout)
			{
				Heads[Sex].Add(Head);
			}
		}
		UE_LOG(LogGTPCrowd, Log, TEXT("crowd: heads: %s: %d dealt in turn (hair styles bound to each): %s; left to the player: %s; left out, no hair bound to them: %s"), Sex == 1 ? TEXT("women") : TEXT("men"),
			Heads[Sex].Num(), Taken.IsEmpty() ? TEXT("NONE, drawn from the first three") : *Taken, *CrowdHeadKeptForPlayer, Hairless.IsEmpty() ? TEXT("none") : *Hairless);
	}
}

namespace GTPCrowdLocal
{
	/** A number that says how much the colour of the hair varies from lock to lock, or between which values: not the colour. */
	bool IsLimit(const FString& Scalar)
	{
		return Scalar.Contains(TEXT("Variation")) || Scalar.EndsWith(TEXT("Min")) || Scalar.EndsWith(TEXT("Max"));
	}
}

bool UGTPCrowdSubsystem::FindSameHair()
{
	if (!bHairLooked)
	{
		FindHair();
	}
	// City Sample's hair for its own far people: the caps the near bodies wear past ten metres, moved by the textures that
	// move the far man and woman, beside them (tools/pedestrians/far_hair_files.txt).
	const FString Folder = FPackageName::GetLongPackagePath(FarManMesh.GetLongPackageName());
	FarHairInstances.SetNum(2 * MostHairChoices * GTPCrowdHair::NumShades);
	FarHairFree.SetNum(FarHairInstances.Num());
	int32 Meshes = 0;
	FString Missing;
	for (int32 Sex = 0; Sex < 2; ++Sex)
	{
		HairChoices[Sex].Reset();
		float Sum = 0.f;
		for (int32 Index = 0; Index < HairStyles[Sex].Num() && HairChoices[Sex].Num() < MostHairChoices - 1; ++Index)
		{
			const FHairStyle& Style = HairStyles[Sex][Index];
			const bool bCap = Style.Mesh.IsValid() && !Style.bMeshIsSkinned;
			if (!bCap && !Style.Baked.IsValid())
			{
				continue;
			}
			FHairChoice Choice;
			Choice.Style = Index;
			Choice.Shape = GTPCrowdHair::ShapeOf(TCHAR_TO_ANSI(*Style.Style));
			// A paint without hair in relief, and hair loss, are for a few.
			Choice.Weight = Choice.Shape == GTPCrowdHair::EShape::Bare ? CrowdScantHairShare : 1.f;
			Sum += Choice.Weight;
			const int32 Hair = HairChoices[Sex].Add(Choice);
			if (!bCap)
			{
				continue;
			}
			const FString Name = Style.Mesh.GetAssetName();
			const FString Package = Folder / Name;
			UStaticMesh* Mesh = FPackageName::DoesPackageExist(Package) ? LoadObject<UStaticMesh>(nullptr, *(Package + TEXT(".") + Name)) : nullptr;
			if (!Mesh)
			{
				Missing += TEXT(" ") + Name;
				continue;
			}
			++Meshes;
			for (int32 Shade = 0; Shade < GTPCrowdHair::NumShades; ++Shade)
			{
				UInstancedStaticMeshComponent* Made = NewObject<UInstancedStaticMeshComponent>(InstanceActor, FName(*FString::Printf(TEXT("CrowdHair_%s_%d"), *Style.Style, Shade)));
				Made->SetStaticMesh(Mesh);
				Made->SetMobility(EComponentMobility::Movable);
				Made->SetCollisionEnabled(ECollisionEnabled::NoCollision);
				Made->SetCastShadow(false);
				Made->bReceivesDecals = false;
				Made->NumCustomDataFloats = GTPFarPeople::CustomFloats;
				// Moved by the material, as the far bodies are.
				Made->bVisibleInRayTracing = false;
				for (int32 Slot = 0; Slot < Made->GetNumMaterials(); ++Slot)
				{
					UMaterialInterface* Material = Made->GetMaterial(Slot);
					UMaterialInstanceDynamic* Dyed = Material ? Made->CreateDynamicMaterialInstance(Slot, Material) : nullptr;
					if (!Dyed)
					{
						continue;
					}
					TArray<FMaterialParameterInfo> Scalars;
					TArray<FGuid> Ids;
					Material->GetAllScalarParameterInfo(Scalars, Ids);
					for (const FMaterialParameterInfo& Info : Scalars)
					{
						const FString Scalar = Info.Name.ToString();
						if (GTPCrowdLocal::IsLimit(Scalar))
						{
							continue;
						}
						if (Scalar.Contains(TEXT("Melanin")))
						{
							Dyed->SetScalarParameterValue(Info.Name, GTPCrowdHair::MelaninOf(Shade));
						}
						else if (Scalar.Contains(TEXT("Redness")))
						{
							Dyed->SetScalarParameterValue(Info.Name, GTPCrowdHair::RednessOf(Shade));
						}
					}
				}
				Made->SetupAttachment(InstanceActor->GetRootComponent());
				TakeOffLamps(Made);
				MakeFarPlain(Made);
				Made->RegisterComponent();
				FarHairInstances[FarHairIndex(Sex, Hair, Shade)] = Made;
			}
		}
		if (Sex == 0 && Sum > 0.f && CrowdBaldShare > 0.f && CrowdBaldShare < 1.f)
		{
			FHairChoice Bald;
			Bald.Weight = Sum * CrowdBaldShare / (1.f - CrowdBaldShare);
			HairChoices[Sex].Add(Bald);
		}
	}
	const bool bFound = Meshes > 0 && HairChoices[0].Num() > 0 && HairChoices[1].Num() > 0;
	GTP_TRACE(LogGTPCrowd, TEXT("crowd: same hair of the start: %s: %d styles for men, %d for women, %d far hair meshes under %s in %d shades%s%s"), bFound ? TEXT("on (CrowdSameHair=0: as before)") : TEXT("OFF"),
		HairChoices[0].Num(), HairChoices[1].Num(), Meshes, *Folder, GTPCrowdHair::NumShades, Missing.IsEmpty() ? TEXT("") : TEXT(", MISSING (tools/pedestrians/far_hair_files.txt):"), *Missing);
	if (!bFound)
	{
		HairChoices[0].Reset();
		HairChoices[1].Reset();
	}
	return bFound;
}

int32 UGTPCrowdSubsystem::DrawHair(int32 Sex, float Drawn) const
{
	float Weights[MostHairChoices] = {};
	const TArray<FHairChoice>& Choices = HairChoices[Sex];
	const int32 Count = FMath::Min(Choices.Num(), MostHairChoices);
	for (int32 Index = 0; Index < Count; ++Index)
	{
		Weights[Index] = Choices[Index].Weight;
	}
	const int32 Picked = GTPCrowdHair::Pick(Weights, Count, Drawn);
	return Picked >= 0 ? Picked : GTPCrowdHair::None;
}

int32 UGTPCrowdSubsystem::HairMisfit(int32 Sex, int32 Wants, int32 Has) const
{
	const TArray<FHairChoice>& Choices = HairChoices[Sex];
	return Choices.IsValidIndex(Wants) && Choices.IsValidIndex(Has) ? GTPCrowdHair::Misfit(Wants, Choices[Wants].Shape, Has, Choices[Has].Shape) : 0;
}

void UGTPCrowdSubsystem::WearFarHair(FGTPCrowdLookFragment& Look, int32 Hair)
{
	const FTransform Away(FRotator::ZeroRotator, FVector(0.f, 0.f, -100000.f), FVector(0.01f));
	if (UInstancedStaticMeshComponent* Old = GetFarHair(Look))
	{
		// Kept for the next one who comes to this style: instances are never taken out, their numbers would move.
		Old->UpdateInstanceTransform(Look.HairInstance, Away, true, false, true);
		FarHairFree[FarHairIndex(Look.FarBody, Look.Hair, Look.HairShade)].Add(Look.HairInstance);
	}
	Look.Hair = static_cast<uint8>(Hair);
	Look.HairInstance = INDEX_NONE;
	Look.bHairShown = false;
	const int32 Index = FarHairIndex(Look.FarBody, Hair, Look.HairShade);
	if (UInstancedStaticMeshComponent* New = FarHairInstances.IsValidIndex(Index) ? FarHairInstances[Index].Get() : nullptr)
	{
		Look.HairInstance = FarHairFree[Index].Num() > 0 ? FarHairFree[Index].Pop() : New->AddInstance(Away, true);
	}
}

void UGTPCrowdSubsystem::KeepLampsOffHair()
{
	int32 Lamps = 0;
	GTPCrowdSwitch::Read(TEXT("CrowdHairLamps"), Lamps);
	bLampsOnHair = Lamps != 0;
	if (bLampsOnHair)
	{
		GTP_TRACE(LogGTPCrowd, TEXT("crowd hair: lit by every lamp (CrowdHairLamps=1)"));
		return;
	}
	// The sun is given the hair's channel on top of its own, before any hair leaves the common one: without a sun that
	// took it, hair stays as it was rather than black by day.
	int32 Suns = 0;
	for (TActorIterator<AActor> It(GetWorld()); It; ++It)
	{
		TInlineComponentArray<UDirectionalLightComponent*> Lights(*It);
		for (UDirectionalLightComponent* Light : Lights)
		{
			// Not the moon (atmosphere light 1): it casts no shadow either. Nor by its shadow: the sun has none at night.
			if (Light && !(Light->IsUsedAsAtmosphereSunLight() && Light->GetAtmosphereSunLightIndex() == 1))
			{
				Light->LightingChannels.bChannel1 = true;
				Light->MarkRenderStateDirty();
				++Suns;
			}
		}
	}
	bHairOffLamps = Suns > 0;
	// The sky of the level may come after the crowd: looked for again (Tick).
	NextSunLook = GetWorld()->GetTimeSeconds() + 2.0;
	GTP_TRACE(LogGTPCrowd, TEXT("crowd hair: %s (%d directional lights took the hair's channel)"),
		bHairOffLamps ? TEXT("lit by the sun and the sky, not by lamps") : TEXT("lit by every lamp: NO SUN took the hair's channel, looked for again in two seconds"), Suns);
	for (const TWeakObjectPtr<UMeshComponent>& Made : HairMade)
	{
		if (bHairOffLamps && Made.IsValid())
		{
			Made->SetLightingChannels(false, true, false);
		}
	}
}

void UGTPCrowdSubsystem::TakeOffLamps(UMeshComponent* Hair)
{
	// Hair lets light through from behind, ten times what a grey wall gives back, and headlights and street lamps cast no
	// shadow: they went through the head and lit the whole hair of whoever stood between them and the camera, white, blond or
	// pink above a dark face (views 27 and 32 of 24/12). The hair leaves the channel of the lamps.
	if (!Hair)
	{
		return;
	}
	HairMade.RemoveAll([](const TWeakObjectPtr<UMeshComponent>& Made) { return !Made.IsValid(); });
	HairMade.AddUnique(Hair);
	if (bHairOffLamps)
	{
		Hair->SetLightingChannels(false, true, false);
	}
}

int32 UGTPCrowdSubsystem::CountHairUnderLamps(int32& OutLit) const
{
	int32 There = 0;
	OutLit = 0;
	for (const TWeakObjectPtr<UMeshComponent>& Made : HairMade)
	{
		if (Made.IsValid())
		{
			++There;
			OutLit += Made->LightingChannels.bChannel0 ? 1 : 0;
		}
	}
	return There;
}

void UGTPCrowdSubsystem::GiveHair(AGTPPedestrian* Actor, bool bFemale)
{
	if (!bHairLooked)
	{
		FindHair();
	}
	USkeletalMeshComponent* Face = Actor ? Actor->GetFace() : nullptr;
	if (!Face)
	{
		return;
	}
	const FString FaceName = Face->GetSkeletalMeshAsset() ? Face->GetSkeletalMeshAsset()->GetName() : FString();
	// The colour first, for everybody: City Sample's hair and head materials tint the hair and the eyebrows from a
	// melanin and a redness (each head has its own; here one per person, dark more often than fair).
	const float Roll = ReactionRng.Next();
	const float Melanin = Roll < 0.55f ? ReactionRng.Range(0.8f, 1.f) : (Roll < 0.88f ? ReactionRng.Range(0.45f, 0.8f) : ReactionRng.Range(0.15f, 0.45f));
	// Red shows on fair hair and hardly on dark: at 0.45 for everybody, fair hair came out orange, a woollen hat above the
	// brown hair painted under it (view 08 of the visit of 23/12). The fairer, the less red: blond, not carrot.
	const float Redness = ReactionRng.Range(0.f, 0.45f) * Melanin * Melanin;
	// The styles this person can wear: one with a groom bound to his face, a far mesh or a painted scalp.
	auto BindingOf = [this, &FaceName](const FHairStyle& Of) -> const FSoftObjectPath*
	{
		return bGrooms && (Of.bHasCards || !bCrowdGroomCards) ? HairBindings.Find(FString::Printf(TEXT("GB_%s_%s"), *FaceName, *Of.GroomName)) : nullptr;
	};
	TArray<const FHairStyle*> Usable;
	for (const FHairStyle& Candidate : HairStyles[bFemale ? 1 : 0])
	{
		if (Candidate.Baked.IsValid() || Candidate.Mesh.IsValid() || BindingOf(Candidate))
		{
			Usable.Add(&Candidate);
		}
	}
	const bool bBald = Usable.IsEmpty() || (!bFemale && ReactionRng.Next() < CrowdBaldShare);
	const FHairStyle* Style = bBald ? nullptr : Usable[FMath::Min(Usable.Num() - 1, static_cast<int32>(ReactionRng.Next() * Usable.Num()))];
	// Two of the men's five styles leave the skull bare or look so (hair loss, and the buzz cut, a paint without hair in
	// relief): two men out of five were bald (film of 24/12). Drawn again most of the time.
	const auto IsScant = [](const FHairStyle* Of) { return Of && (Of->Style == TEXT("HairLoss") || Of->Style == TEXT("BuzzCut")); };
	for (int32 Try = 0; bColours && Try < 6 && IsScant(Style) && ReactionRng.Next() > CrowdScantHairShare; ++Try)
	{
		Style = Usable[FMath::Min(Usable.Num() - 1, static_cast<int32>(ReactionRng.Next() * Usable.Num()))];
	}
	if (HairChoices[bFemale ? 1 : 0].IsValidIndex(NextHair))
	{
		// Dealt to this body: people are given one that wears what they had from afar.
		const int32 Dealt = HairChoices[bFemale ? 1 : 0][NextHair].Style;
		Style = HairStyles[bFemale ? 1 : 0].IsValidIndex(Dealt) ? &HairStyles[bFemale ? 1 : 0][Dealt] : nullptr;
	}
	// What the head is painted with: the style's own, or, for a style that has none, the short hair that covers most of
	// the skull. A groom drawn rigid keeps the shape of the head it was made on, and another head comes through it: half
	// a bare skull at ten metres (2026-12-23), now the hair's colour.
	const FHairStyle* Under = Style;
	if (Style && !Style->Baked.IsValid())
	{
		Under = HairStyles[bFemale ? 1 : 0].FindByPredicate([bFemale](const FHairStyle& Other)
		{
			return Other.Baked.IsValid() && Other.Style == (bFemale ? TEXT("Coil") : TEXT("AfroFade"));
		});
	}
	UTexture* Baked = nullptr;
	const bool bOwnPaint = Under != Style || (bColours && Style && Style->Style == TEXT("BuzzCut"));
	if (!bFemale && Style && bOwnPaint && CrowdScalpHair.IsValid() && FPackageName::DoesPackageExist(CrowdScalpHair.GetLongPackageName()))
	{
		Baked = Cast<UTexture>(CrowdScalpHair.TryLoad());
	}
	if (!Baked && Under)
	{
		Baked = Cast<UTexture>(Under->Baked.TryLoad());
	}
	UTexture* Brows = EyebrowTextures.Num() > 0
		? Cast<UTexture>(EyebrowTextures[FMath::Min(EyebrowTextures.Num() - 1, static_cast<int32>(ReactionRng.Next() * EyebrowTextures.Num()))].TryLoad()) : nullptr;
	// Painted on the face: every material of it that has the head material's HairAttributeMap takes the baked hair
	// of the style (the scalp under the hair, and all there is of it from far) and baked eyebrows.
	static const FName HairMap(TEXT("HairAttributeMap"));
	static const FName BrowMap(TEXT("EyebrowsAttributeMap"));
	bool bHeadMaterial = false, bPainted = false, bBrows = false;
	for (int32 Slot = 0; Slot < Face->GetNumMaterials(); ++Slot)
	{
		UMaterialInterface* Material = Face->GetMaterial(Slot);
		UTexture* Current = nullptr;
		if (!Material || !Material->GetTextureParameterValue(FHashedMaterialParameterInfo(HairMap), Current))
		{
			continue;
		}
		bHeadMaterial = true;
		UMaterialInstanceDynamic* Head = Face->CreateDynamicMaterialInstance(Slot, Material);
		if (!Head)
		{
			continue;
		}
		// The head mesh goes down to the shoulders: further under the clothes than it was made, as for the player.
		float Neck = 0.f;
		if (CrowdNeckTuckCm > 0.f && Material->GetScalarParameterValue(FHashedMaterialParameterInfo(FName(TEXT("NeckOffset"))), Neck))
		{
			Head->SetScalarParameterValue(TEXT("NeckOffset"), -CrowdNeckTuckCm);
		}
		for (const TCHAR* Name : {TEXT("HairMelanin"), TEXT("EyebrowsMelanin"), TEXT("BeardMelanin"), TEXT("MustacheMelanin")})
		{
			Head->SetScalarParameterValue(Name, Melanin);
		}
		for (const TCHAR* Name : {TEXT("HairRedness"), TEXT("EyebrowsRedness"), TEXT("BeardRedness"), TEXT("MustacheRedness")})
		{
			Head->SetScalarParameterValue(Name, Redness);
		}
		// A virtual texture where the material samples an ordinary one (or the reverse) would not draw: left alone, said.
		const bool bSameKind = !Baked || !Current || Baked->IsCurrentlyVirtualTextured() == Current->IsCurrentlyVirtualTextured();
		if (Baked && bSameKind)
		{
			Head->SetTextureParameterValue(HairMap, Baked);
			bPainted = true;
		}
		UTexture* CurrentBrows = nullptr;
		const bool bBrowsHere = Brows && Material->GetTextureParameterValue(FHashedMaterialParameterInfo(BrowMap), CurrentBrows)
			&& (!CurrentBrows || CurrentBrows->IsCurrentlyVirtualTextured() == Brows->IsCurrentlyVirtualTextured());
		if (bBrowsHere)
		{
			Head->SetTextureParameterValue(BrowMap, Brows);
			bBrows = true;
		}
		if ((Baked && bSameKind) || bBrowsHere)
		{
			Head->SetScalarParameterValue(TEXT("ShowBakedGroomTextures"), 1.f);
		}
		const FString Key = Material->GetName() + TEXT("|") + (Style ? Style->Style : FString(TEXT("bald")));
		if (!HairSaid.Contains(Key) && HairSaid.Num() < 40)
		{
			HairSaid.Add(Key);
			float Show = -1.f;
			const bool bShowScalar = Material->GetScalarParameterValue(FHashedMaterialParameterInfo(FName(TEXT("ShowBakedGroomTextures"))), Show);
			UE_LOG(LogGTPCrowd, Log, TEXT("crowd hair: face slot %d %s: HairAttributeMap was %s (%s), %s; eyebrows %s; ShowBakedGroomTextures %s; melanin %.2f redness %.2f"), Slot, *Material->GetName(),
				Current ? *Current->GetName() : TEXT("none"), Current && Current->IsCurrentlyVirtualTextured() ? TEXT("virtual") : TEXT("not virtual"),
				!Baked ? TEXT("left (no baked texture for this person)") : (bSameKind ? *FString::Printf(TEXT("set to %s"), *Baked->GetName()) : *FString::Printf(TEXT("NOT set to %s: not the same kind of texture"), *Baked->GetName())),
				bBrowsHere ? *FString::Printf(TEXT("set to %s"), *Brows->GetName()) : TEXT("left"),
				bShowScalar ? *FString::Printf(TEXT("is a scalar, was %.0f"), Show) : TEXT("is not a scalar of this material"), Melanin, Redness);
		}
	}
	// The colour of a hair component (groom or mesh): the two scalars that carry it, and no other whose name has the word
	// in it. MelaninVariationFine, MelaninVariationRough and WhiteMelaninVariation are how much one strand differs from the
	// next (0.5, 0.15 and 0.3 as made): given the melanin too, up to 1, they left white and pink locks on dark hair, which
	// shone under every lamp at night (views 22, 27 and 32 of 23/12). CrowdHairStreaks=1 gives them back.
	int32 Streaks = 0;
	GTPCrowdSwitch::Read(TEXT("CrowdHairStreaks"), Streaks);
	auto Tint = [this, Melanin, Redness, Streaks](UMeshComponent* Hair, const FString& What)
	{
		for (int32 Slot = 0; Hair && Slot < Hair->GetNumMaterials(); ++Slot)
		{
			UMaterialInterface* Material = Hair->GetMaterial(Slot);
			UMaterialInstanceDynamic* Dynamic = Material ? Hair->CreateDynamicMaterialInstance(Slot, Material) : nullptr;
			if (!Dynamic)
			{
				continue;
			}
			TArray<FMaterialParameterInfo> Scalars;
			TArray<FGuid> Ids;
			Material->GetAllScalarParameterInfo(Scalars, Ids);
			FString Names;
			for (const FMaterialParameterInfo& Info : Scalars)
			{
				const FString Name = Info.Name.ToString();
				Names += (Names.IsEmpty() ? TEXT("") : TEXT(", ")) + Name;
				if (Streaks != 0 ? Name.Contains(TEXT("Melanin")) : Name.Equals(TEXT("HairMelanin"), ESearchCase::IgnoreCase))
				{
					Dynamic->SetScalarParameterValue(Info.Name, Melanin);
				}
				else if (Name.Equals(TEXT("HairRedness"), ESearchCase::IgnoreCase))
				{
					Dynamic->SetScalarParameterValue(Info.Name, Redness);
				}
			}
			const FString Key = TEXT("tint|") + Material->GetName();
			if (!HairSaid.Contains(Key) && HairSaid.Num() < 40)
			{
				HairSaid.Add(Key);
				UE_LOG(LogGTPCrowd, Log, TEXT("crowd hair: %s slot %d material %s, its scalars: %s"), *What, Slot, *Material->GetPathName(), Names.IsEmpty() ? TEXT("none") : *Names);
			}
		}
	};
	// Near the player: the groom of the style, with the binding Epic made of it for this face.
	UMeshComponent* Groom = nullptr;
	if (const FSoftObjectPath* BindingPath = Style ? BindingOf(*Style) : nullptr)
	{
		UObject* Binding = BindingPath->TryLoad();
		// The groom the binding was made for, read from the binding: two heads of the pack can have a groom of the
		// same name, and a binding holds only on its own.
		UObject* Asset = nullptr;
		if (const FObjectPropertyBase* Made = Binding ? FindFProperty<FObjectPropertyBase>(Binding->GetClass(), TEXT("Groom")) : nullptr)
		{
			Asset = Made->GetObjectPropertyValue_InContainer(Binding);
		}
		const bool bFromBinding = Asset != nullptr;
		if (!Asset)
		{
			Asset = Style->Groom.TryLoad();
		}
		FString Said = Binding ? TEXT("no groom asset") : TEXT("the binding did not load");
		Groom = Binding && Asset ? Actor->SetGroom(Asset, Binding, bCrowdGroomCards, Said) : nullptr;
		GroomsNotMade += Groom ? 0 : 1;
		const FString Key = TEXT("groom|") + BindingPath->GetAssetName();
		if (!HairSaid.Contains(Key) && HairSaid.Num() < 40)
		{
			HairSaid.Add(Key);
			UE_LOG(LogGTPCrowd, Log, TEXT("crowd hair: face %s, style %s: %s (%s)%s"), *FaceName, *Style->Style, *Said,
				bFromBinding ? TEXT("the groom the binding names") : TEXT("the groom found by its name: the binding's Groom was not read"), Groom ? TEXT("") : TEXT(": NO GROOM on this head"));
		}
		Tint(Groom, TEXT("groom ") + Style->GroomName);
	}
	// Further away: the hair mesh of the style, when the project has it.
	UMeshComponent* Hair = nullptr;
	if (Style && Style->Mesh.IsValid())
	{
		UObject* Mesh = Style->Mesh.TryLoad();
		Hair = Actor->SetHair(Cast<UStaticMesh>(Mesh), Cast<USkeletalMesh>(Mesh));
		Tint(Hair, FString::Printf(TEXT("far mesh %s (%s)"), *Style->Mesh.GetAssetName(), Style->bMeshIsSkinned ? TEXT("skinned") : TEXT("fixed to the head bone")));
	}
	TakeOffLamps(Groom);
	TakeOffLamps(Hair);
	NoHeadMaterial += bHeadMaterial ? 0 : 1;
	HairPainted += bPainted ? 1 : 0;
	BrowsPainted += bBrows ? 1 : 0;
	HairMeshes += Hair ? 1 : 0;
	HairGrooms += Groom ? 1 : 0;
	LeftBald += bPainted || Hair || Groom ? 0 : 1;
	if (!bHeadMaterial && !HairSaid.Contains(TEXT("no head material")))
	{
		HairSaid.Add(TEXT("no head material"));
		FString Names;
		for (int32 Slot = 0; Slot < Face->GetNumMaterials(); ++Slot)
		{
			Names += FString::Printf(TEXT("%s%d %s"), Names.IsEmpty() ? TEXT("") : TEXT(", "), Slot, Face->GetMaterial(Slot) ? *Face->GetMaterial(Slot)->GetName() : TEXT("none"));
		}
		UE_LOG(LogGTPCrowd, Log, TEXT("crowd hair: NO material of the face %s has a HairAttributeMap texture: %s"), *FaceName, *Names);
	}
}

void UGTPCrowdSubsystem::GiveColours(AGTPPedestrian* Actor, float Look, bool bWoman, int32 Wardrobe, const GTPWinterClothes::FOutfit& Outfit)
{
	if (!Actor || !Actor->GetFace())
	{
		return;
	}
	const FName TileName(TEXT("AtlasSelector"));
	const FName MainName(TEXT("A_CrowdColor_main"));
	const FName SheenName(TEXT("A_Spec_RoughDetailHigh"));
	// What the pack gives its own jeans.
	constexpr float ClothSheen = 0.2f;
	const FName OtherNames[2] = {FName(TEXT("A_CrowdColor_var")), FName(TEXT("A_CrowdColor_pattern"))};
	const GTPPersonColours::FRange Range = GTPPersonColours::InWardrobe(GTPPersonColours::RangeOf(bWoman, bLightClothes, bFewPinks), Wardrobe);
	const int Shade = GTPCrowdHair::ShadeOf(Look);
	const float Melanin = bSameHair ? GTPCrowdHair::MelaninOf(Shade) : GTPPersonColours::Melanin(Look);
	const float Redness = bSameHair ? GTPCrowdHair::RednessOf(Shade) : GTPPersonColours::Redness(Look);
	const float Tile = static_cast<float>(GTPPersonColours::SkinTile(Look));
	++BodiesColoured;
	TArray<UMeshComponent*> Worn;
	Actor->GetComponents<UMeshComponent>(Worn);
	for (UMeshComponent* Part : Worn)
	{
		if (!Part || Part->ComponentHasTag(GTPCarriedThings::Tag))
		{
			continue;
		}
		const USkeletalMeshComponent* Skinned = Cast<USkeletalMeshComponent>(Part);
		const FString Mesh = Skinned && Skinned->GetSkeletalMeshAsset() ? Skinned->GetSkeletalMeshAsset()->GetName() : FString();
		const bool bBottom = Mesh.Contains(TEXT("jeans")) || Mesh.Contains(TEXT("slacks")) || Mesh.Contains(TEXT("skirt"));
		const bool bShoes = Mesh.Contains(TEXT("loafers")) || Mesh.Contains(TEXT("oxfords")) || Mesh.Contains(TEXT("Flats"));
		for (int32 Slot = 0; Slot < Part->GetNumMaterials(); ++Slot)
		{
			UMaterialInterface* Material = Part->GetMaterial(Slot);
			if (!Material)
			{
				continue;
			}
			UMaterialInstanceDynamic* Dynamic = Cast<UMaterialInstanceDynamic>(Material);
			// What the pack made, under the instance of an earlier person.
			UMaterialInterface* Made = Dynamic && Dynamic->Parent ? Dynamic->Parent.Get() : Material;
			const auto Own = [&Dynamic, Part, Slot, Material]()
			{
				Dynamic = Dynamic ? Dynamic : Part->CreateDynamicMaterialInstance(Slot, Material);
				return Dynamic;
			};
			float Was = 0.f;
			if (Made->GetScalarParameterValue(FHashedMaterialParameterInfo(TileName), Was) && Own())
			{
				Dynamic->SetScalarParameterValue(TileName, Tile);
			}
			FLinearColor Main = FLinearColor::Black;
			if (!bShoes && Made->GetVectorParameterValue(FHashedMaterialParameterInfo(MainName), Main) && Own())
			{
				const GTPPersonColours::FColour Before{Main.R, Main.G, Main.B};
				const GTPPersonColours::FColour Now = bWinter
					? (bBottom ? Outfit.Bottom : Outfit.Top)
					: (bBottom ? GTPPersonColours::Bottom(Look, Range) : GTPPersonColours::Top(Look, Range));
				Dynamic->SetVectorParameterValue(MainName, FLinearColor(Now.R, Now.G, Now.B, Main.A));
				if (bWinter && bLessBlack && Made->GetScalarParameterValue(FHashedMaterialParameterInfo(SheenName), Was) && Was < ClothSheen)
				{
					// Some trousers of the pack give back next to nothing where they catch the light: the folds go with it.
					Dynamic->SetScalarParameterValue(SheenName, ClothSheen);
				}
				for (const FName& Name : OtherNames)
				{
					FLinearColor Other = FLinearColor::Black;
					if (Made->GetVectorParameterValue(FHashedMaterialParameterInfo(Name), Other))
					{
						const GTPPersonColours::FColour Then = GTPPersonColours::Beside({Other.R, Other.G, Other.B}, Before, Now);
						Dynamic->SetVectorParameterValue(Name, FLinearColor(Then.R, Then.G, Then.B, Other.A));
					}
				}
				++GarmentsDyed;
			}
			// The hair, wherever GiveHair put it: on the scalp and the eyebrows, in the groom, in the far mesh.
			if (Dynamic && bHair)
			{
				for (const TCHAR* Name : {TEXT("HairMelanin"), TEXT("EyebrowsMelanin"), TEXT("BeardMelanin"), TEXT("MustacheMelanin"), TEXT("Melanin")})
				{
					if (Made->GetScalarParameterValue(FHashedMaterialParameterInfo(FName(Name)), Was))
					{
						Dynamic->SetScalarParameterValue(Name, Melanin);
					}
				}
				for (const TCHAR* Name : {TEXT("HairRedness"), TEXT("EyebrowsRedness"), TEXT("BeardRedness"), TEXT("MustacheRedness"), TEXT("Redness")})
				{
					if (Made->GetScalarParameterValue(FHashedMaterialParameterInfo(FName(Name)), Was))
					{
						Dynamic->SetScalarParameterValue(Name, Redness);
					}
				}
			}
		}
	}
}

bool UGTPCrowdSubsystem::DressCharacter(AGTPPedestrian* Actor, FGTPCharacterLook& Look)
{
	if (!Actor || !Idle)
	{
		return false;
	}
	// What the dice give goes by his number, and the crowd throws them afterwards as if he had never been.
	const TGuardValue<GTPWalk::FRng> Dice(ReactionRng, GTPWalk::FRng(Look.Number * 2654435761u));
	const TGuardValue<int32> Sex(NextSex, Look.bWoman ? 1 : 0);
	const TGuardValue<GTPBodyKinds::EBuild> Build(NextBuild, GTPBodyKinds::EBuild::Normal);
	const TGuardValue<int32> Hair(NextHair, static_cast<int32>(GTPCrowdHair::None));
	const TGuardValue<bool> Last(bLastWoman, bLastWoman);
	const TGuardValue<int32> Head(HeadsDealt[Look.bWoman ? 1 : 0], static_cast<int32>(Look.Number % 1000u));
	if (!DressFromCitySample(Actor))
	{
		return false;
	}
	// As the people of the crowd: the bodies of the pack face +Y.
	float BodyYaw = MeshYawOffset;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdBodyYaw="), BodyYaw);
	Actor->GetBody()->SetRelativeRotation(FRotator(0.f, BodyYaw, 0.f));
	Actor->ApplyLook(1.f, FLinearColor::White, {FName(TEXT("Tint"))});
	Actor->SetDetail(true, true, -1);
	Look.Idle = Idle;
	return true;
}

bool UGTPCrowdSubsystem::StreetAt(const FVector& Where, float& OutZ) const
{
	OutZ = GroundAt(Where);
	if (!GTPFirmGround::IsStreet(OutZ, PlayerGroundZ))
	{
		OutZ = PlayerGroundZ;
		return false;
	}
	return true;
}

bool UGTPCrowdSubsystem::DressFromCitySample(AGTPPedestrian* Actor)
{
	// Path pattern of the pack: <Root>/<Female|Male>/<NormalWeight|OverWeight|UnderWeight>/Meshes/<f|m>_tal_<nrw|ovw|unw>_<part>.
	// -CrowdSex=f|m forces one sex (diagnostic of the packaged material errors).
	FString ForcedSex;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdSex="), ForcedSex);
	const bool bFemaleRoll = ReactionRng.Next() < 0.5f;
	const bool bFemale = ForcedSex.StartsWith(TEXT("f")) ? true : (ForcedSex.StartsWith(TEXT("m")) ? false : (NextSex != INDEX_NONE ? NextSex == 1 : bFemaleRoll));
	bLastWoman = bFemale;
	// The clothes of a build fit its own body only. A driver has the normal one.
	const FString WeightDir = ANSI_TO_TCHAR(GTPBodyKinds::Folders[static_cast<int32>(NextBuild)]);
	const FString WeightTag = ANSI_TO_TCHAR(GTPBodyKinds::Tags[static_cast<int32>(NextBuild)]);
	const FString Sex = bFemale ? TEXT("Female") : TEXT("Male");
	const FString Prefix = bFemale ? TEXT("f") : TEXT("m");
	auto Pick = [this](const TArray<FString>& Options) -> FString
	{
		return Options[FMath::Min(Options.Num() - 1, static_cast<int32>(ReactionRng.Next() * Options.Num()))];
	};
	auto Load = [&](const FString& Part) -> USkeletalMesh*
	{
		const FString Name = FString::Printf(TEXT("%s_tal_%s_%s"), *Prefix, *WeightTag, *Part);
		if (NextBuild != GTPBodyKinds::EBuild::Normal && !PackMeshes.Contains(Name))
		{
			return nullptr;
		}
		return LoadObject<USkeletalMesh>(nullptr, *FString::Printf(TEXT("%s/%s/%s/Meshes/%s.%s"), *CrowdCharacterRoot, *Sex, *WeightDir, *Name, *Name));
	};
	// A diagnostic switch is on as "-Name" or "-Name=1" (FParse::Param alone does not see the second form: the gate
	// of candidate 40 ran "-CrowdBodyFromPlayer=1" and the flag stayed off).
	auto Flag = [](const TCHAR* Name) -> bool
	{
		int32 Value = 0;
		return FParse::Param(FCommandLine::Get(), Name) || (FParse::Value(FCommandLine::Get(), *(FString(Name) + TEXT("=")), Value) && Value != 0);
	};
	// Diagnostics for the packaged "uncooked shader map" errors: -CrowdParts=<mask> (1 body, 2 garments, 4 face; 7 = all),
	// -CrowdNoFace. A part left out is NOT LOADED: the errors come when a mesh's materials load, not when it is shown
	// (the first version of these flags loaded everything and only hid the part, so it told nothing).
	int32 PartsMask = 7;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdParts="), PartsMask);
	const bool bWantClothes = (PartsMask & 2) != 0;
	const bool bWantFace = (PartsMask & 4) != 0 && !Flag(TEXT("CrowdNoFace"));
	// -CrowdBodyFromPlayer=1 (diagnostic): keep the body mesh the actor already has (the player's) instead of loading the
	// pack's body, to tell whether the packaged material errors come from the pack's M_BodySynthesized chain.
	const bool bBodyFromPlayer = Flag(TEXT("CrowdBodyFromPlayer"));
	USkeletalMesh* Body = bBodyFromPlayer ? nullptr : Load(TEXT("body"));
	if (!Body && !bBodyFromPlayer)
	{
		return false;
	}
	// A garment that is not in the subset falls back to the next one of its list, so nobody walks out half dressed.
	auto LoadAny = [&](TArray<FString> Options) -> USkeletalMesh*
	{
		const int32 Start = FMath::Min(Options.Num() - 1, static_cast<int32>(ReactionRng.Next() * Options.Num()));
		for (int32 I = 0; I < Options.Num(); ++I)
		{
			if (USkeletalMesh* Found = Load(Options[(Start + I) % Options.Num()]))
			{
				return Found;
			}
		}
		return nullptr;
	};
	TArray<USkeletalMesh*> Clothes;
	if (bWantClothes)
	{
		for (int32 Kind = 0; Kind < 3; ++Kind)
		{
			Clothes.Add(LoadAny(GTPCrowdLocal::Garments(bFemale, Kind)));
		}
	}
	// The number is drawn either way: what is drawn after it stays what it was.
	int32 FaceIndex = 1 + FMath::Min(GTPBodyKinds::HeadsBefore - 1, static_cast<int32>(ReactionRng.Next() * GTPBodyKinds::HeadsBefore));
	if (bHeads && !bHeadsLooked)
	{
		FindHeads();
	}
	const int32 SexIndex = bFemale ? 1 : 0;
	if (bHeads && Heads[SexIndex].Num() > 0)
	{
		FaceIndex = Heads[SexIndex][GTPBodyKinds::DealtAt(HeadsDealt[SexIndex]++, Heads[SexIndex].Num())];
	}
	const FString FaceName = FString::Printf(TEXT("%s_%03d_nrw_FaceMesh"), *Prefix, FaceIndex);
	USkeletalMesh* Face = bWantFace ? LoadObject<USkeletalMesh>(nullptr, *FString::Printf(TEXT("%s/%s/%s_%03d/Face/%s.%s"),
		*CrowdCharacterRoot, *Sex, *Prefix, FaceIndex, *FaceName, *FaceName)) : nullptr;
	static bool bPartsSaid = false;
	if (!bPartsSaid)
	{
		bPartsSaid = true;
		// The physics asset is what lets a person fall when run over or shot (AGTPPedestrian::StartRagdoll refuses without).
		UE_LOG(LogGTPCrowd, Log, TEXT("crowd: parts loaded: body %s, garments %s, face %s; body physics asset %s"), bBodyFromPlayer ? TEXT("the actor's own") : TEXT("pack"),
			bWantClothes ? TEXT("yes") : TEXT("no"), bWantFace ? TEXT("yes") : TEXT("no"),
			Body ? (Body->GetPhysicsAsset() ? *Body->GetPhysicsAsset()->GetName() : TEXT("NONE: no ragdoll")) : TEXT("the actor's own"));
	}
	// The face animation blueprint (City Sample's rig) is not loaded unless -CrowdFaceAnim=1: loading it pulls its whole
	// dependency chain, the suspect of the two packaged "uncooked shader map" errors that come right before the first
	// character is dressed; without it the face follows the body by bone name.
	TSubclassOf<UAnimInstance> FaceAnim;
	if (Face && Flag(TEXT("CrowdFaceAnim")))
	{
		FaceAnim = FaceAnimClass.TryLoadClass<UAnimInstance>();
	}
	Actor->Dress(Body, Clothes, Face, FaceAnim);
	++Dressed;
	// The walks are those of the normal body: they play right only on the same skeleton.
	static bool bBuildSaid[2][GTPBodyKinds::NumBuilds] = {};
	bool& bThisBuildSaid = bBuildSaid[bFemale ? 1 : 0][static_cast<int32>(NextBuild)];
	if (!bThisBuildSaid && Body)
	{
		bThisBuildSaid = true;
		UE_LOG(LogGTPCrowd, Log, TEXT("crowd: builds: first body %s: skeleton %s, wears %s, %s, %s"), *Body->GetName(), Body->GetSkeleton() ? *Body->GetSkeleton()->GetPathName() : TEXT("NONE"),
			Clothes.IsValidIndex(0) && Clothes[0] ? *Clothes[0]->GetName() : TEXT("no top"), Clothes.IsValidIndex(1) && Clothes[1] ? *Clothes[1]->GetName() : TEXT("no trousers"),
			Clothes.IsValidIndex(2) && Clothes[2] ? *Clothes[2]->GetName() : TEXT("no shoes"));
	}
	{
		// Each mesh once: what its levels are made of (the cost of a person is the sum of those he wears).
		static TSet<FName> MeshesSaid;
		TArray<const USkeletalMesh*> Meshes{Actor->GetBody()->GetSkeletalMeshAsset(), Face};
		Meshes.Append(Clothes);
		for (const USkeletalMesh* Mesh : Meshes)
		{
			if (Mesh && !MeshesSaid.Contains(Mesh->GetFName()))
			{
				MeshesSaid.Add(Mesh->GetFName());
				GTP_TRACE(LogGTPCrowd, TEXT("crowd: mesh %s: %s"), *Mesh->GetName(), *AGTPPedestrian::SayLevels(*Mesh));
			}
		}
	}
	// The hands in the colour of the face. -CrowdSkinMatch=0: the body's own tone, as until 2026-12-23.
	int32 SkinMatch = 1;
	FParse::Value(FCommandLine::Get(), TEXT("CrowdSkinMatch="), SkinMatch);
	if (SkinMatch != 0 && Actor->GetFace())
	{
		TArray<USkeletalMeshComponent*> Worn;
		Actor->GetComponents<USkeletalMeshComponent>(Worn);
		float Tone = -1.f;
		const int32 Changed = GTPSkin::MatchToFace(Actor->GetFace(), Worn, Tone);
		SkinsMatched += Changed > 0 ? 1 : 0;
		SkinsUnknown += Changed < 0 ? 1 : 0;
	}
	LastTop = Clothes.IsValidIndex(0) && Clothes[0] ? Clothes[0]->GetFName() : FName();
	if (bWantClothes)
	{
		WithoutTop += Clothes[0] ? 0 : 1;
		WithoutBottom += Clothes[1] ? 0 : 1;
		WithoutShoes += Clothes[2] ? 0 : 1;
		WithoutShoesWomen += !Clothes[2] && bFemale ? 1 : 0;
		// Once for each sex: what the first one wears, by mesh name, and what the project lacks for him or her.
		static bool bGarmentsSaid[2] = {false, false};
		if (!bGarmentsSaid[bFemale ? 1 : 0])
		{
			bGarmentsSaid[bFemale ? 1 : 0] = true;
			UE_LOG(LogGTPCrowd, Log, TEXT("crowd: garments of the first %s: top %s, bottom %s, shoes %s (meshes under %s/%s/%s/Meshes)"), bFemale ? TEXT("woman") : TEXT("man"),
				Clothes[0] ? *Clothes[0]->GetName() : TEXT("NONE"), Clothes[1] ? *Clothes[1]->GetName() : TEXT("NONE"),
				Clothes[2] ? *Clothes[2]->GetName() : (bFemale ? TEXT("NONE: no loafers, oxfords or dressFlats mesh in the project, she walks barefoot") : TEXT("NONE: no loafers or oxfords mesh in the project, he walks barefoot")),
				*CrowdCharacterRoot, *Sex, *WeightDir);
		}
	}
	WithoutFace += Face ? 0 : 1;
	if (bHair && Face)
	{
		GiveHair(Actor, bFemale);
	}
	if (bColours)
	{
		// Somebody who has no person of the crowd (a driver) keeps these.
		const float Look = ReactionRng.Next();
		GiveColours(Actor, Look, bFemale, 0, GTPWinterClothes::OutfitOf(static_cast<uint32>(Look * 65536.f), bFemale, bLessBlack));
	}
	int32 DefaultMaterials = 0;
	if (FParse::Value(FCommandLine::Get(), TEXT("CrowdDefaultMaterials="), DefaultMaterials) && DefaultMaterials != 0)
	{
		TArray<USkeletalMeshComponent*> All;
		Actor->GetComponents<USkeletalMeshComponent>(All);
		for (USkeletalMeshComponent* Comp : All)
		{
			for (int32 Slot = 0; Slot < Comp->GetNumMaterials(); ++Slot)
			{
				Comp->SetMaterial(Slot, UMaterial::GetDefaultMaterial(MD_Surface));
			}
		}
	}
	// Once: which materials the assembled character really uses (a material missing from the cook shows as an
	// uncooked shader map in the packaged build, and the log says no name).
	static bool bMaterialsListed = false;
	if (!bMaterialsListed)
	{
		bMaterialsListed = true;
		TArray<USkeletalMeshComponent*> Comps;
		Actor->GetComponents<USkeletalMeshComponent>(Comps);
		for (const USkeletalMeshComponent* Comp : Comps)
		{
			for (int32 Slot = 0; Slot < Comp->GetNumMaterials(); ++Slot)
			{
				const UMaterialInterface* Material = Comp->GetMaterial(Slot);
				const UMaterialInstance* Instance = Cast<UMaterialInstance>(Material);
				UE_LOG(LogGTPCrowd, Log, TEXT("crowd material: %s slot %d = %s (parent %s)"), *Comp->GetName(), Slot,
					Material ? *Material->GetPathName() : TEXT("none"),
					Instance && Instance->Parent ? *Instance->Parent->GetPathName() : TEXT("-"));
			}
		}
	}
	return true;
}
