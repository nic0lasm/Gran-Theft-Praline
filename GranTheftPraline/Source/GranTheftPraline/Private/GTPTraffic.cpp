#include "GTPTraffic.h"
#include "GTPCarDetail.h"
#include "GTPCarSignal.h"
#include "GTPCityMap.h"

#include "GTPDeterminism.h"
#include "GTPEnvironmentSubsystem.h"
#include "GTPFlightCircuit.h"
#include "GTPLaneRoute.h"
#include "GTPLooseThings.h"
#include "GTPPathEase.h"
#include "GTPRoadWidth.h"
#include "GTPShutInLogic.h"
#include "GTPStreetHeight.h"
#include "GTPStreetPeople.h"
#include "GTPLog.h"
#include "GTPVehicle.h"
#include "GTPCarPaint.h"
#include "GTPTrafficGhost.h"
#include "GTPParkedCars.h"
#include "GTPFarTraffic.h"
#include "GTPKerbSpot.h"
#include "GTPTrafficFar.h"
#include "GTPLiteDriver.h"
#include "GTPHornComponent.h"
#include "GTPThreat.h"
#include "GTPIncidentLogic.h"
#include "GTPLeftCars.h"
#include "GTPTrafficIncident.h"
#include "GTPWeapon.h"
#include "GTPWanted.h"
#include "GameFramework/Controller.h"
#include "Misc/ScopeExit.h"
#include "Modules/ModuleManager.h"
#include "EngineUtils.h"
#include "CoreGlobals.h"
#include "ChaosWheeledVehicleMovementComponent.h"
#include "AIController.h"
#include "CollisionQueryParams.h"
#include "Components/LightComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "Engine/StaticMesh.h"
#include "Materials/MaterialInterface.h"
#include "Engine/World.h"
#include "Engine/OverlapResult.h"
#include "Components/InstancedStaticMeshComponent.h"
#include "GameFramework/Character.h"
#include "GameFramework/GameModeBase.h"
#include "GameFramework/PlayerController.h"
#include "Kismet/GameplayStatics.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"

#include <algorithm>
#include <vector>

DEFINE_LOG_CATEGORY_STATIC(LogGTPTraffic, Log, All);

namespace
{
	constexpr float CmToM = 0.01f;
	/** Metres of lanes chosen ahead of the current one (see tools/vehicles/traffic_sim). */
	constexpr float RouteAheadM = 50.f;
	/** A lane follower with a goal looks for its way again this often (the goal is a car that flees). */
	constexpr double FollowerReplanSeconds = 2.0;

	/** Centimetres between Location and the lane's line from its point First on (huge when nothing is left of it). */
	float FollowerDistanceToLane(const TArray<FVector>& Points, const FVector& Location, int32 First)
	{
		const FVector2D P(Location.X, Location.Y);
		float Best = TNumericLimits<float>::Max();
		for (int32 Index = FMath::Max(First, 0); Index + 1 < Points.Num(); ++Index)
		{
			const FVector2D A(Points[Index].X, Points[Index].Y);
			const FVector2D B(Points[Index + 1].X, Points[Index + 1].Y);
			Best = FMath::Min(Best, static_cast<float>(FVector2D::Distance(P, FMath::ClosestPointOnSegment2D(P, A, B))));
		}
		return Best;
	}

	/**
	 * Height of a parked car's pivot above the ground at spawn, so that the lowest point of its mesh
	 * starts 40 cm above the road for every car (as our cars, pivot at the ground, always did):
	 * City Sample's meshes put that point anywhere from 0 to 42 cm above their pivot.
	 * Read from the skeletal mesh's bounds on the class defaults.
	 */
	float ParkedClearance(TSubclassOf<AGTPVehicle> Class)
	{
		const AGTPVehicle* Defaults = Class ? Class->GetDefaultObject<AGTPVehicle>() : nullptr;
		const USkeletalMeshComponent* Body = Defaults ? Defaults->GetMesh() : nullptr;
		const USkeletalMesh* Mesh = Body ? Body->GetSkeletalMeshAsset() : nullptr;
		if (!Mesh)
		{
			return 40.f;
		}
		const FBoxSphereBounds Bounds = Mesh->GetBounds();
		const float Bottom = static_cast<float>(Bounds.Origin.Z - Bounds.BoxExtent.Z) + static_cast<float>(Body->GetRelativeLocation().Z);
		return FMath::Clamp(40.f - Bottom, -100.f, 200.f);
	}

	/** A parked car of Class seen from above (cm): how far its mesh's bounds reach ahead of its origin, behind it, and to each side. */
	void ParkedBody(TSubclassOf<AGTPVehicle> Class, float& OutFront, float& OutBack, float& OutHalfWidth)
	{
		OutFront = 230.f;
		OutBack = 230.f;
		OutHalfWidth = 95.f;
		const AGTPVehicle* Defaults = Class ? Class->GetDefaultObject<AGTPVehicle>() : nullptr;
		const USkeletalMeshComponent* Body = Defaults ? Defaults->GetMesh() : nullptr;
		const USkeletalMesh* Mesh = Body ? Body->GetSkeletalMeshAsset() : nullptr;
		if (!Mesh)
		{
			return;
		}
		const FBoxSphereBounds Bounds = Mesh->GetBounds();
		float Centre = static_cast<float>(Bounds.Origin.X);
		float HalfLength = static_cast<float>(Bounds.BoxExtent.X);
		float HalfWidth = static_cast<float>(Bounds.BoxExtent.Y);
		// A mesh turned a quarter turn in its car (modelled along Y): its length is along Y.
		const float MeshYaw = FMath::Abs(static_cast<float>(FRotator::NormalizeAxis(Body->GetRelativeRotation().Yaw)));
		if (MeshYaw > 45.f && MeshYaw < 135.f)
		{
			Centre = 0.f;
			HalfLength = static_cast<float>(Bounds.BoxExtent.Y);
			HalfWidth = static_cast<float>(Bounds.BoxExtent.X);
		}
		Centre += static_cast<float>(Body->GetRelativeLocation().X);
		OutFront = FMath::Clamp(Centre + HalfLength, 100.f, 450.f);
		OutBack = FMath::Clamp(HalfLength - Centre, 100.f, 450.f);
		OutHalfWidth = FMath::Clamp(HalfWidth, 60.f, 150.f);
	}

	/** Actor seen from above, in metres, for the look a car takes at its own way (GTPTrafficJam.h). */
	GTPTrafficJam::FBody SeenFromAbove(const AActor& Actor)
	{
		GTPTrafficJam::FBody Body;
		FVector At = Actor.GetActorLocation();
		if (const AGTPVehicle* Car = Cast<AGTPVehicle>(&Actor))
		{
			const FVector Forward = Car->GetActorForwardVector().GetSafeNormal2D();
			float Front = 0.f, Back = 0.f, HalfWidth = 0.f;
			ParkedBody(Car->GetClass(), Front, Back, HalfWidth);
			At += Forward * ((Front - Back) * 0.5f);
			Body.DirX = static_cast<float>(Forward.X);
			Body.DirY = static_cast<float>(Forward.Y);
			Body.HalfLength = (Front + Back) * 0.5f * CmToM;
			// The mirrors, in the bounds, are above the bonnets.
			Body.HalfWidth = FMath::Min(HalfWidth, 95.f) * CmToM;
		}
		else if (Actor.IsA<APawn>())
		{
			Body.HalfLength = 0.4f;
			Body.HalfWidth = 0.4f;
		}
		else
		{
			FVector Centre = FVector::ZeroVector, Extent = FVector::ZeroVector;
			Actor.GetActorBounds(true, Centre, Extent);
			At = Centre;
			Body.HalfLength = static_cast<float>(Extent.X) * CmToM;
			Body.HalfWidth = static_cast<float>(Extent.Y) * CmToM;
		}
		Body.X = static_cast<float>(At.X) * CmToM;
		Body.Y = static_cast<float>(At.Y) * CmToM;
		return Body;
	}
}

float FGTPTrafficLane::LengthCm() const
{
	float Length = 0.f;
	for (int32 Index = 1; Index < Points.Num(); ++Index)
	{
		Length += static_cast<float>(FVector::Dist2D(Points[Index - 1], Points[Index]));
	}
	return Length;
}

// --- Lane follower (demo driving) -------------------------------------------

bool FGTPLaneFollower::StartNear(AGTPTrafficNetwork* InNetwork, const FVector& Location, float YawDegrees, float MaxDistanceCm)
{
	int32 Lane = INDEX_NONE, Point = 0;
	if (!InNetwork)
	{
		return false;
	}
	// A flight on the circuit of the map: a lane of the circuit when one is near, before the nearest lane of all. The
	// theft of -GTARun is on the right-hand lane of the quay, 3 m from the lane the approach starts on.
	const bool bOnCircuitLane = bFollowCircuit && InNetwork->FindNearestLane(Location, YawDegrees, MaxDistanceCm, Lane, Point, true);
	if (!bOnCircuitLane && !InNetwork->FindNearestLane(Location, YawDegrees, MaxDistanceCm, Lane, Point, false, bGoesOnOnly))
	{
		return false;
	}
	Network = InNetwork;
	Route.Reset();
	Route.Add(Lane);
	LaneBehind.clear();
	Closest = Point;
	Plan();
	if ((bFollowCircuit || bDriveCircuitLines) && InNetwork->GetFlightCircuit().LineOf(Lane))
	{
		// The lane is driven on its line (Plan): the closest point is one of the line's, not of the lane's.
		const float AtX = static_cast<float>(Location.X) * CmToM;
		const float AtY = static_cast<float>(Location.Y) * CmToM;
		float NearestSquared = TNumericLimits<float>::Max();
		Closest = 0;
		for (int32 Index = 0; Index < CurrentLaneLength && Index < static_cast<int32>(Path.size()); ++Index)
		{
			const float GapSquared = FMath::Square(Path[Index].X - AtX) + FMath::Square(Path[Index].Y - AtY);
			if (GapSquared < NearestSquared)
			{
				NearestSquared = GapSquared;
				Closest = Index;
			}
		}
	}
	return true;
}

float FGTPLaneFollower::OffPathMetres(const FVector& Location) const
{
	const int N = static_cast<int>(Path.size());
	if (N < 2 || Route.Num() == 0)
	{
		return 0.f;
	}
	const int I = FMath::Clamp(Closest, 0, N - 2);
	const FVector2D P(static_cast<float>(Location.X) * CmToM, static_cast<float>(Location.Y) * CmToM);
	// The closest of the segments before and after the closest point.
	float Best = TNumericLimits<float>::Max();
	for (int S = FMath::Max(0, I - 1); S <= I; ++S)
	{
		const FVector2D A(Path[S].X, Path[S].Y);
		const FVector2D B(Path[S + 1].X, Path[S + 1].Y);
		Best = FMath::Min(Best, static_cast<float>(FVector2D::Distance(P, FMath::ClosestPointOnSegment2D(P, A, B))));
	}
	return Best;
}

float FGTPLaneFollower::MetresAhead(const FVector& Location, float AheadM, float AsideM) const
{
	return IsActive() ? GTPPathEase::MetresAhead(Path, Closest, static_cast<float>(Location.X) * CmToM, static_cast<float>(Location.Y) * CmToM, AheadM, AsideM) : -1.f;
}

bool FGTPLaneFollower::IsOnCircuit() const
{
	const AGTPTrafficNetwork* Net = Network.Get();
	return Net && Route.Num() > 0 && Net->GetFlightCircuit().IsKnown(Route[0]);
}

float FGTPLaneFollower::GetCircuitKmh() const
{
	const AGTPTrafficNetwork* Net = Network.Get();
	return Net && Route.Num() > 0 ? Net->GetFlightCircuit().KmhOf(Route[0]) : 0.f;
}

bool FGTPLaneFollower::HasCircuitEndPlace() const
{
	const AGTPTrafficNetwork* Net = Network.Get();
	return Net && Net->GetFlightCircuit().HasEndPlace();
}

bool FGTPLaneFollower::IsOnCircuitEndPlace() const
{
	const AGTPTrafficNetwork* Net = Network.Get();
	return Net && Route.Num() > 0 && Net->GetFlightCircuit().IsEndPlace(Route[0]);
}

float FGTPLaneFollower::GetCarriagewayM() const
{
	const AGTPTrafficNetwork* Net = Network.Get();
	return Net && Route.Num() > 0 && Net->GetLanes().IsValidIndex(Route[0]) ? Net->GetLanes()[Route[0]].CarriagewayM : 0.f;
}

int32 FGTPLaneFollower::LaneNear(const FVector& Point, float& OutMetres) const
{
	OutMetres = TNumericLimits<float>::Max();
	const AGTPTrafficNetwork* Net = Network.Get();
	if (!Net)
	{
		return INDEX_NONE;
	}
	int32 Best = INDEX_NONE;
	for (int32 Index = 0; Index < FMath::Min(Route.Num(), 2); ++Index)
	{
		if (!Net->GetLanes().IsValidIndex(Route[Index]))
		{
			continue;
		}
		const float Metres = FollowerDistanceToLane(Net->GetLanes()[Route[Index]].Points, Point, 0) * CmToM;
		if (Metres < OutMetres)
		{
			OutMetres = Metres;
			Best = Route[Index];
		}
	}
	return Best;
}

float FGTPLaneFollower::OpenRoadMetres(const TArray<FGTPTrafficLane>& Lanes, int32 Lane)
{
	if (!Lanes.IsValidIndex(Lane))
	{
		return 0.f;
	}
	return GTPDrive::OpenRoad(Lane, 6, OpenRoadWanted,
		[&Lanes](int Index) -> const TArray<int32>& { return Lanes[Index].Next; },
		[&Lanes](int Index) { return Lanes[Index].LengthCm() * CmToM; });
}

TArray<int32> FGTPLaneFollower::WayToGoal(const TArray<FGTPTrafficLane>& Lanes) const
{
	TArray<int32> Way;
	if (Route.Num() == 0 || !Lanes.IsValidIndex(Route.Last()))
	{
		return Way;
	}
	const int32 Start = Route.Last();
	const int32 Avoid = AvoidLane;
	const FVector Target = Goal;
	const auto GoalMetres = [&Lanes, &Target, Avoid](int Lane) -> float
	{
		return Lane == Avoid ? 1.e9f : FollowerDistanceToLane(Lanes[Lane].Points, Target, 0) * CmToM;
	};
	// On the car's own lane only what is still ahead of it counts: a goal behind it there is reached round the block.
	const float StartGoal = Route.Num() == 1
		? FollowerDistanceToLane(Lanes[Start].Points, Target, FMath::Clamp(Closest - 1, 0, FMath::Max(Lanes[Start].Points.Num() - 2, 0))) * CmToM
		: GoalMetres(Start);
	const std::vector<int> Found = GTPLaneRoute::Toward(Start, Lanes.Num(), StartGoal,
		[&Lanes](int Lane) -> const TArray<int32>& { return Lanes[Lane].Next; },
		[&Lanes](int Lane) -> float { return Lanes[Lane].LengthCm() * CmToM; }, GoalMetres);
	for (const int Lane : Found)
	{
		Way.Add(Lane);
	}
	return Way;
}

int32 FGTPLaneFollower::PickOpenToward(const TArray<FGTPTrafficLane>& Lanes, int32 Lane) const
{
	int32 Best = INDEX_NONE;
	double BestDistance = TNumericLimits<double>::Max();
	for (const int32 Candidate : Lanes[Lane].Next)
	{
		if (!Lanes.IsValidIndex(Candidate) || Lanes[Candidate].Points.Num() == 0 || Candidate == AvoidLane || OpenRoadMetres(Lanes, Candidate) < 80.f)
		{
			continue;
		}
		const double Distance = FVector::DistSquared2D(Lanes[Candidate].Points.Last(), Goal);
		if (Distance < BestDistance)
		{
			BestDistance = Distance;
			Best = Candidate;
		}
	}
	return Best;
}

void FGTPLaneFollower::Plan()
{
	AGTPTrafficNetwork* Net = Network.Get();
	if (!Net || Route.Num() == 0)
	{
		return;
	}
	const TArray<FGTPTrafficLane>& Lanes = Net->GetLanes();
	float AheadM = 0.f;
	for (int32 Index = 1; Index < Route.Num(); ++Index)
	{
		AheadM += Lanes[Route[Index]].LengthCm() * CmToM;
	}
	const float WantedAheadM = FMath::Max(RouteAheadM, AheadMeters);
	// A chase: the shortest way to the goal first, then, past its end, exits with open road behind them.
	const bool bWay = bHasGoal && bRouteToGoal;
	const TArray<int32> Way = bWay && AheadM < WantedAheadM ? WayToGoal(Lanes) : TArray<int32>();
	int32 WayIndex = 0;
	while (AheadM < WantedAheadM)
	{
		int32 Next = INDEX_NONE;
		if (WayIndex < Way.Num())
		{
			Next = Way[WayIndex++];
		}
		else if (bWay)
		{
			Next = PickOpenToward(Lanes, Route.Last());
		}
		// A flight on the circuit of the map: the next lane of the lap, or off the lap the exit that leads to it.
		bool bByCircuit = false;
		if (Next == INDEX_NONE && bFollowCircuit && !bHasGoal)
		{
			const int32 CircuitNext = Net->GetFlightCircuit().Next(Route.Last());
			if (Lanes.IsValidIndex(CircuitNext) && Lanes[Route.Last()].Next.Contains(CircuitNext))
			{
				Next = CircuitNext;
				bByCircuit = true;
			}
		}
		if (Next == INDEX_NONE)
		{
			Next = bHasGoal ? Net->PickNextToward(Route.Last(), Goal) : Net->PickNext(Route.Last(), GTPDeterminism::IsOn() ? &OwnRandom : nullptr);
		}
		if (Next != INDEX_NONE && bPreferStraight && !bHasGoal && !bByCircuit)
		{
			// Never an exit a fixed obstacle blocks; an exit that never ends first (a dead end stops the flight and the
			// script puts the car elsewhere); then the best way on within 500 m, its metres weighted by width and halved on
			// lanes driven lately (gate 75: the flight lost 17 s in two narrow streets, and went round the block of the rue
			// Gentil whose way in a fixed obstacle stops); then the exit whose first segment keeps the heading of the end
			// of this lane the best (GTPRoadWidth::ExitScore).
			const TArray<FVector>& From = Lanes[Route.Last()].Points;
			const FVector Heading = From.Num() >= 2 ? (From.Last() - From[From.Num() - 2]).GetSafeNormal2D() : FVector::ZeroVector;
			const auto NextOf = [&Lanes](int Index) -> const TArray<int32>& { return Lanes[Index].Next; };
			const auto LengthOf = [&Lanes](int Index) { return Lanes[Index].LengthCm() * CmToM; };
			const auto WeightOf = [this, &Lanes](int Index)
			{
				if (!Lanes.IsValidIndex(Index) || Lanes[Index].bBlocked)
				{
					return 0.f;
				}
				return GTPRoadWidth::MetreWeight(Lanes[Index].CarriagewayM) * (IsRecent(Index) ? 0.5f : 1.f);
			};
			float BestScore = -1.e10f;
			for (const int32 Candidate : Lanes[Route.Last()].Next)
			{
				if (!Lanes.IsValidIndex(Candidate))
				{
					continue;
				}
				const TArray<FVector>& To = Lanes[Candidate].Points;
				if (To.Num() >= 2)
				{
					const float Dot = static_cast<float>(FVector::DotProduct(Heading, (To[1] - To[0]).GetSafeNormal2D()));
					const FGTPTrafficLane& Exit = Lanes[Candidate];
					int NodesLeft = GTPRoadWidth::LookNodes;
					const float Quality = GTPRoadWidth::WayQuality(Candidate, GTPRoadWidth::LookDepth, GTPRoadWidth::LookMetres, NextOf, LengthOf, WeightOf, NodesLeft);
					const float Score = GTPRoadWidth::ExitScore(Exit.bBlocked, Exit.bNeverEnds, Quality, Dot);
					if (Score > BestScore)
					{
						BestScore = Score;
						Next = Candidate;
					}
				}
			}
		}
		if (Next == INDEX_NONE)
		{
			break;
		}
		Route.Add(Next);
		AheadM += Lanes[Next].LengthCm() * CmToM;
	}
	// The end of the lane left last stays at the head of the path (GTPDrive::KeptBehind).
	Path = LaneBehind;
	CurrentLaneLength = 0;
	for (int32 RouteIndex = 0; RouteIndex < Route.Num(); ++RouteIndex)
	{
		const int32 Lane = Route[RouteIndex];
		// A lane of the flight circuit is driven on its line (GTPFlightCircuit.h), the others on their own points.
		const std::vector<GTPFlightCircuit::FLinePoint>* DrivenLine = bFollowCircuit || bDriveCircuitLines ? Net->GetFlightCircuit().LineOf(Lane) : nullptr;
		if (DrivenLine)
		{
			for (const GTPFlightCircuit::FLinePoint& LinePoint : *DrivenLine)
			{
				Path.push_back({LinePoint.X, LinePoint.Y});
			}
		}
		else
		{
			for (const FVector& Point : Lanes[Lane].Points)
			{
				Path.push_back({static_cast<float>(Point.X) * CmToM, static_cast<float>(Point.Y) * CmToM});
			}
		}
		if (RouteIndex == 0)
		{
			CurrentLaneLength = static_cast<int32>(Path.size());
		}
	}
	if (bEasePath)
	{
		LanePath = Path;
		Path = GTPPathEase::Ease(LanePath, GTPPathEase::FSettings());
	}
}

bool FGTPLaneFollower::Step(const FVector& Location, float YawDegrees, float SpeedKmh, float MaxSpeedKmh, float ObstacleMetres, FGTPDriveCommand& Out,
	float LeaderSpeedMps)
{
	AGTPTrafficNetwork* Net = Network.Get();
	if (!Net || Route.Num() == 0)
	{
		return false;
	}
	const float Speed = SpeedKmh / 3.6f;
	const float LaneSpeed = (bIgnoreLaneLimit ? MaxSpeedKmh : FMath::Min(Net->GetLanes()[Route[0]].SpeedKmh, MaxSpeedKmh)) / 3.6f;
	if (bIgnoreLaneLimit)
	{
		// A chase: enough lanes known ahead to brake from the speed asked, or the end of the known path
		// caps the speed (50 m and the calm braking: 67 km/h for a police car asked 105).
		const float Needed = GTPDrive::PathNeeded(LaneSpeed, Settings);
		if (Needed > FMath::Max(RouteAheadM, AheadMeters))
		{
			AheadMeters = Needed;
			Plan();
		}
	}
	if (bRouteToGoal && bHasGoal && Route.Num() > 1)
	{
		const UWorld* World = Net->GetWorld();
		const double Now = World ? World->GetTimeSeconds() : 0.0;
		if (Now >= NextReplanTime)
		{
			// The goal has moved: the way is looked for again. The lanes the car can no longer avoid (its braking
			// distance and 20 m) are kept, so a bend it is braking for does not move under it.
			NextReplanTime = Now + FollowerReplanSeconds;
			const TArray<FGTPTrafficLane>& Lanes = Net->GetLanes();
			const float Keep = Speed * Speed / (2.f * FMath::Max(Settings.ComfortDecel, 0.1f)) + 20.f;
			float Ahead = 0.f;
			const int32 LastOfLane = FMath::Min(CurrentLaneLength, static_cast<int32>(Path.size())) - 1;
			for (int32 Index = FMath::Max(Closest, 0); Index < LastOfLane; ++Index)
			{
				Ahead += std::hypot(Path[Index + 1].X - Path[Index].X, Path[Index + 1].Y - Path[Index].Y);
			}
			int32 KeepLanes = 1;
			while (KeepLanes < Route.Num() && Ahead < Keep)
			{
				Ahead += Lanes[Route[KeepLanes]].LengthCm() * CmToM;
				++KeepLanes;
			}
			if (KeepLanes < Route.Num())
			{
				Route.SetNum(KeepLanes);
				Plan();
			}
		}
	}
	Out = GTPDrive::Decide(Path, static_cast<float>(Location.X) * CmToM, static_cast<float>(Location.Y) * CmToM,
		FMath::DegreesToRadians(YawDegrees), Speed, LaneSpeed, ObstacleMetres, Settings, Closest, LeaderSpeedMps);
	if (Closest >= CurrentLaneLength && Route.Num() > 1)
	{
		// The lane goes, its last metres stay: where lanes meet in a corner the car is in the middle of it, and the
		// bend is measured with the path before it (gate 83: 24 to 57 km/h wanted in the corner of the rue Childebert).
		// -LaneKeptBehind=0: the lane goes whole, as until gate 83.
		static const bool bKeepLaneEnd = []
		{
			int32 KeepSwitch = 1;
			FParse::Value(FCommandLine::Get(), TEXT("LaneKeptBehind="), KeepSwitch);
			return KeepSwitch != 0;
		}();
		std::vector<FGTPDrivePoint> Kept;
		if (bKeepLaneEnd)
		{
			Kept = bEasePath ? GTPDrive::KeptBehind(LanePath, CurrentLaneLength, GTPPathEase::FSettings().BehindM) : GTPDrive::KeptBehind(Path, CurrentLaneLength);
		}
		Closest += static_cast<int>(Kept.size()) - CurrentLaneLength;
		LaneBehind = MoveTemp(Kept);
		// The lanes left lately count for half in a flight's way on (Plan): it does not circle one block.
		RecentLanes.Add(Route[0]);
		if (RecentLanes.Num() > RecentCount)
		{
			RecentLanes.RemoveAt(0);
		}
		Route.RemoveAt(0);
		Plan();
	}
	// Route over: standing at the end of a dead-end lane.
	const bool bDeadEnd = Route.Num() == 1 && Net->GetLanes()[Route[0]].Next.Num() == 0 && Closest >= CurrentLaneLength - 2;
	if (bDeadEnd && Speed < 0.5f)
	{
		Route.Reset();
		return false;
	}
	return true;
}

// --- AI driver --------------------------------------------------------------

UGTPAIDriverComponent::UGTPAIDriverComponent()
{
	PrimaryComponentTick.bCanEverTick = true;
	PrimaryComponentTick.bStartWithTickEnabled = false;
	// Decide after physics moved the car this frame.
	PrimaryComponentTick.TickGroup = TG_PostPhysics;
}

void UGTPAIDriverComponent::Start(AGTPTrafficNetwork* InNetwork, int32 Lane, int32 StartPoint)
{
	Network = InNetwork;
	if (GTPDeterminism::IsOn())
	{
		// Seeded from the car's name (spawn order), not from a stream shared by all cars.
		DriverRandom.Initialize(static_cast<int32>(FCrc::StrCrc32(*GetOwner()->GetName()) & 0x7fffffff));
	}
	ReleaseJunctions();
	Route.Reset();
	Route.Add(Lane);
	Closest = StartPoint;
	StoppedTime = 0.f;
	PersonWait = GTPPersonAhead::FWait();
	OtherStopM = -1.f;
	PushTime = 0.f;
	BackOffTime = 0.f;
	MakeRoomLeft = 0.f;
	StandLeft = 0.f;
	WedgeCount = 0;
	FreeWayM = -1.f;
	InTheWay = nullptr;
	QueueBehind = nullptr;
	LetGoLeft = 0.f;
	GoFirstLeft = 0.f;
	bGaveBack = false;
	GoRound = GTPGoRound::FDriver();
	Trail.Points.clear();
	BackAlongM = 0.f;
	bGivesLaneUp = false;
	GhostSpeed = 0.f;
	GhostAlong = 0.f;
	bAtDeadEnd = false;
	// A car put back on a lane starts calm: pooled in panic, a Kangoo of gate 67 came back three times still
	// panicking (1.6 times its speed, red lights ignored) and ended nose to nose with a parked car.
	React = GTPTrafficReact::FBrain();
	BypassBlocker = nullptr;
	WaitingFor = nullptr;
	// Each driver has a temperament: speed, patience, what they do under threat.
	const float Roll = GTPDeterminism::IsOn() ? DriverRandom.FRand() : FMath::FRand();
	Temperament = GTPTrafficReact::PickTemperament(Roll);
	DriverSettings = GTPTrafficReact::ApplyTemperament(Network->ReactSettings, Temperament, TemperamentSpeed);
	if (Network->bGoRound)
	{
		// Everybody sounds the horn after about five seconds, those in a hurry a little sooner.
		const float Patience = Temperament == GTPTrafficReact::ETemperament::Hurried ? 0.8f : (Temperament == GTPTrafficReact::ETemperament::Timid ? 1.2f : 1.f);
		DriverSettings.HonkAfter = DriverSettings.PlayerHonkAfter = Network->RoundRules.HonkSeconds * Patience;
		DriverSettings.bPlanned = true;
	}
	if (AGTPVehicle* Vehicle = Cast<AGTPVehicle>(GetOwner()))
	{
		Vehicle->SetMayRest(Network->bCarsRest);
	}
	PlanRoute();
	SetComponentTickEnabled(true);
}

double UGTPAIDriverComponent::TickSeconds = 0.0;
int32 UGTPAIDriverComponent::TickCount = 0;
int32 UGTPAIDriverComponent::GhostPhysicsCaught = 0;

bool UGTPAIDriverComponent::PlaceGhost(int32 Lane, int32 Point, const FVector& Location, float YawDegrees, float SpeedMs)
{
	AGTPVehicle* Vehicle = Cast<AGTPVehicle>(GetOwner());
	if (!Vehicle || !Network)
	{
		GTP_TRACE(LogGTPTraffic, TEXT("traffic: %s cannot be placed as a ghost: %s"), *GetNameSafe(Vehicle), Vehicle ? TEXT("its driver has no network") : TEXT("no car"));
		return false;
	}
	SetGhost(true);
	// Already a ghost (put away in the pool, a far puppet): SetGhost kept the ride height measured back then.
	KeepRideHeightOnWheels(Vehicle, TEXT("placed"));
	Vehicle->SetActorLocationAndRotation(Location + FVector(0.f, 0.f, GhostRideHeight), FRotator(0.f, YawDegrees, 0.f), false, nullptr,
		ETeleportType::TeleportPhysics);
	Vehicle->NotePlaced(TEXT("placed as ghost"));
	Start(Network, Lane, Point);
	GhostSpeed = FMath::Max(0.f, SpeedMs);
	GhostAlong = 0.f;
	GhostGroundZ = static_cast<float>(Location.Z);
	GhostGroundAge = 1.f;
	return true;
}

void UGTPAIDriverComponent::KeepRideHeightOnWheels(const AGTPVehicle* Vehicle, const TCHAR* When)
{
	// On its wheels, the origin stands a little under or over its spawn height (pivot and suspension).
	const float Spawn = ParkedClearance(Vehicle->GetClass());
	if (GhostRideHeight >= Spawn - 80.f && GhostRideHeight <= Spawn + 60.f)
	{
		return;
	}
	GTP_TRACE(LogGTPTraffic, TEXT("traffic: %s %s %.0f cm above the ground, off its wheels: ridden at %.0f cm"), *Vehicle->GetName(), When,
		GhostRideHeight, Spawn);
	GhostRideHeight = Spawn;
}

void UGTPAIDriverComponent::HoldGhostKinematic(AGTPVehicle* Vehicle, const TCHAR* Where)
{
	USkeletalMeshComponent* Body = Vehicle->GetMesh();
	UChaosWheeledVehicleMovementComponent* Movement = Cast<UChaosWheeledVehicleMovementComponent>(Vehicle->GetVehicleMovementComponent());
	const bool bSimulated = Body && Body->IsSimulatingPhysics();
	const bool bChaosOn = Movement && Movement->IsComponentTickEnabled();
	if (!bGhost || (!bSimulated && !bChaosOn))
	{
		return;
	}
	++GhostPhysicsCaught;
	// The first ones named, with the last placement: which path left a ghost simulated is not known yet.
	if (GhostPhysicsCaught <= 20)
	{
		const UWorld* World = GetWorld();
		const double Now = World ? World->GetTimeSeconds() : 0.0;
		const TCHAR* What = bSimulated ? (bChaosOn ? TEXT("its physics and Chaos vehicle") : TEXT("its physics")) : TEXT("its Chaos vehicle");
		GTP_TRACE(LogGTPTraffic, TEXT("traffic: %s a ghost with %s on (%s, %.1f s after %s, %.0f km/h, up %.2f): off again, %d so far"),
			*Vehicle->GetName(), What, Where, Now - Vehicle->GetLastPlacedTime(), Vehicle->GetLastPlacedHow(),
			bSimulated ? Body->GetPhysicsLinearVelocity().Size() * 0.036 : 0.0, Vehicle->GetActorUpVector().Z, GhostPhysicsCaught);
	}
	if (bSimulated)
	{
		Body->SetPhysicsLinearVelocity(FVector::ZeroVector);
		Body->SetPhysicsAngularVelocityInDegrees(FVector::ZeroVector);
		Body->SetSimulatePhysics(false);
		// Its physics went off now: the pool's cooldown counts from here (PutAway).
		GhostSince = GetWorld() ? GetWorld()->GetTimeSeconds() : 0.0;
	}
	if (bChaosOn)
	{
		Movement->SetComponentTickEnabled(false);
	}
}

void UGTPAIDriverComponent::SetDecisionInterval(float Seconds)
{
	Seconds = FMath::Max(0.f, Seconds);
	if (!FMath::IsNearlyEqual(PrimaryComponentTick.TickInterval, Seconds))
	{
		SetComponentTickInterval(Seconds);
	}
}

bool UGTPAIDriverComponent::FindGround(const AGTPVehicle* Vehicle, const FVector& Location, float& OutZ, float ReachCm) const
{
	FHitResult Hit;
	FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPTrafficGhostGround), false, Vehicle);
	FCollisionObjectQueryParams Objects(ECC_WorldStatic);
	if (!GetWorld()->LineTraceSingleByObjectType(Hit, Location + FVector(0.f, 0.f, 300.f), Location - FVector(0.f, 0.f, ReachCm), Objects, Params))
	{
		// Nothing within reach (a car already high up): the road of its lane, when it is known.
		return IsValid(Network) && Route.Num() > 0 && Network->RoadHeight(Route[0], Location, OutZ);
	}
	OutZ = static_cast<float>(Hit.ImpactPoint.Z);
	// The road, not what stands over it: started inside a solid volume, the trace "meets" its own start, 3 m above the car,
	// so that from one to the next cars climbed 3.4 m each time, up to the roofs (visit of 23/12).
	if (IsValid(Network) && Route.Num() > 0)
	{
		Network->KeepOnRoad(Route[0], Location, OutZ, *Vehicle->GetName(), &Hit);
	}
	return true;
}

void UGTPAIDriverComponent::SetGhost(bool bInGhost)
{
	AGTPVehicle* Vehicle = Cast<AGTPVehicle>(GetOwner());
	if (!Vehicle)
	{
		return;
	}
	if (bGhost == bInGhost)
	{
		// Placed again (PlaceGhost), made a puppet or put away while a ghost: nothing to switch, physics checked.
		if (bGhost)
		{
			HoldGhostKinematic(Vehicle, TEXT("already a ghost"));
		}
		return;
	}
	USkeletalMeshComponent* Body = Vehicle->GetMesh();
	UChaosWheeledVehicleMovementComponent* Movement = Cast<UChaosWheeledVehicleMovementComponent>(Vehicle->GetVehicleMovementComponent());
	if (bInGhost)
	{
		GhostSpeed = FMath::Max(0.f, Vehicle->GetSpeedKmh() / 3.6f);
		// Where the car is along its current path segment, so it does not jump back.
		const FVector Location = Vehicle->GetActorLocation();
		GhostAlong = 0.f;
		if (Closest >= 0 && Closest + 1 < static_cast<int>(Path.size()))
		{
			const FGTPDrivePoint& A = Path[Closest];
			const FGTPDrivePoint& B = Path[Closest + 1];
			const FVector2D Segment(B.X - A.X, B.Y - A.Y);
			const float Length = static_cast<float>(Segment.Size());
			if (Length > 1e-3f)
			{
				const FVector2D From(static_cast<float>(Location.X) * CmToM - A.X, static_cast<float>(Location.Y) * CmToM - A.Y);
				GhostAlong = FMath::Clamp(static_cast<float>(FVector2D::DotProduct(From, Segment)) / Length, 0.f, Length);
			}
		}
		// Down to 1 km: a car thrown in the air finds the ground under it, and its ghost slides there, not at the
		// height it flew (the next ground traces only look 10 m down).
		float GroundZ = 0.f;
		if (FindGround(Vehicle, Location, GroundZ, 100000.f))
		{
			GhostRideHeight = static_cast<float>(Location.Z) - GroundZ;
			KeepRideHeightOnWheels(Vehicle, TEXT("became a ghost"));
			GhostGroundZ = GroundZ;
		}
		else
		{
			GhostRideHeight = 40.f;
			GhostGroundZ = static_cast<float>(Location.Z) - GhostRideHeight;
		}
		GhostGroundAge = 0.f;
		Vehicle->SetAIDriveInput(0.f, 0.f, 0.f, false);
		if (Movement)
		{
			Movement->SetComponentTickEnabled(false);
		}
		if (Body)
		{
			Body->SetSimulatePhysics(false);
		}
		GhostSince = GetWorld() ? GetWorld()->GetTimeSeconds() : 0.0;
	}
	else
	{
		Vehicle->NotePlaced(TEXT("ghost wake"));
		if (Body)
		{
			Body->SetSimulatePhysics(true);
			Body->WakeAllRigidBodies();
			Body->SetPhysicsLinearVelocity(Vehicle->GetActorForwardVector().GetSafeNormal2D() * GhostSpeed * 100.f);
		}
		if (Movement)
		{
			Movement->SetComponentTickEnabled(true);
		}
	}
	bGhost = bInGhost;
}

void UGTPAIDriverComponent::ReleaseJunctions()
{
	if (Network)
	{
		Junctions.Clear(Network->GetJunctionTable(), static_cast<int>(GetOwner()->GetUniqueID()));
	}
}

void UGTPAIDriverComponent::PlanRoute()
{
	if (!Network || Route.Num() == 0)
	{
		return;
	}
	const TArray<FGTPTrafficLane>& Lanes = Network->GetLanes();
	float AheadM = 0.f;
	for (int32 Index = 1; Index < Route.Num(); ++Index)
	{
		AheadM += Lanes[Route[Index]].LengthCm() * CmToM;
	}
	while (AheadM < RouteAheadM)
	{
		const int32 Next = Network->PickNextOpen(Route.Last(), GTPDeterminism::IsOn() ? &DriverRandom : nullptr);
		if (Next == INDEX_NONE)
		{
			break;
		}
		Route.Add(Next);
		AheadM += Lanes[Next].LengthCm() * CmToM;
	}
	Path.clear();
	for (const int32 Lane : Route)
	{
		for (const FVector& Point : Lanes[Lane].Points)
		{
			Path.push_back({static_cast<float>(Point.X) * CmToM, static_cast<float>(Point.Y) * CmToM});
		}
	}
	CurrentLaneLength = Lanes[Route[0]].Points.Num();
}

float UGTPAIDriverComponent::FindObstacleMetres(const AGTPVehicle* Vehicle) const
{
	return ProbeAhead(Vehicle, ProbeLength, ProbeRadius, nullptr, true);
}

namespace
{
	/** Is what a look met a free body on the road (knocked street furniture) that a car at Kmh drives through? */
	bool IsLooseAndDrivenThrough(const FHitResult& Hit, float Kmh)
	{
		const UStaticMeshComponent* Thing = Cast<UStaticMeshComponent>(Hit.GetComponent());
		const AActor* Owner = Hit.GetActor();
		return Thing && Owner && Thing->IsSimulatingPhysics() && !Owner->IsA<APawn>() && GTPLoose::DrivenThrough(Thing->GetMass(), Kmh);
	}
}

float UGTPAIDriverComponent::ProbeAhead(const AGTPVehicle* Vehicle, float LengthCm, float RadiusCm, AActor** OutHit, bool bThroughLoose)
{
	static const bool bLooseSwitch = []()
	{
		int32 Value = 1;
		FParse::Value(FCommandLine::Get(), TEXT("LooseThings="), Value);
		return Value != 0;
	}();
	// A sweep straight ahead at bumper height sees cars and people (a seated driver has collision off).
	const FVector Forward = Vehicle->GetActorForwardVector().GetSafeNormal2D();
	const FVector Start = Vehicle->GetActorLocation() + FVector(0.f, 0.f, 80.f) + Forward * 230.f;
	const FVector End = Start + Forward * LengthCm;
	FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPTrafficProbe), false, Vehicle);
	FCollisionObjectQueryParams Objects;
	Objects.AddObjectTypesToQuery(ECC_Pawn);
	Objects.AddObjectTypesToQuery(ECC_Vehicle);
	Objects.AddObjectTypesToQuery(ECC_PhysicsBody);
	FHitResult Hit;
	int32 Looks = 0;
	while (Vehicle->GetWorld()->SweepSingleByObjectType(Hit, Start, End, FQuat::Identity, Objects, FCollisionShape::MakeSphere(RadiusCm), Params))
	{
		// A chair or a sign on the road is looked past, a few of them at most: what stands behind it still counts.
		if (bThroughLoose && bLooseSwitch && Looks < 4 && IsLooseAndDrivenThrough(Hit, Vehicle->GetSpeedKmh()))
		{
			++Looks;
			Params.AddIgnoredActor(Hit.GetActor());
			continue;
		}
		if (OutHit)
		{
			*OutHit = Hit.GetActor();
		}
		return static_cast<float>(Hit.Distance) * CmToM;
	}
	if (OutHit)
	{
		*OutHit = nullptr;
	}
	return -1.f;
}

// --- Reactions (GTPTrafficReactLogic.h) -----------------------------------------------

void UGTPAIDriverComponent::InjectReaction(bool bAimed, bool bShot, bool bRammed)
{
	InjectAimLeft = bAimed ? 1.5f : InjectAimLeft;
	bInjectShot |= bShot;
	bInjectRammed |= bRammed;
}

bool UGTPAIDriverComponent::IsStillObstacle(const AActor* Actor) const
{
	if (!Actor || Actor->GetVelocity().Size2D() > 50.f)
	{
		return false;
	}
	// A traffic car standing in a queue (red light, junction) will move by itself:
	// only one that is waiting for something that does not move counts as still.
	if (const AGTPVehicle* Car = Cast<AGTPVehicle>(Actor))
	{
		if (Car->HasAIDriver() && !Car->IsWrecked())
		{
			if (const UGTPAIDriverComponent* Other = Car->FindComponentByClass<UGTPAIDriverComponent>())
			{
				const GTPTrafficReact::EState State = Other->GetReactState();
				return State == GTPTrafficReact::EState::Waiting || State == GTPTrafficReact::EState::Shaken
					|| State == GTPTrafficReact::EState::Flee;
			}
			// Mission drivers move on their own. A police car that stands (a roadblock, a unit stopped by its man, one
			// that waits in a side street) does not: until gate 106 the traffic waited behind it for as long as it stood.
			return Car->ActorHasTag(GTPPolice::PoliceTag);
		}
	}
	// The player's car, a wreck, an abandoned car, a person standing in the road.
	return true;
}

bool UGTPAIDriverComponent::IsSideClear(const AGTPVehicle* Vehicle, float AheadM) const
{
	// Driving on the right: going round on the left, the width of a lane, from behind
	// the car to well past the obstacle. Anything there (oncoming car, person, post, wall)
	// says no. High enough not to touch the kerb.
	const FVector Forward = Vehicle->GetActorForwardVector().GetSafeNormal2D();
	const FVector Left = -Vehicle->GetActorRightVector().GetSafeNormal2D();
	const FVector Base = Vehicle->GetActorLocation() + Left * (Network ? Network->ReactSettings.BypassOffset * 100.f : 290.f) + FVector(0.f, 0.f, 120.f);
	const FVector Start = Base - Forward * 500.f;
	const FVector End = Base + Forward * (FMath::Max(AheadM, 5.f) * 100.f + 2500.f);
	FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPTrafficBypass), false, Vehicle);
	FCollisionObjectQueryParams Objects;
	Objects.AddObjectTypesToQuery(ECC_Pawn);
	Objects.AddObjectTypesToQuery(ECC_Vehicle);
	Objects.AddObjectTypesToQuery(ECC_PhysicsBody);
	Objects.AddObjectTypesToQuery(ECC_WorldStatic);
	Objects.AddObjectTypesToQuery(ECC_WorldDynamic);
	FHitResult Hit;
	return !Vehicle->GetWorld()->SweepSingleByObjectType(Hit, Start, End, FQuat::Identity, Objects, FCollisionShape::MakeSphere(95.f), Params);
}

bool UGTPAIDriverComponent::IsKerbFree(const AGTPVehicle* Vehicle, float OffsetM) const
{
	// The place beside it on the right, from its rear bumper to three car lengths ahead: a parked car, a person on the
	// kerb, a post say no. High enough not to touch the kerb.
	const FVector Forward = Vehicle->GetActorForwardVector().GetSafeNormal2D();
	const FVector Base = Vehicle->GetActorLocation() + Vehicle->GetActorRightVector().GetSafeNormal2D() * (OffsetM * 100.f) + FVector(0.f, 0.f, 110.f);
	FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPTrafficKerb), false, Vehicle);
	FCollisionObjectQueryParams Objects;
	Objects.AddObjectTypesToQuery(ECC_Pawn);
	Objects.AddObjectTypesToQuery(ECC_Vehicle);
	Objects.AddObjectTypesToQuery(ECC_PhysicsBody);
	Objects.AddObjectTypesToQuery(ECC_WorldStatic);
	Objects.AddObjectTypesToQuery(ECC_WorldDynamic);
	FHitResult Hit;
	return !Vehicle->GetWorld()->SweepSingleByObjectType(Hit, Base - Forward * 130.f, Base + Forward * 1300.f, FQuat::Identity, Objects, FCollisionShape::MakeSphere(90.f), Params);
}

GTPSiren::FOutput UGTPAIDriverComponent::UpdateSirenRoom(const AGTPVehicle* Vehicle, float DeltaTime, float Speed, float ToLaneEnd)
{
	const std::vector<GTPSiren::FSiren>& Heard = Network->GetSirens();
	if (Heard.empty() && SirenRoom.Does == GTPSiren::EAsk::None)
	{
		SirenRoom.RestLeft = FMath::Max(0.f, SirenRoom.RestLeft - DeltaTime);
		return GTPSiren::FOutput();
	}
	const GTPSiren::FSettings Rules;
	const FGTPTrafficLane& Lane = Network->GetLanes()[Route[0]];
	const FVector Location = Vehicle->GetActorLocation();
	const FVector Forward = Vehicle->GetActorForwardVector().GetSafeNormal2D();
	GTPSiren::FCar Me;
	Me.X = static_cast<float>(Location.X) * CmToM;
	Me.Y = static_cast<float>(Location.Y) * CmToM;
	Me.DirX = static_cast<float>(Forward.X);
	Me.DirY = static_cast<float>(Forward.Y);
	Me.Speed = Speed;
	Me.EndX = static_cast<float>(Lane.Points.Last().X) * CmToM;
	Me.EndY = static_cast<float>(Lane.Points.Last().Y) * CmToM;
	Me.ToEnd = ToLaneEnd;
	Me.FromStart = static_cast<float>(FVector::Dist2D(Location, Lane.Points[0])) * CmToM;
	Me.bJunction = Lane.ToJunction >= 0 && !Lane.bInside;
	// A ghost slides on its path: it never leaves it for the kerb.
	KerbLookLeft -= DeltaTime;
	if (bGhost)
	{
		bKerbFree = false;
	}
	else if (KerbLookLeft <= 0.f && SirenRoom.Does != GTPSiren::EAsk::PullOver)
	{
		KerbLookLeft = 0.25f;
		bKerbFree = IsKerbFree(Vehicle, Rules.KerbM);
	}
	Me.bKerbFree = bKerbFree;
	GTPSiren::EAsk Asked = GTPSiren::EAsk::None;
	float NearestM = 1.e9f;
	for (const GTPSiren::FSiren& Siren : Heard)
	{
		float Metres = 0.f;
		const GTPSiren::EAsk ItAsks = GTPSiren::Ask(Siren, Me, SirenRoom.Does, Rules, Metres);
		if (ItAsks != GTPSiren::EAsk::None)
		{
			Asked = GTPSiren::Stronger(Asked, ItAsks);
			NearestM = FMath::Min(NearestM, Metres);
		}
	}
	const GTPSiren::EAsk Did = SirenRoom.Does;
	const GTPSiren::FOutput Room = SirenRoom.Step(DeltaTime, Asked, NearestM, Me, Rules);
	if (Room.Does != Did)
	{
		if (Room.Does != GTPSiren::EAsk::None)
		{
			++Network->SirenRoomGiven[static_cast<int32>(Room.Does)];
		}
		GTP_TRACE(LogGTPTraffic, TEXT("traffic siren: %s %s (siren %.0f m away, %.0f km/h, %.0f m before the end of lane %d) at %s"), *Vehicle->GetName(),
			UTF8_TO_TCHAR(GTPSiren::AskName(Room.Does)), NearestM < 1.e8f ? NearestM : -1.f, Speed * 3.6f, ToLaneEnd, Route[0], *Location.ToCompactString());
	}
	return Room;
}

float UGTPAIDriverComponent::RoomCm(const AGTPVehicle* Vehicle, bool bBehind, float LengthCm, const AActor** OutBy) const
{
	// From the middle of the car to past its end, at the width of a car and high enough not to touch the kerb.
	constexpr float HalfLengthCm = 230.f;
	constexpr float HalfWidthCm = 80.f;
	const FVector Direction = Vehicle->GetActorForwardVector().GetSafeNormal2D() * (bBehind ? -1.0 : 1.0);
	const FVector Start = Vehicle->GetActorLocation() + FVector(0.0, 0.0, 100.0);
	const FVector End = Start + Direction * (HalfLengthCm - HalfWidthCm + LengthCm);
	FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPTrafficRoom), false, Vehicle);
	FCollisionObjectQueryParams Objects;
	Objects.AddObjectTypesToQuery(ECC_Pawn);
	Objects.AddObjectTypesToQuery(ECC_Vehicle);
	Objects.AddObjectTypesToQuery(ECC_PhysicsBody);
	Objects.AddObjectTypesToQuery(ECC_WorldStatic);
	Objects.AddObjectTypesToQuery(ECC_WorldDynamic);
	FHitResult Hit;
	if (Vehicle->GetWorld()->SweepSingleByObjectType(Hit, Start, End, FQuat::Identity, Objects, FCollisionShape::MakeSphere(HalfWidthCm), Params))
	{
		if (OutBy)
		{
			*OutBy = Hit.GetActor();
		}
		return FMath::Max(0.f, static_cast<float>(Hit.Distance) + HalfWidthCm - HalfLengthCm);
	}
	return LengthCm;
}

bool UGTPAIDriverComponent::MakeRoom(const FVector& Person)
{
	const AGTPVehicle* Vehicle = Cast<AGTPVehicle>(GetOwner());
	if (!Vehicle || bGhost || !IsDriving() || !Vehicle->HasAIDriver() || Vehicle->IsWrecked() || Vehicle->IsAIStopRequested())
	{
		return false;
	}
	const int Direction = GTPShutIn::WayToMakeRoom(static_cast<float>(FVector::DotProduct(Person - Vehicle->GetActorLocation(), Vehicle->GetActorForwardVector().GetSafeNormal2D())));
	const float Room = Direction != 0 ? RoomCm(Vehicle, Direction < 0, 250.f) : 0.f;
	if (Room < 60.f)
	{
		return false;
	}
	bMakeRoomBack = Direction < 0;
	MakeRoomCm = FMath::Min(150.f, Room - 30.f);
	MakeRoomFrom = Vehicle->GetActorLocation();
	MakeRoomLeft = 2.f;
	MakeRoomStand = 2.f;
	bMakeRoomForRing = false;
	StandLeft = 0.f;
	return true;
}

// --- Out of a jam (GTPTrafficJam.h) ---------------------------------------------------

const AActor* UGTPAIDriverComponent::GetWaitsBehind() const
{
	if (InTheWay.IsValid())
	{
		return InTheWay.Get();
	}
	return Limit == GTPTrafficStop::ELimit::CarAhead ? AheadActor.Get() : (Limit == GTPTrafficStop::ELimit::Queue ? QueueBehind.Get() : nullptr);
}

float UGTPAIDriverComponent::RoomBehindCm(float LengthCm, const AActor*& OutBy) const
{
	OutBy = nullptr;
	const AGTPVehicle* Vehicle = Cast<AGTPVehicle>(GetOwner());
	return Vehicle && !bGhost ? RoomCm(Vehicle, true, LengthCm, &OutBy) : 0.f;
}

bool UGTPAIDriverComponent::BackOff(float Cm, float Seconds)
{
	const AGTPVehicle* Vehicle = Cast<AGTPVehicle>(GetOwner());
	if (!Vehicle || bGhost || !IsDriving() || !Vehicle->HasAIDriver() || Vehicle->IsWrecked() || Vehicle->IsAIStopRequested() || IsLettingGo())
	{
		return false;
	}
	bMakeRoomBack = true;
	bMakeRoomForRing = true;
	MakeRoomCm = Cm;
	MakeRoomFrom = Vehicle->GetActorLocation();
	MakeRoomLeft = 5.f;
	MakeRoomStand = Seconds;
	return true;
}

bool UGTPAIDriverComponent::GiveJunctionBack(float Seconds)
{
	const int32 Junction = Network && Route.Num() > 0 ? Network->GetLanes()[Route[0]].ToJunction : INDEX_NONE;
	const FVector Here = GetOwner()->GetActorLocation();
	if (Junction < 0 || (bGaveBack && FVector::Dist2D(Here, GaveBackAt) * CmToM < Network->JamRules.SamePlaceMetres))
	{
		return false;
	}
	bool bKeeps = false;
	for (const FGTPJunctionClaims::FClaim& Claim : Junctions.Claims)
	{
		bKeeps = bKeeps || Claim.Junction == Junction;
	}
	if (!bKeeps)
	{
		return false;
	}
	Junctions.Drop(Network->GetJunctionTable(), static_cast<int>(GetOwner()->GetUniqueID()), Junction);
	bGaveBack = true;
	GaveBackAt = Here;
	LetGoLeft = Seconds;
	return true;
}

namespace
{
	/** What a car stands for, in the words of the log. */
	const TCHAR* SayTrafficLimit(GTPTrafficStop::ELimit Limit)
	{
		static const TCHAR* const Words[static_cast<int32>(GTPTrafficStop::ELimit::Num)] = {TEXT("nothing ahead"), TEXT("a car ahead"), TEXT("a person"), TEXT("something else ahead"),
			TEXT("the queue along the lanes"), TEXT("a red light"), TEXT("a junction in use"), TEXT("held (reaction or stop asked)"), TEXT("wedged")};
		return Words[static_cast<int32>(Limit)];
	}

	/** What stands or drives within 20 m of the car and could be on its way: the cars, the people, the things (GTPTrafficJam.h). */
	void BodiesNear(const AGTPVehicle& Vehicle, float CreepKmh, const AActor* AtTheWheel, TArray<const AActor*>& Who, std::vector<GTPTrafficJam::FBody>& Bodies)
	{
		FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPTrafficWay), false, &Vehicle);
		FCollisionObjectQueryParams Objects;
		Objects.AddObjectTypesToQuery(ECC_Pawn);
		Objects.AddObjectTypesToQuery(ECC_Vehicle);
		Objects.AddObjectTypesToQuery(ECC_PhysicsBody);
		TArray<FOverlapResult> Near;
		Vehicle.GetWorld()->OverlapMultiByObjectType(Near, Vehicle.GetActorLocation(), FQuat::Identity, Objects, FCollisionShape::MakeSphere(2000.f), Params);
		for (const FOverlapResult& Each : Near)
		{
			const AActor* Other = Each.GetActor();
			// What is far above or under the road (a bridge, a balcony) is not on its way.
			if (!Other || Other == &Vehicle || Other == AtTheWheel || Who.Contains(Other) || FMath::Abs(Other->GetActorLocation().Z - Vehicle.GetActorLocation().Z) > 300.0)
			{
				continue;
			}
			const UStaticMeshComponent* Thing = Cast<UStaticMeshComponent>(Each.GetComponent());
			if (Thing && Thing->IsSimulatingPhysics() && !Other->IsA<APawn>() && GTPLoose::DrivenThrough(Thing->GetMass(), CreepKmh))
			{
				continue;
			}
			Who.Add(Other);
			Bodies.push_back(SeenFromAbove(*Other));
		}
	}
}

float FGTPLaneFollower::FreeMetres(const AGTPVehicle& Vehicle, float MaxMetres) const
{
	if (!IsActive() || Path.empty() || !Vehicle.GetWorld())
	{
		return -1.f;
	}
	const GTPTrafficJam::FSettings Rules;
	TArray<const AActor*> Who;
	std::vector<GTPTrafficJam::FBody> Bodies;
	BodiesNear(Vehicle, Rules.CreepSpeed * 3.6f, Vehicle.GetDriver(), Who, Bodies);
	return GTPTrafficJam::FreeAhead(Path, Closest, SeenFromAbove(Vehicle), Bodies, Settings, Rules.SideMargin, MaxMetres);
}

void UGTPAIDriverComponent::LookAtWay(const AGTPVehicle* Vehicle, float DeltaTime)
{
	const GTPTrafficJam::FSettings& Rules = Network->JamRules;
	const bool bWasFree = FreeWayM >= 0.f;
	const bool bLooks = Network->bUndoJams && !bGhost && (StoppedTime > Rules.LookAfter || bWasFree)
		&& (React.State == GTPTrafficReact::EState::Cruise || React.State == GTPTrafficReact::EState::Waiting);
	if (!bLooks)
	{
		FreeWayM = -1.f;
		InTheWay = nullptr;
		return;
	}
	LookAtWayLeft -= DeltaTime;
	if (LookAtWayLeft > 0.f)
	{
		return;
	}
	LookAtWayLeft = 0.25f;
	TArray<const AActor*> Who;
	std::vector<GTPTrafficJam::FBody> Bodies;
	BodiesNear(*Vehicle, Rules.CreepSpeed * 3.6f, nullptr, Who, Bodies);
	int32 First = INDEX_NONE;
	const float FreeM = GTPTrafficJam::FreeAhead(Path, Closest, SeenFromAbove(*Vehicle), Bodies, Settings, Rules.SideMargin, 14.f, &First);
	FreeWayM = FreeM >= Rules.FreeToGo || (bWasFree && FreeM >= 2.f) ? FreeM : -1.f;
	InTheWay = Who.IsValidIndex(First) && FreeM < 4.f ? Who[First] : nullptr;
	if (FreeWayM >= 0.f && !bWasFree && (Limit == GTPTrafficStop::ELimit::CarAhead || Limit == GTPTrafficStop::ELimit::Queue))
	{
		Network->NotePassed();
	}
}

// --- Round what stands in the lane (GTPGoRound.h) -------------------------------------

void UGTPAIDriverComponent::SeeAround(const AGTPVehicle* Vehicle, float RadiusCm, std::vector<GTPGoRound::FMover>& OutBodies, TArray<const AActor*>* OutWho) const
{
	FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPTrafficAround), false, Vehicle);
	FCollisionObjectQueryParams Objects;
	Objects.AddObjectTypesToQuery(ECC_Pawn);
	Objects.AddObjectTypesToQuery(ECC_Vehicle);
	Objects.AddObjectTypesToQuery(ECC_PhysicsBody);
	const FVector Here = Vehicle->GetActorLocation();
	TArray<FOverlapResult> Near;
	Vehicle->GetWorld()->OverlapMultiByObjectType(Near, Here, FQuat::Identity, Objects, FCollisionShape::MakeSphere(RadiusCm), Params);
	TSet<const AActor*> Who;
	for (const FOverlapResult& Each : Near)
	{
		const AActor* Other = Each.GetActor();
		if (!Other || Other == Vehicle || Who.Contains(Other) || Other->GetAttachParentActor() || FMath::Abs(Other->GetActorLocation().Z - Here.Z) > 300.0)
		{
			continue;
		}
		const UStaticMeshComponent* Thing = Cast<UStaticMeshComponent>(Each.GetComponent());
		if (Thing && Thing->IsSimulatingPhysics() && !Other->IsA<APawn>() && GTPLoose::DrivenThrough(Thing->GetMass(), Network->RoundRules.Speed * 3.6f))
		{
			continue;
		}
		Who.Add(Other);
		const FVector Goes = Other->GetVelocity();
		OutBodies.push_back({SeenFromAbove(*Other), static_cast<float>(Goes.X) * CmToM, static_cast<float>(Goes.Y) * CmToM});
		if (OutWho)
		{
			OutWho->Add(Other);
		}
	}
	// The crowd has no collision.
	const float X = static_cast<float>(Here.X) * CmToM, Y = static_cast<float>(Here.Y) * CmToM;
	for (const GTPPersonAhead::FPerson& Person : GTPStreetPeople::OnRoad(GetWorld()))
	{
		if (FMath::Square(Person.X - X) + FMath::Square(Person.Y - Y) < FMath::Square(30.f))
		{
			GTPGoRound::FMover Walker;
			Walker.Body.X = Person.X;
			Walker.Body.Y = Person.Y;
			Walker.Body.HalfLength = Walker.Body.HalfWidth = 0.4f;
			Walker.VX = Person.VX;
			Walker.VY = Person.VY;
			OutBodies.push_back(Walker);
		}
	}
}

bool UGTPAIDriverComponent::IsWayOpen(const AGTPVehicle* Vehicle, const std::vector<GTPTrafficJam::FBody>& Way) const
{
	const UWorld* World = Vehicle->GetWorld();
	FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPTrafficWayOpen), false, Vehicle);
	FCollisionObjectQueryParams Things;
	Things.AddObjectTypesToQuery(ECC_WorldStatic);
	Things.AddObjectTypesToQuery(ECC_WorldDynamic);
	const FCollisionObjectQueryParams Street(ECC_WorldStatic);
	// More than this between the road under the middle of the car and under its side: a kerb.
	constexpr float KerbCm = 10.f;
	constexpr float StepCm = 30.f;
	constexpr float SideCm = 85.f;
	float RoadZ = static_cast<float>(Vehicle->GetActorLocation().Z);
	auto RoadAt = [&](float XCm, float YCm, float& OutZ)
	{
		FHitResult Road;
		if (!World->LineTraceSingleByObjectType(Road, FVector(XCm, YCm, RoadZ + 120.f), FVector(XCm, YCm, RoadZ - 250.f), Street, Params))
		{
			return false;
		}
		OutZ = static_cast<float>(Road.ImpactPoint.Z);
		return true;
	};
	FVector Last = FVector::ZeroVector;
	for (size_t Index = 0; Index < Way.size(); ++Index)
	{
		const GTPTrafficJam::FBody& Body = Way[Index];
		const float XCm = Body.X / CmToM, YCm = Body.Y / CmToM;
		float Middle = 0.f, Left = 0.f, Right = 0.f;
		if (!RoadAt(XCm, YCm, Middle) || (Index > 0 && FMath::Abs(Middle - RoadZ) > StepCm))
		{
			return false;
		}
		RoadZ = Middle;
		// Where it stands now it may already have a wheel on a kerb: that is no reason to stay.
		if (Index > 2 && (!RoadAt(XCm + Body.DirY * SideCm, YCm - Body.DirX * SideCm, Left) || !RoadAt(XCm - Body.DirY * SideCm, YCm + Body.DirX * SideCm, Right)
			|| FMath::Abs(Left - Middle) > KerbCm || FMath::Abs(Right - Middle) > KerbCm))
		{
			return false;
		}
		const FVector At(XCm, YCm, RoadZ + 115.f);
		FHitResult Hit;
		if (Index > 0 && World->SweepSingleByObjectType(Hit, Last, At, FQuat::Identity, Things, FCollisionShape::MakeSphere(85.f), Params))
		{
			return false;
		}
		Last = At;
	}
	return true;
}

void UGTPAIDriverComponent::UpdateGoRound(AGTPVehicle* Vehicle, float DeltaTime, float Speed, float ProbeM, const AActor* ProbeHit)
{
	const GTPTrafficReact::EState State = React.State;
	if (!Network->bGoRound || bGhost || Vehicle->IsAIStopRequested() || State == GTPTrafficReact::EState::Panic || State == GTPTrafficReact::EState::Flee || State == GTPTrafficReact::EState::Shaken)
	{
		GoRound = GTPGoRound::FDriver();
		BackAlongM = 0.f;
		return;
	}
	const GTPGoRound::FSettings& Rules = Network->RoundRules;
	const float X = static_cast<float>(Vehicle->GetActorLocation().X) * CmToM;
	const float Y = static_cast<float>(Vehicle->GetActorLocation().Y) * CmToM;
	const AActor* Ahead = ProbeM >= 0.f && ProbeM < DriverSettings.ObstacleNear ? ProbeHit : (InTheWay.IsValid() ? InTheWay.Get() : nullptr);
	GTPGoRound::FInput In;
	In.Dt = DeltaTime;
	In.Speed = Speed;
	if (Ahead)
	{
		In.Who = static_cast<long long>(Ahead->GetUniqueID()) + 1;
		In.X = static_cast<float>(Ahead->GetActorLocation().X) * CmToM;
		In.Y = static_cast<float>(Ahead->GetActorLocation().Y) * CmToM;
		In.bOthersPass = Network->WentRoundLately(Ahead);
		// A car of the traffic does its own waiting and its own way round; one whose driver has left it, or is getting
		// out, does not, nor a police car that stands (IsStillObstacle).
		const AGTPVehicle* Car = Cast<AGTPVehicle>(Ahead);
		if (Car && Car->HasAIDriver() && !Car->IsWrecked())
		{
			const UGTPAIDriverComponent* Other = Car->FindComponentByClass<UGTPAIDriverComponent>();
			In.bDrivesItself = Other ? Other->GetReactState() != GTPTrafficReact::EState::Flee : !Car->ActorHasTag(GTPPolice::PoliceTag);
		}
	}
	const FGTPTrafficLane& Lane = Network->GetLanes()[Route[0]];
	const EGTPLight Light = Network->GetTrafficLights().LightFor(Route[0], Network->GetLightTime());
	In.bAtLight = Light != EGTPLight::None && Light != EGTPLight::Green && FVector::Dist2D(Vehicle->GetActorLocation(), Lane.Points.Last()) < 4000.0;
	In.bBusy = BackAlongM > 0.f || MakeRoomLeft > 0.f || LetGoLeft > 0.f || FreeWayM >= 0.f;
	if (GoRound.bRound)
	{
		(void)GTPDrive::PointAhead(GoRound.Plan.Path, X, Y, 3.f, GoRound.Closest);
		RoundLookLeft -= DeltaTime;
		if (RoundLookLeft <= 0.f)
		{
			RoundLookLeft = 0.12f;
			std::vector<GTPGoRound::FMover> Bodies;
			SeeAround(Vehicle, 3000.f, Bodies);
			RoundFreeM = GTPGoRound::FreeAlong(GoRound.Plan.Path, GoRound.Closest, SeenFromAbove(*Vehicle), Bodies, GTPGoRound::Driving(Settings), 10.f, Rules);
			RoundLaneFreeM = GoRound.IsLettingGo() ? GTPGoRound::FreeOnLane(Path, Closest, SeenFromAbove(*Vehicle), Bodies, GTPGoRound::Driving(Settings), Rules) : 0.f;
		}
		In.RoundFreeM = RoundFreeM;
		In.bRoundDone = GoRound.IsAtEnd();
		In.LaneFreeM = RoundLaneFreeM;
		float Along = 0.f, Off = 0.f;
		const int From = FMath::Max(Closest - 1, 0);
		GTPGoRound::Along(Path, From, X, Y, 40.f, Along, Off);
		In.LaneOffM = FMath::Abs(Off);
		if (const AActor* Passed = RoundOf.Get())
		{
			float PassedAlong = 0.f, PassedOff = 0.f;
			GTPGoRound::Along(Path, From, static_cast<float>(Passed->GetActorLocation().X) * CmToM, static_cast<float>(Passed->GetActorLocation().Y) * CmToM, 60.f, PassedAlong, PassedOff);
			In.PassedByM = Along - PassedAlong;
			In.PassedSpeed = static_cast<float>(Passed->GetVelocity().Size2D()) * CmToM;
		}
	}
	const bool bWasRound = GoRound.bRound;
	GTPGoRound::EWant Want = GoRound.Step(In, Rules);
	if (bWasRound && !GoRound.bRound && GoRound.bRejoined)
	{
		Network->NoteRoundOver(true);
		GTP_TRACE(LogGTPTraffic, TEXT("traffic round: %s lets %s go, which has driven off, and is back in its lane (%.1f m from its middle)"), *Vehicle->GetName(), *GetNameSafe(RoundOf.Get()), In.LaneOffM);
	}
	if (Want == GTPGoRound::EWant::Look && bWasRound)
	{
		// Held up in the middle of it: another way from where it stands.
		std::vector<GTPGoRound::FMover> Bodies;
		SeeAround(Vehicle, 6000.f, Bodies);
		GTPGoRound::FPlan Plan = GTPGoRound::Find(Path, Closest, SeenFromAbove(*Vehicle), Bodies, Settings,
			[this, Vehicle](const GTPGoRound::FPlan& Way) { return IsWayOpen(Vehicle, Way.Way); }, GoRound.Cursor, 4, Rules, true);
		if (Plan.bFound)
		{
			RoundFreeM = 2.f;
			RoundLookLeft = 0.f;
			GTP_TRACE(LogGTPTraffic, TEXT("traffic round: %s, held up beside %s, goes on another way, %.1f m aside"), *Vehicle->GetName(), *GetNameSafe(RoundOf.Get()), Plan.Aside);
		}
		Want = GoRound.Found(MoveTemp(Plan), Rules);
	}
	else if (Want == GTPGoRound::EWant::Look)
	{
		std::vector<GTPGoRound::FMover> Bodies;
		SeeAround(Vehicle, 6000.f, Bodies);
		GTPGoRound::FPlan Plan = GTPGoRound::Find(Path, Closest, SeenFromAbove(*Vehicle), Bodies, Settings,
			[this, Vehicle](const GTPGoRound::FPlan& Way) { return IsWayOpen(Vehicle, Way.Way); }, GoRound.Cursor, 4, Rules);
		const float Waited = GoRound.Blocked;
		Want = GoRound.Found(MoveTemp(Plan), Rules);
		const TCHAR* Does = nullptr;
		int32 Asked = 0;
		if (Want == GTPGoRound::EWant::Round)
		{
			StandLeft = 0.f;
			RoundFreeM = 2.f;
			RoundLookLeft = 0.f;
			RoundLaneFreeM = 0.f;
			RoundOf = Ahead;
			Network->NoteGoesRound(Ahead);
			Does = TEXT("goes round it");
		}
		else if (Want == GTPGoRound::EWant::Look)
		{
			Asked = Network->BackQueue(this, GoRound.Plan.Back + 0.3f, Rules.BackStand, false);
			Does = TEXT("backs off to go round it");
		}
		else if (Want == GTPGoRound::EWant::Leave)
		{
			Asked = Network->BackQueue(this, Rules.LeaveMetres, Rules.LeaveStand, true);
			Does = TEXT("finds no way round, the queue goes back the way it came");
		}
		if (Does)
		{
			GTP_TRACE(LogGTPTraffic, TEXT("traffic round: %s, %.0f s behind %s (%.1f m) on lane %d: %s, %.1f m aside, %.1f m back, %d car(s) asked to go back"), *Vehicle->GetName(), Waited,
				*GetNameSafe(Ahead), ProbeM, Route[0], Does, GoRound.Plan.Aside, GoRound.Plan.Back, Asked);
		}
	}
	else if (Want == GTPGoRound::EWant::Back)
	{
		// What stands there, for the log.
		std::vector<GTPGoRound::FMover> Bodies;
		TArray<const AActor*> Who;
		SeeAround(Vehicle, 3000.f, Bodies, &Who);
		int By = -1;
		(void)GTPGoRound::FreeAlong(GoRound.Plan.Path, GoRound.Closest, SeenFromAbove(*Vehicle), Bodies, GTPGoRound::Driving(Settings), 10.f, Rules, nullptr, &By);
		const int32 Asked = Network->BackQueue(this, Rules.GiveBackMetres, 1.f, false);
		Network->NoteRoundOver(false);
		GTP_TRACE(LogGTPTraffic, TEXT("traffic round: %s gives up in the middle of it (%.1f m free, %.0f s, %.1f m from its lane), %s; it is %.1f m past %s, which does %.0f km/h; %d car(s) asked to go back"),
			*Vehicle->GetName(), RoundFreeM, GoRound.RoundFor, In.LaneOffM,
			By < 0 ? TEXT("nothing seen in its way") : *FString::Printf(TEXT("held up by %s"), Who.IsValidIndex(By) ? *GetNameSafe(Who[By]) : TEXT("somebody on foot")), In.PassedByM,
			*GetNameSafe(RoundOf.Get()), In.PassedSpeed * 3.6f, Asked);
	}
}

bool UGTPAIDriverComponent::BackAlong(float Metres, float Seconds, bool bLeaves)
{
	const AGTPVehicle* Vehicle = Cast<AGTPVehicle>(GetOwner());
	if (!Vehicle || bGhost || !IsDriving() || !Vehicle->HasAIDriver() || Vehicle->IsWrecked() || Vehicle->IsAIStopRequested())
	{
		return false;
	}
	BackAlongM = Metres;
	BackAlongStand = Seconds;
	BackAlongStopped = 0.f;
	bGivesLaneUp = bLeaves;
	MakeRoomLeft = 0.f;
	StandLeft = 0.f;
	return true;
}

bool UGTPAIDriverComponent::DriveBack(AGTPVehicle* Vehicle, float DeltaTime, float Speed)
{
	const GTPGoRound::FSettings& Rules = Network->RoundRules;
	const FVector Location = Vehicle->GetActorLocation();
	const FVector Forward = Vehicle->GetActorForwardVector().GetSafeNormal2D();
	const float X = static_cast<float>(Location.X) * CmToM, Y = static_cast<float>(Location.Y) * CmToM;
	const float Yaw = FMath::DegreesToRadians(static_cast<float>(Vehicle->GetActorRotation().Yaw));
	const bool bTrail = Trail.Back(X, Y, static_cast<float>(Forward.X), static_cast<float>(Forward.Y));
	float Room = RoomCm(Vehicle, true, 600.f) * CmToM;
	const float Person = GTPPersonAhead::Find(X, Y, Yaw + UE_PI, FMath::Abs(Speed), GTPStreetPeople::OnRoad(GetWorld()));
	Room = Person >= 0.f ? FMath::Min(Room, Person) : Room;
	const float Wanted = FMath::Min(Rules.LeaveSpeed, FMath::Sqrt(4.f * FMath::Max(Room - 0.8f, 0.f)));
	const float Going = FMath::Max(-Speed, 0.f);
	BackAlongM -= Going * DeltaTime;
	BackAlongStopped = Going < 0.2f ? BackAlongStopped + DeltaTime : 0.f;
	// A few metres straight back need no trail; further than that it has to know the way.
	if (BackAlongM <= 0.f || (!bTrail && bGivesLaneUp) || BackAlongStopped > (bGivesLaneUp ? Rules.LeaveStopped : Rules.BackStopped))
	{
		BackAlongM = 0.f;
		StandLeft = BackAlongStand;
		return false;
	}
	const float Steering = bTrail ? Trail.Steering(X, Y, Yaw, Settings) : 0.f;
	if (Wanted < 0.3f || Going > Wanted + 0.8f || Speed > 0.5f)
	{
		Vehicle->SetAIDriveInput(0.f, 1.f, Steering, Going < 0.3f);
	}
	else
	{
		Vehicle->SetAIDriveInput(0.f, Going < Wanted ? 0.5f : 0.f, Steering, false, true);
	}
	return true;
}

GTPTrafficReact::FOutput UGTPAIDriverComponent::UpdateReactions(AGTPVehicle* Vehicle, float DeltaTime, float Speed, float ProbeM, AActor* ProbeHit)
{
	const GTPTrafficReact::FSettings& Tuning = DriverSettings;
	const APawn* Player = UGameplayStatics::GetPlayerPawn(this, 0);
	const FVector Location = Vehicle->GetActorLocation();

	GTPTrafficReact::FInput In;
	In.Dt = DeltaTime;
	In.Speed = FMath::Abs(Speed);
	In.ObstacleM = ProbeM;
	In.bObstacleStill = ProbeM >= 0.f && IsStillObstacle(ProbeHit);
	In.bObstacleIsPlayer = ProbeHit && Player
		&& (ProbeHit == Player || (Cast<AGTPVehicle>(ProbeHit) && Cast<APlayerController>(Cast<AGTPVehicle>(ProbeHit)->GetController())));
	if (Network->bGoRound)
	{
		// What stands and what drives by itself is GTPGoRound's to tell: the horn and the state follow it.
		In.bObstacleStill = GoRound.Blocked > 0.f;
		In.ObstacleM = In.bObstacleStill && ProbeM < 0.f ? 5.f : ProbeM;
		In.bSideClear = GoRound.bRound;
		In.bRoundOver = !GoRound.bRound;
	}
	// The side sweep only when a bypass is about to be decided.
	else if (React.State == GTPTrafficReact::EState::Waiting && React.BlockedTime >= Tuning.BypassAfter)
	{
		In.bSideClear = IsSideClear(Vehicle, ProbeM);
	}
	if (const UGTPThreatSubsystem* Threats = GetWorld()->GetSubsystem<UGTPThreatSubsystem>())
	{
		if (Threats->HasThreat() && Threats->IsArmed() && Threats->GetSource() == Player)
		{
			const FVector ToCar = Location - Threats->GetOrigin();
			In.bAimedAt = ToCar.Size() < Network->ReactAimRange
				&& FVector::DotProduct(ToCar.GetSafeNormal(), Threats->GetAim().GetSafeNormal()) > FMath::Cos(FMath::DegreesToRadians(Network->ReactAimHalfAngle));
		}
		if (SeenShotSerial < 0)
		{
			SeenShotSerial = Threats->GetShotSerial();
		}
		if (Threats->GetShotSerial() != SeenShotSerial)
		{
			SeenShotSerial = Threats->GetShotSerial();
			In.bShotNear = FVector::Dist(Threats->GetLastShotFrom(), Location) < Network->ReactShotRange;
		}
	}
	else
	{
		// Threat system off (the default): the player's weapon, read by the network.
		FVector AimOrigin, AimDirection;
		if (Network->GetPlayerAim(AimOrigin, AimDirection))
		{
			const FVector ToCar = Location - AimOrigin;
			In.bAimedAt = ToCar.Size() < Network->ReactAimRange
				&& FVector::DotProduct(ToCar.GetSafeNormal(), AimDirection) > FMath::Cos(FMath::DegreesToRadians(Network->ReactAimHalfAngle));
		}
		if (SeenShotSerial < 0)
		{
			SeenShotSerial = Network->GetPlayerShotSerial();
		}
		if (Network->GetPlayerShotSerial() != SeenShotSerial)
		{
			SeenShotSerial = Network->GetPlayerShotSerial();
			In.bShotNear = FVector::Dist(Network->GetPlayerShotFrom(), Location) < Network->ReactShotRange;
		}
	}
	In.bHitByPlayer = Vehicle->ConsumeHitByPlayer();
	In.bAimedAt |= InjectAimLeft > 0.f;
	InjectAimLeft -= DeltaTime;
	In.bShotNear |= bInjectShot;
	In.bHitByPlayer |= bInjectRammed;
	bInjectShot = bInjectRammed = false;

	const GTPTrafficReact::EState Before = React.State;
	const GTPTrafficReact::FOutput Out = GTPTrafficReact::Step(React, In, Tuning);
	WaitingFor = React.State == GTPTrafficReact::EState::Waiting ? ProbeHit : nullptr;
	if (Out.bChanged)
	{
		if (React.State == GTPTrafficReact::EState::Bypass)
		{
			BypassBlocker = ProbeHit;
		}
		const FString From(UTF8_TO_TCHAR(GTPTrafficReact::StateName(Before)));
		const FString To(UTF8_TO_TCHAR(GTPTrafficReact::StateName(React.State)));
		GTP_TRACE(LogGTPTraffic, TEXT("traffic react: %s (%s) %s -> %s (ahead %s %.1f m, %.0f km/h)"), *Vehicle->GetName(),
			UTF8_TO_TCHAR(GTPTrafficReact::TemperamentName(Temperament)), *From, *To, *GetNameSafe(ProbeHit), ProbeM, In.Speed * 3.6f);
	}
	if (Out.bBailOut)
	{
		const UGTPThreatSubsystem* Threats = GetWorld()->GetSubsystem<UGTPThreatSubsystem>();
		const FVector From = Threats && Threats->HasThreat() ? Threats->GetOrigin() : (Player ? Player->GetActorLocation() : Location);
		Vehicle->PanicExit(From);
	}
	// The horn only where someone can hear it (a voice per car is not free).
	bool bHorn = Out.bHorn;
	if (bHorn)
	{
		const APlayerController* Viewer = GetWorld()->GetFirstPlayerController();
		const FVector View = Viewer && Viewer->PlayerCameraManager ? Viewer->PlayerCameraManager->GetCameraLocation() : Location;
		bHorn = FVector::Dist(View, Location) < Network->ReactHornDistance;
	}
	if (bHorn != bHornOn)
	{
		bHornOn = bHorn;
		UGTPHornComponent::SetHorn(Vehicle, bHorn);
	}
	return Out;
}

void UGTPAIDriverComponent::TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction)
{
	Super::TickComponent(DeltaTime, TickType, ThisTickFunction);
	const double TickStart = FPlatformTime::Seconds();
	ON_SCOPE_EXIT
	{
		TickSeconds += FPlatformTime::Seconds() - TickStart;
		++TickCount;
	};
	AGTPVehicle* Vehicle = Cast<AGTPVehicle>(GetOwner());
	if (!Vehicle || !Network || Route.Num() == 0)
	{
		return;
	}
	if (!Vehicle->HasAIDriver() || Vehicle->IsWrecked())
	{
		// Stolen or destroyed: this driver is done, and the car is a real car again.
		SetGhost(false);
		ReleaseJunctions();
		SetComponentTickEnabled(false);
		return;
	}

	const FVector Location = Vehicle->GetActorLocation();
	const float Yaw = FMath::DegreesToRadians(static_cast<float>(Vehicle->GetActorRotation().Yaw));
	const float Speed = bGhost ? GhostSpeed : Vehicle->GetSpeedKmh() / 3.6f;
	const FGTPTrafficLane& Lane = Network->GetLanes()[Route[0]];
	const float LaneSpeed = Lane.SpeedKmh / 3.6f;
	const float X = static_cast<float>(Location.X) * CmToM;
	const float Y = static_cast<float>(Location.Y) * CmToM;
	StoppedTime = FMath::Abs(Speed) < 0.3f ? StoppedTime + DeltaTime : 0.f;

	// Nearest of: something in front (straight probe, then along the lanes for
	// queues on bends), a red light, the stop line of a junction another car is crossing.
	// A ghost skips the sweep (the queue along the lanes still sees the cars ahead).
	AActor* ProbeHit = nullptr;
	const float Probe = bGhost ? -1.f : ProbeAhead(Vehicle, ProbeLength, ProbeRadius, &ProbeHit, true);
	// Reactions to the street (GTPTrafficReactLogic.h): a ghost is too far for any of them.
	GTPTrafficReact::FOutput Reaction;
	if (!bGhost && Network->bTrafficReact)
	{
		UpdateGoRound(Vehicle, DeltaTime, Speed, Probe, ProbeHit);
		Reaction = UpdateReactions(Vehicle, DeltaTime, Speed, Probe, ProbeHit);
	}
	else if (bHornOn)
	{
		bHornOn = false;
		UGTPHornComponent::SetHorn(Vehicle, false);
	}
	// Going round: the car being passed is no obstacle any more, nor the queue behind it.
	const bool bRound = GoRound.bRound && Reaction.bIgnoreBlocker;
	const bool bPassing = bRound || (Reaction.bIgnoreBlocker && ProbeHit && ProbeHit == BypassBlocker.Get());
	if (Speed > 0.3f && BackAlongM <= 0.f)
	{
		Trail.Note(X, Y);
		bGivesLaneUp = bGivesLaneUp && StandLeft > 0.f;
	}
	float Obstacle = bPassing ? -1.f : Probe;
	// What holds the car back, the nearest stop winning as below (the "traffic cars" line of the network).
	Limit = GTPTrafficStop::ELimit::None;
	AheadActor = Obstacle >= 0.f ? ProbeHit : nullptr;
	if (Obstacle >= 0.f)
	{
		Limit = Cast<AGTPVehicle>(ProbeHit) ? GTPTrafficStop::ELimit::CarAhead
			: (Cast<APawn>(ProbeHit) ? GTPTrafficStop::ELimit::PersonAhead : GTPTrafficStop::ELimit::OtherAhead);
	}
	// Somebody of the crowd who crosses: he has no collision, the sweep went through him (GTPStreetPeople.h).
	// He waits for them, but not for ever: then he comes on at a walk and they let him through.
	const std::vector<GTPPersonAhead::FPerson>& OnRoad = GTPStreetPeople::OnRoad(GetWorld());
	int WhoAhead = -1;
	const float FreeToPerson = bGhost ? -1.f : GTPPersonAhead::Find(X, Y, Yaw, Speed, OnRoad, GTPPersonAhead::LooksAt(PersonWait, Network->PersonRules), &WhoAhead);
	if (WhoAhead >= 0)
	{
		const GTPPersonAhead::FPerson& Him = OnRoad[static_cast<size_t>(WhoAhead)];
		PersonWait.Side = FMath::Abs((Him.Y - Y) * FMath::Cos(Yaw) - (Him.X - X) * FMath::Sin(Yaw));
	}
	const bool bCame = PersonWait.Comes(Network->PersonRules), bWent = PersonWait.Goes(Network->PersonRules);
	const float Person = GTPPersonAhead::Wait(PersonWait, DeltaTime, Speed, FreeToPerson, WhoAhead >= 0 ? &OnRoad[static_cast<size_t>(WhoAhead)] : nullptr, Network->PersonRules, OtherStopM);
	if ((PersonWait.Comes(Network->PersonRules) && !bCame) || (PersonWait.Goes(Network->PersonRules) && !bWent))
	{
		GTP_TRACE(LogGTPTraffic, TEXT("traffic people: %s on lane %d %s after %.0f s: person %d of the crowd, who %s, %.1f m from its bumper and %.1f m from the middle of its way, is the last of %d"), *Vehicle->GetName(), Route[0],
			PersonWait.Goes(Network->PersonRules) ? TEXT("goes on whoever is there") : TEXT("comes on at a walk"), PersonWait.Waited, PersonWait.Who, UTF8_TO_TCHAR(PersonWait.Does), FreeToPerson, PersonWait.Side, PersonWait.People);
	}
	const bool bForCrowd = Person >= 0.f && !Reaction.bIgnoreSignals && (Obstacle < 0.f || Person < Obstacle);
	if (bForCrowd)
	{
		Obstacle = Person;
		AheadActor = nullptr;
		Limit = GTPTrafficStop::ELimit::PersonAhead;
	}
	const AActor* QueueCar = nullptr;
	const float Queue = Reaction.bIgnoreBlocker ? -1.f : Network->GapAlongLanes(this, 40.f, &QueueCar);
	QueueBehind = QueueCar;
	if (Queue >= 0.f && (Obstacle < 0.f || Queue < Obstacle))
	{
		Obstacle = Queue;
		Limit = GTPTrafficStop::ELimit::Queue;
	}
	// Standing behind a car that is beside its own way, not on it: it goes on, slowly (GTPTrafficJam.h).
	LookAtWay(Vehicle, DeltaTime);
	const bool bPassesBeside = FreeWayM >= 0.f && (Limit == GTPTrafficStop::ELimit::CarAhead || Limit == GTPTrafficStop::ELimit::Queue);
	if (bPassesBeside)
	{
		Obstacle = FreeWayM + Settings.SafeGap - 1.f;
		Limit = GTPTrafficStop::ELimit::None;
	}
	if (LetGoLeft > 0.f)
	{
		// It gave its junction back to a ring of cars: held where it stands while the others go.
		LetGoLeft -= DeltaTime;
		Obstacle = 0.f;
		Limit = GTPTrafficStop::ELimit::Held;
	}
	GoFirstLeft = FMath::Max(0.f, GoFirstLeft - DeltaTime);
	const FVector& LaneEnd = Lane.Points.Last();
	// Signed distance to the end of the lane along its last segment: negative once past
	// the line, so a car already in the junction when the light turns red carries on.
	const FVector& LaneBeforeEnd = Lane.Points.Num() >= 2 ? Lane.Points[Lane.Points.Num() - 2] : LaneEnd;
	const FVector2D EndDir = FVector2D(LaneEnd - LaneBeforeEnd).GetSafeNormal();
	const float ToLaneEnd = EndDir.IsNearlyZero()
		? FMath::Sqrt(FMath::Square(static_cast<float>(LaneEnd.X) * CmToM - X) + FMath::Square(static_cast<float>(LaneEnd.Y) * CmToM - Y))
		: static_cast<float>(FVector2D::DotProduct(FVector2D(LaneEnd.X * CmToM - X, LaneEnd.Y * CmToM - Y), EndDir));
	// A police car with its siren on: room is made for it, unless the driver has something nearer to deal with.
	GTPSiren::FOutput Room;
	if (Network->bTrafficReact && (bGhost || React.State == GTPTrafficReact::EState::Cruise))
	{
		Room = UpdateSirenRoom(Vehicle, DeltaTime, Speed, ToLaneEnd);
	}
	const bool bIgnoreSignals = Reaction.bIgnoreSignals || Room.bIgnoreSignals;
	// Panic: red lights and junction turns are ignored.
	const float LightStop = bIgnoreSignals ? -1.f
		: Network->GetTrafficLights().StopDistance(Route[0], Network->GetLightTime(), ToLaneEnd, Speed, Settings.ComfortDecel);
	if (LightStop >= 0.f && (Obstacle < 0.f || LightStop < Obstacle))
	{
		Obstacle = LightStop;
		Limit = GTPTrafficStop::ELimit::RedLight;
	}
	// A car waiting at a red light claims no junction (the crossing traffic has green):
	// one claimed on green just before the light changed is given back.
	if (LightStop >= 0.f)
	{
		Junctions.Drop(Network->GetJunctionTable(), static_cast<int>(Vehicle->GetUniqueID()), Lane.ToJunction);
	}
	// What stops the car so far is on its own way (a car, a queue, a person, a thing): standing behind it, the car
	// gives back the junction it asked for on its way in (FGTPJunctionClaims::HeldUpSeconds).
	const GTPTrafficStop::ELimit BehindWhat = Limit;
	// Not once he comes on among people: they let him through, and he would find the junction taken by another each time.
	const bool bAmongPeople = bForCrowd && PersonWait.Ready(Network->PersonRules);
	const bool bBehindSomething = BehindWhat == GTPTrafficStop::ELimit::CarAhead || (BehindWhat == GTPTrafficStop::ELimit::PersonAhead && !bAmongPeople)
		|| BehindWhat == GTPTrafficStop::ELimit::OtherAhead || BehindWhat == GTPTrafficStop::ELimit::Queue;
	// On a link inside the crossroads it is in it already: it keeps the junction, and no line stops it there.
	const float AskedLine = bIgnoreSignals ? -1.f : Junctions.Update(Network->GetJunctionTable(), static_cast<int>(Vehicle->GetUniqueID()), LightStop >= 0.f || LetGoLeft > 0.f || GoFirstLeft > 0.f ? -1 : Lane.ToJunction,
		{static_cast<float>(LaneEnd.X) * CmToM, static_cast<float>(LaneEnd.Y) * CmToM}, X, Y, Speed, Settings.ComfortDecel, StoppedTime, Route[0],
		Network->bQueueGivesJunctionBack && bBehindSomething && !Lane.bInside, Route.Num() > 1 ? Route[1] : INDEX_NONE);
	const float StopLine = Lane.bInside ? -1.f : AskedLine;
	if (StopLine >= 0.f && (Obstacle < 0.f || StopLine < Obstacle))
	{
		Obstacle = StopLine;
		Limit = GTPTrafficStop::ELimit::Junction;
	}
	// A light or a junction is given its whole room; a car ahead only when it stands just behind the person: up to there he comes on.
	OtherStopM = -1.f;
	const float BehindHim = Network->PersonRules.Near - 2.f;
	for (const float Stop : {bPassing || bPassesBeside || Probe < 0.f ? -1.f : Probe + BehindHim, bPassesBeside || Queue < 0.f ? -1.f : Queue + BehindHim, LightStop, StopLine})
	{
		OtherStopM = Stop >= 0.f && (OtherStopM < 0.f || Stop < OtherStopM) ? Stop : OtherStopM;
	}
	if (Room.StopM >= 0.f && (Obstacle < 0.f || Room.StopM + Settings.SafeGap < Obstacle))
	{
		// Its line, not SafeGap metres short of it as behind a car.
		Obstacle = Room.StopM + Settings.SafeGap;
		Limit = GTPTrafficStop::ELimit::Held;
	}
	if (bGhost)
	{
		HoldGhostKinematic(Vehicle, TEXT("sliding"));
		// Same speed limits as a driven car, then a slide along the path at that speed.
		int DecideClosest = Closest;
		const FGTPDriveCommand Command = GTPDrive::Decide(Path, X, Y, Yaw, Speed, LaneSpeed * Room.SpeedScale, Obstacle, Settings, DecideClosest);
		GhostSpeed = GTPGhost::NextSpeed(GhostSpeed, Command.TargetSpeed, 2.f, 6.f, DeltaTime);
		FGTPDrivePoint Position{X, Y};
		float NewYaw = Yaw;
		GTPGhost::Advance(Path, Closest, GhostAlong, GhostSpeed * DeltaTime, Position, NewYaw);
		FVector NewLocation(Position.X / CmToM, Position.Y / CmToM, Location.Z);
		// Ground height a few times a second: bridge decks and slopes.
		GhostGroundAge += DeltaTime;
		float GroundZ = GhostGroundZ;
		if (GhostGroundAge >= 0.25f && FindGround(Vehicle, NewLocation, GroundZ))
		{
			GhostGroundZ = GroundZ;
			GhostGroundAge = 0.f;
		}
		NewLocation.Z = GhostGroundZ + GhostRideHeight;
		Vehicle->SetActorLocationAndRotation(NewLocation, FRotator(0.f, FMath::RadiansToDegrees(NewYaw), 0.f), false, nullptr, ETeleportType::TeleportPhysics);
	}
	else if (BackAlongM > 0.f && !Vehicle->IsAIStopRequested() && React.State != GTPTrafficReact::EState::Panic && DriveBack(Vehicle, DeltaTime, Speed))
	{
		Limit = GTPTrafficStop::ELimit::Held;
	}
	else if (MakeRoomLeft > 0.f && !Vehicle->IsAIStopRequested())
	{
		// The player is shut in against it: straight away from him, then a moment on the brakes.
		Limit = GTPTrafficStop::ELimit::Held;
		MakeRoomLeft -= DeltaTime;
		const bool bFarEnough = FVector::Dist2D(Location, MakeRoomFrom) >= MakeRoomCm;
		if (bFarEnough || MakeRoomLeft <= 0.f || RoomCm(Vehicle, bMakeRoomBack, 100.f) < 20.f)
		{
			GTP_TRACE(LogGTPTraffic, TEXT("%s: made room for %s, %.0f cm %s"), *Vehicle->GetName(), bMakeRoomForRing ? TEXT("the cars it blocked") : TEXT("the player"),
				FVector::Dist2D(Location, MakeRoomFrom), bMakeRoomBack ? TEXT("back") : TEXT("forward"));
			MakeRoomLeft = 0.f;
			StandLeft = MakeRoomStand;
			Vehicle->SetAIDriveInput(0.f, 1.f, 0.f, true);
		}
		else if (bMakeRoomBack)
		{
			Vehicle->SetAIDriveInput(0.f, 0.7f, 0.f, false, true);
		}
		else
		{
			Vehicle->SetAIDriveInput(0.5f, 0.f, 0.f, false);
		}
	}
	else if (StandLeft > 0.f)
	{
		Limit = GTPTrafficStop::ELimit::Held;
		StandLeft -= DeltaTime;
		Vehicle->SetAIDriveInput(0.f, 1.f, 0.f, Speed < 0.5f);
	}
	else if (Reaction.bHold || Room.bStop || Vehicle->IsAIStopRequested())
	{
		// Shaken, getting out, at the kerb for a siren, or the player walking up to take the car: brake and stay put.
		Limit = GTPTrafficStop::ELimit::Held;
		Vehicle->SetAIDriveInput(0.f, 1.f, 0.f, Speed < 0.5f);
	}
	else
	{
		// Going round: the car steers as if it stood LateralOffset to the right of where it
		// is, so it drives that far to the left of its lane.
		const FVector Right = Vehicle->GetActorRightVector().GetSafeNormal2D();
		const float Offset = Reaction.LateralOffset + Room.LateralOffset;
		const float SteerX = X + Offset * static_cast<float>(Right.X);
		const float SteerY = Y + Offset * static_cast<float>(Right.Y);
		// The car ahead's speed along our heading, when the probe's hit is what limits us (IDM).
		float LeaderSpeed = -1.f;
		if (ProbeHit && !bPassing && !bPassesBeside && Obstacle >= 0.f && Obstacle == Probe && Cast<AGTPVehicle>(ProbeHit))
		{
			LeaderSpeed = FMath::Max(0.f, static_cast<float>(FVector::DotProduct(ProbeHit->GetVelocity(), Vehicle->GetActorForwardVector())) * CmToM);
		}
		// On its way round: its planned path, as far as it is free, and what else stops it (a person, a light, a turn).
		const FGTPDriveSettings Near = GTPGoRound::Driving(Settings);
		// What it was going round has driven off: it stands, then comes back into its lane behind it.
		const bool bReturns = GoRound.bReturns;
		const float RoundStop = FMath::Max((bReturns ? RoundLaneFreeM : (GoRound.bLets ? 0.f : RoundFreeM)) - 0.4f, 0.f) + Near.SafeGap;
		const FGTPDriveCommand Command = bRound
			? GTPDrive::Decide(bReturns ? Path : GoRound.Plan.Path, X, Y, Yaw, Speed, Network->RoundRules.Speed, Obstacle >= 0.f ? FMath::Min(Obstacle, RoundStop) : RoundStop, Near,
				bReturns ? Closest : GoRound.Closest)
			: GTPDrive::Decide(Path, SteerX, SteerY, Yaw, Speed,
			GTPPersonAhead::SpeedThen(PersonWait, bPassesBeside ? FMath::Min(LaneSpeed, Network->JamRules.CreepSpeed) : LaneSpeed * Reaction.SpeedScale * Room.SpeedScale * TemperamentSpeed, Network->PersonRules),
			Obstacle, Settings,
			Closest, LeaderSpeed);
		if (bRound)
		{
			// Where it is on its lane meanwhile.
			(void)GTPDrive::PointAhead(Path, X, Y, 3.f, Closest);
		}
		// Wedged against something the probe does not see (kerb, bollard, a car's
		// corner): full throttle for 3 s without moving, then back off 1.5 s
		// steering the other way, and try again.
		if (BackOffTime > 0.f)
		{
			BackOffTime -= DeltaTime;
			Limit = GTPTrafficStop::ELimit::Wedged;
			Vehicle->SetAIDriveInput(0.f, 1.f, -Command.Steering, false, true);
		}
		else
		{
			PushTime = Command.Throttle > 0.5f && FMath::Abs(Speed) < 0.3f ? PushTime + DeltaTime : 0.f;
			// Free again once it is some way off. Until 24 December, once it drove at 10 km/h: a car that backed off and
			// came back into the same place did, every eight seconds, and was never taken for one that is stuck.
			const bool bFreeAgain = Network->bUndoJams ? FVector::Dist2D(Location, WedgedAt) * CmToM > Network->JamRules.FreeAfterMetres : Speed > 3.f;
			WedgeCount = bFreeAgain ? 0 : WedgeCount;
			if (PushTime > 1.f)
			{
				// Pushing for a second without moving: wedged on something the probe does not see.
				Limit = GTPTrafficStop::ELimit::Wedged;
			}
			if (PushTime > 3.f)
			{
				PushTime = 0.f;
				BackOffTime = 1.5f;
				WedgedAt = WedgeCount == 0 ? Location : WedgedAt;
				++WedgeCount;
				GTP_TRACE(LogGTPTraffic, TEXT("%s: wedged, backing off (%d)"), *Vehicle->GetName(), WedgeCount);
			}
			Vehicle->SetAIDriveInput(Command.Throttle, Command.Brake, Command.Steering, Command.Brake >= 1.f && Speed < 0.5f);
		}
	}

	if (Network->bKeepOffHeldLanes)
	{
		// Nothing to do but wait behind a car, a queue, a person who stands or a thing on the road (and not at a light
		// or a junction, which is still what stops it): the lane is held. A car that waits for a thing that does not
		// move and found no room to go round it says so sooner.
		const bool bBehind = bBehindSomething && Limit == BehindWhat;
		const bool bNoWayRound = !bGhost && React.State == GTPTrafficReact::EState::Waiting
			&& (Network->bGoRound ? GoRound.Blocked > Network->RoundRules.LookSeconds + 2.f : React.BlockedTime >= DriverSettings.BypassAfter);
		if (Network->GetHeldLanes().ShouldReport(StoppedTime, bBehind, bNoWayRound))
		{
			Network->ReportLaneHeld(Route[0], Vehicle, StoppedTime, bNoWayRound ? *FString::Printf(TEXT("%s, with no room to go round it"), *GetNameSafe(WaitingFor.Get()))
				: (Limit == GTPTrafficStop::ELimit::Queue ? TEXT("the queue along the lanes") : (Limit == GTPTrafficStop::ELimit::CarAhead ? TEXT("a car")
					: (Limit == GTPTrafficStop::ELimit::PersonAhead ? TEXT("a person") : TEXT("a thing on the road")))));
		}
		// The lane it meant to take next is shut and another exit is not: it plans its way again, while it still has
		// the room to turn (8 m before the end of its lane) or stands.
		if (Route.Num() > 1 && (ToLaneEnd > 8.f || FMath::Abs(Speed) < 0.3f) && Network->IsLaneShut(Route[1]))
		{
			const TArray<int32> Exits = Network->ExitsToTake(Route[0]);
			if (FGTPHeldLanes::ShouldTurnAway(Route[1], Exits.Num(), [&Exits](int ExitIndex) { return Exits[ExitIndex]; }, [this](int ExitLane) { return Network->IsLaneShut(ExitLane); }))
			{
				const int32 ShutLane = Route[1];
				Route.SetNum(1);
				PlanRoute();
				Network->NoteTurnedAway();
				GTP_TRACE(LogGTPTraffic, TEXT("%s: lane %d ahead is held, takes lane %d from lane %d"), *Vehicle->GetName(), ShutLane, Route.Num() > 1 ? Route[1] : INDEX_NONE, Route[0]);
			}
		}
	}
	if (Closest >= CurrentLaneLength && Route.Num() > 1)
	{
		Closest -= CurrentLaneLength;
		Route.RemoveAt(0);
		PlanRoute();
	}
	bAtDeadEnd = Route.Num() == 1 && Network->GetLanes()[Route[0]].Next.Num() == 0 && Closest >= CurrentLaneLength - 2 && Speed < 0.5f;
}

// --- Network ----------------------------------------------------------------

AGTPTrafficNetwork::AGTPTrafficNetwork()
{
	PrimaryActorTick.bCanEverTick = true;
	PrimaryActorTick.TickInterval = 0.5f;
	Random.Initialize(0x47545021);
}

FString AGTPTrafficNetwork::LanesFileFor(const FString& MapName)
{
	return FPaths::ProjectContentDir() / TEXT("City/Traffic") / (GTPCityDataName(MapName) + TEXT(".lanes.csv"));
}

FString AGTPTrafficNetwork::CircuitFileFor(const FString& MapName)
{
	return FPaths::ProjectContentDir() / TEXT("Test/Circuits") / (GTPCityDataName(MapName) + TEXT(".circuit.csv"));
}

void AGTPTrafficNetwork::LoadFlightCircuit()
{
	FlightCircuit = GTPFlightCircuit::FCircuit();
	int32 CircuitSwitch = 1;
	FParse::Value(FCommandLine::Get(), TEXT("FlightCircuit="), CircuitSwitch);
	if (CircuitSwitch == 0)
	{
		GTP_TRACE(LogGTPTraffic, TEXT("traffic: flight circuit off (-FlightCircuit=0): the flights are free on the lanes"));
		return;
	}
	const FString CircuitFile = CircuitFileFor(UGameplayStatics::GetCurrentLevelName(this, true));
	FString CircuitText;
	if (!FFileHelper::LoadFileToString(CircuitText, *CircuitFile))
	{
		GTP_TRACE(LogGTPTraffic, TEXT("traffic: no flight circuit for this map (%s): the flights are free on the lanes"), *CircuitFile);
		return;
	}
	const std::vector<GTPFlightCircuit::FRow> CircuitRows = GTPFlightCircuit::ParseRows(std::string(TCHAR_TO_UTF8(*CircuitText)));
	// A row names a lane by its two ends (m): the numbers of the lanes file move when it is made again.
	std::vector<GTPFlightCircuit::FEnds> LaneEnds;
	LaneEnds.reserve(static_cast<size_t>(Lanes.Num()));
	for (const FGTPTrafficLane& Lane : Lanes)
	{
		GTPFlightCircuit::FEnds& Ends = LaneEnds.emplace_back();
		const bool bHasPoints = Lane.Points.Num() > 0;
		Ends.StartX = bHasPoints ? static_cast<float>(Lane.Points[0].X) * CmToM : 1.e9f;
		Ends.StartY = bHasPoints ? static_cast<float>(Lane.Points[0].Y) * CmToM : 1.e9f;
		Ends.EndX = bHasPoints ? static_cast<float>(Lane.Points.Last().X) * CmToM : 1.e9f;
		Ends.EndY = bHasPoints ? static_cast<float>(Lane.Points.Last().Y) * CmToM : 1.e9f;
	}
	// The rows of the approach (the lanes driven to the lap from where the flight starts) and those of the lap.
	std::vector<GTPFlightCircuit::FRow> LapRows;
	std::vector<GTPFlightCircuit::FRow> ApproachRows;
	for (const GTPFlightCircuit::FRow& CircuitRow : CircuitRows)
	{
		(CircuitRow.bApproach ? ApproachRows : LapRows).push_back(CircuitRow);
	}
	std::vector<int> Lap;
	std::vector<int> ApproachLanes;
	int Renumbered = 0;
	int ApproachRenumbered = 0;
	std::string Why;
	const TArray<FGTPTrafficLane>& AllLanes = Lanes;
	const auto ExitsOf = [&AllLanes](int Index) -> const TArray<int32>& { return AllLanes[Index].Next; };
	const bool bFits = GTPFlightCircuit::Resolve(LapRows, LaneEnds, Lap, Renumbered, Why)
		&& GTPFlightCircuit::Build(AllLanes.Num(), Lap, ExitsOf,
			[&AllLanes](int Index) { return AllLanes[Index].LengthCm() * CmToM; }, FlightCircuit, Why);
	if (!bFits)
	{
		FlightCircuit = GTPFlightCircuit::FCircuit();
		GTP_TRACE(LogGTPTraffic, TEXT("traffic: flight circuit NOT USED: the %d row(s) of %s do not fit the %d lanes read: %s. The flights are free on the lanes"),
			static_cast<int32>(CircuitRows.size()), *CircuitFile, Lanes.Num(), UTF8_TO_TCHAR(Why.c_str()));
		return;
	}
	float OnMainM = 0.f;
	float OnNarrowM = 0.f;
	FString LapText;
	for (const int LapLane : FlightCircuit.Lanes)
	{
		const GTPRoadWidth::EClass WidthClass = GTPRoadWidth::Classify(Lanes[LapLane].CarriagewayM);
		const float Metres = Lanes[LapLane].LengthCm() * CmToM;
		OnMainM += WidthClass == GTPRoadWidth::EClass::Main ? Metres : 0.f;
		OnNarrowM += WidthClass == GTPRoadWidth::EClass::Narrow ? Metres : 0.f;
		LapText += FString::Printf(TEXT(" %d"), LapLane);
	}
	const float LapMetres = FMath::Max(FlightCircuit.LapMetres, 1.f);
	GTP_TRACE(LogGTPTraffic, TEXT("traffic: flight circuit of %d lanes, %.0f m a lap, %.0f %% on main axes, %.0f %% in narrow streets, reached from %d of %d lanes, %d row(s) found under another number; lap:%s"),
		static_cast<int32>(FlightCircuit.Lanes.size()), FlightCircuit.LapMetres, OnMainM * 100.f / LapMetres, OnNarrowM * 100.f / LapMetres,
		FlightCircuit.Reaching(), Lanes.Num(), Renumbered, *LapText);
	// The line driven on the lap. Without it the lanes' own points are driven: the lap holds, slower.
	if (GTPFlightCircuit::SetLines(FlightCircuit, LapRows, LaneEnds, Why))
	{
		GTP_TRACE(LogGTPTraffic, TEXT("traffic: flight circuit driven on its line of %d points"), FlightCircuit.LinePoints());
	}
	else
	{
		GTP_TRACE(LogGTPTraffic, TEXT("traffic: flight circuit WITHOUT its driving line, the lanes' own points are driven: %s"), UTF8_TO_TCHAR(Why.c_str()));
	}
	// The speeds the rows ask, lane by lane (the approach's are added below when it holds), and the lanes the filmed
	// flight is to end on.
	GTPFlightCircuit::SetSpeeds(FlightCircuit, LapRows, {});
	GTPFlightCircuit::SetEndPlaces(FlightCircuit, LapRows);
	int32 EndPlaceRows = 0;
	for (const GTPFlightCircuit::FRow& EndRow : LapRows)
	{
		EndPlaceRows += EndRow.bEndPlace ? 1 : 0;
	}
	GTP_TRACE(LogGTPTraffic, TEXT("traffic: flight circuit: the filmed flight ends on %d lane(s) of the lap%s"), EndPlaceRows,
		FlightCircuit.HasEndPlace() ? TEXT("") : TEXT(" (none named: where its time ends)"));
	int32 SpeedRows = 0;
	for (const GTPFlightCircuit::FRow& SpeedRow : CircuitRows)
	{
		SpeedRows += SpeedRow.Kmh > 0.f ? 1 : 0;
	}
	GTP_TRACE(LogGTPTraffic, TEXT("traffic: flight circuit speeds asked by %d of %d row(s), the others by the width of their road"),
		SpeedRows, static_cast<int32>(CircuitRows.size()));
	// The approach. Without it a flight that starts off the lap takes the shortest way to it.
	if (ApproachRows.empty())
	{
		return;
	}
	if (!GTPFlightCircuit::Resolve(ApproachRows, LaneEnds, ApproachLanes, ApproachRenumbered, Why) || !GTPFlightCircuit::SetApproach(FlightCircuit, ApproachLanes, ExitsOf, Why))
	{
		GTP_TRACE(LogGTPTraffic, TEXT("traffic: flight circuit WITHOUT its approach of %d row(s), the shortest way to the lap is taken: %s"),
			static_cast<int32>(ApproachRows.size()), UTF8_TO_TCHAR(Why.c_str()));
		return;
	}
	FString ApproachText;
	for (const int ApproachLane : FlightCircuit.Approach)
	{
		ApproachText += FString::Printf(TEXT(" %d"), ApproachLane);
	}
	GTPFlightCircuit::SetSpeeds(FlightCircuit, LapRows, ApproachRows);
	const bool bApproachLines = GTPFlightCircuit::SetApproachLines(FlightCircuit, ApproachRows, LaneEnds, Why);
	const FString ApproachLineText = bApproachLines ? FString(TEXT("driven on its line")) : FString(TEXT("WITHOUT its driving line: ")) + UTF8_TO_TCHAR(Why.c_str());
	GTP_TRACE(LogGTPTraffic, TEXT("traffic: flight circuit approach of %d lanes:%s, %d row(s) found under another number, %s"),
		static_cast<int32>(FlightCircuit.Approach.size()), *ApproachText, ApproachRenumbered, *ApproachLineText);
}

int32 AGTPTrafficNetwork::LoadLanesFromCsv(const FString& Path)
{
	TArray<FGTPTrafficLane> Read;
	if (!ReadLanesCsv(Path, Read))
	{
		return 0;
	}
	Lanes = MoveTemp(Read);
	LaneBounds.Reset(Lanes.Num());
	for (const FGTPTrafficLane& Lane : Lanes)
	{
		FBox2D Bounds(ForceInit);
		for (const FVector& Point : Lane.Points)
		{
			Bounds += FVector2D(Point.X, Point.Y);
		}
		LaneBounds.Add(Bounds);
	}
	return Lanes.Num();
}

bool AGTPTrafficNetwork::ReadLanesCsv(const FString& Path, TArray<FGTPTrafficLane>& OutLanes)
{
	TArray<FString> Rows;
	if (!FFileHelper::LoadFileToStringArray(Rows, *Path) || Rows.Num() < 2)
	{
		return false;
	}
	OutLanes.Reset();
	// The BD TOPO road of each lane (column road_id), as a small number: the lanes of a road add up to its carriageway.
	TMap<FString, int32> RoadKeyOf;
	std::vector<int> RoadKeys;
	for (int32 RowIndex = 1; RowIndex < Rows.Num(); ++RowIndex)
	{
		// lane_id,road_id,"name",speed_kmh,width_m,points_ue_cm,next : the name may hold commas.
		TArray<FString> Fields;
		FString Current;
		bool bQuoted = false;
		for (const TCHAR Char : Rows[RowIndex])
		{
			if (Char == TEXT('"'))
			{
				bQuoted = !bQuoted;
			}
			else if (Char == TEXT(',') && !bQuoted)
			{
				Fields.Add(Current);
				Current.Reset();
			}
			else
			{
				Current.AppendChar(Char);
			}
		}
		Fields.Add(Current);
		if (Fields.Num() < 7)
		{
			continue;
		}
		FGTPTrafficLane Lane;
		Lane.SpeedKmh = FCString::Atof(*Fields[3]);
		Lane.WidthM = FMath::Max(FCString::Atof(*Fields[4]), 0.f);
		const FString RoadId = Fields[1].TrimStartAndEnd();
		RoadKeys.push_back(RoadId.IsEmpty() ? -1 : RoadKeyOf.FindOrAdd(RoadId, RoadKeyOf.Num()));
		TArray<FString> Points;
		Fields[5].ParseIntoArray(Points, TEXT(";"));
		for (const FString& Point : Points)
		{
			FString X, Y;
			if (Point.Split(TEXT(" "), &X, &Y))
			{
				Lane.Points.Add(FVector(FCString::Atof(*X), FCString::Atof(*Y), 0.f));
			}
		}
		TArray<FString> Next;
		Fields[6].TrimEnd().ParseIntoArray(Next, TEXT(" "));
		for (const FString& Id : Next)
		{
			Lane.Next.Add(FCString::Atoi(*Id));
		}
		if (Fields.Num() >= 9)
		{
			Lane.ToJunction = FCString::Atoi(*Fields[8].TrimEnd());
			Lane.bInside = GTPTrafficRoom::IsInside(FCString::Atoi(*Fields[7]), Lane.ToJunction, Lane.LengthCm() * CmToM, GTPTrafficRoom::FSettings());
		}
		OutLanes.Add(MoveTemp(Lane));
	}
	// Drop links to lanes that are not there (a hand-edited file).
	for (FGTPTrafficLane& Lane : OutLanes)
	{
		Lane.Next.RemoveAll([&OutLanes](int32 Id) { return !OutLanes.IsValidIndex(Id); });
	}
	// The carriageway around each lane (GTPRoadWidth.h): what a flight makes of the street, main axis or narrow street.
	std::vector<float> Widths;
	std::vector<std::vector<GTPRoadWidth::FPoint>> Points;
	Widths.reserve(static_cast<size_t>(OutLanes.Num()));
	Points.reserve(static_cast<size_t>(OutLanes.Num()));
	for (const FGTPTrafficLane& Lane : OutLanes)
	{
		Widths.push_back(Lane.WidthM);
		std::vector<GTPRoadWidth::FPoint>& LanePoints = Points.emplace_back();
		LanePoints.reserve(static_cast<size_t>(Lane.Points.Num()));
		for (const FVector& Point : Lane.Points)
		{
			LanePoints.push_back({static_cast<float>(Point.X) * CmToM, static_cast<float>(Point.Y) * CmToM});
		}
	}
	const std::vector<float> RoadWidths = GTPRoadWidth::Carriageways(RoadKeys, Widths, Points);
	for (int32 Index = 0; Index < OutLanes.Num() && static_cast<size_t>(Index) < RoadWidths.size(); ++Index)
	{
		OutLanes[Index].CarriagewayM = RoadWidths[static_cast<size_t>(Index)];
	}
	MarkNeverEnding(OutLanes);
	return OutLanes.Num() > 0;
}

void AGTPTrafficNetwork::MarkNeverEnding(TArray<FGTPTrafficLane>& InLanes)
{
	const std::vector<bool> Alive = GTPRoadWidth::NeverEnding(InLanes.Num(),
		[&InLanes](int Index) -> const TArray<int32>& { return InLanes[Index].Next; },
		[&InLanes](int Index) { return InLanes[Index].bBlocked; });
	for (int32 Index = 0; Index < InLanes.Num(); ++Index)
	{
		InLanes[Index].bNeverEnds = static_cast<size_t>(Index) < Alive.size() && Alive[static_cast<size_t>(Index)];
	}
}

bool AGTPTrafficNetwork::RoadHeight(int32 Lane, const FVector& At, float& OutZ) const
{
	if (!Lanes.IsValidIndex(Lane) || Lanes[Lane].Points.Num() < 2 || !GetWorld())
	{
		return false;
	}
	FLaneRoad& Road = LaneRoads.FindOrAdd(Lane);
	const double Now = GetWorld()->GetTimeSeconds();
	if (!Road.bKnown && Now < Road.LookAgainAt)
	{
		return false;
	}
	if (!Road.bKnown)
	{
		// Every 5 m of the lane, the surfaces under it from 5 m above the street: static things only, one after the other.
		const TArray<FVector>& Points = Lanes[Lane].Points;
		std::vector<GTPStreetHeight::FSample> Samples;
		Road.Places.Reset();
		float Along = 0.f;
		int32 Known = 0;
		for (int32 Index = 0; Index < Points.Num(); ++Index)
		{
			const float Length = Index + 1 < Points.Num() ? static_cast<float>(FVector::Dist2D(Points[Index], Points[Index + 1])) : 0.f;
			const int32 Steps = FMath::Clamp(FMath::CeilToInt32(Length / 500.f), 1, 40);
			for (int32 Step = 0; Step < Steps; ++Step)
			{
				const float Part = static_cast<float>(Step) / static_cast<float>(Steps);
				const FVector Place = Index + 1 < Points.Num() ? FMath::Lerp(Points[Index], Points[Index + 1], static_cast<double>(Part)) : Points[Index];
				GTPStreetHeight::FSample& Sample = Samples.emplace_back();
				Sample.Along = Along + Length * Part;
				Road.Places.Add(Place);
				FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPLaneRoad), false, this);
				const FCollisionObjectQueryParams Built(ECC_WorldStatic);
				for (int32 Surface = 0; Surface < 5; ++Surface)
				{
					FHitResult Hit;
					if (!GetWorld()->LineTraceSingleByObjectType(Hit, Place + FVector(0.0, 0.0, 500.0), Place - FVector(0.0, 0.0, 2000.0), Built, Params))
					{
						break;
					}
					if (!Hit.bStartPenetrating)
					{
						Sample.Heights.push_back(static_cast<float>(Hit.ImpactPoint.Z));
					}
					if (!Hit.GetComponent())
					{
						break;
					}
					Params.AddIgnoredComponent(Hit.GetComponent());
				}
				Known += Sample.Heights.empty() ? 0 : 1;
			}
			Along += Length;
		}
		const std::vector<float> Heights = GTPStreetHeight::Profile(Samples, GTPStreetHeight::FSettings());
		if (Known * 2 < Road.Places.Num() || Heights.size() != static_cast<size_t>(Road.Places.Num()))
		{
			Road.LookAgainAt = Now + 5.0;
			return false;
		}
		for (int32 Index = 0; Index < Road.Places.Num(); ++Index)
		{
			Road.Places[Index].Z = Heights[static_cast<size_t>(Index)];
		}
		Road.bKnown = true;
	}
	double Nearest = TNumericLimits<double>::Max();
	for (int32 Index = 0; Index + 1 < Road.Places.Num(); ++Index)
	{
		const FVector& A = Road.Places[Index];
		const FVector& B = Road.Places[Index + 1];
		const FVector2D Way(B.X - A.X, B.Y - A.Y);
		const double Square = Way.SizeSquared();
		const double Part = Square > 1.0 ? FMath::Clamp(FVector2D::DotProduct(FVector2D(At.X - A.X, At.Y - A.Y), Way) / Square, 0.0, 1.0) : 0.0;
		const double Distance = FMath::Square(A.X + Way.X * Part - At.X) + FMath::Square(A.Y + Way.Y * Part - At.Y);
		if (Distance < Nearest)
		{
			Nearest = Distance;
			OutZ = static_cast<float>(FMath::Lerp(A.Z, B.Z, Part));
		}
	}
	return Nearest < TNumericLimits<double>::Max();
}

bool AGTPTrafficNetwork::KeepOnRoad(int32 Lane, const FVector& At, float& InOutZ, const TCHAR* Who, const FHitResult* Under) const
{
	static const bool bOn = []
	{
		int32 Switch = 1;
		FParse::Value(FCommandLine::Get(), TEXT("TrafficRoad="), Switch);
		return Switch != 0;
	}();
	if (!bOn)
	{
		return false;
	}
	if (Lane == INDEX_NONE)
	{
		double Nearest = TNumericLimits<double>::Max();
		for (int32 Index = 0; Index < Lanes.Num(); ++Index)
		{
			for (const FVector& Point : Lanes[Index].Points)
			{
				const double Distance = FVector::DistSquared2D(Point, At);
				if (Distance < Nearest)
				{
					Nearest = Distance;
					Lane = Index;
				}
			}
		}
	}
	float Road = 0.f;
	if (!RoadHeight(Lane, At, Road) || GTPStreetHeight::IsOnRoad(InOutZ, Road, GTPStreetHeight::FSettings()))
	{
		return false;
	}
	++KeptOnRoad;
	FLaneRoad& Known = LaneRoads.FindOrAdd(Lane);
	if (!Known.bSaid)
	{
		Known.bSaid = true;
		GTP_TRACE(LogGTPTraffic, TEXT("traffic road: lane %d at (%.0f %.0f): something %.0f cm above the road (road at %.0f) is not taken for it, %s stays on the road; it is %s of %s%s (said once per lane)"),
			Lane, At.X, At.Y, InOutZ - Road, Road, Who, Under && Under->GetComponent() ? *Under->GetComponent()->GetName() : TEXT("unnamed"),
			Under && Under->GetActor() ? *Under->GetActor()->GetName() : TEXT("nobody"), Under && Under->bStartPenetrating ? TEXT(", the search began INSIDE it") : TEXT(""));
	}
	InOutZ = Road;
	return true;
}

bool AGTPTrafficNetwork::KeepOnRoad(int32 Lane, FHitResult& InOutGround, const TCHAR* Who) const
{
	float Z = static_cast<float>(InOutGround.ImpactPoint.Z);
	if (!KeepOnRoad(Lane, FVector(InOutGround.ImpactPoint), Z, Who, &InOutGround))
	{
		return false;
	}
	InOutGround.ImpactPoint.Z = Z;
	return true;
}

bool AGTPTrafficNetwork::MarkLaneBlocked(int32 Lane, const AActor* By, const FVector& At)
{
	if (!Lanes.IsValidIndex(Lane) || Lanes[Lane].bBlocked)
	{
		return false;
	}
	Lanes[Lane].bBlocked = true;
	MarkNeverEnding(Lanes);
	int32 NeverEnd = 0;
	int32 Blocked = 0;
	for (const FGTPTrafficLane& Each : Lanes)
	{
		NeverEnd += Each.bNeverEnds ? 1 : 0;
		Blocked += Each.bBlocked ? 1 : 0;
	}
	GTP_TRACE(LogGTPTraffic, TEXT("traffic: lane %d blocked by %s at %s (a fixed obstacle of the map on the lane): flights keep off it; %d lane(s) blocked, %d of %d never end now"),
		Lane, *GetNameSafe(By), *At.ToCompactString(), Blocked, NeverEnd, Lanes.Num());
	return true;
}

void AGTPTrafficNetwork::LanesInRing(const FVector& Center, float MinCm, float MaxCm, TArray<int32>& Out) const
{
	Out.Reset();
	for (int32 Index = 0; Index < Lanes.Num(); ++Index)
	{
		const FGTPTrafficLane& Lane = Lanes[Index];
		if (Lane.Points.Num() < 4 || Lane.Next.Num() == 0)
		{
			continue;
		}
		if (LaneBounds.IsValidIndex(Index) && LaneBounds[Index].bIsValid)
		{
			const FBox2D& Box = LaneBounds[Index];
			if (!GTPFar::BoxTouchesRing(static_cast<float>(Box.Min.X), static_cast<float>(Box.Min.Y), static_cast<float>(Box.Max.X),
					static_cast<float>(Box.Max.Y), static_cast<float>(Center.X), static_cast<float>(Center.Y), MinCm, MaxCm))
			{
				continue;
			}
		}
		Out.Add(Index);
	}
}

bool AGTPTrafficNetwork::FindNearestLane(const FVector& Location, float YawDegrees, float MaxDistanceCm, int32& OutLane, int32& OutPoint, bool bFlightCircuitOnly,
	bool bGoesOnOnly) const
{
	const FVector Heading = FRotator(0.f, YawDegrees, 0.f).Vector();
	double Best = static_cast<double>(MaxDistanceCm) * MaxDistanceCm;
	OutLane = INDEX_NONE;
	for (int32 LaneIndex = 0; LaneIndex < Lanes.Num(); ++LaneIndex)
	{
		if ((bFlightCircuitOnly && !FlightCircuit.IsKnown(LaneIndex)) || (bGoesOnOnly && !Lanes[LaneIndex].bNeverEnds))
		{
			continue;
		}
		const TArray<FVector>& Points = Lanes[LaneIndex].Points;
		for (int32 PointIndex = 0; PointIndex + 1 < Points.Num(); ++PointIndex)
		{
			const double D = FVector::DistSquared2D(Points[PointIndex], Location);
			if (D >= Best)
			{
				continue;
			}
			const FVector Direction = (Points[PointIndex + 1] - Points[PointIndex]).GetSafeNormal2D();
			if (FVector::DotProduct(Direction, Heading) < 0.5f)
			{
				continue;
			}
			Best = D;
			OutLane = LaneIndex;
			OutPoint = PointIndex;
		}
	}
	return OutLane != INDEX_NONE;
}

bool AGTPTrafficNetwork::FindJoinPoint(const FVector& Location, float MaxDistanceCm, float AheadCm, FVector& OutPoint, bool bGoesOnOnly) const
{
	double Best = static_cast<double>(MaxDistanceCm) * MaxDistanceCm;
	int32 BestLane = INDEX_NONE, BestPoint = 0;
	for (int32 LaneIndex = 0; LaneIndex < Lanes.Num(); ++LaneIndex)
	{
		if (bGoesOnOnly && !Lanes[LaneIndex].bNeverEnds)
		{
			continue;
		}
		const TArray<FVector>& Points = Lanes[LaneIndex].Points;
		for (int32 PointIndex = 0; PointIndex < Points.Num(); ++PointIndex)
		{
			const double D = FVector::DistSquared2D(Points[PointIndex], Location);
			if (D < Best)
			{
				Best = D;
				BestLane = LaneIndex;
				BestPoint = PointIndex;
			}
		}
	}
	if (BestLane == INDEX_NONE)
	{
		return false;
	}
	const TArray<FVector>& Points = Lanes[BestLane].Points;
	OutPoint = Points[BestPoint];
	double Left = AheadCm;
	for (int32 PointIndex = BestPoint + 1; PointIndex < Points.Num() && Left > 0.0; ++PointIndex)
	{
		const double Seg = FVector::Dist2D(Points[PointIndex - 1], Points[PointIndex]);
		OutPoint = Seg >= Left ? FMath::Lerp(Points[PointIndex - 1], Points[PointIndex], Left / FMath::Max(Seg, 1.0)) : Points[PointIndex];
		Left -= Seg;
	}
	return true;
}

void AGTPTrafficNetwork::MakeCheap(AGTPVehicle* Car, ACharacter* Driver) const
{
	// Lights of AI cars never cast shadows: a shadowed spot light is a full extra shadow pass.
	// The lights the car blueprint carries are also switched off (-CarBPLights=1 keeps them):
	// they were on day and night on every car, up to 44 dynamic lights in view. Headlights at
	// night come from the environment, on the nearest cars only (LitCars, GTPEnvironmentSubsystem).
	static const bool bKeepBlueprintLights = []
	{
		int32 Switch = 0;
		FParse::Value(FCommandLine::Get(), TEXT("CarBPLights="), Switch);
		GTP_TRACE(LogGTPTraffic, TEXT("traffic: car blueprint lights %s (-CarBPLights=%d)"), Switch != 0 ? TEXT("kept") : TEXT("off"), Switch);
		return Switch != 0;
	}();
	TArray<ULightComponent*> CarLights;
	Car->GetComponents<ULightComponent>(CarLights);
	for (ULightComponent* Light : CarLights)
	{
		Light->SetCastShadows(false);
		if (!bKeepBlueprintLights && Light->IsVisible())
		{
			Light->SetVisibility(false, false);
		}
	}
	if (Driver)
	{
		// Hidden at the wheel: no pose update, no skinning, until pulled out.
		if (USkeletalMeshComponent* Mesh = Driver->GetMesh())
		{
			Mesh->VisibilityBasedAnimTickOption = EVisibilityBasedAnimTickOption::OnlyTickMontagesWhenNotRendered;
			Mesh->SetCastShadow(false);
		}
	}
}

void AGTPTrafficNetwork::SetCarRenderStatic(USkeletalMeshComponent* Body, bool bStatic)
{
	static const FName StaticTag(TEXT("GTPRenderStatic"));
	if (Body == nullptr || Body->ComponentHasTag(StaticTag) == bStatic)
	{
		return;
	}
	if (bStatic)
	{
		Body->ComponentTags.AddUnique(StaticTag);
	}
	else
	{
		Body->ComponentTags.Remove(StaticTag);
	}
	Body->SetRenderStatic(bStatic);
}

void AGTPTrafficNetwork::UpdateDetail(AGTPVehicle* Car, float DistanceToView) const
{
	USkeletalMeshComponent* Body = Car ? Car->GetMesh() : nullptr;
	if (!Body)
	{
		return;
	}
	const bool bNear = DistanceToView < DetailDistance;
	const bool bShadow = bNear && bCarShadows;
	// A City Sample car is drawn by its look parts (AGTPVehicle::LookMeshes), not by its body: same levers on each.
	TArray<USkeletalMeshComponent*, TInlineAllocator<3>> DrawnParts;
	DrawnParts.Add(Body);
	for (USkeletalMeshComponent* LookPart : Car->GetLookComponents())
	{
		if (LookPart)
		{
			DrawnParts.Add(LookPart);
		}
	}
	for (USkeletalMeshComponent* Part : DrawnParts)
	{
		if (static_cast<bool>(Part->CastShadow) != bShadow)
		{
			Part->SetCastShadow(bShadow);
		}
		const int32 ForNear = Car->IsPlayersCar() ? GTPCarDetail::LevelForPlayer(Part) : 0;
		const int32 Forced = bNear ? (NearLOD > 0 ? FMath::Clamp(NearLOD + 1, 0, Part->GetNumLODs()) : ForNear)
			: FMath::Clamp(FarLOD + 1, 0, Part->GetNumLODs());
		if (Part->GetForcedLOD() != Forced)
		{
			Part->SetForcedLOD(Forced);
		}
	}
	Car->SetWheelShadows(bShadow);
	const bool bDrawn = DrawDistance <= 0.f || DistanceToView < DrawDistance;
	Car->ShowInPicture(bDrawn);
	// Draw cost levers (section 8), all off by default. Hidden-in-game flags, so they do not
	// fight the visibility above, which propagates to the attached parts.
	if (DriverDrawDistance >= 0.f && Car->HasAIDriver())
	{
		if (ACharacter* AtTheWheel = Car->GetDriver())
		{
			if (USkeletalMeshComponent* Person = AtTheWheel->GetMesh())
			{
				const bool bHide = DistanceToView > DriverDrawDistance;
				if (static_cast<bool>(Person->bHiddenInGame) != bHide)
				{
					Person->SetHiddenInGame(bHide);
				}
			}
		}
	}
	if (LightDistance >= 0.f)
	{
		const bool bLit = DistanceToView <= LightDistance;
		TArray<ULightComponent*> CarLights;
		Car->GetComponents<ULightComponent>(CarLights);
		for (ULightComponent* Light : CarLights)
		{
			// The environment switches visibility for the nearest lit cars: only a light this
			// lever turned off (tagged) is turned back on, so the two never fight.
			static const FName LeverOffTag(TEXT("GTPLightLeverOff"));
			if (!bLit && Light->IsVisible())
			{
				Light->ComponentTags.AddUnique(LeverOffTag);
				Light->SetVisibility(false, false);
			}
			else if (bLit && Light->ComponentHasTag(LeverOffTag))
			{
				Light->ComponentTags.Remove(LeverOffTag);
				Light->SetVisibility(true, false);
			}
		}
	}
	if (StaticRenderDistance >= 0.f)
	{
		const bool bStatic = DistanceToView > StaticRenderDistance;
		SetCarRenderStatic(Body, bStatic);
	}
	if (bVehicleLod)
	{
		// Cost tiers: fewer driver decisions with distance, no pose refresh for a car that is not drawn.
		if (UGTPAIDriverComponent* Driver = Car->FindComponentByClass<UGTPAIDriverComponent>())
		{
			// A ghost moves at each decision: 20 times a second keeps the slide smooth.
			Driver->SetDecisionInterval(Driver->IsGhost() ? 0.05f
				: (DistanceToView < LodNearDistance ? 0.f : (DistanceToView < LodMidDistance ? 0.1f : 0.25f)));
		}
		const EVisibilityBasedAnimTickOption Option = bNear ? EVisibilityBasedAnimTickOption::AlwaysTickPoseAndRefreshBones
			: EVisibilityBasedAnimTickOption::OnlyTickPoseWhenRendered;
		if (Body->VisibilityBasedAnimTickOption != Option)
		{
			Body->VisibilityBasedAnimTickOption = Option;
		}
	}
	if (DrawnParts.Num() > 1)
	{
		// The rig of a City Sample car is never rendered: it poses its look parts while one of them was drawn
		// in the last second, or near, and not at all out of view (AGTPVehicle::BeginPlay sets it on).
		bool bPartSeen = false;
		for (int32 Index = 1; Index < DrawnParts.Num(); ++Index)
		{
			bPartSeen = bPartSeen || DrawnParts[Index]->WasRecentlyRendered(1.f);
		}
		const EVisibilityBasedAnimTickOption LookOption = bNear || bPartSeen ? EVisibilityBasedAnimTickOption::AlwaysTickPoseAndRefreshBones
			: EVisibilityBasedAnimTickOption::OnlyTickPoseWhenRendered;
		if (Body->VisibilityBasedAnimTickOption != LookOption)
		{
			Body->VisibilityBasedAnimTickOption = LookOption;
		}
	}
}

int32 AGTPTrafficNetwork::PickNext(int32 Lane, FRandomStream* Stream)
{
	if (!Lanes.IsValidIndex(Lane) || Lanes[Lane].Next.Num() == 0)
	{
		return INDEX_NONE;
	}
	const TArray<int32>& Next = Lanes[Lane].Next;
	return Next[(Stream ? *Stream : Random).RandRange(0, Next.Num() - 1)];
}

TArray<int32> AGTPTrafficNetwork::ExitsToTake(int32 Lane) const
{
	if (!Lanes.IsValidIndex(Lane))
	{
		return TArray<int32>();
	}
	TArray<int32> Exits = Lanes[Lane].Next;
	if (bUndoJams && Lanes[Lane].bNeverEnds)
	{
		Exits.RemoveAll([this](int32 ExitLane) { return !Lanes.IsValidIndex(ExitLane) || !Lanes[ExitLane].bNeverEnds; });
		if (Exits.Num() == 0)
		{
			Exits = Lanes[Lane].Next;
		}
	}
	return Exits;
}

int32 AGTPTrafficNetwork::PickNextOpen(int32 Lane, FRandomStream* Stream)
{
	if (!bKeepOffHeldLanes || !Lanes.IsValidIndex(Lane) || Lanes[Lane].Next.Num() < 2)
	{
		return PickNext(Lane, Stream);
	}
	const TArray<int32> Exits = ExitsToTake(Lane);
	FRandomStream& Draw = Stream ? *Stream : Random;
	return FGTPHeldLanes::Pick(Exits.Num(), [&Exits](int ExitIndex) { return Exits[ExitIndex]; }, [this](int ExitLane) { return IsLaneShut(ExitLane); },
		[&Draw](int Among) { return Draw.RandRange(0, Among - 1); });
}

bool AGTPTrafficNetwork::IsLaneShut(int32 Lane) const
{
	if (!bKeepOffHeldLanes || !Lanes.IsValidIndex(Lane) || !GetWorld())
	{
		return false;
	}
	if (ClearLanes.Num() > 0)
	{
		// Kept clear, or leading nowhere but there.
		const TArray<int32>& Next = Lanes[Lane].Next;
		if (IsKeptClear(Lane) || (Next.Num() > 0 && !Next.ContainsByPredicate([this](int32 Exit) { return !IsKeptClear(Exit); })))
		{
			return true;
		}
	}
	return HeldLanes.IsShut(Lane, [this](int OfLane, const auto& Visit)
	{
		for (const int32 ExitLane : Lanes[OfLane].Next)
		{
			Visit(ExitLane);
		}
	}, GetWorld()->GetTimeSeconds());
}

void AGTPTrafficNetwork::KeepClearBefore(const FVector& Place, float Metres, int32 FromLane)
{
	static const bool bClears = []()
	{
		int32 Switch = 1;
		FParse::Value(FCommandLine::Get(), TEXT("TrafficClearWay="), Switch);
		return Switch != 0;
	}();
	const float Wanted = bClears ? FMath::Max(Metres, 0.f) : 0.f;
	if (Wanted == ClearMetres && (Wanted <= 0.f || (Place.Equals(ClearPlace, 1.0) && FromLane == ClearFrom)))
	{
		return;
	}
	if (ClearLanes.Num() > 0 && Wanted <= 0.f)
	{
		GTP_TRACE(LogGTPTraffic, TEXT("traffic: %d lane(s) no longer kept clear, %d car(s) taken off them out of sight"), ClearLanes.Num(), TakenOffClearLanes);
	}
	ClearLanes.Reset();
	ClearPlace = Place;
	ClearMetres = Wanted;
	ClearFrom = FromLane;
	if (Wanted <= 0.f)
	{
		TakenOffClearLanes = 0;
		return;
	}
	std::vector<GTPClearWay::FLane> Ways(static_cast<size_t>(Lanes.Num()));
	int32 At = INDEX_NONE;
	float AtMetres = 0.f;
	double Nearest = FMath::Square(3000.0);
	for (int32 Lane = 0; Lane < Lanes.Num(); ++Lane)
	{
		GTPClearWay::FLane& Way = Ways[static_cast<size_t>(Lane)];
		const TArray<FVector>& Points = Lanes[Lane].Points;
		for (int32 Point = 0; Point < Points.Num(); ++Point)
		{
			Way.Metres += Point > 0 ? static_cast<float>(FVector::Dist2D(Points[Point - 1], Points[Point]) * CmToM) : 0.f;
			const double Away = FVector::DistSquared2D(Points[Point], Place);
			if (Away < Nearest)
			{
				Nearest = Away;
				At = Lane;
				AtMetres = Way.Metres;
			}
		}
		for (const int32 Exit : Lanes[Lane].Next)
		{
			Way.Exits.push_back(Exit);
		}
	}
	FString Names;
	for (const int Lane : GTPClearWay::LanesBefore(Ways, At, AtMetres, Wanted))
	{
		ClearLanes.Add(Lane);
		Names += FString::Printf(TEXT(" %d"), Lane);
	}
	FString WayNames;
	if (At != INDEX_NONE && Lanes.IsValidIndex(FromLane))
	{
		const auto GoalMetres = [At](int Lane) -> float { return Lane == At ? 0.f : 1.e9f; };
		ClearLanes.Add(FromLane);
		WayNames = FString::Printf(TEXT(" %d"), FromLane);
		for (const int Lane : GTPLaneRoute::Toward(FromLane, Lanes.Num(), GoalMetres(FromLane), [this](int Of) -> const TArray<int32>& { return Lanes[Of].Next; },
			[&Ways](int Of) -> float { return Ways[static_cast<size_t>(Of)].Metres; }, GoalMetres))
		{
			ClearLanes.Add(Lane);
			WayNames += FString::Printf(TEXT(" %d"), Lane);
		}
	}
	GTP_TRACE(LogGTPTraffic, TEXT("traffic: %d lane(s) kept clear over %.0f m before %s:%s; on the way there:%s"), ClearLanes.Num(), Wanted, *Place.ToCompactString(), *Names,
		WayNames.IsEmpty() ? TEXT(" not known") : *WayNames);
}

void AGTPTrafficNetwork::CountCarsOnLanes(TArray<int32>& Out) const
{
	Out.Init(0, Lanes.Num());
	for (const AGTPVehicle* Car : Cars)
	{
		const UGTPAIDriverComponent* Driver = IsValid(Car) ? Car->FindComponentByClass<UGTPAIDriverComponent>() : nullptr;
		if (Driver && Out.IsValidIndex(Driver->GetLane()))
		{
			++Out[Driver->GetLane()];
		}
	}
	if (FarTraffic)
	{
		FarTraffic->AddCarsOnLanes(Out);
	}
}

bool AGTPTrafficNetwork::IsLaneFull(int32 Lane, const TArray<int32>& CarsOn) const
{
	if (IsKeptClear(Lane))
	{
		return true;
	}
	if (!bKeepRoom || !Lanes.IsValidIndex(Lane))
	{
		return false;
	}
	const int32 Ahead = GTPTrafficRoom::CarsAhead(Lane, [&CarsOn](int OfLane) { return CarsOn.IsValidIndex(OfLane) ? CarsOn[OfLane] : 0; },
		[this](int OfLane) { return Lanes[OfLane].LengthCm() * CmToM; },
		[this](int OfLane) -> int
		{
			for (const int32 ExitLane : Lanes[OfLane].Next)
			{
				if (Lanes.IsValidIndex(ExitLane) && Lanes[ExitLane].bNeverEnds)
				{
					return ExitLane;
				}
			}
			return INDEX_NONE;
		}, RoomRules);
	return GTPTrafficRoom::IsFull(Ahead, RoomRules);
}

void AGTPTrafficNetwork::ReportLaneHeld(int32 Lane, const AActor* Car, float StoppedSeconds, const TCHAR* Behind)
{
	if (!bKeepOffHeldLanes || !GetWorld())
	{
		return;
	}
	if (HeldLanes.NumLanes() != Lanes.Num())
	{
		// Lanes read after the game began.
		HeldLanes.Reset(Lanes.Num());
	}
	const double TimeNow = GetWorld()->GetTimeSeconds();
	if (HeldLanes.Report(Lane, TimeNow))
	{
		GTP_TRACE(LogGTPTraffic, TEXT("traffic: lane %d is held: %s has stood there %.0f s behind %s; the cars keep off it (%d lane(s) held now, %d time(s) so far)"),
			Lane, *GetNameSafe(Car), StoppedSeconds, Behind, HeldLanes.NumHeld(TimeNow), HeldLanes.GetNumReports());
	}
}

void AGTPTrafficNetwork::NoteGoesRound(const AActor* What)
{
	++RoundsBegun;
	LastRound = What;
	LastRoundAt = GetWorld()->GetTimeSeconds();
}

bool AGTPTrafficNetwork::WentRoundLately(const AActor* What) const
{
	return What && LastRound.Get() == What && GetWorld()->GetTimeSeconds() - LastRoundAt < 20.0;
}

int32 AGTPTrafficNetwork::BackQueue(UGTPAIDriverComponent* Head, float Metres, float Seconds, bool bLeave)
{
	(bLeave ? LanesGivenUp : RoundsBacked) += 1;
	// Close enough behind to be in the way: those who only make room stop at the first one who has it.
	const float LookCm = bLeave ? 1200.f : (Metres + 0.8f) / CmToM;
	int32 Asked = 0;
	UGTPAIDriverComponent* Each = Head;
	for (int32 Step = 0; Each && Step < 12; ++Step)
	{
		const AActor* By = nullptr;
		const float RoomCm = Each->RoomBehindCm(LookCm, By);
		if (!Each->BackAlong(Metres, Seconds, bLeave))
		{
			break;
		}
		++Asked;
		const AGTPVehicle* Next = RoomCm < LookCm - 1.f ? Cast<AGTPVehicle>(By) : nullptr;
		const AActor* Last = Each->GetOwner();
		Each = Next && Next->HasAIDriver() && FVector::DotProduct(Next->GetActorForwardVector(), Last->GetActorForwardVector()) > 0.3 ? Next->FindComponentByClass<UGTPAIDriverComponent>() : nullptr;
	}
	return Asked;
}

int32 AGTPTrafficNetwork::PickNextToward(int32 Lane, const FVector& Target) const
{
	if (!Lanes.IsValidIndex(Lane) || Lanes[Lane].Next.Num() == 0)
	{
		return INDEX_NONE;
	}
	int32 Best = INDEX_NONE;
	double BestDistance = TNumericLimits<double>::Max();
	for (const int32 Id : Lanes[Lane].Next)
	{
		if (!Lanes.IsValidIndex(Id) || Lanes[Id].Points.Num() == 0)
		{
			continue;
		}
		const double Distance = FVector::DistSquared2D(Lanes[Id].Points.Last(), Target);
		if (Distance < BestDistance)
		{
			BestDistance = Distance;
			Best = Id;
		}
	}
	return Best;
}

void AGTPTrafficNetwork::BeginPlay()
{
	Super::BeginPlay();
	if (Lanes.Num() == 0)
	{
		const FString File = LanesFileFor(UGameplayStatics::GetCurrentLevelName(this, true));
		const int32 Count = LoadLanesFromCsv(File);
		GTP_TRACE(LogGTPTraffic, TEXT("%d lanes from %s"), Count, *File);
	}
	else
	{
		// Lanes set by hand on the actor: no carriageway known, but the dead ends are.
		MarkNeverEnding(Lanes);
	}
	{
		// What a flight finds on these lanes (GTPRoadWidth.h): the lanes it can keep to without a dead end, and the widths.
		int32 NeverEnd = 0;
		int32 ByClass[4] = {0, 0, 0, 0};
		for (const FGTPTrafficLane& Lane : Lanes)
		{
			NeverEnd += Lane.bNeverEnds ? 1 : 0;
			++ByClass[static_cast<int32>(GTPRoadWidth::Classify(Lane.CarriagewayM))];
		}
		GTP_TRACE(LogGTPTraffic, TEXT("traffic: lanes for a flight: %d of %d never end (no dead end ahead); carriageway: %d main axis (%.0f m and over), %d middle, %d narrow (under %.0f m), %d unknown"),
			NeverEnd, Lanes.Num(), ByClass[static_cast<int32>(GTPRoadWidth::EClass::Main)], GTPRoadWidth::MainMetres,
			ByClass[static_cast<int32>(GTPRoadWidth::EClass::Middle)], ByClass[static_cast<int32>(GTPRoadWidth::EClass::Narrow)], GTPRoadWidth::NarrowMetres,
			ByClass[static_cast<int32>(GTPRoadWidth::EClass::Unknown)]);
	}
	LoadFlightCircuit();
	int32 ParkedSwitch = bParkedCars ? 1 : 0;
	FParse::Value(FCommandLine::Get(), TEXT("ParkedCars="), ParkedSwitch);
	bParkedCars = ParkedSwitch != 0;
	if (bParkedCars)
	{
		FActorSpawnParameters ParkedParams;
		ParkedParams.Owner = this;
		if (AGTPParkedCars* Parked = GetWorld()->SpawnActor<AGTPParkedCars>(AGTPParkedCars::StaticClass(), FTransform::Identity, ParkedParams))
		{
			Parked->Build(AGTPParkedCars::ParkingFileFor(UGameplayStatics::GetCurrentLevelName(this, true)));
		}
	}
	int32 InsideSwitch = 1;
	FParse::Value(FCommandLine::Get(), TEXT("TrafficInside="), InsideSwitch);
	int32 LinksInside = 0;
	for (FGTPTrafficLane& Lane : Lanes)
	{
		Lane.bInside = Lane.bInside && InsideSwitch != 0;
		LinksInside += Lane.bInside ? 1 : 0;
	}
	GTP_TRACE(LogGTPTraffic, TEXT("traffic: %s"), InsideSwitch != 0 ? *FString::Printf(TEXT("no light inside a crossroads (%d short links)"), LinksInside)
		: TEXT("the light of a crossroads stops cars in the middle of it too (-TrafficInside=0)"));
	int32 LightsFlag = bTrafficLights ? 1 : 0;
	FParse::Value(FCommandLine::Get(), TEXT("TrafficLights="), LightsFlag);
	bTrafficLights = LightsFlag != 0;
	if (bTrafficLights)
	{
		BuildLights();
	}
	GTP_TRACE(LogGTPTraffic, TEXT("traffic lights: %s (%d junctions, %d signal heads)"), bTrafficLights ? TEXT("on") : TEXT("off"),
		Lights.NumSignalledJunctions(), SignalHeads.Num());

	WantedCars = NumCars;
	if (IsMassTrafficRequested())
	{
		// MassTraffic drives the cars (module GTPMass); lights, street parked cars and police stay here.
		// Without the plugin: the legacy traffic, as if nothing was asked.
		const bool bMass = IsMassTrafficWanted(GetWorld());
		WantedCars = bMass ? 0 : NumCars;
		GTP_TRACE(LogGTPTraffic, TEXT("traffic: -Traffic=mass, %s"), bMass ? TEXT("MassTraffic drives")
			: (FModuleManager::Get().IsModuleLoaded(TEXT("MassTraffic")) ? TEXT("no MassTraffic spawner in the map, legacy traffic")
				: TEXT("MassTraffic plugin not loaded, legacy traffic")));
	}
	else
	{
		FParse::Value(FCommandLine::Get(), TEXT("Traffic="), WantedCars);
	}
	WantedCars = FMath::Clamp(WantedCars, 0, 40);
	int32 VehicleLodSwitch = bVehicleLod ? 1 : 0;
	FParse::Value(FCommandLine::Get(), TEXT("VehicleLod="), VehicleLodSwitch);
	bVehicleLod = VehicleLodSwitch != 0;
	int32 VehicleGhostSwitch = bVehicleGhost ? 1 : 0;
	FParse::Value(FCommandLine::Get(), TEXT("VehicleGhost="), VehicleGhostSwitch);
	bVehicleGhost = VehicleGhostSwitch != 0;
	int32 TrafficPoolSwitch = bTrafficPool ? 1 : 0;
	FParse::Value(FCommandLine::Get(), TEXT("TrafficPool="), TrafficPoolSwitch);
	bTrafficPool = TrafficPoolSwitch != 0;
	FParse::Value(FCommandLine::Get(), TEXT("PoolCooldown="), PoolCooldown);
	PoolCooldown = FMath::Max(PoolCooldown, 0.f);
	int32 PoolSpawnCheckSwitch = 1;
	FParse::Value(FCommandLine::Get(), TEXT("PoolSpawnCheck="), PoolSpawnCheckSwitch);
	bPoolSpawnCheck = PoolSpawnCheckSwitch != 0;
	float PoliceRoomMetres = PoliceSpawnRoom * 0.01f;
	FParse::Value(FCommandLine::Get(), TEXT("TrafficPoliceRoom="), PoliceRoomMetres);
	PoliceSpawnRoom = FMath::Max(PoliceRoomMetres, 0.f) * 100.f;
	GTP_TRACE(LogGTPTraffic, TEXT("traffic: a car is put on the road %s"), PoliceSpawnRoom > 0.f
		? *FString::Printf(TEXT("no nearer than %.0f m to a police car"), PoliceSpawnRoom * 0.01f)
		: TEXT("with room from the traffic's own cars only (-TrafficPoliceRoom=0)"));
	GTP_TRACE(LogGTPTraffic, TEXT("traffic: car pool %s, cooldown %.1f s, spot check %d"), bTrafficPool ? TEXT("on") : TEXT("off"), PoolCooldown,
		bPoolSpawnCheck ? 1 : 0);
	FParse::Value(FCommandLine::Get(), TEXT("TrafficPaint="), TrafficPaintMode);
	TrafficPaintMode = FMath::Clamp(TrafficPaintMode, 0, 2);
	GTP_TRACE(LogGTPTraffic, TEXT("traffic: %s"), TrafficPaintMode == 0 ? TEXT("the cars keep the paint of their model (-TrafficPaint=0)")
		: (TrafficPaintMode == 1 ? TEXT("each car is painted as it is made, one of 13 colours, never that of the car before (BaseColor of the slot veh_carPaint)")
			: TEXT("each car gets a look-up of its own on its paint, the colour is not touched (-TrafficPaint=2)")));
	{
		int32 HeldLanesSwitch = bKeepOffHeldLanes ? 1 : 0;
		FParse::Value(FCommandLine::Get(), TEXT("TrafficHeldLanes="), HeldLanesSwitch);
		bKeepOffHeldLanes = HeldLanesSwitch != 0;
		int32 GiveBackSwitch = bQueueGivesJunctionBack ? 1 : 0;
		FParse::Value(FCommandLine::Get(), TEXT("TrafficJunctionGiveBack="), GiveBackSwitch);
		bQueueGivesJunctionBack = GiveBackSwitch != 0;
		int32 FollowSwitch = JunctionTable.bPlatoons ? 1 : 0;
		FParse::Value(FCommandLine::Get(), TEXT("TrafficJunctionFollow="), FollowSwitch);
		JunctionTable.bPlatoons = FollowSwitch != 0;
		int32 TurnSwitch = JunctionTable.bInTurn ? 1 : 0;
		FParse::Value(FCommandLine::Get(), TEXT("TrafficInTurn="), TurnSwitch);
		JunctionTable.bInTurn = TurnSwitch != 0;
		HeldLanes.Reset(Lanes.Num());
		GTP_TRACE(LogGTPTraffic, TEXT("traffic: an empty junction goes to %s"), JunctionTable.bInTurn ? TEXT("the lane that has waited longest") : TEXT("the first that asks (-TrafficInTurn=0)"));
		GTP_TRACE(LogGTPTraffic, TEXT("traffic: %s; %s; %s"),
			bKeepOffHeldLanes ? *FString::Printf(TEXT("the cars keep off a lane where one has stood %.0f s behind another, or %.0f s behind a thing it cannot go round, for %.0f s after the last one said so"),
				HeldLanes.ReportAfter, HeldLanes.ReportAfterNoWayRound, HeldLanes.HoldSeconds) : TEXT("the cars drive into a held lane (-TrafficHeldLanes=0)"),
			bQueueGivesJunctionBack ? TEXT("a car that stands in a queue gives its junction back") : TEXT("a car that stands in a queue keeps its junction (-TrafficJunctionGiveBack=0)"),
			JunctionTable.bPlatoons ? TEXT("the cars of one lane follow each other through a junction") : TEXT("one car at a time through a junction (-TrafficJunctionFollow=0)"));
	}
	{
		int32 UnjamSwitch = bUndoJams ? 1 : 0;
		FParse::Value(FCommandLine::Get(), TEXT("TrafficUnjam="), UnjamSwitch);
		bUndoJams = UnjamSwitch != 0;
		GTP_TRACE(LogGTPTraffic, TEXT("traffic: %s"), bUndoJams ? TEXT("the cars that wait for each other are found and one lets the others go")
			: TEXT("nothing undoes a jam (-TrafficUnjam=0)"));
	}
	{
		int32 PatienceSwitch = PersonRules.ComesAfter > 0.f ? 1 : 0;
		FParse::Value(FCommandLine::Get(), TEXT("TrafficPatience="), PatienceSwitch);
		PersonRules.ComesAfter = PatienceSwitch != 0 ? PersonRules.ComesAfter : 0.f;
		GTP_TRACE(LogGTPTraffic, TEXT("traffic: %s"), PatienceSwitch != 0 ? *FString::Printf(TEXT("behind people who cross, a driver comes on at a walk after %.0f s, and goes on after %.0f s"), PersonRules.ComesAfter, PersonRules.GoesAfter)
			: TEXT("a driver waits for people for as long as somebody crosses (-TrafficPatience=0)"));
	}
	{
		int32 RoundSwitch = bGoRound ? 1 : 0;
		FParse::Value(FCommandLine::Get(), TEXT("TrafficGoRound="), RoundSwitch);
		bGoRound = RoundSwitch != 0;
		int32 LetGoSwitch = RoundRules.bLetsGo ? 1 : 0;
		FParse::Value(FCommandLine::Get(), TEXT("TrafficLetGo="), LetGoSwitch);
		RoundRules.bLetsGo = LetGoSwitch != 0;
		GTP_TRACE(LogGTPTraffic, TEXT("traffic: %s"), RoundRules.bLetsGo ? TEXT("what is gone round and drives off is let go, the car comes back into its lane behind it")
			: TEXT("a way round is kept to, also when what is gone round drives off (-TrafficLetGo=0)"));
		GTP_TRACE(LogGTPTraffic, TEXT("traffic: %s"), bGoRound ? *FString::Printf(TEXT("behind what stands in a lane, the horn after %.0f s, a way round looked for after %.0f s, the lane given up after %.0f s"),
			RoundRules.HonkSeconds, RoundRules.LookSeconds, RoundRules.GiveUpSeconds) : TEXT("what stands in a lane is gone round only when the side is clear for 30 m (-TrafficGoRound=0)"));
	}
	{
		int32 RestSwitch = bCarsRest ? 1 : 0;
		FParse::Value(FCommandLine::Get(), TEXT("TrafficRest="), RestSwitch);
		bCarsRest = RestSwitch != 0;
		GTP_TRACE(LogGTPTraffic, TEXT("traffic: %s"), bCarsRest ? TEXT("the body of a standing car sleeps, on the handbrake") : TEXT("a standing car keeps its foot on the brake, its body awake (-TrafficRest=0)"));
	}
	{
		int32 RoomSwitch = bKeepRoom ? 1 : 0;
		FParse::Value(FCommandLine::Get(), TEXT("TrafficRoom="), RoomSwitch);
		bKeepRoom = RoomSwitch != 0;
		int32 TogetherSwitch = 1;
		FParse::Value(FCommandLine::Get(), TEXT("TrafficTogether="), TogetherSwitch);
		JunctionTable.Together.clear();
		if (TogetherSwitch != 0)
		{
			std::vector<GTPTrafficRoom::FEnds> LaneEnds;
			for (const FGTPTrafficLane& Lane : Lanes)
			{
				std::vector<FGTPDrivePoint> Metres;
				for (const FVector& Point : Lane.Points)
				{
					Metres.push_back({static_cast<float>(Point.X) * CmToM, static_cast<float>(Point.Y) * CmToM});
				}
				LaneEnds.push_back(GTPTrafficRoom::EndsOf(Metres));
			}
			JunctionTable.Together = GTPTrafficRoom::FindTogether(LaneEnds, [this](int OfLane) { return Lanes[OfLane].ToJunction; }, [this](int OfLane, const auto& Visit)
			{
				for (const int32 ExitLane : Lanes[OfLane].Next)
				{
					Visit(ExitLane);
				}
			}, RoomRules);
		}
		GTP_TRACE(LogGTPTraffic, TEXT("traffic: %s; %s"),
			TogetherSwitch != 0 ? *FString::Printf(TEXT("the lanes that keep side by side cross a junction together (%d pairs of ways)"), static_cast<int32>(JunctionTable.Together.size() / 2))
				: TEXT("one lane at a time through a junction (-TrafficTogether=0)"),
			bKeepRoom ? *FString::Printf(TEXT("no car comes onto a way with one every %.0f m already, over %.0f m"), RoomRules.MetresPerCar, RoomRules.LookMetres)
				: TEXT("cars come onto a full way (-TrafficRoom=0)"));
	}
	int32 ReactSwitch = bTrafficReact ? 1 : 0;
	FParse::Value(FCommandLine::Get(), TEXT("TrafficReact="), ReactSwitch);
	bTrafficReact = ReactSwitch != 0;
	ReactSettings.HonkAfter = ReactHonkAfter;
	ReactSettings.BypassAfter = ReactBypassAfter;
	ReactSettings.PanicSeconds = ReactPanicSeconds;
	FParse::Value(FCommandLine::Get(), TEXT("TrafficReactDemo="), ReactDemoInterval);
	GTP_TRACE(LogGTPTraffic, TEXT("traffic: reactions %s, demo every %.0f s"), bTrafficReact ? TEXT("on") : TEXT("off"), ReactDemoInterval);
	int32 FarCars = NumFarCars;
	FParse::Value(FCommandLine::Get(), TEXT("FarTraffic="), FarCars);
	// -Traffic=0 turns all traffic off, far cars included (benches of other systems rely on it).
	FarCars = WantedCars > 0 ? FMath::Clamp(FarCars, 0, 60) : 0;
	if (FarCars > 0)
	{
		// Far cars hand over to driven cars that are ghosts by then.
		bVehicleGhost = true;
	}
	// Sweeps of the draw cost (tools/perf/traffic-lod-sweep-mac.sh), in metres:
	// -GhostDistance=M (cars past M are ghosts, awake again 20 m nearer; far cars hand over at M),
	// -LodNear=M (full LOD and shadow only under M, the FarLOD beyond), -FarLOD=N.
	float GhostMetres = 0.f;
	if (FParse::Value(FCommandLine::Get(), TEXT("GhostDistance="), GhostMetres) && GhostMetres > 0.f)
	{
		GhostDistance = GhostMetres * 100.f;
		GhostWakeDistance = FMath::Max(GhostDistance - 2000.f, GhostDistance * 0.5f);
	}
	// -TrafficRing=M: driven cars are made out of sight between MinSpawnDistance and M from the player, and taken away
	// past M out of sight (MaxCarDistance). 150 m since candidate 61: at 250 m, 19 of the 22 driven cars were ghosts past
	// 90 m at the end of gate 59's default pass, and its video showed none around the player.
	float RingMetres = 0.f;
	if (FParse::Value(FCommandLine::Get(), TEXT("TrafficRing="), RingMetres) && RingMetres * 100.f > MinSpawnDistance)
	{
		MaxCarDistance = RingMetres * 100.f;
	}
	GTP_TRACE(LogGTPTraffic, TEXT("traffic: driven cars made out of sight %.0f to %.0f m from the player, taken away past %.0f m out of sight (-TrafficRing=M)"),
		MinSpawnDistance / 100.f, MaxCarDistance / 100.f, MaxCarDistance / 100.f);
	float LodNearMetres = 0.f;
	if (FParse::Value(FCommandLine::Get(), TEXT("LodNear="), LodNearMetres) && LodNearMetres >= 0.f)
	{
		DetailDistance = LodNearMetres * 100.f;
	}
	FParse::Value(FCommandLine::Get(), TEXT("FarLOD="), FarLOD);
	float CarMetres = 0.f;
	if (FParse::Value(FCommandLine::Get(), TEXT("CarDriverDraw="), CarMetres))
	{
		DriverDrawDistance = CarMetres < 0.f ? -1.f : CarMetres * 100.f;
	}
	if (FParse::Value(FCommandLine::Get(), TEXT("CarLightDistance="), CarMetres))
	{
		LightDistance = CarMetres < 0.f ? -1.f : CarMetres * 100.f;
	}
	if (FParse::Value(FCommandLine::Get(), TEXT("CarRenderStatic="), CarMetres))
	{
		StaticRenderDistance = CarMetres < 0.f ? -1.f : CarMetres * 100.f;
	}
	FParse::Value(FCommandLine::Get(), TEXT("CarNearLOD="), NearLOD);
	int32 CarShadowsSwitch = bCarShadows ? 1 : 0;
	FParse::Value(FCommandLine::Get(), TEXT("CarShadows="), CarShadowsSwitch);
	bCarShadows = CarShadowsSwitch != 0;
	GTP_TRACE(LogGTPTraffic, TEXT("traffic: draw levers driver %.0f m, lights %.0f m, static %.0f m, near LOD %d, shadows %s (negative = off)"),
		DriverDrawDistance / 100.f, LightDistance / 100.f, StaticRenderDistance / 100.f, NearLOD, bCarShadows ? TEXT("on") : TEXT("off"));
	GTP_TRACE(LogGTPTraffic, TEXT("traffic: full detail under %.0f m, LOD %d beyond"), DetailDistance / 100.f, FarLOD);
	GTP_TRACE(LogGTPTraffic, TEXT("traffic: ghost mode %s (past %.0f m, awake inside %.0f m)"),
		bVehicleGhost ? TEXT("on") : TEXT("off"), GhostDistance / 100.f, GhostWakeDistance / 100.f);
	GTP_TRACE(LogGTPTraffic, TEXT("traffic: vehicle LOD tiers %s"), bVehicleLod ? TEXT("on") : TEXT("off"));

	for (const FSoftClassPath& Path : VehicleClasses)
	{
		if (UClass* Class = Path.TryLoadClass<AGTPVehicle>())
		{
			LoadedVehicleClasses.Add(Class);
		}
	}
	KeepDrawnClasses();
	if (LoadedVehicleClasses.Num() == 0)
	{
		// Same car as -TestVehicle, read from the game mode's config.
		FString TestCar;
		GConfig->GetString(TEXT("/Script/GranTheftPraline.GTPGameMode"), TEXT("TestVehicleClass"), TestCar, GGameIni);
		if (UClass* Class = FSoftClassPath(TestCar).TryLoadClass<AGTPVehicle>())
		{
			LoadedVehicleClasses.Add(Class);
		}
	}
	LoadedDriverClass = DriverClass.TryLoadClass<ACharacter>();
	int32 LiteClassSwitch = 0;
	FParse::Value(FCommandLine::Get(), TEXT("LiteDriverClass="), LiteClassSwitch);
	if (LiteClassSwitch != 0)
	{
		// Camera-less occupant (no camera host created at spawn), for traffic and far puppets.
		LoadedDriverClass = AGTPLiteDriver::StaticClass();
	}
	if (!LoadedDriverClass)
	{
		AGameModeBase* Mode = GetWorld()->GetAuthGameMode();
		UClass* PawnClass = Mode ? Mode->GetDefaultPawnClassForController(nullptr) : nullptr;
		LoadedDriverClass = PawnClass && PawnClass->IsChildOf(ACharacter::StaticClass()) ? PawnClass : nullptr;
	}
	GTP_TRACE(LogGTPTraffic, TEXT("traffic: %d cars wanted, %d car classes, driver %s"), WantedCars, LoadedVehicleClasses.Num(),
		LoadedDriverClass ? *LoadedDriverClass->GetName() : TEXT("none"));
	// Far traffic last: its puppet cars need the car and driver classes loaded above.
	if (FarCars > 0)
	{
		FActorSpawnParameters FarParams;
		FarParams.Owner = this;
		FarTraffic = GetWorld()->SpawnActor<AGTPFarTraffic>(AGTPFarTraffic::StaticClass(), FTransform::Identity, FarParams);
		if (FarTraffic)
		{
			FarTraffic->Build(this, FarCars);
		}
	}
	// Let the player and the level settle before the first car.
	NextSpawnTime = GetWorld()->GetTimeSeconds() + 2.f;
}

bool AGTPTrafficNetwork::IsSeenByPlayer(const FVector& Location) const
{
	const APlayerController* PC = GetWorld()->GetFirstPlayerController();
	if (!PC || !PC->PlayerCameraManager)
	{
		return false;
	}
	const FVector Eye = PC->PlayerCameraManager->GetCameraLocation();
	const FVector View = PC->PlayerCameraManager->GetCameraRotation().Vector();
	const FVector To = Location - Eye;
	// In the view cone and not hidden behind a building.
	if (FVector::DotProduct(To.GetSafeNormal(), View) < FMath::Cos(FMath::DegreesToRadians(60.f)))
	{
		return false;
	}
	FHitResult Hit;
	FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPTrafficSight), false, PC->GetPawn());
	return !GetWorld()->LineTraceSingleByChannel(Hit, Eye, Location + FVector(0.f, 0.f, 150.f), ECC_Visibility, Params);
}

void AGTPTrafficNetwork::KeepDrawnClasses()
{
	if (bDrawnClassesKept || LoadedVehicleClasses.Num() == 0)
	{
		return;
	}
	bDrawnClassesKept = true;
	TArray<TSubclassOf<AGTPVehicle>> Drawn;
	for (const TSubclassOf<AGTPVehicle>& Class : LoadedVehicleClasses)
	{
		FString Why;
		const bool bClassDrawn = AGTPVehicle::IsClassDrawn(Class.Get(), Why);
		GTP_TRACE(LogGTPTraffic, TEXT("traffic: car class %s %s: %s"), *GetNameSafe(Class.Get()),
			bClassDrawn ? TEXT("drawn, in the traffic") : TEXT("NOT DRAWN, left out of the traffic and the parked cars"), *Why);
		if (bClassDrawn)
		{
			Drawn.Add(Class);
		}
	}
	if (Drawn.Num() == 0)
	{
		GTP_TRACE(LogGTPTraffic, TEXT("traffic: no car class is drawn: all %d kept"), LoadedVehicleClasses.Num());
		return;
	}
	GTP_TRACE(LogGTPTraffic, TEXT("traffic: %d car class(es) drawn of %d"), Drawn.Num(), LoadedVehicleClasses.Num());
	LoadedVehicleClasses = MoveTemp(Drawn);
}

void AGTPTrafficNetwork::GetParkedBody(TSubclassOf<AGTPVehicle> Class, float& OutFront, float& OutBack, float& OutHalfWidth)
{
	ParkedBody(Class, OutFront, OutBack, OutHalfWidth);
}

AGTPVehicle* AGTPTrafficNetwork::SpawnParkedVehicle(FName Tag, const FVector& Near, float RadiusCm, TSubclassOf<AGTPVehicle> Class, bool bQuietMiss, bool bBesideFlight)
{
	if (!Class)
	{
		if (LoadedVehicleClasses.Num() == 0)
		{
			for (const FSoftClassPath& Path : VehicleClasses)
			{
				if (UClass* Loaded = Path.TryLoadClass<AGTPVehicle>())
				{
					LoadedVehicleClasses.Add(Loaded);
				}
			}
			KeepDrawnClasses();
		}
		if (LoadedVehicleClasses.Num() == 0)
		{
			GTP_TRACE(LogGTPTraffic, TEXT("traffic: no car class for a parked mission car"));
			return nullptr;
		}
		Class = LoadedVehicleClasses[Random.RandRange(0, LoadedVehicleClasses.Num() - 1)];
	}
	std::vector<std::vector<GTPKerb::FPoint2>> Polylines;
	Polylines.reserve(Lanes.Num());
	for (const FGTPTrafficLane& Lane : Lanes)
	{
		std::vector<GTPKerb::FPoint2>& Line = Polylines.emplace_back();
		Line.reserve(Lane.Points.Num());
		for (const FVector& Point : Lane.Points)
		{
			Line.push_back({static_cast<float>(Point.X), static_cast<float>(Point.Y)});
		}
	}
	const std::vector<GTPKerb::FSegmentRef> Segments = GTPKerb::SegmentsNear(Polylines,
		{static_cast<float>(Near.X), static_cast<float>(Near.Y)}, FMath::Max(RadiusCm, 100.f));
	// Every lane segment a spot could stand on: a spot is ParkOffset from the middle of a segment of Segments, and lane
	// points are 4 m apart, so 10 m more than the request's radius holds them all.
	const std::vector<GTPKerb::FSegmentRef> Nearby = GTPKerb::SegmentsNear(Polylines,
		{static_cast<float>(Near.X), static_cast<float>(Near.Y)}, FMath::Max(RadiusCm, 100.f) + FMath::Max(ParkOffset, 0.f) + 1000.f);
	// The lines of the map's flight circuit (cm): a flight does not drive the middle of its lanes, and its line runs up to
	// 6.6 m beside them (GTPFlightCircuit.h, tools/city/line_room.py).
	std::vector<std::vector<GTPKerb::FPoint2>> FlightLines;
	if (ParkFlightClearance > 0.f && FlightCircuit.IsValid())
	{
		for (const std::vector<std::vector<GTPFlightCircuit::FLinePoint>>* Lines : {&FlightCircuit.Lines, &FlightCircuit.ApproachLines})
		{
			for (const std::vector<GTPFlightCircuit::FLinePoint>& From : *Lines)
			{
				std::vector<GTPKerb::FPoint2>& Line = FlightLines.emplace_back();
				Line.reserve(From.size());
				for (const GTPFlightCircuit::FLinePoint& Point : From)
				{
					Line.push_back({Point.X * 100.f, Point.Y * 100.f});
				}
			}
		}
	}
	const std::vector<GTPKerb::FSegmentRef> FlightNearby = GTPKerb::SegmentsNear(FlightLines,
		{static_cast<float>(Near.X), static_cast<float>(Near.Y)}, FMath::Max(RadiusCm, 100.f) + FMath::Max(ParkOffset, 0.f) + ParkFlightClearance + 1000.f);
	int32 OnLane = 0;
	int32 OnFurniture = 0;
	int32 NearEnd = 0;
	int32 BodyOnLane = 0;
	int32 OnFlightLine = 0;
	float BodyFront = 230.f;
	float BodyBack = 230.f;
	float BodyHalfWidth = 95.f;
	ParkedBody(Class, BodyFront, BodyBack, BodyHalfWidth);
	// The cars already standing near the spots, and a ground search that goes through every car: a roof is not the ground.
	int32 OnCar = 0;
	FCollisionQueryParams GroundParams(SCENE_QUERY_STAT(GTPParkedGround), false);
	TArray<TPair<GTPKerb::FBody, double>> StandingCars;
	const double StandingReach = FMath::Max(RadiusCm, 100.f) + FMath::Max(ParkOffset, 0.f) + 1500.0;
	for (const AGTPVehicle* Standing : TActorRange<AGTPVehicle>(GetWorld()))
	{
		GroundParams.AddIgnoredActor(Standing);
		const FVector At = Standing->GetActorLocation();
		if (Standing->IsHidden() || FVector::Dist2D(At, Near) > StandingReach)
		{
			continue;
		}
		GTPKerb::FBody Taken;
		Taken.Spot.Position = {static_cast<float>(At.X), static_cast<float>(At.Y)};
		Taken.Spot.YawDegrees = static_cast<float>(Standing->GetActorRotation().Yaw);
		ParkedBody(Standing->GetClass(), Taken.Front, Taken.Back, Taken.HalfWidth);
		StandingCars.Emplace(Taken, At.Z);
	}
	// Out of sight first; if every spot is seen, a seen one rather than nothing. Passes 2 and 3, only for a request that
	// must be met (bQuietMiss false): the same with the spots near a lane's end, on a bend or with the body over a lane.
	const int32 Passes = bQuietMiss ? 2 : 4;
	// The car of the time trial once stood in the street west of place Bellecour that ends at the edge of the map, nose to
	// the end (25 December): 150 s against the walls there before the clock was up. -MissionCarDeadEnd=1: as before.
	static const bool bDeadEndsToo = []
	{
		int32 Switch = 0;
		FParse::Value(FCommandLine::Get(), TEXT("MissionCarDeadEnd="), Switch);
		return Switch != 0;
	}();
	const bool bToDriveOff = !bDeadEndsToo && Tag != FName(TEXT("GTPStreetParked"));
	int32 OnDeadEnd = 0;
	for (int32 Pass = 0; Pass < Passes; ++Pass)
	{
		const bool bUnseenOnly = Pass % 2 == 0;
		const bool bClearSpotsOnly = Pass < 2;
		int32 Tried = 0;
		for (const GTPKerb::FSegmentRef& Ref : Segments)
		{
			if (bClearSpotsOnly && bToDriveOff && !Lanes[Ref.Lane].bNeverEnds)
			{
				OnDeadEnd += Pass == 0 ? 1 : 0;
				continue;
			}
			if (++Tried > 64)
			{
				break;
			}
			const FVector& A = Lanes[Ref.Lane].Points[Ref.Point];
			const FVector& B = Lanes[Ref.Lane].Points[Ref.Point + 1];
			GTPKerb::FSpot Spot;
			if (!GTPKerb::SpotBeside({static_cast<float>(A.X), static_cast<float>(A.Y)}, {static_cast<float>(B.X), static_cast<float>(B.Y)}, ParkOffset, Spot))
			{
				continue;
			}
			// Never on a lane: beside one lane, the spot can be on the next one (gate 59, a parked car in the chase's way).
			if (!GTPKerb::IsClearOfLanes(Polylines, Nearby, Spot.Position, ParkLaneClearance))
			{
				OnLane += Pass == 0 ? 1 : 0;
				continue;
			}
			if (bClearSpotsOnly)
			{
				// Out of the way of traffic where it cuts corners (gate 62: queues behind parked cars at lane ends and bends,
				// and behind a Clio whose bonnet stood over another lane).
				const GTPKerb::FLaneAround Around = GTPKerb::LaneAroundSpot(Polylines[Ref.Lane], Ref.Point, ParkEndMargin);
				if (Around.FromStart < ParkEndMargin || Around.ToEnd < ParkEndMargin || Around.TowardKerb > ParkBendAllowance)
				{
					NearEnd += Pass == 0 ? 1 : 0;
					continue;
				}
				if (!GTPKerb::IsBodyClearOfLanes(Polylines, Nearby, Spot, BodyFront, BodyBack, BodyHalfWidth, ParkBodyClearance, Ref.Lane))
				{
					BodyOnLane += Pass == 0 ? 1 : 0;
					continue;
				}
				// Nor beside the line of the filmed flight: two half widths, and what the flight strays from its line
				// (gate 91: stopped 1.6 m to the right of it in the rue Bellecordiere, behind a row of parked cars 2.4 m from it;
				// at 62 s, pushed into the first one, arrested at 70 s).
				if (!bBesideFlight && !GTPKerb::IsClearOfLanes(FlightLines, FlightNearby, Spot.Position, ParkFlightClearance))
				{
					OnFlightLine += Pass == 0 ? 1 : 0;
					continue;
				}
			}
			FVector Location(Spot.Position.X, Spot.Position.Y, (A.Z + B.Z) * 0.5);
			if (bUnseenOnly && IsSeenByPlayer(Location))
			{
				continue;
			}
			FHitResult Ground;
			if (!GetWorld()->LineTraceSingleByChannel(Ground, Location + FVector(0.f, 0.f, 500.f), Location - FVector(0.f, 0.f, 2000.f), ECC_Visibility, GroundParams))
			{
				continue;
			}
			// The first thing under the trace can be street furniture: never a car on a bus shelter roof. The road at
			// the lane beside gives the height a kerb spot can have (something over the lane would only let a spot by).
			FHitResult Road;
			const FVector LaneMiddle = (A + B) * 0.5;
			const bool bRoad = GetWorld()->LineTraceSingleByChannel(Road, LaneMiddle + FVector(0.f, 0.f, 500.f), LaneMiddle - FVector(0.f, 0.f, 2000.f), ECC_Visibility, GroundParams);
			if (bRoad)
			{
				KeepOnRoad(Ref.Lane, Road, TEXT("a parked car"));
			}
			if (bRoad && Ground.ImpactPoint.Z - Road.ImpactPoint.Z > ParkKerbRise)
			{
				OnFurniture += Pass == 0 ? 1 : 0;
				continue;
			}
			// Never where a car stands. One on another level (a bridge, a car park) is not in the way.
			GTPKerb::FBody Wanted;
			Wanted.Spot = Spot;
			Wanted.Front = BodyFront;
			Wanted.Back = BodyBack;
			Wanted.HalfWidth = BodyHalfWidth;
			const double GroundZ = Ground.ImpactPoint.Z;
			if (StandingCars.ContainsByPredicate([this, &Wanted, GroundZ](const TPair<GTPKerb::FBody, double>& Taken)
				{
					return FMath::Abs(Taken.Value - GroundZ) < 350.0 && GTPKerb::AreBodiesTooClose(Wanted, Taken.Key, ParkCarGap);
				}))
			{
				OnCar += Pass == 0 ? 1 : 0;
				continue;
			}
			const float Clearance = ParkedClearance(Class);
			Location.Z = Ground.ImpactPoint.Z + Clearance;
			FActorSpawnParameters SpawnParams;
			SpawnParams.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::DontSpawnIfColliding;
			AGTPVehicle* Car = GetWorld()->SpawnActor<AGTPVehicle>(Class, FTransform(FRotator(0.f, Spot.YawDegrees, 0.f), Location), SpawnParams);
			if (!Car)
			{
				continue;
			}
			PaintCar(Car);
			if (!Tag.IsNone())
			{
				Car->Tags.AddUnique(Tag);
			}
			GTP_TRACE(LogGTPTraffic, TEXT("traffic: parked %s (%s) on lane %d at %s, %.0f m from the request, pivot %.0f cm above the ground (the mesh's lowest point at 40 cm), %d spot(s) on another lane left out, %d on street furniture, %d near a lane end or bend, %d with the body over a lane, %d beside the flight's line, %d where a car stands, %d in a street that ends%s"),
				*Car->GetName(), *Tag.ToString(), Ref.Lane, *Location.ToCompactString(), Ref.Distance / 100.f, Clearance, OnLane, OnFurniture,
				NearEnd, BodyOnLane, OnFlightLine, OnCar, OnDeadEnd, bClearSpotsOnly ? TEXT("") : TEXT(" (no clear spot: one in the way of traffic)"));
			return Car;
		}
	}
	if (!bQuietMiss)
	{
		GTP_TRACE(LogGTPTraffic, TEXT("traffic: no free spot for a parked car (%s) within %.0f m of %s (%d spot(s) on another lane left out, %d on street furniture, %d near a lane end or bend, %d with the body over a lane, %d beside the flight's line, %d where a car stands, %d in a street that ends)"),
			*Tag.ToString(), RadiusCm / 100.f, *Near.ToCompactString(), OnLane, OnFurniture, NearEnd, BodyOnLane, OnFlightLine, OnCar, OnDeadEnd);
	}
	return nullptr;
}

bool AGTPTrafficNetwork::FindSpawnPoint(int32& OutLane, int32& OutPoint, FTransform& OutTransform) const
{
	const APawn* Player = UGameplayStatics::GetPlayerPawn(this, 0);
	const FVector PlayerLocation = Player ? Player->GetActorLocation() : FVector::ZeroVector;
	// More tries when many cars are wanted: most lanes of the city are out of range.
	const int32 MaxTries = WantedCars > 12 ? 120 : 40;
	// Only lanes that reach the spawn ring: on the quarter's 1 000 lanes most are out of range.
	TArray<int32> Candidates;
	if (Player)
	{
		LanesInRing(PlayerLocation, MinSpawnDistance, MaxCarDistance, Candidates);
		if (Candidates.Num() == 0)
		{
			return false;
		}
	}
	// The police cars: no traffic car is put on the road within PoliceSpawnRoom of one (gate 103).
	TArray<FVector, TInlineAllocator<16>> PoliceCars;
	if (PoliceSpawnRoom > 0.f)
	{
		for (TActorIterator<AGTPVehicle> It(GetWorld()); It; ++It)
		{
			if (!It->IsHidden() && It->ActorHasTag(GTPPolice::PoliceTag))
			{
				PoliceCars.Add(It->GetActorLocation());
			}
		}
	}
	// How many cars each lane has: none more on a way that is full (GTPTrafficRoom.h).
	TArray<int32> CarsOnLanes;
	if (bKeepRoom)
	{
		CountCarsOnLanes(CarsOnLanes);
	}
	for (int32 Try = 0; Try < MaxTries; ++Try)
	{
		const int32 Lane = Player ? Candidates[Random.RandRange(0, Candidates.Num() - 1)] : Random.RandRange(0, Lanes.Num() - 1);
		const TArray<FVector>& Points = Lanes[Lane].Points;
		if (Points.Num() < 4 || Lanes[Lane].Next.Num() == 0)
		{
			continue;
		}
		const int32 Point = Random.RandRange(1, Points.Num() - 3);
		FVector Location = Points[Point];
		const double Distance = FVector::Dist2D(Location, PlayerLocation);
		if (Player && (Distance < MinSpawnDistance || Distance > MaxCarDistance))
		{
			continue;
		}
		// Not behind a queue that does not move (GTPTrafficHeld.h).
		if (IsLaneShut(Lane))
		{
			++PlacesLeftOnShutLanes;
			continue;
		}
		if (IsLaneFull(Lane, CarsOnLanes))
		{
			++PlacesLeftOnFullLanes;
			continue;
		}
		// Onto the ground.
		FHitResult Ground;
		FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPTrafficGround), false);
		if (!GetWorld()->LineTraceSingleByChannel(Ground, Location + FVector(0.f, 0.f, 500.f), Location - FVector(0.f, 0.f, 2000.f), ECC_Visibility, Params))
		{
			continue;
		}
		KeepOnRoad(Lane, Ground, TEXT("a new car"));
		Location.Z = Ground.ImpactPoint.Z + 40.f;
		// Free room around it, and out of sight.
		bool bFree = true;
		for (const AGTPVehicle* Car : Cars)
		{
			if (Car && FVector::Dist(Car->GetActorLocation(), Location) < 1500.f)
			{
				bFree = false;
				break;
			}
		}
		for (const FVector& PoliceCar : PoliceCars)
		{
			if (bFree && FVector::Dist(PoliceCar, Location) < PoliceSpawnRoom)
			{
				bFree = false;
				++PlacesLeftToPolice;
				const double TimeNow = GetWorld()->GetTimeSeconds();
				if (TimeNow >= NextPoliceRoomTraceTime)
				{
					NextPoliceRoomTraceTime = TimeNow + 10.0;
					GTP_TRACE(LogGTPTraffic, TEXT("traffic: no car put on lane %d at %s, a police car is %.0f m from that place (%d place(s) left to the police so far)"), Lane,
						*Location.ToCompactString(), FVector::Dist(PoliceCar, Location) * 0.01, PlacesLeftToPolice);
				}
			}
		}
		if (!bFree || IsSeenByPlayer(Location))
		{
			continue;
		}
		const FVector Direction = (Points[Point + 1] - Points[Point]).GetSafeNormal2D();
		OutLane = Lane;
		OutPoint = Point;
		OutTransform = FTransform(Direction.Rotation(), Location);
		return true;
	}
	return false;
}

void AGTPTrafficNetwork::PaintCar(AGTPVehicle* Car)
{
	if (TrafficPaintMode == 0 || !Car)
	{
		return;
	}
	const int32 Picked = GTPCarPaint::Draw(PaintRandom.FRand(), LastPaint);
	const float LookUp = PaintRandom.FRand();
	if (Picked < 0)
	{
		return;
	}
	const GTPCarPaint::FPaint& Paint = GTPCarPaint::Paints[Picked];
	const int32 Slots = Car->SetPaint(FLinearColor(Paint.R, Paint.G, Paint.B), TrafficPaintMode, LookUp);
	CarsPainted += Slots > 0 ? 1 : 0;
	CarsWithNoPaintSlot += Slots > 0 ? 0 : 1;
	LastPaint = Slots > 0 ? Picked : LastPaint;
	// The first cars, then one in twenty: what a gate reads to know the paint was found on the car.
	const int32 Made = CarsPainted + CarsWithNoPaintSlot;
	if (Made <= 12 || Made % 20 == 0)
	{
		GTP_TRACE(LogGTPTraffic, TEXT("traffic: %s %s (%d slot(s) veh_carPaint%s; %d car(s) painted so far, %d with no such slot)"), *Car->GetName(),
			Slots > 0 ? *FString::Printf(TEXT("painted %s"), ANSI_TO_TCHAR(Paint.Name)) : TEXT("left as it is"), Slots,
			TrafficPaintMode == 2 ? *FString::Printf(TEXT(", look-up %.2f in place of the colour"), LookUp) : TEXT(""), CarsPainted, CarsWithNoPaintSlot);
	}
}

AGTPVehicle* AGTPTrafficNetwork::CreateCar(const FTransform& Transform, ESpawnActorCollisionHandlingMethod Collision)
{
	if (LoadedVehicleClasses.Num() == 0)
	{
		return nullptr;
	}
	FActorSpawnParameters Params;
	Params.SpawnCollisionHandlingOverride = Collision;
	TSubclassOf<AGTPVehicle> Class = LoadedVehicleClasses[Random.RandRange(0, LoadedVehicleClasses.Num() - 1)];
	AGTPVehicle* Car = GetWorld()->SpawnActor<AGTPVehicle>(Class, Transform, Params);
	if (!Car)
	{
		return nullptr;
	}
	Car->NotePlaced(TEXT("spawn"));
	PaintCar(Car);
	if (LoadedDriverClass)
	{
		FActorSpawnParameters DriverParams;
		DriverParams.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn;
		if (ACharacter* Driver = GetWorld()->SpawnActor<ACharacter>(LoadedDriverClass, Transform, DriverParams))
		{
			// An AI controller lets the driver run away once pulled out.
			Driver->AIControllerClass = AAIController::StaticClass();
			Driver->SpawnDefaultController();
			Car->SeatOccupant(Driver);
			MakeCheap(Car, Driver);
		}
	}
	if (!Car->HasAIDriver())
	{
		Car->Destroy();
		return nullptr;
	}
	UGTPAIDriverComponent* AIDriver = NewObject<UGTPAIDriverComponent>(Car, TEXT("AIDriver"));
	// Known from the start, even before Start: a far traffic puppet is made here and first driven through PlaceGhost,
	// which did nothing without it. Until candidate 63 every puppet handed over stood still where it was, counted as a
	// driven ghost stopped for nothing (gate 60's default pass: 0 of 22 driven cars moving at 102 s).
	AIDriver->SetNetwork(this);
	AIDrivers.Add(AIDriver);
	AIDriver->RegisterComponent();
	return Car;
}

bool AGTPTrafficNetwork::SpawnCar()
{
	if (LoadedVehicleClasses.Num() == 0 || Lanes.Num() == 0)
	{
		return false;
	}
	int32 Lane = 0, Point = 0;
	FTransform Transform;
	if (!FindSpawnPoint(Lane, Point, Transform))
	{
		return false;
	}
	if (AGTPVehicle* Reused = bTrafficPool ? TakeFromPool(Transform) : nullptr)
	{
		if (UGTPAIDriverComponent* ReusedDriver = Reused->FindComponentByClass<UGTPAIDriverComponent>())
		{
			// Back on the road the way a far puppet wakes: kinematic ghost, plain teleport, and
			// the ghost switch of the next ticks turns the Chaos vehicle back on near the player.
			// Physics used to come back in the very frame of a ResetPhysics teleport, and a car
			// spawned beyond the ghost distance went kinematic again the next frame: the Mac
			// crashes (8 of 8) are all in the Chaos suspension graph (CreateGraphEdge).
			const FVector Ground = Transform.GetLocation() - FVector(0.f, 0.f, 40.f);
			// Rolling, as the traffic around it (out of sight, at least MinSpawnDistance away): from a standstill a
			// car counted as standing for its first second, and a refill after a jump stood all at once.
			const float RollMs = FMath::Min(Lanes.IsValidIndex(Lane) ? Lanes[Lane].SpeedKmh : 30.f, 30.f) / 3.6f;
			if (!ReusedDriver->PlaceGhost(Lane, Point, Ground, static_cast<float>(Transform.Rotator().Yaw), RollMs))
			{
				// Not moved. Its collision back on where it was put away, it would stand there, kinematic, in whatever came
				// by since: until candidate 63 the frozen puppets did, and the chase script puts away the car in front of
				// the player's van (the probable cause of the van thrown over the roofs in gate 61's video). Taken away.
				if (ACharacter* Seated = Reused->GetDriver())
				{
					if (AController* Brain = Seated->GetController())
					{
						Brain->Destroy();
					}
					Seated->Destroy();
				}
				Reused->Destroy();
				return false;
			}
			Reused->SetActorEnableCollision(true);
			if (!AIDrivers.Contains(ReusedDriver))
			{
				AIDrivers.Add(ReusedDriver);
			}
			Cars.AddUnique(Reused);
			++ReusedFromPool;
			GTP_TRACE(LogGTPTraffic, TEXT("traffic: %s reused on lane %d"), *Reused->GetName(), Lane);
			return true;
		}
		Reused->Destroy();
	}
	else if (bTrafficPool && Pool.Num() > 0)
	{
		// Pooled cars are cooling down: wait for them rather than spawn a new car (a spawn hitch).
		return false;
	}
	AGTPVehicle* Car = CreateCar(Transform, ESpawnActorCollisionHandlingMethod::DontSpawnIfColliding);
	UGTPAIDriverComponent* AIDriver = Car ? Car->FindComponentByClass<UGTPAIDriverComponent>() : nullptr;
	if (!AIDriver)
	{
		return false;
	}
	AIDriver->Start(this, Lane, Point);
	Cars.Add(Car);
	GTP_TRACE(LogGTPTraffic, TEXT("traffic: %s on lane %d at %s"), *Car->GetName(), Lane, *Transform.GetLocation().ToCompactString());
	return true;
}

bool AGTPTrafficNetwork::PutAway(AGTPVehicle* Car)
{
	UGTPAIDriverComponent* AIDriver = Car->FindComponentByClass<UGTPAIDriverComponent>();
	if (!AIDriver || !Car->HasAIDriver() || Car->IsWrecked())
	{
		return false;
	}
	AIDriver->ReleaseJunctions();
	// Physics and the Chaos vehicle off (the ghost switch does both), no decisions, not drawn, no collision.
	AIDriver->SetGhost(true);
	// The pool's cooldown counts from when its physics went off: a ghost for a while (a far car) has cooled down
	// already, a car with physics until now (off just above) waits PoolCooldown.
	const double PhysicsOffSince = AIDriver->GetGhostSince();
	AIDriver->SetComponentTickEnabled(false);
	Car->SetActorHiddenInGame(true);
	Car->SetActorEnableCollision(false);
	if (ACharacter* Driver = Car->GetDriver())
	{
		Driver->SetActorHiddenInGame(true);
	}
	if (!Pool.Contains(Car))
	{
		Pool.Add(Car);
		PoolSince.Add(PhysicsOffSince);
	}
	return true;
}

AGTPVehicle* AGTPTrafficNetwork::TakeFromPool(const FTransform& Transform)
{
	PoolSince.SetNum(Pool.Num());
	const double Now = GetWorld()->GetTimeSeconds();
	while (Pool.Num() > 0)
	{
		// Oldest first, and only once it has cooled down (PoolSince: its physics off since): never a car whose
		// physics went off a moment ago. A far car pooled as a ghost of long standing goes before one pooled with
		// its physics on.
		int32 Pick = INDEX_NONE;
		for (int32 Index = 0; Index < Pool.Num() && Pick == INDEX_NONE; ++Index)
		{
			Pick = !IsValid(Pool[Index]) || Now - PoolSince[Index] >= PoolCooldown ? Index : INDEX_NONE;
		}
		if (Pick == INDEX_NONE)
		{
			return nullptr;
		}
		AGTPVehicle* Car = Pool[Pick];
		Pool.RemoveAt(Pick);
		PoolSince.RemoveAt(Pick);
		if (!IsValid(Car))
		{
			continue;
		}
		// Only a car that is still whole goes back on the road: its driver seated and alive,
		// its AI driver there, not wrecked, not taken back meanwhile (far traffic, police).
		ACharacter* Seated = Car->GetDriver();
		if (!IsValid(Seated) || !Car->HasAIDriver() || Car->IsWrecked() || Cars.Contains(Car)
			|| !IsValid(Car->FindComponentByClass<UGTPAIDriverComponent>()))
		{
			GTP_TRACE(LogGTPTraffic, TEXT("traffic: %s dropped from the pool (driver %s, wrecked %d, already driven %d)"), *Car->GetName(),
				IsValid(Seated) ? TEXT("ok") : TEXT("gone"), Car->IsWrecked() ? 1 : 0, Cars.Contains(Car) ? 1 : 0);
			if (!Cars.Contains(Car))
			{
				// Destroyed, not put back: Recycle would pool it again.
				if (IsValid(Seated))
				{
					if (AController* Brain = Seated->GetController())
					{
						Brain->Destroy();
					}
					Seated->Destroy();
				}
				Car->Destroy();
			}
			continue;
		}
		// The lane spot was checked against the traffic cars only: a police car, a puppet or a
		// parked car may stand there. Teleporting a simulated car into another one gave the
		// solver a deep overlap (Mac crash right after "reused on lane", police on the same lane).
		if (const AActor* Blocker = bPoolSpawnCheck ? FindCarAt(Car, Transform) : nullptr)
		{
			GTP_TRACE(LogGTPTraffic, TEXT("traffic: %s reuse blocked by %s"), *Car->GetName(), *Blocker->GetName());
			Pool.Insert(Car, 0);
			PoolSince.Insert(Now - PoolCooldown, 0);
			return nullptr;
		}
		// Placed by the caller as a ghost (PlaceGhost), collision on once it is there.
		Car->ShowPutAwayCar();
		return Car;
	}
	return nullptr;
}

void AGTPTrafficNetwork::UpdateReactDemo()
{
	// -TrafficReactDemo=S: every S seconds a driving car 10 to 25 m in front of the camera
	// is aimed at, rammed or shot near, in turn, so a video shows every reaction.
	const double Now = GetWorld()->GetTimeSeconds();
	if (ReactDemoInterval <= 0.f || !bTrafficReact || Now < NextReactDemoTime)
	{
		return;
	}
	NextReactDemoTime = Now + ReactDemoInterval;
	const APlayerController* Viewer = GetWorld()->GetFirstPlayerController();
	if (!Viewer || !Viewer->PlayerCameraManager)
	{
		return;
	}
	const FVector View = Viewer->PlayerCameraManager->GetCameraLocation();
	const FVector Look = Viewer->PlayerCameraManager->GetCameraRotation().Vector();
	// The car to film: driving (over 8 km/h), 10 to 25 m away, in front of the camera.
	// Each miss adds to the score as metres: out of view +40, slow +30, too near +20.
	// A car that is not ideal is used only after a few 2 s waits for a better one.
	UGTPAIDriverComponent* Best = nullptr;
	float BestScore = TNumericLimits<float>::Max();
	float BestDistance = 0.f;
	bool bBestIdeal = false;
	int32 Candidates = 0;
	for (AGTPVehicle* Car : Cars)
	{
		UGTPAIDriverComponent* Driver = IsValid(Car) ? Car->FindComponentByClass<UGTPAIDriverComponent>() : nullptr;
		if (!Driver || Driver->IsGhost() || !Car->HasAIDriver() || Car->IsWrecked() || Driver->GetReactState() != GTPTrafficReact::EState::Cruise)
		{
			continue;
		}
		const FVector To = Car->GetActorLocation() - View;
		const float Distance = static_cast<float>(To.Size());
		if (Distance < 600.f || Distance > 9000.f)
		{
			continue;
		}
		++Candidates;
		const bool bInView = FVector::DotProduct(To.GetSafeNormal(), Look) > 0.7f;
		// Driving forward: a car backing out is no car to film.
		const bool bMoving = Car->GetSpeedKmh() > 8.f;
		const bool bNear = Distance >= 1000.f && Distance <= 2500.f;
		const float Score = Distance / 100.f + (bInView ? 0.f : 40.f) + (bMoving ? 0.f : 30.f) + (Distance < 1000.f ? 20.f : 0.f);
		if (Score < BestScore)
		{
			Best = Driver;
			BestScore = Score;
			BestDistance = Distance;
			bBestIdeal = bInView && bMoving && bNear;
		}
	}
	if (!Best)
	{
		GTP_TRACE(LogGTPTraffic, TEXT("traffic react demo: no car within 90 m (%d driven in all)"), Cars.Num());
		NextReactDemoTime = Now + 2.0;
		return;
	}
	if (!bBestIdeal && ReactDemoWaits < 2)
	{
		++ReactDemoWaits;
		NextReactDemoTime = Now + 2.0;
		return;
	}
	if (!bBestIdeal && !bReactDemoMoved && MovePlayerAhead(Best))
	{
		// The player now stands on the kerb ahead of that car, facing it: the next
		// pass, a second later, finds it coming into view 15 to 25 m away.
		bReactDemoMoved = true;
		NextReactDemoTime = Now + 1.0;
		return;
	}
	ReactDemoWaits = 0;
	bReactDemoMoved = false;
	static const TCHAR* Events[] = {TEXT("aim"), TEXT("ram"), TEXT("shot")};
	const int32 Event = ReactDemoStep++ % 3;
	Best->InjectReaction(Event == 0, Event == 2, Event == 1);
	GTP_TRACE(LogGTPTraffic, TEXT("traffic react demo: %s on %s at %.0f m, %.0f km/h, %s (%d candidates)"), Events[Event], *GetNameSafe(Best->GetOwner()),
		BestDistance / 100.f, Cast<AGTPVehicle>(Best->GetOwner()) ? Cast<AGTPVehicle>(Best->GetOwner())->GetSpeedKmh() : 0.f, bBestIdeal ? TEXT("in view") : TEXT("best found"), Candidates);
}

bool AGTPTrafficNetwork::MovePlayerAhead(const UGTPAIDriverComponent* Driver)
{
	// -TrafficReactDemo only: no driving car near the camera, so the player on foot goes
	// to the kerb 25 m ahead of one, 4 m to its right, and looks at it.
	const AGTPVehicle* Car = Driver ? Cast<AGTPVehicle>(Driver->GetOwner()) : nullptr;
	APlayerController* Viewer = GetWorld()->GetFirstPlayerController();
	ACharacter* Player = Viewer ? Cast<ACharacter>(Viewer->GetPawn()) : nullptr;
	if (!Car || !Player)
	{
		return false;
	}
	const FVector Forward = Car->GetActorForwardVector().GetSafeNormal2D();
	const FVector Right = FVector::CrossProduct(FVector::UpVector, Forward);
	const FVector Ahead = Car->GetActorLocation() + Forward * 2500.f;
	FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPReactDemoMove), false, Car);
	Params.AddIgnoredActor(Player);
	for (const float Side : {400.f, 250.f, -400.f})
	{
		const FVector Spot = Ahead + Right * Side;
		FHitResult Hit;
		// Not through a wall from the lane, and ground under the spot.
		if (GetWorld()->LineTraceSingleByChannel(Hit, Ahead + FVector(0.f, 0.f, 100.f), Spot + FVector(0.f, 0.f, 100.f), ECC_Visibility, Params))
		{
			continue;
		}
		if (!GetWorld()->LineTraceSingleByChannel(Hit, Spot + FVector(0.f, 0.f, 500.f), Spot - FVector(0.f, 0.f, 2000.f), ECC_Visibility, Params))
		{
			continue;
		}
		const float HalfHeight = Player->GetSimpleCollisionHalfHeight();
		const FVector Feet = Hit.ImpactPoint + FVector(0.f, 0.f, HalfHeight + 5.f);
		const FRotator Facing = (Car->GetActorLocation() - Feet).GetSafeNormal2D().Rotation();
		if (!Player->TeleportTo(Feet, Facing))
		{
			continue;
		}
		Viewer->SetControlRotation(FRotator(-5.f, Facing.Yaw, 0.f));
		GTP_TRACE(LogGTPTraffic, TEXT("traffic react demo: player moved 25 m ahead of %s (%.0f m to the side)"), *Car->GetName(), Side / 100.f);
		return true;
	}
	return false;
}

const AActor* AGTPTrafficNetwork::FindCarAt(const AGTPVehicle* Car, const FTransform& Transform) const
{
	const UPrimitiveComponent* Body = Cast<UPrimitiveComponent>(Car->GetRootComponent());
	if (!Body)
	{
		return nullptr;
	}
	// The car's own box at the new place, 30 cm wider on each side.
	const FBox Local = Body->CalcBounds(FTransform::Identity).GetBox();
	const FVector Extent = Local.GetExtent() + FVector(30.f);
	const FVector Center = Transform.TransformPosition(Local.GetCenter());
	TArray<FOverlapResult> Overlaps;
	const FCollisionObjectQueryParams Objects(FCollisionObjectQueryParams::InitType::AllDynamicObjects);
	FCollisionQueryParams Query(SCENE_QUERY_STAT(GTPPoolReuse), false, Car);
	if (!GetWorld()->OverlapMultiByObjectType(Overlaps, Center, Transform.GetRotation(), Objects, FCollisionShape::MakeBox(Extent), Query))
	{
		return nullptr;
	}
	for (const FOverlapResult& Overlap : Overlaps)
	{
		const AActor* Other = Overlap.GetActor();
		if (Other && Other != Car && Other->IsA<AGTPVehicle>() && !Other->IsHidden())
		{
			return Other;
		}
	}
	return nullptr;
}

void AGTPTrafficNetwork::SendFarCarsAway(const FVector& Location)
{
	if (FarTraffic)
	{
		FarTraffic->SendAway(Location, 1500.f);
	}
}

bool AGTPTrafficNetwork::FindRoomOnLane(const AGTPVehicle& Car, const FVector& Near, float RadiusCm, FVector& OutGround, float& OutYaw)
{
	UWorld* World = GetWorld();
	struct FPlace
	{
		FVector At;
		FVector Ahead;
		double Away = 0.0;
	};
	TArray<FPlace> Places;
	for (const FGTPTrafficLane& Lane : Lanes)
	{
		// Not on the first and last points: the car would stand in a junction.
		for (int32 Index = 2; Index + 3 < Lane.Points.Num() && Lane.bNeverEnds; ++Index)
		{
			const double Away = FVector::Dist2D(Lane.Points[Index], Near);
			if (Away <= RadiusCm)
			{
				Places.Add({Lane.Points[Index], (Lane.Points[Index + 1] - Lane.Points[Index]).GetSafeNormal2D(), Away});
			}
		}
	}
	Places.Sort([](const FPlace& A, const FPlace& B) { return A.Away < B.Away; });
	int32 OnCar = 0, OnThing = 0, NoGround = 0;
	for (const FPlace& Place : Places)
	{
		// The street, not a roof nor the landscape under it: the town is flat about the player's car.
		const double Level = Car.GetActorLocation().Z;
		const FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPRoomOnLane), false, &Car);
		FHitResult Ground;
		if (!World->LineTraceSingleByObjectType(Ground, FVector(Place.At.X, Place.At.Y, Level + 150.0), FVector(Place.At.X, Place.At.Y, Level - 150.0), FCollisionObjectQueryParams(ECC_WorldStatic), Params))
		{
			++NoGround;
			continue;
		}
		const FRotator Facing = Place.Ahead.Rotation();
		const FTransform At(Facing, Ground.ImpactPoint + FVector(0.0, 0.0, 30.0));
		SendFarCarsAway(At.GetLocation());
		const AActor* Standing = FindCarAt(&Car, At);
		for (int32 Tries = 0; Standing && Tries < 4; ++Tries)
		{
			AGTPVehicle* Other = const_cast<AGTPVehicle*>(Cast<AGTPVehicle>(Standing));
			if (!Other || !Other->HasAIDriver() || !Recycle(Other))
			{
				break;
			}
			Standing = FindCarAt(&Car, At);
		}
		if (Standing)
		{
			++OnCar;
			continue;
		}
		// Its box from 40 cm over the ground: neither the road nor a kerb counts. A little more room for people and loose things.
		const FVector Box(265.0, 115.0, 60.0);
		const FVector Middle = FVector(Ground.ImpactPoint) + FVector(0.0, 0.0, 40.0 + Box.Z);
		FCollisionObjectQueryParams Loose;
		Loose.AddObjectTypesToQuery(ECC_Pawn);
		Loose.AddObjectTypesToQuery(ECC_Vehicle);
		Loose.AddObjectTypesToQuery(ECC_PhysicsBody);
		if (World->OverlapAnyTestByObjectType(Middle, Facing.Quaternion(), FCollisionObjectQueryParams(ECC_WorldStatic), FCollisionShape::MakeBox(Box), Params)
			|| World->OverlapAnyTestByObjectType(Middle, Facing.Quaternion(), Loose, FCollisionShape::MakeBox(Box + FVector(50.0, 50.0, 30.0)), Params))
		{
			++OnThing;
			continue;
		}
		OutGround = Ground.ImpactPoint;
		OutYaw = static_cast<float>(Facing.Yaw);
		return true;
	}
	GTP_TRACE(LogGTPTraffic, TEXT("traffic: no room on a lane within %.0f m of %s: %d places, %d without ground, %d where a car stands, %d where something else does"),
		RadiusCm / 100.f, *Near.ToCompactString(), Places.Num(), NoGround, OnCar, OnThing);
	return false;
}

bool AGTPTrafficNetwork::Recycle(AGTPVehicle* Car)
{
	if (!IsValid(Car))
	{
		return false;
	}
	// One owner for a car. A far traffic puppet is the far traffic's: drawn and moved by it at every tick, without
	// collision. The chase script hands in every car with an AI driver near the player's, puppets too: put in the pool,
	// a puppet came back as a driven car while the far traffic still moved it, and at its next handover it was
	// listed a second time in Cars. Taking it away then removed two entries in one pass of Tick's loop, which ran
	// past the end of the list. Read in the code after gate 81's crash at 152 s, not seen in its log.
	if (FarTraffic && FarTraffic->IsPuppet(Car))
	{
		Cars.Remove(Car);
		if (++PuppetsLeft <= 3)
		{
			GTP_TRACE(LogGTPTraffic, TEXT("traffic: %s is a far traffic puppet, not taken away (%d so far)"), *Car->GetName(), PuppetsLeft);
		}
		return false;
	}
	// Put away already (the chase script looks at every car, hidden ones too): nothing to do, nothing to count.
	if (Pool.Contains(Car))
	{
		return false;
	}
	++RecycledAll;
	Cars.Remove(Car);
	if (bTrafficPool && PutAway(Car))
	{
		return true;
	}
	if (UGTPAIDriverComponent* AIDriver = Car->FindComponentByClass<UGTPAIDriverComponent>())
	{
		AIDriver->ReleaseJunctions();
	}
	if (ACharacter* Driver = Car->GetDriver())
	{
		if (AController* Controller = Driver->GetController())
		{
			Controller->Destroy();
		}
		Driver->Destroy();
	}
	Car->Destroy();
	return true;
}

void AGTPTrafficNetwork::Tick(float DeltaSeconds)
{
	Super::Tick(DeltaSeconds);
	const double TickStart = FPlatformTime::Seconds();
	ON_SCOPE_EXIT
	{
		NetworkTickSeconds += FPlatformTime::Seconds() - TickStart;
	};
	LogBudget();
	const APawn* Player = UGameplayStatics::GetPlayerPawn(this, 0);
	// Moved farther than the traffic reaches since the last tick with a player (respawn, a script's teleport): every
	// car is far now, taken away below, and the road around the player is filled again from the pool at once.
	const FVector PlayerWasAt = PlayerJumpCheckAt;
	const bool bPlayerJumped = Player && !PlayerWasAt.IsZero()
		&& FVector::Dist2D(PlayerWasAt, Player->GetActorLocation()) > MaxCarDistance;
	const int32 RecycledFarBefore = RecycledFar;
	if (bPlayerJumped)
	{
		PoolRefillUntil = GetWorld()->GetTimeSeconds() + PoolCooldown + 1.0;
	}
	if (Player)
	{
		LastPlayerPawn = Player;
		LastPlayerAt = Player->GetActorLocation();
		PlayerJumpCheckAt = LastPlayerAt;
	}
	else if (!LastPlayerAt.IsZero())
	{
		// Once: from here no car is spawned or taken away by its distance to the player.
		const APlayerController* Controller = GetWorld()->GetFirstPlayerController();
		const FString ViewTarget = Controller ? GetNameSafe(Controller->GetViewTarget()) : FString(TEXT("no controller"));
		GTP_TRACE(LogGTPTraffic, TEXT("traffic: no player pawn from t=%.0fs (last %s at %s, %s; view target %s): cars spawn on any lane, none is taken away as far"),
			GetWorld()->GetTimeSeconds(), *GetNameSafe(LastPlayerPawn.Get()), *LastPlayerAt.ToCompactString(),
			LastPlayerPawn.IsValid() ? TEXT("still in the world, not possessed") : TEXT("destroyed"), *ViewTarget);
		LastPlayerAt = FVector::ZeroVector;
	}

	// Forget stolen cars (the player's now); take away stuck or far cars out of sight.
	for (int32 Index = Cars.Num() - 1; Index >= 0; --Index)
	{
		// Gate 81 crashed here at t=152 s (index out of range): one pass of the loop took more than one car out of
		// Cars. Recycle removes every entry of a car, and a far traffic puppet the chase script puts in the pool can be
		// listed twice (see Recycle and AGTPFarTraffic::Wake, which no longer let it happen). Kept as a net: the
		// index walks down until it is in the array again.
		if (!Cars.IsValidIndex(Index))
		{
			if (!bLoggedCarsShrank)
			{
				bLoggedCarsShrank = true;
				GTP_TRACE(LogGTPTraffic, TEXT("traffic: the list of driven cars shrank by more than one in a tick (index %d, %d left), went on"), Index, Cars.Num());
			}
			continue;
		}
		AGTPVehicle* Car = Cars[Index];
		if (!IsValid(Car) || !Car->HasAIDriver())
		{
			if (IsValid(Car))
			{
				if (UGTPAIDriverComponent* Stolen = Car->FindComponentByClass<UGTPAIDriverComponent>())
				{
					Stolen->ReleaseJunctions();
				}
				// The player's car now: full detail again.
				UpdateDetail(Car, 0.f);
				// Or nobody's: its driver ran (UpdateLeftCars tells them apart once he is out).
				if (!LeftCars.ContainsByPredicate([Car](const FLeftCar& Left) { return Left.Car.Get() == Car; }))
				{
					LeftCars.Add({Car, GetWorld()->GetTimeSeconds()});
					++LeftCarsNoted;
				}
			}
			Cars.RemoveAt(Index);
			continue;
		}
		UGTPAIDriverComponent* AIDriver = Car->FindComponentByClass<UGTPAIDriverComponent>();
		// A wreck keeps its physics: no ghost switch on a car lying in a pile-up.
		if (bVehicleGhost && AIDriver && Player && !Car->IsWrecked())
		{
			const float ToPlayer = static_cast<float>(FVector::Dist2D(Car->GetActorLocation(), Player->GetActorLocation()));
			const bool bWantsGhost = GTPGhost::WantsGhost(AIDriver->IsGhost(), ToPlayer, GhostDistance, GhostWakeDistance);
			// A ghost slides through other cars: woken inside one, the solver threw both apart at
			// up to 128 m/s and one ended wrecked against a wall. It wakes once the place is clear.
			const AActor* Inside = AIDriver->IsGhost() && !bWantsGhost && bPoolSpawnCheck ? FindCarAt(Car, Car->GetActorTransform()) : nullptr;
			if (Inside)
			{
				GTP_TRACE(LogGTPTraffic, TEXT("traffic: %s stays a ghost, inside %s"), *Car->GetName(), *Inside->GetName());
			}
			else
			{
				AIDriver->SetGhost(bWantsGhost);
			}
		}
		else if (!bVehicleGhost && AIDriver && AIDriver->IsGhost() && !Car->IsWrecked())
		{
			// A pooled car comes back as a ghost: without the ghost switch, physics on a tick later.
			AIDriver->SetGhost(false);
		}
		const APlayerController* Viewer = GetWorld()->GetFirstPlayerController();
		const FVector View = Viewer && Viewer->PlayerCameraManager ? Viewer->PlayerCameraManager->GetCameraLocation()
			: (Player ? Player->GetActorLocation() : Car->GetActorLocation());
		UpdateDetail(Car, static_cast<float>(FVector::Dist(View, Car->GetActorLocation())));
		const bool bFar = Player && FVector::Dist2D(Car->GetActorLocation(), Player->GetActorLocation()) > MaxCarDistance;
		// Three back-offs that did not free it: taken away like a car stopped too long.
		// In the middle of a crossroads it stops every street: sooner there.
		const bool bInCrossroads = AIDriver && Lanes.IsValidIndex(AIDriver->GetLane()) && Lanes[AIDriver->GetLane()].bInside;
		const float StuckAfter = bInCrossroads && PersonRules.ComesAfter > 0.f ? FMath::Min(StuckSeconds, PersonRules.GoesAfter) : StuckSeconds;
		const bool bStuck = AIDriver && (AIDriver->IsAtDeadEnd() || AIDriver->GetStoppedTime() > StuckAfter || AIDriver->GetWedgeCount() >= 3);
		// Overturned (a ghost is always drawn upright): out of sight it goes at once; in sight the car puts itself back
		// on its wheels after a moment (AGTPVehicle::PutBackOnWheels).
		const bool bOverturned = AIDriver && !AIDriver->IsGhost() && Car->GetActorUpVector().Z < 0.7071;
		// At the end of a dead-end lane, far enough: taken away even looked at. The queue behind it reached the crossroads.
		const bool bEndedFar = bUndoJams && Player && AIDriver && AIDriver->IsAtDeadEnd()
			&& FVector::Dist2D(Car->GetActorLocation(), Player->GetActorLocation()) * CmToM > JamRules.DeadEndMetres;
		// It gives its lane up behind something nobody gets round (GTPGoRound.h).
		const bool bGaveUp = AIDriver && AIDriver->GivesLaneUp() && Player && FVector::Dist2D(Car->GetActorLocation(), Player->GetActorLocation()) > 1500.0;
		// On a lane that is kept clear (KeepClearBefore).
		const bool bInTheWay = AIDriver && IsKeptClear(AIDriver->GetLane()) && Player && FVector::Dist2D(Car->GetActorLocation(), Player->GetActorLocation()) > 1500.0;
		// Far ahead of him a queue there goes though he sees it: he comes fast, and it would hold him.
		const bool bQueuesFar = bInTheWay && AIDriver->GetStoppedTime() > 1.f && FVector::Dist2D(Car->GetActorLocation(), Player->GetActorLocation()) > 12000.0;
		if (bEndedFar || bQueuesFar || ((bFar || bStuck || bOverturned || bGaveUp || bInTheWay) && !IsSeenByPlayer(Car->GetActorLocation())))
		{
			TakenOffClearLanes += bInTheWay ? 1 : 0;
			if (bOverturned)
			{
				LogOverturned(Car, Player, TEXT("taken away out of sight"));
			}
			RecycledFar += bFar ? 1 : 0;
			RecycledOverturned += !bFar && bOverturned ? 1 : 0;
			RecycledStuck += !bFar && !bOverturned ? 1 : 0;
			Recycle(Car);
		}
	}
	UpdateSignalHeads();
	UpdateReactDemo();
	UpdatePlayerShots(Player);
	UpdateStreetParked(Player);
	UpdateIncidents(Player);
	UpdateLeftCars(Player);
	UndoRings(Player);
	AIDrivers.RemoveAll([](const TWeakObjectPtr<UGTPAIDriverComponent>& Weak) { return !Weak.IsValid(); });

	// New cars out of sight: one a second when it means spawning an actor (no burst of spawns),
	// up to four a tick when the pool has cars to reuse (no spawn cost), so 40 cars fill in time.
	// After a jump, every cooled car of the pool at once, for as long as the others cool down: gate 67 read
	// "driven=0 of 22" in the tick GTARun moved the player 700 m, and the road filled four cars a tick after.
	const bool bRefill = bTrafficPool && GetWorld()->GetTimeSeconds() < PoolRefillUntil;
	if (Cars.Num() < WantedCars && (bRefill || GetWorld()->GetTimeSeconds() >= NextSpawnTime))
	{
		const int32 Tries = FMath::Min(WantedCars - Cars.Num(), bRefill ? WantedCars : (bTrafficPool && Pool.Num() > 0 ? 4 : 1));
		for (int32 Try = 0; Try < Tries && !(bRefill && Pool.Num() == 0); ++Try)
		{
			if (!SpawnCar() && bRefill)
			{
				break;
			}
		}
		NextSpawnTime = GetWorld()->GetTimeSeconds() + (bTrafficPool && Pool.Num() > 0 ? 0.f : 1.f);
	}
	if (bPlayerJumped)
	{
		GTP_TRACE(LogGTPTraffic, TEXT("traffic: the player moved %.0f m in one tick: %d car(s) taken away as far, %d driven again around the player (%d pooled)"),
			FVector::Dist2D(PlayerWasAt, PlayerJumpCheckAt) / 100.0, RecycledFar - RecycledFarBefore, Cars.Num(), Pool.Num());
	}
	// Last, the traffic as this tick leaves it (until 23/11 it was read between the cars taken away and the new ones).
	LogCars(Player);
}

void AGTPTrafficNetwork::LogBudget()
{
	// Every 5 s (the network ticks twice a second): CPU time of the traffic per frame and per driven car.
	if (++BudgetTicks < 10)
	{
		return;
	}
	const uint64 Frames = FMath::Max<uint64>(GFrameCounter - BudgetFrame, 1);
	int32 Ghosts = 0;
	int32 Resting = 0;
	int32 StandingCars = 0;
	int32 OnHandbrake = 0;
	GTPCarRest::FNotes Woken;
	for (AGTPVehicle* Car : Cars)
	{
		if (!IsValid(Car))
		{
			continue;
		}
		const UGTPAIDriverComponent* Driver = Car->FindComponentByClass<UGTPAIDriverComponent>();
		const bool bSlides = Driver && Driver->IsGhost();
		Ghosts += bSlides ? 1 : 0;
		Resting += Car->IsPoseHeld() ? 1 : 0;
		StandingCars += !bSlides && FMath::Abs(Car->GetSpeedKmh()) < 0.4f ? 1 : 0;
		OnHandbrake += !bSlides && Car->IsOnHandbrakeAlone() ? 1 : 0;
		const GTPCarRest::FNotes Notes = Car->TakeRestNotes();
		Woken.Touched += Notes.Touched;
		Woken.Rolled += Notes.Rolled;
		Woken.KeptAwake += Notes.KeptAwake;
	}
	const double FarSeconds = FarTraffic ? FarTraffic->TakeTickSeconds() : 0.0;
	const double PerFrame = 1000.0 / static_cast<double>(Frames);
	GTP_TRACE(LogGTPTraffic, TEXT("traffic budget: %d driven (%d ghosts, %d standing asleep), %d pooled, %d far | drivers %.3f ms/frame (%.1f us per driver tick), network %.3f ms/frame, far %.3f ms/frame"),
		Cars.Num(), Ghosts, Resting, Pool.Num(), FarTraffic ? FarTraffic->Num() : 0,
		UGTPAIDriverComponent::TickSeconds * PerFrame,
		UGTPAIDriverComponent::TickCount > 0 ? UGTPAIDriverComponent::TickSeconds * 1e6 / UGTPAIDriverComponent::TickCount : 0.0,
		NetworkTickSeconds * PerFrame, FarSeconds * PerFrame);
	if (bCarsRest && StandingCars > 0)
	{
		GTP_TRACE(LogGTPTraffic, TEXT("traffic rest: %d standing with their physics, %d on the handbrake alone, %d asleep | foot back on the brake: touched %d, rolled %d, body still awake after a while %d"),
			StandingCars, OnHandbrake, Resting, Woken.Touched, Woken.Rolled, Woken.KeptAwake);
	}
	GTPCarDetail::Tell(*GetWorld());
	UGTPAIDriverComponent::TickSeconds = 0.0;
	UGTPAIDriverComponent::TickCount = 0;
	NetworkTickSeconds = 0.0;
	BudgetTicks = 0;
	BudgetFrame = GFrameCounter;
}

void AGTPTrafficNetwork::UndoRings(const APawn* Player)
{
	const double TimeNow = GetWorld()->GetTimeSeconds();
	const AGTPVehicle* HisCar = Cast<AGTPVehicle>(Player);
	const bool bHeStands = HisCar && FMath::Abs(HisCar->GetSpeedKmh()) < 1.f;
	HisCarStoodFrom = bHeStands ? (HisCarStoodFrom < 0.0 ? TimeNow : HisCarStoodFrom) : -1.0;
	if (!bUndoJams || TimeNow < NextRingTime)
	{
		return;
	}
	NextRingTime = TimeNow + 1.0;

	// The cars that drive, and the player's: his car counts among those that wait when a car stands right ahead of it.
	TArray<const AActor*> Nodes;
	TArray<UGTPAIDriverComponent*> Drivers;
	TMap<int32, int32> ByNumber;
	for (const AGTPVehicle* Car : Cars)
	{
		UGTPAIDriverComponent* Driver = IsValid(Car) && !Car->IsWrecked() ? Car->FindComponentByClass<UGTPAIDriverComponent>() : nullptr;
		if (Driver && Driver->IsDriving())
		{
			ByNumber.Add(static_cast<int32>(Car->GetUniqueID()), Nodes.Num());
			Nodes.Add(Car);
			Drivers.Add(Driver);
		}
	}
	std::vector<GTPTrafficJam::FWaiting> Waiting(static_cast<size_t>(Nodes.Num()) + 1);
	const int32 His = Nodes.Num();
	auto NodeOf = [&Nodes, HisCar, His](const AActor* Actor) -> int32
	{
		return Actor && Actor == HisCar ? His : (Actor ? Nodes.IndexOfByKey(Actor) : INDEX_NONE);
	};
	for (int32 Index = 0; Index < His; ++Index)
	{
		const UGTPAIDriverComponent* Driver = Drivers[Index];
		GTPTrafficJam::FWaiting& Each = Waiting[static_cast<size_t>(Index)];
		Each.Stood = Driver->IsLettingGo() ? 0.f : Driver->GetStoppedTime();
		if (const AActor* Behind = Driver->GetWaitsBehind())
		{
			Each.For = NodeOf(Behind);
		}
		else if ((Driver->GetLimit() == GTPTrafficStop::ELimit::Junction || Driver->GetLimit() == GTPTrafficStop::ELimit::RedLight) && Lanes.IsValidIndex(Driver->GetLane()))
		{
			// At a red light too: the junction may be kept by a car that waits for this one, and the light then changes nothing.
			const int32* Holder = ByNumber.Find(static_cast<int32>(JunctionTable.HolderOtherThan(Lanes[Driver->GetLane()].ToJunction, static_cast<int>(Nodes[Index]->GetUniqueID()))));
			Each.For = Holder ? *Holder : INDEX_NONE;
		}
	}
	if (bHeStands)
	{
		AActor* AheadOfHim = nullptr;
		UGTPAIDriverComponent::ProbeAhead(HisCar, 800.f, 90.f, &AheadOfHim);
		Waiting[static_cast<size_t>(His)].For = NodeOf(AheadOfHim);
		Waiting[static_cast<size_t>(His)].Stood = static_cast<float>(TimeNow - HisCarStoodFrom);
	}

	TArray<bool> Done;
	Done.Init(false, His + 1);
	const float BackOffCm = JamRules.BackOffMetres / CmToM;
	const float LeastCm = JamRules.LeastBackOff / CmToM;
	for (int32 Start = 0; Start <= His; ++Start)
	{
		const std::vector<int> Ring = GTPTrafficJam::FindRing(Waiting, Start, JamRules.RingAfter);
		bool bNew = !Ring.empty();
		for (const int Each : Ring)
		{
			bNew = bNew && !Done[Each];
			Done[Each] = true;
		}
		if (!bNew)
		{
			continue;
		}
		++RingsFound;
		const TCHAR* Does = nullptr;
		int32 Who = INDEX_NONE;
		for (const int Each : Ring)
		{
			// Its way is free, only its turn at the junction holds it.
			if (!Does && Each != His && Drivers[Each]->GetFreeWayM() >= JamRules.FreeToGo && !Drivers[Each]->IsGoingFirst())
			{
				Drivers[Each]->GoFirst(JamRules.LetGoSeconds);
				++RingsWentFirst;
				Who = Each;
				Does = TEXT("goes first");
			}
		}
		for (const int Each : Ring)
		{
			if (!Does && Each != His && Drivers[Each]->GiveJunctionBack(JamRules.LetGoSeconds))
			{
				++RingsGaveBack;
				Who = Each;
				Does = TEXT("gives its junction back");
			}
		}
		if (!Does)
		{
			// The one with the most room behind; when none has any, the last of those who stand behind one of them.
			float MostCm = LeastCm;
			int32 Rear = INDEX_NONE;
			float RearCm = 0.f;
			for (const int Each : Ring)
			{
				if (Each == His)
				{
					continue;
				}
				const AActor* By = nullptr;
				const float RoomCm = Drivers[Each]->RoomBehindCm(BackOffCm, By);
				if (RoomCm > MostCm)
				{
					MostCm = RoomCm;
					Who = Each;
				}
				float LastCm = RoomCm;
				int32 Last = Each;
				for (int32 Step = 0; Rear == INDEX_NONE && Step < 8 && LastCm <= LeastCm; ++Step)
				{
					const int32 Next = NodeOf(By);
					if (Next == INDEX_NONE || Next == His || Drivers[Next]->IsLettingGo()
						|| FVector::DotProduct(Nodes[Next]->GetActorForwardVector(), Nodes[Last]->GetActorForwardVector()) < 0.5)
					{
						break;
					}
					Last = Next;
					LastCm = Drivers[Last]->RoomBehindCm(BackOffCm, By);
				}
				if (Rear == INDEX_NONE && Last != Each && LastCm > LeastCm)
				{
					Rear = Last;
					RearCm = LastCm;
				}
			}
			if (Who == INDEX_NONE)
			{
				Who = Rear;
				MostCm = RearCm;
			}
			if (Who != INDEX_NONE && Drivers[Who]->BackOff(MostCm - 20.f, JamRules.LetGoSeconds))
			{
				++RingsBackedOff;
				Does = TEXT("backs off");
			}
		}
		if (Does)
		{
			GTP_TRACE(LogGTPTraffic, TEXT("traffic jam: %d cars wait for each other%s: %s %s"), static_cast<int32>(Ring.size()),
				std::find(Ring.begin(), Ring.end(), static_cast<int>(His)) != Ring.end() ? TEXT(", the player's among them") : TEXT(""), *GetNameSafe(Nodes[Who]), Does);
		}
	}
}

void AGTPTrafficNetwork::LogCars(const APawn* Player)
{
	// The legacy traffic's counterpart of "MassTraffic cars:" (GTPMass), what the gate measures by default: the driven
	// cars, how many move (over 1 m/s, upright) and how many stand, near the player too, and what holds the standing ones
	// (the nearest stop of their last decision, UGTPAIDriverComponent::GetLimit).
	const double Now = GetWorld()->GetTimeSeconds();
	if (Now < NextCarsLogTime || WantedCars <= 0)
	{
		return;
	}
	NextCarsLogTime = Now + 10.0;
	const FVector PlayerAt = Player ? Player->GetActorLocation() : FVector::ZeroVector;
	int32 Driven = 0;
	int32 Ghosts = 0;
	int32 Moving = 0;
	int32 Stopped = 0;
	int32 Lying = 0;
	int32 NotDriving = 0;
	int32 Within100 = 0;
	int32 MovingWithin100 = 0;
	int32 StoppedWithin100 = 0;
	int32 Within200 = 0;
	// The ring where the gate judges the legacy traffic (100 to 150 m around the player).
	int32 Within150 = 0;
	int32 MovingWithin150 = 0;
	int32 UprightWithin150 = 0;
	int32 GhostsWithin150 = 0;
	int32 LongStopped = 0;
	int32 AtDeadEnd = 0;
	int32 Why[static_cast<int32>(GTPTrafficStop::ELimit::Num)] = {};
	double Nearest = TNumericLimits<double>::Max();
	double SpeedSum = 0.0;
	for (const AGTPVehicle* Car : Cars)
	{
		if (!IsValid(Car))
		{
			continue;
		}
		++Driven;
		const UGTPAIDriverComponent* Driver = Car->FindComponentByClass<UGTPAIDriverComponent>();
		const bool bGhostCar = Driver && Driver->IsGhost();
		const float Ms = bGhostCar ? Driver->GetGhostSpeed() : FMath::Abs(Car->GetSpeedKmh()) / 3.6f;
		const bool bUpright = Car->GetActorUpVector().Z > 0.7071;
		const bool bMoving = bUpright && Ms > 1.f;
		Ghosts += bGhostCar ? 1 : 0;
		Lying += bUpright ? 0 : 1;
		NotDriving += Driver && Driver->IsDriving() ? 0 : 1;
		Moving += bMoving ? 1 : 0;
		SpeedSum += Ms;
		if (bUpright && !bMoving)
		{
			++Stopped;
			++Why[static_cast<int32>(Driver ? Driver->GetLimit() : GTPTrafficStop::ELimit::None)];
			LongStopped += Driver && Driver->GetStoppedTime() > 20.f ? 1 : 0;
			AtDeadEnd += Driver && Driver->IsAtDeadEnd() ? 1 : 0;
		}
		if (Player)
		{
			const double Distance = FVector::Dist(Car->GetActorLocation(), PlayerAt);
			Nearest = FMath::Min(Nearest, Distance);
			Within200 += Distance < 20000.0 ? 1 : 0;
			if (Distance < 15000.0)
			{
				++Within150;
				MovingWithin150 += bMoving ? 1 : 0;
				UprightWithin150 += bUpright ? 1 : 0;
				GhostsWithin150 += bGhostCar ? 1 : 0;
			}
			if (Distance < 10000.0)
			{
				++Within100;
				MovingWithin100 += bMoving ? 1 : 0;
				StoppedWithin100 += bUpright && !bMoving ? 1 : 0;
			}
		}
	}
	for (const AGTPVehicle* Car : Cars)
	{
		// Each car the line counts lying, named, so a gate says which one, where and after what.
		if (IsValid(Car) && Car->GetActorUpVector().Z <= 0.7071)
		{
			LogOverturned(Car, Player, TEXT("counted lying"));
		}
	}
	// None of them above the road of its lane: a car on a cornice or a roof, named (the first three).
	int32 Above = 0;
	for (const AGTPVehicle* Car : Cars)
	{
		const UGTPAIDriverComponent* Driver = IsValid(Car) ? Car->FindComponentByClass<UGTPAIDriverComponent>() : nullptr;
		float Road = 0.f;
		if (!Driver || !RoadHeight(Driver->GetLane(), Car->GetActorLocation(), Road))
		{
			continue;
		}
		// The lowest point of its mesh, which ParkedClearance puts 40 cm above the ground.
		const double Height = Car->GetActorLocation().Z - ParkedClearance(Car->GetClass()) + 40.0 - Road;
		if (Height > 100.0 && ++Above <= 3)
		{
			GTP_TRACE(LogGTPTraffic, TEXT("traffic road: %s is %.1f m ABOVE the road of its lane %d, at %s, %s"), *Car->GetName(), Height * 0.01, Driver->GetLane(),
				*Car->GetActorLocation().ToCompactString(), Driver->IsGhost() ? TEXT("sliding far from the player") : TEXT("driving"));
		}
	}
	MostAboveRoad = FMath::Max(MostAboveRoad, Above);
	GTP_TRACE(LogGTPTraffic, TEXT("traffic road: %d car(s) more than 1 m above the road of their lane now (most at once %d); %d time(s) a height above it was not taken; %d lanes looked at"),
		Above, MostAboveRoad, KeptOnRoad, LaneRoads.Num());
	const FString NearestText = Nearest < TNumericLimits<double>::Max() ? FString::Printf(TEXT("%.0f m"), Nearest / 100.0) : FString(TEXT("none"));
	// The far traffic's puppets drawn near the player: cars he sees too, with no body (they become driven cars at the ghost distance).
	const int32 FarWithin150 = Player && FarTraffic ? FarTraffic->CountDrawnWithin(15000.f) : 0;
	using GTPTrafficStop::ELimit;
	GTP_TRACE(LogGTPTraffic, TEXT("traffic cars t=%.0fs: driven=%d of %d wanted (ghosts=%d) moving=%d (over 1 m/s, upright: %.0f %%) stopped=%d lying=%d not driving (no route or no decisions)=%d mean speed=%.0f km/h | within 100 m=%d (moving %d, stopped %d) within 150 m=%d (moving %d, upright %d, ghosts %d; far puppets drawn there %d) within 200 m=%d nearest=%s | stopped for: a car ahead=%d, the queue along the lanes=%d, a person=%d, something else ahead=%d, a red light=%d, a junction in use=%d, held (reaction or stop asked)=%d, wedged=%d, nothing ahead=%d; stopped over 20 s=%d, at a dead end=%d | recycled so far: stuck=%d far=%d overturned=%d by the chase script or the police=%d, reused from the pool=%d | lanes held=%d (%d time(s) so far, %d car(s) turned away, %d place(s) left empty there), junctions given back by a queue=%d, cars that followed another through a junction=%d | cars waiting for each other: found %d time(s), one went first %d, gave a junction back %d, backed off %d; cars passed beside their way=%d | round what stands in a lane: set off %d, let it go as it drove off %d, given up beside it %d, backed off for it %d, lane given up %d | full ways: %d place(s) left empty there, %d far car(s) sent elsewhere; crossed a junction side by side=%d"),
		Now, Driven, WantedCars, Ghosts, Moving, Driven > 0 ? 100.0 * Moving / Driven : 0.0, Stopped, Lying, NotDriving, Driven > 0 ? SpeedSum / Driven * 3.6 : 0.0,
		Within100, MovingWithin100, StoppedWithin100, Within150, MovingWithin150, UprightWithin150, GhostsWithin150, FarWithin150, Within200, *NearestText,
		Why[static_cast<int32>(ELimit::CarAhead)], Why[static_cast<int32>(ELimit::Queue)], Why[static_cast<int32>(ELimit::PersonAhead)],
		Why[static_cast<int32>(ELimit::OtherAhead)], Why[static_cast<int32>(ELimit::RedLight)], Why[static_cast<int32>(ELimit::Junction)],
		Why[static_cast<int32>(ELimit::Held)], Why[static_cast<int32>(ELimit::Wedged)], Why[static_cast<int32>(ELimit::None)],
		LongStopped, AtDeadEnd, RecycledStuck, RecycledFar, RecycledOverturned, RecycledAll - RecycledStuck - RecycledFar - RecycledOverturned,
		ReusedFromPool, HeldLanes.NumHeld(Now), HeldLanes.GetNumReports(), CarsTurnedAway, PlacesLeftOnShutLanes, JunctionTable.NumGivenBack(), JunctionTable.NumFollowed(),
		RingsFound, RingsWentFirst, RingsGaveBack, RingsBackedOff, CarsPassed, RoundsBegun, RoundsLetGo, RoundsGivenUp, RoundsBacked, LanesGivenUp, PlacesLeftOnFullLanes, FarSentElsewhere, JunctionTable.NumSideBySide());

	// The heads of the queues, named: the cars that have stood over 20 s for something other than the queue ahead of
	// them, the longest first. Gates 103 to 106 counted up to 21 cars held by "the queue along the lanes" and could
	// not say behind what.
	struct FHead
	{
		const AGTPVehicle* Car;
		const UGTPAIDriverComponent* Driver;
	};
	TArray<FHead, TInlineAllocator<32>> Heads;
	for (const AGTPVehicle* Car : Cars)
	{
		const UGTPAIDriverComponent* Driver = IsValid(Car) ? Car->FindComponentByClass<UGTPAIDriverComponent>() : nullptr;
		if (Driver && Driver->GetStoppedTime() > 20.f && Driver->GetLimit() != ELimit::Queue)
		{
			Heads.Add({Car, Driver});
		}
	}
	if (Heads.Num() > 0)
	{
		Heads.Sort([](const FHead& A, const FHead& B) { return A.Driver->GetStoppedTime() > B.Driver->GetStoppedTime(); });
		FString Text;
		for (int32 Index = 0; Index < Heads.Num() && Index < 6; ++Index)
		{
			const FHead& Head = Heads[Index];
			const AActor* Met = Head.Driver->GetAhead();
			const GTPPersonAhead::FWait& ForPeople = Head.Driver->GetPersonWait();
			const FString OfCrowd = !Met && ForPeople.People > 0 ? FString::Printf(TEXT(": person %d of the crowd, who %s, %.1f m from the middle of its way, the last of %d; %.0f s of it for people%s"), ForPeople.Who,
				UTF8_TO_TCHAR(ForPeople.Does), ForPeople.Side, ForPeople.People, ForPeople.Waited, ForPeople.bHeld ? TEXT(", and a light, a junction or a car stops it anyway") : TEXT("")) : FString();
			Text += FString::Printf(TEXT("%s%s%s on lane %d, %.0f s for %s%s%s, %s from the player"), Index > 0 ? TEXT("; ") : TEXT(""), *Head.Car->GetName(),
				Head.Driver->IsGhost() ? TEXT(" (ghost)") : TEXT(""), Head.Driver->GetLane(), Head.Driver->GetStoppedTime(),
				SayTrafficLimit(Head.Driver->GetLimit()), Met ? TEXT(": ") : TEXT(""), Met ? *Met->GetName() : *(OfCrowd + SayWhoCrosses(*Head.Driver)),
				Player ? *FString::Printf(TEXT("%.0f m"), FVector::Dist(Head.Car->GetActorLocation(), PlayerAt) / 100.0) : TEXT("no distance"));
		}
		GTP_TRACE(LogGTPTraffic, TEXT("traffic heads t=%.0fs: %d car(s) stopped over 20 s for something other than the queue ahead: %s"), Now, Heads.Num(), *Text);
	}
}

FString AGTPTrafficNetwork::SayWhoCrosses(const UGTPAIDriverComponent& Driver) const
{
	if (Driver.GetLimit() != GTPTrafficStop::ELimit::Junction || !Lanes.IsValidIndex(Driver.GetLane()))
	{
		return FString();
	}
	const int Holder = JunctionTable.HolderOtherThan(Lanes[Driver.GetLane()].ToJunction, static_cast<int>(Driver.GetOwner()->GetUniqueID()));
	if (Holder == 0)
	{
		return TEXT(", empty now: another lane has its turn");
	}
	for (const AGTPVehicle* Car : Cars)
	{
		const UGTPAIDriverComponent* Crosses = IsValid(Car) && static_cast<int>(Car->GetUniqueID()) == Holder ? Car->FindComponentByClass<UGTPAIDriverComponent>() : nullptr;
		if (Crosses)
		{
			return FString::Printf(TEXT(", kept by %s on lane %d, %.0f km/h, stopped %.0f s for %s"), *Car->GetName(), Crosses->GetLane(), FMath::Abs(Car->GetSpeedKmh()),
				Crosses->GetStoppedTime(), SayTrafficLimit(Crosses->GetLimit()));
		}
	}
	return TEXT(", kept by a car that is not in the traffic");
}

const UGTPAIDriverComponent* AGTPTrafficNetwork::FindQueueHead(const AGTPVehicle* Car, FString* OutSaid) const
{
	const UGTPAIDriverComponent* Head = Car ? Car->FindComponentByClass<UGTPAIDriverComponent>() : nullptr;
	const AActor* Behind = nullptr;
	int32 Before = 0;
	// Cars that wait for each other in a ring have no first one: the search ends on any of them.
	for (; Head && Before < 40; ++Before)
	{
		Behind = Head->GetWaitsBehind();
		const AGTPVehicle* Next = Cast<AGTPVehicle>(Behind);
		const UGTPAIDriverComponent* NextDriver = Next && Next->HasAIDriver() ? Next->FindComponentByClass<UGTPAIDriverComponent>() : nullptr;
		if (!NextDriver)
		{
			break;
		}
		Head = NextDriver;
	}
	if (OutSaid && Head)
	{
		*OutSaid = Before >= 40 ? FString(TEXT("a ring of cars that wait for each other"))
			: FString::Printf(TEXT("%s on lane %d, %d car(s) further, stopped %.0f s for %s%s%s%s"), *Head->GetOwner()->GetName(), Head->GetLane(), Before, Head->GetStoppedTime(),
				SayTrafficLimit(Head->GetLimit()), Behind ? TEXT(": ") : TEXT(""), Behind ? *Behind->GetName() : TEXT(""), *SayWhoCrosses(*Head));
	}
	return Head;
}

void AGTPTrafficNetwork::LogOverturned(const AGTPVehicle* Car, const APawn* Player, const TCHAR* What) const
{
	const UGTPAIDriverComponent* Driver = Car->FindComponentByClass<UGTPAIDriverComponent>();
	const USkeletalMeshComponent* Body = Car->GetMesh();
	const double Now = GetWorld()->GetTimeSeconds();
	const FString Distance = Player ? FString::Printf(TEXT("%.0f m"), FVector::Dist(Car->GetActorLocation(), Player->GetActorLocation()) / 100.0)
		: FString(TEXT("no player"));
	const FString Reaction = Driver ? FString(UTF8_TO_TCHAR(GTPTrafficReact::StateName(Driver->GetReactState()))) : FString(TEXT("none"));
	GTP_TRACE(LogGTPTraffic, TEXT("traffic: %s overturned, %s: up %.2f at %s, %s%s, %.0f km/h, %s from the player, reaction %s, %.1f s after %s"),
		*Car->GetName(), What, Car->GetActorUpVector().Z, *Car->GetActorLocation().ToCompactString(),
		Body && Body->IsSimulatingPhysics() ? TEXT("simulated") : TEXT("kinematic"), Car->IsWrecked() ? TEXT(", wrecked") : TEXT(""),
		Car->GetSpeedKmh(), *Distance, *Reaction, Now - Car->GetLastPlacedTime(), Car->GetLastPlacedHow());
}

// --- Traffic lights (version 0.4) --------------------------------------------

float AGTPTrafficNetwork::GetLightTime() const
{
	return GetWorld() ? static_cast<float>(GetWorld()->GetTimeSeconds()) : 0.f;
}

void AGTPTrafficNetwork::BuildLights()
{
	FGTPTrafficLights Built;
	for (int32 Index = 0; Index < Lanes.Num(); ++Index)
	{
		const TArray<FVector>& Points = Lanes[Index].Points;
		if (Points.Num() >= 2 && Lanes[Index].ToJunction >= 0 && !Lanes[Index].bInside)
		{
			const FVector Dir = Points.Last() - Points[Points.Num() - 2];
			// Lane points are Unreal cm (Y = -north); the lights only compare headings, any frame works.
			Built.AddApproach(Index, Lanes[Index].ToJunction, FMath::Atan2(static_cast<float>(Dir.Y), static_cast<float>(Dir.X)));
		}
	}
	FGTPLightTimings Timings;
	Timings.Green = GreenSeconds;
	Timings.Amber = AmberSeconds;
	Timings.AllRed = AllRedSeconds;
	Built.Build(Timings);
	Lights = MoveTemp(Built);

	TMap<int32, int32> Count;
	for (int32 Index = 0; Index < Lanes.Num(); ++Index)
	{
		const int32 Group = Lights.GroupOf(Index);
		if (Group < 0)
		{
			continue;
		}
		const int32 Junction = Lanes[Index].ToJunction;
		const TArray<FVector>& Points = Lanes[Index].Points;
		JunctionCentres.FindOrAdd(Junction, FVector::ZeroVector) += Points.Last();
		Count.FindOrAdd(Junction) += 1;
		if (Group == 0 && !JunctionAxis.Contains(Junction))
		{
			const FVector Dir = Points.Last() - Points[Points.Num() - 2];
			JunctionAxis.Add(Junction, FMath::Atan2(static_cast<float>(Dir.Y), static_cast<float>(Dir.X)));
		}
	}
	for (TPair<int32, FVector>& Centre : JunctionCentres)
	{
		Centre.Value /= static_cast<double>(FMath::Max(Count[Centre.Key], 1));
	}

	int32 HeadsFlag = bShowSignalHeads ? 1 : 0;
	FParse::Value(FCommandLine::Get(), TEXT("SignalHeads="), HeadsFlag);
	if (HeadsFlag == 0)
	{
		return;
	}
	UStaticMesh* Sphere = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Sphere.Sphere"));
	UStaticMesh* Cylinder = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Cylinder.Cylinder"));
	UMaterialInterface* Base = LoadObject<UMaterialInterface>(nullptr, TEXT("/Engine/BasicShapes/BasicShapeMaterial.BasicShapeMaterial"));
	if (!Sphere || !Cylinder || !Base)
	{
		GTP_TRACE(LogGTPTraffic, TEXT("traffic lights: engine basic shapes missing, no signal heads"));
		return;
	}
	int32 LensesFlag = 1;
	FParse::Value(FCommandLine::Get(), TEXT("SignalLenses="), LensesFlag);
	bSignalLenses = LensesFlag != 0;
	UMaterialInterface* Shining = bSignalLenses ? Cast<UMaterialInterface>(SignalLampMaterial.TryLoad()) : nullptr;
	bSignalLampsShine = Shining != nullptr;
	// The project's traffic light, unless the stand-in is asked for (-SignalHeads=2) or it does not load.
	UStaticMesh* Body = nullptr;
	if (HeadsFlag != 2 && SignalHeadMesh.IsValid())
	{
		Body = Cast<UStaticMesh>(SignalHeadMesh.TryLoad());
	}
	float YawOffset = SignalHeadYawOffset;
	FParse::Value(FCommandLine::Get(), TEXT("SignalHeadYaw="), YawOffset);
	const FBox BodyBounds = Body ? Body->GetBoundingBox() : FBox(ForceInit);
	if (Body)
	{
		const FVector BodySize = BodyBounds.GetSize();
		GTP_TRACE(LogGTPTraffic, TEXT("traffic lights: signal heads are %s, %.0f x %.0f x %.0f cm (front at X=%.0f, top at Z=%.0f), its +X turned %.0f deg from facing the incoming cars, red lens %.0f cm below the top, then %.0f cm steps"),
			*SignalHeadMesh.ToString(), BodySize.X, BodySize.Y, BodySize.Z, BodyBounds.Max.X, BodyBounds.Max.Z, YawOffset,
			SignalLensBelowTop, SignalLensStep);
		GTP_TRACE(LogGTPTraffic, TEXT("traffic lights: %s; painted with %s"), !bSignalLenses ? TEXT("one disc on the axis of each light (-SignalLenses=0)")
			: GTPCarSignal::IsMeasured(BodyBounds.Max.X, BodyBounds.Max.Y, BodyBounds.Min.Z, BodyBounds.Max.Z) ? TEXT("a disc in the lens of each of its two heads")
			: TEXT("NOT AS MEASURED, one disc on the axis of each light"), Shining ? *Shining->GetName() : TEXT("a plain colour that does not shine"));
	}
	else
	{
		const FString Why = HeadsFlag == 2 ? FString(TEXT("-SignalHeads=2"))
			: SignalHeadMesh.IsValid() ? SignalHeadMesh.ToString() + TEXT(" not found") : FString(TEXT("no SignalHeadMesh"));
		GTP_TRACE(LogGTPTraffic, TEXT("traffic lights: signal heads are the stand-in spheres (%s)"), *Why);
	}
	// One head per approach, on the kerb side: a head 2.6 m right of every lane end stood on the
	// next lane of a multi-lane approach (gate 65 video: five heads in a row across the square,
	// driven through). A lane keeps its head only when no lane of the same light group, ending
	// within 15 m in the same direction, lies further to its right.
	auto EndOf = [this](int32 L, FVector& OutDir) -> FVector
	{
		const TArray<FVector>& P = Lanes[L].Points;
		OutDir = (P.Last() - P[P.Num() - 2]).GetSafeNormal2D();
		return P.Last();
	};
	TArray<int32> Signalled;
	for (int32 Index = 0; Index < Lanes.Num(); ++Index)
	{
		if (Lights.GroupOf(Index) >= 0 && Lanes[Index].Points.Num() >= 2)
		{
			Signalled.Add(Index);
		}
	}
	int32 Merged = 0;
	// A street light in the same folder as the head's mesh is the same light (SM_..._A, or its _Merged bake).
	SignalHeadFolder = Body ? FPaths::GetPath(Body->GetPathName()) : FString();
	// The heads' feet off every lane centre line (SignalHeadLaneClearance), the lanes near first by their bounds.
	const double LaneClearance = FMath::Max(0.0, static_cast<double>(SignalHeadLaneClearance));
	auto IsOffLanes = [this, LaneClearance](const FVector& Spot) -> bool
	{
		const FVector Flat(Spot.X, Spot.Y, 0.0);
		for (int32 L = 0; L < Lanes.Num(); ++L)
		{
			if (!LaneBounds.IsValidIndex(L) || !LaneBounds[L].bIsValid || !LaneBounds[L].ExpandBy(LaneClearance).IsInside(FVector2D(Spot.X, Spot.Y)))
			{
				continue;
			}
			const TArray<FVector>& Line = Lanes[L].Points;
			for (int32 K = 0; K + 1 < Line.Num(); ++K)
			{
				if (FMath::PointDistToSegment(Flat, FVector(Line[K].X, Line[K].Y, 0.0), FVector(Line[K + 1].X, Line[K + 1].Y, 0.0)) < LaneClearance)
				{
					return false;
				}
			}
		}
		return true;
	};
	int32 MovedRight = 0;
	int32 LeftOut = 0;
	for (int32 Index = 0; Index < Lanes.Num(); ++Index)
	{
		if (Lights.GroupOf(Index) < 0 || Lanes[Index].Points.Num() < 2)
		{
			continue;
		}
		FVector OwnDir;
		const FVector OwnEnd = EndOf(Index, OwnDir);
		const FVector OwnRight(-OwnDir.Y, OwnDir.X, 0.f);
		bool bInner = false;
		for (int32 Other : Signalled)
		{
			FVector OtherDir;
			const FVector OtherEnd = EndOf(Other, OtherDir);
			if (Other != Index && Lights.GroupOf(Other) == Lights.GroupOf(Index) && FVector::DotProduct(OwnDir, OtherDir) > 0.9f
				&& FVector::Dist2D(OwnEnd, OtherEnd) < 1500.f && FVector::DotProduct(OtherEnd - OwnEnd, OwnRight) > 100.f)
			{
				bInner = true;
				break;
			}
		}
		if (bInner)
		{
			++Merged;
			continue;
		}
		const TArray<FVector>& Points = Lanes[Index].Points;
		const FVector Dir = (Points.Last() - Points[Points.Num() - 2]).GetSafeNormal2D();
		// Right-hand side of the stop line, 3 m back from the lane end, 2.6 m to the right.
		const FVector Right(-Dir.Y, Dir.X, 0.f);
		FVector Foot = Points.Last() - Dir * 300.f + Right * 260.f;
		// Never on a lane: further right, 50 cm at a time, up to 3 m, else no head for this approach.
		bool bOffLanes = IsOffLanes(Foot);
		for (int32 Step = 1; !bOffLanes && Step <= 6; ++Step)
		{
			Foot += Right * 50.f;
			bOffLanes = IsOffLanes(Foot);
			MovedRight += bOffLanes ? 1 : 0;
		}
		if (!bOffLanes)
		{
			++LeftOut;
			continue;
		}
		FHitResult Ground;
		const FVector Top(Foot.X, Foot.Y, Foot.Z + 10000.f);
		FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPSignalGround), false, this);
		const bool bGrounded = GetWorld()->LineTraceSingleByChannel(Ground, Top, Top - FVector(0.f, 0.f, 20000.f), ECC_WorldStatic, Params);
		if (bGrounded)
		{
			Foot = Ground.ImpactPoint;
		}
		FSignalHead Head;
		Head.bGrounded = bGrounded;
		Head.Lane = Index;
		Head.Location = Foot;
		Head.FacingYaw = static_cast<float>(FMath::RadiansToDegrees(FMath::Atan2(-Dir.Y, -Dir.X))) + YawOffset;
		UStaticMeshComponent* Pole = NewObject<UStaticMeshComponent>(this);
		UStaticMeshComponent* Lamp = NewObject<UStaticMeshComponent>(this);
		UStaticMeshComponent* Twin = nullptr;
		if (Body)
		{
			// Faces the incoming cars: its +X points back up the lane.
			const FRotator Facing(0.f, Head.FacingYaw, 0.f);
			Pole->SetStaticMesh(Body);
			Pole->SetWorldRotation(Facing);
			Head.BodyOffset = FVector::ZeroVector;
			Lamp->SetStaticMesh(Cylinder);
			Head.Lamp = Lamp;
			if (bSignalLenses)
			{
				Twin = NewObject<UStaticMeshComponent>(this);
				Twin->SetStaticMesh(Cylinder);
				Head.Twin = Twin;
			}
			SetLenses(Head, FTransform(Facing, Foot), BodyBounds);
		}
		else
		{
			Pole->SetStaticMesh(Cylinder);
			Pole->SetWorldScale3D(FVector(0.1f, 0.1f, 3.f));
			Pole->SetMaterial(0, Base);
			Head.BodyOffset = FVector(0.f, 0.f, 150.f);
			for (FVector& Lens : Head.LensOffset)
			{
				Lens = FVector(0.f, 0.f, 320.f);
			}
			Lamp->SetStaticMesh(Sphere);
			Lamp->SetWorldScale3D(FVector(0.35f));
		}
		Pole->SetWorldLocation(Foot + Head.BodyOffset);
		Lamp->SetWorldLocation(Foot + Head.LensOffset[0]);
		if (Twin)
		{
			Twin->SetWorldLocation(Foot + Head.TwinOffset[0]);
		}
		for (UStaticMeshComponent* Part : {Pole, Lamp, Twin})
		{
			if (!Part)
			{
				continue;
			}
			Part->SetMobility(EComponentMobility::Movable);
			Part->SetCollisionEnabled(ECollisionEnabled::NoCollision);
			Part->SetCastShadow(false);
			Part->SetGenerateOverlapEvents(false);
			Part->RegisterComponent();
		}
		UMaterialInstanceDynamic* Material = UMaterialInstanceDynamic::Create(Shining ? Shining : Base, this);
		Lamp->SetMaterial(0, Material);
		if (Twin)
		{
			Twin->SetMaterial(0, Material);
		}
		Head.Lamp = Lamp;
		Head.Pole = Pole;
		Head.Material = Material;
		SignalHeads.Add(Head);
	}
	GTP_TRACE(LogGTPTraffic, TEXT("traffic lights: %d signal heads, %d inner lanes share the kerb-side head of their approach, %d moved further right off another lane, %d left out (on a lane up to 3 m further right)"),
		SignalHeads.Num(), Merged, MovedRight, LeftOut);
}

void AGTPTrafficNetwork::SetLenses(FSignalHead& Head, const FTransform& At, const FBox& Bounds) const
{
	const bool bKnown = bSignalLenses && GTPCarSignal::IsMeasured(Bounds.Max.X, Bounds.Max.Y, Bounds.Min.Z, Bounds.Max.Z);
	const double Yaw = At.Rotator().Yaw;
	const double Scale = bKnown ? At.GetScale3D().X : 1.0;
	double Turn = 0.0;
	for (int32 Step = 0; Step < 3; ++Step)
	{
		// Red, amber, green from the top down: in the lenses, or 2 cm in front of the mesh's front face.
		FVector Local(Bounds.Max.X + 2.f, Bounds.GetCenter().Y, Bounds.Max.Z - SignalLensBelowTop - SignalLensStep * static_cast<float>(Step));
		if (bKnown)
		{
			const GTPCarSignal::FLens Near = GTPCarSignal::LensAt(0, Step);
			const GTPCarSignal::FLens Other = GTPCarSignal::LensAt(1, Step);
			Local = FVector(Near.X, Near.Y, Near.Z);
			Turn = Near.Yaw;
			Head.TwinOffset[Step] = At.TransformPosition(FVector(Other.X, Other.Y, Other.Z)) - At.GetLocation();
		}
		Head.LensOffset[Step] = At.TransformPosition(Local) - At.GetLocation();
	}
	// The cylinder's axis laid along the facing: a flat disc seen from the road.
	const double Wide = Scale * (bKnown ? GTPCarSignal::DiscDiameter : static_cast<double>(SignalLensSize)) / 100.0;
	const double Thick = Scale * (bKnown ? GTPCarSignal::DiscThick : 3.0) / 100.0;
	if (UStaticMeshComponent* Lamp = Head.Lamp.Get())
	{
		Lamp->SetWorldRotation(FRotator(90.0, Yaw + Turn, 0.0));
		Lamp->SetWorldScale3D(FVector(Wide, Wide, Thick));
	}
	if (UStaticMeshComponent* Twin = Head.Twin.Get())
	{
		Twin->SetWorldRotation(FRotator(90.0, Yaw - Turn, 0.0));
		Twin->SetWorldScale3D(FVector(Wide, Wide, Thick));
		if (!bKnown)
		{
			Twin->SetVisibility(false);
			Head.Twin.Reset();
		}
	}
}

void AGTPTrafficNetwork::PutDiscs(const FSignalHead& Head, int32 Lens)
{
	const int32 Which = FMath::Clamp(Lens, 0, 2);
	if (UStaticMeshComponent* Lamp = Head.Lamp.Get())
	{
		Lamp->SetWorldLocation(Head.Location + Head.LensOffset[Which]);
	}
	if (UStaticMeshComponent* Twin = Head.Twin.Get())
	{
		Twin->SetWorldLocation(Head.Location + Head.TwinOffset[Which]);
	}
}

void AGTPTrafficNetwork::PaintDiscs(const FSignalHead& Head) const
{
	UMaterialInstanceDynamic* Material = Head.Material.Get();
	if (!Material)
	{
		return;
	}
	const FLinearColor Colour = Head.Shown == EGTPLight::Green ? FLinearColor(0.f, 1.f, 0.25f)
		: Head.Shown == EGTPLight::Amber ? FLinearColor(1.f, 0.55f, 0.f) : FLinearColor(1.f, 0.02f, 0.f);
	if (bSignalLampsShine)
	{
		Material->SetVectorParameterValue(TEXT("BaseColor"), Colour * 0.05f);
		Material->SetVectorParameterValue(TEXT("Emissive"), Colour * SignalGlow);
	}
	else
	{
		Material->SetVectorParameterValue(TEXT("Color"), Colour);
	}
}

void AGTPTrafficNetwork::BorrowStreetLight(FSignalHead& Head, UStaticMeshComponent& Pole, int32 Lens)
{
	if (SignalHeadFolder.IsEmpty() || SignalBorrowRadius <= 0.f)
	{
		return;
	}
	// The street lights are instances with collision (tools/city/unreal/place_props.py): an overlap gives each one's index.
	TArray<FOverlapResult> Overlaps;
	FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPSignalBorrow), false, this);
	GetWorld()->OverlapMultiByObjectType(Overlaps, Head.Location + FVector(0.f, 0.f, 150.f), FQuat::Identity, FCollisionObjectQueryParams(ECC_WorldStatic),
		FCollisionShape::MakeSphere(SignalBorrowRadius), Params);
	const UInstancedStaticMeshComponent* Best = nullptr;
	FTransform BestAt;
	uint64 BestKey = 0;
	double BestDistance = TNumericLimits<double>::Max();
	bool bBesideOther = false;
	for (const FOverlapResult& Each : Overlaps)
	{
		const UInstancedStaticMeshComponent* Street = Cast<UInstancedStaticMeshComponent>(Each.GetComponent());
		const UStaticMesh* Mesh = Street ? Street->GetStaticMesh() : nullptr;
		FTransform At;
		if (!Mesh || FPaths::GetPath(Mesh->GetPathName()) != SignalHeadFolder || !Street->GetInstanceTransform(Each.ItemIndex, At, true))
		{
			continue;
		}
		const uint64 Key = (static_cast<uint64>(Street->GetUniqueID()) << 32) | static_cast<uint32>(Each.ItemIndex);
		// Facing the same cars (its front is +X, as the head's), and not taken by another head.
		if (FMath::Abs(FRotator::NormalizeAxis(At.Rotator().Yaw - Head.FacingYaw)) > 60.0 || BorrowedStreetLights.Contains(Key))
		{
			bBesideOther = true;
			continue;
		}
		const double Distance = FVector::DistSquared2D(At.GetLocation(), Head.Location);
		if (Distance < BestDistance)
		{
			Best = Street;
			BestAt = At;
			BestKey = Key;
			BestDistance = Distance;
		}
	}
	if (!Best)
	{
		SignalHeadsBesideOther += bBesideOther ? 1 : 0;
		return;
	}
	BorrowedStreetLights.Add(BestKey);
	++SignalHeadsBorrowed;
	const FBox Bounds = Best->GetStaticMesh()->GetBoundingBox();
	const FVector Was = Head.Location;
	Head.Location = BestAt.GetLocation();
	Head.FacingYaw = static_cast<float>(BestAt.Rotator().Yaw);
	// As BuildLights puts them on the head's own mesh, in the street light's frame (its yaw and scale).
	SetLenses(Head, BestAt, Bounds);
	PutDiscs(Head, Lens);
	Pole.SetStaticMesh(nullptr);
	GTP_TRACE(LogGTPTraffic, TEXT("traffic lights: the head of lane %d drawn on the street light %s %d, %.1f m from its own spot (%d so far, %d beside a light facing other cars)"),
		Head.Lane, *GetNameSafe(Best->GetOwner()), static_cast<int32>(BestKey & 0xffffffffull), FVector::Dist2D(Was, Head.Location) / 100.0, SignalHeadsBorrowed,
		SignalHeadsBesideOther);
}

void AGTPTrafficNetwork::UpdateSignalHeads()
{
	if (SignalHeads.Num() == 0)
	{
		return;
	}
	const APlayerController* Viewer = GetWorld()->GetFirstPlayerController();
	const FVector View = Viewer && Viewer->PlayerCameraManager ? Viewer->PlayerCameraManager->GetCameraLocation() : FVector::ZeroVector;
	const float Now = GetLightTime();
	// Lens of each light on the head: red (and no light) at the top, amber, green at the bottom.
	auto LensOf = [](EGTPLight State) { return State == EGTPLight::Green ? 2 : State == EGTPLight::Amber ? 1 : 0; };
	const UGTPEnvironmentSubsystem* Hour = bSignalLampsShine ? GetWorld()->GetSubsystem<UGTPEnvironmentSubsystem>() : nullptr;
	const float Glow = Hour ? Hour->GetLampGlow(SignalLampGreys) : 0.f;
	const bool bGlowMoved = FMath::Abs(Glow - SignalGlow) > 0.05f * Glow;
	if (bGlowMoved)
	{
		SignalGlow = Glow;
	}
	for (FSignalHead& Head : SignalHeads)
	{
		UStaticMeshComponent* Lamp = Head.Lamp.Get();
		UStaticMeshComponent* Pole = Head.Pole.Get();
		if (!Lamp || !Pole)
		{
			continue;
		}
		const bool bVisible = SignalDrawDistance <= 0.f || FVector::DistSquared2D(View, Head.Location) < FMath::Square(SignalDrawDistance);
		if (bVisible && !Head.bGrounded)
		{
			// Streamed quarter: the cell under this head was not loaded at start. Find the ground
			// now that the head is about to be seen (one trace, then never again).
			FHitResult Ground;
			FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPSignalGround), false, this);
			const FVector Top(Head.Location.X, Head.Location.Y, Head.Location.Z + 10000.f);
			if (GetWorld()->LineTraceSingleByChannel(Ground, Top, Top - FVector(0.f, 0.f, 20000.f), ECC_WorldStatic, Params))
			{
				Head.bGrounded = true;
				Head.Location = Ground.ImpactPoint;
				Pole->SetWorldLocation(Head.Location + Head.BodyOffset);
				PutDiscs(Head, LensOf(Head.Shown));
			}
		}
		// Hidden until grounded: no lamp floating or buried while its cell streams in. And hidden while the view stands
		// at the head itself: its parts have no collision, so a camera's own sweeps do not find them (gate 78: the chase
		// camera stood in a signal head at a junction 40 s into the film, the car held up beside it).
		const double CameraGapSquared = FMath::Min(FVector::DistSquared2D(View, Head.Location), FVector::DistSquared2D(View, Lamp->GetComponentLocation()));
		const bool bAtCamera = CameraGapSquared < FMath::Square(static_cast<double>(SignalCameraClearance)) && View.Z < Head.Location.Z + 700.0;
		const bool bDrawn = bVisible && Head.bGrounded && !bAtCamera;
		if (bDrawn && !Head.bLookedForStreetLight)
		{
			// Once, now that the cells around it are loaded: the details layer's light there, if any, carries its lenses.
			Head.bLookedForStreetLight = true;
			BorrowStreetLight(Head, *Pole, LensOf(Head.Shown));
		}
		if (Lamp->IsVisible() != bDrawn)
		{
			Lamp->SetVisibility(bDrawn);
			Pole->SetVisibility(bDrawn);
			if (UStaticMeshComponent* Twin = Head.Twin.Get())
			{
				Twin->SetVisibility(bDrawn);
			}
		}
		const EGTPLight Light = Lights.LightFor(Head.Lane, Now);
		if (Light != Head.Shown)
		{
			Head.Shown = Light;
			PutDiscs(Head, LensOf(Light));
			PaintDiscs(Head);
		}
		else if (bGlowMoved)
		{
			PaintDiscs(Head);
		}
	}
}

bool AGTPTrafficNetwork::FindCrossedCars(const FVector& Location, const FVector& WalkDirection, float RadiusCm, int32& OutJunction, int32& OutGroup) const
{
	const int32* Nearest = nullptr;
	double Best = FMath::Square(static_cast<double>(RadiusCm));
	for (const TPair<int32, FVector>& Centre : JunctionCentres)
	{
		const double D = FVector::DistSquared2D(Centre.Value, Location);
		if (D < Best)
		{
			Best = D;
			Nearest = &Centre.Key;
		}
	}
	const float* Axis = Nearest ? JunctionAxis.Find(*Nearest) : nullptr;
	if (!Axis)
	{
		return false;
	}
	// Walking along group 0's axis crosses group 1's roads, and the other way round.
	const float Walk = FMath::Atan2(static_cast<float>(WalkDirection.Y), static_cast<float>(WalkDirection.X));
	OutJunction = *Nearest;
	OutGroup = FMath::Abs(FMath::Cos(Walk - *Axis)) >= 0.7071f ? 1 : 0;
	return true;
}

bool AGTPTrafficNetwork::IsWalkAllowed(const FVector& Location, const FVector& WalkDirection, float JunctionRadiusCm) const
{
	int32 Junction = INDEX_NONE;
	int32 Crossed = 0;
	return !bTrafficLights || !FindCrossedCars(Location, WalkDirection, JunctionRadiusCm, Junction, Crossed) || Lights.WalkAllowed(Junction, Crossed, GetLightTime());
}

float AGTPTrafficNetwork::SecondsOfRedAcross(const FVector& Location, const FVector& WalkDirection, float JunctionRadiusCm) const
{
	int32 Junction = INDEX_NONE;
	int32 Crossed = 0;
	return bTrafficLights && FindCrossedCars(Location, WalkDirection, JunctionRadiusCm, Junction, Crossed) ? Lights.SecondsOfRed(Junction, Crossed, GetLightTime()) : -1.f;
}

float AGTPTrafficNetwork::GapAlongLanes(const UGTPAIDriverComponent* Driver, float MaxMetres, const AActor** OutWho) const
{
	const int32 Lane = Driver ? Driver->GetLane() : INDEX_NONE;
	if (!Lanes.IsValidIndex(Lane))
	{
		return -1.f;
	}
	auto Length = [this](int32 L, int32 From, int32 To)
	{
		const TArray<FVector>& P = Lanes[L].Points;
		double Sum = 0.0;
		for (int32 K = FMath::Max(From, 0); K < To && K + 1 < P.Num(); ++K)
		{
			Sum += FVector::Dist2D(P[K], P[K + 1]);
		}
		return static_cast<float>(Sum) * CmToM;
	};
	const int32 Next = Driver->GetNextLane();
	const int32 Mine = Driver->GetLanePoint();
	float Best = -1.f;
	for (const TWeakObjectPtr<UGTPAIDriverComponent>& Weak : AIDrivers)
	{
		const UGTPAIDriverComponent* Other = Weak.Get();
		if (!Other || Other == Driver || !Other->IsComponentTickEnabled())
		{
			continue;
		}
		float Along = -1.f;
		if (Other->GetLane() == Lane && Other->GetLanePoint() > Mine)
		{
			Along = Length(Lane, Mine, Other->GetLanePoint());
		}
		else if (Next != INDEX_NONE && Other->GetLane() == Next)
		{
			Along = Length(Lane, Mine, Lanes[Lane].Points.Num() - 1) + Length(Next, 0, Other->GetLanePoint());
		}
		if (Along >= 0.f && Along < MaxMetres)
		{
			// Lane points are car centres: keep a car length between them.
			const float Gap = FMath::Max(0.f, Along - 4.2f);
			if (Best < 0.f || Gap < Best)
			{
				Best = Gap;
				if (OutWho)
				{
					*OutWho = Other->GetOwner();
				}
			}
		}
	}
	return Best;
}

// --- The player's weapon, read when the threat system is off ------------------

namespace
{
	/** The player's weapon: on the character, or on the driver seated in the player's car (drive-by). */
	const UGTPWeaponComponent* PlayerWeapon(const APawn* Player)
	{
		if (const AGTPVehicle* Car = Cast<AGTPVehicle>(Player))
		{
			const ACharacter* Seated = Car->GetDriver();
			return Seated ? Seated->FindComponentByClass<UGTPWeaponComponent>() : nullptr;
		}
		return Player ? Player->FindComponentByClass<UGTPWeaponComponent>() : nullptr;
	}
}

bool AGTPTrafficNetwork::GetPlayerAim(FVector& OutOrigin, FVector& OutDirection) const
{
	const APawn* Player = UGameplayStatics::GetPlayerPawn(this, 0);
	const UGTPWeaponComponent* Weapon = PlayerWeapon(Player);
	if (!Weapon || !Weapon->IsAiming() || !Player->GetController())
	{
		return false;
	}
	OutOrigin = Player->GetActorLocation();
	OutDirection = Player->GetController()->GetControlRotation().Vector();
	return true;
}

void AGTPTrafficNetwork::UpdatePlayerShots(const APawn* Player)
{
	// A magazine that went down since the last tick: shots were fired (a reload raises it).
	const UGTPWeaponComponent* Weapon = PlayerWeapon(Player);
	if (!Weapon)
	{
		LastPlayerMagazine = -1;
		return;
	}
	const int32 Magazine = Weapon->GetMagazine();
	if (LastPlayerMagazine >= 0 && Magazine < LastPlayerMagazine)
	{
		++PlayerShotSerial;
		PlayerShotFrom = Player->GetActorLocation();
		GTP_TRACE(LogGTPTraffic, TEXT("traffic: player fired %d shot(s)"), LastPlayerMagazine - Magazine);
	}
	LastPlayerMagazine = Magazine;
}

// --- Real cars parked along the streets, to steal --------------------------------

void AGTPTrafficNetwork::KeepParkedOff(const FVector& Place, float RadiusCm)
{
	if ((RadiusCm > 0.f) != (NoParkingRadius > 0.f))
	{
		GTP_TRACE(LogGTPTraffic, TEXT("traffic: %s"), RadiusCm > 0.f ? *FString::Printf(TEXT("no car parked within %.0f m of %s"), RadiusCm / 100.f, *Place.ToCompactString()) : TEXT("cars are parked anywhere again"));
	}
	NoParkingPlace = Place;
	NoParkingRadius = RadiusCm;
}

void AGTPTrafficNetwork::UpdateStreetParked(const APawn* Player)
{
	if (StreetParkedWanted < 0)
	{
		int32 Count = NumStreetParked;
		FParse::Value(FCommandLine::Get(), TEXT("StreetParked="), Count);
		StreetParkedWanted = FMath::Max(0, Count);
		GTP_TRACE(LogGTPTraffic, TEXT("traffic: %d street parked cars to steal (-StreetParked=N)"), StreetParkedWanted);
	}
	const int32 Wanted = StreetParkedWanted;
	if (!Player || Wanted == 0 || Lanes.Num() == 0)
	{
		return;
	}
	const FVector PlayerLocation = Player->GetActorLocation();
	// The traffic cars waiting behind something still: the longest wait behind each thing.
	struct FHeldUp
	{
		float Seconds = 0.f;
		const AGTPVehicle* Waiter = nullptr;
	};
	TMap<const AActor*, FHeldUp> HeldUp;
	if (StreetParked.Num() > 0)
	{
		for (const AGTPVehicle* Driven : Cars)
		{
			const UGTPAIDriverComponent* WaitingDriver = IsValid(Driven) ? Driven->FindComponentByClass<UGTPAIDriverComponent>() : nullptr;
			float Waited = 0.f;
			const AActor* Holder = WaitingDriver ? WaitingDriver->GetWaitingFor(Waited) : nullptr;
			if (Holder)
			{
				FHeldUp& Longest = HeldUp.FindOrAdd(Holder);
				if (Waited > Longest.Seconds)
				{
					Longest.Seconds = Waited;
					Longest.Waiter = Driven;
				}
			}
		}
	}
	for (int32 Index = StreetParked.Num() - 1; Index >= 0; --Index)
	{
		AGTPVehicle* Car = StreetParked[Index].Car.Get();
		if (!IsValid(Car))
		{
			StreetParked.RemoveAt(Index);
			continue;
		}
		// Taken by someone, or wrecked: not ours to manage any more.
		if (Car->GetDriver() != nullptr || Car->GetVehicleState() != EGTPVehicleState::Parked || Car->IsWrecked())
		{
			Car->SetParkedAsleep(false);
			StreetParked.RemoveAt(Index);
			continue;
		}
		// In the way of the traffic (StreetParkedBlockSeconds): taken away out of sight, the keeper puts one elsewhere.
		const FHeldUp* Held = StreetParked[Index].bOnRequest ? nullptr : HeldUp.Find(Car);
		if (Held && Held->Seconds >= StreetParkedBlockSeconds)
		{
			if (!IsSeenByPlayer(Car->GetActorLocation()))
			{
				++StreetParkedTakenForBlocking;
				GTP_TRACE(LogGTPTraffic, TEXT("traffic: street parked %s taken away out of sight, in the way: %s waited %.0f s behind it (%d so far)"),
					*Car->GetName(), *GetNameSafe(Held->Waiter), Held->Seconds, StreetParkedTakenForBlocking);
				Car->Destroy();
				StreetParked.RemoveAt(Index);
				continue;
			}
			if (!StreetParked[Index].bBlockLogged)
			{
				StreetParked[Index].bBlockLogged = true;
				GTP_TRACE(LogGTPTraffic, TEXT("traffic: street parked %s in the way (%s waited %.0f s behind it), kept while in view"),
					*Car->GetName(), *GetNameSafe(Held->Waiter), Held->Seconds);
			}
		}
		const float Distance = static_cast<float>(FVector::Dist2D(Car->GetActorLocation(), PlayerLocation));
		if (!StreetParked[Index].bOnRequest && IsNoParking(Car->GetActorLocation()) && (Distance > 8000.f || !IsSeenByPlayer(Car->GetActorLocation())))
		{
			GTP_TRACE(LogGTPTraffic, TEXT("traffic: street parked %s taken away, where a mission's car pulls out, %.0f m from the player"), *Car->GetName(), Distance / 100.f);
			Car->Destroy();
			StreetParked.RemoveAt(Index);
			continue;
		}
		bool bAsleep = Distance > StreetParkedWakeDistance;
		if (!bAsleep && Car->IsParkedAsleep())
		{
			// Waking inside another car (traffic brushing a kinematic parked car) makes Chaos push
			// the two apart at hundreds of km/h: stays asleep until the other one has gone.
			if (const AActor* Inside = FindCarAt(Car, Car->GetActorTransform()))
			{
				bAsleep = true;
				if (!StreetParked[Index].bWakeBlocked)
				{
					GTP_TRACE(LogGTPTraffic, TEXT("traffic: %s stays asleep, %s stands in it"), *Car->GetName(), *Inside->GetName());
				}
			}
			StreetParked[Index].bWakeBlocked = bAsleep;
		}
		Car->SetParkedAsleep(bAsleep);
		if (Distance > StreetParkedRemoveDistance && !IsSeenByPlayer(Car->GetActorLocation()))
		{
			Car->Destroy();
			StreetParked.RemoveAt(Index);
		}
	}
	const double Now = GetWorld()->GetTimeSeconds();
	if (StreetParked.Num() >= Wanted || Now < NextStreetParkedTime)
	{
		return;
	}
	// One a second, out of sight, 50 to 110 m away: a point of a lane in that ring (a random
	// direction mostly fell inside building blocks, with no lane within 15 m: 17 misses in a run).
	NextStreetParkedTime = Now + 1.0;
	LanesInRing(PlayerLocation, 6000.f, 9500.f, StreetParkedLanes);
	if (StreetParkedLanes.Num() == 0)
	{
		return;
	}
	FVector Near = PlayerLocation;
	for (int32 Try = 0; Try < 8; ++Try)
	{
		const TArray<FVector>& Points = Lanes[StreetParkedLanes[Random.RandRange(0, StreetParkedLanes.Num() - 1)]].Points;
		const FVector& Point = Points[Random.RandRange(0, Points.Num() - 1)];
		const double Distance = FVector::Dist2D(Point, PlayerLocation);
		if (Distance >= 5000.0 && Distance <= 11000.0 && !IsNoParking(Point))
		{
			Near = Point;
			break;
		}
	}
	if (Near == PlayerLocation)
	{
		return;
	}
	AGTPVehicle* Car = SpawnParkedVehicle(TEXT("GTPStreetParked"), Near, 1500.f, nullptr, true);
	if (!Car)
	{
		++StreetParkedMisses;
		return;
	}
	if (FVector::Dist2D(Car->GetActorLocation(), PlayerLocation) < 4000.f || IsSeenByPlayer(Car->GetActorLocation()) || IsNoParking(Car->GetActorLocation()))
	{
		// Popped up close or in view, or where a mission's car pulls out: no.
		Car->Destroy();
		return;
	}
	Car->bLocked = Random.FRand() < StreetParkedLockedShare;
	Car->bAlarm = Car->bLocked && Random.FRand() < StreetParkedAlarmShare;
	Car->SetParkedAsleep(true);
	StreetParked.Add({Car, Now});
	GTP_TRACE(LogGTPTraffic, TEXT("traffic: street parked %s%s%s (%d/%d, %d spots missed so far)"), *Car->GetName(), Car->bLocked ? TEXT(" locked") : TEXT(""),
		Car->bAlarm ? TEXT(" alarm") : TEXT(""), StreetParked.Num(), Wanted, StreetParkedMisses);
}

// --- Crashes between traffic cars (GTPIncidentLogic.h) ----------------------------

void AGTPTrafficNetwork::UpdateIncidents(const APawn* Player)
{
	for (int32 Index = IncidentCars.Num() - 1; Index >= 0; --Index)
	{
		AGTPVehicle* Car = IncidentCars[Index].Get();
		if (!IsValid(Car) || Car->HasAIDriver() || (Car->GetDriver() && Car->GetDriver()->IsPlayerControlled()))
		{
			IncidentCars.RemoveAt(Index);
			continue;
		}
		// Left in the street (the driver ran): taken away far out of sight.
		if (!Car->GetDriver() && Player && FVector::Dist2D(Car->GetActorLocation(), Player->GetActorLocation()) > StreetParkedRemoveDistance
			&& !IsSeenByPlayer(Car->GetActorLocation()))
		{
			Car->Destroy();
			IncidentCars.RemoveAt(Index);
		}
	}
}

// --- Cars left in the street by a driver who ran (GTPLeftCars.h) -------------------

namespace
{
	GTPLeftCars::FCar LeftCarState(const AGTPVehicle& Car)
	{
		GTPLeftCars::FCar Out;
		const ACharacter* InIt = Car.GetDriver();
		Out.bDrivenAgain = Car.HasAIDriver();
		Out.bPlayers = Car.IsPlayerControlled() || (InIt && InIt->IsPlayerControlled()) || Car.GetVehicleState() == EGTPVehicleState::Entering
			|| (!Out.bDrivenAgain && Car.GetVehicleState() == EGTPVehicleState::Driven);
		Out.bWrecked = Car.IsWrecked();
		Out.bEmpty = !InIt && Car.GetVehicleState() == EGTPVehicleState::Parked;
		return Out;
	}
}

void AGTPTrafficNetwork::NoteLeftAtArrest(AGTPVehicle* Car)
{
	static const bool bKeepArrestCars = FParse::Param(FCommandLine::Get(), TEXT("KeepArrestCars"));
	if (bKeepArrestCars || !IsValid(Car) || !GetWorld() || Car->ActorHasTag(TEXT("GTPPolice")))
	{
		return;
	}
	ArrestCars.Add({Car, GetWorld()->GetTimeSeconds()});
}

void AGTPTrafficNetwork::UpdateLeftCars(const APawn* Player)
{
	// The car of an arrest: the player is still getting out when it is noted, and it is his until he is out.
	for (int32 Index = ArrestCars.Num() - 1; Index >= 0; --Index)
	{
		AGTPVehicle* Arrested = ArrestCars[Index].Car.Get();
		const bool bOut = IsValid(Arrested) && LeftCarState(*Arrested).bEmpty;
		if (bOut && !LeftCars.ContainsByPredicate([Arrested](const FLeftCar& Left) { return Left.Car.Get() == Arrested; }))
		{
			LeftCars.Add({Arrested, GetWorld()->GetTimeSeconds()});
			++LeftCarsNoted;
			GTP_TRACE(LogGTPTraffic, TEXT("traffic: %s, the car the player was arrested in, stays at %s until he is %.0f m away and does not see it"),
				*Arrested->GetName(), *Arrested->GetActorLocation().ToCompactString(), LeftCarRemoveDistance * CmToM);
		}
		if (bOut || !IsValid(Arrested) || GetWorld()->GetTimeSeconds() - ArrestCars[Index].Since > 15.0)
		{
			ArrestCars.RemoveAt(Index);
		}
	}
	for (int32 Index = LeftCars.Num() - 1; Index >= 0; --Index)
	{
		AGTPVehicle* Car = LeftCars[Index].Car.Get();
		if (!IsValid(Car))
		{
			LeftCars.RemoveAt(Index);
			continue;
		}
		// The cars of a crash have their own rule (their driver may come back and drive on).
		if (IncidentCars.Contains(Car))
		{
			continue;
		}
		GTPLeftCars::FCar State = LeftCarState(*Car);
		State.ToPlayerM = Player ? static_cast<float>(FVector::Dist2D(Car->GetActorLocation(), Player->GetActorLocation())) * CmToM : 0.f;
		State.bSeenByPlayer = !Player || IsSeenByPlayer(Car->GetActorLocation());
		const GTPLeftCars::EFate Fate = GTPLeftCars::Fate(State, LeftCarRemoveDistance * CmToM);
		if (Fate == GTPLeftCars::EFate::Forget)
		{
			LeftCars.RemoveAt(Index);
		}
		else if (Fate == GTPLeftCars::EFate::TakeAway)
		{
			TakeLeftCarAway(Car, TEXT("far from the player and out of sight"));
		}
	}
}

bool AGTPTrafficNetwork::IsLeftInTheStreet(const AGTPVehicle* Car) const
{
	if (!IsValid(Car) || !(IncidentCars.ContainsByPredicate([Car](const TWeakObjectPtr<AGTPVehicle>& Left) { return Left.Get() == Car; })
		|| LeftCars.ContainsByPredicate([Car](const FLeftCar& Left) { return Left.Car.Get() == Car; })))
	{
		return false;
	}
	const GTPLeftCars::FCar State = LeftCarState(*Car);
	return State.bEmpty && !State.bDrivenAgain && !State.bPlayers && !State.bWrecked;
}

bool AGTPTrafficNetwork::TakeLeftCarAway(AGTPVehicle* Car, const TCHAR* Why)
{
	if (!IsLeftInTheStreet(Car))
	{
		return false;
	}
	double Since = -1.0;
	const int32 At = LeftCars.IndexOfByPredicate([Car](const FLeftCar& Left) { return Left.Car.Get() == Car; });
	if (At != INDEX_NONE)
	{
		Since = LeftCars[At].Since;
		LeftCars.RemoveAt(At);
	}
	IncidentCars.Remove(Car);
	const APawn* Player = UGameplayStatics::GetPlayerPawn(this, 0);
	++LeftCarsTaken;
	GTP_TRACE(LogGTPTraffic, TEXT("traffic: %s, left in the street by its driver %.0f s ago (-1 = after a crash), taken away %.0f m from the player: %s (%d taken away so, %d car(s) lost their driver since the start, %d on the list now)"),
		*Car->GetName(), Since < 0.0 ? -1.0 : GetWorld()->GetTimeSeconds() - Since,
		Player ? FVector::Dist2D(Car->GetActorLocation(), Player->GetActorLocation()) * CmToM : -1.0, Why, LeftCarsTaken, LeftCarsNoted, LeftCars.Num());
	Car->Destroy();
	return true;
}

void AGTPTrafficNetwork::NotifyTrafficCrash(AGTPVehicle* A, AGTPVehicle* B, float SpeedChange)
{
	static const bool bIncidents = []
	{
		int32 Switch = 1;
		FParse::Value(FCommandLine::Get(), TEXT("TrafficIncidents="), Switch);
		return Switch != 0;
	}();
	const APawn* Player = UGameplayStatics::GetPlayerPawn(this, 0);
	if (!bIncidents || !A || !B || !Player || SpeedChange < IncidentMinSpeedChange || IncidentCars.Num() >= MaxIncidents * 2
		|| !A->HasAIDriver() || !B->HasAIDriver() || IncidentCars.Contains(A) || IncidentCars.Contains(B)
		|| FVector::Dist2D(A->GetActorLocation(), Player->GetActorLocation()) > IncidentRange)
	{
		return;
	}
	UGTPAIDriverComponent* DriverA = A->FindComponentByClass<UGTPAIDriverComponent>();
	UGTPAIDriverComponent* DriverB = B->FindComponentByClass<UGTPAIDriverComponent>();
	ACharacter* PersonA = A->GetDriver();
	ACharacter* PersonB = B->GetDriver();
	// Traffic of this network only: police and mission drivers have their own rules.
	if (A->ActorHasTag(TEXT("GTPPolice")) || B->ActorHasTag(TEXT("GTPPolice")) || !DriverA || !DriverB
		|| DriverA->GetNetwork() != this || DriverB->GetNetwork() != this)
	{
		return;
	}
	if (DriverA->IsGhost() || DriverB->IsGhost() || !PersonA || !PersonB
		|| !Cast<AAIController>(PersonA->GetController()) || !Cast<AAIController>(PersonB->GetController()))
	{
		return;
	}
	const bool bTimidA = DriverA->GetTemperament() == GTPTrafficReact::ETemperament::Timid;
	const bool bTimidB = DriverB->GetTemperament() == GTPTrafficReact::ETemperament::Timid;
	const GTPIncident::FSettings IncidentSettings;
	const GTPIncident::EOutcome Outcome = GTPIncident::PickOutcome(Random.FRand(), SpeedChange, bTimidA || bTimidB, IncidentSettings);
	// The one going faster hit the other.
	const bool bAStruck = FMath::Abs(A->GetSpeedKmh()) >= FMath::Abs(B->GetSpeedKmh());
	AGTPVehicle* Striker = bAStruck ? A : B;
	AGTPVehicle* Struck = bAStruck ? B : A;
	const FVector Where = (A->GetActorLocation() + B->GetActorLocation()) * 0.5;
	GTP_TRACE(LogGTPTraffic, TEXT("traffic incident: %s and %s crashed (%.0f cm/s): %s"), *A->GetName(), *B->GetName(), SpeedChange,
		UTF8_TO_TCHAR(GTPIncident::OutcomeName(Outcome)));
	switch (Outcome)
	{
	case GTPIncident::EOutcome::DriveOn:
		// Shaken, a blast of the horn, and on.
		DriverA->InjectReaction(false, false, true);
		DriverB->InjectReaction(false, false, true);
		return;
	case GTPIncident::EOutcome::HitAndRun:
	{
		Striker->FindComponentByClass<UGTPAIDriverComponent>()->InjectReaction(false, true, false);
		UGTPTrafficArgueComponent::Start(Struck->GetDriver(), Struck, nullptr, this);
		IncidentCars.Add(Struck);
		return;
	}
	case GTPIncident::EOutcome::FleeOnFoot:
		if (SpeedChange >= IncidentSettings.PanicSpeedChange)
		{
			A->AIGetOut(true, Where);
			B->AIGetOut(true, Where);
		}
		else
		{
			// The timid one runs, the other gets out and shouts after them.
			AGTPVehicle* Runner = bTimidA ? A : B;
			AGTPVehicle* Stayer = Runner == A ? B : A;
			ACharacter* RunnerPerson = Runner->GetDriver();
			Runner->AIGetOut(true, Where);
			UGTPTrafficArgueComponent::Start(Stayer->GetDriver(), Stayer, RunnerPerson, this);
		}
		IncidentCars.Add(A);
		IncidentCars.Add(B);
		return;
	case GTPIncident::EOutcome::Argue:
		UGTPTrafficArgueComponent::Start(PersonA, A, PersonB, this);
		UGTPTrafficArgueComponent::Start(PersonB, B, PersonA, this);
		IncidentCars.Add(A);
		IncidentCars.Add(B);
		return;
	}
}

bool AGTPTrafficNetwork::ReclaimCar(AGTPVehicle* Car, ACharacter* Driver)
{
	if (!IsValid(Car) || !IsValid(Driver) || Car->IsWrecked() || Car->GetDriver() || Car->GetVehicleState() != EGTPVehicleState::Parked)
	{
		return false;
	}
	UGTPAIDriverComponent* AIDriver = Car->FindComponentByClass<UGTPAIDriverComponent>();
	int32 Lane = INDEX_NONE, Point = 0;
	if (!AIDriver || !FindNearestLane(Car->GetActorLocation(), static_cast<float>(Car->GetActorRotation().Yaw), 800.f, Lane, Point))
	{
		return false;
	}
	Car->SeatOccupant(Driver);
	if (!Car->HasAIDriver())
	{
		return false;
	}
	AIDriver->Start(this, Lane, Point);
	Cars.AddUnique(Car);
	IncidentCars.Remove(Car);
	GTP_TRACE(LogGTPTraffic, TEXT("traffic incident: %s back in %s, drives on from lane %d"), *Driver->GetName(), *Car->GetName(), Lane);
	return true;
}

// --- MassTraffic switch (module GTPMass) -------------------------------------------

bool AGTPTrafficNetwork::IsMassTrafficRequested()
{
	FString Mode;
	return FParse::Value(FCommandLine::Get(), TEXT("Traffic="), Mode) && Mode.Equals(TEXT("mass"), ESearchCase::IgnoreCase);
}

bool AGTPTrafficNetwork::IsMassTrafficWanted(const UWorld* World)
{
	if (!World || !IsMassTrafficRequested() || !FModuleManager::Get().IsModuleLoaded(TEXT("MassTraffic")))
	{
		return false;
	}
	static const FName SpawnerTag(TEXT("GTPMassTraffic"));
	for (TActorIterator<AActor> It(World); It; ++It)
	{
		if (It->ActorHasTag(SpawnerTag))
		{
			return true;
		}
	}
	return false;
}

AGTPVehicle* AGTPTrafficNetwork::SpawnStreetParkedNear(const FVector& Near, float RadiusCm, bool bLocked, bool bAlarm)
{
	// Widens the search twice before giving up (a scripted run must not wait on one bad spot).
	AGTPVehicle* Car = nullptr;
	for (float Radius = RadiusCm; !Car && Radius <= RadiusCm * 4.f; Radius *= 2.f)
	{
		Car = SpawnParkedVehicle(TEXT("GTPStreetParked"), Near, Radius, nullptr, Radius < RadiusCm * 4.f);
	}
	if (!Car)
	{
		return nullptr;
	}
	Car->bLocked = bLocked;
	Car->bAlarm = bAlarm;
	FStreetParked Placed;
	Placed.Car = Car;
	Placed.Born = GetWorld()->GetTimeSeconds();
	Placed.bOnRequest = true;
	StreetParked.Add(Placed);
	GTP_TRACE(LogGTPTraffic, TEXT("traffic: street parked %s placed on request%s%s"), *Car->GetName(), bLocked ? TEXT(" locked") : TEXT(""),
		bAlarm ? TEXT(" alarm") : TEXT(""));
	return Car;
}
