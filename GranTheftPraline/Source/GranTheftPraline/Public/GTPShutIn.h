#pragma once

#include "CoreMinimal.h"
#include "GTPShutInLogic.h"
#include "Subsystems/WorldSubsystem.h"
#include "GTPShutIn.generated.h"

class ACharacter;
class UPrimitiveComponent;

/**
 * Nobody stays shut in between standing cars. When the player on foot pushes and none of the sixteen ways round him is
 * free, the traffic cars among what stops him back off if they have the room (UGTPAIDriverComponent::MakeRoom); if he is
 * still there two seconds later, the cars that touch him (traffic, parked, police, wrecks) stop blocking people until
 * he is out of them. Rules in GTPShutInLogic.h. Lines "shut in: ..."; -ShutInGuard=0 switches it off.
 */
UCLASS()
class GRANTHEFTPRALINE_API UGTPShutInGuard : public UTickableWorldSubsystem
{
	GENERATED_BODY()

public:
	virtual bool ShouldCreateSubsystem(UObject* Outer) const override;
	virtual void Tick(float DeltaTime) override;
	virtual TStatId GetStatId() const override;

	/** How many times the cars had to let him through, since the start. */
	int32 GetTimesOpened() const { return TimesOpened; }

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
};
