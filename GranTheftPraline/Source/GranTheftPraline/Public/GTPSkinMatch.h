#pragma once

#include "CoreMinimal.h"

class USkeletalMeshComponent;
class UTexture;

/**
 * The hands in the colour of the face. City Sample's people take their skin from an atlas of twelve tones, the tile
 * chosen by the material parameter AtlasSelector: each head's own material reads its own tile (m_001 = 0, m_002 = 1,
 * m_003 = 2, the same for the women), the bodies' reads tile 0, and Epic's own blueprint sets the head's on the body at
 * run time. Ours did not: two heads out of three had somebody else's hands, dark brown under a light face
 * (hold-up pictures of 2026-12-23). The hero's were put right in his own assets.
 */
namespace GTPSkin
{
	/**
	 * Gives every skin material of Parts (hands, ankles; the garments have none) the tile the face reads. Returns the
	 * materials changed, or -1 when the face reads no tile. OutTile: the face's.
	 */
	GRANTHEFTPRALINE_API int32 MatchToFace(const USkeletalMeshComponent* Face, const TArray<USkeletalMeshComponent*>& Parts, float& OutTile);

	/**
	 * Short hair painted on a head that wears no groom (Scalp, left out when null or of another kind than the head's
	 * own texture), and the shoulders of the head mesh NeckTuckCm under the clothes (0 = as made). Returns the head
	 * materials that took the hair.
	 */
	GRANTHEFTPRALINE_API int32 DressHead(USkeletalMeshComponent* Face, UTexture* Scalp, float Melanin, float NeckTuckCm);
}
