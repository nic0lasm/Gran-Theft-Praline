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
 * seconds to a run, to a stop, to turn round; 0-50 km/h, braking, a key held into a corner at 50, 80 and 100 km/h, a
 * slalom, a handbrake turn. One line each, "feel: ...", then "feel: done". The numbers aimed at are in
 * docs/gameplay/feel.md; the same run on the build before and on the build after says what a change did.
 *
 * Command line (with -SkipTitle -TestVehicle): -FeelTest, -FeelTestQuit to close the game at the end. The keys go through
 * the controller as a player's do, so the bindings are tested too. The car is put on the longest clear straight of the
 * map before each run, at the speed of the run.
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
		FootRun,
		FootStop,
		FootAgain,
		FootTurn,
		FootRest,
		FootSprint,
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
	enum class ERun : uint8 { Launch, Corner50, Corner80, Corner100, Slalom80, Handbrake50, Count };

	bool Tick(float DeltaTime);
	void Go(EStep Next);
	void Press(const FKey& Key, bool bDown);
	void ReleaseAll();
	void StepFoot(ACharacter& Character);
	void StepCar(AGTPVehicle& Car);
	void NextRun();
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
	float TopSpeed = 0.f;
	float LeastUp = 1.f;
	float MostSlip = 0.f;
	float HealthBefore = 0.f;
	float YawBefore = 0.f;
	float Turned = 0.f;
	float RateHeld = 0.f;
	bool bAsked = false;
	TWeakObjectPtr<AGTPVehicle> Wanted;
};
