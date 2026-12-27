#pragma once

#include <algorithm>
#include <cmath>
#include <cstdint>

#include "GTPPersonColours.h"

/**
 * What people wear in Lyon in December (docs/gameplay/pedestrians-mass.md). City Sample's far material works the clothes
 * out of the number that gives the skin and the hair, never more than 0.4 of a colour and always the opposite hue below:
 * a street of greys and washed out mauves. With our copy of that material (tools/pedestrians/make_far_clothes.py) each
 * person is told a coat and trousers instead, two colours of a list: most are black, navy and grey, some camel, brown and
 * khaki, one in twenty red, blue or mustard. Two far meshes are enough again, where four wardrobes took eight.
 * Engine-free, tested by tools/pedestrians/winter_clothes_test.cpp.
 */
namespace GTPWinterClothes
{
/** Where our copy of the far material reads the two colours, after the five numbers of GTPFarPeople::FPlayback. */
constexpr int TopAt = 5;
constexpr int BottomAt = 8;
constexpr int CustomFloats = 11;

/** The shoes and the darkest leather, for the far material (linear). */
constexpr float ShoesDarkest = 0.012f;
constexpr float ShoesLightest = 0.05f;

enum class EKind : std::uint8_t
{
	Dark,
	Neutral, // grey, beige, brown, khaki, white
	Vivid
};

/** A colour of the shop (linear), and how many in a thousand buy it. */
struct FCloth
{
	GTPPersonColours::FColour Colour;
	EKind Kind = EKind::Dark;
	int Men = 0;
	int Women = 0;
	/** Earth colours: not over trousers of the same family. */
	bool bEarth = false;
};

constexpr int NumTops = 15;
constexpr FCloth Tops[NumTops] = {
	{{0.012f, 0.012f, 0.013f}, EKind::Dark, 240, 265},          // black
	{{0.034f, 0.035f, 0.038f}, EKind::Dark, 125, 90},           // charcoal
	{{0.010f, 0.017f, 0.044f}, EKind::Dark, 170, 105},          // navy
	{{0.125f, 0.127f, 0.133f}, EKind::Neutral, 85, 80},         // grey
	{{0.300f, 0.295f, 0.285f}, EKind::Neutral, 40, 50},         // light grey
	{{0.290f, 0.165f, 0.075f}, EKind::Neutral, 55, 105, true},  // camel
	{{0.400f, 0.315f, 0.215f}, EKind::Neutral, 40, 72, true},   // beige
	{{0.085f, 0.080f, 0.040f}, EKind::Neutral, 80, 45, true},   // khaki
	{{0.065f, 0.034f, 0.018f}, EKind::Neutral, 60, 45, true},   // brown
	{{0.540f, 0.500f, 0.420f}, EKind::Neutral, 20, 43},         // off-white
	{{0.070f, 0.009f, 0.014f}, EKind::Dark, 20, 35},            // burgundy
	{{0.012f, 0.044f, 0.025f}, EKind::Dark, 15, 15},            // bottle green
	{{0.270f, 0.016f, 0.016f}, EKind::Vivid, 15, 28},           // red
	{{0.032f, 0.090f, 0.250f}, EKind::Vivid, 25, 12},           // blue
	{{0.330f, 0.170f, 0.018f}, EKind::Vivid, 10, 10, true},     // mustard
};

constexpr int NumBottoms = 7;
constexpr FCloth Bottoms[NumBottoms] = {
	{{0.017f, 0.026f, 0.052f}, EKind::Dark, 290, 230},        // dark jeans
	{{0.050f, 0.082f, 0.145f}, EKind::Neutral, 160, 140},     // washed jeans
	{{0.012f, 0.012f, 0.013f}, EKind::Dark, 270, 430},        // black
	{{0.034f, 0.035f, 0.038f}, EKind::Dark, 140, 100},        // charcoal
	{{0.105f, 0.106f, 0.112f}, EKind::Neutral, 50, 40},       // grey
	{{0.255f, 0.190f, 0.120f}, EKind::Neutral, 55, 35, true}, // beige
	{{0.055f, 0.032f, 0.019f}, EKind::Neutral, 35, 25, true}, // brown
};

struct FOutfit
{
	GTPPersonColours::FColour Top;
	GTPPersonColours::FColour Bottom;
	std::uint8_t TopIs = 0;
	std::uint8_t BottomIs = 0;
};

/** The next number between 0 and 1 of a person. */
inline float Next(std::uint32_t& State)
{
	State += 0x9E3779B9u;
	std::uint32_t Mixed = State;
	Mixed = (Mixed ^ (Mixed >> 16)) * 0x21F0AAADu;
	Mixed = (Mixed ^ (Mixed >> 15)) * 0x735A2D97u;
	return static_cast<float>((Mixed ^ (Mixed >> 15)) >> 8) / 16777216.f;
}

template <int Count>
inline int Pick(const FCloth (&From)[Count], bool bWoman, float Drawn)
{
	int Sum = 0;
	for (const FCloth& Each : From)
	{
		Sum += bWoman ? Each.Women : Each.Men;
	}
	float Left = Drawn * static_cast<float>(Sum);
	for (int I = 0; I < Count; ++I)
	{
		Left -= static_cast<float>(bWoman ? From[I].Women : From[I].Men);
		if (Left < 0.f)
		{
			return I;
		}
	}
	return Count - 1;
}

/** The same cloth, newer or more worn: no two blacks are quite the same. */
inline GTPPersonColours::FColour Shade(const GTPPersonColours::FColour& Of, float Drawn)
{
	const float By = 0.78f + 0.5f * Drawn;
	return {std::min(Of.R * By, 0.6f), std::min(Of.G * By, 0.6f), std::min(Of.B * By, 0.6f)};
}

inline float Light(const GTPPersonColours::FColour& Of) { return 0.2126f * Of.R + 0.7152f * Of.G + 0.0722f * Of.B; }

/**
 * Black cloth gives back three or four hundredths of the light, not one: under that the picture has nothing left, 0 to 5 of
 * 255 in full daylight, no fold and no seam (film of 26 December). Dark cloth is lifted, its hue kept; pale cloth hardly moves.
 */
constexpr float DarkestCloth = 0.034f;

inline GTPPersonColours::FColour Readable(const GTPPersonColours::FColour& Of)
{
	const float Was = std::max(Light(Of), 0.001f);
	const float By = std::sqrt(Was * Was + DarkestCloth * DarkestCloth) / Was;
	return {Of.R * By, Of.G * By, Of.B * By};
}

/** Of a hundred who would wear a dark top, so many have another; and under a dark top, so many of the dark trousers are others. */
constexpr float PalerTops = 0.3f;
constexpr float PalerBottoms = 0.45f;

/** Draws again until the cloth is not dark; a vivid one is not asked for more often than before. */
template <int Count>
inline int PickPaler(const FCloth (&From)[Count], bool bWoman, std::uint32_t& State, int Else)
{
	for (int Try = 0; Try < 24; ++Try)
	{
		const int I = Pick(From, bWoman, Next(State));
		if (From[I].Kind == EKind::Neutral)
		{
			return I;
		}
	}
	return Else;
}

/** Two who look dressed alike in passing: the same colour above and below, or near enough. */
inline bool AreAlike(const FOutfit& A, const FOutfit& B)
{
	const auto Off = [](const GTPPersonColours::FColour& C, const GTPPersonColours::FColour& D)
	{
		return std::fabs(std::sqrt(C.R) - std::sqrt(D.R)) + std::fabs(std::sqrt(C.G) - std::sqrt(D.G)) + std::fabs(std::sqrt(C.B) - std::sqrt(D.B));
	};
	return Off(A.Top, B.Top) < 0.15f && Off(A.Bottom, B.Bottom) < 0.2f;
}

/** Dark from head to foot. */
inline bool IsAllDark(const FOutfit& Of)
{
	return Tops[Of.TopIs].Kind == EKind::Dark && Bottoms[Of.BottomIs].Kind == EKind::Dark;
}

/** What person number Who wears, always the same. bLessBlack off: the first list, more than half of it black, navy and charcoal. */
inline FOutfit OutfitOf(std::uint32_t Who, bool bWoman, bool bLessBlack = true)
{
	std::uint32_t State = Who * 7919u + 25u;
	FOutfit Out;
	Out.TopIs = static_cast<std::uint8_t>(Pick(Tops, bWoman, Next(State)));
	int Below = Pick(Bottoms, bWoman, Next(State));
	if (Tops[Out.TopIs].bEarth && Bottoms[Below].bEarth)
	{
		Below = 0; // jeans rather than khaki over brown
	}
	Out.BottomIs = static_cast<std::uint8_t>(Below);
	Out.Top = Shade(Tops[Out.TopIs].Colour, Next(State));
	Out.Bottom = Shade(Bottoms[Below].Colour, Next(State));
	if (bLessBlack)
	{
		const float NewTop = Next(State), NewBottom = Next(State);
		if (Tops[Out.TopIs].Kind == EKind::Dark && NewTop < PalerTops)
		{
			Out.TopIs = static_cast<std::uint8_t>(PickPaler(Tops, bWoman, State, Out.TopIs));
		}
		if (Tops[Out.TopIs].Kind == EKind::Dark && Bottoms[Out.BottomIs].Kind == EKind::Dark && NewBottom < PalerBottoms)
		{
			Out.BottomIs = static_cast<std::uint8_t>(PickPaler(Bottoms, bWoman, State, Out.BottomIs));
		}
		if (Tops[Out.TopIs].bEarth && Bottoms[Out.BottomIs].bEarth)
		{
			Out.BottomIs = 0;
		}
		Out.Top = Readable(Shade(Tops[Out.TopIs].Colour, Next(State)));
		Out.Bottom = Readable(Shade(Bottoms[Out.BottomIs].Colour, Next(State)));
	}
	return Out;
}

/** Tries of an outfit for somebody new in a street where others are, before the one with the fewest look-alikes is kept. */
constexpr int OutfitTries = 8;
} // namespace GTPWinterClothes
