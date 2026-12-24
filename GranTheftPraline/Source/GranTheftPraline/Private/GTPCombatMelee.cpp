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
#include "Components/SkeletalMeshComponent.h"
#include "Engine/OverlapResult.h"
#include "Engine/World.h"
#include "GameFramework/Character.h"
#include "GameFramework/CharacterMovementComponent.h"
#include "GTPLog.h"

#include <cstring>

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
	if (!Fighter.IsBusy() && TryTakedown())
	{
		return;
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

AActor* UGTPCombatMeleeComponent::FindStrikeTarget(float RangeCm) const
{
	const AActor* Owner = GetOwner();
	UWorld* World = GetWorld();
	if (!Owner || !World)
	{
		return nullptr;
	}
	TArray<FOverlapResult> Overlaps;
	FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPMeleeSweep), false, Owner);
	World->OverlapMultiByChannel(Overlaps, Owner->GetActorLocation(), FQuat::Identity, ECC_Pawn, FCollisionShape::MakeSphere(RangeCm), Params);
	const FVector Forward = Owner->GetActorForwardVector().GetSafeNormal2D();
	AActor* Best = nullptr;
	double BestDist = 0.0;
	for (const FOverlapResult& O : Overlaps)
	{
		AActor* Other = O.GetActor();
		if (!Other || Other == Owner || !(Cast<ACharacter>(Other) || Cast<AGTPPedestrian>(Other)))
		{
			continue;
		}
		const UGTPHealthComponent* Health = Other->FindComponentByClass<UGTPHealthComponent>();
		if (Health && Health->IsDead())
		{
			continue;
		}
		const FVector To = (Other->GetActorLocation() - Owner->GetActorLocation());
		const double Dist = To.Size2D();
		const double Cos = FVector::DotProduct(To.GetSafeNormal2D(), Forward);
		if (Cos < FMath::Cos(FMath::DegreesToRadians(StrikeHalfAngleDeg)))
		{
			continue;
		}
		if (!Best || Dist < BestDist)
		{
			Best = Other;
			BestDist = Dist;
		}
	}
	return Best;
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
	if (!GTPMelee::CanTakedown(S, Distance, AngleFromBack, bStunned, bAware, false))
	{
		return false;
	}
	UGTPCombatSubsystem* Combat = UGTPCombatSubsystem::Get(this);
	const UGTPHealthComponent* TargetHealth = UGTPHealthComponent::Find(Target, true);
	if (!Combat || !TargetHealth)
	{
		return false;
	}
	PlayClip(TEXT("AM_Takedown"));
	FGTPCombatHit Hit;
	Hit.Instigator = Owner;
	Hit.Victim = Target;
	Hit.Location = Target->GetActorLocation();
	Hit.Direction = (Target->GetActorLocation() - Owner->GetActorLocation()).GetSafeNormal();
	Hit.bMelee = true;
	Hit.bHeavy = true;
	// Knocked out, not killed: the body falls and lies still with almost no health.
	Hit.FixedDamage = FMath::Max(0.f, TargetHealth->GetHealth() - TakedownHealthLeft);
	Combat->ApplyHit(Hit);
	GTP_TRACE(LogGTPCombat, TEXT("combat: takedown of %s"), *Target->GetName());
	return true;
}

void UGTPCombatMeleeComponent::LandBlow(const GTPMelee::FStep& Step)
{
	AActor* Owner = GetOwner();
	AActor* Target = FindStrikeTarget(Fighter.GetSettings().RangeCm);
	if (!Target)
	{
		UGTPCombatAudio::PlayMelee(this, Owner->GetActorLocation(), EGTPMeleeSound::Swish);
		return;
	}
	Strike(*Owner, *Target, Step.BlowDamage, Step.bHeavy);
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
	Hit.Direction = (Target.GetActorLocation() - Striker.GetActorLocation()).GetSafeNormal();
	Hit.bMelee = true;
	Hit.bHeavy = bHeavy;
	Hit.FixedDamage = Damage;
	Combat->ApplyHit(Hit);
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
		ShowPunch();
	}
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
