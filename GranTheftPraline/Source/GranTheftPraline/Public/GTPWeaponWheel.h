#pragma once

// The weapon wheel (docs/gameplay/combat.md, "Weapon wheel"): what a press on its key means, which slot the mouse or the
// stick points at, and the drawings of the slots. No Unreal types; tested by tools/combat/weapon_wheel_test.cpp.
//
// Slot 0 is the fists, at the top; the weapons carried follow clockwise, in GTPArsenal::EKind order. Only what he carries
// has a slot: a wheel of empty places takes as long to read as a full one.

#include <algorithm>
#include <cmath>

namespace GTPWeaponWheel
{
struct FSettings
{
	/** Let go before this: a tap (the weapon taken out or put away). Held longer: the wheel opens. */
	float TapSeconds = 0.15f;
	/** Game speed while the wheel is open. */
	float TimeScale = 0.25f;
	/** Mouse travel (GetInputMouseDelta units, 0.07 a count) from the middle to the rim. */
	float MouseToRim = 8.f;
	/** The pointer chooses past this share of the rim; nearer to the middle the slot chosen before stays. */
	float DeadZone = 0.35f;
	/** The same for the stick. */
	float StickDeadZone = 0.5f;
};

enum class EResult
{
	Nothing,
	/** A short press: weapon out or away. */
	Tap,
	/** The wheel was open: take GetSlot(). */
	Pick
};

/** The slot under a direction (X right, Y up): slot 0 centred on the top, the others clockwise. */
inline int SlotAt(float X, float Y, int Slots)
{
	if (Slots <= 1)
	{
		return 0;
	}
	constexpr float Turn = 6.2831853f;
	const float Width = Turn / static_cast<float>(Slots);
	float Angle = std::atan2(X, Y) + Width * 0.5f;
	Angle = Angle < 0.f ? Angle + Turn : Angle;
	return static_cast<int>(Angle / Width) % Slots;
}

/** The middle of a slot, clockwise from the top (radians). */
inline float SlotAngle(int Slot, int Slots)
{
	return 6.2831853f * static_cast<float>(Slot) / static_cast<float>(std::max(1, Slots));
}

class FWheel
{
public:
	bool IsPressed() const { return bPressed; }
	bool IsOpen() const { return bPressed && bOpen; }
	int GetSlot() const { return Slot; }
	int GetSlots() const { return Slots; }
	/** Where the pointer is, in shares of the rim. */
	float GetX() const { return X; }
	float GetY() const { return Y; }

	/** The key goes down. InHand is the slot he holds now. */
	void Press(int InSlots, int InHand)
	{
		*this = FWheel();
		bPressed = InSlots > 0;
		Slots = std::max(1, InSlots);
		Slot = std::clamp(InHand, 0, Slots - 1);
	}

	/** A frame with the key down, in real seconds (the game is slowed). MouseX, MouseY: its travel; StickX, StickY: its place. */
	void Hold(float RealSeconds, float MouseX, float MouseY, float StickX, float StickY, const FSettings& S)
	{
		if (!bPressed)
		{
			return;
		}
		Held += std::max(0.f, RealSeconds);
		bOpen = bOpen || Held >= S.TapSeconds;
		if (!bOpen)
		{
			return;
		}
		if (std::hypot(StickX, StickY) >= S.StickDeadZone)
		{
			X = StickX;
			Y = StickY;
			Slot = SlotAt(X, Y, Slots);
		}
		else if (MouseX != 0.f || MouseY != 0.f)
		{
			X += MouseX / S.MouseToRim;
			Y += MouseY / S.MouseToRim;
			// Held at the rim: turning back answers at once, however far the mouse went.
			const float Out = std::hypot(X, Y);
			if (Out > 1.f)
			{
				X /= Out;
				Y /= Out;
			}
			Slot = Out >= S.DeadZone ? SlotAt(X, Y, Slots) : Slot;
		}
	}

	/** A notch of the mouse wheel with the key down: opens at once, one slot a notch. */
	void Notch(int Step)
	{
		if (bPressed)
		{
			bOpen = true;
			X = Y = 0.f;
			Slot = ((Slot + Step) % Slots + Slots) % Slots;
		}
	}

	/** The key goes up. */
	EResult Release()
	{
		const EResult Result = !bPressed ? EResult::Nothing : (bOpen ? EResult::Pick : EResult::Tap);
		bPressed = false;
		bOpen = false;
		return Result;
	}

	/** Death, a car, a menu: closed, nothing taken. */
	void Cancel()
	{
		bPressed = false;
		bOpen = false;
	}

private:
	bool bPressed = false;
	bool bOpen = false;
	int Slots = 1;
	int Slot = 0;
	float Held = 0.f;
	float X = 0.f;
	float Y = 0.f;
};

/** A drawing is a few convex four-sided shapes, X right and Y down, inside -1..1 by -0.6..0.6. */
struct FQuad
{
	float X[4];
	float Y[4];
};

struct FDrawing
{
	const FQuad* Quads;
	int Count;
};

/** A fist seen from the side: four fingers, the thumb across them, the wrist. */
inline constexpr FQuad FistQuads[] = {
	{{-0.36f, -0.20f, -0.20f, -0.36f}, {-0.34f, -0.40f, 0.06f, 0.06f}},
	{{-0.17f, 0.01f, 0.01f, -0.17f}, {-0.42f, -0.42f, 0.06f, 0.06f}},
	{{0.04f, 0.22f, 0.22f, 0.04f}, {-0.40f, -0.38f, 0.06f, 0.06f}},
	{{0.25f, 0.41f, 0.41f, 0.25f}, {-0.34f, -0.28f, 0.06f, 0.06f}},
	{{-0.44f, 0.16f, 0.20f, -0.40f}, {0.09f, 0.09f, 0.25f, 0.29f}},
	{{0.22f, 0.41f, 0.36f, 0.22f}, {0.09f, 0.09f, 0.28f, 0.28f}},
	{{-0.30f, 0.32f, 0.28f, -0.26f}, {0.32f, 0.31f, 0.58f, 0.58f}},
};

/** A pistol, muzzle to the left. */
inline constexpr FQuad PistolQuads[] = {
	{{-0.62f, 0.44f, 0.48f, -0.62f}, {-0.36f, -0.36f, -0.14f, -0.14f}},
	{{-0.56f, 0.46f, 0.40f, -0.56f}, {-0.11f, -0.11f, 0.02f, 0.02f}},
	{{0.12f, 0.42f, 0.58f, 0.26f}, {0.02f, 0.02f, 0.54f, 0.54f}},
	{{-0.14f, -0.08f, -0.02f, -0.08f}, {0.02f, 0.02f, 0.20f, 0.20f}},
	{{-0.08f, 0.17f, 0.18f, -0.03f}, {0.20f, 0.20f, 0.26f, 0.26f}},
	{{-0.58f, -0.52f, -0.52f, -0.58f}, {-0.42f, -0.42f, -0.36f, -0.36f}},
};

/** A carbine, muzzle to the left. */
inline constexpr FQuad CarbineQuads[] = {
	{{-0.98f, -0.60f, -0.60f, -0.98f}, {-0.13f, -0.13f, -0.06f, -0.06f}},
	{{-0.60f, -0.16f, -0.16f, -0.60f}, {-0.20f, -0.20f, 0.02f, 0.02f}},
	{{-0.13f, 0.40f, 0.40f, -0.13f}, {-0.22f, -0.22f, 0.06f, 0.06f}},
	{{0.40f, 0.98f, 0.98f, 0.40f}, {-0.17f, -0.17f, -0.02f, -0.04f}},
	{{0.62f, 0.98f, 0.98f, 0.70f}, {-0.03f, -0.02f, 0.24f, 0.06f}},
	{{-0.10f, 0.08f, 0.00f, -0.18f}, {0.06f, 0.06f, 0.46f, 0.42f}},
	{{0.18f, 0.32f, 0.42f, 0.28f}, {0.06f, 0.06f, 0.36f, 0.38f}},
	{{-0.10f, 0.26f, 0.22f, -0.06f}, {-0.32f, -0.32f, -0.25f, -0.25f}},
	{{-0.92f, -0.88f, -0.86f, -0.94f}, {-0.24f, -0.24f, -0.13f, -0.13f}},
};

/** The drawing of a slot's weapon: -1 the fists, else a GTPArsenal::EKind. An unknown one has the pistol's. */
inline FDrawing DrawingOf(int Kind)
{
	if (Kind < 0)
	{
		return {FistQuads, static_cast<int>(sizeof(FistQuads) / sizeof(FistQuads[0]))};
	}
	return Kind == 1 ? FDrawing{CarbineQuads, static_cast<int>(sizeof(CarbineQuads) / sizeof(CarbineQuads[0]))}
		: FDrawing{PistolQuads, static_cast<int>(sizeof(PistolQuads) / sizeof(PistolQuads[0]))};
}
} // namespace GTPWeaponWheel
