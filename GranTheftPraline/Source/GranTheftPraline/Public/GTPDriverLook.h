#pragma once

#include "CoreMinimal.h"
#include "Components/ActorComponent.h"
#include "GTPDriverLook.generated.h"

class ACharacter;
class AGTPPedestrian;
class AGTPVehicle;
class UAnimInstance;

/** Dresses a person as somebody of the crowd (body, clothes, face, hair). False when nothing could be put on. */
DECLARE_DELEGATE_RetVal_OneParam(bool, FGTPDressPerson, AGTPPedestrian* /*Person*/);

/**
 * What a driver looks like out of the car. A driver is the player's own character class: Epic's white mannequin, whose
 * blueprints walk, run, crouch and fall. Hidden at the wheel, it was seen as it is once out of the car. The mannequin
 * keeps every movement but is not drawn any more, and somebody dressed by the crowd (man or woman, own clothes, face
 * and hair; the uniform for the driver of a police car) follows its pose, by the runtime retarget the hero uses.
 *
 * Put on in AGTPVehicle::ReleaseCharacter, the one way out of a car. The dressed body shows once its pose is right, two
 * or three frames later: never the mannequin, nor a body with its arms out. Goes with the driver. -DriverLook=0: the
 * mannequin, as before 24 December.
 */
UCLASS(ClassGroup = (Vehicle))
class GRANTHEFTPRALINE_API UGTPDriverLookComponent : public UActorComponent
{
	GENERATED_BODY()

public:
	UGTPDriverLookComponent();

	/** Dresses a driver who leaves Car. Nothing for the player, nor for somebody already dressed. */
	static void Wear(ACharacter* Driver, const AGTPVehicle* Car);

	/** Back at the wheel: the dressed body is hidden with the driver. */
	static void Seated(ACharacter* Driver);

	/** Who dresses the civilians: bound by the crowd (GTPMass), which this module does not know. */
	static FGTPDressPerson& Dresser();

	virtual void TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction) override;
	virtual void EndPlay(const EEndPlayReason::Type EndPlayReason) override;

private:
	bool PutOn(ACharacter* Driver, bool bPolice, FString& OutWhy);
	/** The mannequin: posed every frame, drawn nowhere (as the hero's, AGTPGameMode::ApplyPlayerVisual). */
	void HideMannequin(ACharacter* Driver) const;
	void Show(bool bShow);

	UPROPERTY(Transient)
	TObjectPtr<AGTPPedestrian> Look;

	UPROPERTY(Transient)
	TObjectPtr<UObject> Retargeter;

	/** Since the body was put on: it shows when its blueprint has kept our settings for a whole frame. */
	int32 Frames = 0;
	float Age = 0.f;
	bool bReady = false;
	/** Out of sight and far from the player: the driver is taken away. */
	float FarSeconds = 0.f;
};
