#pragma once

#include "CoreMinimal.h"

class AActor;
class UPrimitiveComponent;
class USkeletalMeshComponent;
class UTexture;

/**
 * Makes a groom of the player's visual look as its own style was made, and holds it at one level of detail.
 *
 * The visual is a copy of another character's blueprint, which leaves two things on the hair that are not the
 * style's: the materials of that character's hair (another cut's outline on the coarse levels), and a table in the
 * blueprint's LOD sync that turns the body's level 2 into the hair's level 5, a smooth cap, four metres from the
 * camera. The hair gets its own materials back, in the colour it had, the scalp under it is painted in that colour,
 * and the LOD sync lets go of it. Safe to call again; what it did is logged the first time, the level every time, with
 * the head materials of the level of detail drawn at that moment and the texture each of them really holds.
 *
 * Scalp, when given, is the short hair painted on the head in place of the style's own: the short sides and the nape
 * of PulledBack are a stubble at 8 to 20 % of the hair's colour, a bare skull from the player's camera.
 */
void GTPDressPlayerHair(AActor* Visual, UPrimitiveComponent* Groom, UObject* GroomAsset, int32 ForcedLOD, UTexture* Scalp);

/**
 * Sinks the shoulders of the player's head mesh under his clothes. A crowd head goes down to the shoulders, and its
 * material pulls that part in along its normals (NeckOffset, -2 cm as made): not enough when he bends, the skin comes
 * through the sweater. Cm is the depth asked for; 0 or less leaves the material as made. The neck above the collar
 * does not move.
 */
void GTPTuckPlayerNeck(AActor* Visual, float Cm);

/**
 * The same, by his pose: RestCm upright with the arms hanging, ArmsUpCm once one of them is held out (a punch, the guard,
 * the gun), for the shoulder of the head mesh then turns with the arm and its skin came through the sweater, and BentCm
 * once the back is bent (crouched), when the top of the back came through at the collar. The deepest wins. Pose: a mesh
 * with the bones of the arms and the back. Shown: the depth on the materials now, kept by the caller (negative: not set yet).
 */
void GTPTuckNeckForPose(const AActor* Visual, const USkeletalMeshComponent* Pose, float RestCm, float ArmsUpCm, float BentCm, float& Shown);

/**
 * The bones that a body no longer poses at its level of detail and that its head still hangs from are placed from their
 * parents, for everybody (a.UseSafeMeshPoseIndices, DefaultEngine.ini); -FreshShoulders=0: left where they were, as until
 * 24 December. Says in the log which it is.
 */
void GTPPlaceFollowerBones();
