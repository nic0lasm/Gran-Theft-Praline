#pragma once

#include "CoreMinimal.h"
#include "GTPSeat.h"
#include "GTPStreetThings.h"

class UPrimitiveComponent;
class UStaticMesh;
class UWorld;

/**
 * Finds what stands on the pavements around the player (GTPStreetThings.h): the static objects that stop the player
 * too, as high as a knee at least and no bigger than a shelter. One square of the town a frame at most, and a few
 * things a frame, so that no frame pays for a street.
 */
class GTPMASS_API FGTPStreetScan
{
public:
	/** One frame's worth of looking. */
	void Update(const UWorld& World, const FVector& Player, float GroundZ);

	/** The walkways, for each bench to know its own; none: the benches are not looked at (they are walked round all the same). */
	void SetWalkways(const GTPWalk::FGraph* Graph) { Walkways = Graph; }
	/** The benches one can sit on around the player, and how many others were met that have no seat to be read. */
	const std::vector<GTPSeat::FBench>& GetBenches() const { return Benches; }
	int32 GetNoSeat() const { return NoSeat; }

	const GTPStreetThings::FStore& GetStore() const { return Store; }
	/** The slowest frame of it so far (ms). */
	double GetSlowest() const { return Slowest; }

private:
	struct FPending
	{
		GTPStreetThings::FThing Thing;
		float Bottom = 0.f;
		float Top = 0.f;
		bool bBench = false;
		/** Its own height is this many times the one of its mesh. */
		float Size = 1.f;
		TWeakObjectPtr<const UPrimitiveComponent> Component;
	};
	/** A mesh as the player bumps into it, in its own space; not valid: nothing to walk round. */
	FBox ShapeOf(const UStaticMesh& Mesh);
	void Look(const UWorld& World, int32 I, int32 J, float GroundZ);
	/** It stands on the ground people walk on, and stands out of it. */
	static bool StandsOnGround(const UWorld& World, const FPending& Each, float& OutGround);
	/** Reads the heights of a bench across it. False: nothing there to sit on. */
	bool ReadSeat(const UWorld& World, const FPending& Each, float Ground, GTPSeat::FBench& Out);
	/** The meshes whose heights are in the log already. */
	TSet<FString> SaidSeats;

	GTPStreetThings::FStore Store;
	TMap<TWeakObjectPtr<const UStaticMesh>, FBox> Shapes;
	TArray<FPending> Pending;
	std::vector<GTPStreetThings::FThing> Found;
	const GTPWalk::FGraph* Walkways = nullptr;
	std::vector<GTPSeat::FBench> Benches;
	std::vector<GTPSeat::FBench> FoundBenches;
	int32 NoSeat = 0;
	int32 LookingI = 0;
	int32 LookingJ = 0;
	bool bLooking = false;
	double Slowest = 0.0;
};
