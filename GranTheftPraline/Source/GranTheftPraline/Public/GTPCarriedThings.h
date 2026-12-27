#pragma once

#include "CoreMinimal.h"
#include "GTPCarry.h"

class UStaticMesh;
class UStaticMeshComponent;

/**
 * The meshes of what people carry (GTPCarry.h): City Sample's backpacks, handbags, briefcase and phone, when the project
 * has them (tools/pedestrians/bags_files.txt), and a paper bag made here. CrowdBags=0: the boxes of before, no backpack.
 */
namespace GTPCarriedThings
{
/** On everything worn or held that is not a garment: whoever dyes the clothes leaves it alone. */
GRANTHEFTPRALINE_API extern const FName Tag;

GRANTHEFTPRALINE_API bool IsOn();

/** Loads them all, once, and adds them to Keep, which has to be a UPROPERTY. How many of the pack's there are. */
GRANTHEFTPRALINE_API int32 Prepare(TArray<TObjectPtr<UObject>>& Keep, int32& OutWanted);

/** What is shown for it: a paper bag for the ones the project has not. */
GTPCarry::EHand Shown(GTPCarry::EHand Hand);
const GTPCarry::FHandThing& ShapeOf(GTPCarry::EHand Hand);
UStaticMesh* MeshOf(GTPCarry::EHand Hand);
/** Which: 1 or 2; none for 0, or when the project has it not. */
UStaticMesh* PackOf(int32 Which, bool bWoman, GTPBodyKinds::EBuild Build);
UStaticMesh* Phone();

/** How each lies in a hand whose X goes along the fingers and Z out of the palm. */
FQuat BagInHand();
FQuat PhoneInHand();

/** Gives the bag its colour (0 to 1). */
void Dye(UStaticMeshComponent& Bag, GTPCarry::EHand Hand, float Colour);
} // namespace GTPCarriedThings
