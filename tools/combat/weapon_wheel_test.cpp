// Weapon wheel: tap or hold, the slot pointed at, its drawings. No Unreal needed:
//   g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/combat/weapon_wheel_test.cpp -o /tmp/weapon_wheel_test && /tmp/weapon_wheel_test
//   /tmp/weapon_wheel_test wheel.svg   also writes the wheel as the HUD draws it, to look at it.
#include "GTPWeaponWheel.h"

#include <cstdio>
#include <fstream>

using namespace GTPWeaponWheel;

static int Failures = 0;
#define CHECK(Cond) do { if (!(Cond)) { std::printf("FAIL line %d: %s\n", __LINE__, #Cond); ++Failures; } } while (0)

constexpr float Frame = 1.f / 60.f;

static void Wait(FWheel& Wheel, float Seconds, const FSettings& S)
{
	for (float T = 0.f; T < Seconds; T += Frame)
	{
		Wheel.Hold(Frame, 0.f, 0.f, 0.f, 0.f, S);
	}
}

static void Picture(const char* File)
{
	std::ofstream Out(File);
	Out << "<svg xmlns='http://www.w3.org/2000/svg' viewBox='-300 -300 600 600' width='900' height='900'><rect x='-300' y='-300' width='600' height='600' fill='#5b6168'/>";
	for (int Slot = 0; Slot < 3; ++Slot)
	{
		const float Middle = SlotAngle(Slot, 3), Half = 1.0471976f - 0.02f;
		Out << "<path fill='" << (Slot == 1 ? "#e8e6df" : "#000000") << "' fill-opacity='" << (Slot == 1 ? 0.85 : 0.55) << "' d='M";
		for (int Step = 0; Step <= 24; ++Step)
		{
			const float A = Middle - Half + 2.f * Half * static_cast<float>(Step) / 24.f;
			Out << std::sin(A) * 240.f << ' ' << -std::cos(A) * 240.f << ' ';
		}
		for (int Step = 24; Step >= 0; --Step)
		{
			const float A = Middle - Half + 2.f * Half * static_cast<float>(Step) / 24.f;
			Out << std::sin(A) * 105.f << ' ' << -std::cos(A) * 105.f << ' ';
		}
		Out << "Z'/>";
		const FDrawing Drawing = DrawingOf(Slot - 1);
		for (int Quad = 0; Quad < Drawing.Count; ++Quad)
		{
			Out << "<path fill='" << (Slot == 1 ? "#101010" : "#f2f2ee") << "' d='M";
			for (int Corner = 0; Corner < 4; ++Corner)
			{
				Out << std::sin(Middle) * 172.f + Drawing.Quads[Quad].X[Corner] * 58.f << ' ' << -std::cos(Middle) * 172.f + Drawing.Quads[Quad].Y[Corner] * 58.f << ' ';
			}
			Out << "Z'/>";
		}
	}
	Out << "</svg>";
}

int main(int Count, char** Arguments)
{
	const FSettings S;
	{
		// Three slots: the fists over the top third, the pistol lower right, the carbine lower left.
		CHECK(SlotAt(0.f, 1.f, 3) == 0 && SlotAt(0.8f, 0.6f, 3) == 0 && SlotAt(-0.8f, 0.6f, 3) == 0);
		CHECK(SlotAt(1.f, 0.f, 3) == 1 && SlotAt(0.1f, -1.f, 3) == 1);
		CHECK(SlotAt(-1.f, 0.f, 3) == 2 && SlotAt(-0.1f, -1.f, 3) == 2);
		CHECK(SlotAt(0.f, -1.f, 1) == 0 && SlotAt(0.f, -1.f, 2) == 1);
		for (int Slots = 1; Slots <= 8; ++Slots)
		{
			for (int Slot = 0; Slot < Slots; ++Slot)
			{
				const float A = SlotAngle(Slot, Slots);
				CHECK(SlotAt(std::sin(A), std::cos(A), Slots) == Slot);
			}
		}
	}
	{
		// A tap never opens the wheel, whatever the mouse does meanwhile; a second release does nothing.
		FWheel Wheel;
		Wheel.Press(3, 1);
		for (float T = 0.f; T < 0.12f; T += Frame)
		{
			Wheel.Hold(Frame, 5.f, 5.f, 0.f, 0.f, S);
		}
		CHECK(!Wheel.IsOpen());
		CHECK(Wheel.Release() == EResult::Tap);
		CHECK(Wheel.Release() == EResult::Nothing);
	}
	{
		// Held: open in under 0.2 s on the slot in hand; let go without choosing keeps it.
		FWheel Wheel;
		Wheel.Press(3, 2);
		Wait(Wheel, 0.19f, S);
		CHECK(Wheel.IsOpen() && Wheel.GetSlot() == 2);
		// A hand that trembles does not choose.
		Wheel.Hold(Frame, 1.f, 1.f, 0.f, 0.f, S);
		CHECK(Wheel.GetSlot() == 2);
		// 2 cm of a 1000 dpi mouse, 800 counts, are far more than needed: a flick of 60 counts chooses.
		Wheel.Hold(Frame, 60.f * 0.07f, 0.f, 0.f, 0.f, S);
		CHECK(Wheel.GetSlot() == 1);
		// Far past the rim, then back: the way back is one rim and a half, not the whole way.
		Wheel.Hold(Frame, 400.f, 0.f, 0.f, 0.f, S);
		CHECK(Wheel.GetX() <= 1.001f);
		Wheel.Hold(Frame, -1.5f * S.MouseToRim, 0.f, 0.f, 0.f, S);
		CHECK(Wheel.GetSlot() == 2);
		CHECK(Wheel.Release() == EResult::Pick && Wheel.GetSlot() == 2 && !Wheel.IsOpen());
	}
	{
		// The stick chooses by its place and, let go, leaves the choice.
		FWheel Wheel;
		Wheel.Press(3, 0);
		Wait(Wheel, 0.2f, S);
		Wheel.Hold(Frame, 0.f, 0.f, 0.3f, -0.2f, S);
		CHECK(Wheel.GetSlot() == 0);
		Wheel.Hold(Frame, 0.f, 0.f, 0.9f, -0.3f, S);
		CHECK(Wheel.GetSlot() == 1);
		Wheel.Hold(Frame, 0.f, 0.f, 0.f, 0.f, S);
		CHECK(Wheel.Release() == EResult::Pick && Wheel.GetSlot() == 1);
	}
	{
		// The mouse wheel: opens at once, one slot a notch, both ways round.
		FWheel Wheel;
		Wheel.Press(3, 0);
		Wheel.Notch(1);
		CHECK(Wheel.IsOpen() && Wheel.GetSlot() == 1);
		Wheel.Notch(-1);
		Wheel.Notch(-1);
		CHECK(Wheel.GetSlot() == 2);
		Wheel.Cancel();
		CHECK(!Wheel.IsPressed() && Wheel.Release() == EResult::Nothing);
		Wheel.Notch(1);
		CHECK(!Wheel.IsOpen());
	}
	{
		// Pressed again after a choice: nothing is left of the last time.
		FWheel Wheel;
		Wheel.Press(3, 0);
		Wait(Wheel, 0.3f, S);
		Wheel.Hold(Frame, 20.f, 0.f, 0.f, 0.f, S);
		Wheel.Release();
		Wheel.Press(2, 5);
		CHECK(Wheel.GetX() == 0.f && Wheel.GetSlot() == 1 && !Wheel.IsOpen());
	}
	for (int Kind = -1; Kind < 2; ++Kind)
	{
		// Inside the slot, convex and all turned the same way (the HUD draws two triangles a shape).
		const FDrawing Drawing = DrawingOf(Kind);
		CHECK(Drawing.Count > 3);
		for (int Index = 0; Index < Drawing.Count; ++Index)
		{
			const FQuad& Quad = Drawing.Quads[Index];
			for (int A = 0; A < 4; ++A)
			{
				const int B = (A + 1) % 4, C = (A + 2) % 4;
				CHECK(std::fabs(Quad.X[A]) <= 1.f && std::fabs(Quad.Y[A]) <= 0.6f);
				CHECK((Quad.X[B] - Quad.X[A]) * (Quad.Y[C] - Quad.Y[B]) - (Quad.Y[B] - Quad.Y[A]) * (Quad.X[C] - Quad.X[B]) > 0.f);
			}
		}
	}
	if (Count > 1)
	{
		Picture(Arguments[1]);
	}
	std::printf(Failures ? "FAILED (%d)\n" : "PASS weapon wheel\n", Failures);
	return Failures ? 1 : 0;
}
