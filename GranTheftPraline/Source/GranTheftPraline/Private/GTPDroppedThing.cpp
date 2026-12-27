#include "GTPDroppedThing.h"

#include "Components/SceneComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "Materials/MaterialInterface.h"
#include "TimerManager.h"

AGTPDroppedThing::AGTPDroppedThing()
{
	PrimaryActorTick.bCanEverTick = true;
	SetRootComponent(CreateDefaultSubobject<USceneComponent>(TEXT("Root")));
	RootComponent->SetMobility(EComponentMobility::Movable);
	SetCanBeDamaged(false);
}

bool AGTPDroppedThing::Drop(UWorld* World, const TArray<UStaticMeshComponent*>& Pieces, const GTPLetGo::FThing& Thing, float GroundZ, const FVector& Drift, const FVector& Away, const FTransform& Middle)
{
	if (!World || Pieces.IsEmpty() || !Pieces[0])
	{
		return false;
	}
	int32 There = 0;
	for (TActorIterator<AGTPDroppedThing> It(World); It; ++It)
	{
		++There;
	}
	if (There >= Most)
	{
		return false;
	}
	FActorSpawnParameters Params;
	Params.ObjectFlags |= RF_Transient;
	Params.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn;
	const FTransform Was(Pieces[0]->GetComponentQuat() * Middle.GetRotation(), Pieces[0]->GetComponentTransform().TransformPosition(Middle.GetLocation()));
	AGTPDroppedThing* Dropped = World->SpawnActor<AGTPDroppedThing>(AGTPDroppedThing::StaticClass(), Was, Params);
	if (!Dropped)
	{
		return false;
	}
	for (const UStaticMeshComponent* Piece : Pieces)
	{
		if (!Piece)
		{
			continue;
		}
		UStaticMeshComponent* Copy = NewObject<UStaticMeshComponent>(Dropped);
		Copy->SetStaticMesh(Piece->GetStaticMesh());
		Copy->SetMobility(EComponentMobility::Movable);
		Copy->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		Copy->SetGenerateOverlapEvents(false);
		Copy->SetCanEverAffectNavigation(false);
		Copy->SetCastShadow(false);
		Copy->bReceivesDecals = false;
		Copy->bAffectDistanceFieldLighting = false;
		Copy->SetCullDistance(3500.f);
		Copy->SetupAttachment(Dropped->GetRootComponent());
		// Its place beside the first one, without the sizes, which are not the same on the three sides.
		FTransform Beside = FTransform(Piece->GetComponentQuat(), Piece->GetComponentLocation()).GetRelativeTransform(Was);
		Beside.SetScale3D(Piece->GetComponentScale());
		Copy->SetRelativeTransform(Beside);
		Copy->RegisterComponent();
		for (int32 Slot = 0; Slot < Piece->GetNumMaterials(); ++Slot)
		{
			Copy->SetMaterial(Slot, Piece->GetMaterial(Slot));
		}
		Dropped->Copies.Add(Copy);
	}
	Dropped->Kind = Thing;
	Dropped->Start = Was.GetLocation();
	Dropped->Held = Was.GetRotation();
	Dropped->Ground = GroundZ;
	Dropped->Speed = FVector(Drift.X, Drift.Y, 0.0);
	if (Thing.bStands)
	{
		// X goes down along the fingers, Z is the thin side: it topples onto that one, away from him.
		Dropped->Straight = FQuat::FindBetweenNormals(Was.GetRotation().GetAxisX(), FVector::DownVector) * Was.GetRotation();
		const FVector Side = Dropped->Straight.GetAxisZ().GetSafeNormal2D();
		Dropped->Over = FVector::DotProduct(Side, Away) < 0.0 ? -Side : Side;
	}
	else
	{
		const FVector Face = Was.GetRotation().GetAxisZ();
		Dropped->Straight = FQuat::FindBetweenNormals(Face, Face.Z < 0.0 ? FVector::DownVector : FVector::UpVector) * Was.GetRotation();
	}
	return true;
}

void AGTPDroppedThing::Tick(float DeltaTime)
{
	Super::Tick(DeltaTime);
	Age += DeltaTime;
	Place();
}

void AGTPDroppedThing::Place()
{
	const GTPLetGo::FWay Way = GTPLetGo::Fall(Kind, static_cast<float>(Start.Z) - Ground, Age);
	FVector At = Start + Speed * Way.Air + Over * Way.Along;
	At.Z = Ground + Way.Up;
	const FQuat Topples(FVector::CrossProduct(FVector::UpVector, Over), Way.Topples);
	SetActorLocationAndRotation(At, Topples * FQuat::Slerp(Held, Straight, Way.Straight), false, nullptr, ETeleportType::None);
	if (Way.bLies)
	{
		SetActorTickEnabled(false);
		GetWorldTimerManager().SetTimer(LeaveTimer, this, &AGTPDroppedThing::LeaveUnseen, 5.f, true, 45.f);
	}
}

void AGTPDroppedThing::LeaveUnseen()
{
	if (!WasRecentlyRendered(1.f))
	{
		Destroy();
	}
}
