#include "GTPStreetScan.h"

#include "CollisionQueryParams.h"
#include "Components/InstancedStaticMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/HitResult.h"
#include "Engine/OverlapResult.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "HAL/PlatformTime.h"
#include "PhysicsEngine/BodySetup.h"

namespace GTPStreetScanLocal
{
/** The squares within this many of the player's are kept known, each looked at again after so many seconds. */
constexpr int32 Squares = 3;
constexpr double AgainSeconds = 20.0;
constexpr float KeepReach = 12000.f;
/** Things looked at in a frame, four traces each. */
constexpr int32 ThingsPerFrame = 8;
/** Lower than this he steps over it; what begins higher than this hangs over his head. */
constexpr float Knee = 35.f;
constexpr float OverHead = 160.f;
constexpr float MostHalfLength = 350.f;
constexpr float MostHalfWidth = 200.f;
/** From the player's ground, up and down, where the pavements around him are looked for. */
constexpr float Levels = 500.f;
}

FBox FGTPStreetScan::ShapeOf(const UStaticMesh& Mesh)
{
	if (const FBox* Known = Shapes.Find(TWeakObjectPtr<const UStaticMesh>(&Mesh)))
	{
		return *Known;
	}
	TArray<FBox> Parts;
	const UBodySetup* Setup = Mesh.GetBodySetup();
	if (Setup && Setup->CollisionTraceFlag != CTF_UseComplexAsSimple)
	{
		const FKAggregateGeom& Shape = Setup->AggGeom;
		for (const FKBoxElem& Each : Shape.BoxElems)
		{
			Parts.Add(Each.CalcAABB(FTransform::Identity, 1.f));
		}
		for (const FKSphereElem& Each : Shape.SphereElems)
		{
			Parts.Add(Each.CalcAABB(FTransform::Identity, 1.f));
		}
		for (const FKSphylElem& Each : Shape.SphylElems)
		{
			Parts.Add(Each.CalcAABB(FTransform::Identity, 1.f));
		}
		for (const FKConvexElem& Each : Shape.ConvexElems)
		{
			Parts.Add(Each.CalcAABB(FTransform::Identity, FVector::OneVector));
		}
	}
	FBox Out(ForceInit);
	if (Parts.Num() == 0)
	{
		Out = Mesh.GetBoundingBox();
	}
	else
	{
		double Lowest = Parts[0].Min.Z;
		for (const FBox& Part : Parts)
		{
			Lowest = FMath::Min(Lowest, Part.Min.Z);
		}
		for (const FBox& Part : Parts)
		{
			// The crown of a tree and the arm of a lamp are over the heads.
			if (Part.Min.Z < Lowest + GTPStreetScanLocal::OverHead)
			{
				Out += Part;
			}
		}
	}
	return Shapes.Add(TWeakObjectPtr<const UStaticMesh>(&Mesh), Out);
}

void FGTPStreetScan::Look(const UWorld& World, int32 I, int32 J, float GroundZ)
{
	const float Square = GTPStreetThings::FStore::Square;
	const FVector Centre((I + 0.5f) * Square, (J + 0.5f) * Square, GroundZ);
	TArray<FOverlapResult> Overlaps;
	const FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPStreetScan), false);
	World.OverlapMultiByObjectType(Overlaps, Centre, FQuat::Identity, FCollisionObjectQueryParams(ECC_WorldStatic),
		FCollisionShape::MakeBox(FVector(Square * 0.5f, Square * 0.5f, GTPStreetScanLocal::Levels)), Params);
	for (const FOverlapResult& Each : Overlaps)
	{
		const UStaticMeshComponent* Component = Cast<UStaticMeshComponent>(Each.GetComponent());
		const UStaticMesh* Mesh = Component ? Component->GetStaticMesh() : nullptr;
		if (!Mesh || Component->GetCollisionResponseToChannel(ECC_Pawn) != ECR_Block)
		{
			continue;
		}
		FTransform At = Component->GetComponentTransform();
		if (const UInstancedStaticMeshComponent* Many = Cast<UInstancedStaticMeshComponent>(Component))
		{
			if (!Many->GetInstanceTransform(Each.ItemIndex, At, true))
			{
				continue;
			}
		}
		const FBox Shape = ShapeOf(*Mesh);
		const FVector Forward = At.GetUnitAxis(EAxis::X).GetSafeNormal2D();
		if (!Shape.IsValid || Forward.IsNearlyZero())
		{
			continue;
		}
		const FVector Extent = Shape.GetExtent() * At.GetScale3D().GetAbs();
		const FVector Middle = At.TransformPosition(Shape.GetCenter());
		const float Longer = static_cast<float>(FMath::Max(Extent.X, Extent.Y));
		const float Shorter = static_cast<float>(FMath::Min(Extent.X, Extent.Y));
		// Each in the square its middle is in, not in all those it touches.
		if (Longer > GTPStreetScanLocal::MostHalfLength || Shorter > GTPStreetScanLocal::MostHalfWidth || Extent.Z * 2.0 < GTPStreetScanLocal::Knee
			|| GTPStreetThings::FStore::IndexOf(static_cast<float>(Middle.X)) != I || GTPStreetThings::FStore::IndexOf(static_cast<float>(Middle.Y)) != J)
		{
			continue;
		}
		FPending& Thing = Pending.AddDefaulted_GetRef();
		Thing.Thing.X = static_cast<float>(Middle.X);
		Thing.Thing.Y = static_cast<float>(Middle.Y);
		Thing.Thing.FX = static_cast<float>(Forward.X);
		Thing.Thing.FY = static_cast<float>(Forward.Y);
		Thing.Thing.HalfLength = static_cast<float>(Extent.X);
		Thing.Thing.HalfWidth = static_cast<float>(Extent.Y);
		Thing.Bottom = static_cast<float>(Middle.Z - Extent.Z);
		Thing.Top = static_cast<float>(Middle.Z + Extent.Z);
		Thing.Component = Component;
	}
}

bool FGTPStreetScan::StandsOnGround(const UWorld& World, const FPending& Each)
{
	const UPrimitiveComponent* Component = Each.Component.Get();
	if (!Component)
	{
		return false;
	}
	FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPStreetScanGround), false);
	Params.AddIgnoredComponent(Component);
	const GTPStreetThings::FThing& T = Each.Thing;
	TArray<float, TInlineAllocator<4>> Grounds;
	for (int32 Side = 0; Side < 4; ++Side)
	{
		const float Hand = Side % 2 ? 1.f : -1.f;
		const float Along = Side < 2 ? Hand * (T.HalfLength + 40.f) : 0.f;
		const float Across = Side < 2 ? 0.f : Hand * (T.HalfWidth + 40.f);
		const float X = T.X + T.FX * Along - T.FY * Across;
		const float Y = T.Y + T.FY * Along + T.FX * Across;
		FHitResult Hit;
		if (World.LineTraceSingleByObjectType(Hit, FVector(X, Y, Each.Top + 10.f), FVector(X, Y, Each.Bottom - GTPStreetScanLocal::OverHead),
				FCollisionObjectQueryParams(ECC_WorldStatic), Params) && !Hit.bStartPenetrating)
		{
			Grounds.Add(static_cast<float>(Hit.ImpactPoint.Z));
		}
	}
	if (Grounds.Num() == 0)
	{
		return false;
	}
	// Beside it there may be a wall, another thing or the edge of a quay: the second lowest is the ground.
	Grounds.Sort();
	const float Ground = Grounds[FMath::Min(1, Grounds.Num() - 1)];
	return Each.Top > Ground + GTPStreetScanLocal::Knee && Each.Bottom < Ground + GTPStreetScanLocal::OverHead;
}

void FGTPStreetScan::Update(const UWorld& World, const FVector& Player, float GroundZ)
{
	const double Started = FPlatformTime::Seconds();
	const double Now = World.GetTimeSeconds();
	if (bLooking)
	{
		for (int32 Count = 0; Count < GTPStreetScanLocal::ThingsPerFrame && Pending.Num() > 0; ++Count)
		{
			const FPending Each = Pending.Pop();
			if (StandsOnGround(World, Each))
			{
				Found.push_back(Each.Thing);
			}
		}
		if (Pending.Num() == 0)
		{
			bLooking = false;
			Store.Put(LookingI, LookingJ, Found, Now);
			Found.clear();
		}
	}
	else
	{
		// The nearest square that was not looked at for a while.
		const int32 MiddleI = GTPStreetThings::FStore::IndexOf(static_cast<float>(Player.X));
		const int32 MiddleJ = GTPStreetThings::FStore::IndexOf(static_cast<float>(Player.Y));
		int32 Nearest = MAX_int32;
		for (int32 I = -GTPStreetScanLocal::Squares; I <= GTPStreetScanLocal::Squares; ++I)
		{
			for (int32 J = -GTPStreetScanLocal::Squares; J <= GTPStreetScanLocal::Squares; ++J)
			{
				if (I * I + J * J < Nearest && Now - Store.WhenSeen(MiddleI + I, MiddleJ + J) > GTPStreetScanLocal::AgainSeconds)
				{
					Nearest = I * I + J * J;
					LookingI = MiddleI + I;
					LookingJ = MiddleJ + J;
				}
			}
		}
		if (Nearest != MAX_int32)
		{
			bLooking = true;
			Store.KeepNear(static_cast<float>(Player.X), static_cast<float>(Player.Y), GTPStreetScanLocal::KeepReach);
			Look(World, LookingI, LookingJ, GroundZ);
		}
	}
	Slowest = FMath::Max(Slowest, (FPlatformTime::Seconds() - Started) * 1000.0);
}
