#pragma once

#include "CoreMinimal.h"
#include "GTPVault.h"
#include "Subsystems/WorldSubsystem.h"
#include "GTPVaultTest.generated.h"

class AActor;
class ACharacter;
class AGTPPlayerController;

/**
 * -VaultTest (with -SkipTitle): a barrier, a bench, a crate, a post... are put one after the other in front of the player
 * on his street, he goes at each and the jump key is pressed. Said in the log: over, up or a plain jump as it should be,
 * in how long, on his feet and free. "vault test: PASS 7/7"; -VaultTestQuit closes the game at the end.
 */
UCLASS()
class GRANTHEFTPRALINE_API UGTPVaultTest : public UTickableWorldSubsystem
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
		Stands,
		Goes,
		Looks,
		Done
	};

	/** A way of 9 m, flat and free, from where he stands. */
	bool FindWay(const ACharacter& Body);
	void PutThing(float AheadCm, float DeepCm, float WideCm, float HighCm);
	void TakeThings();
	void Begin(AGTPPlayerController& PC, ACharacter& Body);
	void Judge(const ACharacter& Body);
	void Press(AGTPPlayerController& PC, bool bDown) const;

	EStage Stage = EStage::Waits;
	int32 Which = 0;
	int32 Good = 0;
	int32 TimesBefore = 0;
	float StageTime = 0.f;
	float WentSeconds = 0.f;
	float Fastest = 0.f;
	bool bWentUp = false;
	FVector Place = FVector::ZeroVector;
	double FeetZ = 0.0;
	FVector Way = FVector::ForwardVector;
	UPROPERTY(Transient)
	TArray<TObjectPtr<AActor>> Things;
};
