#pragma once

#include "CoreMinimal.h"
#include "GTPFallNet.h"
#include "Subsystems/WorldSubsystem.h"
#include "GTPFallGuard.generated.h"

class ACharacter;
class AGTPVehicle;
class APawn;
class APlayerController;
struct FHitResult;

/**
 * Nobody falls out of the city for good. The last safe places of the player are kept as he walks and drives; when he falls
 * under the streets or into a river, a short black picture and he is back at one of them within three seconds, with his car
 * when he drives it, his health as it was and his mission going on. A police car, an officer or a car nobody drives that
 * has fallen is taken away; the player's last car is put back. Rules in GTPFallNet.h.
 * Lines "fall: ..."; -FallNet=0 switches it off, the river then does as before (UGTPRiverRecovery).
 * -FallTest: he, then he in a car, dropped through the street and into the river; "fall test: PASS"; -FallTestQuit.
 */
UCLASS()
class GRANTHEFTPRALINE_API UGTPFallGuard : public UTickableWorldSubsystem
{
	GENERATED_BODY()

public:
	virtual bool ShouldCreateSubsystem(UObject* Outer) const override;
	virtual void Initialize(FSubsystemCollectionBase& Collection) override;
	virtual void Tick(float DeltaTime) override;
	virtual TStatId GetStatId() const override;

	/** The player, on foot or at the wheel, has entered the water (UGTPRiverRecovery): brought back in a moment. */
	void EnteredWater(APawn& Pawn);
	/** How many times the player was brought back, since the start. */
	int32 GetTimesBack() const { return TimesBack; }

private:
	enum class EStage : uint8
	{
		Watch,
		/** In the water, for a moment. */
		Swims,
		/** The picture goes black. */
		Fades,
		/** Put back, still black. */
		Settles
	};

	void Watch(APlayerController& PC, APawn& Pawn, float DeltaTime);
	/** The street over his head, round where he went down, and what is under him. */
	void LookRound(const APawn& Pawn, GTPFallNet::FSeen& Seen) const;
	void Begin(APlayerController& PC, APawn& Pawn, GTPFallNet::EFall Why);
	/** Puts him, or his car with him, at the newest safe place that is free; false: none has ground now. */
	bool PutBack(APawn& Pawn);
	/** Ground (OutAt) at a safe place, and room there. */
	bool IsGood(const GTPFallNet::FPlace& Place, const APawn& Pawn, FVector& OutAt) const;
	/** The nearest lanes, for want of a safe place. */
	bool FindLane(const APawn& Pawn, FVector& OutAt, float& OutYaw) const;
	bool Ground(const FVector& From, float DownCm, const AActor* Without, FHitResult& OutHit) const;
	bool IsAtRiverLevel(const FVector& Feet) const;
	/** The nearest lane point within WithinCm of At, seen from above, the one nearest to its height; false: none. */
	bool LaneHeight(const FVector& At, double WithinCm, double& OutZ) const;
	void LookAtOthers(const APawn* Player);
	void LookAtOther(AActor& Other, const APawn* Player);
	void StepTest(APlayerController& PC, APawn& Pawn, float DeltaTime);

	GTPFallNet::FSettings Settings;
	GTPFallNet::FTrail Trail;
	EStage Stage = EStage::Watch;
	GTPFallNet::EFall Fall = GTPFallNet::EFall::None;
	/** Seconds in this stage; since he left the ground. */
	float StageTime = 0.f;
	float Airborne = 0.f;
	float SinceBack = 1000.f;
	int32 Passed = 0;
	int32 TimesBack = 0;
	bool bWasOnGround = false;
	bool bHasSafeZ = false;
	double SafeZ = 0.0;
	/** Where he went through the height of the street, and where he was a frame ago. */
	GTPFallNet::FPlace Went;
	bool bWent = false;
	FVector LastAt = FVector::ZeroVector;
	/** How long he has stood low, where a fall took him: not a safe place yet. */
	float LowTime = 0.f;
	float Health = -1.f;
	bool bToldNoPlace = false;
	TWeakObjectPtr<APawn> Watched;
	TWeakObjectPtr<AGTPVehicle> LastCar;
	/** Cars put back, held until their physics is on again (AGTPVehicle::StepLaunchHold). */
	TArray<TWeakObjectPtr<AGTPVehicle>> Held;
	/** The others, one a frame. */
	TArray<TWeakObjectPtr<AActor>> Others;
	TMap<TWeakObjectPtr<AActor>, GTPFallNet::FOther> OthersSeen;
	float NextRound = 5.f;

	/** -FallTest. */
	bool bTest = false;
	int32 TestStep = 0;
	int32 TestGood = 0;
	int32 TestBacks = 0;
	float TestTime = 0.f;
	bool bTestDropped = false;
	bool bTestAtWheel = false;
	TWeakObjectPtr<AGTPVehicle> TestCar;
};
