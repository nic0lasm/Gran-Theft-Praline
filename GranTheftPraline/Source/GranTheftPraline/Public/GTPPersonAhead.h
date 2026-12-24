#pragma once

#include <algorithm>
#include <cmath>
#include <vector>

/**
 * Somebody on foot on the road in front of a car, or who will be there before the car has passed
 * (docs/gameplay/pedestrians-mass.md). Engine-free, tested by tools/pedestrians/person_ahead_test.cpp.
 * Units: metres, seconds.
 */
namespace GTPPersonAhead
{
struct FPerson
{
	float X = 0.f;
	float Y = 0.f;
	float VX = 0.f;
	float VY = 0.f;
};

struct FSettings
{
	/** From the middle of the car to its front bumper, as the driver's sweep has it (GTPTraffic, ProbeAhead). */
	float Front = 2.3f;
	/** Half of the way the car needs, with a little room for the person. */
	float HalfWidth = 1.5f;
	/** Looked at this far ahead, and further at speed: SecondsAhead of its way. */
	float Reach = 12.f;
	float SecondsAhead = 2.5f;
	/** Somebody beside the car's way who walks towards it counts when he is on it this long before the car at the latest. */
	float Margin = 0.9f;
	float Longest = 4.f;
};

/** Free distance in front of the bumper (m) to the nearest of them; negative: nobody. */
inline float Find(float CarX, float CarY, float Yaw, float Speed, const std::vector<FPerson>& People, const FSettings& S = FSettings())
{
	const float FX = std::cos(Yaw), FY = std::sin(Yaw);
	const float Going = std::max(Speed, 0.f);
	const float Far = S.Reach + Going * S.SecondsAhead;
	float Nearest = -1.f;
	for (const FPerson& P : People)
	{
		const float DX = P.X - CarX, DY = P.Y - CarY;
		const float Ahead = DX * FX + DY * FY - S.Front;
		if (Ahead < -0.3f || Ahead > Far)
		{
			continue;
		}
		const float Side = DY * FX - DX * FY;
		const float Out = std::fabs(Side) - S.HalfWidth;
		if (Out > 0.f)
		{
			const float Across = P.VY * FX - P.VX * FY;
			const float Towards = Side > 0.f ? -Across : Across;
			if (Towards < 0.2f)
			{
				continue;
			}
			const float HeIsThere = Out / Towards;
			const float CarIsThere = Ahead / std::max(Going, 1.5f);
			if (HeIsThere > S.Longest || HeIsThere > CarIsThere + S.Margin)
			{
				continue;
			}
		}
		const float Free = std::max(Ahead - 0.3f, 0.f);
		Nearest = Nearest < 0.f ? Free : std::min(Nearest, Free);
	}
	return Nearest;
}
}
