#pragma once

#include "CoreMinimal.h"
#include "GTPPersonAhead.h"

class UWorld;

/**
 * The people of the crowd who are on the road (on a crossing, not those who wait at its kerb), for the drivers of the
 * traffic: a passer-by has no collision, so the sweep ahead of a car goes through him. Told once a frame by the module
 * GTPMass, which this one cannot see.
 */
namespace GTPStreetPeople
{
	GRANTHEFTPRALINE_API void Tell(const UWorld* World, std::vector<GTPPersonAhead::FPerson>&& People);

	/** Metres and metres a second; empty when nobody tells, or for another world. */
	GRANTHEFTPRALINE_API const std::vector<GTPPersonAhead::FPerson>& OnRoad(const UWorld* World);
}
