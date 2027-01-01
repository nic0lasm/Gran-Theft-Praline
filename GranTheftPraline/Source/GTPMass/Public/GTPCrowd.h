#pragma once

#include "CoreMinimal.h"
#include "MassEntityTypes.h"
#include "MassProcessor.h"
#include "MassEntityQuery.h"
#include "Subsystems/WorldSubsystem.h"
#include "GTPCrowdHair.h"
#include "GTPFarPeople.h"
#include "GTPBodySpace.h"
#include "GTPErrand.h"
#include "GTPCrossingLight.h"
#include "GTPRoadSide.h"
#include "GTPFirmGround.h"
#include "GTPWalkGround.h"
#include "GTPRoadway.h"
#include "GTPRoundCar.h"
#include "GTPFaceLife.h"
#include "GTPGaze.h"
#include "GTPNature.h"
#include "GTPPairs.h"
#include "GTPPassBy.h"
#include "GTPPersonCost.h"
#include "GTPPoseShare.h"
#include "GTPWalkFlow.h"
#include "GTPGait.h"
#include "GTPFootHold.h"
#include "GTPShopWindows.h"
#include "GTPStagger.h"
#include "GTPTalkLife.h"
#include "GTPStreetScan.h"
#include "GTPWalkLogic.h"
#include "GTPWalkRing.h"
#include "GTPMassTrafficCars.h"
#include "GTPWantedLogic.h"
#include "GTPBodyKinds.h"
#include "GTPWinterClothes.h"
#include "MassEntityHandle.h"
#include "GTPCrowd.generated.h"

class UInstancedStaticMeshComponent;
class UMaterialInterface;
class UStaticMesh;
class AGTPPedestrian;
class AGTPTrafficNetwork;
struct FGTPCharacterLook;
class UGTPCombatSubsystem;
class UGTPWantedComponent;
class UAnimSequenceBase;
class USkeletalMesh;

/**
 * Pedestrian crowd on Mass (ADR-0015, docs/gameplay/pedestrians-mass.md). Hundreds of people are
 * entities that walk the walkway graph with the same engine-free walk logic as the legacy pedestrians
 * (GTPWalkLogic.h), drawn as instances of one static mesh. -Pedestrians=mass turns it on and the legacy
 * pedestrian system off (-Pedestrians=legacy or a number keeps the legacy one).
 */

/** Where a person is on the walkway graph. */
USTRUCT()
struct GTPMASS_API FGTPCrowdWalkerFragment : public FMassFragment
{
	GENERATED_BODY()

	GTPWalk::FWalker Walker;
	/** Beside his place on the graph, for what stands on the pavement (GTPStreetThings.h); in Location already. */
	GTPStreetThings::FAside Aside;
	/** What he is at besides walking (GTPErrand.h): a window, his phone, a talk. */
	GTPErrand::FErrand Errand;
	/** On his way round a car that stands on the crossing he is on (GTPRoundCar.h). */
	GTPRoundCar::FRound Round;
	/** His place among those who wait where a walkway goes over a road without a crossing (GTPRoadSide.h). */
	GTPRoadSide::FStand Stand;
	/** A number between 0 and 1 that is his: what he carries, how he holds his hands. */
	float Own = 0.f;
	/** Goes up each time he is put somewhere else: he is somebody new, and is dressed anew (UGTPCrowdSubsystem::DressApart). */
	uint8 Visits = 0;
	/** Just put in the street: he may be at something at once. */
	bool bNewHere = true;
	/** He let go of it (GTPLetGo.h): he has none until he is somebody new. */
	bool bBagGone = false;
	bool bPhoneGone = false;
	/** What he does about what has just happened near him, after his nature (GTPNature.h). */
	GTPNature::FAct Act;
	FVector Location = FVector::ZeroVector;
	/** With whom he walks, if he does (GTPPairs.h). */
	GTPPairs::FPair Pair;
	/** A blow sends him back (GTPStagger.h): his place on the walkway waits this long (s). */
	float Staggers = 0.f;
	/** His body is drawn this far from Location, for the room people keep (GTPBodySpace.h); zero without a body. */
	GTPWalk::FPoint Beside;
	float GroundZ = 0.f;
	float Yaw = 0.f;
	float Speed = 0.f;

	/** He waits at a kerb, or comes to his place there. */
	bool HasPlaceAtKerb() const { return Walker.WaitSlot >= 0 || Stand.Slot >= 0; }
};

/** How a person is drawn: the instance index in the crowd mesh and the body scale. */
USTRUCT()
struct GTPMASS_API FGTPCrowdLookFragment : public FMassFragment
{
	GENERATED_BODY()

	int32 InstanceIndex = INDEX_NONE;
	float Scale = 1.f;
	/** The same with his width (GTPBodyKinds::SizeOf), for the far mesh and the near body alike. */
	GTPBodyKinds::FSize Size;
	/** Strong, thin or neither: his body near the player, the width of his far mesh. */
	GTPBodyKinds::EBuild Build = GTPBodyKinds::EBuild::Normal;
	/** Which far mesh: 0 the man (or the stand-in), 1 the woman. */
	uint8 FarBody = 0;
	/** And in which clothes (GTPPersonColours::EWardrobe): each wardrobe is a far mesh of its own. */
	uint8 Wardrobe = 0;
	/** Or, with the winter clothes, his coat and his trousers (GTPWinterClothes.h), told to his far mesh and his near body. */
	GTPWinterClothes::FOutfit Outfit;
	/** The visit (FGTPCrowdWalkerFragment::Visits) he was dressed for. */
	uint8 DressedFor = 0;
	/** The number his far mesh takes its colours from (GTPPersonColours.h). */
	float Colours = 0.5f;
	/** What his far mesh is shown doing (GTPFarPeople), and whether it was ever told. */
	bool bFarPlaying = false;
	GTPFarPeople::FPlayback FarPlayback;
	/** Where his far mesh and its hair were last sent to the renderer. */
	GTPFarPeople::FDrawn FarSent;
	/** Drawn as a full character this frame (the instance is hidden). */
	bool bNear = false;
	/** His hair (GTPCrowdHair.h): which of the crowd's styles for his sex, its shade, and its instance over his far mesh. */
	uint8 Hair = GTPCrowdHair::None;
	uint8 HairShade = 0;
	bool bHairShown = false;
	int32 HairInstance = INDEX_NONE;
};

/** Tag of every crowd entity. */
USTRUCT()
struct GTPMASS_API FGTPCrowdTag : public FMassTag
{
	GENERATED_BODY()
};

/** Moves every person along the graph; people left far behind the player are put back around the player. */
UCLASS()
class GTPMASS_API UGTPCrowdMoveProcessor : public UMassProcessor
{
	GENERATED_BODY()

public:
	UGTPCrowdMoveProcessor();

protected:
	virtual void ConfigureQueries(const TSharedRef<FMassEntityManager>& EntityManager) override;
	virtual void Execute(FMassEntityManager& EntityManager, FMassExecutionContext& Context) override;

private:
	FMassEntityQuery Query;
	GTPWalk::FRng Rng{20261113u};
};

/** Writes the transform of every person into the instanced mesh. */
UCLASS()
class GTPMASS_API UGTPCrowdRepresentationProcessor : public UMassProcessor
{
	GENERATED_BODY()

public:
	UGTPCrowdRepresentationProcessor();

protected:
	virtual void ConfigureQueries(const TSharedRef<FMassEntityManager>& EntityManager) override;
	virtual void Execute(FMassEntityManager& EntityManager, FMassExecutionContext& Context) override;

private:
	FMassEntityQuery Query;
};

/** Owns the walkway graph of the crowd, the entities and the instanced mesh. */
UCLASS(Config = Game, DefaultConfig)
class GTPMASS_API UGTPCrowdSubsystem : public UTickableWorldSubsystem
{
	GENERATED_BODY()

public:
	virtual bool ShouldCreateSubsystem(UObject* Outer) const override;
	virtual void OnWorldBeginPlay(UWorld& InWorld) override;
	virtual void Deinitialize() override;
	virtual void Tick(float DeltaTime) override;
	virtual TStatId GetStatId() const override;

	/** True with -Pedestrians=mass. */
	static bool IsRequested();

	const GTPWalk::FGraph& GetGraph() const { return Graph; }
	const GTPWalk::FSettings& GetSettings() const { return Settings; }
	FVector GetPlayerLocation() const { return PlayerLocation; }
	float GetRecycleDistance() const { return RecycleDistance; }
	float GetMeshYawOffset() const { return MeshYawOffset; }
	FVector GetBaseScale() const { return BaseScale; }
	float GetMinSpawnDistance() const { return MinSpawnDistance; }
	float GetMaxSpawnDistance() const { return MaxSpawnDistance; }
	/** The instanced far mesh: 0 the man (or the stand-in), 1 the woman (null without the dressed far people). */
	UInstancedStaticMeshComponent* GetInstances(int32 Body, int32 Wardrobe = 0) const
	{
		const int32 Index = Body + 2 * Wardrobe;
		return FarInstances.IsValidIndex(Index) ? FarInstances[Index].Get() : nullptr;
	}

	/** The far hair he wears, one mesh for each style and shade; null: painted on the skull only. */
	UInstancedStaticMeshComponent* GetFarHair(const FGTPCrowdLookFragment& Look) const
	{
		const int32 Index = Look.HairInstance == INDEX_NONE ? INDEX_NONE : FarHairIndex(Look.FarBody, Look.Hair, Look.HairShade);
		return FarHairInstances.IsValidIndex(Index) ? FarHairInstances[Index].Get() : nullptr;
	}
	/** Further than this from the player nobody sees what hair somebody has. */
	float GetFarHairWithin() const { return FarHairWithin; }

	/** Distant people are dressed and walk (false: one still stand-in for everybody). */
	bool HasFarPeople() const { return bFarPeople; }
	GTPFarPeople::FClip GetFarIdle() const { return {static_cast<float>(FarIdleFirstFrame), static_cast<float>(FarIdleFrames)}; }
	GTPFarPeople::FClip GetFarWalk() const { return {static_cast<float>(FarWalkFirstFrame), static_cast<float>(FarWalkFrames)}; }
	float GetFarFrameRate() const { return FarFrameRate; }
	/** The far material is told the colours of the clothes, after what the person does. */
	bool TellsClothes() const { return bWinter; }
	/** New clothes for somebody just put in the street, other than those of the people round there. */
	bool DressesApart() const { return bWinter && bLessBlack; }
	void DressApart(FGTPCrowdLookFragment& Look, const FVector& Where);
	float GetFarWalkSpeed() const { return FarWalkSpeed; }

	/** From the representation processor, once a frame: distant people drawn walking and standing, and those whose loop was changed. */
	void ReportFar(int32 Walking, int32 Standing, int32 Changed, int32 HairShown);
	/** And how many far bodies and how much of their hair were sent to the renderer, of how many people. */
	void ReportSent(int32 Bodies, int32 Hair, int32 People);
	/** What of the far people is sent again, and the camera it is judged from. */
	const GTPFarPeople::FSending& GetFarSending() const { return FarSending; }
	GTPFarPeople::FEye GetFarEye() const;

	/**
	 * Puts somebody on a walkway between the spawn distances from the player, on the ground; false when there is no
	 * room for him there, and he is left as he was. Drawn from the walkways around the player only (GTPWalkRing.h), a
	 * few people a frame at most, and after a failure nobody is looked at for PlacePauseSeconds. Least: no nearer than this.
	 */
	bool PutBack(FGTPCrowdWalkerFragment& Person, GTPWalk::FRng& Rng, float Least = 0.f);
	/** Would the player see somebody who stood there: before him, nearer than AppearDistance, and no wall between? */
	bool IsSeen(const GTPWalk::FPoint& Where) const;
	/** From the move processor: before the first person of a frame, for each of them, and after the last (seconds it took). */
	void StartPutting();
	void CountPerson(const GTPWalk::FWalker& Walker);
	void EndPutting(double Seconds);

	/** Ground height at a place for somebody just placed there: the surface nearest the player's own ground height. */
	float GroundAt(const FVector& Where) const;

	/**
	 * Ground height under a person who stood at Reference (cm): the town's surfaces are looked for from Up above it
	 * downwards, one component after the other, and GTPWalk::PickGround tells the ground from what stands on it or
	 * hangs over it (a tree, a parasol, a signal pole, a bench). bOutUnderSomething: a surface above was left aside.
	 * A drop is a hole when the ground goes on around it, and a surface above is the ground when it goes on around him
	 * (GTPFirmGround.h; CrowdFirmGround=0: neither is looked at).
	 */
	float GroundUnder(const FVector& Where, float Reference, float Up, bool* bOutUnderSomething = nullptr) const;

	/**
	 * The ground of a person where he is on his walkway: what is under him, looked for from the height of that walkway and
	 * never far from it (GTPWalkGround.h). bOutKnown false: that height is not worked out yet, or CrowdWalkGround=0; then as
	 * GroundUnder from Reference, or as GroundAt when bPlaced.
	 */
	float GroundOf(const FGTPCrowdWalkerFragment& Person, bool bPlaced, bool& bOutKnown, bool* bOutUnderSomething = nullptr);

	float GetPlayerGroundZ() const { return PlayerGroundZ; }
	float GetGroundStepUp() const { return GroundStepUp; }
	/** Nearer than this a person without a full body is not drawn; 0 when the far mesh is a dressed person who walks. */
	float GetStandInMinDistance() const { return bUnseen && bFarPeople ? 0.f : StandInMinDistance; }

	/** From the move processor, once a frame: people standing well above the player's ground near him, and surfaces left aside. */
	void ReportGround(int32 High, float Highest, int32 Under);

	/** Every two seconds, for the log: who stands lower than the people around him, within 60 m of the player. */
	bool WantsStanders(double Now) const { return Now >= NextStanders; }
	void ReportStanders(const std::vector<GTPFirmGround::FStander>& People, double Now);

	/**
	 * What the cars are to a crossing (an edge of the graph) right now: CrossingHasCarNear when one is about to go over
	 * it, stopped or not, CrossingHasCarDangerous too when one comes too fast to step in front of it (GTPWalk::LookAtCar).
	 * 0 for any other edge, with no car in sight and with -CrowdCrossingWait=0.
	 */
	static constexpr uint8 CrossingHasCarNear = 1;
	static constexpr uint8 CrossingHasCarDangerous = 2;
	uint8 GetCrossingCars(int32 Edge) const { return CrossingCars.IsValidIndex(Edge) ? CrossingCars[Edge] : 0; }

	/** The places where a walkway goes over a road without a crossing; null when nobody is to stop there (CrowdRoadSides=0). Asked about below as so many roads after the edges. */
	const GTPRoadSide::FPlaces* GetRoadSides() const { return RoadSides.Get().empty() ? nullptr : &RoadSides; }
	GTPRoadSide::FRoom& GetRoadSideRoom() { return RoadSideRoom; }
	/**
	 * Must he stay at the kerb of this road (an edge of the graph, or an edge more for each road side)? Where the cars have a
	 * light he goes by it (GTPCrossingLight.h), elsewhere by the cars. Before: from where the kerb is to the road (cm).
	 */
	bool MustWait(int32 Road, const FGTPCrowdWalkerFragment& W, float Before, double Now) const;
	/** The cars of both roads go by the same light (never so with CrowdMidRoad=0). */
	bool HaveSameLight(int32 Road, int32 Other) const;

	/**
	 * One in four walks with somebody (GTPPairs.h; CrowdPairs=0: everybody alone, as before). WalkWith: one frame of the one who
	 * walks beside the other; false: he is on his own. TellPair: what the other one needs to know, told when the one who leads has moved.
	 */
	bool WalkWith(FGTPCrowdWalkerFragment& W, float Dt, double Now, TConstArrayView<GTPWalk::FCarBox> CarBoxes, GTPErrand::FMoved& Out);
	void HoldPair(FGTPCrowdWalkerFragment& W);
	void TellPair(const FGTPCrowdWalkerFragment& W, double Now);
	/** He goes over it now: at the green man, at the red one on an empty road, or neither. */
	enum class ECrosses : uint8
	{
		NoLight,
		Green,
		Empty,
		Late
	};
	ECrosses HowHeCrosses(int32 Road, const FGTPCrowdWalkerFragment& W) const;
	void ReportLights(int32 Green, int32 Empty, int32 Late, int32 AtSides, double Milliseconds);

	/** The places to wait at for a crossing; null with -CrowdWaitRoom=0. */
	GTPWalk::FWaitRoom* GetWaitRoom() { return bWaitRoom ? &WaitRoom : nullptr; }

	/** The drivers of the traffic are to be told who is on the road (GTPStreetPeople.h). */
	bool TellsDrivers() const { return bSeeTraffic; }
	/** And of everybody, not only of who is on a crossing. */
	bool TellsAll() const { return bTellAll; }

	/** From the move processor, once a frame: who waits at the kerb of a crossing, who is on one, who stopped waiting. */
	void ReportCrossings(int32 Waiting, int32 Crossing, float LongestWait, int32 GaveUp);

	/**
	 * The cars standing or rolling slowly near the player, seen from above, for people to walk round them
	 * (GTPWalk::AvoidBox). Empty with -CrowdAvoidCars=0.
	 */
	const TArray<GTPWalk::FCarBox>& GetStandingCars() const { return StandingCars; }
	/** One of them comes on at a walk (GTPWalk::FCarBox::bComes). */
	bool HasCarThatComes() const { return bCarComes; }
	/** What stands on the pavements, or nothing when people are to walk through it. */
	const GTPStreetThings::FStore* GetStreetThings() const { return bThings ? &StreetScan.GetStore() : nullptr; }
	/** People stop at windows, read their phones, talk (-CrowdLife=0: they only walk). */
	bool HasLife() const { return bLife; }
	/** People stop over a step and turn on their feet (-CrowdEase=0: at once). */
	bool HasEase() const { return bEase; }
	const GTPErrand::FSettings& GetErrands() const { return Errands; }
	/** Those who stand at something, for the others to walk round. */
	const std::vector<GTPStreetThings::FThing>& GetStandingPeople() const { return StandingPeople; }
	void ReportThings(int32 Round, int32 NoWay)
	{
		GoingRoundThing = Round;
		NoWayPastThing = NoWay;
	}

	/** Walkers are held out of the standing cars whatever moves them (GTPWalk::HoldOutOfCar). */
	bool KeepsOutOfCars() const { return bCarBody; }

	/** On the road they leave their line to go round a standing car (GTPRoundCar.h; CrowdRoundCars=0: they wait and turn back). */
	bool GoesRoundCars() const { return bRoundCars; }
	/** Where the driving lanes are; empty without a lanes file or with CrowdOffRoad=0 and CrowdRoundCars=0. */
	const GTPRoadway::FLanes& GetRoadway() const { return Roadway; }
	/** From the move processor, once a frame: ways round a car looked for, taken, and turned back for want of one; the time of it (ms). */
	void ReportRounds(const GTPRoundCar::FTally& Tally, int32 Now, double Milliseconds)
	{
		RoundTally.Looks += Tally.Looks;
		RoundTally.Round += Tally.Round;
		RoundTally.Back += Tally.Back;
		RoundNow = Now;
		SlowestRounds = FMath::Max(SlowestRounds, Milliseconds);
	}

	/** From the move processor, once a frame: how many were held back from a car. */
	void ReportHeldOut(int32 Held)
	{
		HeldOutOfCar = Held;
		MostHeldOutOfCar = FMath::Max(MostHeldOutOfCar, Held);
	}

	/** From the move processor, once a frame: people going round a car, standing in front of one, within the body of one, turned back, and heights refused as ground. */
	void ReportCars(int32 Round, int32 Standing, int32 Inside, int32 TurnedBack, int32 SteppedOut, int32 GroundRefused);

	/**
	 * The cars that come fast near the player (his own from GTPWalk::FSettings::DodgeCarSpeed, the police's and the
	 * traffic's from DodgeTrafficSpeed), where they were at GetFastCarsTime (world seconds): people get out of their
	 * way (GTPWalk::Dodge) and nobody steps onto a crossing in front of one. Empty with -CrowdDodgeCars=0.
	 */
	const TArray<GTPWalk::FFastCar>& GetFastCars() const { return FastCars; }
	double GetFastCarsTime() const { return FastCarsTime; }
	bool DodgesCars() const { return bDodgeCars; }

	/**
	 * From the move processor, once a frame: people with a fast car coming at them, those who started to leap aside
	 * or to run off along their walkway, and those who run from something and are kept at a kerb by a car about to pass.
	 */
	void ReportDodges(int32 InWay, int32 Leapt, int32 Ran, int32 HeldAtKerb);

protected:
	/** People in the crowd; -PedMass=N overrides. */
	UPROPERTY(Config)
	int32 CrowdCount = 300;

	/** Person drawn as an instance (a static mesh of a walking pose); empty = a capsule stand-in. */
	UPROPERTY(Config)
	FSoftObjectPath CrowdMesh = FSoftObjectPath(TEXT("/Game/Characters/Far/SM_PedFar_A.SM_PedFar_A"));

	/**
	 * Distant people: City Sample's own man and woman for the far crowd (Crowd/VAT, out of Git, copied with
	 * tools/pedestrians/far_people_files.txt). One mesh and one material each, dressed; the colours of the clothes, the
	 * skin and the hair change from one instance to the next in the material, which also moves the body from the poses
	 * baked in its textures. Without both, or with -CrowdFar=still, everybody is CrowdMesh.
	 */
	UPROPERTY(Config)
	FSoftObjectPath FarManMesh = FSoftObjectPath(TEXT("/Game/Crowd/VAT/Meshes/SM_m_tal_nrw_combined.SM_m_tal_nrw_combined"));

	UPROPERTY(Config)
	FSoftObjectPath FarWomanMesh = FSoftObjectPath(TEXT("/Game/Crowd/VAT/Meshes/SM_f_tal_nrw_combined.SM_f_tal_nrw_combined"));

	/** Our copies of their materials, told the colours of the clothes (tools/pedestrians/make_far_clothes.py, out of Git). */
	UPROPERTY(Config)
	FSoftObjectPath FarManClothes = FSoftObjectPath(TEXT("/Game/MetaHumans/GTP/FarClothes/MI_GTP_far_man.MI_GTP_far_man"));

	UPROPERTY(Config)
	FSoftObjectPath FarWomanClothes = FSoftObjectPath(TEXT("/Game/MetaHumans/GTP/FarClothes/MI_GTP_far_woman.MI_GTP_far_woman"));

	/** The loops in the textures of both: standing, then walking (three strides), and the images a second they are made for. */
	UPROPERTY(Config)
	int32 FarIdleFirstFrame = 0;

	UPROPERTY(Config)
	int32 FarIdleFrames = 320;

	UPROPERTY(Config)
	int32 FarWalkFirstFrame = 320;

	UPROPERTY(Config)
	int32 FarWalkFrames = 110;

	UPROPERTY(Config)
	float FarFrameRate = 30.f;

	/** Speed (cm/s) at which the feet of the walking loop stay where they land, measured on the baked poses. */
	UPROPERTY(Config)
	float FarWalkSpeed = 112.f;

	UPROPERTY(Config)
	float MinSpawnDistance = 2500.f;

	UPROPERTY(Config)
	float MaxSpawnDistance = 12000.f;

	/**
	 * Nobody is put back where the player would see him appear: before him, within this distance and with no wall between
	 * (cm). Further than MaxSpawnDistance and RecycleDistance have to be for that: UnseenSpawnDistance and
	 * UnseenRecycleDistance take their place. -CrowdUnseen=0: anywhere from MinSpawnDistance on, as before.
	 */
	UPROPERTY(Config)
	float AppearDistance = 11000.f;

	UPROPERTY(Config)
	float UnseenSpawnDistance = 13500.f;

	UPROPERTY(Config)
	float UnseenRecycleDistance = 16000.f;

	/** Past this distance from the player a person is moved back around the player (cm). */
	UPROPERTY(Config)
	float RecycleDistance = 15000.f;

	/** Nobody is put where there is already one person every so many cm of walkway. 0: no limit. */
	UPROPERTY(Config)
	float PlaceSpacing = 250.f;

	/** People put back around the player in one frame, at most: the ground is looked for under each of them. */
	UPROPERTY(Config)
	int32 PlaceMostPerFrame = 12;

	/** How long people who know where they go stop on their way, at most (s). */
	UPROPERTY(Config)
	float PurposePauseMax = 12.f;

	/** After somebody found no room, nobody looks for any during this time. */
	UPROPERTY(Config)
	float PlacePauseSeconds = 0.5f;

	UPROPERTY(Config)
	float HeightSpread = 0.06f;

	/**
	 * Crossings with a car about to go over them are crossed in groups, as at a pedestrian light: people step off the
	 * kerb during the first CrossingWalkSeconds of every CrossingCycleSeconds (each crossing has its own clock) and wait
	 * for the rest, so that the car gets through between two groups. Nobody waits longer than CrossingWaitMaxSeconds,
	 * and a road with no car is crossed at once. -CrowdCrossingWait=0: nobody waits (as before candidate 58).
	 */
	UPROPERTY(Config)
	float CrossingCycleSeconds = 30.f;

	UPROPERTY(Config)
	float CrossingWalkSeconds = 8.f;

	UPROPERTY(Config)
	float CrossingWaitMaxSeconds = 45.f;

	/** What a walking person climbs in one step (cm): a surface higher than that above his ground is not his ground when there is one under it. */
	UPROPERTY(Config)
	float GroundStepUp = 35.f;

	/**
	 * No stand-in (the instanced far mesh) is drawn nearer the player than this (cm): when more people are near him
	 * than there are full characters (NearCount), those left without one are not drawn rather than shown as a still
	 * mannequin a few metres from the camera. 0: stand-ins drawn at any distance, as before candidate 66.
	 */
	UPROPERTY(Config)
	float StandInMinDistance = 2500.f;

	/** People walk round the cars standing within this distance of the player (cm); further away nobody sees them walk through one. */
	UPROPERTY(Config)
	float CarAvoidDistance = 7000.f;

	/**
	 * Hair of the assembled characters (-CrowdHair=0: none, as before candidate 64). City Sample's crowd has no hair
	 * on its heads: its own character code adds a groom bound to the face and paints a baked texture on the scalp.
	 * Ours does the same with what is found under CrowdCharacterRoot: near the player the groom of the style with the
	 * binding Epic made for that face (GroomBindings/GB_<face>_<groom>), as hair cards; further away the hair mesh
	 * City Sample shows from a distance (Hair_*_LOD5); under both the baked scalp texture (Hair_*_baked). A style
	 * whose name contains this word is left to the player.
	 */
	UPROPERTY(Config)
	FString CrowdHairKeptForPlayer = TEXT("PulledBack");

	/** The head of the pack the player wears: nobody of the crowd has it (docs/gameplay/player-character.md, section 10). */
	UPROPERTY(Config)
	FString CrowdHeadKeptForPlayer = TEXT("m_004");

	/** Share of the men left with a bare scalp (0 to 1). */
	UPROPERTY(Config)
	float CrowdBaldShare = 0.03f;

	/** Of the men who draw hair loss or a buzz cut, those who keep it; the others draw again (all keep it with -CrowdColours=0). */
	UPROPERTY(Config)
	float CrowdScantHairShare = 0.2f;

	/**
	 * How far the shoulders of the head mesh are pulled in under the clothes (cm; 2 as the material was made): the skin
	 * came through the pullovers of those who run or hold their hands up. 0 = left as made. -CrowdNeckTuck=N.
	 */
	UPROPERTY(Config)
	float CrowdNeckTuckCm = 4.f;

	/**
	 * Short hair painted under the men's styles that paint none themselves, when it is in the project
	 * (tools/character/make_scalp_hair.py, the hero's); otherwise the pack's own fade. The women have its coils, which
	 * cover the whole skull.
	 */
	UPROPERTY(Config)
	FSoftObjectPath CrowdScalpHair = FSoftObjectPath(TEXT("/Game/MetaHumans/GTP/Nicolito/T_GTP_FadeHair.T_GTP_FadeHair"));

	/**
	 * A person's groom shows and ticks within this distance of the player (cm); beyond it the far hair mesh and the
	 * painted scalp. A groom's tick is its game-thread cost: the distance is the budget's lever. -CrowdGrooms=0: none.
	 */
	UPROPERTY(Config)
	float CrowdGroomDistance = 2000.f;

	/** Grooms as hair cards (the component's bUseCards), and only the grooms that have cards: strands cost several times more. */
	UPROPERTY(Config)
	bool bCrowdGroomCards = true;

	/** The mannequin faces +Y: yaw applied to the instances so they face the walking direction. */
	UPROPERTY(Config)
	float MeshYawOffset = -90.f;

	/** Near people drawn as full characters (the pedestrian actors of the legacy system) and their animations. */
	UPROPERTY(Config)
	int32 NearCount = 36;

	/**
	 * Bodies kept ready on top of NearCount, dressed and hidden: a man who comes near gets a man's body and a woman a
	 * woman's, whatever the others are, so that nobody changes sex on the way.
	 */
	UPROPERTY(Config)
	int32 NearSpare = 10;

	/** Somebody who has a body keeps it until another without one is this much nearer than him (cm). */
	UPROPERTY(Config)
	float NearKeepDistance = 400.f;

	UPROPERTY(Config)
	float NearRadius = 4000.f;

	/** Beyond this distance (cm) a near character is drawn from NearFarLOD, and casts no shadow with CrowdShadowMetres=0 (0 = never). Same values as the legacy pedestrians and the AI cars. */
	UPROPERTY(Config)
	float NearDetailDistance = 2000.f;

	/** Level of detail beyond NearDetailDistance (0-based, clamped to what the body has). */
	UPROPERTY(Config)
	int32 NearFarLOD = 2;

	/**
	 * The pose of a near character is refreshed 20 times a second beyond 15 m and 12 times beyond 25 m; and at every image
	 * for the nearest in the picture only (GTPPoseShare.h). -CrowdPoses=<how many>, 0: by distance alone.
	 */
	UPROPERTY(Config)
	bool bNearReduceAnimRate = true;

	/**
	 * With more people than this around the player, a groom and a pose every frame go only to about so many of them: their
	 * distances shrink to three quarters at the least (GTPPassBy::CareShare). -CrowdCare=0: the same distances however many.
	 */
	UPROPERTY(Config)
	int32 NearWholeCare = 14;

	UPROPERTY(Config)
	FSoftObjectPath WalkAnimation = FSoftObjectPath(TEXT("/Game/Characters/UEFN_Mannequin/Animations/Walk/M_Neutral_Walk_Loop_F_L_20.M_Neutral_Walk_Loop_F_L_20"));

	UPROPERTY(Config)
	FSoftObjectPath IdleAnimation = FSoftObjectPath(TEXT("/Game/Characters/UEFN_Mannequin/Animations/Idle/M_Relaxed_Stand_Idle_Loop.M_Relaxed_Stand_Idle_Loop"));

	UPROPERTY(Config)
	FSoftObjectPath RunAnimation = FSoftObjectPath(TEXT("/Game/Characters/UEFN_Mannequin/Animations/Run/M_Neutral_Run_Loop_F_R_20.M_Neutral_Run_Loop_F_R_20"));

	UPROPERTY(Config)
	FSoftObjectPath HandsUpAnimation = FSoftObjectPath(TEXT("/Game/Characters/Pedestrians/Anims/A_HandsUp.A_HandsUp"));

	/**
	 * City Sample Crowds characters (copied to the game from the Game Animation Sample project, not in Git):
	 * body, garments and face assembled per person. Empty root = the mannequin of the player.
	 */
	UPROPERTY(Config)
	FString CrowdCharacterRoot = TEXT("/Game/Crowd/Character");

	/** Face animation of the assembled characters. */
	UPROPERTY(Config)
	FSoftClassPath FaceAnimClass = FSoftClassPath(TEXT("/Game/Crowd/Character/Shared/Rig/ABP_CrowdCharacter_Head.ABP_CrowdCharacter_Head_C"));

	/** Walk, idle and run baked for the MetaHuman skeleton (tools/character/retarget_player_animations.py). */
	UPROPERTY(Config)
	FSoftObjectPath CrowdWalkAnimation = FSoftObjectPath(TEXT("/Game/MetaHumans/GTP/Anims/MH_M_Neutral_Walk_Loop_F_L_20.MH_M_Neutral_Walk_Loop_F_L_20"));

	UPROPERTY(Config)
	FSoftObjectPath CrowdIdleAnimation = FSoftObjectPath(TEXT("/Game/MetaHumans/GTP/Anims/MH_M_Relaxed_Stand_Idle_Loop.MH_M_Relaxed_Stand_Idle_Loop"));

	UPROPERTY(Config)
	FSoftObjectPath CrowdRunAnimation = FSoftObjectPath(TEXT("/Game/MetaHumans/GTP/Anims/MH_M_Neutral_Run_Loop_F_R_20.MH_M_Neutral_Run_Loop_F_R_20"));

	/** Hands up baked for the MetaHuman skeleton: retarget_player_animations.py with GTP_RTG_ANIMS=/Game/Characters/Pedestrians/Anims/A_HandsUp. */
	UPROPERTY(Config)
	FSoftObjectPath CrowdHandsUpAnimation = FSoftObjectPath(TEXT("/Game/MetaHumans/GTP/Anims/MH_A_HandsUp.MH_A_HandsUp"));

	/** Folder of the same loops baked on the pack's own skeleton, named CS_<loop> (taken when they exist; empty = never). */
	UPROPERTY(Config)
	FString CrowdSkeletonAnimationFolder = TEXT("/Game/MetaHumans/GTP/AnimsCrowd");

	UPROPERTY(Config)
	float WalkAnimationSpeed = 140.f;

	UPROPERTY(Config)
	float RunAnimationSpeed = 340.f;

private:
	/** -PunchTest makes somebody stand in front of the hero (GTPPunchTest.h). */
	friend class UGTPPunchTestSubsystem;
	/** -FleeTest puts the same people around him again and again (GTPFleeTest.h). */
	friend class UGTPFleeTestSubsystem;

	void Spawn(UWorld& InWorld);
	bool PlaceAroundPlayer(GTPWalk::FWalker& Walker, GTPWalk::FRng& Rng, float Least = 0.f);
	/** -CrowdRing=0: a place is drawn in the whole city, sixty times a person and a frame, as before. */
	bool bRing = true;
	GTPWalk::FWalkRing Ring;
	/** People by part of walkway: as counted last frame with those put since, and the count of this frame. */
	std::vector<int> PeopleThere;
	std::vector<int> PeopleCounted;
	double NextPutting = 0.0;
	int32 PutNow = 0;
	int32 TriesNow = 0;
	int32 WithoutRoomNow = 0;
	double PuttingNow = 0.0;
	/** Since the last log line (every 10 s). */
	int32 PutSince = 0;
	int32 FramesSince = 0;
	int32 MostTriesInFrame = 0;
	int64 TriesSince = 0;
	double PuttingSince = 0.0;
	double MostPuttingInFrame = 0.0;
	double MovingSince = 0.0;
	double MostMovingInFrame = 0.0;
	double LastPuttingLog = 0.0;
	/** Our copies of the far material, which take the colours they are told; false: one is missing, all is dressed as before. */
	bool FindWinterClothes(const UStaticMesh* ManMesh, const UStaticMesh* WomanMesh);
	UInstancedStaticMeshComponent* MakeInstances(const FString& Name, UStaticMesh* Mesh, bool bWoman, int32 Wardrobe);
	/** Log only: the numbers the far material takes. */
	void SayClothesParameters(const UStaticMesh* Mesh) const;
	void SetupNearActors(UWorld& InWorld);
	bool DressFromCitySample(AGTPPedestrian* Actor);
	/** Somebody of the story (GTPStory.h): the same person each time for the same number, and the crowd's own dice as they were. */
	bool DressCharacter(AGTPPedestrian* Actor, FGTPCharacterLook& Look);
	/** For who stands in the story: the ground there. False when what is found is not the street the player is on: the height of that one. */
	bool StreetAt(const FVector& Where, float& OutZ) const;
	void UpdateNear(float DeltaTime);
	void SpreadPanic();
	void LookAtCars();
	void FindHair();
	/** Which heads of the pack the crowd can wear, men then women: those in the project, with hair made for them. */
	void FindHeads();
	void GiveHair(AGTPPedestrian* Actor, bool bFemale);
	/** The same hair from afar and near (GTPCrowdHair.h, -CrowdSameHair=0: a paint on the skull from afar, any hair near). */
	bool bSameHair = true;
	float FarHairWithin = 9000.f;
	/** A style somebody can be given: its place in HairStyles (INDEX_NONE: bald) and how often. */
	struct FHairChoice
	{
		int32 Style = INDEX_NONE;
		float Weight = 1.f;
		GTPCrowdHair::EShape Shape = GTPCrowdHair::EShape::Bare;
	};
	TArray<FHairChoice> HairChoices[2];
	static constexpr int32 MostHairChoices = 16;
	static int32 FarHairIndex(int32 Sex, int32 Hair, int32 Shade)
	{
		return Hair >= 0 && Hair < MostHairChoices ? (Sex * MostHairChoices + Hair) * GTPCrowdHair::NumShades + Shade : INDEX_NONE;
	}
	/** The styles of each sex and the far meshes City Sample has of them; false: none, all is as before. */
	bool FindSameHair();
	/** Drawn is between 0 and 1: which of the styles of that sex, GTPCrowdHair::None without any. */
	int32 DrawHair(int32 Sex, float Drawn) const;
	/** From now on he wears this hair from afar. */
	void WearFarHair(FGTPCrowdLookFragment& Look, int32 Hair);
	int32 HairMisfit(int32 Sex, int32 Wants, int32 Has) const;
	UPROPERTY(Transient)
	TArray<TObjectPtr<UInstancedStaticMeshComponent>> FarHairInstances;
	/** Of each of these meshes, the instances nobody wears any more. */
	TArray<TArray<int32>> FarHairFree;
	/** Of each near body, its hair; and the one for the next body dressed (None: drawn). */
	TArray<int32> NearHair;
	int32 NextHair = GTPCrowdHair::None;
	int32 HairAsAfar = 0;
	int32 HairSameShape = 0;
	int32 HairOther = 0;
	/** Skin, hair and clothes in the colours his far mesh has (GTPPersonColours.h, -CrowdColours=0: those of the body). */
	void GiveColours(AGTPPedestrian* Actor, float Look, bool bWoman, int32 Wardrobe, const GTPWinterClothes::FOutfit& Outfit);
	bool bColours = true;
	/** Lighter clothes, near and far (GTPPersonColours::RangeOf, -CrowdLightClothes=0: as dark as before). */
	bool bLightClothes = true;
	/** Few in pink and lilac (GTPPersonColours::FKeeper, -CrowdFewPinks=0: a quarter of them), and how many numbers were passed over. */
	bool bFewPinks = true;
	/** Four ways to dress instead of one, near and far (GTPPersonColours::EWardrobe, -CrowdWardrobes=0: the usual one). */
	bool bWardrobes = true;
	/** Coats and trousers of a list instead (GTPWinterClothes.h, -CrowdWinter=0), where our copies of the material are there. */
	bool bWinter = true;
	UPROPERTY(Transient)
	TObjectPtr<UMaterialInterface> WinterMan;
	UPROPERTY(Transient)
	TObjectPtr<UMaterialInterface> WinterWoman;
	int32 LooksPassedOver = 0;
	/** Who runs away and came up to the player on his way there, this time (one a person), and how many since the start. */
	TArray<uint8> RanUpToPlayer;
	int32 RunawaysAtPlayer = 0;
	int32 GarmentsDyed = 0;
	int32 BodiesColoured = 0;
	int32 SameBodyAgain = 0;
	/** How far from the head (cm) the hair of the bodies would be for their width (GTPBoneHang.h), the most since the start. */
	float HairWasOff = 0.f;
	/** Who had each near body last: whoever comes back finds his own face again, if nobody took it meanwhile. */
	TArray<int32> NearLast;
	/** And in which clothes. */
	TArray<GTPWinterClothes::FOutfit> NearOutfit;
	/** The top he was dressed with, by its mesh: two bodies in the same one do not stand next to each other in the same colours. */
	TArray<FName> NearTop;
	FName LastTop;
	/** Would this body be the double of another near by? */
	bool WouldBeDouble(int32 Slot, const FVector& Where, const GTPWinterClothes::FOutfit& Outfit) const;
	/** CrowdLessBlack=0: the first list of clothes, and nobody is dressed after his neighbours. */
	bool bLessBlack = true;
	uint32 DressedAnew = 0;
	int32 AlikeAvoided = 0;
	/** Does this body still wear what the person wears? */
	bool WearsHis(int32 Slot, const GTPWinterClothes::FOutfit& Outfit) const;
	/** The criterion, every 10 s: full characters dark from head to foot, and pairs dressed alike within 8 m of each other. */
	void SayClothes() const;
	TArray<double> NearFreeSince;

	/** Passers-by's hair is lit by the sun and the sky only: lamps cast no shadow and shone through heads. CrowdHairLamps=1: by lamps too. */
	void KeepLampsOffHair();
	/** To be called for every hair made, near and far, whatever makes it. */
	void TakeOffLamps(UMeshComponent* Hair);
	/** How many hair meshes there are, and how many a lamp still lights. */
	int32 CountHairUnderLamps(int32& OutLit) const;
	/** The hair near and far that TakeOffLamps was given: a sun found later takes it too. */
	TArray<TWeakObjectPtr<UMeshComponent>> HairMade;
	bool bLampsOnHair = false;
	double NextSunLook = 0.0;
	void OnLoud(const FVector& Where, float Radius, AActor* Cause);
	void OnActorThreat(AActor* Body, int32 NewState);
	void SayWhatIsPlayed(const AGTPPedestrian* Actor, const UAnimSequenceBase* Asked, const TCHAR* What);
	void HitByPlayerVehicle(int32 Slot);

	/** Each his own way with a shot, a crash, a bump, a theft (GTPNature.h, -CrowdNature=0: everybody runs, or stops and looks). */
	bool bNature = true;
	/** Event happens at Where: everybody within Radius but one is told. Returns how many will do something. */
	int32 TellAround(GTPNature::EEvent Event, const FVector& Where, float Radius, int32 But = INDEX_NONE);
	bool TellOne(FGTPCrowdWalkerFragment& W, GTPNature::EEvent Event, const GTPWalk::FPoint& Where, float Away);
	/** One frame of what everybody does about it. */
	void StepNatures(float DeltaTime);
	/** Does the player walk into the person drawn there, and since when? */
	void LookForBump(int32 Slot, FGTPCrowdWalkerFragment& W, const FVector& Drawn);
	/** Who has the player before him, a gun in his hand, does something about it (-CrowdGunSeen=0: only when it is held on him). */
	void LookForGun(float DeltaTime);
	bool bGunSeen = true;
	float NextGunLook = 0.f;
	void OnCrime(EGTPCrimeKind Kind, const FVector& Where, bool bVictimInvolved, const AActor* Scene);
	void TellNatures() const;
	/** Who is hit by the player's fists does something about it, and the bold hits back (-CrowdHitBack=0: he walks on). */
	bool bHitBack = true;
	/**
	 * People who stand are alive (GTPTalkLife.h; CrowdTalkLife=0: as before): their weight changes legs, who has the word does
	 * one thing after another with his hands and his back goes with it, the others look at him and nod.
	 */
	bool bTalkLife = true;
	/** The seat of the one who has the word in a group, -1: nobody, or there is no such group. */
	int32 SpeakerOf(int32 Group) const;
	/** Of somebody near the player: how he stands and, when he talks, where he looks. */
	void LiveStand(int32 Slot, AGTPPedestrian& Actor, const FGTPCrowdWalkerFragment& W, bool bStands);
	void SayTalkLife();
	bool bPairs = true;
	GTPPairs::FSettings PairRules;
	std::vector<GTPPairs::FLead> PairLeads;
	bool IsWithSomebody(const FGTPCrowdWalkerFragment& W) const;
	/** He has the word, or the other one (bOutTalk), as they walk. */
	bool SpeaksWalking(const FGTPCrowdWalkerFragment& W, bool& bOutTalk) const;
	void SayPairs();
	std::vector<GTPStreetThings::FThing> PairThings;
	int32 PairsJoined = 0;
	int32 PairsPut = 0;
	int32 PairsParted = 0;
	double PairSeconds = 0.0;
	double SlowestPairs = 0.0;
	uint64 PairFrame = 0;
	int32 StandsNow = 0;
	int32 TalksNow = 0;
	double TalkLooked = 0.0;
	double TalkListened = 0.0;
	/**
	 * Who is hit goes back a few steps, a hand to his face, and who is run into steps aside (GTPStagger.h; CrowdStagger=0: his
	 * bust gives way and his feet stay where they are). False: there is a wall behind him, or he sits or lies.
	 */
	bool bStagger = true;
	bool SendBack(int32 Slot, FGTPCrowdWalkerFragment& W, const FVector& Towards, const GTPStagger::FPush& Push, bool bBlow);
	int32 SentBack = 0;
	int32 AtWall = 0;
	double SentFar = 0.0;
	double SentFurthest = 0.0;
	/** Bodies give way to a blow, a bullet or a bump (GTPFlinch.h, -CrowdFlinch=0: nothing to see). */
	bool bFlinch = true;
	int32 Flinches = 0;
	/** Hands up, fists, a fall, a run: the bag and the phone fall (GTPLetGo.h, -CrowdLetGo=0: the bag stays in his hand). */
	void LetGo(AGTPPedestrian* Actor, FGTPCrowdWalkerFragment& W, GTPArms::EGesture Gesture);
	static bool HasBag(const FGTPCrowdWalkerFragment& W);
	bool bLetGo = true;
	int32 LetGoNow = 0;
	int32 BagsLetGo = 0;
	int32 PhonesLetGo = 0;
	void OnBlow(AActor* Instigator, AActor* Victim, float Damage, bool bMelee, float HealthAfter);
	/** The fist of this one is out: does it meet the player? */
	void HitPlayer(int32 Index, const FGTPCrowdWalkerFragment& W);
	TWeakObjectPtr<UGTPCombatSubsystem> BlowsOf;
	int32 BlowsBack = 0;
	int32 BlowsBackHit = 0;
	TWeakObjectPtr<UGTPWantedComponent> CrimesOf;
	float NextCrimeLook = 0.f;
	int32 Happened[GTPNature::Events] = {};
	int32 DoneAboutIt[GTPNature::Doings] = {};
	int32 WentOn = 0;
	/** Each noise, thief and fall has its own draws: the others keep theirs. */
	GTPWalk::FRng NatureRng{90210u};

	/** The player's car this frame, when he drives one fast enough to knock somebody over (above 18 km/h). */
	struct FPlayerCar
	{
		bool bValid = false;
		FVector Centre = FVector::ZeroVector;
		FVector Forward = FVector::ForwardVector;
		float HalfLength = 200.f;
		float HalfWidth = 90.f;
		/** Speed along its own length (cm/s), negative when it backs. */
		float AlongSpeed = 0.f;
	};
	FPlayerCar PlayerCar;
	void ReadPlayerCar();
	/** Does the leading end of the player's car, or a flank, reach a person standing there (GTPImpact::CarReaches)? */
	bool PlayerCarReaches(const FVector& Person) const;
	int32 CarHits = 0;

	/** What the player sees this frame, and until when people may be put anywhere (he was moved elsewhere at once). */
	void LookThroughCamera();
	GTPWalk::FSight Sight;
	float EyeZ = 0.f;
	double PutAnywhereUntil = 0.0;
	bool bUnseen = true;
	/** Cosine of half of what the picture shows, without what Sight adds for a turn of the head. */
	float PictureCosHalf = 0.75f;
	int32 PutInSight = 0;
	float NearestPutInSight = 0.f;

	/** The street he looks at is not left empty: people nobody sees are sent through it (GTPPassBy.h, -CrowdPassBy=0). */
	void SendThrough(float DeltaTime);
	/** Somebody whose walker was just put somewhere else: he stands there, at nothing. */
	GTPWalk::FPoint Settle(FGTPCrowdWalkerFragment& Person);
	bool bPassBy = true;
	GTPPassBy::FSettings PassBy;
	GTPPassBy::FWatch Watch;
	GTPPassBy::FWays WaysThere;
	GTPWalk::FRng PassByRng{77011u};
	GTPWalk::FPoint PlaceAsked{1e9f, 1e9f};
	double NextSending = 0.0;
	double LastSendingLog = 0.0;
	int32 SentThrough = 0;
	int32 PutAtOnce = 0;
	int32 NobodyToSend = 0;
	int32 NoPlaceToSend = 0;
	/** Too many whole bodies before him: people nobody sees go elsewhere (-CrowdCloseMost=0: no limit). */
	void MakeRoom(double Now, const GTPPassBy::FSettings& Rules);
	int32 SentElsewhere = 0;
	int32 CloseMost = 0;
	int32 SeenSum = 0;
	int32 SeenLeast = 0;
	int32 SeenFrames = 0;
	double SendingSeconds = 0.0;
	double SlowestSending = 0.0;

	/** The legs of a near character, slot for slot: where he was drawn, at what speed, and his feet at the last frame. */
	struct FLegs
	{
		FVector Place = FVector::ZeroVector;
		float Speed = 0.f;
		bool bPlaced = false;
		bool bWalks = false;
		/** Which of OwnStands he takes when he stops, chosen while he walks (his walk is slowed down with it), and how often he stopped. */
		int32 Stand = INDEX_NONE;
		int32 Stops = 0;
		bool bStood = false;
		/** He comes to a place among those who wait at a crossing, or has it. */
		bool bComes = false;
		bool bFeet = false;
		float Ahead[2] = {0.f, 0.f};
		float Height[2] = {0.f, 0.f};
		float Rate = 1.f;
		float Share = 1.f;
		/** Which way he is turned, and how fast he turns (degrees a second, evened out). */
		float Yaw = 0.f;
		float Turns = 0.f;
		/** Each foot from landing to leaving. */
		GTPGait::FPlanted Planted[2];
		/** Those of the few nearest are kept where they landed: he is one of them, and was looked at in this frame. */
		GTPFootHold::FHold Hold[2];
		bool bMayHold = false;
		bool bLooked = false;
		/** How far his body is turned from the way he walks towards the way he goes (degrees). */
		float Lean = 0.f;
		/** Of the way he goes, how much is before him (1) or behind his back (-1), and whether he steps back. */
		float Way = 1.f;
		bool bBack = false;
		/** And his head. */
		GTPGaze::FGaze Gaze;
		/** Far enough for the last level of the pack (GTPPersonCost::CoarsestAt). */
		bool bLastLevel = false;
		/** The player stands against him since the last frame. */
		bool bTouched = false;
		/** The steps he takes when he is hit or run into; the way he faced then, kept until he has both feet on the ground (degrees off his own). */
		GTPStagger::FStagger Steps;
		bool bStepped = false;
		float HeldYaw = 0.f;
		float Kept = 0.f;
		/** What his hands do about it, and for how long still (s). */
		GTPArms::EGesture Hands = GTPArms::EGesture::None;
		float HandsLeft = 0.f;
	};
	/** The player who runs is looked at and let through, and people look round them (-CrowdNotice=0: straight ahead). */
	bool bNotice = true;
	int32 LookedAtPlayer = 0;
	/**
	 * The faces of the few people nearest to the camera blink, look and speak (GTPFaceLife.h; -CrowdFaces=0: none,
	 * -CrowdFacesMost=N: how many at once). Each costs a pose of its own and what City Sample's face rig makes of it.
	 */
	void LiveFaces(float DeltaTime);
	void TellWake(const AGTPPedestrian& Actor, double Game, double Whole, bool bAhead);
	GTPFaceLife::FRules FaceRules;
	TArray<GTPFaceLife::FLife> NearFaces;
	TArray<float> FaceAway;
	TArray<bool> FaceAlive;
	int32 FacesNow = 0;
	int32 MostFaces = 0;
	int32 FacesWoken = 0;
	double SlowestWake = 0.0;
	/** One wakes at a time (CrowdFacesReady=0: all in the frame they are chosen). */
	GTPFaceLife::FTurns FaceTurns;
	TArray<bool> FaceHad;
	/** What their first poses cost (ms), and how many of the frames that made one were under 58 a second. */
	double WakeSum = 0.0;
	double WakeWhole = 0.0;
	double SlowestWhole = 0.0;
	int32 WakesTimed = 0;
	int32 SlowWakes = 0;
	int32 WokenAgo = 99;
	bool bFaceSaid = false;
	/** Of the bodies in turn, how many have made their first pose ahead, and what that cost (ms). */
	int32 FacesPrepared = 0;
	int32 AheadTimed = 0;
	double AheadSum = 0.0;
	double SlowestAhead = 0.0;
	/** Where the lid of the last living face was while open, and how far from there it was seen shut (cm). */
	FVector LidOpen = FVector::ZeroVector;
	int32 LidOf = INDEX_NONE;
	double LidMoved = 0.0;
	void MoveHead(FLegs& Legs, AGTPPedestrian* Actor, const FGTPCrowdWalkerFragment& W, const FVector& Drawn, bool bReads, float DeltaTime);
	TArray<FLegs> NearLegs;
	/** Of each slot, a woman's body. */
	TArray<bool> NearWoman;
	/** 0 a man, 1 a woman, for the next body dressed; INDEX_NONE: drawn. */
	int32 NextSex = INDEX_NONE;
	bool bLastWoman = false;
	/** Of each slot, what its walk needs for its own feet to stay where they land; it stays with the body. */
	TArray<GTPGait::FTrim> NearTrim;
	GTPGait::FFootSpeed WalkFeet[2];
	GTPGait::FFootSpeed RunFeet;
	double SlideSum = 0.0;
	/** The same with its sign: feet too quick for the ground (+) or too slow (-). */
	double SlideAhead = 0.0;
	int32 SlideCount = 0;
	/** How far the ball of a foot slips in the street while it is down, a step (GTPGait::FPlanted). */
	double SlipSum = 0.0;
	double SlipAlong = 0.0;
	double SlipAcross = 0.0;
	double StepSeconds = 0.0;
	int32 StepCount = 0;
	int32 StepsSlipped = 0;
	/** How many people nearest to the player have the foot that is down kept where it landed (CrowdFeetHeld=N, 0: nobody). */
	int32 FeetHeld = 8;
	/** People turned towards the way they really go (CrowdWayLean=0: always along their walkway, moved aside like a crab). */
	bool bWayLean = true;
	/** Who goes backwards steps back (CrowdStepBack=0: the walk played forwards, and who has his hands up slides). */
	bool bStepBack = true;
	/** Hands up by the elbows, worked out over the standing loop (GTPArms; CrowdHandsUp=0: the baked loop, arms straight up). */
	bool bHandsWorked = true;
	/** Is it so? The gestures come with -CrowdLife. */
	bool WorksHandsUp() const { return bHandsWorked && bLife; }
	/** The room people leave the player while he aims a gun and a moment after (cm; CrowdArmedRoom=N, 0: that of everybody). */
	int32 ArmedRoom = 120;
	double ArmedUntil = -1.0;
	/** Since the last line of the log: how long he aimed, the nearest anybody was to him once there was time to step back, for how long how many were too near all the same. */
	double ArmedSince = -1.0;
	double AimedFor = 0.0;
	double NearestToGun = 1.e9;
	double WithinGun = 0.0;
	int32 SteppingBack = 0;
	int32 MostSteppingBack = 0;
	/** Of those held: how many now, how far their feet slip and would have, a step. */
	int32 HeldNow = 0;
	double HeldSlip = 0.0;
	double HeldAlone = 0.0;
	int32 HeldSteps = 0;
	int32 HeldAloneSteps = 0;
	int32 HeldSlipped = 0;
	/** The turn of the bodies who walk (degrees). */
	double LeanSum = 0.0;
	double LeanMost = 0.0;
	int32 LeanCount = 0;
	/** Between where the shoulders of those who walk look and where they go (degrees), for the log. */
	double LookSum = 0.0;
	int32 LookCount = 0;
	int32 LookAstray = 0;
	void ReadShoulders(const AGTPPedestrian& Actor, const FVector& Way);
	/** The loop, the length and the pace of the steps of a near character who stands, walks or runs, at the speed he is drawn at. */
	void MoveLegs(int32 Slot, AGTPPedestrian* Actor, const FGTPCrowdWalkerFragment& W, const FVector& Drawn, float PlayerDistance, float DeltaTime);
	void ReadFeet(FLegs& Legs, GTPGait::FTrim* Trim, AGTPPedestrian& Actor, GTPGait::FFootSpeed& Feet, const TCHAR* What, bool bHolds, float DeltaTime);

	/** Ten times a second: who walks looks ahead, slows down behind the others or walks past them (GTPWalkFlow.h, -CrowdFlow=0). */
	void LetPass(float Seconds);
	bool bFlow = true;
	float SinceFlow = 0.f;
	std::vector<GTPWalkFlow::FPerson> FlowPeople;
	/** Benches, bins and posts are walked round (GTPStreetThings.h, -CrowdThings=0). */
	bool bThings = true;
	FGTPStreetScan StreetScan;
	std::vector<GTPStreetThings::FThing> ThingsNear;
	double NextThingsNear = 0.0;
	int32 GoingRoundThing = 0;
	int32 NoWayPastThing = 0;
	int32 DrawnInThing = 0;
	int32 MostDrawnInThing = 0;
	int32 GivingWay = 0;
	int32 HeldLong = 0;

	/** Five times a second: who begins something, which talks are over (GTPErrand::Decide). */
	void GiveErrands(float Seconds);
	/** People just put in the street are given something to do so many at a time, soon after one another; and lines of sight each time. */
	static constexpr int32 NewAtOnce = 24;
	static constexpr int32 MostLinesForErrands = 12;
	int32 NewLeft = 0;
	int32 LinesForErrands = 0;
	/** A shop window beside a place of the walkway: where to stand and what to look at. */
	bool FindWindow(const GTPWalk::FPoint& From, const GTPWalk::FPoint& Way, float Side, GTPWalk::FPoint& OutSpot, GTPWalk::FPoint& OutFaces) const;
	/** The windows of the photographed fronts (shop_windows.py; without the file, or with -CrowdWindows=0: anywhere before them). */
	void LoadShopWindows(const FString& File);
	std::vector<GTPShopWindows::FWindow> ShopWindows;
	/** What somebody does with his hands now, and whether he has the word. */
	GTPArms::EGesture GestureOf(const FGTPCrowdWalkerFragment& W, bool& bOutSpeaks) const;
	/** The same before one asks whether he still has his phone. */
	GTPArms::EGesture GestureWanted(const FGTPCrowdWalkerFragment& W, bool& bOutSpeaks) const;
	/** The loop of somebody who stands: his own (FLegs::Stand), else now and then another than the common one, when the project has them. */
	UAnimSequenceBase* StillOf(const FGTPCrowdWalkerFragment& W, int32 Stand) const;
	void TellErrands();
	bool bLife = true;
	/** They stop over a step and turn on their feet (GTPWalk::FSettings::bBrake, GTPGait::TurnTo, -CrowdEase=0: at once). */
	bool bEase = true;
	/** They sit on the benches too (GTPSeat.h, -CrowdBenches=0). */
	bool bBenches = true;
	/** Who sits changes the way he sits and looks around him (GTPSeat::FSettling, -CrowdSitLife=0: he sits still). */
	bool bSitLife = true;
	float SinceErrands = 0.f;
	GTPErrand::FSettings Errands;
	GTPErrand::FTally ErrandTally;
	std::vector<GTPErrand::FGroup> Groups;
	std::vector<GTPStreetThings::FThing> StandingPeople;
	GTPWalk::FRng ErrandRng{4242u};
	double SlowestErrands = 0.0;

	/** The traffic at any speed is seen from the crossings, and the drivers are told who is on the road (-CrowdTraffic=0). */
	bool bSeeTraffic = true;
	bool bTellAll = true;
	FGTPCrowdWalkerFragment* WalkerOf(int32 EntityIndex);
	FGTPCrowdLookFragment* LookOf(int32 EntityIndex);

	GTPWalk::FGraph Graph;
	GTPWalk::FSettings Settings;
	FVector PlayerLocation = FVector::ZeroVector;
	float PlayerGroundZ = 0.f;
	bool bRunning = false;
	FVector BaseScale = FVector(1.f);

	UPROPERTY(Transient)
	TObjectPtr<AActor> InstanceActor;

	/** The far meshes: a man and a woman (or the one stand-in) in each wardrobe. See GetInstances. */
	UPROPERTY(Transient)
	TArray<TObjectPtr<UInstancedStaticMeshComponent>> FarInstances;

	bool bFarPeople = false;
	/** CrowdRedraw=1: the far meshes are made again whole for the renderer at each frame, as before; 0: only what changed is sent. */
	bool bFarRedraw = false;
	/** CrowdFarSend=0: everybody is sent at each frame, seen or not, as before. */
	GTPFarPeople::FSending FarSending;
	/** CrowdFarPlain=0: far bodies and their hair are in the distance fields and the scene of the bounced light, as before. */
	bool bFarPlain = true;
	/** Leaves a far mesh out of these; before it is registered. */
	void MakeFarPlain(UInstancedStaticMeshComponent* Made) const;
	int64 FarBodiesSent = 0;
	int64 FarHairSent = 0;
	int64 FarPeopleAsked = 0;
	int32 FarFrames = 0;
	int32 FarWalkingNow = 0;
	int32 FarStandingNow = 0;
	int32 FarChanges = 0;
	int32 FarHairNow = 0;

	FMassArchetypeHandle Archetype;
	TArray<FMassEntityHandle> Entities;

	UPROPERTY(Transient)
	TArray<TObjectPtr<AGTPPedestrian>> NearActors;

	/** Entity index served by each near actor (INDEX_NONE = free). */
	TArray<int32> NearEntity;
	/** The room each near character keeps (GTPBodySpace.h), slot for slot, and when a wall is next looked for beside him. */
	std::vector<GTPBodySpace::FBody> NearSpace;
	std::vector<double> NearWallLook;
	/** Hidden this frame: the camera is inside him. */
	std::vector<bool> NearAtCamera;
	bool bBodySpace = true;
	int32 PairsInOneAnother = 0;
	int32 PairsWithoutSpace = 0;
	int32 MostPairsInOneAnother = 0;
	/** Who walks looks two seconds ahead and steps aside in time (GTPSidestep.h; CrowdAvoid=0: when he is there), and turns his shoulders to pass (CrowdShoulders=0: not). */
	bool bAvoid = true;
	bool bShoulders = true;
	/** Pairs drawn under 40 cm within 25 m of the player since the last line, the nearest two came, who is held up, and what it takes (ms). */
	int32 PairsNearPlayer = 0;
	/** Full characters seen in the last frame, those who cast their whole shadow, and those drawn at the last level. */
	int32 ShadowSeen = 0;
	int32 ShadowWhole = 0;
	int32 AtLastLevel = 0;
	double NearestPair = 1.e9;
	int32 HeldUpNow = 0;
	int32 MostHeldUp = 0;
	double MostShoulders = 0.0;
	double SpaceSum = 0.0;
	double SpaceMost = 0.0;
	int32 SpaceCount = 0;
	int32 PutOutOfWalls = 0;
	int32 HiddenAtCamera = 0;
	/** Puts the near characters clear of one another, of the player and of the walls (-CrowdSpace=0: as the graph has them). */
	void KeepApart(float DeltaTime);
	/** Is there the wall of a building within reach of this person, on the side of the facades? */
	void LookForWall(const FGTPCrowdWalkerFragment& W, GTPBodySpace::FBody& Body) const;

	UPROPERTY(Transient)
	TObjectPtr<UAnimSequenceBase> Walk;
	/** Another way of walking for one body in two, and other ways of standing (-CrowdMoves=0, or not in the project: none). */
	UPROPERTY(Transient)
	TObjectPtr<UAnimSequenceBase> OtherWalk;
	/** City Sample's own walks, one entry for each of GTPBodyKinds::Walks, null when the project has it not (-CrowdOwnWalks=0: none). */
	UPROPERTY(Transient)
	TArray<TObjectPtr<UAnimSequenceBase>> OwnWalks;
	TArray<GTPGait::FFootSpeed> OwnWalkFeet;
	/** The same for its ways to stand, one entry for each of GTPBodyKinds::Stands (CrowdOwnStands=0: none). */
	UPROPERTY(Transient)
	TArray<TObjectPtr<UAnimSequenceBase>> OwnStands;
	bool StandThere[GTPBodyKinds::NumStands] = {};
	/** Who waits crosses his arms, clasps his hands before or behind him; nobody as his neighbour does. */
	bool bOwnStands = true;
	/** How he stands this time (FLegs::Stand), other than who stands near him. */
	int32 PickStand(int32 Slot, const FGTPCrowdWalkerFragment& W) const;
	void SayStands();
	/** The meshes of what people carry (GTPCarriedThings.h), kept here. */
	UPROPERTY(Transient)
	TArray<TObjectPtr<UObject>> CarriedMeshes;
	/** Has he a backpack? */
	static bool HasPack(const FGTPCrowdWalkerFragment& W);
	/** Of each slot, his walk among them; INDEX_NONE: one of the two of everybody. */
	TArray<int32> NearOwnWalk;
	UPROPERTY(Transient)
	TArray<TObjectPtr<UAnimSequenceBase>> Stills;
	UPROPERTY(Transient)
	TObjectPtr<UAnimSequenceBase> Idle;
	UPROPERTY(Transient)
	TObjectPtr<UAnimSequenceBase> Run;
	UPROPERTY(Transient)
	TObjectPtr<UAnimSequenceBase> HandsUp;
	UPROPERTY(Transient)
	TObjectPtr<UAnimSequenceBase> FearRun;
	UPROPERTY(Transient)
	TObjectPtr<UAnimSequenceBase> Cower;

	GTPWalk::FRng ReactionRng{777u};
	bool bAssembled = false;
	TSet<FString> SaidPlayed;
	/** Bodies taken back from a person since the start, and what was reset with them (logged every 10 s). */
	int32 BodiesReleased = 0;
	int32 HandsUpReset = 0;
	int32 FearReset = 0;
	int32 DeadReset = 0;
	double LastReleaseLog = 0.0;
	/** People whose body's fear said "held up" while their walker did not stand: put back standing (logged with the above). */
	int32 HeldPutBack = 0;
	struct FPoseToSay
	{
		TWeakObjectPtr<const AGTPPedestrian> Actor;
		FString What;
		double When = 0.0;
	};
	TArray<FPoseToSay> PoseToSay;
	TArray<uint8> PanicSpread;
	float NextPanicSpread = 0.f;
	/** The crossings of the graph, what the cars are to each (by edge, GetCrossingCars) and the cars last looked at. */
	TArray<int32> CrossingEdges;
	TArray<uint8> CrossingCars;
	TArray<FGTPMassTrafficCar> CarsSeen;
	/** Those that stand at a red light, which let people go. */
	TArray<FGTPMassTrafficCar> CarsHeld;
	/** The road sides, after the edges in CrossingEdges and CrossingCars. */
	GTPRoadSide::FPlaces RoadSides;
	GTPRoadSide::FRoom RoadSideRoom;
	const GTPWalk::FEdge& RoadAt(int32 Road) const;
	/** The light of each road crossed, found once the traffic is there, and what it says now (CrowdGreenMan=0: nobody looks at it). */
	void FindLights(const UWorld& World);
	void LookAtLight(int32 Road, const FVector& Mid, double Now);
	bool bGreenMan = true;
	bool bLightsFound = false;
	TWeakObjectPtr<const AGTPTrafficNetwork> LightsOf;
	GTPCrossingLight::FRules LightRules;
	TArray<GTPCrossingLight::FSignal> RoadSignals;
	TArray<GTPCrossingLight::FNow> RoadLights;
	TArray<double> GreenSince;
	TArray<float> RoadLengths;
	int32 LitAround = 0;
	int32 GreenAround = 0;
	int32 WentAtGreen = 0;
	int32 WentAtEmpty = 0;
	int32 WentLate = 0;
	int32 AtSidesNow = 0;
	int32 MostAtSides = 0;
	double SlowestLights = 0.0;
	bool bCrossingWait = true;
	/** Where those who wait for a crossing stand (GTPWalk::FWaitRoom). */
	GTPWalk::FWaitRoom WaitRoom;
	bool bWaitRoom = false;
	bool bCarsToSee = false;
	float NextCarLook = 0.f;
	/** Now (from the move processor) and since the start, logged every 10 s. */
	int32 WaitingAtKerb = 0;
	int32 OnCrossing = 0;
	float LongestWaitNow = 0.f;
	int32 MostWaitingAtKerb = 0;
	float LongestWaitEver = 0.f;
	int32 GaveUpWaiting = 0;
	int32 CrossingsWithCarNear = 0;
	int32 CrossingsWithCarDangerous = 0;
	int32 CrossingsLookedAt = 0;
	double LastCrossingLog = 0.0;
	/** Cars that come fast (LookAtCars), and what people do about them, now and since the start. */
	TArray<GTPWalk::FFastCar> FastCars;
	double FastCarsTime = 0.0;
	bool bDodgeCars = true;
	bool bPlayerCarFast = false;
	int32 InWayNow = 0;
	int32 MostInWay = 0;
	int32 LeaptAside = 0;
	int32 RanOffAlong = 0;
	int32 RunnersAtKerbNow = 0;
	int32 MostRunnersAtKerb = 0;
	/** Cars to walk round (LookAtCars), and what people do about them, now and since the start. */
	TArray<GTPWalk::FCarBox> StandingCars;
	bool bCarComes = false;
	bool bAvoidCars = true;
	/** Nobody is drawn within a standing car, nor steps into one sideways (-CrowdCarBody=0: as before). */
	bool bCarBody = true;
	/** The car the player drives among StandingCars; INDEX_NONE on foot or at speed. */
	int32 PlayerCarBox = INDEX_NONE;
	int32 DrawnInCar = 0;
	int32 MostDrawnInCar = 0;
	int32 HeldOutOfCar = 0;
	/** The driving lanes: nobody stops there (CrowdOffRoad), and round a car people stay on them (CrowdRoundCars). */
	void LoadRoadway(const FString& MapName, bool bFindSides);
	GTPRoadway::FLanes Roadway;
	bool bOffRoad = true;
	/** Nobody stops for an errand nearer than this to the player and the camera (cm, CrowdPlayerRoom; 0: anywhere). */
	int32 PlayerRoom = 350;
	/** Nobody waits between two lanes less than this apart (cm, CrowdMidRoad; 0: wherever his walkway ends). */
	int32 MidRoadGap = 400;
	bool bRoundCars = true;
	GTPRoundCar::FTally RoundTally;
	int32 RoundNow = 0;
	double SlowestRounds = 0.0;
	int32 MostHeldOutOfCar = 0;
	int32 GoingRoundCar = 0;
	int32 StandingAtCar = 0;
	int32 InsideCar = 0;
	int32 MostInsideCar = 0;
	int32 TurnedBackAtCar = 0;
	int32 SteppedOutOfWay = 0;
	int32 GroundRefusals = 0;
	int32 HighNow = 0;
	int32 MostHigh = 0;
	float HighestNow = 0.f;
	float HighestEver = 0.f;
	int32 UnderSomething = 0;
	/** The height of the ground along the walkways people are on (GTPWalkGround.h), by edge; worked out a little every frame. */
	struct FWalkHeight
	{
		GTPWalkGround::FProfile Profile;
		/** How far the player was: the town may not have been there. */
		float MadeFrom = 0.f;
		double NextTry = 0.0;
		int32 Tries = 0;
		bool bAsked = false;
		bool bWhole = false;
	};
	float DistanceToWalkway(int32 Edge) const;
	void AskWalkway(int32 Edge);
	void LookAlongWalkways(double Seconds);
	void LookAtWalkway(int32 Edge, float Along);
	void EndWalkway(int32 Edge);
	bool bWalkGround = true;
	std::vector<FWalkHeight> WalkHeights;
	std::vector<int32> AskedWalkways;
	std::vector<GTPWalkGround::FSample> WalkLooks;
	int32 LookingAlong = INDEX_NONE;
	float LookingFrom = 0.f;
	int32 WalkwaysKnown = 0;
	int32 WalkwaysFailed = 0;
	int32 HeldAtHeight = 0;
	int32 PlacedUnknown = 0;
	float HeldMost = 0.f;
	FVector HeldMostPlace = FVector::ZeroVector;
	double MostWalkGround = 0.0;
	bool bFirmGround = true;
	int32 PlacedRaised = 0;
	mutable int32 HolesPassed = 0;
	mutable int32 BroughtUp = 0;
	mutable FVector LastBroughtUp = FVector::ZeroVector;
	double NextStanders = 0.0;
	int32 LowerNow = 0;
	int32 MostLower = 0;
	float LowerMost = 0.f;
	FVector LowestPlace = FVector::ZeroVector;
	int32 WithoutBodyNow = 0;
	int32 MostWithoutBody = 0;
	int32 NotDrawnNow = 0;
	int32 MostNotDrawn = 0;
	/** Hair found in the project, by sex (0 male, 1 female): baked scalp textures and meshes, by style name. */
	struct FHairStyle
	{
		FString Style;
		/** Hair_<size>_<style>: the name of the groom, as the bindings spell it. */
		FString GroomName;
		FSoftObjectPath Baked;
		FSoftObjectPath Mesh;
		FSoftObjectPath Groom;
		bool bMeshIsSkinned = false;
		bool bHasCards = false;
	};
	TArray<FHairStyle> HairStyles[2];
	/** Groom bindings found, by asset name (GB_<face mesh>_<groom>), and the baked eyebrows. */
	TMap<FString, FSoftObjectPath> HairBindings;
	TArray<FSoftObjectPath> EyebrowTextures;
	bool bGrooms = true;
	int32 HairGrooms = 0;
	int32 GroomsShown = 0;
	int32 MostGroomsShown = 0;
	/** The share of their usual distances grooms and full poses have now (NearWholeCare), and the least of it. */
	float Care = 1.f;
	float LeastCare = 1.f;
	/** How often each near body is posed this frame, in the order of NearActors; and the count, for the log. */
	void SharePoses(float DeltaTime);
	GTPPoseShare::FSettings PoseRules;
	GTPPoseShare::FShare PoseShare;
	std::vector<GTPPoseShare::FPerson> NearPoses;
	/** Lighter levels as soon as the difference is under a pixel (GTPPersonCost.h). -CrowdLevels=<pixels>, 0: by the engine's own sizes. */
	bool bLevels = true;
	GTPPersonCost::FSettings CostRules;
	/** One centimetre at one metre on this screen, with this field of view (pixels). */
	float PixelsAtMetre = 11.85f;
	/** What the full characters drawn now have the graphics card do (AGTPPedestrian::GetDrawnCost), all together. */
	struct FCardCost
	{
		int32 People = 0;
		int32 Vertices = 0;
		int32 Triangles = 0;
		int32 Draws = 0;
		int32 ShadowTriangles = 0;
		int32 ShadowDraws = 0;
		int32 Grooms = 0;
		/** People by the level of their body, 3 and coarser together. */
		int32 ByLevel[4] = {0, 0, 0, 0};
	};
	FCardCost CountCard() const;
	/** Bodies posed anew in the last image. */
	float PosesNow = 0.f;
	double PosesSum = 0.0;
	int32 PosesFrames = 0;
	int32 SlowFrames = 0;
	float MostPoses = 0.f;
	int32 GroomsNotMade = 0;
	int32 BrowsPainted = 0;
	int32 WithoutShoesWomen = 0;
	bool bHair = true;
	bool bHairLooked = false;
	/** All the heads of the pack are dealt in turn (-CrowdHeads=0: one of the first three of each sex, drawn). */
	bool bHeads = true;
	/** Somebody who comes near keeps the height and the width he had from afar (-CrowdSameSize=0: those of the body). */
	bool bSameSize = true;
	/** Strong and thin people, where the project has their bodies and clothes (-CrowdBuilds=0: everybody has the same body). */
	bool bBuilds = true;
	/** Garments and bodies of the pack in the project, by name (f_tal_ovw_jeans), as the registry gives them. */
	TSet<FString> PackMeshes;
	bool bBuildThere[2][GTPBodyKinds::NumBuilds] = {{true, false, false}, {true, false, false}};
	void FindBuilds();
	/** Of each slot, the build of the body; and for the next body dressed. */
	TArray<GTPBodyKinds::EBuild> NearBuild;
	GTPBodyKinds::EBuild NextBuild = GTPBodyKinds::EBuild::Normal;
	int32 BodiesGiven = 0;
	int32 BodiesOfAnotherBuild = 0;
	bool bHeadsLooked = false;
	TArray<int32> HeadsInProject[2];
	TArray<int32> Heads[2];
	int32 HeadsDealt[2] = {0, 0};
	bool bHairOffLamps = false;
	int32 Dressed = 0;
	int32 HairPainted = 0;
	int32 HairMeshes = 0;
	int32 LeftBald = 0;
	/** Whose hands were not in the tone of their face, and whose face reads no tone (GTPSkinMatch.h). */
	int32 SkinsMatched = 0;
	int32 SkinsUnknown = 0;
	int32 NoHeadMaterial = 0;
	int32 WithoutTop = 0;
	int32 WithoutBottom = 0;
	int32 WithoutShoes = 0;
	int32 WithoutFace = 0;
	TSet<FString> HairSaid;
	FDelegateHandle LoudHandle;
	TMap<const AActor*, double> LastLoudBySource;
	double LastLoudLog = -10.0;
};
