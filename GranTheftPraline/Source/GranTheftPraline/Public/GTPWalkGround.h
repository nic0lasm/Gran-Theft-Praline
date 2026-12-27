#pragma once

// The height of the ground along a walkway, written without engine types so it can be tested outside Unreal
// (tools/pedestrians/walk_ground_test.cpp). Units: centimetres.
//
// The walkways have no height of their own: each person looked for the ground under him from the height he had, so one
// wrong height led to the next. Who came up from the low quay stayed on the slope that goes on under the street, to his
// chest and then his neck in it, and who was once over a piece of town not there yet fell to the floor under the whole map,
// 7 m down, and walked on there. So, as for the lanes of the cars (GTPStreetHeight.h), the height is worked out once for the
// whole walkway from every surface under it, and nobody is put far from it.

#include <algorithm>
#include <cmath>
#include <cstddef>
#include <vector>

namespace GTPWalkGround
{
struct FSettings
{
	/** A look every so many cm of a walkway, and at most so many looks. */
	float Step = 150.f;
	int Most = 160;
	/** What the ground rises or falls by, per unit of length, at no cost; up to a flight of stairs at a small one; more costs 1 a cm. */
	float Slope = 0.12f;
	float Stairs = 0.7f;
	float StairsCost = 0.15f;
	/** The most one rise or fall costs: past this a wall is a wall, and the level says where he is. */
	float WallCost = 200.f;
	/** Weight of the distance to the street's level (0). */
	float LevelWeight = 0.04f;
	float LevelMost = 1000.f;
	/** Nothing is walked on lower than this: the rivers are at -419, their bed at -669. It costs more than leaving the place out. */
	float Deepest = -500.f;
	float TooDeep = 35.f;
	/** What it costs to leave a look out. */
	float LeftOut = 25.f;
	/** At most so many in a row, but at the ends. */
	int LeftOutRow = 12;
	/** Surfaces this near to each other are one: the ground and its coat. */
	float Coat = 20.f;
	/** Nobody walks under a ceiling lower than this: the surface below is not the ground, unless a thing stands there. */
	float Ceiling = 200.f;
	float Buried = 40.f;
	/** How far from the height of the walkway a person's own ground may be: a kerb, a step, the camber or a bank beside the line. */
	float Down = 120.f;
	float Up = 150.f;
};

struct FSurface
{
	float Height = 0.f;
	/** It ends a little further on: a bench, a planter, a low wall (GTPFirmGround::GoesOn). Asked only with another close below. */
	bool bThing = false;
};

struct FSample
{
	float Along = 0.f;
	/** From the highest down. */
	std::vector<FSurface> Surfaces;
};

/** What it costs to go from one height to another over so much of the walkway. */
inline float RiseCost(float Rise, float Length, const FSettings& S)
{
	const float Free = S.Slope * Length;
	// Stairs that nobody looked at are a wall: past a place left out there is no more of them than between two looks.
	const float Steep = std::max(Free, S.Stairs * std::min(Length, S.Step));
	return std::min(S.WallCost, S.StairsCost * std::max(0.f, std::min(Rise, Steep) - Free) + std::max(0.f, Rise - Steep));
}

/** Leaves the highest of the surfaces that are one. Call before asking which are things. */
inline void Merge(std::vector<FSurface>& Surfaces, const FSettings& S = FSettings())
{
	std::sort(Surfaces.begin(), Surfaces.end(), [](const FSurface& A, const FSurface& B) { return A.Height > B.Height; });
	std::vector<FSurface> Kept;
	for (const FSurface& Surface : Surfaces)
	{
		if (Kept.empty() || Kept.back().Height - Surface.Height > S.Coat)
		{
			Kept.push_back(Surface);
		}
	}
	Surfaces.swap(Kept);
}

/** Has this surface another so close below that one of the two is not ground? */
inline bool IsAsked(const std::vector<FSurface>& Surfaces, std::size_t Index, const FSettings& S = FSettings())
{
	return Index + 1 < Surfaces.size() && Surfaces[Index].Height - Surfaces[Index + 1].Height < S.Ceiling;
}

struct FProfile
{
	std::vector<float> Along;
	std::vector<float> Heights;
	/** The looks where the ground was met. */
	int Met = 0;

	bool IsKnown() const { return !Heights.empty(); }

	float At(float Where) const
	{
		const auto After = std::upper_bound(Along.begin(), Along.end(), Where);
		if (After == Along.begin())
		{
			return Heights.front();
		}
		if (After == Along.end())
		{
			return Heights.back();
		}
		const std::size_t B = static_cast<std::size_t>(After - Along.begin());
		const float Length = Along[B] - Along[B - 1];
		return Length > 0.f ? Heights[B - 1] + (Heights[B] - Heights[B - 1]) * (Where - Along[B - 1]) / Length : Heights[B];
	}
};

/**
 * The way through the surfaces that costs least: it rises and falls little, is near the street's level and is neither buried
 * nor on top of things. Not known when no look, or fewer than one in four, met the ground.
 */
inline FProfile Work(const std::vector<FSample>& Samples, const FSettings& S = FSettings())
{
	struct FFrom
	{
		std::size_t Sample = 0;
		std::size_t Surface = 0;
		bool bNone = true;
	};
	FProfile Out;
	const std::size_t Count = Samples.size();
	std::vector<std::vector<float>> Cost(Count);
	std::vector<std::vector<FFrom>> From(Count);
	float Least = S.LeftOut * static_cast<float>(Count);
	FFrom Last;
	for (std::size_t I = 0; I < Count; ++I)
	{
		const std::vector<FSurface>& Here = Samples[I].Surfaces;
		for (std::size_t H = 0; H < Here.size(); ++H)
		{
			float Best = S.LeftOut * static_cast<float>(I);
			FFrom BestFrom;
			for (std::size_t K = I; K-- > 0 && static_cast<int>(I - K) <= S.LeftOutRow + 1;)
			{
				const float Length = std::fabs(Samples[I].Along - Samples[K].Along);
				const float Skipped = S.LeftOut * static_cast<float>(I - K - 1);
				for (std::size_t J = 0; J < Samples[K].Surfaces.size(); ++J)
				{
					const float Way = Cost[K][J] + Skipped + RiseCost(std::fabs(Here[H].Height - Samples[K].Surfaces[J].Height), Length, S);
					if (Way < Best)
					{
						Best = Way;
						BestFrom.Sample = K;
						BestFrom.Surface = J;
						BestFrom.bNone = false;
					}
				}
			}
			Best += S.LevelWeight * std::min(S.LevelMost, std::fabs(Here[H].Height)) + (Here[H].Height < S.Deepest ? S.TooDeep : 0.f);
			// The nearest above that goes on, however many things stand between.
			bool bBuried = false;
			for (std::size_t Above = 0; Above < H; ++Above)
			{
				bBuried |= !Here[Above].bThing && Here[Above].Height - Here[H].Height < S.Ceiling;
			}
			Best += bBuried || Here[H].bThing ? S.Buried : 0.f;
			Cost[I].push_back(Best);
			From[I].push_back(BestFrom);
			const float Whole = Best + S.LeftOut * static_cast<float>(Count - 1 - I);
			if (Whole < Least)
			{
				Least = Whole;
				Last.Sample = I;
				Last.Surface = H;
				Last.bNone = false;
			}
		}
	}
	for (FFrom At = Last; !At.bNone; At = From[At.Sample][At.Surface])
	{
		Out.Along.push_back(Samples[At.Sample].Along);
		Out.Heights.push_back(Samples[At.Sample].Surfaces[At.Surface].Height);
	}
	std::reverse(Out.Along.begin(), Out.Along.end());
	std::reverse(Out.Heights.begin(), Out.Heights.end());
	Out.Met = static_cast<int>(Out.Heights.size());
	if (static_cast<std::size_t>(Out.Met) * 4 < Count)
	{
		return FProfile();
	}
	return Out;
}

/** The ground of a person at Where: what was found under him when it is near the height of his walkway, that height otherwise. */
inline float Hold(const FProfile& Profile, float Where, float Found, bool& bOutHeld, const FSettings& S = FSettings())
{
	// Where it changes at once (the head of a wall) both heights are right.
	const float Here = Profile.At(Where), Before = Profile.At(Where - S.Step * 0.5f), After = Profile.At(Where + S.Step * 0.5f);
	bOutHeld = Found < std::min({Here, Before, After}) - S.Down || Found > std::max({Here, Before, After}) + S.Up;
	return bOutHeld ? Here : Found;
}
} // namespace GTPWalkGround
