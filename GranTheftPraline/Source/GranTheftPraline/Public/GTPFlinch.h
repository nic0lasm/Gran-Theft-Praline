#pragma once

#include <algorithm>
#include <cmath>

/**
 * What a blow does to a body that stays on its feet (docs/gameplay/pedestrians-mass.md): the back gives way in the
 * direction of the blow, the shoulders turn, the head goes further and later, and it all swings back in about a second.
 * No clip: springs, added to whatever he is doing. Directions are those of the caller, on the ground.
 * Engine-free, tested by tools/pedestrians/flinch_test.cpp.
 */
namespace GTPFlinch
{
/** One angle that is pushed and swings back. */
struct FSpring
{
	float At = 0.f;    // degrees
	float Speed = 0.f; // degrees a second

	/** Pushes it so that, from rest, it goes as far as Peak. */
	void Push(float Peak, float Beat, float Damping)
	{
		const float Swing = std::sqrt(1.f - Damping * Damping);
		Speed += Peak * Beat * std::exp(Damping / Swing * std::atan2(Swing, Damping));
	}

	void Advance(float Dt, float Beat, float Damping)
	{
		// Small steps: a slow frame must not throw it off.
		for (float Left = std::min(Dt, 0.25f); Left > 0.f; Left -= 1.f / 240.f)
		{
			const float Step = std::min(Left, 1.f / 240.f);
			Speed += (-Beat * Beat * At - 2.f * Damping * Beat * Speed) * Step;
			At += Speed * Step;
		}
	}
};

/** How far each part goes (degrees). */
struct FPush
{
	float Back = 0.f;
	float Turn = 0.f;
	float Head = 0.f;
};

/** A light blow, a heavy one that leaves him standing, a bullet; the shoulder of somebody who walks, or runs, into him. */
inline FPush LightBlow() { return {21.f, 17.f, 22.f}; }
inline FPush HeavyBlow() { return {30.f, 22.f, 30.f}; }
inline FPush Bullet() { return {20.f, 20.f, 12.f}; }
inline FPush Bump(bool bHard) { return bHard ? FPush{10.f, 17.f, 8.f} : FPush{4.f, 9.f, 3.f}; }

class FFlinch
{
public:
	/**
	 * He is pushed towards (X, Y), a direction of length 1. Facing: the way he faces. The side he is met on turns his
	 * shoulders; straight from the front or from behind it is ByChance (-1 or 1) that says which way.
	 */
	void Hit(float X, float Y, float FacingX, float FacingY, float ByChance, const FPush& How)
	{
		const float Along = X * FacingX + Y * FacingY;
		const float Aside = FacingX * Y - FacingY * X;
		const float Side = std::fabs(Along * Aside) > 0.1f ? (Along * Aside > 0.f ? 1.f : -1.f) : ByChance;
		Back[0].Push(How.Back * X, BackBeat, Damping);
		Back[1].Push(How.Back * Y, BackBeat, Damping);
		Round.Push(How.Turn * Side, BackBeat, Damping);
		Head[0].Push(How.Head * X, HeadBeat, Damping);
		Head[1].Push(How.Head * Y, HeadBeat, Damping);
		Since = 0.f;
	}

	void Advance(float Dt)
	{
		if (!IsOn())
		{
			return;
		}
		Since += Dt;
		for (int Axis = 0; Axis < 2; ++Axis)
		{
			Back[Axis].Advance(Dt, BackBeat, Damping);
			Head[Axis].Advance(Dt, HeadBeat, Damping);
		}
		Round.Advance(Dt, BackBeat, Damping);
		if (Since > 2.f)
		{
			Forget();
		}
	}

	bool IsOn() const { return Since >= 0.f; }

	/** How far his back leans over towards X and Y; several blows at once do not fold him in two. */
	void GetBack(float& OutX, float& OutY) const { Bound(Back[0].At, Back[1].At, 36.f, OutX, OutY); }
	/** How far his head goes on top of that. */
	void GetHead(float& OutX, float& OutY) const { Bound(Head[0].At, Head[1].At, 34.f, OutX, OutY); }
	/** How far his shoulders turn, to his right when positive. */
	float GetTurn() const { return std::max(-28.f, std::min(Round.At, 28.f)); }

	void Forget() { *this = FFlinch(); }

private:
	static void Bound(float X, float Y, float Most, float& OutX, float& OutY)
	{
		const float Long = std::sqrt(X * X + Y * Y);
		const float Scale = Long > Most ? Most / Long : 1.f;
		OutX = X * Scale;
		OutY = Y * Scale;
	}

	static constexpr float BackBeat = 8.5f; // 13 was over in a quarter of a second: on a film nobody saw it
	static constexpr float HeadBeat = 7.f; // slower: it follows the shoulders
	static constexpr float Damping = 0.45f;

	FSpring Back[2];
	FSpring Head[2];
	FSpring Round;
	float Since = -1.f;
};
} // namespace GTPFlinch
