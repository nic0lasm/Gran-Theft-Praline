#pragma once

// The height of the road along a lane, written without engine types so it can be tested outside Unreal
// (tools/vehicles/wanted_sim/street_height_test.cpp). Units: centimetres.
//
// The lanes have no height of their own (0 everywhere): each car looked for the ground from above, four times a second,
// from 3 m over its own height. Under a building that comes out over the road it found a cornice, then from there the
// next one, and climbed to the roof: four cars at 17 to 27 m in the rue Simon-Maupin (visit of 23/12, the day the
// photographed buildings came onto the map). So the road's height is worked out once for the whole lane, from every
// surface met under each of its points: a road goes on from one point to the next and stays near the street's level, a
// cornice or a roof does neither. No car is put more than a step above it.

#include <algorithm>
#include <cmath>
#include <cstddef>
#include <vector>

namespace GTPStreetHeight
{
struct FSettings
{
	/** What a road may rise or fall by, per unit of length, at no cost. */
	float Slope = 0.12f;
	/**
	 * Weight of the distance to the street's level (0): it only decides between two ways that are both level. Up to
	 * LevelMost, so that it never costs as much as leaving the point out: a street on a hill is a street.
	 */
	float LevelWeight = 0.02f;
	float LevelMost = 1000.f;
	/** What leaving a sample out costs: a few points under a building where the road is not met do not make a hill. */
	float LeftOut = 25.f;
	/** Surfaces this near above the one chosen are the same road: its coat over the ground under it. */
	float Coat = 45.f;
	/** Higher than this above the road is not the road: a car is never put there. */
	float StepUp = 100.f;
};

/** A point of the lane: how far along it, and the heights of the surfaces met there, in any order (none = not known). */
struct FSample
{
	float Along = 0.f;
	std::vector<float> Heights;
};

/**
 * The road's height at each sample: the way through the surfaces that rises and falls least, leaving out the samples
 * where the road is not met. Those take the height between their neighbours'. Empty when no sample has any surface.
 */
inline std::vector<float> Profile(const std::vector<FSample>& Samples, const FSettings& S)
{
	const std::size_t Count = Samples.size();
	const std::size_t None = Count;
	struct FFrom
	{
		std::size_t Sample;
		std::size_t Height;
	};
	std::vector<std::vector<float>> Cost(Count);
	std::vector<std::vector<FFrom>> From(Count);
	float Least = 1.e30f;
	FFrom Last{None, 0};
	for (std::size_t I = 0; I < Count; ++I)
	{
		for (std::size_t H = 0; H < Samples[I].Heights.size(); ++H)
		{
			const float Height = Samples[I].Heights[H];
			// The first of the way, all before it left out; or after any earlier one, those between left out.
			float Best = S.LeftOut * static_cast<float>(I);
			FFrom BestFrom{None, 0};
			for (std::size_t K = 0; K < I; ++K)
			{
				const float Free = S.Slope * std::fabs(Samples[I].Along - Samples[K].Along);
				const float Skipped = S.LeftOut * static_cast<float>(I - K - 1);
				for (std::size_t J = 0; J < Samples[K].Heights.size(); ++J)
				{
					const float Way = Cost[K][J] + Skipped + std::max(0.f, std::fabs(Height - Samples[K].Heights[J]) - Free);
					if (Way < Best)
					{
						Best = Way;
						BestFrom = {K, J};
					}
				}
			}
			Best += S.LevelWeight * std::min(S.LevelMost, std::fabs(Height));
			Cost[I].push_back(Best);
			From[I].push_back(BestFrom);
			const float Whole = Best + S.LeftOut * static_cast<float>(Count - 1 - I);
			if (Whole < Least)
			{
				Least = Whole;
				Last = {I, H};
			}
		}
	}
	if (Last.Sample == None)
	{
		return {};
	}
	std::vector<float> Road(Count, 0.f);
	std::vector<std::size_t> Met;
	for (FFrom At = Last; At.Sample != None; At = From[At.Sample][At.Height])
	{
		const std::vector<float>& Heights = Samples[At.Sample].Heights;
		float Top = Heights[At.Height];
		for (const float Height : Heights)
		{
			if (Height > Top && Height <= Heights[At.Height] + S.Coat)
			{
				Top = Height;
			}
		}
		Road[At.Sample] = Top;
		Met.push_back(At.Sample);
	}
	std::reverse(Met.begin(), Met.end());
	// Before, between and beyond the samples of the way.
	for (std::size_t I = 0; I < Met.front(); ++I)
	{
		Road[I] = Road[Met.front()];
	}
	for (std::size_t K = 0; K < Met.size(); ++K)
	{
		const std::size_t A = Met[K];
		const std::size_t B = K + 1 < Met.size() ? Met[K + 1] : Count;
		for (std::size_t I = A + 1; I < B; ++I)
		{
			const float Length = B < Count ? Samples[B].Along - Samples[A].Along : 0.f;
			Road[I] = Length > 1.f ? Road[A] + (Road[B] - Road[A]) * (Samples[I].Along - Samples[A].Along) / Length : Road[A];
		}
	}
	return Road;
}

/** Can a car be put at this height, where the road is at Road? */
inline bool IsOnRoad(float Height, float Road, const FSettings& S)
{
	return Height <= Road + S.StepUp;
}
} // namespace GTPStreetHeight
