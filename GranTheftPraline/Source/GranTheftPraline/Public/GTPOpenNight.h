#pragma once

#include <cmath>
#include <vector>

// Night of the open places (the Rhone quays), written without engine types so that it is checked outside Unreal
// (tools/environment/open_night_test.cpp). UGTPEnvironmentSubsystem reads the settings from DefaultGame.ini.
//
// Quai Jean Moulin at 22:00 was black: the lamps known there stand along the river, 27 m apart, each out at 20 m; the
// carriageways are 40 m wide and got nothing, nor did the hero on them. And the sky gave no light at all.
//
// - Lights without a post over the carriageways, like those that already hang in the middle of the wide streets: along a
//   line, in turn on one side and the other, so that whoever stands there has one before him and one behind.
// - The glow of the city in the air, through the height fog: nearly nothing over a street, a pale band behind the roofs of
//   the other bank and in the river, where the eye looks through kilometres of air.
namespace GTPOpenNight
{
	struct FSpot
	{
		double X = 0.0;
		double Y = 0.0;
		double Z = 0.0;
	};

	/** Lights along From-To (on the ground), about Every apart, Height up, Aside of the line in turn. Lengths in cm. */
	inline std::vector<FSpot> Along(const FSpot& From, const FSpot& To, double Every, double Height, double Aside)
	{
		std::vector<FSpot> Out;
		const double Dx = To.X - From.X;
		const double Dy = To.Y - From.Y;
		const double Length = std::sqrt(Dx * Dx + Dy * Dy);
		if (Length < 1.0 || Every < 100.0)
		{
			return Out;
		}
		const int Count = std::lround(Length / Every) < 1 ? 1 : static_cast<int>(std::lround(Length / Every));
		for (int i = 0; i < Count; ++i)
		{
			const double T = (i + 0.5) / Count;
			const double Side = Count == 1 ? 0.0 : (i % 2 ? Aside : -Aside);
			FSpot Spot;
			Spot.X = From.X + Dx * T - Dy / Length * Side;
			Spot.Y = From.Y + Dy * T + Dx / Length * Side;
			Spot.Z = From.Z + (To.Z - From.Z) * T + Height;
			Out.push_back(Spot);
		}
		return Out;
	}

	/**
	 * Share of the city glow for a fog of this density. The glow is set for the air of a clear night; a thicker air would
	 * lay a veil over the streets, so it is lit less, but not by as much: a wet sky is a little paler than a clear one.
	 */
	inline float GlowShare(float FogDensity, float ClearDensity)
	{
		if (FogDensity <= ClearDensity || ClearDensity <= 0.f)
		{
			return 1.f;
		}
		return std::pow(ClearDensity / FogDensity, 0.6f);
	}

	/** By steps of 1/64: a change of the fog has its render state made again, not at every tick of a change of weather. */
	inline float Stepped(float Share)
	{
		return std::round(Share * 64.f) / 64.f;
	}
}
