#include "GTPCombatMelee.h"

#include "GTPCombat.h"
#include "GTPCombatAudio.h"
#include "GTPHealth.h"
#include "GTPPedestrians.h"
#include "GTPThreat.h"
#include "Animation/AnimInstance.h"
#include "Animation/AnimMontage.h"
#include "Animation/AnimSequence.h"
#include "CollisionQueryParams.h"
#include "Components/CapsuleComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/OverlapResult.h"
#include "Engine/SkeletalMesh.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/Character.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GTPLog.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "ReferenceSkeleton.h"

#include <cstring>

namespace GTPMeleeLocal
{
/** Where a body stands: a character's location is its middle, a passer-by's is between his feet. */
static FVector FeetOf(const AActor& Body)
{
	const ACharacter* Character = Cast<ACharacter>(&Body);
	const UCapsuleComponent* Capsule = Character ? Character->GetCapsuleComponent() : nullptr;
	return Body.GetActorLocation() - FVector(0.0, 0.0, Capsule ? Capsule->GetScaledCapsuleHalfHeight() : 0.0);
}

/** How far At is off the way Body faces, seen from above (degrees). */
static float SideOf(const AActor& Body, const FVector& At)
{
	const FVector To = At - Body.GetActorLocation();
	return static_cast<float>(FMath::FindDeltaAngleDegrees(static_cast<double>(Body.GetActorRotation().Yaw), FMath::RadiansToDegrees(FMath::Atan2(To.Y, To.X))));
}

static GTPSeatPose::FBone ToBone(const FTransform& T)
{
	const FQuat Q = T.GetRotation();
	const FVector P = T.GetLocation();
	return {{P.X, P.Y, P.Z}, {Q.X, Q.Y, Q.Z, Q.W}};
}

static GTPPunchPose::EPart PartOf(const FString& Bone)
{
	if (Bone.StartsWith(TEXT("upperarm_")) && Bone.Len() == 10)
	{
		return GTPPunchPose::EPart::Arm;
	}
	const bool bTrunk = Bone == TEXT("head") || (Bone.StartsWith(TEXT("spine_0")) && Bone.Len() == 8) || (Bone.StartsWith(TEXT("neck_0")) && Bone.Len() == 7);
	return bTrunk ? GTPPunchPose::EPart::Trunk : GTPPunchPose::EPart::Follows;
}

/** How fast he comes, over the ground. -RunningBlows=0: as if he stood, whatever his speed (a blow in the back knocks out). */
static float SpeedOf(const AActor& Striker)
{
	static const bool bCounts = [] {
		int32 Value = 1;
		FParse::Value(FCommandLine::Get(), TEXT("RunningBlows="), Value);
		return Value != 0;
	}();
	return bCounts ? static_cast<float>(Striker.GetVelocity().Size2D()) : 0.f;
}
} // namespace GTPMeleeLocal

UGTPCombatMeleeComponent::UGTPCombatMeleeComponent()
{
	PrimaryComponentTick.bCanEverTick = true;
	PrimaryComponentTick.bStartWithTickEnabled = false;
}

void UGTPCombatMeleeComponent::BeginPlay()
{
	Super::BeginPlay();
	FString Missing;
	for (const FGTPPunch& Punch : Punches)
	{
		UAnimSequence* Clip = Cast<UAnimSequence>(Punch.Clip.TryLoad());
		if (!Clip || Clip->IsValidAdditive())
		{
			Missing += FString::Printf(TEXT(" %s%s"), *Punch.Clip.ToString(), Clip ? TEXT(" (additive)") : TEXT(""));
			continue;
		}
		// Seen on the arms and the trunk only: the player keeps walking (in memory, the asset is not changed on disk).
		Clip->bEnableRootMotion = false;
		LoadedPunches.Add(Clip);
	}
	LoadedGuard = FindGuardClip();
	if (LoadedPunches.Num() > 0)
	{
		// Time to see the arm go before the blow lands.
		GTPMelee::FSettings Seen;
		Seen.WindupSeconds = PunchLandsIn;
		Seen.HeavyWindupSeconds = HeavyLandsIn;
		Fighter = GTPMelee::FFighter(Seen);
	}
	GTP_TRACE(LogGTPCombat, TEXT("melee: %d of %d punches loaded, guard %s%s%s"), LoadedPunches.Num(), Punches.Num(), LoadedGuard ? *LoadedGuard->GetName() : TEXT("none"), Missing.IsEmpty() ? TEXT("") : TEXT(", missing:"), *Missing);
}

void UGTPCombatMeleeComponent::EndPlay(const EEndPlayReason::Type EndPlayReason)
{
	const ACharacter* Body = Cast<ACharacter>(GetOwner());
	USkeletalMeshComponent* Skin = Body ? Body->GetMesh() : nullptr;
	if (Skin && TrunkHandle.IsValid())
	{
		Skin->UnregisterOnBoneTransformsFinalizedDelegate(TrunkHandle);
	}
	TrunkHandle.Reset();
	Super::EndPlay(EndPlayReason);
}

int32 UGTPCombatMeleeComponent::CountPunches()
{
	// Asked by the menus too, before any player is there: looked up once, a missing clip does not come back.
	static int32 Count = INDEX_NONE;
	if (Count == INDEX_NONE)
	{
		Count = 0;
		for (const FGTPPunch& Punch : GetDefault<UGTPCombatMeleeComponent>()->Punches)
		{
			Count += Cast<UAnimSequence>(Punch.Clip.TryLoad()) ? 1 : 0;
		}
	}
	return Count;
}

const char* UGTPCombatMeleeComponent::HelpKey(const char* Action)
{
	if (std::strcmp(Action, "controls.fire") == 0 && CountPunches() == 0)
	{
		return "controls.fire_gun";
	}
	return std::strcmp(Action, "controls.aim") == 0 && FindGuardClip() ? "controls.aim_guard" : Action;
}

UAnimSequence* UGTPCombatMeleeComponent::FindGuardClip()
{
	static bool bMissing = false;
	const FSoftObjectPath& Path = GetDefault<UGTPCombatMeleeComponent>()->GuardClip;
	if (bMissing || Path.IsNull())
	{
		return nullptr;
	}
	UAnimSequence* Clip = Cast<UAnimSequence>(Path.TryLoad());
	bMissing = !Clip || Clip->IsValidAdditive();
	return bMissing ? nullptr : Clip;
}

void UGTPCombatMeleeComponent::ShowGuard()
{
	const ACharacter* Body = Cast<ACharacter>(GetOwner());
	UAnimInstance* Anim = Body && Body->GetMesh() ? Body->GetMesh()->GetAnimInstance() : nullptr;
	if (!LoadedGuard || !Anim)
	{
		return;
	}
	UAnimMontage* Held = HeldGuard.Get();
	const bool bHeld = Held && Anim->Montage_IsActive(Held);
	if (IsGuarding() && !bHeld)
	{
		LoadedGuard->bEnableRootMotion = false;
		const bool bLayer = Anim->GetSlotNodeGlobalWeight(PunchSlot) > 0.f;
		const FName Slot = bLayer ? PunchSlot : FName(TEXT("DefaultSlot"));
		// All but stopped at that moment of the clip: it lasts for minutes, and is taken again if he outlasts it.
		HeldGuard = Anim->PlaySlotAnimationAsDynamicMontage(LoadedGuard, Slot, 0.12f, 0.2f, 0.001f, 1, 0.f, FMath::Clamp(GuardSeconds, 0.f, LoadedGuard->GetPlayLength() - 0.05f));
		GTP_TRACE(LogGTPCombat, TEXT("melee: guard %s, %s held at %.2f s, slot %s"), HeldGuard.IsValid() ? TEXT("up") : TEXT("NOT SHOWN"), *LoadedGuard->GetName(), GuardSeconds, *Slot.ToString());
	}
	else if (!IsGuarding() && bHeld)
	{
		// A blow takes the arms over by itself; anything else lets them down.
		Anim->Montage_Stop(0.2f, Held);
		HeldGuard.Reset();
	}
}

bool UGTPCombatMeleeComponent::PlayPunch(ACharacter& Body, int32 Index, float LandsIn)
{
	const UGTPCombatMeleeComponent* Default = GetDefault<UGTPCombatMeleeComponent>();
	const FGTPPunch* Punch = Default->Punches.IsValidIndex(Index) ? &Default->Punches[Index] : nullptr;
	// In memory since the player came (BeginPlay): nothing is read from the disk in the middle of a fight.
	UAnimSequence* Clip = Punch ? Cast<UAnimSequence>(Punch->Clip.ResolveObject()) : nullptr;
	UAnimInstance* Anim = Body.GetMesh() ? Body.GetMesh()->GetAnimInstance() : nullptr;
	if (!Clip || !Anim || Clip->IsValidAdditive())
	{
		return false;
	}
	const float Length = Clip->GetPlayLength();
	const GTPMelee::FPunchFit Fit = GTPMelee::FitPunch(Length, Punch->HitSeconds, LandsIn, 0.35f, Punch->PlayRate);
	const bool bLayer = Anim->GetSlotNodeGlobalWeight(Default->PunchSlot) > 0.f;
	const FName Slot = bLayer ? Default->PunchSlot : FName(TEXT("DefaultSlot"));
	// The end of the clip is left out by blending out sooner: that time is counted from its end, at the speed played.
	const UAnimMontage* Montage = Anim->PlaySlotAnimationAsDynamicMontage(Clip, Slot, 0.1f, 0.2f, Fit.Rate, 1, FMath::Max(0.2f, (Length - Fit.To) / Fit.Rate), Fit.From);
	GTP_TRACE(LogGTPCombat, TEXT("melee: punch %d %s by %s: %s from %.2f to %.2f s of %.2f at %.2f, slot %s, blow in %.2f s"), Index + 1, Montage ? TEXT("played") : TEXT("NOT PLAYED"),
		*Body.GetName(), *Clip->GetName(), Fit.From, Fit.To, Length, Fit.Rate, *Slot.ToString(), LandsIn);
	return Montage != nullptr;
}

void UGTPCombatMeleeComponent::ShowPunch()
{
	ACharacter* Body = Cast<ACharacter>(GetOwner());
	const int32 Index = Fighter.GetComboIndex();
	const GTPMelee::FSettings& Rules = Fighter.GetSettings();
	if (Body && PlayPunch(*Body, Index, Index == Rules.ComboLength - 1 ? Rules.HeavyWindupSeconds : Rules.WindupSeconds))
	{
		WatchTrunk();
		WatchedPunch = Index;
		PunchStart = GetWorld()->GetTimeSeconds();
		FistFurthest = 0.f;
		FistFurthestAt = 0.f;
		BlowAt = -1.f;
	}
	else
	{
		PlayClip(*FString::Printf(TEXT("AM_Punch_%d"), Index + 1));
	}
}

void UGTPCombatMeleeComponent::WatchFist(bool bBlowLands)
{
	const ACharacter* Body = Cast<ACharacter>(GetOwner());
	const USkeletalMeshComponent* Skin = Body ? Body->GetMesh() : nullptr;
	if (WatchedPunch == INDEX_NONE || !Skin)
	{
		return;
	}
	const float At = static_cast<float>(GetWorld()->GetTimeSeconds() - PunchStart);
	BlowAt = bBlowLands ? At : BlowAt;
	for (const FName Hand : {FName(TEXT("hand_l")), FName(TEXT("hand_r"))})
	{
		const float Ahead = static_cast<float>(FVector::DotProduct(Skin->GetSocketLocation(Hand) - Skin->GetSocketLocation(TEXT("pelvis")), Body->GetActorForwardVector()));
		if (Ahead > FistFurthest)
		{
			FistFurthest = Ahead;
			FistFurthestAt = At;
			FurthestHand = Hand;
		}
	}
	if (At >= 0.45f || Fighter.GetPhase() == GTPMelee::EPhase::Idle)
	{
		GTP_TRACE(LogGTPCombat, TEXT("melee: punch %d seen: %s furthest %.2f s after the click, %.0f cm ahead; the blow landed at %.2f s"), WatchedPunch + 1,
			*FurthestHand.ToString(), FistFurthestAt, FistFurthest, BlowAt);
		WatchedPunch = INDEX_NONE;
	}
}

void UGTPCombatMeleeComponent::WatchTrunk()
{
	const ACharacter* Body = Cast<ACharacter>(GetOwner());
	USkeletalMeshComponent* Skin = Body ? Body->GetMesh() : nullptr;
	if (Skin && Body->IsPlayerControlled() && !TrunkHandle.IsValid())
	{
		TrunkHandle = Skin->RegisterOnBoneTransformsFinalizedDelegate(FSimpleDelegate::CreateUObject(this, &UGTPCombatMeleeComponent::StandUpright));
	}
}

void UGTPCombatMeleeComponent::StandUpright()
{
	static const bool bOn = []
	{
		int32 Switch = 1;
		FParse::Value(FCommandLine::Get(), TEXT("PunchUpright="), Switch);
		return Switch != 0;
	}();
	const ACharacter* Body = Cast<ACharacter>(GetOwner());
	USkeletalMeshComponent* Skin = Body ? Body->GetMesh() : nullptr;
	const USkeletalMesh* Asset = Skin ? Skin->GetSkeletalMeshAsset() : nullptr;
	const UAnimInstance* Anim = Skin ? Skin->GetAnimInstance() : nullptr;
	if (!Asset || !Anim)
	{
		return;
	}
	GTPPunchPose::FSettings Rules;
	Rules.MostDeg = FMath::Clamp(static_cast<double>(PunchLeanMostDeg), 1.0, 90.0);
	Rules.FreeDeg = FMath::Min(Rules.FreeDeg, Rules.MostDeg * 0.5);
	const float Speed = static_cast<float>(Body->GetVelocity().Size2D());
	// The guard plays in the same layer: held on the run, it is kept upright too.
	const float Seen = Skin->IsSimulatingPhysics() ? 0.f : FMath::Clamp(Anim->GetSlotMontageGlobalWeight(PunchSlot), 0.f, 1.f);
	const double Share = static_cast<double>(Seen) * GTPPunchPose::SpeedShare(static_cast<double>(Speed), Rules);
	if (Share < 0.01 && RunSpeed > 0.f)
	{
		GTP_TRACE(LogGTPCombat, TEXT("melee: arms of a punch on the run, %.0f cm/s: back %.0f degrees off upright at most in the clip, %.0f shown%s"), RunSpeed, RunClipLean, RunShownLean,
			bOn ? TEXT("") : TEXT(" (-PunchUpright=0)"));
		RunSpeed = RunClipLean = RunShownLean = 0.f;
	}
	if (Share < 0.01 && UprightLeft <= 0)
	{
		return;
	}
	const FReferenceSkeleton& Skeleton = Asset->GetRefSkeleton();
	if (TrunkOf.Get() != Asset)
	{
		TrunkOf = Asset;
		const TArray<FTransform>& Local = Skeleton.GetRefBonePose();
		TArray<FTransform> Whole;
		std::vector<GTPSeatPose::FBone> Rest;
		std::vector<int> Parents;
		std::vector<GTPPunchPose::EPart> Parts;
		for (int32 Bone = 0; Bone < Local.Num(); ++Bone)
		{
			const int32 Parent = Skeleton.GetParentIndex(Bone);
			const FTransform InBody = Parent == INDEX_NONE ? Local[Bone] : Local[Bone] * Whole[Parent];
			Whole.Add(InBody);
			Rest.push_back(GTPMeleeLocal::ToBone(InBody));
			Parents.push_back(Parent);
			Parts.push_back(GTPMeleeLocal::PartOf(Skeleton.GetBoneName(Bone).ToString()));
		}
		Trunk.Set(Rest, Parents, Parts);
	}
	// The pose just taken: read next by the visible body and by whatever hangs from a bone.
	TArray<FTransform>& Pose = const_cast<TArray<FTransform>&>(Skin->GetComponentSpaceTransforms());
	const int32 Bones = Pose.Num();
	const int32 Chest = Skin->GetBoneIndex(TEXT("spine_03"));
	if (Bones != static_cast<int32>(Trunk.Num()) || Chest == INDEX_NONE || Chest >= Bones)
	{
		return;
	}
	// A bone the mesh did not pose this time (not needed at its level of detail, or the same pose given twice) still holds
	// what was written here: it gets its own back first, or it would be turned again at every frame.
	int32 Turn = 1 - UprightTurn;
	for (int32 Before = 0; Before < 2; ++Before)
	{
		if (UprightPose[Before].Num() != Bones)
		{
			continue;
		}
		Turn = Pose[Chest].Equals(UprightPose[Before][Chest], 0.0) ? Before : Turn;
		for (int32 Bone = 0; Bone < Bones; ++Bone)
		{
			if (Pose[Bone].Equals(UprightPose[Before][Bone], 0.0))
			{
				Pose[Bone] = ClipPose[Before][Bone];
			}
		}
	}
	if (Share < 0.01)
	{
		--UprightLeft;
		if (UprightLeft <= 0)
		{
			UprightPose[0].Reset();
			UprightPose[1].Reset();
		}
		return;
	}
	TrunkPose.resize(static_cast<size_t>(Bones));
	for (int32 Bone = 0; Bone < Bones; ++Bone)
	{
		TrunkPose[static_cast<size_t>(Bone)] = GTPMeleeLocal::ToBone(Pose[Bone]);
	}
	const float ClipLean = static_cast<float>(Trunk.LeanOf(static_cast<size_t>(Chest), TrunkPose[static_cast<size_t>(Chest)].Q));
	Trunk.Straighten(TrunkPose, bOn ? Share : 0.0, Rules);
	const float ShownLean = static_cast<float>(Trunk.LeanOf(static_cast<size_t>(Chest), TrunkPose[static_cast<size_t>(Chest)].Q));
	if (Share > 0.9)
	{
		RunSpeed = FMath::Max(RunSpeed, Speed);
		RunClipLean = FMath::Max(RunClipLean, ClipLean);
		RunShownLean = FMath::Max(RunShownLean, ShownLean);
	}
	if (!bOn)
	{
		return;
	}
	UprightTurn = Turn;
	UprightLeft = 4;
	ClipPose[Turn] = Pose;
	for (int32 Bone = 0; Bone < Bones; ++Bone)
	{
		if (Trunk.Moved(static_cast<size_t>(Bone)))
		{
			const GTPSeatPose::FBone& To = TrunkPose[static_cast<size_t>(Bone)];
			Pose[Bone].SetRotation(FQuat(To.Q.X, To.Q.Y, To.Q.Z, To.Q.W).GetNormalized());
			Pose[Bone].SetLocation(FVector(To.P.X, To.P.Y, To.P.Z));
		}
	}
	UprightPose[Turn] = Pose;
}

UGTPHealthComponent* UGTPCombatMeleeComponent::GetHealth() const
{
	return UGTPHealthComponent::Find(GetOwner(), true);
}

float UGTPCombatMeleeComponent::GetStamina() const
{
	const UGTPHealthComponent* Health = GetHealth();
	return Health ? Health->GetStamina() : 100.f;
}

void UGTPCombatMeleeComponent::Attack()
{
	const UGTPHealthComponent* Own = GetHealth();
	if (Own && Own->IsDead())
	{
		return;
	}
	if (!Fighter.IsBusy())
	{
		ToTakeDown.Reset();
		if (TryTakedown())
		{
			return;
		}
	}
	float Spent = 0.f;
	const GTPMelee::EPhase Before = Fighter.GetPhase();
	Fighter.Input(GTPMelee::EInput::Attack, GetStamina(), Spent);
	if (Spent > 0.f)
	{
		GetHealth()->SpendStamina(Spent);
	}
	if (Before != GTPMelee::EPhase::Windup && Fighter.GetPhase() == GTPMelee::EPhase::Windup)
	{
		ChooseAid();
		ShowPunch();
	}
	Wake();
}

void UGTPCombatMeleeComponent::SetGuard(bool bOn)
{
	float Spent = 0.f;
	Fighter.Input(bOn ? GTPMelee::EInput::GuardOn : GTPMelee::EInput::GuardOff, GetStamina(), Spent);
	if (bOn && IsGuarding())
	{
		PlayClip(TEXT("AM_Guard"));
	}
	ShowGuard();
	Wake();
}

void UGTPCombatMeleeComponent::Dodge(FVector WorldDirection)
{
	float Spent = 0.f;
	Fighter.Input(GTPMelee::EInput::Dodge, GetStamina(), Spent);
	if (Fighter.GetPhase() != GTPMelee::EPhase::Dodge || Spent <= 0.f)
	{
		return;
	}
	UGTPHealthComponent* Health = GetHealth();
	Health->SpendStamina(Spent);
	// The health rules know nothing of the dodge window; the fighter does (Receive returns Dodged).
	ACharacter* Character = Cast<ACharacter>(GetOwner());
	FVector Dir = WorldDirection.GetSafeNormal2D();
	if (Dir.IsNearlyZero() && Character)
	{
		Dir = -Character->GetActorForwardVector();
	}
	if (Character)
	{
		Character->LaunchCharacter(Dir * DodgeSpeedCmS, true, false);
		const FVector Local = Character->GetActorTransform().InverseTransformVectorNoScale(Dir);
		const TCHAR* Clip = FMath::Abs(Local.X) >= FMath::Abs(Local.Y) ? (Local.X >= 0.0 ? TEXT("AM_Dodge_F") : TEXT("AM_Dodge_B"))
			: (Local.Y >= 0.0 ? TEXT("AM_Dodge_R") : TEXT("AM_Dodge_L"));
		PlayClip(Clip);
		UGTPCombatAudio::PlayMelee(this, Character->GetActorLocation(), EGTPMeleeSound::Swish);
	}
	Wake();
}

GTPMelee::FReceiveResult UGTPCombatMeleeComponent::Receive(float Damage, bool bHeavy, const FVector& FromLocation)
{
	const AActor* Owner = GetOwner();
	const FVector ToAttacker = (FromLocation - Owner->GetActorLocation()).GetSafeNormal2D();
	const FVector Forward = Owner->GetActorForwardVector().GetSafeNormal2D();
	const float Angle = FMath::RadiansToDegrees(FMath::Acos(FMath::Clamp(static_cast<float>(FVector::DotProduct(ToAttacker, Forward)), -1.f, 1.f)));
	const GTPMelee::FReceiveResult R = Fighter.Receive(Damage, bHeavy, Angle, GetStamina());
	if (R.StaminaCost > 0.f)
	{
		GetHealth()->SpendStamina(FMath::Min(R.StaminaCost, GetStamina()));
	}
	if (R.Outcome == GTPMelee::EReceive::Blocked || R.Outcome == GTPMelee::EReceive::GuardBroken)
	{
		PlayClip(TEXT("AM_Block"));
		UGTPCombatAudio::PlayMelee(this, Owner->GetActorLocation(), EGTPMeleeSound::Block);
	}
	SetComponentTickEnabled(true);
	return R;
}

bool UGTPCombatMeleeComponent::CanTakeBlow(AActor& Other) const
{
	const AActor* Owner = GetOwner();
	const UWorld* World = GetWorld();
	// Attached: the clothes of a driver on foot, already there as a character (GTPDriverLook.h).
	if (!Owner || !World || &Other == Owner || Other.IsHidden() || Other.GetAttachParentActor())
	{
		return false;
	}
	const AGTPPedestrian* Passer = Cast<AGTPPedestrian>(&Other);
	const UGTPHealthComponent* Health = Other.FindComponentByClass<UGTPHealthComponent>();
	if ((Passer && Passer->IsRagdoll()) || (Health && Health->IsDead()))
	{
		return false;
	}
	// Not through a wall.
	FHitResult Block;
	FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPMeleeWall), false, Owner);
	Params.AddIgnoredActor(&Other);
	const FVector Chest(0.0, 0.0, 130.0);
	return !World->LineTraceSingleByObjectType(Block, GTPMeleeLocal::FeetOf(*Owner) + Chest, GTPMeleeLocal::FeetOf(Other) + Chest, FCollisionObjectQueryParams(ECC_WorldStatic), Params);
}

void UGTPCombatMeleeComponent::ForEachBodyNear(float RangeCm, TFunctionRef<void(AActor&)> Look) const
{
	const AActor* Owner = GetOwner();
	UWorld* World = GetWorld();
	if (!Owner || !World)
	{
		return;
	}
	static const bool bPeople = [] {
		int32 Value = 1;
		FParse::Value(FCommandLine::Get(), TEXT("FistsHitPeople="), Value);
		return Value != 0;
	}();
	TArray<FOverlapResult> Overlaps;
	const FCollisionQueryParams Around(SCENE_QUERY_STAT(GTPMeleeSweep), false, Owner);
	World->OverlapMultiByChannel(Overlaps, Owner->GetActorLocation(), FQuat::Identity, ECC_Pawn, FCollisionShape::MakeSphere(RangeCm), Around);
	for (const FOverlapResult& O : Overlaps)
	{
		if (ACharacter* Body = Cast<ACharacter>(O.GetActor()))
		{
			Look(*Body);
		}
	}
	if (bPeople)
	{
		for (TActorIterator<AGTPPedestrian> It(World); It; ++It)
		{
			Look(**It);
		}
	}
}

AActor* UGTPCombatMeleeComponent::FindStrikeTarget(float RangeCm) const
{
	const AActor* Owner = GetOwner();
	if (!Owner)
	{
		return nullptr;
	}
	const FVector Feet = GTPMeleeLocal::FeetOf(*Owner);
	AActor* Best = nullptr;
	float BestAway = 0.f;
	ForEachBodyNear(RangeCm, [this, Owner, Feet, RangeCm, &Best, &BestAway](AActor& Other)
	{
		const FVector At = GTPMeleeLocal::FeetOf(Other);
		const float Away = static_cast<float>(FVector::Dist2D(At, Feet));
		if ((!Best || Away < BestAway) && GTPMelee::Reaches(Away, GTPMeleeLocal::SideOf(*Owner, At), static_cast<float>(At.Z - Feet.Z), RangeCm, StrikeHalfAngleDeg)
			&& CanTakeBlow(Other))
		{
			Best = &Other;
			BestAway = Away;
		}
	});
	return Best;
}

void UGTPCombatMeleeComponent::ChooseAid()
{
	static const bool bAid = [] {
		int32 Value = 1;
		FParse::Value(FCommandLine::Get(), TEXT("FistsAid="), Value);
		return Value != 0;
	}();
	const ACharacter* Body = Cast<ACharacter>(GetOwner());
	const UCharacterMovementComponent* Moves = Body ? Body->GetCharacterMovement() : nullptr;
	Aided.Reset();
	if (!bAid || !Moves || !Moves->IsMovingOnGround() || !Body->IsPlayerControlled())
	{
		return;
	}
	const GTPMelee::FAid Aid;
	const FVector Feet = GTPMeleeLocal::FeetOf(*Body);
	const float LandsIn = Fighter.GetWindupLeft();
	SpeedAtClick = static_cast<float>(Body->GetVelocity().Size2D());
	const float Speed = SpeedAtClick;
	const AActor* Before = LastAided.Get();
	AActor* Best = nullptr;
	float BestScore = 0.f;
	ForEachBodyNear(Aid.ReachCm + GTPMelee::AidMostSpeed(Aid, Speed) * LandsIn, [this, Body, Aid, Feet, LandsIn, Speed, Before, &Best, &BestScore](AActor& Other)
	{
		const FVector At = GTPMeleeLocal::FeetOf(Other);
		const float Away = static_cast<float>(FVector::Dist2D(At, Feet));
		const float Side = GTPMeleeLocal::SideOf(*Body, At);
		const float Score = GTPMelee::AidScore(Away, Side);
		if ((!Best || Score < BestScore) && FMath::Abs(At.Z - Feet.Z) < 90.0 && GTPMelee::AidReaches(Aid, Away, Side, Speed, LandsIn, &Other == Before) && CanTakeBlow(Other))
		{
			Best = &Other;
			BestScore = Score;
		}
	});
	if (AActor* Unaware = ToTakeDown.Get())
	{
		// The one about to be taken from behind, nobody else.
		Best = Unaware;
	}
	Aided = Best;
	LastAided = Best;
	if (Best)
	{
		GTP_TRACE(LogGTPCombat, TEXT("melee: blow aided to %s, %.0f cm away, %.0f degrees off, at %.0f cm/s"), *Best->GetName(),
			FVector::Dist2D(GTPMeleeLocal::FeetOf(*Best), Feet), GTPMeleeLocal::SideOf(*Body, Best->GetActorLocation()), Speed);
	}
}

void UGTPCombatMeleeComponent::StepAid(float DeltaTime)
{
	const AActor* Target = Aided.Get();
	ACharacter* Body = Cast<ACharacter>(GetOwner());
	UCharacterMovementComponent* Moves = Body ? Body->GetCharacterMovement() : nullptr;
	if (!Target || !Moves || Fighter.GetPhase() != GTPMelee::EPhase::Windup || !Moves->IsMovingOnGround())
	{
		Aided.Reset();
		return;
	}
	const GTPMelee::FAid Aid;
	const FVector To = GTPMeleeLocal::FeetOf(*Target) - GTPMeleeLocal::FeetOf(*Body);
	FRotator Faces = Body->GetActorRotation();
	Faces.Yaw = FMath::FixedTurn(static_cast<float>(Faces.Yaw), static_cast<float>(To.Rotation().Yaw), Aid.TurnDegPerSecond * DeltaTime);
	Body->SetActorRotation(Faces);
	const FVector Wanted = To.GetSafeNormal2D() * GTPMelee::AidSpeed(Aid, static_cast<float>(To.Size2D()), SpeedAtClick, Fighter.GetWindupLeft());
	const double Share = 1.0 - FMath::Exp(-DeltaTime / Aid.Ease);
	// The movement component walks it: walls and kerbs hold him as in any step.
	Moves->Velocity.X += (Wanted.X - Moves->Velocity.X) * Share;
	Moves->Velocity.Y += (Wanted.Y - Moves->Velocity.Y) * Share;
}

void UGTPCombatMeleeComponent::TellMissed() const
{
	const AActor* Owner = GetOwner();
	const AGTPPedestrian* Nearest = nullptr;
	float Away = 0.f;
	for (TActorIterator<AGTPPedestrian> It(GetWorld()); It; ++It)
	{
		const float This = static_cast<float>(FVector::Dist2D(It->GetActorLocation(), Owner->GetActorLocation()));
		if (!It->IsHidden() && !It->GetAttachParentActor() && FMath::Abs(It->GetActorLocation().Z - Owner->GetActorLocation().Z) < 300.0 && (!Nearest || This < Away))
		{
			Nearest = *It;
			Away = This;
		}
	}
	GTP_TRACE(LogGTPCombat, TEXT("melee: blow of %s meets nobody; nearest passer-by %s"), *Owner->GetName(),
		Nearest ? *FString::Printf(TEXT("%.0f cm away, %.0f degrees off%s"), Away, GTPMeleeLocal::SideOf(*Owner, Nearest->GetActorLocation()), Nearest->IsRagdoll() ? TEXT(", on the ground") : TEXT("")) : TEXT("none"));
}

bool UGTPCombatMeleeComponent::TryTakedown()
{
	const GTPMelee::FSettings& S = Fighter.GetSettings();
	AActor* Target = FindStrikeTarget(S.TakedownRangeCm);
	AActor* Owner = GetOwner();
	if (!Target || !Owner)
	{
		return false;
	}
	const FVector ToAttacker = (Owner->GetActorLocation() - Target->GetActorLocation()).GetSafeNormal2D();
	const FVector Back = -Target->GetActorForwardVector().GetSafeNormal2D();
	const float AngleFromBack = FMath::RadiansToDegrees(FMath::Acos(FMath::Clamp(static_cast<float>(FVector::DotProduct(ToAttacker, Back)), -1.f, 1.f)));
	const UGTPCombatMeleeComponent* TargetMelee = Target->FindComponentByClass<UGTPCombatMeleeComponent>();
	const bool bStunned = TargetMelee && TargetMelee->IsStunned();
	const UGTPThreatResponseComponent* Threat = Target->FindComponentByClass<UGTPThreatResponseComponent>();
	const bool bAware = (Threat && Threat->GetState() != EGTPThreatState::Calm) || (TargetMelee && TargetMelee->IsBusy());
	const float Distance = static_cast<float>(FVector::Dist2D(Owner->GetActorLocation(), Target->GetActorLocation()));
	if (!GTPMelee::CanTakedown(S, Distance, AngleFromBack, bStunned, bAware, false, GTPMeleeLocal::SpeedOf(*Owner)))
	{
		return false;
	}
	const TSoftObjectPtr<UAnimMontage>* Clip = Clips.Find(TEXT("AM_Takedown"));
	if ((!Clip || Clip->IsNull()) && LoadedPunches.Num() > 0)
	{
		// He would fall before anybody moved: the blow that follows takes him down when it lands (LandBlow).
		ToTakeDown = Target;
		return false;
	}
	PlayClip(TEXT("AM_Takedown"));
	TakeDown(*Target);
	return true;
}

void UGTPCombatMeleeComponent::TakeDown(AActor& Target)
{
	AActor* Owner = GetOwner();
	UGTPCombatSubsystem* Combat = UGTPCombatSubsystem::Get(this);
	const UGTPHealthComponent* TargetHealth = UGTPHealthComponent::Find(&Target, true);
	if (!Owner || !Combat || !TargetHealth)
	{
		return;
	}
	FGTPCombatHit Hit;
	Hit.Instigator = Owner;
	Hit.Victim = &Target;
	Hit.Location = Target.GetActorLocation();
	Hit.Direction = (Target.GetActorLocation() - Owner->GetActorLocation()).GetSafeNormal2D();
	Hit.bMelee = true;
	Hit.bHeavy = true;
	// Knocked out, not killed: the body falls and lies still with almost no health.
	Hit.FixedDamage = FMath::Max(0.f, TargetHealth->GetHealth() - TakedownHealthLeft);
	Combat->ApplyHit(Hit);
	GTP_TRACE(LogGTPCombat, TEXT("combat: takedown of %s"), *Target.GetName());
}

void UGTPCombatMeleeComponent::StepOffWalls()
{
	static const bool bRoom = [] {
		int32 Value = 1;
		FParse::Value(FCommandLine::Get(), TEXT("FistsWallRoom="), Value);
		return Value != 0;
	}();
	const ACharacter* Body = Cast<ACharacter>(GetOwner());
	UCharacterMovementComponent* Moves = Body ? Body->GetCharacterMovement() : nullptr;
	const GTPMelee::EPhase Phase = Fighter.GetPhase();
	const bool bHits = Phase == GTPMelee::EPhase::Windup || Phase == GTPMelee::EPhase::Strike || Phase == GTPMelee::EPhase::Recovery;
	if (!bRoom || !bHits || !Moves || !Moves->IsMovingOnGround() || !Body->IsPlayerControlled())
	{
		if (ShortOfWall > 1.f)
		{
			GTP_TRACE(LogGTPCombat, TEXT("melee: a wall was %.0f cm too near for the blow, he was taken off it"), ShortOfWall);
		}
		ShortOfWall = 0.f;
		return;
	}
	const GTPMelee::FWallRoom Room;
	const FVector Chest = GTPMeleeLocal::FeetOf(*Body) + FVector(0.0, 0.0, 130.0);
	const FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPMeleeWallRoom), false, Body);
	for (const float Side : Room.LookDeg)
	{
		const FVector Way = FRotator(0.0, Body->GetActorRotation().Yaw + Side, 0.0).Vector();
		FHitResult Wall;
		if (!GetWorld()->LineTraceSingleByObjectType(Wall, Chest, Chest + Way * GTPMelee::WallRoomAt(Room, Side), FCollisionObjectQueryParams(ECC_WorldStatic), Params) || Wall.bStartPenetrating)
		{
			continue;
		}
		const FVector Out = Wall.ImpactNormal.GetSafeNormal2D();
		const float Short = GTPMelee::WallShort(Room, Side, Wall.Distance, static_cast<float>(-FVector::DotProduct(Way, Out)));
		const float SpeedOut = static_cast<float>(FVector::DotProduct(Moves->Velocity, Out));
		ShortOfWall = FMath::Max(ShortOfWall, Short);
		// The movement component walks it, as the step of the aid.
		Moves->Velocity += Out * (GTPMelee::SpeedOffWall(Room, Short, SpeedOut, Fighter.GetWindupLeft()) - SpeedOut);
	}
}

void UGTPCombatMeleeComponent::LandBlow(const GTPMelee::FStep& Step)
{
	AActor* Owner = GetOwner();
	AActor* Target = FindStrikeTarget(Fighter.GetSettings().RangeCm);
	const bool bTakesDown = Target && ToTakeDown.Get() == Target;
	ToTakeDown.Reset();
	if (!Target)
	{
		UGTPCombatAudio::PlayMelee(this, Owner->GetActorLocation(), EGTPMeleeSound::Swish);
		TellMissed();
		return;
	}
	if (bTakesDown)
	{
		TakeDown(*Target);
		return;
	}
	// The step of the aid is not a run: his weight counts for the speed he came at himself.
	const float Speed = GTPMeleeLocal::SpeedOf(*Owner);
	Strike(*Owner, *Target, GTPMelee::DamageAtSpeed(Fighter.GetSettings(), Step.BlowDamage, LastAided.Get() == Target ? FMath::Min(Speed, SpeedAtClick) : Speed), Step.bHeavy);
}

bool UGTPCombatMeleeComponent::Strike(AActor& Striker, AActor& Target, float Damage, bool bHeavy)
{
	if (UGTPCombatMeleeComponent* Other = Target.FindComponentByClass<UGTPCombatMeleeComponent>())
	{
		const GTPMelee::FReceiveResult R = Other->Receive(Damage, bHeavy, Striker.GetActorLocation());
		if (R.Outcome == GTPMelee::EReceive::Dodged)
		{
			UGTPCombatAudio::PlayMelee(&Striker, Striker.GetActorLocation(), EGTPMeleeSound::Swish);
			return false;
		}
		Damage = R.Damage;
		bHeavy = R.bKnockdown;
	}
	UGTPCombatSubsystem* Combat = UGTPCombatSubsystem::Get(&Striker);
	if (!Combat)
	{
		return false;
	}
	FGTPCombatHit Hit;
	Hit.Instigator = &Striker;
	Hit.Victim = &Target;
	Hit.Location = Target.GetActorLocation();
	// Level: the middle of a character is a metre over the feet of a passer-by, whom it would push into the ground.
	Hit.Direction = (Target.GetActorLocation() - Striker.GetActorLocation()).GetSafeNormal2D();
	Hit.bMelee = true;
	Hit.bHeavy = bHeavy;
	Hit.FixedDamage = Damage;
	const FGTPDamageOutcome Outcome = Combat->ApplyHit(Hit);
	GTP_TRACE(LogGTPCombat, TEXT("melee: %s hits %s from %.0f cm, %.0f degrees off: %s blow, %.0f damage%s, health left %.0f"), *Striker.GetName(), *Target.GetName(),
		FVector::Dist2D(Target.GetActorLocation(), Striker.GetActorLocation()), GTPMeleeLocal::SideOf(Striker, Target.GetActorLocation()), bHeavy ? TEXT("heavy") : TEXT("light"),
		Outcome.HealthLost + Outcome.ArmorLost, Outcome.bIgnored ? TEXT(" (ignored)") : TEXT(""), Outcome.HealthAfter);
	return true;
}

void UGTPCombatMeleeComponent::TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction)
{
	Super::TickComponent(DeltaTime, TickType, ThisTickFunction);
	float Spent = 0.f;
	const int32 ComboBefore = Fighter.GetComboIndex();
	const GTPMelee::EPhase Before = Fighter.GetPhase();
	const GTPMelee::FStep Step = Fighter.Tick(DeltaTime, GetStamina(), Spent);
	if (Spent > 0.f)
	{
		GetHealth()->SpendStamina(Spent);
	}
	if (Before == GTPMelee::EPhase::Recovery && Fighter.GetPhase() == GTPMelee::EPhase::Windup && Fighter.GetComboIndex() != ComboBefore)
	{
		ChooseAid();
		ShowPunch();
	}
	StepAid(DeltaTime);
	StepOffWalls();
	WatchFist(Step.bBlowLands);
	if (Step.bBlowLands)
	{
		LandBlow(Step);
	}
	ShowGuard();
	if (Fighter.GetPhase() == GTPMelee::EPhase::Idle)
	{
		SetComponentTickEnabled(false);
	}
}

void UGTPCombatMeleeComponent::PlayClip(FName Name)
{
	const TSoftObjectPtr<UAnimMontage>* Clip = Clips.Find(Name);
	const ACharacter* Character = Cast<ACharacter>(GetOwner());
	if (!Clip || Clip->IsNull() || !Character || !Character->GetMesh())
	{
		return;
	}
	if (UAnimMontage* Montage = Clip->LoadSynchronous())
	{
		if (UAnimInstance* Anim = Character->GetMesh()->GetAnimInstance())
		{
			Anim->Montage_Play(Montage);
		}
	}
}
