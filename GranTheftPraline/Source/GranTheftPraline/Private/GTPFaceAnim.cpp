#include "GTPFaceAnim.h"

#include "Animation/AnimCurveTypes.h"
#include "Animation/AnimInstanceProxy.h"
#include "Animation/AnimNodeBase.h"
#include "BoneContainer.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "HAL/PlatformTime.h"
#include "ReferenceSkeleton.h"
#include "UObject/ObjectKey.h"

/** Reads the body on the game thread, once it has its pose, and makes the face's on the animation threads. */
struct FGTPFaceAnimProxy : public FAnimInstanceProxy
{
	explicit FGTPFaceAnimProxy(UAnimInstance* Instance)
		: FAnimInstanceProxy(Instance)
	{
	}

protected:
	/** A bone the face has in common with the body, and the body's bone its place is counted from. */
	struct FShared
	{
		int32 Own = INDEX_NONE;
		int32 Body = INDEX_NONE;
		int32 BodyParent = INDEX_NONE;
	};

	virtual void PreUpdate(UAnimInstance* Instance, float DeltaSeconds) override
	{
		FAnimInstanceProxy::PreUpdate(Instance, DeltaSeconds);
		Places.Reset();
		const UGTPFaceAnim* Asked = Cast<UGTPFaceAnim>(Instance);
		const USkeletalMeshComponent* Own = Instance ? Instance->GetSkelMeshComponent() : nullptr;
		const USkeletalMeshComponent* Body = Own ? Cast<USkeletalMeshComponent>(Own->GetAttachParent()) : nullptr;
		const USkeletalMesh* OwnMesh = Own ? Own->GetSkeletalMeshAsset() : nullptr;
		const USkeletalMesh* BodyMesh = Body ? Body->GetSkeletalMeshAsset() : nullptr;
		if (!Asked || !OwnMesh || !BodyMesh)
		{
			return;
		}
		Face = Asked->Face;
		if (OwnMesh != SharedOwn || BodyMesh != SharedBody)
		{
			SharedOwn = OwnMesh;
			SharedBody = BodyMesh;
			Shared = SharedBy(*OwnMesh, *BodyMesh);
		}
		const TArray<FTransform>& At = Body->GetComponentSpaceTransforms();
		for (const FShared& One : *Shared)
		{
			if (At.IsValidIndex(One.Body) && (One.BodyParent == INDEX_NONE || At.IsValidIndex(One.BodyParent)))
			{
				Places.Emplace(One.Own, One.BodyParent != INDEX_NONE ? At[One.Body].GetRelativeTransform(At[One.BodyParent]) : At[One.Body]);
			}
		}
	}

	virtual bool Evaluate(FPoseContext& Output) override
	{
		Output.ResetToRefPose();
		const FBoneContainer& Bones = Output.Pose.GetBoneContainer();
		for (const TPair<int32, FTransform>& Place : Places)
		{
			const FCompactPoseBoneIndex Bone = Bones.MakeCompactPoseIndex(FMeshPoseBoneIndex(Place.Key));
			if (Bone.IsValid())
			{
				Output.Pose[Bone] = Place.Value;
			}
		}
		const auto Both = [&Output](const FName (&Names)[2], float Value)
		{
			Output.Curve.Set(Names[0], Value);
			Output.Curve.Set(Names[1], Value);
		};
		static const FName Blink[2] = {TEXT("CTRL_expressions_eyeBlinkL"), TEXT("CTRL_expressions_eyeBlinkR")};
		static const FName EyesWide[2] = {TEXT("CTRL_expressions_eyeWidenL"), TEXT("CTRL_expressions_eyeWidenR")};
		static const FName Left[2] = {TEXT("CTRL_expressions_eyeLookLeftL"), TEXT("CTRL_expressions_eyeLookLeftR")};
		static const FName Right[2] = {TEXT("CTRL_expressions_eyeLookRightL"), TEXT("CTRL_expressions_eyeLookRightR")};
		static const FName Up[2] = {TEXT("CTRL_expressions_eyeLookUpL"), TEXT("CTRL_expressions_eyeLookUpR")};
		static const FName Down[2] = {TEXT("CTRL_expressions_eyeLookDownL"), TEXT("CTRL_expressions_eyeLookDownR")};
		static const FName BrowsDown[2] = {TEXT("CTRL_expressions_browDownL"), TEXT("CTRL_expressions_browDownR")};
		static const FName BrowsIn[2] = {TEXT("CTRL_expressions_browRaiseInL"), TEXT("CTRL_expressions_browRaiseInR")};
		static const FName BrowsOut[2] = {TEXT("CTRL_expressions_browRaiseOuterL"), TEXT("CTRL_expressions_browRaiseOuterR")};
		static const FName Smile[2] = {TEXT("CTRL_expressions_mouthCornerPullL"), TEXT("CTRL_expressions_mouthCornerPullR")};
		static const FName Stretch[2] = {TEXT("CTRL_expressions_mouthStretchL"), TEXT("CTRL_expressions_mouthStretchR")};
		static const FName FunnelUp[2] = {TEXT("CTRL_expressions_mouthFunnelUL"), TEXT("CTRL_expressions_mouthFunnelUR")};
		static const FName FunnelDown[2] = {TEXT("CTRL_expressions_mouthFunnelDL"), TEXT("CTRL_expressions_mouthFunnelDR")};
		static const FName Jaw(TEXT("CTRL_expressions_jawOpen"));
		Both(Blink, Face.Blink);
		Both(EyesWide, Face.EyesWide * (1.f - Face.Blink));
		Both(Left, FMath::Max(0.f, -Face.EyesRight));
		Both(Right, FMath::Max(0.f, Face.EyesRight));
		Both(Up, FMath::Max(0.f, Face.EyesUp));
		Both(Down, FMath::Max(0.f, -Face.EyesUp));
		Both(BrowsDown, Face.BrowsDown);
		Both(BrowsIn, FMath::Max(Face.BrowsUp, Face.Worry));
		Both(BrowsOut, Face.BrowsUp);
		Both(Smile, Face.Smile);
		Both(Stretch, Face.Wide);
		Both(FunnelUp, Face.Round);
		Both(FunnelDown, Face.Round);
		Output.Curve.Set(Jaw, Face.Jaw);
		return true;
	}

private:
	/** Looked for by name, 900 bones: once for each face and body, whoever wears them. On the game thread. */
	static TSharedPtr<const TArray<FShared>> SharedBy(const USkeletalMesh& OwnMesh, const USkeletalMesh& BodyMesh)
	{
		static TMap<TPair<FObjectKey, FObjectKey>, TSharedPtr<const TArray<FShared>>> Known;
		TSharedPtr<const TArray<FShared>>& Found = Known.FindOrAdd(TPair<FObjectKey, FObjectKey>(FObjectKey(&OwnMesh), FObjectKey(&BodyMesh)));
		if (!Found.IsValid())
		{
			TArray<FShared> All;
			const FReferenceSkeleton& OwnBones = OwnMesh.GetRefSkeleton();
			const FReferenceSkeleton& BodyBones = BodyMesh.GetRefSkeleton();
			for (int32 Bone = 0; Bone < OwnBones.GetNum(); ++Bone)
			{
				FShared One;
				One.Own = Bone;
				One.Body = BodyBones.FindBoneIndex(OwnBones.GetBoneName(Bone));
				const int32 Parent = OwnBones.GetParentIndex(Bone);
				One.BodyParent = Parent != INDEX_NONE ? BodyBones.FindBoneIndex(OwnBones.GetBoneName(Parent)) : INDEX_NONE;
				if (One.Body != INDEX_NONE && (Parent == INDEX_NONE || One.BodyParent != INDEX_NONE))
				{
					All.Add(One);
				}
			}
			Found = MakeShared<TArray<FShared>>(MoveTemp(All));
		}
		return Found;
	}

	GTPFaceLife::FFace Face;
	TArray<TPair<int32, FTransform>> Places;
	TSharedPtr<const TArray<FShared>> Shared;
	/** What Shared was worked out for; only compared. */
	const void* SharedOwn = nullptr;
	const void* SharedBody = nullptr;
};

FAnimInstanceProxy* UGTPFaceAnim::CreateAnimInstanceProxy()
{
	return new FGTPFaceAnimProxy(this);
}

void UGTPFaceMesh::LetGo()
{
	bLetGo = true;
	SetComponentTickEnabled(true);
}

void UGTPFaceMesh::Follow(USkinnedMeshComponent* Body)
{
	bLetGo = bFirst = false;
	SetComponentTickEnabled(false);
	if (LeaderPoseComponent != Body)
	{
		SetLeaderPoseComponent(Body, true);
	}
}

bool UGTPFaceMesh::IsLeftBehind() const
{
	// The engine's own condition, in USkinnedMeshComponent::SendRenderDynamicData_Concurrent.
	return LeaderPoseComponent.IsValid() && !IsComponentTickEnabled() && !bRecentlyRendered
		&& VisibilityBasedAnimTickOption != EVisibilityBasedAnimTickOption::AlwaysTickPoseAndRefreshBones;
}

bool UGTPFaceMesh::TakeCost(FCost& Out)
{
	if (!bCost)
	{
		return false;
	}
	bCost = false;
	Out = Cost;
	return true;
}

void UGTPFaceMesh::TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction)
{
	if (!bLetGo)
	{
		Super::TickComponent(DeltaTime, TickType, ThisTickFunction);
		return;
	}
	bLetGo = false;
	bFirst = true;
	Began = FPlatformTime::Seconds();
	SetLeaderPoseComponent(nullptr);
	// Whatever was drawn lately: from here on it has no pose but its own.
	const EVisibilityBasedAnimTickOption Usual = VisibilityBasedAnimTickOption;
	VisibilityBasedAnimTickOption = EVisibilityBasedAnimTickOption::AlwaysTickPoseAndRefreshBones;
	Super::TickComponent(DeltaTime, TickType, ThisTickFunction);
	VisibilityBasedAnimTickOption = Usual;
	Cost.Game = 1000.0 * (FPlatformTime::Seconds() - Began);
}

void UGTPFaceMesh::FinalizeBoneTransform()
{
	Super::FinalizeBoneTransform();
	if (bFirst)
	{
		bFirst = false;
		bCost = true;
		Cost.Whole = 1000.0 * (FPlatformTime::Seconds() - Began);
	}
}
