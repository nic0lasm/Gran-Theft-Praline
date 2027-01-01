#include "GTPPersonAnim.h"

#include "Animation/AnimInstanceProxy.h"
#include "Animation/AnimNodeBase.h"
#include "Animation/AnimSequenceBase.h"
#include "Animation/AnimationPoseData.h"
#include "AnimationRuntime.h"
#include "BoneContainer.h"
#include "GTPFootHold.h"
#include "Math/RotationMatrix.h"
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
		ShoulderYaw = 0.f;
		SeatPart = 0.f;
		bFlinches = false;
		bGestures = false;
		FootOff[0] = FootOff[1] = FVector::ZeroVector;
		Stance = GTPTalkLife::FStance();
		bStance = false;
		HipsDown = 0.f;
		if (UGTPPersonAnim* Person = Cast<UGTPPersonAnim>(Instance))
		{
			Person->Loops.Advance(DeltaSeconds);
			HeadYaw = Person->HeadYaw;
			ShoulderYaw = Person->ShoulderYaw;
			FootOff[0] = Person->FootOff[0];
			FootOff[1] = Person->FootOff[1];
			Person->Standing.Advance(DeltaSeconds);
			bStance = Person->Standing.IsOn();
			if (bStance)
			{
				Stance = Person->Standing.Get();
			}
			StandAhead = Person->StandAhead;
			HipsDown = Person->HipsDown;
			Person->Blows.Advance(DeltaSeconds);
			bFlinches = Person->Blows.IsOn();
			if (bFlinches)
			{
				Person->Blows.GetBack(BlowBack[0], BlowBack[1]);
				Person->Blows.GetHead(BlowHead[0], BlowHead[1]);
				BlowTurn = Person->Blows.GetTurn();
			}
			Person->Sitting.Advance(DeltaSeconds);
			SeatPart = Person->Sitting.GetPart();
			SeatBack = Person->Sitting.GetBack();
			SeatHeight = Person->Sitting.GetHeight();
			SeatAhead = Person->SeatAhead;
			Rest = Person->Sitting.GetRest();
			Person->Gestures.SetForearms(Rest.Forearms);
			Person->Gestures.Advance(DeltaSeconds);
			bGestures = Person->Gestures.IsAnything();
			if (bGestures)
			{
				Gesture = Person->Gestures.Get(ArmPart, HeadPart);
			}
			// Who sits looks around him, unless he looks at the player or is busy with his hands.
			HeadYaw += Rest.Look * (1.f - FMath::Min(1.f, FMath::Abs(HeadYaw) / 15.f)) * (bGestures ? 1.f - HeadPart : 1.f);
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
		else
		{
			if (SeatPart > 0.f)
			{
				Sit(Output);
			}
			else if (bStance || HipsDown > 0.01f)
			{
				Stand(Output);
			}
			else
			{
				for (int32 Side = 0; Side < 2; ++Side)
				{
					if (FootOff[Side].SizeSquared() > 0.001)
					{
						HoldFoot(Output, Side, FootOff[Side]);
					}
				}
			}
			// The neck does a third of the way, the head the rest.
			static const FName Neck(TEXT("neck_01"));
			static const FName Head(TEXT("head"));
			if (bGestures)
			{
				const float AtEar = Gesture.Arms[1].bUsed && Gesture.Arms[1].From == GTPArms::EFrom::Head ? ArmPart[1] : 0.f;
				HeadYaw = FMath::Lerp(HeadYaw, FMath::Min(HeadYaw, GTPArms::MostTurnedAtPhone), AtEar);
			}
			if (SeatPart > 0.f)
			{
				// Bent forward he still looks before him, not at the ground.
				const FVector Before = SeatAhead.GetSafeNormal2D();
				const FQuat Up(FVector::CrossProduct(FVector::UpVector, Before), FMath::DegreesToRadians(-0.4f * Rest.Lean));
				const FQuat Level(Before, FMath::DegreesToRadians(0.5f * Rest.Aside));
				Turn(Output, Neck, Level * Up);
				Turn(Output, Head, Level * Up);
			}
			if (bStance && SeatPart <= 0.f)
			{
				LeanWithStance(Output);
			}
			if (bFlinches)
			{
				// Before the arms: a hand at the ear or on a bag goes along.
				static const FName Backs[2] = {FName(TEXT("spine_02")), FName(TEXT("spine_04"))};
				const FQuat Round(FVector::UpVector, FMath::DegreesToRadians(0.5f * BlowTurn));
				for (const FName& Bone : Backs)
				{
					Turn(Output, Bone, Round * LeanTo(BlowBack, 0.5f));
				}
				// He keeps looking where he looked: the head does not turn with the shoulders.
				Turn(Output, Neck, FQuat(FVector::UpVector, FMath::DegreesToRadians(-0.4f * BlowTurn)) * LeanTo(BlowHead, 0.4f));
				Turn(Output, Head, FQuat(FVector::UpVector, FMath::DegreesToRadians(-0.4f * BlowTurn)) * LeanTo(BlowHead, 0.6f));
			}
			if (FMath::Abs(ShoulderYaw) > 0.3f && SeatPart <= 0.f)
			{
				// Half in the small of the back, half higher up, and taken back by the neck. Before the arms, as above.
				Turn(Output, FName(TEXT("spine_02")), FQuat(FVector::UpVector, FMath::DegreesToRadians(0.5f * ShoulderYaw)));
				Turn(Output, FName(TEXT("spine_04")), FQuat(FVector::UpVector, FMath::DegreesToRadians(0.5f * ShoulderYaw)));
				Turn(Output, Neck, FQuat(FVector::UpVector, FMath::DegreesToRadians(-0.4f * ShoulderYaw)));
				Turn(Output, Head, FQuat(FVector::UpVector, FMath::DegreesToRadians(-0.6f * ShoulderYaw)));
			}
			if (FMath::Abs(HeadYaw) > 0.5f)
			{
				Turn(Output, Neck, FQuat(FVector::UpVector, FMath::DegreesToRadians(HeadYaw * 0.35f)));
				Turn(Output, Head, FQuat(FVector::UpVector, FMath::DegreesToRadians(HeadYaw * 0.65f)));
			}
			FBody Body;
			if (bGestures && Body.Read(Output))
			{
				const FQuat Nod(Body.Right, FMath::DegreesToRadians(Gesture.HeadDown * HeadPart * 0.5f));
				const FQuat Tilt(Body.Ahead, FMath::DegreesToRadians(-Gesture.HeadAside * HeadPart * 0.5f));
				Turn(Output, Neck, Tilt * Nod);
				Turn(Output, Head, Tilt * Nod);
				for (int32 Side = 0; Side < 2; ++Side)
				{
					if (Gesture.Arms[Side].bUsed && ArmPart[Side] > 0.01f)
					{
						Reach(Output, Body, Side, Gesture.Arms[Side], ArmPart[Side]);
					}
				}
			}
		}
		return true;
	}

private:
	/** Leans over towards X and Y by so many degrees, for Part of it. */
	static FQuat LeanTo(const float (&Degrees)[2], float Part)
	{
		const FVector To(Degrees[0], Degrees[1], 0.0);
		const double Far = To.Size();
		return Far > 0.01 ? FQuat(FVector::CrossProduct(FVector::UpVector, To / Far), FMath::DegreesToRadians(Far * Part)) : FQuat::Identity;
	}

	static FCompactPoseBoneIndex Find(const FPoseContext& Output, const FName& Bone)
	{
		const FBoneContainer& Bones = Output.Pose.GetBoneContainer();
		const int32 Found = Bones.GetReferenceSkeleton().FindBoneIndex(Bone);
		return Found != INDEX_NONE ? Bones.MakeCompactPoseIndex(FMeshPoseBoneIndex(Found)) : FCompactPoseBoneIndex(INDEX_NONE);
	}

	/** Where a bone of the pose is in the body's space. */
	static FTransform PlaceOf(const FPoseContext& Output, FCompactPoseBoneIndex Index)
	{
		FTransform Place = Output.Pose[Index];
		const FBoneContainer& Bones = Output.Pose.GetBoneContainer();
		for (FCompactPoseBoneIndex Parent = Bones.GetParentBoneIndex(Index); Parent.IsValid(); Parent = Bones.GetParentBoneIndex(Parent))
		{
			Place = Place * Output.Pose[Parent];
		}
		return Place;
	}

	/** The same in the reference pose. */
	static FTransform RestOf(const FPoseContext& Output, FCompactPoseBoneIndex Index)
	{
		const FBoneContainer& Bones = Output.Pose.GetBoneContainer();
		FTransform Place = Bones.GetRefPoseTransform(Index);
		for (FCompactPoseBoneIndex Parent = Bones.GetParentBoneIndex(Index); Parent.IsValid(); Parent = Bones.GetParentBoneIndex(Parent))
		{
			Place = Place * Bones.GetRefPoseTransform(Parent);
		}
		return Place;
	}

	/** The body's own directions, read on the shoulders, and what the places of a gesture are counted from. */
	struct FBody
	{
		FVector Ahead = FVector::ForwardVector;
		FVector Right = FVector::RightVector;
		FVector Up = FVector::UpVector;

		/** The same directions turned as the head is: read on its bone, against the pose in which it looks straight ahead. */
		FBody Along(const FPoseContext& Output, FCompactPoseBoneIndex Head) const
		{
			static const FName Shoulders[2] = {FName(TEXT("upperarm_l")), FName(TEXT("upperarm_r"))};
			const FCompactPoseBoneIndex Left = Find(Output, Shoulders[0]);
			const FCompactPoseBoneIndex Other = Find(Output, Shoulders[1]);
			FBody Turned = *this;
			if (!Head.IsValid() || !Left.IsValid() || !Other.IsValid())
			{
				return Turned;
			}
			const FVector Across = (RestOf(Output, Other).GetLocation() - RestOf(Output, Left).GetLocation()).GetSafeNormal2D();
			if (!Across.IsNearlyZero())
			{
				const FQuat Round = PlaceOf(Output, Head).GetRotation() * RestOf(Output, Head).GetRotation().Inverse();
				Turned.Right = Round.RotateVector(Across);
				Turned.Ahead = Round.RotateVector(FVector::CrossProduct(Across, FVector::UpVector));
				Turned.Up = Round.RotateVector(FVector::UpVector);
			}
			return Turned;
		}

		bool Read(const FPoseContext& Output)
		{
			static const FName Shoulders[2] = {FName(TEXT("upperarm_l")), FName(TEXT("upperarm_r"))};
			const FCompactPoseBoneIndex Left = Find(Output, Shoulders[0]);
			const FCompactPoseBoneIndex Other = Find(Output, Shoulders[1]);
			if (!Left.IsValid() || !Other.IsValid())
			{
				return false;
			}
			Right = (PlaceOf(Output, Other).GetLocation() - PlaceOf(Output, Left).GetLocation()).GetSafeNormal2D();
			Ahead = FVector::CrossProduct(Right, FVector::UpVector);
			return !Right.IsNearlyZero();
		}

		FVector Of(const GTPArms::FVec& V) const { return Ahead * V.A + Right * V.R + Up * V.U; }
		GTPArms::FVec From(const FVector& V) const
		{
			return {static_cast<float>(FVector::DotProduct(V, Ahead)), static_cast<float>(FVector::DotProduct(V, Right)), static_cast<float>(FVector::DotProduct(V, Up))};
		}
	};

	/** The turn that takes one pair of directions to another; the first of each is kept exactly. */
	static FQuat Between(const FVector& FromMain, const FVector& FromOther, const FVector& ToMain, const FVector& ToOther)
	{
		return FRotationMatrix::MakeFromXZ(ToMain, ToOther).ToQuat() * FRotationMatrix::MakeFromXZ(FromMain, FromOther).ToQuat().Inverse();
	}

	static void Mix(FPoseContext& Output, FCompactPoseBoneIndex Index, const FQuat& Above, const FQuat& Wanted, float Part)
	{
		FTransform& Own = Output.Pose[Index];
		Own.SetRotation(FQuat::Slerp(Own.GetRotation(), Above.Inverse() * Wanted, Part).GetNormalized());
	}

	/** Bends an arm to where the gesture has its hand (GTPArms::Reach), for Part of the way from what the loop does with it. */
	void Reach(FPoseContext& Output, const FBody& Body, int32 Side, const GTPArms::FArm& Arm, float Part)
	{
		static const FName Names[2][8] = {
			{FName(TEXT("upperarm_l")), FName(TEXT("lowerarm_l")), FName(TEXT("hand_l")), FName(TEXT("middle_01_l")), FName(TEXT("index_01_l")), FName(TEXT("pinky_01_l")),
				FName(TEXT("lowerarm_twist_01_l")), FName(TEXT("lowerarm_twist_02_l"))},
			{FName(TEXT("upperarm_r")), FName(TEXT("lowerarm_r")), FName(TEXT("hand_r")), FName(TEXT("middle_01_r")), FName(TEXT("index_01_r")), FName(TEXT("pinky_01_r")),
				FName(TEXT("lowerarm_twist_01_r")), FName(TEXT("lowerarm_twist_02_r"))}};
		static const FName From[2] = {FName(TEXT("head")), FName(TEXT("pelvis"))};
		const FCompactPoseBoneIndex UpperBone = Find(Output, Names[Side][0]);
		const FCompactPoseBoneIndex LowerBone = Find(Output, Names[Side][1]);
		const FCompactPoseBoneIndex HandBone = Find(Output, Names[Side][2]);
		if (!UpperBone.IsValid() || !LowerBone.IsValid() || !HandBone.IsValid())
		{
			return;
		}
		const FTransform Upper = PlaceOf(Output, UpperBone);
		const FTransform Lower = PlaceOf(Output, LowerBone);
		const FTransform Hand = PlaceOf(Output, HandBone);
		const FVector Shoulder = Upper.GetLocation();
		const FVector UpperWas = Lower.GetLocation() - Shoulder;
		const FVector LowerWas = Hand.GetLocation() - Lower.GetLocation();
		const float UpperLong = static_cast<float>(UpperWas.Size());
		const float LowerLong = static_cast<float>(LowerWas.Size());
		if (UpperLong < 1.f || LowerLong < 1.f)
		{
			return;
		}
		// The axis an elbow bends about is the forearm's own, whatever the pose: read where the loop bends it enough.
		const FVector Across = FVector::CrossProduct(UpperWas / UpperLong, LowerWas / LowerLong);
		if (Hinge[Side].IsNearlyZero() && Across.Size() > 0.12)
		{
			const FVector Own = Lower.GetRotation().UnrotateVector(Across.GetSafeNormal());
			const FVector Size = Own.GetAbs();
			const int32 Axis = Size.X > Size.Y && Size.X > Size.Z ? 0 : (Size.Y > Size.Z ? 1 : 2);
			Hinge[Side] = Own;
			if (Size[Axis] > 0.85)
			{
				Hinge[Side] = FVector::ZeroVector;
				Hinge[Side][Axis] = Own[Axis] > 0.0 ? 1.0 : -1.0;
			}
		}
		if (Hinge[Side].IsNearlyZero())
		{
			return;
		}
		const FVector HingeWas = Lower.GetRotation().RotateVector(Hinge[Side]);
		// The gestures are written for an arm of 52 cm.
		const float Size = (UpperLong + LowerLong) / 52.f;
		FVector Start = Shoulder;
		// What is counted from the head turns with it: a hand at the ear stays there, it was on the cheek when he looked aside.
		FBody Frame = Body;
		if (Arm.From != GTPArms::EFrom::Shoulder)
		{
			const FCompactPoseBoneIndex Bone = Find(Output, From[Arm.From == GTPArms::EFrom::Head ? 0 : 1]);
			if (!Bone.IsValid())
			{
				return;
			}
			Start = PlaceOf(Output, Bone).GetLocation();
			Frame = Arm.From == GTPArms::EFrom::Head ? Body.Along(Output, Bone) : Body;
		}
		const GTPArms::FBent Bent = GTPArms::Reach({}, Body.From(Start - Shoulder + Frame.Of(Arm.Wrist * Size)), UpperLong, LowerLong, Arm.Elbow);
		const FVector UpperTo = Body.Of(Bent.Elbow);
		const FVector LowerTo = Body.Of(Bent.Wrist - Bent.Elbow);
		const FVector HingeTo = FVector::CrossProduct(UpperTo, LowerTo).GetSafeNormal();
		if (HingeTo.IsNearlyZero())
		{
			return;
		}
		const FQuat UpperNow = Between(UpperWas, HingeWas, UpperTo, HingeTo) * Upper.GetRotation();
		const FQuat LowerNow = Between(LowerWas, HingeWas, LowerTo, HingeTo) * Lower.GetRotation();
		// The hand: which way its fingers point and its palm looks, read on the knuckles.
		FQuat HandNow = LowerNow * Lower.GetRotation().Inverse() * Hand.GetRotation();
		const FCompactPoseBoneIndex Middle = Find(Output, Names[Side][3]);
		const FCompactPoseBoneIndex Index = Find(Output, Names[Side][4]);
		const FCompactPoseBoneIndex Little = Find(Output, Names[Side][5]);
		if (Middle.IsValid() && Index.IsValid() && Little.IsValid())
		{
			const FVector Fingers = PlaceOf(Output, Middle).GetLocation() - Hand.GetLocation();
			const FVector Knuckles = PlaceOf(Output, Little).GetLocation() - PlaceOf(Output, Index).GetLocation();
			const FVector Palm = FVector::CrossProduct(Fingers, Knuckles) * (Side == 1 ? -1.0 : 1.0);
			if (!Palm.IsNearlyZero())
			{
				HandNow = Between(Fingers, Palm, Frame.Of(Arm.Fingers), Frame.Of(Arm.Palm)) * Hand.GetRotation();
			}
		}
		// The forearm shares the turn of the wrist, more of it nearer the hand.
		const FQuat Turned = (LowerNow.Inverse() * HandNow) * (Lower.GetRotation().Inverse() * Hand.GetRotation()).Inverse();
		const FVector Along = Lower.GetRotation().UnrotateVector(LowerWas / LowerLong);
		const double Twist = FMath::UnwindRadians(Turned.GetTwistAngle(Along));
		for (int32 Each = 6; Each < 8; ++Each)
		{
			const FCompactPoseBoneIndex Bone = Find(Output, Names[Side][Each]);
			if (Bone.IsValid() && Output.Pose.GetBoneContainer().GetParentBoneIndex(Bone) == LowerBone)
			{
				FTransform& Own = Output.Pose[Bone];
				const double Share = FMath::Clamp(FVector::DotProduct(Own.GetLocation(), Along) / LowerLong, 0.0, 1.0);
				Own.SetRotation((FQuat(Along, Twist * Share * Part) * Own.GetRotation()).GetNormalized());
			}
		}
		const FCompactPoseBoneIndex Above = Output.Pose.GetBoneContainer().GetParentBoneIndex(UpperBone);
		Mix(Output, UpperBone, Above.IsValid() ? PlaceOf(Output, Above).GetRotation() : FQuat::Identity, UpperNow, Part);
		Mix(Output, LowerBone, UpperNow, LowerNow, Part);
		Mix(Output, HandBone, LowerNow, HandNow, Part);
		if (Arm.Curl > 0.f)
		{
			Close(Output, Side, Frame.Of(Arm.Fingers).GetSafeNormal(), Frame.Of(Arm.Palm), Arm.Curl * Part);
		}
	}

	/** Closes the four fingers of a hand towards its palm, joint after joint, on top of what the loop does with them. */
	static void Close(FPoseContext& Output, int32 Side, const FVector& Fingers, const FVector& Palm, float Curl)
	{
		static const FName Joints[2][3][4] = {
			{{FName(TEXT("index_01_l")), FName(TEXT("middle_01_l")), FName(TEXT("ring_01_l")), FName(TEXT("pinky_01_l"))},
				{FName(TEXT("index_02_l")), FName(TEXT("middle_02_l")), FName(TEXT("ring_02_l")), FName(TEXT("pinky_02_l"))},
				{FName(TEXT("index_03_l")), FName(TEXT("middle_03_l")), FName(TEXT("ring_03_l")), FName(TEXT("pinky_03_l"))}},
			{{FName(TEXT("index_01_r")), FName(TEXT("middle_01_r")), FName(TEXT("ring_01_r")), FName(TEXT("pinky_01_r"))},
				{FName(TEXT("index_02_r")), FName(TEXT("middle_02_r")), FName(TEXT("ring_02_r")), FName(TEXT("pinky_02_r"))},
				{FName(TEXT("index_03_r")), FName(TEXT("middle_03_r")), FName(TEXT("ring_03_r")), FName(TEXT("pinky_03_r"))}}};
		static constexpr float Degrees[3] = {50.f, 60.f, 35.f};
		const FVector Axis = FVector::CrossProduct(Fingers, Palm).GetSafeNormal();
		if (Axis.IsNearlyZero())
		{
			return;
		}
		for (int32 Joint = 0; Joint < 3; ++Joint)
		{
			const FQuat Bends(Axis, FMath::DegreesToRadians(static_cast<double>(Degrees[Joint] * Curl)));
			for (int32 Finger = 0; Finger < 4; ++Finger)
			{
				Turn(Output, Joints[Side][Joint][Finger], Bends);
			}
		}
	}

	/** Takes the hips back and down onto a seat (GTPSeat::HipsAt) and bends the legs to the feet, which stay on the ground. */
	void Sit(FPoseContext& Output) const
	{
		static const FName Pelvis(TEXT("pelvis"));
		static const FName Names[2][4] = {{FName(TEXT("thigh_l")), FName(TEXT("calf_l")), FName(TEXT("foot_l")), FName(TEXT("ball_l"))},
			{FName(TEXT("thigh_r")), FName(TEXT("calf_r")), FName(TEXT("foot_r")), FName(TEXT("ball_r"))}};
		const FCompactPoseBoneIndex HipBone = Find(Output, Pelvis);
		FBody Body;
		Body.Ahead = SeatAhead.GetSafeNormal2D();
		Body.Right = FVector::CrossProduct(FVector::UpVector, Body.Ahead);
		if (!HipBone.IsValid() || Body.Ahead.IsNearlyZero())
		{
			return;
		}
		struct FLeg
		{
			FCompactPoseBoneIndex Bones[3] = {FCompactPoseBoneIndex(INDEX_NONE), FCompactPoseBoneIndex(INDEX_NONE), FCompactPoseBoneIndex(INDEX_NONE)};
			FTransform Was[3];
			FVector Toes = FVector::ForwardVector;
		};
		FLeg Legs[2];
		for (int32 Side = 0; Side < 2; ++Side)
		{
			FLeg& Leg = Legs[Side];
			for (int32 Each = 0; Each < 3; ++Each)
			{
				Leg.Bones[Each] = Find(Output, Names[Side][Each]);
				if (!Leg.Bones[Each].IsValid())
				{
					return;
				}
				Leg.Was[Each] = PlaceOf(Output, Leg.Bones[Each]);
			}
			const FCompactPoseBoneIndex Ball = Find(Output, Names[Side][3]);
			const FVector Toes = Ball.IsValid() ? (PlaceOf(Output, Ball).GetLocation() - Leg.Was[2].GetLocation()).GetSafeNormal2D() : FVector::ZeroVector;
			Leg.Toes = Toes.IsNearlyZero() ? Body.Ahead : Toes;
		}
		const GTPSeat::FHips Hips = GTPSeat::HipsAt(SeatPart);
		FTransform Place = PlaceOf(Output, HipBone);
		GTPArms::FVec At = Body.From(Place.GetLocation());
		At.A += -At.A * Hips.Down - SeatBack * Hips.Back;
		At.R -= At.R * Hips.Down;
		At.U += (SeatHeight + GTPSeat::Flesh - At.U) * Hips.Down;
		Place.SetLocation(Body.Of(At));
		// Half of the way he leans on the seat is in his hips, the rest in his back.
		const FQuat Bend(Body.Right, FMath::DegreesToRadians(0.25f * Rest.Lean));
		const FQuat Tilt(Body.Ahead, FMath::DegreesToRadians(-0.5f * Rest.Aside));
		Place.SetRotation((FQuat(Body.Right, FMath::DegreesToRadians(Hips.Lean + 0.5f * Rest.Lean)) * Place.GetRotation()).GetNormalized());
		const FCompactPoseBoneIndex Above = Output.Pose.GetBoneContainer().GetParentBoneIndex(HipBone);
		Output.Pose[HipBone] = Above.IsValid() ? Place.GetRelativeTransform(PlaceOf(Output, Above)) : Place;
		static const FName Back[2] = {FName(TEXT("spine_02")), FName(TEXT("spine_04"))};
		for (const FName& Bone : Back)
		{
			Turn(Output, Bone, Tilt * Bend);
		}
		// The legs of the loop until he begins to go down.
		const float Part = FMath::Min(1.f, SeatPart * 6.f);
		for (int32 Side = 0; Side < 2; ++Side)
		{
			const FLeg& Leg = Legs[Side];
			const float Hand = Side == 0 ? -1.f : 1.f;
			const FVector ThighWas = Leg.Was[1].GetLocation() - Leg.Was[0].GetLocation();
			const FVector ShinWas = Leg.Was[2].GetLocation() - Leg.Was[1].GetLocation();
			const float ThighLong = static_cast<float>(ThighWas.Size());
			const float ShinLong = static_cast<float>(ShinWas.Size());
			if (ThighLong < 1.f || ShinLong < 1.f)
			{
				continue;
			}
			// One foot a little before the other, both a little apart.
			GTPArms::FVec Ankle = Body.From(Leg.Was[2].GetLocation());
			const GTPArms::FVec Hip = Body.From(PlaceOf(Output, Leg.Bones[0]).GetLocation());
			Ankle.R += (Hand * (11.f + Rest.Out[Side]) - Ankle.R) * Hips.Down;
			const float Wanted = Hand * 3.f + Rest.Ahead[Side];
			Ankle.A += ((Rest.Ahead[Side] > 0.f ? FMath::Max(Hand * 3.f, GTPSeat::AnkleAhead(Wanted, Hip.A, Hip.U - Ankle.U, Hip.R - Ankle.R, ThighLong + ShinLong)) : Wanted) - Ankle.A) * Hips.Down;
			Ankle.U += Rest.Lift[Side];
			const GTPArms::FVec Knees{1.f, Hand * 0.12f, 0.f};
			const GTPArms::FBent Bent = GTPArms::Reach(Hip, Ankle, ThighLong, ShinLong, Knees);
			const FVector ThighTo = Body.Of(Bent.Elbow - Hip);
			const FVector ShinTo = Body.Of(Bent.Wrist - Bent.Elbow);
			const FVector Line = Body.Of(Bent.Wrist - Hip).GetSafeNormal();
			// The axis of a knee points to his right: read on the toes before, on the plane of the leg after.
			const FVector HingeWas = FVector::CrossProduct(FVector::UpVector, Leg.Toes);
			const FVector HingeTo = FVector::CrossProduct(Body.Of(Knees), Line).GetSafeNormal();
			if (HingeTo.IsNearlyZero())
			{
				continue;
			}
			const FQuat ThighNow = Between(ThighWas, HingeWas, ThighTo, HingeTo) * Leg.Was[0].GetRotation();
			const FQuat ShinNow = Between(ShinWas, HingeWas, ShinTo, HingeTo) * Leg.Was[1].GetRotation();
			const FBoneContainer& Bones = Output.Pose.GetBoneContainer();
			const FCompactPoseBoneIndex Carries = Bones.GetParentBoneIndex(Leg.Bones[0]);
			Mix(Output, Leg.Bones[0], Carries.IsValid() ? PlaceOf(Output, Carries).GetRotation() : FQuat::Identity, ThighNow, Part);
			Mix(Output, Leg.Bones[1], PlaceOf(Output, Bones.GetParentBoneIndex(Leg.Bones[1])).GetRotation(), ShinNow, Part);
			// The foot stays flat, as the loop has it.
			Mix(Output, Leg.Bones[2], PlaceOf(Output, Bones.GetParentBoneIndex(Leg.Bones[2])).GetRotation(), Leg.Was[2].GetRotation(), 1.f);
		}
	}

	/**
	 * The hips over the leg that carries him (GTPTalkLife.h), or lower for a moment (GTPStagger.h); the feet stay where the
	 * loops have them, FootOff from there, and the legs bend to them: the one that carries nothing by itself.
	 */
	void Stand(FPoseContext& Output) const
	{
		static const FName Names[3] = {FName(TEXT("pelvis")), FName(TEXT("foot_l")), FName(TEXT("foot_r"))};
		const FCompactPoseBoneIndex HipBone = Find(Output, Names[0]);
		const FCompactPoseBoneIndex Feet[2] = {Find(Output, Names[1]), Find(Output, Names[2])};
		const FVector Before = StandAhead.GetSafeNormal2D();
		if (!HipBone.IsValid() || !Feet[0].IsValid() || !Feet[1].IsValid() || Before.IsNearlyZero())
		{
			return;
		}
		const FTransform Was[2] = {PlaceOf(Output, Feet[0]), PlaceOf(Output, Feet[1])};
		const FVector Right = FVector::CrossProduct(FVector::UpVector, Before);
		FTransform Place = PlaceOf(Output, HipBone);
		Place.SetLocation(Place.GetLocation() + Right * Stance.Aside - FVector::UpVector * (Stance.Down + HipsDown));
		// The side that carries him is the higher one.
		Place.SetRotation((FQuat(Before, FMath::DegreesToRadians(Stance.Roll)) * Place.GetRotation()).GetNormalized());
		const FCompactPoseBoneIndex Above = Output.Pose.GetBoneContainer().GetParentBoneIndex(HipBone);
		Output.Pose[HipBone] = Above.IsValid() ? Place.GetRelativeTransform(PlaceOf(Output, Above)) : Place;
		for (int32 Side = 0; Side < 2; ++Side)
		{
			BendLeg(Output, Side, Was[Side].GetLocation() + FootOff[Side], Was[Side].GetRotation());
		}
	}

	/** And his back: upright over hips that are not, and with what he says. His head stays level and looks where it looked. */
	void LeanWithStance(FPoseContext& Output) const
	{
		static const FName Backs[2] = {FName(TEXT("spine_02")), FName(TEXT("spine_04"))};
		static const FName Heads[2] = {FName(TEXT("neck_01")), FName(TEXT("head"))};
		const FVector Before = StandAhead.GetSafeNormal2D();
		if (Before.IsNearlyZero())
		{
			return;
		}
		const FVector Right = FVector::CrossProduct(FVector::UpVector, Before);
		const auto Round = [&Before, &Right](float Lean, float Yaw, float Over)
		{
			return FQuat(FVector::UpVector, FMath::DegreesToRadians(Yaw)) * FQuat(Right, FMath::DegreesToRadians(Lean)) * FQuat(Before, FMath::DegreesToRadians(-Over));
		};
		// About the way to his right a positive angle leans forward (as in Sit), about the way ahead it lifts his right side.
		for (const FName& Bone : Backs)
		{
			Turn(Output, Bone, Round(0.5f * Stance.Lean, 0.5f * Stance.Turn, 0.5f * (Stance.Roll + Stance.Tilt)));
		}
		for (const FName& Bone : Heads)
		{
			Turn(Output, Bone, Round(-0.35f * Stance.Lean + 0.5f * Stance.Nod, -0.5f * Stance.Turn, -0.4f * Stance.Tilt));
		}
	}

	/** Bends a leg so that its foot is Off from where the loops have it, turned as they have it (GTPFootHold::Leg). */
	static void HoldFoot(FPoseContext& Output, int32 Side, const FVector& Off)
	{
		static const FName Feet[2] = {FName(TEXT("foot_l")), FName(TEXT("foot_r"))};
		const FCompactPoseBoneIndex Foot = Find(Output, Feet[Side]);
		if (Foot.IsValid())
		{
			const FTransform Was = PlaceOf(Output, Foot);
			BendLeg(Output, Side, Was.GetLocation() + Off, Was.GetRotation());
		}
	}

	/** Bends a leg so that its ankle is at To, or as near as it goes, and its foot turned as Flat. */
	static void BendLeg(FPoseContext& Output, int32 Side, const FVector& To, const FQuat& Flat)
	{
		static const FName Names[2][4] = {{FName(TEXT("thigh_l")), FName(TEXT("calf_l")), FName(TEXT("foot_l")), FName(TEXT("ball_l"))},
			{FName(TEXT("thigh_r")), FName(TEXT("calf_r")), FName(TEXT("foot_r")), FName(TEXT("ball_r"))}};
		FCompactPoseBoneIndex Bones[4] = {FCompactPoseBoneIndex(INDEX_NONE), FCompactPoseBoneIndex(INDEX_NONE), FCompactPoseBoneIndex(INDEX_NONE), FCompactPoseBoneIndex(INDEX_NONE)};
		FTransform Was[4];
		for (int32 Each = 0; Each < 4; ++Each)
		{
			Bones[Each] = Find(Output, Names[Side][Each]);
			if (!Bones[Each].IsValid())
			{
				return;
			}
			Was[Each] = PlaceOf(Output, Bones[Each]);
		}
		const auto Of = [](const FVector& V) { return GTPArms::FVec{static_cast<float>(V.X), static_cast<float>(V.Y), static_cast<float>(V.Z)}; };
		const auto Back = [](const GTPArms::FVec& V) { return FVector(V.A, V.R, V.U); };
		const FVector Hip = Was[0].GetLocation(), Knee = Was[1].GetLocation(), Ankle = Was[2].GetLocation();
		if ((Knee - Hip).Size() < 1.0 || (Ankle - Knee).Size() < 1.0)
		{
			return;
		}
		const GTPArms::FBent Bent = GTPFootHold::Leg(Of(Hip), Of(Knee), Of(Ankle), Of(To), Of((Was[3].GetLocation() - Ankle).GetSafeNormal2D()));
		const FVector KneeTo = Back(Bent.Elbow), AnkleTo = Back(Bent.Wrist);
		const FQuat Thigh = FQuat::FindBetweenVectors(Knee - Hip, KneeTo - Hip) * Was[0].GetRotation();
		const FQuat Shin = FQuat::FindBetweenVectors(Ankle - Knee, AnkleTo - KneeTo) * Was[1].GetRotation();
		const FCompactPoseBoneIndex Above = Output.Pose.GetBoneContainer().GetParentBoneIndex(Bones[0]);
		Mix(Output, Bones[0], Above.IsValid() ? PlaceOf(Output, Above).GetRotation() : FQuat::Identity, Thigh, 1.f);
		Mix(Output, Bones[1], PlaceOf(Output, Output.Pose.GetBoneContainer().GetParentBoneIndex(Bones[1])).GetRotation(), Shin, 1.f);
		Mix(Output, Bones[2], PlaceOf(Output, Output.Pose.GetBoneContainer().GetParentBoneIndex(Bones[2])).GetRotation(), Flat, 1.f);
	}

	/** Turns a bone, and all it carries, in the directions of the body. */
	static void Turn(FPoseContext& Output, const FName& Bone, const FQuat& Round)
	{
		const FCompactPoseBoneIndex Index = Find(Output, Bone);
		if (!Index.IsValid())
		{
			return;
		}
		const FBoneContainer& Bones = Output.Pose.GetBoneContainer();
		FQuat Above = FQuat::Identity;
		for (FCompactPoseBoneIndex Parent = Bones.GetParentBoneIndex(Index); Parent.IsValid(); Parent = Bones.GetParentBoneIndex(Parent))
		{
			Above = Output.Pose[Parent].GetRotation() * Above;
		}
		FTransform& Own = Output.Pose[Index];
		Own.SetRotation((Above.Inverse() * Round * Above * Own.GetRotation()).GetNormalized());
	}

	float HeadYaw = 0.f;
	float ShoulderYaw = 0.f;
	FVector FootOff[2] = {FVector::ZeroVector, FVector::ZeroVector};
	bool bStance = false;
	GTPTalkLife::FStance Stance;
	FVector StandAhead = FVector::ForwardVector;
	float HipsDown = 0.f;
	bool bFlinches = false;
	float BlowBack[2] = {0.f, 0.f};
	float BlowHead[2] = {0.f, 0.f};
	float BlowTurn = 0.f;
	float SeatPart = 0.f;
	float SeatBack = 0.f;
	float SeatHeight = 0.f;
	FVector SeatAhead = FVector::ForwardVector;
	GTPSeat::FRest Rest;
	bool bGestures = false;
	GTPArms::FPose Gesture;
	float ArmPart[2] = {0.f, 0.f};
	float HeadPart = 0.f;
	/** The axis each elbow bends about, in the forearm's own space; zero until a loop showed it. */
	FVector Hinge[2] = {FVector::ZeroVector, FVector::ZeroVector};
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
	Gestures.Forget();
	Sitting.Forget();
	Blows.Forget();
	Standing = GTPTalkLife::FStanding();
	HipsDown = 0.f;
	HeadYaw = 0.f;
	FootOff[0] = FootOff[1] = FVector::ZeroVector;
	Asked = nullptr;
}
