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
 * The far material is told the same numbers (its parameters ClothingHueShift and ClothingLightnessMax).
 * bFewPinks: the hue starts a little earlier, so that lilac and pink fall on two kinds of skin and not on one alone, and
 * the lightest wear beige rather than lime. FKeeper then passes over most of what is left of them.
 */
inline FRange RangeOf(bool bWoman, bool bLight = true, bool bFewPinks = true)
{
	FRange Range;
	Range.HueShift = bLight && bFewPinks ? 0.12f : (bWoman ? 0.2f : (bLight ? 0.23f : 0.6f));
	Range.Lightest = bLight ? (bWoman ? 0.46f : 0.42f) : (bWoman ? 0.34f : 0.28f);
	return Range;
}

/**
 * The hue, the lightness and the skin all come from one number, so a whole street wore one line of the colour chart: khaki,
 * grey and mauve on the films of 25 December. Each of these wardrobes is as light as another, for a far mesh of its own.
 * Their hues start nearly alike: the bottom has the opposite hue, and only blue and brick to beige look right with it (other
 * starts gave green over purple and lavender over lime).
 */
enum EWardrobe : int
{
	Usual = 0, // from black by blue and brick to beige
	Pale = 1,  // white, light blue and cream
	Deep = 2,  // slate, navy, burgundy and brick
	Dark = 3,  // black and navy
	NumWardrobes = 4
};

/** Whose wardrobe somebody has, from a number of his own between 0 and 1: two in five the usual one. */
inline int WardrobeOf(float Own)
{
	return Own < 0.4f ? Usual : (Own < 0.63f ? Pale : (Own < 0.85f ? Deep : Dark));
}

/** The range of the usual wardrobe, changed into that of another. */
inline FRange InWardrobe(const FRange& Range, int Wardrobe)
{
	switch (Wardrobe)
	{
	case Pale: return {0.14f, 0.28f, 0.55f};
	case Deep: return {0.16f, 0.05f, 0.19f};
	case Dark: return {0.12f, 0.012f, 0.05f};
	default: return Range;
	}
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

/**
 * Which of the numbers the engine gives are kept. The hue goes once round with the number, so a quarter of the people came
 * in lilac and pink over bottle green: on the films that was what one saw first. A few are kept; dark ones go unnoticed
 * whatever their hue. The skin comes from the same number: as many are kept of each skin, so the crowd stays as mixed as
 * it was (without that, half of one skin went with the pink).
 */
class FKeeper
{
public:
	explicit FKeeper(const FRange& InRange, int Steps = 1000) : Range(InRange)
	{
		float Sum[3] = {0.f, 0.f, 0.f};
		int Count[3] = {0, 0, 0};
		for (int I = 0; I < Steps; ++I)
		{
			const float Look = (static_cast<float>(I) + 0.5f) / static_cast<float>(Steps);
			Sum[SkinTile(Look)] += Liked(Look);
			++Count[SkinTile(Look)];
		}
		float Least = 1.f;
		for (int Tile = 0; Tile < 3; ++Tile)
		{
			Share[Tile] = Sum[Tile] / static_cast<float>(std::max(1, Count[Tile]));
			Least = std::min(Least, Share[Tile]);
		}
		for (float& Of : Share)
		{
			Of = Least / std::max(Of, 0.001f);
		}
	}

	/** From 0 (always passed over) to 1. */
	float KeptOf(float Look) const { return Liked(Look) * Share[SkinTile(Look)]; }

private:
	float Liked(float Look) const
	{
		const float Hue = Look + Range.HueShift - std::floor(Look + Range.HueShift);
		// In deep clothes the same hue is burgundy; in pale ones it is the first thing seen.
		const bool bPink = Range.Lightest > 0.2f && Look > 0.45f && Hue > 0.74f && Hue < 0.99f;
		return !bPink ? 1.f : (Range.Darkest > 0.2f ? 0.03f : 0.15f);
	}

	FRange Range;
	/** What evens the three skins out. */
	float Share[3] = {1.f, 1.f, 1.f};
};
} // namespace GTPPersonColours
