#include "GTPHudCombat.h"

#include "GTPCombat.h"
#include "GTPCombatInput.h"
#include "GTPHealth.h"
#include "GTPHudMath.h"
#include "GTPLocalization.h"
#include "GTPMinimap.h"
#include "GTPPlayerController.h"
#include "GTPVehicle.h"
#include "GTPWeapon.h"
#include "CanvasItem.h"
#include "RenderUtils.h"
#include "Engine/Canvas.h"
#include "Engine/Engine.h"
#include "Engine/Font.h"
#include "GameFramework/Pawn.h"
#include "Camera/PlayerCameraManager.h"
#include "GameFramework/PlayerController.h"

namespace
{
	void Line(UCanvas* Canvas, const FVector2D& A, const FVector2D& B, const FLinearColor& Color, float Thickness)
	{
		FCanvasLineItem Item(A, B);
		Item.SetColor(Color);
		Item.LineThickness = Thickness;
		Item.BlendMode = SE_BLEND_Translucent;
		Canvas->DrawItem(Item);
	}

	/** Arc of a circle, angles in degrees in canvas space (0 = right, -90 = up). */
	void Arc(UCanvas* Canvas, const FVector2D& Centre, float Radius, float FromDeg, float ToDeg, const FLinearColor& Color, float Thickness)
	{
		const int32 Steps = FMath::Max(2, FMath::CeilToInt(FMath::Abs(ToDeg - FromDeg) / 6.f));
		FVector2D Prev = Centre + FVector2D(FMath::Cos(FMath::DegreesToRadians(FromDeg)), FMath::Sin(FMath::DegreesToRadians(FromDeg))) * Radius;
		for (int32 i = 1; i <= Steps; ++i)
		{
			const float A = FMath::DegreesToRadians(FMath::Lerp(FromDeg, ToDeg, static_cast<float>(i) / Steps));
			const FVector2D Next = Centre + FVector2D(FMath::Cos(A), FMath::Sin(A)) * Radius;
			Line(Canvas, Prev, Next, Color, Thickness);
			Prev = Next;
		}
	}

	/** Four corners in order, filled. */
	void Quad(UCanvas* Canvas, const FVector2D (&P)[4], const FLinearColor& Color)
	{
		for (int32 Half = 0; Half < 2; ++Half)
		{
			FCanvasTriangleItem Item(P[0], P[Half + 1], P[Half + 2], GWhiteTexture);
			Item.SetColor(Color);
			Item.BlendMode = SE_BLEND_Translucent;
			Canvas->DrawItem(Item);
		}
	}

	void Text(UCanvas* Canvas, const FText& Value, const FVector2D& At, float Scale, const FLinearColor& Color, bool bCentred = false)
	{
		const UFont* Font = GEngine ? GEngine->GetMediumFont() : nullptr;
		if (!Font)
		{
			return;
		}
		FCanvasTextItem Item(At, Value, Font, Color);
		Item.Scale = FVector2D(Scale);
		Item.BlendMode = SE_BLEND_Translucent;
		Item.bCentreX = bCentred;
		Item.EnableShadow(FLinearColor(0.f, 0.f, 0.f, 0.95f), FVector2D(FMath::Max(1.f, 1.4f * Scale)));
		Canvas->DrawItem(Item);
	}
}

bool GTPHudCombat::Draw(UCanvas* Canvas, const APlayerController* Controller, float Scale)
{
	if (!Canvas || !Controller || !UGTPCombatSubsystem::IsEnabled())
	{
		return false;
	}
	const APawn* Pawn = Controller->GetPawn();
	if (!Pawn)
	{
		return false;
	}
	bool bDrewReticle = false;
	const FVector2D Centre(Canvas->ClipX * 0.5f, Canvas->ClipY * 0.5f);

	// Weapon: reticle and line.
	const UGTPWeaponComponent* Weapon = UGTPWeaponComponent::FindHeld(Pawn); // at the wheel too (drive-by)
	if (Weapon && Weapon->IsDrawn())
	{
		const float Fov = Controller->PlayerCameraManager ? Controller->PlayerCameraManager->GetFOVAngle() : 90.f;
		const float Radius = GTPUI::ReticleRadiusPixels(Weapon->GetSpreadDegrees(), Fov, Canvas->ClipX);
		const FLinearColor Color(0.95f, 0.95f, 0.93f, Weapon->IsAiming() ? 0.95f : 0.6f);
		Arc(Canvas, Centre, Radius, 0.f, 360.f, Color, FMath::Max(1.f, 1.5f * Scale));
		Line(Canvas, Centre + FVector2D(-1.5f, 0.f) * Scale, Centre + FVector2D(1.5f, 0.f) * Scale, Color, FMath::Max(2.f, 3.f * Scale));
		bDrewReticle = true;

		// "Pistolet 9 mm   12 / 48", beside the mini-map.
		FVector2D DiscCentre;
		float DiscRadius = 0.f;
		UGTPMinimapSubsystem::GetLayout(Canvas, Scale, DiscCentre, DiscRadius);
		const FString Key = Weapon->GetWeaponKey().ToString();
		const FTCHARToUTF8 KeyUtf8(*Key);
		FString Line1 = GTPLocString(KeyUtf8.Get());
		FString Line2 = Weapon->IsReloading()
			? GTPLocString("hud.reloading")
			: FString::Printf(TEXT("%d / %d"), Weapon->GetMagazine(), Weapon->GetReserve());
		const FVector2D At(DiscCentre.X + DiscRadius + 28.f * Scale, DiscCentre.Y + DiscRadius - 66.f * Scale);
		Text(Canvas, FText::FromString(Line1), At, 1.25f * Scale, FLinearColor(0.85f, 0.85f, 0.82f));
		Text(Canvas, FText::FromString(Line2), At + FVector2D(0.f, 32.f * Scale), 1.7f * Scale,
			(!Weapon->IsReloading() && Weapon->GetMagazine() == 0) ? FLinearColor(0.95f, 0.3f, 0.25f) : FLinearColor::White);
	}

	// Hit marker.
	if (const UGTPCombatSubsystem* Combat = UGTPCombatSubsystem::Get(Pawn))
	{
		bool bKilled = false;
		const float Alpha = GTPUI::HitMarkerAlpha(Combat->GetSecondsSincePlayerHit(bKilled));
		if (Alpha > 0.f)
		{
			const FLinearColor Color = bKilled ? FLinearColor(0.95f, 0.15f, 0.12f, Alpha) : FLinearColor(1.f, 1.f, 1.f, Alpha);
			const float Near = 7.f * Scale, Far = 15.f * Scale;
			for (const FVector2D& D : {FVector2D(1.f, 1.f), FVector2D(-1.f, 1.f), FVector2D(1.f, -1.f), FVector2D(-1.f, -1.f)})
			{
				Line(Canvas, Centre + D * Near, Centre + D * Far, Color, FMath::Max(1.5f, 2.f * Scale));
			}
		}
	}

	// Hurt: a red arc on the side the bullet or the blow came from, up = ahead.
	if (const UGTPCombatSubsystem* Combat = UGTPCombatSubsystem::Get(Pawn))
	{
		FVector From;
		const float Since = Combat->GetSecondsSincePlayerHurt(From);
		if (Since >= 0.f && Since < 1.4f)
		{
			const float Bearing = FMath::FindDeltaAngleDegrees(static_cast<float>(Controller->GetControlRotation().Yaw), static_cast<float>((From - Pawn->GetActorLocation()).Rotation().Yaw));
			const float Alpha = FMath::Clamp((1.4f - Since) / 0.7f, 0.f, 1.f);
			Arc(Canvas, Centre, 170.f * Scale, Bearing - 90.f - 24.f, Bearing - 90.f + 24.f, FLinearColor(0.85f, 0.06f, 0.05f, 0.85f * Alpha), FMath::Max(4.f, 9.f * Scale));
		}
	}

	// Health and armour: two arcs over the top of the mini-map, filled left to right.
	// At the wheel, the driver's.
	const AGTPVehicle* Car = Cast<AGTPVehicle>(Pawn);
	const AActor* Man = Car && Car->GetDriver() ? static_cast<const AActor*>(Car->GetDriver()) : Pawn;
	if (const UGTPHealthComponent* Health = Man->FindComponentByClass<UGTPHealthComponent>())
	{
		FVector2D DiscCentre;
		float DiscRadius = 0.f;
		UGTPMinimapSubsystem::GetLayout(Canvas, Scale, DiscCentre, DiscRadius);
		const float From = -170.f, To = -10.f;
		const float Fill = FMath::Clamp(Health->GetHealth01(), 0.f, 1.f);
		const GTPUI::FRgb C = GTPUI::HealthColor(Fill);
		const float R1 = DiscRadius + 9.f * Scale;
		Arc(Canvas, DiscCentre, R1, From, To, FLinearColor(0.f, 0.f, 0.f, 0.5f), FMath::Max(3.f, 5.f * Scale));
		if (Fill > 0.f)
		{
			Arc(Canvas, DiscCentre, R1, From, FMath::Lerp(From, To, Fill), FLinearColor(C.R, C.G, C.B, 0.95f), FMath::Max(3.f, 5.f * Scale));
		}
		const float Armor = FMath::Clamp(Health->GetArmor01(), 0.f, 1.f);
		if (Armor > 0.f)
		{
			const float R2 = DiscRadius + 16.f * Scale;
			Arc(Canvas, DiscCentre, R2, From, To, FLinearColor(0.f, 0.f, 0.f, 0.5f), FMath::Max(2.f, 3.f * Scale));
			Arc(Canvas, DiscCentre, R2, From, FMath::Lerp(From, To, Armor), FLinearColor(0.35f, 0.65f, 0.95f, 0.95f), FMath::Max(2.f, 3.f * Scale));
		}
	}
	return bDrewReticle;
}

void GTPHudCombat::DrawWheel(UCanvas* Canvas, const AGTPPlayerController* Controller, float Scale)
{
	const UGTPCombatInput* Input = Controller ? Controller->GetCombatInput() : nullptr;
	const UGTPWeaponComponent* Weapon = Input ? UGTPWeaponComponent::FindHeld(Controller->GetPawn()) : nullptr;
	if (!Canvas || !Weapon || !Input->GetWheel().IsOpen())
	{
		return;
	}
	const GTPWeaponWheel::FWheel& Wheel = Input->GetWheel();
	const TArray<GTPArsenal::EKind>& Kinds = Input->GetWheelKinds();
	const FVector2D Centre(Canvas->ClipX * 0.5f, Canvas->ClipY * 0.5f);
	const float Outer = 240.f * Scale, Inner = 105.f * Scale, Middle = 172.f * Scale, Size = 58.f * Scale;

	// The street behind steps back.
	FCanvasTileItem Veil(FVector2D::ZeroVector, FVector2D(Canvas->ClipX, Canvas->ClipY), FLinearColor(0.f, 0.f, 0.f, 0.3f));
	Veil.BlendMode = SE_BLEND_Translucent;
	Canvas->DrawItem(Veil);

	auto Rim = [&Centre](float Angle, float Radius) { return Centre + FVector2D(FMath::Sin(Angle), -FMath::Cos(Angle)) * Radius; };
	const float Half = PI / static_cast<float>(Wheel.GetSlots()) - 0.02f;
	for (int32 Slot = 0; Slot < Wheel.GetSlots(); ++Slot)
	{
		const bool bChosen = Slot == Wheel.GetSlot();
		const FLinearColor Back = bChosen ? FLinearColor(0.82f, 0.8f, 0.74f, 0.88f) : FLinearColor(0.f, 0.f, 0.f, 0.55f);
		const FLinearColor Front = bChosen ? FLinearColor(0.02f, 0.02f, 0.02f, 1.f) : FLinearColor(0.93f, 0.93f, 0.9f, 1.f);
		const float Angle = GTPWeaponWheel::SlotAngle(Slot, Wheel.GetSlots());
		constexpr int32 Steps = 18;
		for (int32 Step = 0; Step < Steps; ++Step)
		{
			const float A = Angle - Half + 2.f * Half * static_cast<float>(Step) / Steps;
			const float B = Angle - Half + 2.f * Half * static_cast<float>(Step + 1) / Steps;
			Quad(Canvas, {Rim(A, Inner), Rim(A, Outer), Rim(B, Outer), Rim(B, Inner)}, Back);
		}
		const FVector2D At = Rim(Angle, Middle);
		const GTPWeaponWheel::FDrawing Drawing = GTPWeaponWheel::DrawingOf(Kinds.IsValidIndex(Slot - 1) ? static_cast<int>(Kinds[Slot - 1]) : -1);
		for (int32 Index = 0; Index < Drawing.Count; ++Index)
		{
			const GTPWeaponWheel::FQuad& Shape = Drawing.Quads[Index];
			FVector2D P[4];
			for (int32 Corner = 0; Corner < 4; ++Corner)
			{
				P[Corner] = At + FVector2D(Shape.X[Corner], Shape.Y[Corner]) * Size;
			}
			Quad(Canvas, P, Front);
		}
		if (!Controller->IsUsingGamepad() && Slot < 3)
		{
			// The key that takes it without the wheel.
			Text(Canvas, FText::AsNumber(Slot + 1), At + FVector2D(0.f, 40.f * Scale), 1.1f * Scale, Front, true);
		}
	}

	const int32 Chosen = Wheel.GetSlot() - 1;
	const bool bGun = Kinds.IsValidIndex(Chosen);
	const FString Key = bGun ? Weapon->GetKeyOf(Kinds[Chosen]).ToString() : FString(TEXT("Weapon.Fist"));
	Text(Canvas, FText::FromString(GTPLocString(TCHAR_TO_UTF8(*Key))), Centre - FVector2D(0.f, 30.f * Scale), 1.4f * Scale, FLinearColor::White, true);
	if (bGun)
	{
		const GTPWeapon::FState& State = Weapon->GetStateOf(Kinds[Chosen]);
		Text(Canvas, FText::FromString(FString::Printf(TEXT("%d / %d"), State.Magazine, State.Reserve)), Centre + FVector2D(0.f, 4.f * Scale), 1.4f * Scale,
			State.Magazine + State.Reserve > 0 ? FLinearColor(0.85f, 0.85f, 0.82f) : FLinearColor(0.95f, 0.3f, 0.25f), true);
	}
}
