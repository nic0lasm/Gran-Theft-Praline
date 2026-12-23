#pragma once

#include "CoreMinimal.h"
#include "GTPShutInLogic.h"
#include "GTPWallTrail.h"
#include "Subsystems/WorldSubsystem.h"
#include "GTPShutIn.generated.h"

class ACharacter;
class APlayerController;
class UCharacterMovementComponent;
class UPrimitiveComponent;

/**
 * Nobody stays shut in between standing cars. When the player on foot pushes and none of the sixteen ways round him is
 * free, the traffic cars among what stops him back off if they have the room (UGTPAIDriverComponent::MakeRoom); if he is
 * still there two seconds later, the cars that touch him (traffic, parked, police, wrecks) stop blocking people until
 * he is out of them. Rules in GTPShutInLogic.h. Lines "shut in: ..."; -ShutInGuard=0 switches it off.
 *
 * Nor in a wall: when he went through one, stands in one, or is shut in by walls alone, he is put back where he last
 * stood free, a step or two behind him. Rules in GTPWallTrail.h. Lines "wall: ...", with the name of what let him in;
 * -WallGuard=0 switches that part off.
 */
UCLASS()
class GRANTHEFTPRALINE_API UGTPShutInGuard : public UTickableWorldSubsystem
{
	GENERATED_BODY()

public:
	virtual bool ShouldCreateSubsystem(UObject* Outer) const override;
	virtual void Initialize(FSubsystemCollectionBase& Collection) override;
	virtual void Tick(float DeltaTime) override;
	virtual TStatId GetStatId() const override;

	/** How many times the cars had to let him through, since the start. */
	int32 GetTimesOpened() const { return TimesOpened; }
	/** How many times he was put back out of a wall, since the start. */
	int32 GetTimesPutBack() const { return TimesPutBack; }

private:
	/** True when no way is free; OutCars: the bodies of the standing cars among what is in the way. */
	bool LookRound(const ACharacter& Character, TArray<UPrimitiveComponent*>& OutCars) const;
	void AskForRoom(const ACharacter& Character, const TArray<UPrimitiveComponent*>& Cars);
	void Open(const ACharacter& Character, const TArray<UPrimitiveComponent*>& Cars);
	/** The opened cars he is out of block people again. */
	void CloseBehind(const ACharacter* Character);

	GTPShutIn::FSettings Settings;
	GTPShutIn::FState State;
	TArray<TWeakObjectPtr<UPrimitiveComponent>> Opened;
	/** Seconds the cars stay open whether he is in them or not: he may have half a metre to go before he is. */
	float OpenLeft = 0.f;
	int32 TimesOpened = 0;

	/** The part about walls, every frame he is on his feet. */
	void WatchWalls(APlayerController& PC, ACharacter& Character, const UCharacterMovementComponent& Movement, float DeltaTime);
	/** A wall between these two places, looked for both ways (a surface may only stop what comes from one side); null without. */
	const UPrimitiveComponent* WallBetween(const ACharacter& Character, const FVector& A, const FVector& B) const;
	/** A wall that stands in his middle, where nothing he touches can be. */
	const UPrimitiveComponent* WallInside(const ACharacter& Character) const;
	/** Nothing there that would stop him, his shape grown by GrowCm. */
	bool StandsFree(const ACharacter& Character, const FVector& At, float GrowCm) const;
	bool PutBack(ACharacter& Character, GTPWallTrail::EWhy Why, const UPrimitiveComponent* Wall);
	/** Beside the nearest lanes, for want of a place he stood at. */
	bool FindStreet(const ACharacter& Character, FVector& OutPlace) const;

	GTPWallTrail::FSettings WallSettings;
	GTPWallTrail::FState WallState;
	GTPWallTrail::FTrail Trail;
	FVector LastPlace = FVector::ZeroVector;
	bool bLastKnown = false;
	bool bWallGuard = true;
	/** Seconds to the next look into his middle, and to the next place asked for. */
	float InsideLookIn = 0.f;
	float KeepLookIn = 0.f;
	TWeakObjectPtr<const UPrimitiveComponent> InsideWall;
	/** The last look round him: no way out, and nothing but walls. */
	bool bWallsAllRound = false;
	int32 TimesPutBack = 0;
};
