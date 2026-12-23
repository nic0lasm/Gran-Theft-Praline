#include "GTPCombatInput.h"

#include "EnhancedInputComponent.h"
#include "EnhancedInputSubsystems.h"
#include "Engine/LocalPlayer.h"
#include "GameFramework/PlayerController.h"
#include "GTPCombat.h"
#include "GTPCombatMelee.h"
#include "GTPLog.h"
#include "GTPWeapon.h"
#include "GameFramework/Pawn.h"
#include "InputAction.h"
#include "InputCoreTypes.h"
#include "InputMappingContext.h"
#include "Kismet/GameplayStatics.h"
#include "Misc/App.h"

namespace
{
	UInputAction* MakeCombatAction(UObject* Outer, const TCHAR* Name, bool bConsume = false)
	{
		UInputAction* Action = NewObject<UInputAction>(Outer, Name, RF_Transient);
		Action->ValueType = EInputActionValueType::Boolean;
		Action->bConsumeInput = bConsume;
		return Action;
	}
}

void UGTPCombatInput::Bind(APlayerController* Controller)
{
	UEnhancedInputComponent* Enhanced = Controller ? Cast<UEnhancedInputComponent>(Controller->InputComponent) : nullptr;
	if (!Enhanced || Owner.Get() == Controller)
	{
		return; // not ready yet (tried again by the subsystem) or already bound
	}
	Owner = Controller;
	CurrentMode = EMode::None;
	if (!Context)
	{
		Aim = MakeCombatAction(this, TEXT("IA_Combat_Aim"));
		Fire = MakeCombatAction(this, TEXT("IA_Combat_Fire"));
		ReloadAction = MakeCombatAction(this, TEXT("IA_Combat_Reload"));
		Holster = MakeCombatAction(this, TEXT("IA_Combat_Holster"));
		Shoulder = MakeCombatAction(this, TEXT("IA_Combat_Shoulder"));
		DodgeAction = MakeCombatAction(this, TEXT("IA_Combat_Dodge"), true);
		ReloadPad = MakeCombatAction(this, TEXT("IA_Combat_ReloadPad"), true);
		NextWeapon = MakeCombatAction(this, TEXT("IA_Combat_NextWeapon"));
		PrevWeapon = MakeCombatAction(this, TEXT("IA_Combat_PrevWeapon"));
		WheelAction = MakeCombatAction(this, TEXT("IA_Combat_Wheel"));
		FirstSlot = MakeCombatAction(this, TEXT("IA_Combat_Slot1"));
		SecondSlot = MakeCombatAction(this, TEXT("IA_Combat_Slot2"));
		ThirdSlot = MakeCombatAction(this, TEXT("IA_Combat_Slot3"));
		AimPad = MakeCombatAction(this, TEXT("IA_Combat_AimPad"));
		DriveByFire = MakeCombatAction(this, TEXT("IA_Combat_DriveByFire"), true);

		Context = NewObject<UInputMappingContext>(this, TEXT("IMC_Combat"), RF_Transient);
		Context->MapKey(Aim, EKeys::RightMouseButton);
		Context->MapKey(AimPad, EKeys::Gamepad_LeftTriggerAxis);
		Context->MapKey(Fire, EKeys::LeftMouseButton);
		Context->MapKey(Fire, EKeys::Gamepad_RightTriggerAxis);
		Context->MapKey(ReloadAction, EKeys::R);
		Context->MapKey(Holster, EKeys::Gamepad_DPad_Down);
		Context->MapKey(Shoulder, EKeys::X);
		Context->MapKey(Shoulder, EKeys::Gamepad_DPad_Left);
		Context->MapKey(NextWeapon, EKeys::MouseScrollDown);
		Context->MapKey(PrevWeapon, EKeys::MouseScrollUp);
		Context->MapKey(WheelAction, EKeys::Tab);
		Context->MapKey(WheelAction, EKeys::Gamepad_LeftShoulder);
		Context->MapKey(FirstSlot, EKeys::One);
		Context->MapKey(SecondSlot, EKeys::Two);
		Context->MapKey(ThirdSlot, EKeys::Three);
		// The same three keys of a French keyboard: the engine names a key by what it types without Shift, & é ".
		Context->MapKey(FirstSlot, EKeys::Ampersand);
		Context->MapKey(SecondSlot, EKeys::E_AccentAigu);
		Context->MapKey(ThirdSlot, EKeys::Quote);

		// At the wheel: the triggers drive, so the gamepad aims with the left bumper.
		VehicleContext = NewObject<UInputMappingContext>(this, TEXT("IMC_Combat_Vehicle"), RF_Transient);
		VehicleContext->MapKey(Aim, EKeys::RightMouseButton);
		VehicleContext->MapKey(AimPad, EKeys::Gamepad_LeftShoulder);
		VehicleContext->MapKey(Fire, EKeys::LeftMouseButton);
		VehicleContext->MapKey(ReloadAction, EKeys::R);
		VehicleContext->MapKey(ReloadAction, EKeys::Gamepad_FaceButton_Left);
		VehicleContext->MapKey(NextWeapon, EKeys::MouseScrollDown);
		VehicleContext->MapKey(PrevWeapon, EKeys::MouseScrollUp);

		DriveByFireContext = NewObject<UInputMappingContext>(this, TEXT("IMC_Combat_DriveByFire"), RF_Transient);
		DriveByFireContext->MapKey(DriveByFire, EKeys::Gamepad_RightShoulder);

		// Alt, B and X used to dodge or reload on top of walking, crouching and jumping: one press did two things.
		FightContext = NewObject<UInputMappingContext>(this, TEXT("IMC_Combat_Fight"), RF_Transient);
		FightContext->MapKey(DodgeAction, EKeys::SpaceBar);
		FightContext->MapKey(DodgeAction, EKeys::Gamepad_FaceButton_Left);
		GunContext = NewObject<UInputMappingContext>(this, TEXT("IMC_Combat_Gun"), RF_Transient);
		GunContext->MapKey(ReloadPad, EKeys::Gamepad_FaceButton_Right);
	}
	{
		Enhanced->BindAction(Aim, ETriggerEvent::Started, this, &UGTPCombatInput::OnAimStarted);
		Enhanced->BindAction(Aim, ETriggerEvent::Completed, this, &UGTPCombatInput::OnAimEnded);
		Enhanced->BindAction(Fire, ETriggerEvent::Started, this, &UGTPCombatInput::OnFireStarted);
		Enhanced->BindAction(Fire, ETriggerEvent::Completed, this, &UGTPCombatInput::OnFireEnded);
		Enhanced->BindAction(ReloadAction, ETriggerEvent::Started, this, &UGTPCombatInput::OnReload);
		Enhanced->BindAction(ReloadPad, ETriggerEvent::Started, this, &UGTPCombatInput::OnReload);
		Enhanced->BindAction(Holster, ETriggerEvent::Started, this, &UGTPCombatInput::OnHolster);
		Enhanced->BindAction(Shoulder, ETriggerEvent::Started, this, &UGTPCombatInput::OnShoulder);
		Enhanced->BindAction(DodgeAction, ETriggerEvent::Started, this, &UGTPCombatInput::OnDodge);
		Enhanced->BindAction(NextWeapon, ETriggerEvent::Started, this, &UGTPCombatInput::OnNextWeapon);
		Enhanced->BindAction(PrevWeapon, ETriggerEvent::Started, this, &UGTPCombatInput::OnPrevWeapon);
		Enhanced->BindAction(WheelAction, ETriggerEvent::Started, this, &UGTPCombatInput::OnWheelPressed);
		Enhanced->BindAction(WheelAction, ETriggerEvent::Completed, this, &UGTPCombatInput::OnWheelReleased);
		Enhanced->BindAction(FirstSlot, ETriggerEvent::Started, this, &UGTPCombatInput::OnFirstSlot);
		Enhanced->BindAction(SecondSlot, ETriggerEvent::Started, this, &UGTPCombatInput::OnSecondSlot);
		Enhanced->BindAction(ThirdSlot, ETriggerEvent::Started, this, &UGTPCombatInput::OnThirdSlot);
		Enhanced->BindAction(AimPad, ETriggerEvent::Started, this, &UGTPCombatInput::OnAimPadStarted);
		Enhanced->BindAction(AimPad, ETriggerEvent::Completed, this, &UGTPCombatInput::OnAimEnded);
		Enhanced->BindAction(DriveByFire, ETriggerEvent::Started, this, &UGTPCombatInput::OnFireStarted);
		Enhanced->BindAction(DriveByFire, ETriggerEvent::Completed, this, &UGTPCombatInput::OnFireEnded);
	}
}

void UGTPCombatInput::UpdateContext(EMode Mode)
{
	APlayerController* Controller = Owner.Get();
	const ULocalPlayer* Player = Controller ? Controller->GetLocalPlayer() : nullptr;
	UEnhancedInputLocalPlayerSubsystem* Input = Player ? Player->GetSubsystem<UEnhancedInputLocalPlayerSubsystem>() : nullptr;
	if (!Input || !Context)
	{
		return;
	}
	// Checked every time (another system may have cleared the contexts on possession).
	CurrentMode = Mode;
	auto Set = [Input](UInputMappingContext* Mapping, bool bOn, int32 InPriority)
	{
		// The keys held at that moment (walking, aiming) go on: they are not to be let go and pressed again.
		FModifyContextOptions Options;
		Options.bIgnoreAllPressedKeysUntilRelease = false;
		if (bOn && !Input->HasMappingContext(Mapping))
		{
			Input->AddMappingContext(Mapping, InPriority, Options);
		}
		else if (!bOn && Input->HasMappingContext(Mapping))
		{
			Input->RemoveMappingContext(Mapping, Options);
		}
	};
	const bool bOnFoot = Mode == EMode::OnFoot;
	if (!bOnFoot)
	{
		bAimHeld = false;
		CancelWheel();
	}
	const UGTPWeaponComponent* Weapon = bOnFoot ? GetWeapon() : nullptr;
	Set(FightContext, bOnFoot && bAimHeld, DriveByFirePriority);
	Set(GunContext, Weapon && Weapon->IsDrawn(), DriveByFirePriority);
	Set(Context, Mode == EMode::OnFoot, Priority);
	Set(VehicleContext, Mode == EMode::Driving, Priority);
	if (Mode != EMode::Driving)
	{
		SetDriveByFireContext(false);
	}
}

void UGTPCombatInput::SetDriveByFireContext(bool bOn)
{
	APlayerController* Controller = Owner.Get();
	const ULocalPlayer* Player = Controller ? Controller->GetLocalPlayer() : nullptr;
	UEnhancedInputLocalPlayerSubsystem* Input = Player ? Player->GetSubsystem<UEnhancedInputLocalPlayerSubsystem>() : nullptr;
	if (!Input || !DriveByFireContext)
	{
		return;
	}
	if (bOn && !Input->HasMappingContext(DriveByFireContext))
	{
		FModifyContextOptions Options;
		Options.bIgnoreAllPressedKeysUntilRelease = false;
		Input->AddMappingContext(DriveByFireContext, DriveByFirePriority, Options);
	}
	else if (!bOn && Input->HasMappingContext(DriveByFireContext))
	{
		FModifyContextOptions Options;
		Options.bIgnoreAllPressedKeysUntilRelease = false;
		Input->RemoveMappingContext(DriveByFireContext, Options);
	}
}

UGTPWeaponComponent* UGTPCombatInput::GetWeapon() const
{
	const APlayerController* Controller = Owner.Get();
	const APawn* Pawn = Controller ? Controller->GetPawn() : nullptr;
	return UGTPWeaponComponent::FindHeld(Pawn); // at the wheel, the seated driver's
}

UGTPCombatMeleeComponent* UGTPCombatInput::GetFists() const
{
	const APlayerController* Controller = Owner.Get();
	const APawn* Pawn = Controller ? Controller->GetPawn() : nullptr;
	return Pawn ? Pawn->FindComponentByClass<UGTPCombatMeleeComponent>() : nullptr;
}

void UGTPCombatInput::OnAimStarted()
{
	UGTPWeaponComponent* Weapon = GetWeapon();
	if (Weapon && Weapon->IsDriveBy())
	{
		// GTA-like: aiming at the wheel takes the gun out at once.
		Weapon->SetDrawn(true);
		Weapon->SetAiming(true);
		SetDriveByFireContext(true);
		return;
	}
	bAimHeld = true;
	if (Weapon && Weapon->IsDrawn())
	{
		Weapon->SetAiming(true);
	}
	else if (UGTPCombatMeleeComponent* Fists = GetFists())
	{
		Fists->SetGuard(true);
	}
}

void UGTPCombatInput::OnAimEnded()
{
	bAimHeld = false;
	SetDriveByFireContext(false);
	if (UGTPWeaponComponent* Weapon = GetWeapon())
	{
		Weapon->SetAiming(false);
		if (Weapon->IsDriveBy())
		{
			Weapon->ReleaseTrigger();
			Weapon->SetDrawn(false); // both hands back on the wheel
		}
	}
	if (UGTPCombatMeleeComponent* Fists = GetFists())
	{
		Fists->SetGuard(false);
	}
}

void UGTPCombatInput::OnFireStarted()
{
	if (Wheel.IsOpen())
	{
		return; // choosing, not shooting
	}
	UGTPWeaponComponent* Weapon = GetWeapon();
	if (Weapon && Weapon->IsDrawn())
	{
		Weapon->PullTrigger();
	}
	else if (UGTPCombatMeleeComponent* Fists = GetFists())
	{
		Fists->Attack();
	}
}

void UGTPCombatInput::OnDodge()
{
	UGTPCombatMeleeComponent* Fists = GetFists();
	const APlayerController* Controller = Owner.Get();
	const APawn* Pawn = Controller ? Controller->GetPawn() : nullptr;
	if (!Fists || !Pawn)
	{
		return;
	}
	if (UGTPWeaponComponent* Weapon = GetWeapon())
	{
		Weapon->CancelReload();
	}
	Fists->Dodge(Pawn->GetLastMovementInputVector());
}

void UGTPCombatInput::OnFireEnded()
{
	if (UGTPWeaponComponent* Weapon = GetWeapon())
	{
		Weapon->ReleaseTrigger();
	}
}

void UGTPCombatInput::OnReload()
{
	if (UGTPWeaponComponent* Weapon = GetWeapon())
	{
		Weapon->Reload();
	}
}

void UGTPCombatInput::OnHolster()
{
	if (UGTPWeaponComponent* Weapon = GetWeapon())
	{
		Weapon->ToggleDrawn();
	}
}

void UGTPCombatInput::OnShoulder()
{
	if (UGTPWeaponComponent* Weapon = GetWeapon())
	{
		Weapon->SwapShoulder();
	}
}

void UGTPCombatInput::OnAimPadStarted()
{
	OnAimStarted();
	UGTPWeaponComponent* Weapon = GetWeapon();
	if (Weapon && Weapon->IsAiming())
	{
		if (UGTPCombatSubsystem* Combat = UGTPCombatSubsystem::Get(Owner.Get()))
		{
			Combat->SnapPlayerAim(Weapon);
		}
	}
}

void UGTPCombatInput::OnNextWeapon()
{
	if (Wheel.IsPressed())
	{
		Wheel.Notch(1);
		return;
	}
	if (UGTPWeaponComponent* Weapon = GetWeapon())
	{
		Weapon->CycleWeapon(1);
	}
}

void UGTPCombatInput::OnPrevWeapon()
{
	if (Wheel.IsPressed())
	{
		Wheel.Notch(-1);
		return;
	}
	if (UGTPWeaponComponent* Weapon = GetWeapon())
	{
		Weapon->CycleWeapon(-1);
	}
}

void UGTPCombatInput::ListSlots(const UGTPWeaponComponent& Weapon)
{
	WheelKinds.Reset();
	for (int32 K = 0; K < static_cast<int32>(GTPArsenal::EKind::Count); ++K)
	{
		const GTPArsenal::EKind Kind = static_cast<GTPArsenal::EKind>(K);
		if (Weapon.Carries(Kind))
		{
			WheelKinds.Add(Kind);
		}
	}
}

void UGTPCombatInput::OnWheelPressed()
{
	if (const UGTPWeaponComponent* Weapon = GetWeapon())
	{
		ListSlots(*Weapon);
		Wheel.Press(WheelKinds.Num() + 1, Weapon->IsDrawn() ? WheelKinds.Find(Weapon->GetKind()) + 1 : 0);
	}
}

void UGTPCombatInput::OnWheelReleased()
{
	const GTPWeaponWheel::EResult Result = Wheel.Release();
	ShowWheel(false);
	if (Result == GTPWeaponWheel::EResult::Tap)
	{
		OnHolster();
	}
	else if (Result == GTPWeaponWheel::EResult::Pick)
	{
		TakeSlot(Wheel.GetSlot());
	}
}

void UGTPCombatInput::TakeSlot(int32 Slot)
{
	CancelWheel();
	UGTPWeaponComponent* Weapon = GetWeapon();
	if (!Weapon)
	{
		return;
	}
	ListSlots(*Weapon);
	if (Slot <= 0)
	{
		Weapon->SetDrawn(false);
	}
	else if (WheelKinds.IsValidIndex(Slot - 1))
	{
		Weapon->TakeOut(WheelKinds[Slot - 1]);
	}
	else
	{
		return;
	}
	if (bAimHeld)
	{
		// The aim button is still down: it now raises the gun, or the fists.
		if (UGTPCombatMeleeComponent* Fists = GetFists())
		{
			Fists->SetGuard(!Weapon->IsDrawn());
		}
		Weapon->SetAiming(Weapon->IsDrawn());
	}
	GTP_TRACE(LogGTPCombat, TEXT("weapon wheel: slot %d of %d taken, %s"), Slot, WheelKinds.Num() + 1,
		Weapon->IsDrawn() ? *Weapon->GetWeaponKey().ToString() : TEXT("fists"));
}

void UGTPCombatInput::TickWheel()
{
	APlayerController* Controller = Owner.Get();
	if (!Controller || !Wheel.IsPressed())
	{
		return;
	}
	// The window lost the focus with the key down: its release never comes, the game must not stay slowed.
	const ULocalPlayer* Player = Controller->GetLocalPlayer();
	const UEnhancedInputLocalPlayerSubsystem* Input = Player ? Player->GetSubsystem<UEnhancedInputLocalPlayerSubsystem>() : nullptr;
	bool bDown = false;
	if (Input)
	{
		for (const FKey& Key : Input->QueryKeysMappedToAction(WheelAction))
		{
			bDown = bDown || Controller->IsInputKeyDown(Key);
		}
	}
	if (!bDown)
	{
		CancelWheel();
		return;
	}
	float MouseX = 0.f, MouseY = 0.f, StickX = 0.f, StickY = 0.f;
	Controller->GetInputMouseDelta(MouseX, MouseY);
	Controller->GetInputAnalogStickState(EControllerAnalogStick::CAS_RightStick, StickX, StickY);
	Wheel.Hold(static_cast<float>(FApp::GetDeltaTime()), MouseX, MouseY, StickX, StickY, WheelSettings);
	ShowWheel(Wheel.IsOpen());
}

void UGTPCombatInput::CancelWheel()
{
	Wheel.Cancel();
	ShowWheel(false);
}

void UGTPCombatInput::ShowWheel(bool bShow)
{
	APlayerController* Controller = Owner.Get();
	if (bShow == bWheelShown || !Controller)
	{
		return;
	}
	bWheelShown = bShow;
	Controller->SetIgnoreLookInput(bShow);
	UGameplayStatics::SetGlobalTimeDilation(Controller, bShow ? WheelSettings.TimeScale : 1.f);
	GTP_TRACE(LogGTPCombat, TEXT("weapon wheel: %s, %d slots, game at %.0f %%"), bShow ? TEXT("open") : TEXT("closed"), Wheel.GetSlots(),
		(bShow ? WheelSettings.TimeScale : 1.f) * 100.f);
}
