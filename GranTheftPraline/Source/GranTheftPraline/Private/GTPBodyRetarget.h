#pragma once

#include "CoreMinimal.h"

class AActor;
class APawn;
class UAnimInstance;
class USkeletalMeshComponent;

/** The runtime retarget of the hero's visual (GTPGameMode.cpp), for any other body posed from a mannequin. */
namespace GTPBodyRetarget
{
	/** Points the retarget blueprint of a body at the mesh that poses it and at the retargeter; returns the settings it changed. */
	int32 Point(UAnimInstance* Anim, USkeletalMeshComponent* Source, UObject* Retargeter);

	/** Gives the blueprint the controllers its graph reads; returns how many were filled. */
	int32 FillControllers(UAnimInstance* Anim, AActor* Visual, APawn* Pawn);
}
