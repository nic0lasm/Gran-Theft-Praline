#pragma once

#include "CoreMinimal.h"
#include "Animation/AnimInstance.h"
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
