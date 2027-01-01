// The lanes that lead to a place, over the last metres before it: where the traffic is kept off while somebody has to get there.
// Engine-free: tested by tools/vehicles/traffic_sim/junction_test.cpp.
#pragma once

#include <cstddef>
#include <vector>

namespace GTPClearWay
{
struct FLane
{
	float Metres = 0.f;
	std::vector<int> Exits;
};

/**
 * Lane At, where the place is AtMetres from its start, and every lane from whose end a way of less than Metres leads to
 * the place. Whole lanes: a queue anywhere on one reaches the crossroads behind it. In the order of their numbers.
 */
inline std::vector<int> LanesBefore(const std::vector<FLane>& Lanes, int At, float AtMetres, float Metres)
{
	std::vector<int> Found;
	if (At < 0 || static_cast<std::size_t>(At) >= Lanes.size() || Metres <= 0.f)
	{
		return Found;
	}
	// Metres from the start of each lane to the place; less than 0: no way known.
	std::vector<float> FromStart(Lanes.size(), -1.f);
	FromStart[static_cast<std::size_t>(At)] = AtMetres;
	for (bool bChanged = true; bChanged;)
	{
		bChanged = false;
		for (std::size_t Lane = 0; Lane < Lanes.size(); ++Lane)
		{
			for (const int Exit : Lanes[Lane].Exits)
			{
				if (Exit < 0 || static_cast<std::size_t>(Exit) >= Lanes.size() || Lane == static_cast<std::size_t>(At))
				{
					continue;
				}
				const float FromEnd = FromStart[static_cast<std::size_t>(Exit)];
				const float Way = FromEnd + Lanes[Lane].Metres;
				if (FromEnd >= 0.f && FromEnd < Metres && (FromStart[Lane] < 0.f || Way < FromStart[Lane]))
				{
					FromStart[Lane] = Way;
					bChanged = true;
				}
			}
		}
	}
	for (std::size_t Lane = 0; Lane < Lanes.size(); ++Lane)
	{
		if (FromStart[Lane] >= 0.f)
		{
			Found.push_back(static_cast<int>(Lane));
		}
	}
	return Found;
}
}
