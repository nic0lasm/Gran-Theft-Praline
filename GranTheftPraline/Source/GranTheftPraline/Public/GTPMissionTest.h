#pragma once

#include "CoreMinimal.h"
#include "Containers/Ticker.h"
#include "GTPTraffic.h"
#include "GTPWalkLogic.h"
#include "InputCoreTypes.h"
#include "Subsystems/GameInstanceSubsystem.h"
#include "GTPMissionTest.generated.h"

class ACharacter;
class AGTPPlayerController;
class AGTPVehicle;
class UGTPMissionSubsystem;

/**
 * -MissionTest: plays every activity the game offers (GTPMissionSubsystem.h) to its end, several times over, as somebody
 * would: on foot along the pavements to the yellow mark, the key that starts it, then what the screen asks, on foot or at
 * the wheel along the traffic lanes. Then one is started and given up with the keys, and one is cut short by a death.
 *
 * One line a play in the log, "mission test: <id> 2/3 done in 64 s, paid 120 euros" or "... FAILED: why", one line an
 * activity, "mission test: <id> 3/3 done", and "mission test: over, 12/12 plays done, give up ok, death ok" at the end.
 *
 * A mission that is taken up again at a checkpoint (the story) is played three ways, a round each: straight through; with a
 * death in the chase, then Enter on the card; with an arrest, the car stopped until the police have him, then Enter again. Near the hideout the police are put after him
 * again when they had lost him, so that each round shows the hideout with them there. With the police after him he does not
 * stay in a queue: he passes it where a car's width is free beside it, a lane or a pavement with nobody on it.
 * In the second round he also passes every line said to him with the key. -MissionTestTrips=0: straight through each time.
 * -MissionTestKmh=<n> (45): how fast he drives, 25 for somebody slow.
 *
 * Command line (with -SkipTitle): -MissionTest, -MissionTestRuns=<n> (3), -MissionTestOnly=<id>, -MissionTestQuit to close
 * the game at the end. The first round walks from start to start, so that every start is seen to be reached on foot; the
 * next ones are put back where the first one stood. The level of the police is dropped between two plays: each one stands
 * for itself. A traffic car that stands in front of the test's for more than 8 s is taken off the road, and said so.
 */
UCLASS()
class GRANTHEFTPRALINE_API UGTPMissionTest : public UGameInstanceSubsystem
{
	GENERATED_BODY()

public:
	virtual void Initialize(FSubsystemCollectionBase& Collection) override;
	virtual void Deinitialize() override;

private:
	enum class EPhase : uint8
	{
		Wait,
		Leave,
		ToStart,
		Begin,
		Play,
		GiveUp,
		Die,
		Card,
		WalkOff,
		Done
	};
	enum class EWalk : uint8 { Going, There, Stuck };
	/** What this play is for: the end of the activity, the keys that give it up, a death in the middle of it. */
	enum class EAim : uint8 { Finish, GiveUp, Death };

	bool Tick(float DeltaTime);
	void Go(EPhase Next);
	/** A key pressed now, let go a tenth of a second later. */
	void TapKey(const FKey& Key);
	void LetKeyGo();
	double Since() const;
	/** The next play, or the end. */
	void NextPlay();
	/** The play is over: noted, said, and on to the next one. */
	void Finish(bool bOk, const FString& Why);
	void Over();
	void StepPlay(UGTPMissionSubsystem& Missions, APawn& Pawn);
	/** Death or arrest in the chase of this round. True: this frame is taken by it. */
	bool StepTrip(UGTPMissionSubsystem& Missions, APawn& Pawn);
	/** Lost as intended: the card, answered with the key that tries again once he is on his feet. */
	void StepRetry(APawn& Pawn);
	/** Arrested, and not yet put at the station. */
	bool IsBeingTaken();
	/** Slows down for a stop at Goal. True once he is to stand still. */
	bool StopsAt(AGTPVehicle& Car, const FVector& Goal, float RadiusCm);
	/** One frame of a walk to Goal: along the walkways, round what stands in the way. */
	EWalk WalkTo(ACharacter& Character, const FVector& Goal, float RadiusCm);
	/** The first free way of 80 cm from Towards round; what stands straight ahead is kept in WalkBlocker. */
	FVector FreeWay(const ACharacter& Character, const FVector& Towards);
	/** The police after him and a queue before him: the side of it that is free, for a car's width (cm to the right of his lane). False: none. */
	bool FindWayPast(const AGTPVehicle& Car, float& OutAside) const;
	/** Metres free beside where he stands, To to the right (cm), the way the car faces. */
	float FreeBeside(const AGTPVehicle& Car, float To) const;
	/** One frame at the wheel towards Goal, along the traffic lanes. */
	void DriveTo(AGTPVehicle& Car, const FVector& Goal);
	void Pedals(AGTPVehicle& Car, float Throttle, float Brake, float Steering, bool bReverse) const;
	/** The car given back to the player's own pedals. */
	void LeaveCar(AGTPVehicle& Car);
	/** He stands behind Other, a car of the traffic: true while a player would wait there for the queue to move (LongestInQueue). */
	bool WaitsInQueue(const AGTPVehicle& Other) const;
	/** His time in a queue ends: counted. Seconds he stood there. */
	double LeaveQueue();
	AGTPPlayerController* GetController() const;

	FTSTicker::FDelegateHandle Handle;
	EPhase Phase = EPhase::Wait;
	EAim Aim = EAim::Finish;
	double PhaseStart = 0.0;
	double LastTime = -1.0;
	double PlayStart = 0.0;
	double NextKey = 0.0;
	FKey KeyDown;
	double KeyUpAt = 0.0;
	int32 KeyTries = 0;
	int32 Rounds = 3;
	int32 Round = 0;
	int32 Turn = -1;
	bool bQuit = false;
	bool bGiveUpOk = false;
	bool bDeathOk = false;
	/** Highest the dead player's pelvis was over the street, once down (cm); -1: not seen. */
	float LyingCm = -1.f;
	FString Only;
	TArray<FName> Ids;
	TMap<FName, int32> Wins;
	/** Where he stood when each one started. */
	TMap<FName, FVector> StartSpots;
	int32 MoneyBefore = 0;
	FVector WalkedFrom = FVector::ZeroVector;

	GTPWalk::FGraph Walkways;
	bool bWalkwaysRead = false;
	TArray<FVector> Way;
	int32 WayPoint = 0;
	FVector WayGoal = FVector::ZeroVector;
	FVector RoundWay = FVector::ZeroVector;
	double RoundUntil = 0.0;
	double NextWalkLook = 0.0;
	FVector LookedFrom = FVector::ZeroVector;
	/** Tries to get round since he last came three metres nearer the end of the way. */
	int32 WalkTries = 0;
	float LeastLeft = 0.f;
	FString WalkBlocker;

	FGTPLaneFollower Follower;
	double AtWheelSince = 0.0;
	double SlowSince = 0.0;
	double BackUntil = 0.0;
	float BackSteer = 1.f;
	double NextJoin = 0.0;
	float JoinYaw = 0.f;
	int32 HeldUps = 0;
	double NextSaid = 0.0;
	/** Seconds he stays behind a car that does not move before it is taken off the road; with a clock that presses, 4. */
	float LongestInQueue = 45.f;
	/** How fast he drives, and how fast at most right now (before a stop). */
	float DriveKmh = 45.f;
	float CapKmh = 1000.f;
	/** What goes wrong in this round of a mission with checkpoints. */
	enum class ETrip : uint8 { None, Asked, Lost, Over };
	ETrip Trip = ETrip::None;
	bool bTrips = true;
	double TripSince = 0.0;
	/** Seconds of this play from the chase that went wrong as intended to the new try. */
	double LostOnPurpose = 0.0;
	/** The police were seen to, near the hideout of this play. */
	bool bChasedIn = false;
	double LostAt = 0.0;
	double TakenUntil = 0.0;
	double HeardSince = 0.0;
	/** Passing a queue with the police after him (-MissionTestPass=0: he stays in it): how far aside, until when, and how often. */
	bool bPasses = true;
	float Aside = 0.f;
	double PassSince = 0.0;
	double NextPass = 0.0;
	FVector PassFrom = FVector::ZeroVector;
	FVector PassRight = FVector::RightVector;
	int32 PassesTried = 0;
	int32 PassesDone = 0;
	double NextSkip = 0.0;
	/** Seconds the clock of the activity leaves him; negative: no clock runs. */
	float ClockLeft = -1.f;
	/** Cars taken off the road so that he gets on, by what stopped the first car of their queue, and with the clock running. */
	TMap<FString, int32> Taken;
	int32 TakenOnClock = 0;
	/** Queues he waited out, and the longest time he stood in one (s). */
	int32 QueuesWaited = 0;
	double LongestStood = 0.0;
	/** Since when he stands behind a car of the traffic; 0: he does not. */
	double QueueSince = 0.0;
};
