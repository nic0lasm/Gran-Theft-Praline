#pragma once

#include "CoreMinimal.h"
#include "Animation/AnimInstance.h"
#include "Components/SkeletalMeshComponent.h"
#include "GTPFaceLife.h"
#include "GTPFaceAnim.generated.h"

/**
 * The face of a passer-by close to the camera: the neck and the head where the body has them, and the controls of
 * GTPFaceLife.h given as curves to what City Sample's faces carry with them (their post process blueprint, which turns the
 * curves CTRL_expressions_... into the bones of the lids, the eyes and the mouth). The component is attached to its body.
 */
UCLASS(Transient, NotBlueprintable)
class GRANTHEFTPRALINE_API UGTPFaceAnim : public UAnimInstance
{
	GENERATED_BODY()

public:
	void SetFace(const GTPFaceLife::FFace& InFace) { Face = InFace; }

protected:
	virtual FAnimInstanceProxy* CreateAnimInstanceProxy() override;

private:
	friend struct FGTPFaceAnimProxy;

	GTPFaceLife::FFace Face;
};

/**
 * The face as a part of him: it follows the body as a garment does, until it is let go. Then its own tick makes its first
 * pose, on the animation threads and before the picture is made; asked from anywhere else it has to be made at once, on the
 * game thread, or the reference pose is drawn for a frame.
 */
UCLASS(Transient, NotBlueprintable)
class GRANTHEFTPRALINE_API UGTPFaceMesh : public USkeletalMeshComponent
{
	GENERATED_BODY()

public:
	/** Its own pose from its next tick on. */
	void LetGo();
	/** Back behind Body, now. */
	void Follow(USkinnedMeshComponent* Body);
	/** Behind the body, but the pose it is drawn in is not sent any more: the engine takes it for unseen, and nothing will tell it otherwise. */
	bool IsLeftBehind() const;

	/** What a first pose cost (ms): of the game thread, and from the start of it until the pose was there. */
	struct FCost
	{
		double Game = 0.0;
		double Whole = 0.0;
	};
	/** That of the last one, once. */
	bool TakeCost(FCost& Out);

	virtual void TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction) override;
	virtual void FinalizeBoneTransform() override;

private:
	bool bLetGo = false;
	bool bFirst = false;
	bool bCost = false;
	double Began = 0.0;
	FCost Cost;
};
