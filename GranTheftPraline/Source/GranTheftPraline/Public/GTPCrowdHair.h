#pragma once

#include <algorithm>
#include <cstdint>
#include <cstring>

#include "GTPPersonColours.h"
#include "GTPWinterClothes.h"

/**
 * One head of hair for each passer-by, from the end of the street to under the player's nose
 * (docs/gameplay/pedestrians-mass.md). From afar everybody wore the same short paint on the skull, near by the hair of
 * whichever body was free: a bun or a ponytail came to somebody at twenty-five metres. Now the person has a style of his
 * own, drawn over his far mesh, and is given a body that wears it, or failing that one with the same outline.
 * Engine-free, tested by tools/pedestrians/crowd_hair_test.cpp.
 */
namespace GTPCrowdHair
{
/** What one sees of it at thirty metres. */
enum class EShape : std::uint8_t
{
	Bare, // bald, shaven or painted on the skull
	Short,
	Long,
	Tied,
	Bun
};

/** Nobody's, or no hair to tell. */
constexpr int None = 255;

inline EShape ShapeOf(const char* Style)
{
	const auto Is = [Style](const char* Name) { return std::strcmp(Style, Name) == 0; };
	if (Is("AfroFade") || Is("CurlyFade") || Is("Coil") || Is("Pixie"))
	{
		return EShape::Short;
	}
	if (Is("SideSweptFringe") || Is("BobCurly"))
	{
		return EShape::Long;
	}
	if (Is("LowPonytail") || Is("Ponytail"))
	{
		return EShape::Tied;
	}
	return Is("Updo") ? EShape::Bun : EShape::Bare;
}

/**
 * How badly a body with other hair suits him: 0 his own style, 1 the same outline, 4 the next one (tied for a bun, short
 * for bare), 6 another. A body of the next build counts 2 (GTPBodyKinds::Misfit twice): shoulders show less than a bun.
 */
inline int Misfit(int Wants, EShape WantsShape, int Has, EShape HasShape)
{
	if (Wants == Has)
	{
		return 0;
	}
	if (WantsShape == HasShape)
	{
		return 1;
	}
	const auto Both = [WantsShape, HasShape](EShape A, EShape B) { return (WantsShape == A && HasShape == B) || (WantsShape == B && HasShape == A); };
	return Both(EShape::Tied, EShape::Bun) || Both(EShape::Bare, EShape::Short) ? 4 : 6;
}

/** Which of Count styles, by their weights, a number between 0 and 1 gives; -1 without any. */
inline int Pick(const float* Weights, int Count, float Drawn)
{
	float Sum = 0.f;
	for (int I = 0; I < Count; ++I)
	{
		Sum += std::max(Weights[I], 0.f);
	}
	float Left = Drawn * Sum;
	int Last = -1;
	for (int I = 0; I < Count; ++I)
	{
		if (Weights[I] > 0.f)
		{
			Last = I;
			Left -= Weights[I];
			if (Left < 0.f)
			{
				return I;
			}
		}
	}
	return Last;
}

/** The number of person Who, always the same. */
inline float DrawnBy(std::uint32_t Who)
{
	std::uint32_t State = Who * 22695477u + 53u;
	return GTPWinterClothes::Next(State);
}

/** The number of the body Turn of a sex: spread evenly, so that every style is there from the first few bodies on. */
inline float DrawnByBody(int Turn)
{
	const double At = 0.5 + 0.6180339887498949 * static_cast<double>(std::max(Turn, 0));
	return static_cast<float>(At - static_cast<double>(static_cast<long long>(At)));
}

/**
 * The colour. A far hair mesh has one for all who wear it: three shades, one mesh each, and the near body takes the same.
 * Look is the number the far mesh paints the skull from (GTPPersonColours::Melanin).
 */
constexpr int NumShades = 3;

inline int ShadeOf(float Look)
{
	const float M = GTPPersonColours::Melanin(Look);
	return M < 0.70f ? 0 : (M < 0.88f ? 1 : 2);
}

inline float MelaninOf(int Shade)
{
	return Shade <= 0 ? 0.62f : (Shade == 1 ? 0.80f : 0.95f);
}

inline float RednessOf(int Shade)
{
	const float M = MelaninOf(Shade);
	return 0.25f * M * M;
}
} // namespace GTPCrowdHair
