#pragma once

// How often each passer-by with a body is posed anew, written without engine types (checked by
// tools/pedestrians/pose_share_test.cpp). A pose is what a passer-by costs most: about 0.2 ms of the game thread with its
// waits, whoever he is and whatever he does. By distance alone everybody close is posed at every image, behind the player
// too (the engine takes who casts a shadow for somebody seen): thirty poses an image in a crowd. Here the nearest ones in
// the picture are posed at every image, the next at every second one, the rest and those behind as rarely as the eye
// allows: the count hardly grows with the crowd.

#include <algorithm>
#include <cstddef>
#include <vector>

namespace GTPPoseShare
{
struct FSettings
{
	/** So many are posed at every image, and so many after them at every second one. 0 for Whole: by distance alone. */
	int Whole = 8;
	int Half = 8;
	/** By distance (cm), times the care: every image, then Slow, then Slower. */
	float Full = 1500.f;
	float Far = 2500.f;
	/** Seconds between two poses. */
	float HalfEvery = 1.f / 30.f;
	float Slow = 0.05f;
	float Slower = 0.083f;
	/** Behind the camera only his shadow may be seen: Slow this close to the player (cm), Slower further. */
	float ShadowNear = 500.f;
	/** The rare ones differ by that share from one to the next, five in turn, or all would be posed in the same image for ever. */
	float Apart = 0.06f;
	/** Who is posed at every image keeps it until somebody is nearer by that much: two people side by side do not take it in turn. */
	float Keep = 150.f;
};

struct FPerson
{
	/** From the player (cm). */
	float Distance = 0.f;
	/** Within the picture, or close to its edge. */
	bool bInPicture = true;
	/** Seconds between two poses: what he had, then what he is given. */
	float Every = 0.f;
};

inline float ByDistance(const FSettings& S, float Distance, float Care)
{
	return Distance < S.Full * Care ? 0.f : (Distance < S.Far * Care ? S.Slow : S.Slower);
}

/** Poses an image, at this many seconds an image. */
inline float PosesAnImage(const std::vector<FPerson>& People, float ImageSeconds)
{
	float Sum = 0.f;
	for (const FPerson& P : People)
	{
		Sum += P.Every > ImageSeconds ? ImageSeconds / P.Every : 1.f;
	}
	return Sum;
}

class FShare
{
public:
	void Give(const FSettings& S, std::vector<FPerson>& People, float Care)
	{
		if (S.Whole <= 0)
		{
			for (FPerson& P : People)
			{
				P.Every = ByDistance(S, P.Distance, Care);
			}
			return;
		}
		Order.clear();
		for (std::size_t Index = 0; Index < People.size(); ++Index)
		{
			FPerson& P = People[Index];
			if (P.bInPicture)
			{
				Order.push_back({P.Distance - (P.Every <= 0.f ? S.Keep : 0.f), Index});
			}
			else
			{
				P.Every = Spread(S, P.Distance < S.ShadowNear ? S.Slow : S.Slower, Index);
			}
		}
		std::sort(Order.begin(), Order.end(), [](const FRank& A, const FRank& B) { return A.Key < B.Key || (A.Key == B.Key && A.Index < B.Index); });
		for (std::size_t Rank = 0; Rank < Order.size(); ++Rank)
		{
			FPerson& P = People[Order[Rank].Index];
			const int Before = static_cast<int>(Rank);
			const float Every = std::max(ByDistance(S, P.Distance, Care), Before < S.Whole ? 0.f : (Before < S.Whole + S.Half ? S.HalfEvery : S.Slow));
			P.Every = Every >= S.Slow ? Spread(S, Every, Order[Rank].Index) : Every;
		}
	}

private:
	static float Spread(const FSettings& S, float Every, std::size_t Index) { return Every * (1.f + S.Apart * static_cast<float>(Index % 5)); }

	struct FRank
	{
		float Key;
		std::size_t Index;
	};
	std::vector<FRank> Order;
};
} // namespace GTPPoseShare
