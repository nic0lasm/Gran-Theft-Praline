#pragma once

#include <algorithm>
#include <cmath>

/**
 * The colours of a passer-by, the same from afar and from near (docs/gameplay/pedestrians-mass.md). The far meshes take
 * them all from one number between 0 and 1, which the engine draws for each instance: skin, hair, top and bottom, by
 * the rules read in their material (M_m_nrw_combined). Whoever came nearer than 25 m got one of 34 dressed bodies, with
 * its own colours: his hair and his clothes changed in one frame. Here are the same rules, for the near body.
 * Engine-free, tested by tools/pedestrians/far_people_test.cpp.
 */
namespace GTPPersonColours
{
struct FColour
{
	float R = 0.f;
	float G = 0.f;
	float B = 0.f;
};

/** What the instances of the far materials say: men and women have their own. */
struct FRange
{
	float HueShift = 0.6f;
	/** The clothes, from the darkest to the lightest (linear). */
	float Darkest = 0.03f;
	float Lightest = 0.12f;
};

/**
 * As the pack has it nobody wears anything but nearly black; a street in winter has some beige, blue and brick too. Up
 * to 0.28 and 0.34 (bLight false) the crowd still looked dark on the films of 24/12, and the lightest men were in mint
 * green over mauve trousers. With bLight a man goes from black by grey blue and brick to beige over navy, as a woman does.
 * The far material is told the same Lightest (its parameter ClothingLightnessMax).
 */
inline FRange RangeOf(bool bWoman, bool bLight = true)
{
	FRange Range;
	Range.HueShift = bWoman ? 0.2f : (bLight ? 0.23f : 0.6f);
	Range.Lightest = bLight ? (bWoman ? 0.46f : 0.42f) : (bWoman ? 0.34f : 0.28f);
	return Range;
}

inline FColour FromHsv(float Hue, float Saturation, float Value)
{
	const float H = (Hue - std::floor(Hue)) * 6.f;
	const auto Channel = [H, Saturation, Value](float Shift)
	{
		const float K = std::fmod(Shift + H, 6.f);
		return Value - Value * Saturation * std::max(0.f, std::min(std::min(K, 4.f - K), 1.f));
	};
	return {Channel(5.f), Channel(3.f), Channel(1.f)};
}

inline float Lightness(float Look, const FRange& Range)
{
	return Range.Darkest + (Range.Lightest - Range.Darkest) * Look;
}

inline FColour Top(float Look, const FRange& Range)
{
	return FromHsv(Look + Range.HueShift, 0.4f * Look, Lightness(Look, Range));
}

/** The opposite hue, half as light. */
inline FColour Bottom(float Look, const FRange& Range)
{
	return FromHsv(Look + Range.HueShift + 0.5f, 0.4f * Look, Lightness(Look, Range) * 0.5f);
}

/**
 * How many of those the engine gives this number are kept, from 0 to 1. The hue goes once round with the number, so a
 * quarter of the people came in lilac and pink over bottle green, and the lightest in lime over purple: on the films
 * that was what one saw first. A few are kept; dark ones go unnoticed whatever their hue.
 */
inline float KeptOf(float Look, const FRange& Range)
{
	const float Hue = Look + Range.HueShift - std::floor(Look + Range.HueShift);
	if (Look < 0.45f)
	{
		return 1.f;
	}
	return Hue > 0.74f ? 0.12f : (Hue > 0.16f && Hue < 0.45f ? 0.3f : 1.f);
}

/** Another colour of a garment that has several, once its main one goes from Was to Now: as light beside it as before. */
inline FColour Beside(const FColour& Other, const FColour& Was, const FColour& Now)
{
	const auto Light = [](const FColour& C) { return 0.2126f * C.R + 0.7152f * C.G + 0.0722f * C.B; };
	const float Scale = std::max(0.25f, std::min(Light(Other) / std::max(Light(Was), 0.001f), 4.f));
	const auto Of = [Scale](float Part) { return std::max(0.f, std::min(Part * Scale, 0.8f)); };
	return {Of(Now.R), Of(Now.G), Of(Now.B)};
}

/** The melanin of City Sample's hair materials nearest to the far hair: brown, then dark brown, then black. */
inline float Melanin(float Look)
{
	return 0.45f + 0.55f * std::sqrt(std::max(0.f, std::min(Look, 1.f)));
}

inline float Redness(float Look)
{
	const float M = Melanin(Look);
	return 0.25f * M * M;
}

/** The tile of the skin atlas nearest to the far skin: 1 fair, 2 between, 0 dark. */
inline int SkinTile(float Look)
{
	return Look < 0.45f ? 1 : (Look < 0.75f ? 2 : 0);
}
} // namespace GTPPersonColours
