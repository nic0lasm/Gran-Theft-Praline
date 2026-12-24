#pragma once

#include "CoreMinimal.h"
#include "Components/ActorComponent.h"
#include "GTPFootFeel.h"
#include "GTPFootResponseComponent.generated.h"

class ACharacter;

/**
 * The player's character answers the keys at once (docs/gameplay/feel.md): each frame, after the sample character's
 * Blueprint has set its movement and before the movement runs, the acceleration and the ground friction are raised to the
 * least that feels immediate (GTPFootFeel.h). Never lowered, only while walking on the ground, only for the player: the
 * passers-by and the police on foot keep theirs. The body also turns to where it goes, and faces the view only in first
 * person, when aiming, fighting or just after a shot (GTPFootFeel::FacesView). Owned by the player controller.
 */
UCLASS(Config = Game, ClassGroup = (Movement))
class GRANTHEFTPRALINE_API UGTPFootResponseComponent : public UActorComponent
{
	GENERATED_BODY()

public:
	UGTPFootResponseComponent();

	/** The pawn the player now has; null or a car: nothing to do. */
	void SetPawn(APawn* Pawn);

	virtual void TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction) override;

protected:
	virtual void EndPlay(const EEndPlayReason::Type EndPlayReason) override;

	UPROPERTY(Config, EditAnywhere, Category = "On foot")
	bool bEnabled = true;

	/** Least acceleration up to a run, then towards a sprint (cm/s2). */
	UPROPERTY(Config, EditAnywhere, Category = "On foot")
	float RunAcceleration = 1900.f;

	UPROPERTY(Config, EditAnywhere, Category = "On foot")
	float SprintAcceleration = 1100.f;

	/** Least ground friction (1/s): how fast a run turns round. */
	UPROPERTY(Config, EditAnywhere, Category = "On foot")
	float GroundFriction = 8.f;

	/** False: the body always faces the view, as the sample's character does. */
	UPROPERTY(Config, EditAnywhere, Category = "On foot")
	bool bTurnToMove = true;

private:
	/** Between whatever the movement already waits for (the Blueprint's own update) and the movement. */
	void LinkTicks();
	void Unlink();
	void TurnBody(float DeltaTime);
	/** Tells the sample's animation that he aims: it then turns his feet on the spot when the view leaves them behind. */
	void TurnFeet(ACharacter& Body, bool bAims, float DeltaTime);

	TWeakObjectPtr<ACharacter> Character;
	int32 LinksLeft = 0;
	bool bTold = false;
	bool bTurnTold = false;

	/** One aim on the spot: how far the hips were off the view (degrees), and how long beyond 70. */
	float AimStillSeconds = 0.f;
	float AimTwistMost = 0.f;
	float AimTwistSeconds = 0.f;
	int32 AimTwistsTold = 0;
};
