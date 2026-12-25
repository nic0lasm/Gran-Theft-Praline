#pragma once

// Which shoulder the on-foot camera looks over when a wall is near, written without engine types (checked by
// tools/character/camera_shoulder_test.cpp).
//
// The camera is 38 cm to the right of the player and 3 m behind him. Along a front on his right the way to that place
// ends in the wall after a few centimetres, and the camera was in his head, in and out again at every pilaster (film of
// 25 December: nearest 16 cm, the player hidden 40 to 100 % of the time). The shoulder gives way before the arm: behind
// his head, over the other shoulder, or a step further out, there is most often all the room the arm wants.

#include <algorithm>
#include <cmath>

namespace GTPCameraShoulder
{
struct FSettings
{
	/** The arm has its room from this share of its length on. */
	float Good = 0.93f;
	/** What a place away from his own shoulder costs, against a longer arm: this share of the arm for each offset. */
	float SideCost = 0.06f;
	/** Nearer to his own shoulder again once there has been room there for so long (s). */
	float BackAfter = 0.7f;
	/** How fast the camera goes there and comes back (1/s). */
	float GoRate = 11.f;
	float BackRate = 3.f;
};

/** The places tried, in shares of the shoulder's offset: 1 is his own shoulder, 0 behind his head, -1 over the other one. */
constexpr int Places = 9;
constexpr float PlaceAt[Places] = {-2.5f, -1.75f, -1.f, -0.5f, 0.f, 0.5f, 1.f, 1.75f, 2.5f};
constexpr int Home = 6;

struct FShoulder
{
	/** The place wanted, and where the camera is on its way there. */
	int Wanted = Home;
	float Share = 1.f;
	float RoomFor = 0.f;
};

/**
 * One frame. Arm: tells for a share of the offset how much of the arm is free (0..1); asked once or twice when there is
 * room, for every place when there is none.
 */
template <typename ArmType>
inline void Step(FShoulder& At, ArmType&& Arm, float Dt, const FSettings& S = FSettings())
{
	const float Free = Arm(PlaceAt[At.Wanted]);
	if (Free < S.Good)
	{
		int Best = At.Wanted;
		float Most = Free - S.SideCost * std::fabs(PlaceAt[At.Wanted] - 1.f);
		for (int Place = 0; Place < Places; ++Place)
		{
			if (Place == At.Wanted)
			{
				continue;
			}
			// Not from one to the other for a trifle.
			const float Worth = Arm(PlaceAt[Place]) - S.SideCost * std::fabs(PlaceAt[Place] - 1.f);
			if (Worth > Most + (Best == At.Wanted ? 0.05f : 0.f))
			{
				Best = Place;
				Most = Worth;
			}
		}
		At.Wanted = Best;
		At.RoomFor = 0.f;
	}
	else if (At.Wanted != Home)
	{
		const int Nearer = At.Wanted + (At.Wanted < Home ? 1 : -1);
		At.RoomFor = Arm(PlaceAt[Nearer]) >= S.Good ? At.RoomFor + Dt : 0.f;
		if (At.RoomFor >= S.BackAfter)
		{
			At.Wanted = Nearer;
			At.RoomFor = 0.f;
		}
	}
	const float To = PlaceAt[At.Wanted];
	At.Share += (To - At.Share) * (1.f - std::exp(-(std::fabs(To - 1.f) > std::fabs(At.Share - 1.f) ? S.GoRate : S.BackRate) * Dt));
}

/** Hidden while the camera is in him: at once, and shown again only when it is well out of him and has been for a moment. */
struct FInHead
{
	bool bHidden = false;
	float OutFor = 0.f;
};

inline bool StepInHead(FInHead& At, float Distance, float Nearest, float Dt, float Further = 15.f, float OutSeconds = 0.15f)
{
	At.OutFor = Distance >= Nearest + Further ? At.OutFor + Dt : 0.f;
	At.bHidden = Distance < Nearest || (At.bHidden && At.OutFor < OutSeconds);
	return At.bHidden;
}
} // namespace GTPCameraShoulder
