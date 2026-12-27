#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "GTPLetGo.h"
#include "GTPDroppedThing.generated.h"

class UStaticMeshComponent;

/**
 * A bag or a phone somebody let go of: it falls (GTPLetGo.h), lies there, and goes away once nobody looks. No collision:
 * people and cars pass over it.
 */
UCLASS(Transient, NotPlaceable)
class GRANTHEFTPRALINE_API AGTPDroppedThing : public AActor
{
	GENERATED_BODY()

public:
	AGTPDroppedThing();

	/**
	 * Drops copies of Pieces from where they are; the first one is the thing, the others go with it. GroundZ: the ground
	 * under it. Drift: the speed it had with him. Away: the side it topples to. Middle: the middle of the thing in the
	 * first piece's own space, X down along it and Z its thin side. False when the street has enough of them.
	 */
	static bool Drop(UWorld* World, const TArray<UStaticMeshComponent*>& Pieces, const GTPLetGo::FThing& Thing, float GroundZ, const FVector& Drift, const FVector& Away,
		const FTransform& Middle = FTransform::Identity);

	virtual void Tick(float DeltaTime) override;

private:
	/** At most so many in the street. */
	static constexpr int32 Most = 16;

	void Place();
	void LeaveUnseen();

	UPROPERTY(Transient)
	TArray<TObjectPtr<UStaticMeshComponent>> Copies;

	GTPLetGo::FThing Kind;
	/** How it was held, and how it is once upright (or flat). */
	FVector Start = FVector::ZeroVector;
	FQuat Held = FQuat::Identity;
	FQuat Straight = FQuat::Identity;
	FVector Speed = FVector::ZeroVector;
	/** The way it topples, level. */
	FVector Over = FVector::ForwardVector;
	float Ground = 0.f;
	float Age = 0.f;
	FTimerHandle LeaveTimer;
};
