#pragma once

#include "CoreMinimal.h"
#include "UObject/Object.h"
#include "GTPWeaponLogic.h"
#include "GTPWeaponWheel.h"
#include "GTPCombatInput.generated.h"

class APlayerController;
class UInputAction;
class UInputMappingContext;
class UGTPWeaponComponent;
class UGTPCombatMeleeComponent;
struct FInputActionValue;

/**
 * The player's combat inputs (ADR-0011), built in code like the vehicle inputs so no
 * input asset is needed: aim, fire, reload, the weapon wheel, swap shoulder, dodge.
 * On foot the wheel's key (Tab, left bumper) tapped takes the weapon out or puts it away; held,
 * it opens the wheel (GTPWeaponWheel.h): the game slows down, the mouse or the right stick
 * chooses, letting go takes. 1, 2, 3 are the slots of the wheel.
 * With no gun drawn, fire punches and aim guards. On foot the context is IMC_Combat;
 * at the wheel IMC_Combat_Vehicle (aim: right mouse or left bumper, fire: left mouse, and
 * the right bumper only while aiming). One key does one thing at a time: a key that means
 * something else on foot (Space and X jump, B crouches) or at the wheel (the right bumper)
 * is taken over, and consumed, only by a context added for that moment: IMC_Combat_Fight
 * while aiming or guarding (dodge), IMC_Combat_Gun while a gun is drawn (reload). Remapping is the interface
 * thread's (Enhanced Input user settings over these actions).
 */
UCLASS()
class GRANTHEFTPRALINE_API UGTPCombatInput : public UObject
{
	GENERATED_BODY()

public:
	/** Builds the actions and binds them on the controller's input component (once). */
	void Bind(APlayerController* Controller);

	/** On foot, at the wheel (drive-by), or neither (dead, cutscene). */
	enum class EMode : uint8 { None, OnFoot, Driving };

	/** Adds or removes the mapping contexts for the mode. */
	void UpdateContext(EMode Mode);

	UPROPERTY(Transient)
	TObjectPtr<UInputAction> Aim;
	UPROPERTY(Transient)
	TObjectPtr<UInputAction> Fire;
	UPROPERTY(Transient)
	TObjectPtr<UInputAction> ReloadAction;
	UPROPERTY(Transient)
	TObjectPtr<UInputAction> Holster;
	UPROPERTY(Transient)
	TObjectPtr<UInputAction> Shoulder;
	UPROPERTY(Transient)
	TObjectPtr<UInputAction> DodgeAction;
	/** Next or previous weapon (mouse wheel); with the weapon wheel's key down, next or previous slot. */
	UPROPERTY(Transient)
	TObjectPtr<UInputAction> NextWeapon;
	UPROPERTY(Transient)
	TObjectPtr<UInputAction> PrevWeapon;
	/** Tab or the left bumper, on foot: tapped or held (GTPWeaponWheel.h). */
	UPROPERTY(Transient)
	TObjectPtr<UInputAction> WheelAction;
	/** 1, 2, 3: a slot of the wheel at once. */
	UPROPERTY(Transient)
	TObjectPtr<UInputAction> FirstSlot;
	UPROPERTY(Transient)
	TObjectPtr<UInputAction> SecondSlot;
	UPROPERTY(Transient)
	TObjectPtr<UInputAction> ThirdSlot;
	/** Aim from the gamepad: also snaps to the best target (aim assist, GTPAimAssist). */
	UPROPERTY(Transient)
	TObjectPtr<UInputAction> AimPad;
	/** Drive-by fire on the gamepad's right bumper, only while aiming (it is the handbrake otherwise). */
	UPROPERTY(Transient)
	TObjectPtr<UInputAction> DriveByFire;
	UPROPERTY(Transient)
	TObjectPtr<UInputMappingContext> Context;
	UPROPERTY(Transient)
	TObjectPtr<UInputMappingContext> VehicleContext;
	UPROPERTY(Transient)
	TObjectPtr<UInputMappingContext> DriveByFireContext;
	/** On foot while aiming or guarding: Space and the gamepad's X dodge instead of jumping. */
	UPROPERTY(Transient)
	TObjectPtr<UInputMappingContext> FightContext;
	/** On foot with a gun drawn: the gamepad's B reloads instead of crouching. */
	UPROPERTY(Transient)
	TObjectPtr<UInputMappingContext> GunContext;
	UPROPERTY(Transient)
	TObjectPtr<UInputAction> ReloadPad;

	/** Every frame of play, after the input: the key held, the pointer on the wheel. */
	void TickWheel();
	/** A menu, death, a car: the wheel closes and nothing is taken. */
	void CancelWheel();
	const GTPWeaponWheel::FWheel& GetWheel() const { return Wheel; }
	/** The weapons of slots 1 and up, in order (slot 0 is the fists). */
	const TArray<GTPArsenal::EKind>& GetWheelKinds() const { return WheelKinds; }

	/** Above the on-foot contexts, below nothing that matters: the actions do not consume keys. */
	int32 Priority = 2;
	/** Above the other contexts: while aiming, a key taken over does that and nothing else. */
	int32 DriveByFirePriority = 6;

private:
	UGTPWeaponComponent* GetWeapon() const;
	/** The fists, when no gun is drawn. */
	UGTPCombatMeleeComponent* GetFists() const;
	void OnDodge();
	void OnAimStarted();
	void OnAimEnded();
	void OnFireStarted();
	void OnFireEnded();
	void OnReload();
	void OnHolster();
	void OnShoulder();
	void OnNextWeapon();
	void OnPrevWeapon();
	void OnWheelPressed();
	void OnWheelReleased();
	void OnFirstSlot() { TakeSlot(0); }
	void OnSecondSlot() { TakeSlot(1); }
	void OnThirdSlot() { TakeSlot(2); }
	void ListSlots(const UGTPWeaponComponent& Weapon);
	void TakeSlot(int32 Slot);
	/** The game slowed and the view held while the wheel is open. */
	void ShowWheel(bool bShow);
	void OnAimPadStarted();
	void SetDriveByFireContext(bool bOn);

	TWeakObjectPtr<APlayerController> Owner;
	EMode CurrentMode = EMode::None;
	/** Right mouse or left trigger held on foot. */
	bool bAimHeld = false;

	GTPWeaponWheel::FWheel Wheel;
	GTPWeaponWheel::FSettings WheelSettings;
	TArray<GTPArsenal::EKind> WheelKinds;
	bool bWheelShown = false;
};
