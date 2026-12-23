#include "GTPSkinMatch.h"
#include "Components/SkeletalMeshComponent.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Materials/MaterialInterface.h"

namespace GTPSkin
{
	int32 MatchToFace(const USkeletalMeshComponent* Face, const TArray<USkeletalMeshComponent*>& Parts, float& OutTile)
	{
		const FName TileName(TEXT("AtlasSelector"));
		OutTile = -1.f;
		bool bFound = false;
		for (int32 Slot = 0; Face && !bFound && Slot < Face->GetNumMaterials(); ++Slot)
		{
			const UMaterialInterface* Skin = Face->GetMaterial(Slot);
			bFound = Skin && Skin->GetScalarParameterValue(FHashedMaterialParameterInfo(TileName), OutTile);
		}
		if (!bFound)
		{
			return -1;
		}
		int32 Changed = 0;
		for (USkeletalMeshComponent* Part : Parts)
		{
			for (int32 Slot = 0; Part && Part != Face && Slot < Part->GetNumMaterials(); ++Slot)
			{
				UMaterialInterface* Skin = Part->GetMaterial(Slot);
				float Tile = -1.f;
				if (!Skin || !Skin->GetScalarParameterValue(FHashedMaterialParameterInfo(TileName), Tile) || FMath::IsNearlyEqual(Tile, OutTile))
				{
					continue;
				}
				if (UMaterialInstanceDynamic* Matched = Part->CreateDynamicMaterialInstance(Slot, Skin))
				{
					Matched->SetScalarParameterValue(TileName, OutTile);
					++Changed;
				}
			}
		}
		return Changed;
	}
}
