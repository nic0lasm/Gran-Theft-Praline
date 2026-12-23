#pragma once

#include "CoreMinimal.h"
#include "Containers/Ticker.h"
#include "InputCoreTypes.h"
#include "Subsystems/GameInstanceSubsystem.h"
#include "GTPFeelTest.generated.h"

class ACharacter;
class AGTPPlayerController;
class AGTPVehicle;

/**
 * -FeelTest: presses the player's own keys, on foot then at the wheel, and writes in the log what the game made of them:
 * seconds to a run, to a stop, to turn round; the weapon wheel tapped, held and by its keys; 0-50 km/h, braking, a key held into a corner at 50, 80 and 100 km/h, a
 * slalom, a handbrake turn; and, on foot, how long he takes to get out from between four standing cars, then with a traffic car
 * and its driver among them. One line each, "feel: ...", then "feel: done". The numbers aimed at are in
 * docs/gameplay/feel.md; the same run on the build before and on the build after says what a change did.
 *
 * Command line (with -SkipTitle -TestVehicle): -FeelTest, -FeelTestQuit to close the game at the end. The keys go through
 * the controller as a player's do, so the bindings are tested too. All of it happens on a bare flat floor made 200 m
 * above the city, with the friction of its streets: in a street the player ran into the parked car and the car into a
 * wall within the second, and the numbers were those of the wall (first runs, 2026-12-23). Each run of the car starts
 * from the same place, at the speed of the run. Close the game after it: the car is left up there.
 */
UCLASS()
class GRANTHEFTPRALINE_API UGTPFeelTest : public UGameInstanceSubsystem
{
	GENERATED_BODY()

public:
	virtual void Initialize(FSubsystemCollectionBase& Collection) override;
	virtual void Deinitialize() override;

private:
	enum class EStep : uint8
	{
		Wait,
		FootSettle,
		FootRun,
		FootStop,
		FootAgain,
		FootTurn,
		FootRest,
		FootSprint,
		WheelTap,
		WheelHold,
		WheelKey,
		WheelAway,
		WheelFrench,
		WallWalk,
		WallStop,
		WallPen,
		WallThrough,
		ShutPlace,
		ShutHold,
		ShutPush,
		GetIn,
		Place,
		Settle,
		Launch,
		Brake,
		Hold,
		Release,
		Slalom,
		Handbrake,
		Recover,
		Done
	};
	enum class ERun : uint8 { Launch, Corner50, Power50, Corner80, Corner100, Slalom80, Handbrake50, Count };

	bool Tick(float DeltaTime);
	void Go(EStep Next);
	void Press(const FKey& Key, bool bDown);
	void ReleaseAll();
	/** The floor, over At. */
	void MakeFloor(const FVector& At);
	/** The throttle held or let go to stay at this speed. */
	void Cruise(float Kmh, float WantedKmh);
	void StepFoot(ACharacter& Character);
	void StepCar(AGTPVehicle& Car);
	void NextRun();
	/**
	 * Four standing cars round Middle, each across the end of the next: a hole hardly wider than the player. InFront,
	 * when given, is the one he pushes against, its nose to him.
	 */
	void BoxIn(const ACharacter& Character, const FVector& Middle, AGTPVehicle* InFront);
	/** The nearest traffic car with a driver at the wheel, where it was noted down to be given back; null without. */
	AGTPVehicle* Borrow();
	/** The borrowed car's driver keeps his foot on the brake. */
	void HoldBorrowed();
	/** The four cars taken away, the borrowed one put back on its lane. */
	void ClearBox();
	/** Walls of ten centimetres that never move: four round him (bPen), else one across his way, AheadCm in front of him. */
	void MakeWalls(const ACharacter& Character, bool bPen, float AheadCm);
	/** Down again, beside his car. */
	void BackHome(ACharacter& Character);
	AGTPPlayerController* GetController() const;

	FTSTicker::FDelegateHandle Handle;
	EStep Step = EStep::Wait;
	ERun Run = ERun::Launch;
	double StepStart = 0.0;
	double LastTime = -1.0;
	TArray<FKey> Down;
	FKey Forward, Back, Left, Right;

	// Samples of the step: time since its start and the value measured.
	TArray<TPair<float, float>> Samples;
	FVector From = FVector::ZeroVector;
	FVector Way = FVector::ZeroVector;
	/** Middle of the top of the floor; where the player stood before he was put there. */
	FVector Floor = FVector::ZeroVector;
	FVector Home = FVector::ZeroVector;
	float TopSpeed = 0.f;
	float LeastUp = 1.f;
	float MostSlip = 0.f;
	float HealthBefore = 0.f;
	float YawBefore = 0.f;
	float Turned = 0.f;
	float RateHeld = 0.f;
	bool bAsked = false;
	/** The weapon wheel is timed in real seconds: it slows the game. */
	double RealStart = 0.0;
	double OpenAfter = -1.0;
	int32 FrenchKey = 0;
	FString FrenchLine;
	float SlowedTo = 1.f;
	/** "Weapon.Pistol9", or "fists" with no gun out. */
	FString InHand(const ACharacter& Character) const;
	TWeakObjectPtr<AGTPVehicle> Wanted;
	TArray<TWeakObjectPtr<AGTPVehicle>> Walls;
	/** Middle of the hole; the traffic car in it, where it stood, and where it was taken from. */
	FVector Hole = FVector::ZeroVector;
	TWeakObjectPtr<AGTPVehicle> Borrowed;
	FVector BorrowedFrom = FVector::ZeroVector;
	FVector LentGround = FVector::ZeroVector;
	float LentYaw = 0.f;
	int32 LentLane = INDEX_NONE;
	int32 LentPoint = 0;
	int32 OpenedBefore = 0;
	TWeakObjectPtr<AActor> WallHolder;
	int32 PutBackBefore = 0;
};
