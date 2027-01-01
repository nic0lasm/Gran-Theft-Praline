#pragma once

#include "CoreMinimal.h"
#include "Components/ActorComponent.h"
#include "GTPVault.h"
#include "GTPVaultComponent.generated.h"

class ACharacter;
class UAnimMontage;
class UPrimitiveComponent;

/**
 * The jump key before a bench, a barrier or a low wall takes the player over it, or up on it when it is deep
 * (docs/gameplay/feel.md): what stands there is felt once, at the key, with his own collision; the rules are in GTPVault.h.
 * The sample character's own clips carry him, led to the edge and to the ground behind by its motion warping. Nothing to
 * climb, or no room: the key jumps as before. He cannot end inside anything: he is then put where he was to land, or back
 * where he came from, both known to be free. Owned by the player controller. Lines "vault: ..."; -Vault=0 switches it off.
 */
UCLASS(ClassGroup = (Movement))
class GRANTHEFTPRALINE_API UGTPVaultComponent : public UActorComponent
{
	GENERATED_BODY()

public:
	UGTPVaultComponent();

	/** The pawn the player now has; null or a car: nothing to do. */
	void SetPawn(APawn* Pawn);

	/** The jump key: true when he goes over or up, and not for a jump. */
	bool TryStart();

	bool IsGoing() const { return Doing != GTPVault::EDoes::Jump; }
	/** How many times he went, over or up, since the start. */
	int32 GetTimes() const { return Times; }

	virtual void TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction) override;

protected:
	virtual void EndPlay(const EEndPlayReason::Type EndPlayReason) override;

private:
	/** What he is about to do, found at the key. */
	struct FPlan
	{
		GTPVault::EDoes Does = GTPVault::EDoes::Jump;
		GTPVault::FTop Top;
		/** Under his hand; straight on, flat. */
		FVector Edge = FVector::ZeroVector;
		FVector Into = FVector::ForwardVector;
		/** His feet when he is over it, or up. */
		FVector Land = FVector::ZeroVector;
		float GapCm = 0.f;
		TArray<TWeakObjectPtr<UPrimitiveComponent>> Things;
	};

	bool MayGo(const ACharacter& Body) const;
	FPlan Look(const ACharacter& Body, const FVector& Way, float SpeedCmS) const;
	/** His whole body, this much thinner, standing with his feet there. */
	bool IsFree(const ACharacter& Body, const FVector& Feet, float ThinnerCm = 0.f) const;
	UAnimMontage* FindClip(const ACharacter& Body, const GTPVault::FClip& Clip, const FVector& Into) const;
	/** bHis: still ours to put back on his feet; false: something else has taken him (a fall, a car). */
	void Finish(bool bHis);

	GTPVault::FSettings Settings;
	TWeakObjectPtr<ACharacter> Character;
	/** The sample's clips, kept in memory: no reading of files at the key. */
	UPROPERTY(Transient)
	TArray<TObjectPtr<UAnimMontage>> Clips;

	GTPVault::EDoes Doing = GTPVault::EDoes::Jump;
	TWeakObjectPtr<UAnimMontage> Playing;
	TArray<TWeakObjectPtr<UPrimitiveComponent>> Through;
	/** The middle of his body where he started and where he is to end: both free. */
	FVector CameFrom = FVector::ZeroVector;
	FVector GoesTo = FVector::ZeroVector;
	float GoneSeconds = 0.f;
	int32 Times = 0;
};
