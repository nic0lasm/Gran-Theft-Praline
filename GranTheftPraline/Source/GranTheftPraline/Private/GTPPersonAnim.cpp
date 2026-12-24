#include "GTPPersonAnim.h"

#include "Animation/AnimInstanceProxy.h"
#include "Animation/AnimNodeBase.h"
#include "Animation/AnimSequenceBase.h"
#include "Animation/AnimationPoseData.h"
#include "AnimationRuntime.h"
#include "BoneContainer.h"
#include "ReferenceSkeleton.h"

/** Makes the pose on the animation threads from what the instance copied to it before the update. */
struct FGTPPersonAnimProxy : public FAnimInstanceProxy
{
	explicit FGTPPersonAnimProxy(UAnimInstance* Instance)
		: FAnimInstanceProxy(Instance)
	{
	}

protected:
	struct FShown
	{
		const UAnimSequenceBase* Loop = nullptr;
		double Time = 0.0;
		float Weight = 0.f;
	};

	virtual void PreUpdate(UAnimInstance* Instance, float DeltaSeconds) override
	{
		FAnimInstanceProxy::PreUpdate(Instance, DeltaSeconds);
		Shown.Reset();
		HeadYaw = 0.f;
		if (UGTPPersonAnim* Person = Cast<UGTPPersonAnim>(Instance))
		{
			Person->Loops.Advance(DeltaSeconds);
			HeadYaw = Person->HeadYaw;
			for (const GTPGait::FLoop& Loop : Person->Loops.Get())
			{
				if (Loop.Weight > 0.005f && Person->Known.IsValidIndex(Loop.Clip) && Person->Known[Loop.Clip])
				{
					Shown.Add({Person->Known[Loop.Clip].Get(), static_cast<double>(Loop.Time), Loop.Weight});
				}
			}
		}
	}

	virtual bool Evaluate(FPoseContext& Output) override
	{
		float Sum = 0.f;
		for (const FShown& One : Shown)
		{
			// The travel some loops carry on their root is taken off: the crowd moves the actor.
			const FAnimExtractContext Extract(One.Time, true, FDeltaTimeRecord(), true);
			if (Sum <= 0.f)
			{
				FAnimationPoseData Pose(Output);
				One.Loop->GetAnimationPose(Pose, Extract);
				Sum = One.Weight;
				continue;
			}
			FPoseContext Other(Output);
			FAnimationPoseData OtherPose(Other);
			One.Loop->GetAnimationPose(OtherPose, Extract);
			FAnimationPoseData Into(Output);
			FAnimationRuntime::BlendTwoPosesTogetherInPlace(Into, OtherPose, Sum / (Sum + One.Weight));
			Sum += One.Weight;
		}
		if (Sum <= 0.f)
		{
			Output.ResetToRefPose();
		}
		else if (FMath::Abs(HeadYaw) > 0.5f)
		{
			// The neck does a third of the way, the head the rest.
			static const FName Neck(TEXT("neck_01"));
			static const FName Head(TEXT("head"));
			Turn(Output, Neck, HeadYaw * 0.35f);
			Turn(Output, Head, HeadYaw * 0.65f);
		}
		return true;
	}

private:
	/** Turns a bone, and all it carries, about the vertical of the body. */
	static void Turn(FPoseContext& Output, const FName& Bone, float Degrees)
	{
		const FBoneContainer& Bones = Output.Pose.GetBoneContainer();
		const int32 Found = Bones.GetReferenceSkeleton().FindBoneIndex(Bone);
		const FCompactPoseBoneIndex Index = Found != INDEX_NONE ? Bones.MakeCompactPoseIndex(FMeshPoseBoneIndex(Found)) : FCompactPoseBoneIndex(INDEX_NONE);
		if (!Index.IsValid())
		{
			return;
		}
		FQuat Above = FQuat::Identity;
		for (FCompactPoseBoneIndex Parent = Bones.GetParentBoneIndex(Index); Parent.IsValid(); Parent = Bones.GetParentBoneIndex(Parent))
		{
			Above = Output.Pose[Parent].GetRotation() * Above;
		}
		const FQuat Round(FVector::UpVector, FMath::DegreesToRadians(Degrees));
		FTransform& Own = Output.Pose[Index];
		Own.SetRotation((Above.Inverse() * Round * Above * Own.GetRotation()).GetNormalized());
	}

	float HeadYaw = 0.f;
	TArray<FShown, TInlineAllocator<GTPGait::FLoops::Most>> Shown;
};

FAnimInstanceProxy* UGTPPersonAnim::CreateAnimInstanceProxy()
{
	return new FGTPPersonAnimProxy(this);
}

int32 UGTPPersonAnim::NumberOf(UAnimSequenceBase* Loop)
{
	const int32 Found = Known.IndexOfByKey(Loop);
	return Found != INDEX_NONE ? Found : Known.Add(Loop);
}

void UGTPPersonAnim::Show(UAnimSequenceBase* Loop, float Rate, UAnimSequenceBase* Under, float Share, float FadeSeconds)
{
	if (!Loop)
	{
		return;
	}
	Asked = Loop;
	const bool bMixed = Under && Under != Loop && Share < 1.f;
	// Not everybody in step: a loop begins anywhere.
	const GTPGait::FAsk Asks[2] = {
		{NumberOf(Loop), Loop->GetPlayLength(), Rate, bMixed ? Share : 1.f, FMath::FRand()},
		{bMixed ? NumberOf(Under) : -1, bMixed ? Under->GetPlayLength() : 1.f, 1.f, bMixed ? 1.f - Share : 0.f, FMath::FRand()}};
	Loops.Ask(Asks, bMixed ? 2 : 1, FadeSeconds);
}

void UGTPPersonAnim::Forget()
{
	Loops.Clear();
	HeadYaw = 0.f;
	Asked = nullptr;
}
