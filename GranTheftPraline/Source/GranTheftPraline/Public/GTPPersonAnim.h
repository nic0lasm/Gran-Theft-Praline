#pragma once

#include "CoreMinimal.h"
#include "Animation/AnimInstance.h"
#include "GTPArms.h"
#include "GTPFlinch.h"
#include "GTPGait.h"
#include "GTPSeat.h"
#include "GTPTalkLife.h"
#include "GTPPersonAnim.generated.h"

class UAnimSequenceBase;

/**
 * The body of a passer-by: a few loops shown together, each for a share, going from one to another in a fraction of a
 * second (GTPGait.h says which and how much). No animation blueprint: the loops are the ones the crowd found for this
 * skeleton, and the pose is made of them here. A single-node instance, as before, changes loop in one frame.
 */
UCLASS(Transient, NotBlueprintable)
class GRANTHEFTPRALINE_API UGTPPersonAnim : public UAnimInstance
{
	GENERATED_BODY()

public:
	/** Shows Loop at Rate, and Under for the rest when Share is less than one, coming to it over FadeSeconds. */
	void Show(UAnimSequenceBase* Loop, float Rate, UAnimSequenceBase* Under, float Share, float FadeSeconds);

	/** Shows nothing: what is asked for next is there at once (the body is given to somebody else). */
	void Forget();

	/** Turns the head and the neck on top of the loops, to the right when positive (degrees). */
	void TurnHead(float Degrees) { HeadYaw = Degrees; }

	/** Turns the shoulders on the hips, to the right when positive (degrees); the head keeps looking where it looked. */
	void TurnShoulders(float Degrees) { ShoulderYaw = Degrees; }

	/**
	 * What he does with his arms and his head on top of the loops (GTPArms.h). Own: a number between 0 and 1 that is the
	 * person's. bBag: a bag hangs from his left hand. bSits: a hand that does nothing is on his knee.
	 * Blow: how far a fist is out (GTPArms::PoseOf).
	 */
	void SetGesture(GTPArms::EGesture Gesture, float Own, bool bSpeaks, bool bBag, bool bSits, float Blow = 0.f) { Gestures.Ask(Gesture, bSpeaks, bBag, Own, bSits, Blow); }

	/**
	 * Sits down or gets up (GTPSeat.h), in the body's own size. Ahead: the way he faces, in the space of the body.
	 * Own: his number between 0 and 1, by which he moves on the seat; below zero he sits still.
	 */
	void SetSeat(bool bSits, float Back, float Height, bool bHurry, const FVector& Ahead, float Own)
	{
		Sitting.Ask(bSits, Back, Height, bHurry, Own);
		SeatAhead = Ahead;
	}
	/** A blow on top of all that (GTPFlinch.h). Towards: where it pushes him, Ahead: the way he faces, in the space of the body. */
	void Flinch(const FVector& Towards, const FVector& Ahead, float ByChance, const GTPFlinch::FPush& How)
	{
		Blows.Hit(static_cast<float>(Towards.X), static_cast<float>(Towards.Y), static_cast<float>(Ahead.X), static_cast<float>(Ahead.Y), ByChance, How);
	}
	/**
	 * Puts a foot (0 left, 1 right) this far from where the loops have it, in the space of the body, from the next pose on:
	 * the leg bends to it (GTPFootHold.h).
	 */
	void SetFootOff(int32 Side, const FVector& Off) { FootOff[Side] = Off; }
	const FVector& GetFootOff(int32 Side) const { return FootOff[Side]; }
	/**
	 * He stands for a while: his weight goes from one leg to the other, and his back goes along with what is said
	 * (GTPTalkLife.h). Ahead: the way he faces, in the space of the body.
	 */
	void SetStand(bool bStands, bool bSpeaks, bool bListens, float Own, const FVector& Ahead)
	{
		Standing.Ask(bStands, bSpeaks, bListens, Own);
		StandAhead = Ahead;
	}
	/** The hips this much lower than the loops have them, from the next pose on, the feet where they are (GTPStagger.h). */
	void LowerHips(float Down) { HipsDown = Down; }
	bool HoldsPhone() const { return Gestures.HoldsPhone(); }
	bool HoldsAtEar() const { return Gestures.HoldsAtEar(); }

	/** The loop asked for last. */
	UAnimSequenceBase* GetLoop() const { return Asked; }

	/** What is asked for is what is shown: no change going on. */
	bool IsSettled() const { return Loops.IsSettled(); }

protected:
	virtual FAnimInstanceProxy* CreateAnimInstanceProxy() override;

private:
	friend struct FGTPPersonAnimProxy;

	int32 NumberOf(UAnimSequenceBase* Loop);

	/** The loops met so far, by the number GTPGait knows them by. */
	UPROPERTY(Transient)
	TArray<TObjectPtr<UAnimSequenceBase>> Known;

	UPROPERTY(Transient)
	TObjectPtr<UAnimSequenceBase> Asked;

	GTPGait::FLoops Loops;

	GTPArms::FGestures Gestures;

	GTPFlinch::FFlinch Blows;

	GTPSeat::FSitting Sitting;
	FVector SeatAhead = FVector::ForwardVector;

	GTPTalkLife::FStanding Standing;
	FVector StandAhead = FVector::ForwardVector;
	float HipsDown = 0.f;

	float HeadYaw = 0.f;
	float ShoulderYaw = 0.f;

	FVector FootOff[2] = {FVector::ZeroVector, FVector::ZeroVector};
};
