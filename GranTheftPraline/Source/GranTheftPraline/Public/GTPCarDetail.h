#pragma once

#include "CoreMinimal.h"

class USkeletalMeshComponent;
class UWorld;

/** The levels of detail of the cars (GTPCarLevels.h), in the engine. -CarLevels=0: as their meshes set them. */
namespace GTPCarDetail
{
/** For each part that draws a car, when it starts: its mesh leaves its finest level sooner. Tells the levels of each mesh once. */
void Prepare(USkeletalMeshComponent* Part);

/** What SetForcedLOD takes for a part of the car the player drives: its finest level if Prepare moved it, else the engine's choice. */
int32 LevelForPlayer(const USkeletalMeshComponent* Part);

/** The "car levels" line of the log: the cars drawn, by level, with their vertices, and those that cast a shadow. */
void Tell(const UWorld& World);
} // namespace GTPCarDetail
