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

#include <algorithm>
#include <array>

DEFINE_LOG_CATEGORY_STATIC(LogGTPStreetScan, Log, All);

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
/** A bench deeper than this goes round a tree or is a table with its seats: nobody knows how to sit on it. */
constexpr float MostHalfDeep = 60.f;
/** What is let down on a bench to feel its heights: wider than the gap between two planks. */
constexpr float Finger = 4.f;
/** A bench further than this off the side of the nearest walkway is on nobody's way. */
constexpr float OffWalkway = 220.f;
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
		Thing.bBench = Mesh->GetName().Contains(TEXT("Bench"));
		Thing.Size = static_cast<float>(FMath::Abs(At.GetScale3D().Z));
	}
}

bool FGTPStreetScan::StandsOnGround(const UWorld& World, const FPending& Each, float& OutGround)
{
	OutGround = Each.Bottom;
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
	OutGround = Grounds[FMath::Min(1, Grounds.Num() - 1)];
	return Each.Top > OutGround + GTPStreetScanLocal::Knee && Each.Bottom < OutGround + GTPStreetScanLocal::OverHead;
}

bool FGTPStreetScan::ReadSeat(const UWorld& World, const FPending& Each, float Ground, GTPSeat::FBench& Out)
{
	Out.Thing = Each.Thing;
	if (Out.HalfDeep() > GTPStreetScanLocal::MostHalfDeep)
	{
		return false;
	}
	// On its triangles: its simple shape is often one hull, from the edge of the seat to the top of the back.
	const FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPStreetScanSeat), true);
	const FCollisionShape Finger = FCollisionShape::MakeSphere(GTPStreetScanLocal::Finger);
	const GTPWalk::FPoint Long = Out.Long();
	const GTPWalk::FPoint Deep = Out.Deep();
	std::array<float, GTPSeat::Across> Heights;
	for (int32 Place = 0; Place < GTPSeat::Across; ++Place)
	{
		const float Aside = Out.HalfDeep() * (2.f * static_cast<float>(Place) / static_cast<float>(GTPSeat::Across - 1) - 1.f);
		float Height = -1.f;
		// At two places of its length, the lower of the two: an arm rest is not the back.
		for (const float Part : {-0.3f, 0.22f})
		{
			const float X = Out.Thing.X + Long.X * Part * Out.HalfLong() + Deep.X * Aside;
			const float Y = Out.Thing.Y + Long.Y * Part * Out.HalfLong() + Deep.Y * Aside;
			FHitResult Hit;
			if (World.SweepSingleByObjectType(Hit, FVector(X, Y, Each.Top + 8.f), FVector(X, Y, Ground + 8.f), FQuat::Identity, FCollisionObjectQueryParams(ECC_WorldStatic), Finger, Params)
				&& !Hit.bStartPenetrating && Hit.GetComponent() == Each.Component.Get())
			{
				const float Here = static_cast<float>(Hit.ImpactPoint.Z) - Ground;
				Height = Height < 0.f ? Here : FMath::Min(Height, Here);
			}
		}
		Heights[static_cast<std::size_t>(Place)] = Height;
	}
	Out.Shape = GTPSeat::Read(Heights, Out.HalfDeep());
	const UStaticMeshComponent* Component = Cast<UStaticMeshComponent>(Each.Component.Get());
	const FString Name = Component && Component->GetStaticMesh() ? Component->GetStaticMesh()->GetName() : FString();
	bool bKnown = false;
	for (const GTPSeat::FKnown& Known : GTPSeat::KnownBenches())
	{
		if (!Out.Shape.bSeat && Name == UTF8_TO_TCHAR(Known.Mesh))
		{
			// One hull was met, or nothing one sits on: its triangles as they were read beforehand.
			bool bTold = false;
			const std::array<float, GTPSeat::Across> Stands = GTPSeat::AsItStands(Known, Each.Size, Heights, bTold);
			if (bTold)
			{
				Out.Shape = GTPSeat::Read(Stands, Out.HalfDeep());
				bKnown = Out.Shape.bSeat;
			}
		}
	}
	if (!SaidSeats.Contains(Name))
	{
		SaidSeats.Add(Name);
		FString Told;
		for (const float Height : Heights)
		{
			Told += FString::Printf(TEXT(" %.0f"), Height);
		}
		UE_LOG(LogGTPStreetScan, Log, TEXT("crowd: bench %s: across it%s cm (half depth %.0f): %s, seat %.0f cm high, open sides %d %d"), *Name, *Told, Out.HalfDeep(),
			bKnown ? TEXT("seat by its known heights") : (Out.Shape.bSeat ? TEXT("seat read") : TEXT("NO SEAT")), Out.Shape.bSeat ? Out.Shape.Height : 0.f, Out.Shape.bOpen[0] ? 1 : 0, Out.Shape.bOpen[1] ? 1 : 0);
	}
	return Out.Shape.bSeat;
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
			float Ground = 0.f;
			if (StandsOnGround(World, Each, Ground))
			{
				Found.push_back(Each.Thing);
				if (Walkways && Each.bBench)
				{
					GTPSeat::FBench Bench;
					if (ReadSeat(World, Each, Ground, Bench))
					{
						Bench.Edge = GTPSeat::WalkwayBy(*Walkways, GTPWalk::FPoint{Bench.Thing.X, Bench.Thing.Y}, GTPStreetScanLocal::OffWalkway);
						FoundBenches.push_back(Bench);
					}
					else
					{
						++NoSeat;
					}
				}
			}
		}
		if (Pending.Num() == 0)
		{
			bLooking = false;
			Store.Put(LookingI, LookingJ, Found, Now);
			Found.clear();
			// Those of this square anew, and none too far away.
			const FVector2D Here(Player.X, Player.Y);
			Benches.erase(std::remove_if(Benches.begin(), Benches.end(), [this, &Here](const GTPSeat::FBench& Each)
			{
				return (GTPStreetThings::FStore::IndexOf(Each.Thing.X) == LookingI && GTPStreetThings::FStore::IndexOf(Each.Thing.Y) == LookingJ)
					|| FVector2D::Distance(Here, FVector2D(Each.Thing.X, Each.Thing.Y)) > GTPStreetScanLocal::KeepReach;
			}), Benches.end());
			Benches.insert(Benches.end(), FoundBenches.begin(), FoundBenches.end());
			FoundBenches.clear();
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
