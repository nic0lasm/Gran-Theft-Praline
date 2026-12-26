#pragma once

#include "CoreMinimal.h"
#include "GTPCrowd.h"
#include "GTPFleeScene.h"
#include "Subsystems/WorldSubsystem.h"
#include "GTPFleeTest.generated.h"

class ACharacter;
class APlayerController;

/**
 * The same flight again and again, to tell what the crowd costs: -FleeTest, with -Pedestrians=mass
 * (docs/gameplay/pedestrians-mass.md). The hero runs alone along a straight piece of rue de la Republique, always the
 * same, and 28 passers-by, always the same ones at the same places around him, run with him from the same moment for
 * eight seconds. Then all is put back as it was and played again: once for nothing, then five times counted, 40 s in
 * all. The other people are kept away, their draws begin again at the same numbers, the keys do nothing, no police.
 * A line a flight, then "FleeTest: done: ..." or "FleeTest: VOID (why)". -FleeTestQuit leaves the game after it,
 * -FleeTestAfter=<seconds> (12) says when it starts, -FleeTestAt=<x>,<y> (cm) where the street is looked for.
 */
UCLASS()
class GTPMASS_API UGTPFleeTestSubsystem : public UTickableWorldSubsystem
{
	GENERATED_BODY()

public:
	virtual bool ShouldCreateSubsystem(UObject* Outer) const override;
	virtual void Tick(float DeltaTime) override;
	virtual TStatId GetStatId() const override;

private:
	enum class EStage : uint8
	{
		Waits,
		Arrives, // he is taken there, the street appears
		Stands,  // all are put back at their places, and stay there
		Flees,
		Leaves, // -FleeTestQuit: the engine ends its CSV profile first
		Done
	};

	/** The first street of the scene with nothing in the way; false: none. */
	bool ChooseRun(const UGTPCrowdSubsystem& Crowd, const ACharacter& Hero);
	/** How far he can run there before something stands in the way (cm). */
	float ClearFor(const UGTPCrowdSubsystem& Crowd, const ACharacter& Hero, const GTPFleeScene::FRun& Run, float Beside) const;
	/** The crowd as the scene wants it: made the first time, then given back as it was made. */
	void PlaceCrowd(UGTPCrowdSubsystem& Crowd);
	/** Those of the scene stand and look where he runs. */
	void Hold(UGTPCrowdSubsystem& Crowd) const;
	void Frighten(UGTPCrowdSubsystem& Crowd) const;
	void PlaceHero(APlayerController& PC, ACharacter& Hero) const;
	void RunOn(APlayerController& PC, ACharacter& Hero);
	/** People of the scene who run, within 30 m of him. */
	int32 CountRunners(UGTPCrowdSubsystem& Crowd, const FVector& Hero) const;
	void Go(EStage Next);
	void EndFlight();
	void Tell(const UGTPCrowdSubsystem& Crowd);
	void Finish(APlayerController* PC, UGTPCrowdSubsystem* Crowd);
	void Leave();
	/** What the machine and the game have worked until now; zeros where the system does not say. */
	static GTPFleeScene::FWork WorkSoFar();
	/** The same work once a flight, while all stand. */
	void TimeSameWork();

	GTPFleeScene::FSettings Scene;
	GTPFleeScene::FRun Run;
	/** His way, beside the middle of the walkway when something stands there (cm). */
	float RunBeside = 0.f;
	float RunGroundZ = 0.f;

	EStage Stage = EStage::Waits;
	double StageStart = 0.0;
	/** Flights ended, the first counts for nothing. */
	int32 Flights = 0;
	int32 Wanted = 5;
	bool bAsked = false;

	/** The crowd as it was put: those of the scene first, the others after them. */
	TArray<FGTPCrowdWalkerFragment> Kept;
	int32 Actors = 0;

	std::vector<GTPFleeScene::FImage> Images;
	/** What the people had the card do, read now and then in the images counted. */
	double CardVertices = 0.0;
	double CardDraws = 0.0;
	double CardShadowTriangles = 0.0;
	double CardShadowDraws = 0.0;
	double CardGrooms = 0.0;
	double CardLevels[4] = {0.0, 0.0, 0.0, 0.0};
	int32 CardReadings = 0;
	TArray<int32> FlightStarts;
	/** How far he ran in each flight (cm). */
	TArray<float> Ran;
	double LastImage = 0.0;
	/** How busy the machine is with anything else, or it is the machine that is measured. */
	GTPFleeScene::FWork WorkAtStart;
	/** Shares of the flights counted (%), and what the same work took before each (ms). */
	std::vector<float> OthersShares;
	std::vector<float> SameWorkMs;
	std::vector<uint32> SameWorkTable;
	uint32 SameWorkSaid = 0;
	bool bSameWorkDone = false;
	double LeaveStart = 0.0;
	double CaptureEnd = 0.0;

	TWeakObjectPtr<ACharacter> Listens;
	bool bHeldStreet = false;
	bool bPassedBy = false;
};
