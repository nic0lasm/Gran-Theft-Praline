#pragma once

#include "CoreMinimal.h"
#include "Components/ActorComponent.h"
#include "GTPCameraModeComponent.generated.h"

class ACameraActor;
class APawn;
class APlayerController;
class FBoolProperty;
class UGTPFollowCameraComponent;

/**
 * Third person / first person switch, owned by the player controller so the
 * chosen mode survives a respawn.
 *
 * Third person is UGTPFollowCameraComponent (docs/gameplay/on-foot-feel.md),
 * or the pawn's own camera (the Game Animation Sample gameplay camera) when
 * that component is disabled in the config. First person blends the view target to a camera actor
 * placed at the head bone and turned with the control rotation; the head is
 * hidden on the player's mesh (bone hide) and the body stays visible. While in
 * first person the character is asked to strafe, so the body faces the camera.
 */
UCLASS(Config = Game, ClassGroup = (Camera), meta = (BlueprintSpawnableComponent))
class GRANTHEFTPRALINE_API UGTPCameraModeComponent : public UActorComponent
{
	GENERATED_BODY()

public:
	UGTPCameraModeComponent();

	UFUNCTION(BlueprintCallable, Category = "Camera")
	void ToggleCameraMode();

	UFUNCTION(BlueprintCallable, Category = "Camera")
	void SetFirstPerson(bool bEnable, bool bInstant = false);

	UFUNCTION(BlueprintPure, Category = "Camera")
	bool IsFirstPerson() const { return bFirstPerson; }

	/**
	 * Called by the controller after it possesses a pawn: re-applies the current mode. Out of a car it is the one he had on
	 * foot: the view from the driver's seat stays with the cars (-ExitView=0: it followed him on foot, as until 25 December).
	 */
	void HandlePawnChanged(APawn* NewPawn);

	/**
	 * The sample character's "body faces the view" switch (CharacterInputState.WantsToStrafe, a Blueprint struct):
	 * the property and the struct it is in, nullptr on another character. UGTPFootResponseComponent sets it too.
	 */
	static FBoolProperty* FindWantsToStrafe(APawn* Pawn, void*& OutState);

	/** Any switch of that struct by the readable start of its name ("WantsToAim"); nullptr, silently, when there is none. */
	static FBoolProperty* FindInputFlag(APawn* Pawn, const TCHAR* Prefix, void*& OutState);

	virtual void TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction) override;

protected:
	virtual void EndPlay(const EEndPlayReason::Type EndPlayReason) override;

	UPROPERTY(Config, EditAnywhere, Category = "First person")
	float FirstPersonFOV = 90.f;

	/** Seconds between the two views on foot. 0 cuts: any longer, the view flies through his neck and shows the inside of his body. */
	UPROPERTY(Config, EditAnywhere, Category = "First person")
	float BlendTime = 0.f;

	/** Blend from the car's chase camera to the on-foot camera after leaving a car, in seconds. */
	UPROPERTY(Config, EditAnywhere, Category = "Third person")
	float ExitVehicleBlendTime = 0.5f;

	/** Bone whose geometry is hidden in first person (its children are hidden too). */
	UPROPERTY(Config, EditAnywhere, Category = "First person")
	FName HeadBoneName = TEXT("head");

	/** Offset from the head bone, in the control rotation frame (X forward, Z up), in cm. */
	UPROPERTY(Config, EditAnywhere, Category = "First person")
	FVector EyeOffset = FVector(12.f, 0.f, 6.f);

private:
	APlayerController* GetPlayerController() const;
	UGTPFollowCameraComponent* GetFollowCamera() const;
	void UseThirdPersonView(APlayerController* PC, APawn* Pawn, float Blend);
	void ApplyToPawn(APawn* Pawn, bool bEnable);
	void UpdateFirstPersonCamera();
	static void SetWantsToStrafe(APawn* Pawn, bool bWants, bool& bOutPrevious);

	UPROPERTY(Transient)
	TObjectPtr<ACameraActor> FirstPersonCamera;

	TWeakObjectPtr<APawn> AppliedPawn;
	bool bFirstPerson = false;
	bool bPreviousWantsToStrafe = false;
	bool bLastPawnWasVehicle = false;
	/** The view he had on foot when he took the car, and the one he last chose in a car: each comes back where it was chosen. */
	bool bInCar = false;
	bool bFirstPersonOnFoot = false;
	bool bInteriorInCars = false;
};
