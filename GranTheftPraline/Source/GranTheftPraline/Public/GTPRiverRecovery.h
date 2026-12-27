#pragma once

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"
#include "GTPRiverRecovery.generated.h"

class AActor;
class AGTPVehicle;
class APawn;

/**
 * What happens in the Rhône (version 0.3). The city generation places, on the
 * water, trigger boxes tagged GTP_RiverRecovery, and on both embankments, at
 * street level and facing land, points tagged GTP_RiverExit
 * (tools/city/riverside.py). A riverbed with collision 2.5 m down keeps
 * anything from falling through the world.
 *
 * - Player on foot: swims (floats) for SwimSeconds, then the screen fades and
 *   the player stands at the nearest exit point.
 * - Car: it sinks and is drowned (wrecked); the player at the wheel is taken
 *   out and brought to the nearest exit the same way; a car nobody drives is
 *   removed after RemoveCarSeconds.
 * Both unless -FallNet=0 is given: with the net (GTPFallGuard.h) the player is back at his last safe place within three
 * seconds, his car with him.
 * No water plugin, no physics volume: plain overlap events, cheap on the M1.
 */
UCLASS(Config = Game)
class GRANTHEFTPRALINE_API UGTPRiverRecovery : public UWorldSubsystem
{
	GENERATED_BODY()

public:
	virtual void OnWorldBeginPlay(UWorld& InWorld) override;
	virtual bool ShouldCreateSubsystem(UObject* Outer) const override;

	/** Nearest exit point to Location; false when the map has none. */
	bool FindExit(const FVector& Location, FTransform& OutExit) const;

	/** True when Location (grown by MarginCm) lies inside a water box. */
	bool IsInWater(const FVector& Location, float MarginCm = 0.f) const;

	/** The level of the water nearest to Near, a box within 1.5 km (cm); false: none. */
	bool FindLevel(const FVector& Near, double& OutZ) const;
	/** The middle of the nearest box of water, at the level of the water; false: the map has none. */
	bool FindWater(const FVector& Near, FVector& OutAt) const;

	/** Actor is out of the water again, put elsewhere: it can fall in once more. */
	void Forget(AActor& Actor) { InWater.Remove(&Actor); }

	/** Car and the driver in it, if the game drives it, are taken out of the world. */
	static void TakeAway(AGTPVehicle& Car);

protected:
	UPROPERTY(Config)
	float SwimSeconds = 4.f;

	/** Time a car takes to sink before the driver is brought ashore (s). */
	UPROPERTY(Config)
	float SinkSeconds = 2.5f;

	UPROPERTY(Config)
	float FadeSeconds = 0.6f;

	UPROPERTY(Config)
	float RemoveCarSeconds = 12.f;

private:
	UFUNCTION()
	void OnEnterWater(AActor* Water, AActor* Other);

	void BringAshore(TWeakObjectPtr<APawn> Pawn);
	void RemoveCar(TWeakObjectPtr<AGTPVehicle> Car);

	TArray<FTransform> Exits;
	TArray<TWeakObjectPtr<AActor>> WaterBoxes;
	/** Actors already handled, so overlaps of several boxes count once. */
	TSet<TWeakObjectPtr<AActor>> InWater;
};
