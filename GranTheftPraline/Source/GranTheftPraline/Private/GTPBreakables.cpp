#include "GTPBreakables.h"

#include "Components/HierarchicalInstancedStaticMeshComponent.h"
#include "Components/PrimitiveComponent.h"
#include "Engine/GameInstance.h"
#include "Engine/StaticMesh.h"
#include "Engine/StaticMeshActor.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/Pawn.h"
#include "GameFramework/PlayerController.h"
#include "GTPCarFurniture.h"
#include "GTPGraphicsProfile.h"
#include "GTPLog.h"
#include "GTPVehicle.h"
#include "GTPVehicleAudioComponent.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "TimerManager.h"

DEFINE_LOG_CATEGORY(LogGTPBreakables);

namespace
{
const FName TagTippable(TEXT("GTP_Breakable_R"));
const FName TagBreakable(TEXT("GTP_Breakable_C"));

GTPCarFurniture::FVec FurnitureFlat(const FVector& V)
{
	return {static_cast<float>(V.X), static_cast<float>(V.Y)};
}

/** What a box in Transform covers seen from above, however it lies, and the heights it takes. */
GTPCarFurniture::FOutline FurnitureOutline(const FBox& Local, const FTransform& Transform, double& OutLow, double& OutHigh)
{
	const FVector Half = Local.GetExtent() * Transform.GetScale3D().GetAbs();
	const FVector Axes[3] = {Transform.GetUnitAxis(EAxis::X) * Half.X, Transform.GetUnitAxis(EAxis::Y) * Half.Y, Transform.GetUnitAxis(EAxis::Z) * Half.Z};
	const FVector Middle = Transform.TransformPosition(Local.GetCenter());
	int32 Longest = 0;
	double Tall = 0.0;
	for (int32 Axis = 0; Axis < 3; ++Axis)
	{
		Longest = Axes[Axis].SizeSquared2D() > Axes[Longest].SizeSquared2D() ? Axis : Longest;
		Tall += FMath::Abs(Axes[Axis].Z);
	}
	OutLow = Middle.Z - Tall;
	OutHigh = Middle.Z + Tall;
	const FVector Along = Axes[Longest].GetSafeNormal2D();
	const FVector Across(-Along.Y, Along.X, 0.0);
	double Length = 0.0;
	double Width = 0.0;
	for (const FVector& Axis : Axes)
	{
		Length += FMath::Abs(Axis | Along);
		Width += FMath::Abs(Axis | Across);
	}
	return {FurnitureFlat(Middle), FurnitureFlat(Along), static_cast<float>(Length), static_cast<float>(Width)};
}
}

bool UGTPBreakableSubsystem::ShouldCreateSubsystem(UObject* Outer) const
{
	int32 Value = 1;
	FParse::Value(FCommandLine::Get(), TEXT("-Breakables="), Value);
	return Value != 0 && Super::ShouldCreateSubsystem(Outer);
}

int32 UGTPBreakableSubsystem::MaxLive() const
{
	if (const UGameInstance* GI = GetWorld()->GetGameInstance())
	{
		if (const UGTPGraphicsProfile* Gfx = GI->GetSubsystem<UGTPGraphicsProfile>())
		{
			return Gfx->GetActiveProfile() == TEXT("m1") ? MaxLiveM1 : MaxLiveOther;
		}
	}
	return MaxLiveM1;
}

void UGTPBreakableSubsystem::OnWorldBeginPlay(UWorld& InWorld)
{
	Super::OnWorldBeginPlay(InWorld);
	int32 Value = 1;
	FParse::Value(FCommandLine::Get(), TEXT("-CarFurniture="), Value);
	bCarFurniture = Value != 0;
	Collect();
	GTP_TRACE(LogGTPBreakables, TEXT("breakables: %d groups"), Groups.Num());
	if (Groups.Num() > 0)
	{
		InWorld.GetTimerManager().SetTimer(CheckTimer, this, &UGTPBreakableSubsystem::Check, CheckInterval, true);
	}
}

void UGTPBreakableSubsystem::Deinitialize()
{
	if (UWorld* World = GetWorld())
	{
		World->GetTimerManager().ClearTimer(CheckTimer);
	}
	Groups.Reset();
	Impactors.Reset();
	Thrown.Reset();
	Super::Deinitialize();
}

void UGTPBreakableSubsystem::Collect()
{
	TArray<UHierarchicalInstancedStaticMeshComponent*> Untagged;
	for (TActorIterator<AActor> It(GetWorld()); It; ++It)
	{
		TArray<UHierarchicalInstancedStaticMeshComponent*> Components;
		It->GetComponents(Components);
		for (UHierarchicalInstancedStaticMeshComponent* Component : Components)
		{
			const bool bR = Component->ComponentHasTag(TagTippable);
			const bool bC = Component->ComponentHasTag(TagBreakable);
			if ((!bR && !bC) || !Component->GetStaticMesh())
			{
				if (Component->GetStaticMesh() && Component->IsCollisionEnabled())
				{
					Untagged.Add(Component);
				}
				continue;
			}
			FGroup Group;
			Group.Component = Component;
			Group.Kind = bC ? GTPBreak::EKind::Breakable : GTPBreak::EKind::Tippable;
			Group.MassKg = bC ? 100.f : 20.f;
			for (const FName& Tag : Component->ComponentTags)
			{
				const FString Text = Tag.ToString();
				if (Text.StartsWith(TEXT("GTP_MassKg=")))
				{
					Group.MassKg = FMath::Max(1.f, FCString::Atof(*Text.RightChop(11)));
				}
				else if (Text.StartsWith(TEXT("GTP_BrokenMesh=")))
				{
					Group.BrokenMesh = FSoftObjectPath(Text.RightChop(15));
				}
				else if (Text.StartsWith(TEXT("GTP_BrokenTopMesh=")))
				{
					Group.TopMesh = FSoftObjectPath(Text.RightChop(18));
				}
			}
			Groups.Add(Group);
		}
	}
	if (!bCarFurniture)
	{
		return;
	}
	// The same bench placed by another script, without its tags: it gives way all the same.
	const int32 Tagged = Groups.Num();
	int32 Things = 0;
	for (UHierarchicalInstancedStaticMeshComponent* Component : Untagged)
	{
		for (int32 Index = 0; Index < Tagged; ++Index)
		{
			const UHierarchicalInstancedStaticMeshComponent* Known = Groups[Index].Component.Get();
			if (Known && Known->GetStaticMesh() == Component->GetStaticMesh())
			{
				FGroup Same = Groups[Index];
				Same.Component = Component;
				Groups.Add(Same);
				Things += Component->GetInstanceCount();
				GTP_TRACE(LogGTPBreakables, TEXT("breakables: %s has no tag, %d of %s taken as elsewhere (%.0f kg)"), *GetNameSafe(Component->GetOwner()), Component->GetInstanceCount(),
					*Component->GetStaticMesh()->GetName(), Same.MassKg);
				break;
			}
		}
	}
	GTP_TRACE(LogGTPBreakables, TEXT("breakables: %d tagged groups, %d more by their mesh (%d things)"), Tagged, Groups.Num() - Tagged, Things);
}

bool UGTPBreakableSubsystem::FindRule(const UPrimitiveComponent& Body, GTPBreak::EKind& OutKind, float& OutMassKg) const
{
	for (const FGroup& Group : Groups)
	{
		if (Group.Component.Get() == &Body)
		{
			OutKind = Group.Kind;
			OutMassKg = Group.MassKg;
			return true;
		}
	}
	return false;
}

void UGTPBreakableSubsystem::LetCarsThrough(UPrimitiveComponent& Body)
{
	Body.SetCollisionResponseToChannel(ECC_Vehicle, ECR_Ignore);
	// The wheels feel the ground by traces on this channel.
	Body.SetCollisionResponseToChannel(ECC_WorldDynamic, ECR_Ignore);
}

void UGTPBreakableSubsystem::TellCar(AGTPVehicle& Car, const FVector& Direction, float LossCmS, const FVector& Where, bool bFirst) const
{
	if (LossCmS > 0.5f)
	{
		if (UPrimitiveComponent* Root = Cast<UPrimitiveComponent>(Car.GetRootComponent()); Root && Root->IsSimulatingPhysics())
		{
			Root->AddImpulse(-Direction * LossCmS, NAME_None, true);
		}
	}
	if (bFirst)
	{
		Car.FeelFurniture(LossCmS);
		if (UGTPVehicleAudioComponent* Sound = Car.FindComponentByClass<UGTPVehicleAudioComponent>())
		{
			Sound->PlayImpact(EGTPImpactKind::Metal, LossCmS > 60.f ? 2 : 1, Where);
		}
	}
}

void UGTPBreakableSubsystem::CheckCar(AGTPVehicle& Car, const FVector& Velocity, float MassKg)
{
	const FTransform At = Car.GetActorTransform();
	FBox Chassis(ForceInit);
	if (!Car.GetChassisBox(Chassis))
	{
		Chassis = FBox(FVector(-200.0, -88.0, 20.0), FVector(200.0, 88.0, 145.0));
	}
	double Low = 0.0;
	double High = 0.0;
	const GTPCarFurniture::FOutline Outline = FurnitureOutline(Chassis, At, Low, High);
	// Down to the ground: a kerb's height under the body still meets the bumper or the wheels.
	Low -= 15.0;
	const GTPCarFurniture::FSettings Rules;
	const float LeadTime = GTPCarFurniture::Lead(CheckInterval, GetWorld()->GetDeltaSeconds(), Rules);
	const FVector Move = Velocity * LeadTime;
	const GTPCarFurniture::FVec Speed = FurnitureFlat(Velocity);
	const FVector Direction = Velocity.GetSafeNormal2D();
	const FVector Middle = At.TransformPosition(Chassis.GetCenter());
	const float Radius = static_cast<float>(Chassis.GetExtent().Size2D() + Move.Size2D()) + 60.f;

	// What is already down first: what goes down in this look has its speed already.
	ShoveFallen(Car, Outline, Velocity, MassKg, LeadTime, Low, High);
	for (FGroup& Group : Groups)
	{
		UHierarchicalInstancedStaticMeshComponent* Component = Group.Component.Get();
		const UStaticMesh* Mesh = Component ? Component->GetStaticMesh() : nullptr;
		if (!Mesh)
		{
			continue;
		}
		const FBox Local = Mesh->GetBoundingBox();
		TArray<int32> Near = Component->GetInstancesOverlappingSphere(Middle, Radius, true);
		// Highest index first: removing an instance moves the last one into its place.
		Near.Sort([](int32 A, int32 B) { return A > B; });
		for (const int32 Index : Near)
		{
			FTransform Transform;
			if (!Component->GetInstanceTransform(Index, Transform, true))
			{
				continue;
			}
			double Foot = 0.0;
			double Top = 0.0;
			const GTPCarFurniture::FOutline Whole = FurnitureOutline(Local, Transform, Foot, Top);
			if (Foot > High || Top < Low)
			{
				continue;
			}
			const GTPCarFurniture::FOutline Thing = GTPCarFurniture::OutlineOf(Whole.At, FurnitureFlat(Transform.GetLocation()), Whole.Along, Whole.HalfLength, Whole.HalfWidth,
				static_cast<float>(Top - Foot), Rules);
			if (GTPCarFurniture::Touches(Outline, FurnitureFlat(Move), Thing, Rules.RoomCm) < 0.f)
			{
				continue;
			}
			const GTPCarFurniture::FShove Blow = GTPCarFurniture::Shove(Outline, Speed, MassKg, Thing, GTPCarFurniture::FVec(), Group.MassKg, true, Rules);
			if (Hit(Group, Index, Direction, static_cast<float>(Velocity.Size2D()), MassKg, &Car, &Blow))
			{
				TellCar(Car, Direction, Blow.CarLoss, Transform.GetLocation() + FVector(0.0, 0.0, 50.0), true);
			}
		}
	}
}

void UGTPBreakableSubsystem::ShoveFallen(AGTPVehicle& Car, const GTPCarFurniture::FOutline& Outline, const FVector& Velocity, float MassKg, float LeadTime, double Low, double High)
{
	const GTPCarFurniture::FSettings Rules;
	for (const TWeakObjectPtr<AStaticMeshActor>& Weak : Thrown)
	{
		AStaticMeshActor* Fallen = Weak.Get();
		UStaticMeshComponent* Body = Fallen ? Fallen->GetStaticMeshComponent() : nullptr;
		const UStaticMesh* Mesh = Body ? Body->GetStaticMesh() : nullptr;
		if (!Mesh || !Body->IsSimulatingPhysics() || FVector::DistSquared2D(Fallen->GetActorLocation(), Car.GetActorLocation()) > FMath::Square(1200.0))
		{
			continue;
		}
		double Foot = 0.0;
		double Top = 0.0;
		const GTPCarFurniture::FOutline Thing = FurnitureOutline(Mesh->GetBoundingBox(), Body->GetComponentTransform(), Foot, Top);
		if (Foot > High || Top < Low || GTPCarFurniture::Touches(Outline, FurnitureFlat(Velocity * LeadTime), Thing, Rules.RoomCm) < 0.f)
		{
			continue;
		}
		const FVector Was = Body->GetPhysicsLinearVelocity();
		const GTPCarFurniture::FShove More = GTPCarFurniture::Shove(Outline, FurnitureFlat(Velocity), MassKg, Thing, FurnitureFlat(Was), Body->GetMass(), false, Rules);
		Body->SetPhysicsLinearVelocity(FVector(More.Speed.X, More.Speed.Y, Was.Z));
		TellCar(Car, Velocity.GetSafeNormal2D(), More.CarLoss, Fallen->GetActorLocation(), false);
	}
}

void UGTPBreakableSubsystem::RefreshImpactors()
{
	Impactors.Reset();
	for (TActorIterator<AGTPVehicle> It(GetWorld()); It; ++It)
	{
		Impactors.Add(*It);
	}
	if (const APlayerController* PC = GetWorld()->GetFirstPlayerController())
	{
		if (APawn* Pawn = PC->GetPawn())
		{
			Impactors.AddUnique(Pawn); // on foot; when driving this is the vehicle, already listed
		}
	}
}

void UGTPBreakableSubsystem::Check()
{
	const float Now = GetWorld()->GetTimeSeconds();
	if (Now >= NextRefresh)
	{
		RefreshImpactors();
		NextRefresh = Now + 1.f;
	}
	const APawn* PlayerPawn = GetWorld()->GetFirstPlayerController() ? GetWorld()->GetFirstPlayerController()->GetPawn() : nullptr;

	for (const TWeakObjectPtr<AActor>& Weak : Impactors)
	{
		AActor* Impactor = Weak.Get();
		if (!Impactor)
		{
			continue;
		}
		const FVector Velocity = Impactor->GetVelocity();
		if (Velocity.Size2D() * 0.036f < MinImpactorKmh)
		{
			continue;
		}
		const bool bCar = Impactor->IsA<AGTPVehicle>();
		float Mass = PlayerMassKg;
		if (bCar)
		{
			const UPrimitiveComponent* Body = Cast<UPrimitiveComponent>(Impactor->GetRootComponent());
			Mass = Body ? FMath::Max(300.f, Body->GetMass()) : 1200.f;
		}
		else if (Impactor != PlayerPawn)
		{
			continue;
		}
		if (bCar && bCarFurniture)
		{
			CheckCar(*CastChecked<AGTPVehicle>(Impactor), Velocity, Mass);
			continue;
		}
		FVector Origin, Extent;
		Impactor->GetActorBounds(true, Origin, Extent);
		FBox Box = FBox::BuildAABB(Origin, Extent).ExpandBy(20.f);
		// Cars only (a running player still has to reach a bin), at most MaxLeadCm ahead.
		const float LeadCm = bCar ? FMath::Min(static_cast<float>(Velocity.Size2D()) * FMath::Max(0.f, LeadSeconds), MaxLeadCm) : 0.f;
		const FVector Lead = Velocity.GetSafeNormal2D() * LeadCm;
		Box += Box.ShiftBy(Lead);   // swept ahead: hit before the body touches the static mesh
		const float Radius = Extent.Size2D() + 60.f + static_cast<float>(Lead.Size());
		const FVector Direction = Velocity.GetSafeNormal2D();

		for (FGroup& Group : Groups)
		{
			UHierarchicalInstancedStaticMeshComponent* Component = Group.Component.Get();
			if (!Component)
			{
				continue;
			}
			TArray<int32> Near = Component->GetInstancesOverlappingSphere(Origin, Radius, true);
			// Highest index first: removing an instance moves the last one into its place.
			Near.Sort([](int32 A, int32 B) { return A > B; });
			for (int32 Index : Near)
			{
				FTransform Transform;
				if (!Component->GetInstanceTransform(Index, Transform, true))
				{
					continue;
				}
				if (!Box.IsInside(Transform.GetLocation() + FVector(0.f, 0.f, 50.f)))
				{
					continue;
				}
				Hit(Group, Index, Direction, static_cast<float>(Velocity.Size2D()), Mass, Impactor);
			}
		}
	}
}

void UGTPBreakableSubsystem::SpawnFixed(UHierarchicalInstancedStaticMeshComponent* Source, UStaticMesh* Mesh, const FTransform& Transform)
{
	FActorSpawnParameters Params;
	Params.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn;
	AStaticMeshActor* Actor = GetWorld()->SpawnActor<AStaticMeshActor>(Transform.GetLocation(), Transform.Rotator(), Params);
	if (!Actor)
	{
		return;
	}
	Actor->SetMobility(EComponentMobility::Movable);
	UStaticMeshComponent* Visual = Actor->GetStaticMeshComponent();
	Visual->SetStaticMesh(Mesh);
	Visual->SetWorldScale3D(Transform.GetScale3D());
	for (int32 Slot = 0; Slot < Source->GetNumMaterials(); ++Slot)
	{
		Visual->SetMaterial(Slot, Source->GetMaterial(Slot));
	}
	Visual->SetCollisionProfileName(TEXT("BlockAll"));
	if (bCarFurniture)
	{
		// A stump or a bent pole would stop the car that has just broken it, or lift it.
		LetCarsThrough(*Visual);
	}
	Actor->SetMobility(EComponentMobility::Static);
}

bool UGTPBreakableSubsystem::Hit(FGroup& Group, int32 InstanceIndex, const FVector& Direction, float ClosingCmS, float ImpactorMassKg, AActor* Impactor, const GTPCarFurniture::FShove* Blow)
{
	UHierarchicalInstancedStaticMeshComponent* Component = Group.Component.Get();
	const GTPBreak::FResult R = GTPBreak::Resolve(Group.Kind, Group.MassKg, ImpactorMassKg, ClosingCmS);
	if (!Component || (R.Outcome != GTPBreak::EOutcome::Topple && R.Outcome != GTPBreak::EOutcome::Break))
	{
		return false;
	}
	FTransform Transform;
	if (!Component->GetInstanceTransform(InstanceIndex, Transform, true))
	{
		return false;
	}
	UStaticMesh* Mesh = Component->GetStaticMesh();
	bool bInstanceStillThere = true;
	if (R.Outcome == GTPBreak::EOutcome::Break && Group.BrokenMesh.IsValid())
	{
		// A stump or a bent pole stays in place; the top (if any) falls, else nothing falls.
		UStaticMesh* Stays = Cast<UStaticMesh>(Group.BrokenMesh.TryLoad());
		if (Stays)
		{
			SpawnFixed(Component, Stays, Transform);
			UStaticMesh* Top = Group.TopMesh.IsValid() ? Cast<UStaticMesh>(Group.TopMesh.TryLoad()) : nullptr;
			Component->RemoveInstance(InstanceIndex);
			++TotalHit;
			bInstanceStillThere = false;
			if (!Top)
			{
				GTP_TRACE(LogGTPBreakables, TEXT("breakables: %s broken by %s at %s, %.0f km/h"), *GetNameSafe(Mesh), *GetNameSafe(Impactor), *Transform.GetLocation().ToCompactString(), ClosingCmS * 0.036f);
				return true;
			}
			Mesh = Top;
		}
	}

	FActorSpawnParameters Params;
	Params.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn;
	AStaticMeshActor* Body = GetWorld()->SpawnActor<AStaticMeshActor>(Transform.GetLocation(), Transform.Rotator(), Params);
	if (!Body)
	{
		return !bInstanceStillThere;
	}
	Body->SetMobility(EComponentMobility::Movable);
	UStaticMeshComponent* Visual = Body->GetStaticMeshComponent();
	Visual->SetStaticMesh(Mesh);
	Visual->SetWorldScale3D(Transform.GetScale3D());
	for (int32 Slot = 0; Slot < Component->GetNumMaterials(); ++Slot)
	{
		Visual->SetMaterial(Slot, Component->GetMaterial(Slot));
	}
	Visual->SetCollisionProfileName(TEXT("PhysicsActor"));
	if (Blow)
	{
		LetCarsThrough(*Visual);
	}
	Visual->SetSimulatePhysics(true);
	Visual->SetMassOverrideInKg(NAME_None, Group.MassKg, true);
	const FVector Throw = Blow ? FVector(Blow->Speed.X, Blow->Speed.Y, Blow->Up) : Direction * R.ThrowCmS + FVector(0.f, 0.f, R.ThrowCmS * 0.25f);
	Visual->SetPhysicsLinearVelocity(Throw);
	const float Tumble = Blow && Group.MassKg > 40.f ? 1.5f : 4.f;
	Visual->SetPhysicsAngularVelocityInRadians(FVector::CrossProduct(FVector::UpVector, Direction) * Tumble + FVector::UpVector * (Blow ? Blow->Spin : 0.f));
	Body->SetLifeSpan(ThrownLifetime);
	GTP_TRACE(LogGTPBreakables, TEXT("breakables: %s, %s of %.0f kg, knocked over by %s at %s, %.0f km/h, %.1f lost"), *Body->GetName(), *GetNameSafe(Mesh), Group.MassKg, *GetNameSafe(Impactor),
		*Transform.GetLocation().ToCompactString(), ClosingCmS * 0.036f, Blow ? Blow->CarLoss * 0.036f : R.ImpactorLossKmh);
	if (bInstanceStillThere)
	{
		Component->RemoveInstance(InstanceIndex);
		++TotalHit;
	}

	Thrown.Add(Body);
	Thrown.RemoveAll([](const TWeakObjectPtr<AStaticMeshActor>& P) { return !P.IsValid(); });
	while (Thrown.Num() > MaxLive())
	{
		if (AStaticMeshActor* Oldest = Thrown[0].Get())
		{
			Oldest->Destroy();
		}
		Thrown.RemoveAt(0);
	}

	// The car gives up a little speed for the momentum it hands over.
	if (!Blow && R.ImpactorLossKmh > 0.01f && Impactor->IsA<AGTPVehicle>())
	{
		if (UPrimitiveComponent* Root = Cast<UPrimitiveComponent>(Impactor->GetRootComponent()))
		{
			Root->AddImpulse(-Direction * (R.ImpactorLossKmh / 0.036f), NAME_None, true);
		}
	}
	return true;
}
