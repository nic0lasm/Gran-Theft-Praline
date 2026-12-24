#pragma once

#include "CoreMinimal.h"
#include "Components/ActorComponent.h"
#include "GTPFootBlock.h"
#include "GTPFootFeel.h"
#include "GTPFootResponseComponent.generated.h"

class ACharacter;
class UCharacterMovementComponent;
class UPrimitiveComponent;

/**
 * The player's character answers the keys at once (docs/gameplay/feel.md): each frame, after the sample character's
 * Blueprint has set its movement and before the movement runs, the acceleration and the ground friction are raised to the
 * least that feels immediate (GTPFootFeel.h). Never lowered, only while walking on the ground, only for the player: the
 * passers-by and the police on foot keep theirs. The body also turns to where it goes, and faces the view only in first
 * person, when aiming, fighting or just after a shot (GTPFootFeel::FacesView). And he does not run on the spot: held against
 * a bench he goes round it, against a wall he slows down and stops (GTPFootBlock.h). Owned by the player controller.
 */
UCLASS(Config = Game, ClassGroup = (Movement))
class GRANTHEFTPRALINE_API UGTPFootResponseComponent : public UActorComponent
{
	GENERATED_BODY()

public:
	UGTPFootResponseComponent();

	/** The pawn the player now has; null or a car: nothing to do. */
	void SetPawn(APawn* Pawn);

	/**
	 * What the player asks of his legs, as an acceleration (cm/s2): what the movement got before he was stopped or led round
	 * something. For who wants to know if he pushes against it (UGTPShutInGuard).
	 */
	static FVector GetPush(const ACharacter& Body);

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

	/** False (or -FootBlock=0): he runs on the spot against what stops him, as the sample's character does. */
	UPROPERTY(Config, EditAnywhere, Category = "On foot")
	bool bAnswerObstacles = true;

private:
	/** Between whatever the movement already waits for (the Blueprint's own update) and the movement. */
	void LinkTicks();
	void Unlink();
	void TurnBody(float DeltaTime);
	/** Tells the sample's animation that he aims: it then turns his feet on the spot when the view leaves them behind. */
	void TurnFeet(ACharacter& Body, bool bAims, float DeltaTime);

	/** Changes what the keys ask, from what lies ahead; and counts the time run on the spot, whether it is on or not. */
	void AnswerObstacles(ACharacter& Body, UCharacterMovementComponent& Movement, float DeltaTime);
	/** What stops him within LookCm along Way; bLow: also what is no higher than a step. */
	GTPFootBlock::FSeen LookAhead(ACharacter& Body, const UCharacterMovementComponent& Movement, const FVector& Way, float LookCm, bool bLow);
	void CountOnTheSpot(const ACharacter& Body, const UCharacterMovementComponent& Movement, float DeltaTime);
	void TellOnTheSpot();

	TWeakObjectPtr<ACharacter> Character;
	int32 LinksLeft = 0;
	bool bTold = false;
	bool bTurnTold = false;

	/** One aim on the spot: how far the hips were off the view (degrees), and how long beyond 70. */
	float AimStillSeconds = 0.f;
	float AimTwistMost = 0.f;
	float AimTwistSeconds = 0.f;
	int32 AimTwistsTold = 0;

	/** He faces the view (aims, fights, first person): he is then never led round anything. */
	bool bFacesView = false;

	GTPFootBlock::FState BlockState;
	GTPFootBlock::EDoes LastDoes = GTPFootBlock::EDoes::Free;
	/** What the keys asked and what the movement got (1: all of his speed), last frame. */
	FVector Wished = FVector::ZeroVector;
	FVector Asked = FVector::ZeroVector;
	TWeakObjectPtr<UPrimitiveComponent> Against;
	/** Looks at low things too for this long: something the usual look does not see held him. */
	float LowLookLeft = 0.f;

	/** Seconds asked to move; run on the spot now, longest, in all; on foot in all; since the last line. */
	float AskedFor = 0.f;
	float SpotNow = 0.f;
	float SpotLongest = 0.f;
	float SpotTotal = 0.f;
	float FootTotal = 0.f;
	float SinceTold = 0.f;
	FString SpotAgainst;
	int32 TimesRound = 0;
	int32 TimesStopped = 0;
	int32 TimesUnseen = 0;
	int32 BlocksTold = 0;
	int32 SpotsTold = 0;
};
