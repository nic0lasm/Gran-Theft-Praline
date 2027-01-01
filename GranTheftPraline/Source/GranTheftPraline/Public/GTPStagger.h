#pragma once

#include <algorithm>
#include <cmath>

/**
 * Who takes a blow goes back a few steps (docs/gameplay/pedestrians-mass.md). On the films of 27/12 the head goes back and
 * the two feet stay as if nailed to the ground. Here the body is moved the way it was pushed, and the feet follow one after
 * the other: one stays where it is in the street while the other one is lifted and put down further, as anybody does who
 * keeps his balance. The bust that gives way is GTPFlinch.h, the hand that goes to the cheek GTPArms.h (EGesture::Hurt).
 * Engine-free, tested by tools/pedestrians/stagger_test.cpp. Units: centimetres, seconds; x and y of the ground.
 */
namespace GTPStagger
{
/** How far somebody goes, and in how long. */
struct FPush
{
	float Far = 0.f;
	float Seconds = 0.75f;
};

/** A fist or a foot, and somebody who runs into him. */
inline FPush Blow(bool bHeavy, float Draw) { return bHeavy ? FPush{56.f + 14.f * Draw, 0.8f} : FPush{36.f + 12.f * Draw, 0.72f}; }
inline FPush RunInto(float Draw) { return {34.f + 10.f * Draw, 0.62f}; }

/** Nobody takes a step for less than this, nor further into a wall than to this from his middle. */
constexpr float Least = 14.f;
constexpr float FromWall = 36.f;

/** How far he may go when the way is free for so long (cm, from his middle). 0: he stays where he is. */
inline float Room(float Far, float Free)
{
	const float Goes = std::min(Far, Free - FromWall);
	return Goes < Least ? 0.f : Goes;
}

class FStagger
{
public:
	/** A foot is never further than this from under him, or the leg would not reach: it slips the rest. */
	static constexpr float Reach = 34.f;
	/** From the hip to the ankle, standing. */
	static constexpr float Leg = 84.f;
	static constexpr float Lifts = 7.f;
	static constexpr float MostAside = 54.f;
	/** Something else pushed him meanwhile: a foot further than this from under him takes one more short step, one after the other. */
	static constexpr float Left = 3.f;
	static constexpr float Short = 0.2f;
	/** Afterwards he stands a moment before he goes back to his place. */
	static constexpr float Rests = 1.6f;

	/**
	 * He is pushed towards (X, Y) (length 1) from where he is drawn, (AtX, AtY). Ahead: the way he faces (length 1). bLeftFirst: which
	 * foot goes first when he is pushed straight back or forward; pushed to one side, it is the foot of that side.
	 */
	void Begin(float X, float Y, float AheadX, float AheadY, const FPush& Push, float AtX, float AtY, bool bLeftFirst)
	{
		if (Push.Far < Least || Push.Seconds <= 0.f)
		{
			return;
		}
		WayX = X;
		WayY = Y;
		Far = Push.Far;
		Seconds = Push.Seconds;
		Now = 0.f;
		// To his right: ahead turned by a quarter (x ahead, y right).
		const float Side = -X * AheadY + Y * AheadX;
		bAside = std::fabs(Side) > 0.55f;
		First = bAside ? (Side > 0.f ? 1 : 0) : (bLeftFirst ? 0 : 1);
		bThree = !bAside && Far > 40.f;
		// Aside the feet do not pass each other: two steps, no longer than a leg allows.
		Far = bAside ? std::min(Far, MostAside) : Far;
		for (FFoot& Each : Feet)
		{
			Each = FFoot();
			Each.AtX = Each.FromX = AtX;
			Each.AtY = Each.FromY = AtY;
		}
	}

	/** One frame: how far he goes in it (cm, along Way). */
	float Advance(float Dt)
	{
		if (!IsGoing())
		{
			Since += Dt;
			return 0.f;
		}
		const float Was = Gone(Now / Seconds);
		Now = std::min(Seconds, Now + std::max(0.f, Dt));
		Since = 0.f;
		return Far * (Gone(Now / Seconds) - Was);
	}

	/** He is drawn at (X, Y) in this frame: where his feet are, from under him. */
	void Look(float X, float Y, float Dt)
	{
		const float Part = Now / Seconds;
		const float Rest = Far * (1.f - Gone(Part));
		for (int Side = 0; Side < 2; ++Side)
		{
			FFoot& Foot = Feet[Side];
			Foot.Up = 0.f;
			if (IsGoing())
			{
				const FSwing Swing = SwingAt(Side == First, Part);
				if (Swing.Part > 0.f && Swing.Part < 1.f)
				{
					if (!Foot.bUp)
					{
						Foot.bUp = true;
						Foot.FromX = Foot.AtX;
						Foot.FromY = Foot.AtY;
					}
					// To where he will stand, or short of it when he takes another step.
					const float On = Swing.Part * Swing.Part * (3.f - 2.f * Swing.Part);
					const float Ahead = Rest - Far * (1.f - Swing.To);
					Foot.AtX = Foot.FromX + (X + WayX * Ahead - Foot.FromX) * On;
					Foot.AtY = Foot.FromY + (Y + WayY * Ahead - Foot.FromY) * On;
					Foot.Up = Lifts * std::sin(3.14159f * Swing.Part);
				}
				else
				{
					Foot.bUp = false;
				}
			}
			Foot.OffX = Foot.AtX - X;
			Foot.OffY = Foot.AtY - Y;
			const float Step = (Since - (Side == First ? 0.f : Short)) / Short;
			if (!IsGoing() && Seconds > 0.f && (Foot.bShort ? Step < 1.f : Step >= 0.f && Step < 0.5f && std::hypot(Foot.OffX, Foot.OffY) > Left))
			{
				if (!Foot.bShort)
				{
					Foot.bShort = true;
					Foot.FromX = Foot.AtX;
					Foot.FromY = Foot.AtY;
				}
				const float Part01 = std::max(0.f, Step);
				const float On = Part01 * Part01 * (3.f - 2.f * Part01);
				Foot.OffX = (Foot.FromX - X) * (1.f - On);
				Foot.OffY = (Foot.FromY - Y) * (1.f - On);
				Foot.Up = 0.6f * Lifts * std::sin(3.14159f * Part01);
			}
			else if (!IsGoing() && (Since > 2.f * Short || std::hypot(Foot.OffX, Foot.OffY) <= Left))
			{
				// The little that is left goes away under him.
				Foot.bShort = false;
				const float Kept = std::exp(-std::max(0.f, Dt) / 0.12f);
				Foot.OffX *= Kept;
				Foot.OffY *= Kept;
			}
			const float Long = std::hypot(Foot.OffX, Foot.OffY);
			if (Long > Reach)
			{
				Foot.OffX *= Reach / Long;
				Foot.OffY *= Reach / Long;
			}
			else if (Long < 0.05f)
			{
				Foot.OffX = Foot.OffY = 0.f;
			}
			Foot.AtX = X + Foot.OffX;
			Foot.AtY = Y + Foot.OffY;
		}
	}

	/** He is being moved by it. */
	bool IsGoing() const { return Seconds > 0.f && Now < Seconds; }
	/** That, or a foot not back under him yet: his loops must not walk. */
	bool IsOn() const
	{
		return IsGoing() || (Seconds > 0.f && Since < 2.f * Short + 0.3f && std::hypot(Feet[0].OffX, Feet[0].OffY) + std::hypot(Feet[1].OffX, Feet[1].OffY) > 0.05f);
	}
	/** He has not got over it yet: he stays where he was pushed. */
	bool Stays() const { return Seconds > 0.f && (IsGoing() || Since < Rests); }
	float GetWayX() const { return WayX; }
	float GetWayY() const { return WayY; }
	float GetFar() const { return Far; }

	/** A foot (0 left, 1 right) is this far from where his loops have it. */
	float OffX(int Side) const { return Feet[Side].OffX; }
	float OffY(int Side) const { return Feet[Side].OffY; }
	float Up(int Side) const { return Feet[Side].Up; }

	/** How much lower his hips are: as much as the leg that is furthest from under him needs, and his knees give. */
	float Down() const
	{
		if (!IsOn())
		{
			return 0.f;
		}
		float Most = 0.f;
		for (const FFoot& Foot : Feet)
		{
			Most = std::max(Most, std::hypot(Foot.OffX, Foot.OffY));
		}
		return Leg - std::sqrt(Leg * Leg - Most * Most) + (IsGoing() ? 3.5f * std::sin(3.14159f * Now / Seconds) : 0.f);
	}

	void Forget() { *this = FStagger(); }

private:
	struct FFoot
	{
		float AtX = 0.f;
		float AtY = 0.f;
		float FromX = 0.f;
		float FromY = 0.f;
		float OffX = 0.f;
		float OffY = 0.f;
		float Up = 0.f;
		bool bUp = false;
		/** In the short step after the others. */
		bool bShort = false;
	};

	struct FSwing
	{
		/** How far in the air he is with it, and how much of the whole way it is put down at. */
		float Part = 0.f;
		float To = 1.f;
	};

	/** The part of the way he has gone: off at once, and he stops, he is not stopped. */
	static float Gone(float Part)
	{
		const float P = std::min(1.f, std::max(0.f, Part));
		return P * P * (3.f - 2.f * P);
	}

	FSwing SwingAt(bool bFirst, float Part) const
	{
		const auto In = [Part](float From, float To) { return (Part - From) / (To - From); };
		if (!bThree)
		{
			return bFirst ? FSwing{In(0.02f, 0.46f), 1.f} : FSwing{In(0.48f, 0.94f), 1.f};
		}
		if (!bFirst)
		{
			return {In(0.34f, 0.66f), 1.f};
		}
		return Part < 0.5f ? FSwing{In(0.02f, 0.32f), 0.62f} : FSwing{In(0.68f, 0.97f), 1.f};
	}

	FFoot Feet[2];
	float WayX = 1.f;
	float WayY = 0.f;
	float Far = 0.f;
	float Seconds = 0.f;
	float Now = 0.f;
	float Since = 1.e6f;
	int First = 0;
	bool bAside = false;
	bool bThree = false;
};
} // namespace GTPStagger
