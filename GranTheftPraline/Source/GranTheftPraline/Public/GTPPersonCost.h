#pragma once

// How much of a full character is drawn at his distance, written without engine types (checked by
// tools/pedestrians/person_cost_test.cpp). A person is a body, three garments, a face and a groom, each posed on the
// graphics card and drawn again in the shadow maps. Here he loses what cannot be told from a few metres on, and nothing
// nearer.

#include <algorithm>
#include <cmath>
#include <cstddef>
#include <vector>

namespace GTPPersonCost
{
struct FSettings
{
	/** Nearer than this to the camera (cm) nothing changes. */
	float From = 700.f;
	/** A coarser level is taken once its outline is off by less than this on the screen (pixels). */
	float Pixels = 0.7f;
	/** And left again once it is off by that much more: nobody goes back and forth. */
	float Keep = 1.15f;
	/** What is seen of a dressed person (cm2) and how round it is where it is thinnest: a forearm (cm). */
	float Skin = 20000.f;
	float Round = 4.f;
	/** The same of a face. */
	float FaceSkin = 1500.f;
	float FaceRound = 8.f;
	/** No coarser than this: the level those further than 20 m had already. */
	int Coarsest = 2;
	int FaceCoarsest = 5;
	/** Hair in locks within this (cm), a cap of hair further: on a screen of ReferencePixels at one metre. 0: no limit here. */
	float HairWithin = 1000.f;
	float ReferencePixels = 11.85f;
	/**
	 * Within this (cm) he casts the shadow of all he wears: as far as he is a full character, whose far body then casts
	 * its own. The bodies of the pack are hands without a trunk nor legs: what is worn is the shadow.
	 */
	float WholeShadowWithin = 4500.f;
	/** Only when that is 0, as before: the clothes cast theirs within this (cm); further the hands, the face and a skirt do. 0: no limit here. */
	float ShadowsWithin = 900.f;
	/** Past this (cm), where the pack itself goes to its last level (a tenth of the screen), that one may be taken, in the picture and in the shadow. */
	float LastLevelFrom = 1800.f;
	int CoarsestFar = 3;
};

/** The size of one centimetre at one metre, in pixels: a screen of that many pixels, seen with that angle (degrees). */
inline float PixelsAtOneMetre(float ScreenWidth, float Angle)
{
	const float Half = std::max(5.f, std::min(85.f, Angle * 0.5f)) * 3.14159265f / 180.f;
	return ScreenWidth * 0.5f / std::tan(Half) / 100.f;
}

/**
 * How far the outline of so many even triangles is from the round thing they stand for (cm): the middle of an edge of
 * length E, on a circle of radius R, is E * E / 8R inside it.
 */
inline float OutlineOff(int Triangles, float Skin, float Round)
{
	const float Edge2 = 2.3094f * Skin / static_cast<float>(std::max(1, Triangles));
	return Edge2 / (8.f * Round);
}

/** The level to draw at Distance (cm), given the triangles of each and the one drawn now. */
inline int LevelAt(const FSettings& S, const std::vector<int>& Triangles, float Distance, float PixelsAtMetre, int Now, int Finest, int Coarsest, float Skin, float Round)
{
	const int Last = std::min(Coarsest, static_cast<int>(Triangles.size()) - 1);
	if (Distance < S.From * (Now > Finest ? 1.f : S.Keep) || Last <= Finest)
	{
		return Finest;
	}
	int Level = Finest;
	for (int Each = Finest + 1; Each <= Last; ++Each)
	{
		const float Off = OutlineOff(Triangles[static_cast<std::size_t>(Each)], Skin, Round) * PixelsAtMetre * 100.f / Distance;
		// Each one is judged by itself: a level that hardly has fewer triangles than the one before does not stop the next.
		Level = Off < (Each <= Now ? S.Pixels : S.Pixels / S.Keep) ? Each : Level;
	}
	return Level;
}

/** Is this near enough for that limit (cm)? A sight, or a finer screen, brings him nearer; Keep: not on and off at the edge. */
inline bool IsWithin(const FSettings& S, float Limit, float Distance, float PixelsAtMetre, bool bWas)
{
	return Limit <= 0.f || Distance * S.ReferencePixels / std::max(1.f, PixelsAtMetre) < Limit * (bWas ? S.Keep : 1.f);
}

/** The coarsest level somebody at Distance may be drawn at; bWasFar: he was past LastLevelFrom, kept by the caller. */
inline int CoarsestAt(const FSettings& S, float Distance, float PixelsAtMetre, bool& bWasFar)
{
	bWasFar = S.CoarsestFar > S.Coarsest && !IsWithin(S, S.LastLevelFrom, Distance, PixelsAtMetre, !bWasFar);
	return bWasFar ? S.CoarsestFar : S.Coarsest;
}
} // namespace GTPPersonCost
