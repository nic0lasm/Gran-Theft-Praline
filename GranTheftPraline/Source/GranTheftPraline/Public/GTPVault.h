#pragma once

// Over a bench, a barrier, a low wall, or up on it: which of the two, with which clip, from when in it and down to where.
// Checked outside Unreal by tools/vehicles/vault_test.
//
// The list of controls promises "Jump, climb". The character came with clips to do it, but its Blueprint only climbs the
// blocks of its own demonstration level: in the city he jumped on the spot in front of every bench. Here the jump key
// first looks at what stands before him. What he may do is kept small on purpose: never on or over something he could not
// come back from, never where his body has no room, otherwise the key jumps as it always did.
//
// Lengths in cm, heights above his feet, seconds. No engine types.

#include <algorithm>

namespace GTPVault
{
enum class EDoes
{
	Jump,
	/** Over it, down on the other side. */
	Over,
	/** Up on it. */
	On
};

enum class EPace
{
	Stand,
	Walk,
	Run
};

struct FSettings
{
	/** Lower than this his legs step over it by themselves; higher, his hands do not reach. */
	float LeastCm = 46.f;
	float MostCm = 130.f;
	/** Goes over what is no deeper than this from front to back. */
	float DeepCm = 80.f;
	/** From the far edge to the middle of his body when he lands. */
	float LandRoomCm = 50.f;
	/** The ground behind: at most this far under the top, or he could not come back; at most this far over his feet. */
	float BackUnderTopCm = 130.f;
	float BackOverFeetCm = 45.f;
	/** Stands this far in from the edge once he is up. */
	float OnRoomCm = 60.f;
	/** Up there the top is this even. */
	float EvenCm = 15.f;
	/** Looks this far from the middle of his body, by pace. */
	float LookStandCm = 110.f;
	float LookWalkCm = 170.f;
	float LookRunCm = 290.f;
	/** Faster than these (cm/s) he walks, he runs. */
	float WalkCmS = 100.f;
	float RunCmS = 350.f;
	/** He goes straight over: beyond this angle between his way and the thing it is not what he wants. */
	float SquareDeg = 50.f;
};

inline EPace PaceOf(float SpeedCmS, const FSettings& S)
{
	return SpeedCmS >= S.RunCmS ? EPace::Run : SpeedCmS >= S.WalkCmS ? EPace::Walk : EPace::Stand;
}

inline float LookCm(float SpeedCmS, const FSettings& S)
{
	const EPace Pace = PaceOf(SpeedCmS, S);
	return Pace == EPace::Run ? S.LookRunCm : Pace == EPace::Walk ? S.LookWalkCm : S.LookStandCm;
}

/** The top is felt from above at these distances behind its face. */
inline constexpr int Feels = 9;
inline constexpr float FeelFirstCm = 3.f;
inline constexpr float FeelEveryCm = 12.f;
inline float FeelAt(int Index)
{
	return FeelFirstCm + FeelEveryCm * static_cast<float>(Index);
}
/** Nothing there; something over his reach, or a ceiling. */
inline constexpr float Nothing = -1000.f;
inline constexpr float TooHigh = 1000.f;

/** What was felt, for one way of taking it. */
struct FTop
{
	bool bGood = false;
	float HeightCm = 0.f;
	/** From the face to where his hand goes, and from there to the far edge. */
	float EdgeCm = 0.f;
	float DepthCm = 0.f;
};

/** Where it begins: the face may be rounded, the first feel then finds nothing. */
inline int FirstFelt(const float (&Heights)[Feels], const FSettings& S)
{
	return Heights[0] >= S.LeastCm ? 0 : Heights[1] >= S.LeastCm ? 1 : -1;
}

/** As something to go over: it ends soon enough, and all of it is within his reach. */
inline FTop TopToGoOver(const float (&Heights)[Feels], const FSettings& S)
{
	FTop Top;
	const int First = FirstFelt(Heights, S);
	if (First < 0)
	{
		return Top;
	}
	int End = First;
	while (End < Feels && Heights[End] >= S.LeastCm)
	{
		Top.HeightCm = std::max(Top.HeightCm, Heights[End]);
		++End;
	}
	if (End == Feels || Top.HeightCm > S.MostCm)
	{
		return Top;
	}
	// His hand goes on the highest part: the back of a bench, not its seat.
	int Hand = First;
	while (Heights[Hand] < Top.HeightCm - 10.f)
	{
		++Hand;
	}
	Top.EdgeCm = Hand == 0 ? 0.f : FeelAt(Hand) - FeelEveryCm * 0.5f;
	const float Far = FeelAt(End) - FeelEveryCm * 0.5f;
	Top.DepthCm = std::max(0.f, Far - Top.EdgeCm);
	Top.bGood = Far <= S.DeepCm;
	return Top;
}

/** As something to stand on: even from the edge to where he stands. */
inline FTop TopToGetOn(const float (&Heights)[Feels], const FSettings& S)
{
	FTop Top;
	const int First = FirstFelt(Heights, S);
	if (First < 0)
	{
		return Top;
	}
	int Hand = First;
	while (Hand + 1 < Feels && FeelAt(Hand) < 20.f && Heights[Hand + 1] > Heights[Hand] + 10.f)
	{
		++Hand;
	}
	Top.HeightCm = Heights[Hand];
	Top.EdgeCm = Hand == 0 ? 0.f : FeelAt(Hand) - FeelEveryCm * 0.5f;
	if (Top.HeightCm > S.MostCm || Top.HeightCm < S.LeastCm)
	{
		return Top;
	}
	for (int Index = Hand; Index < Feels && FeelAt(Index) <= Top.EdgeCm + S.OnRoomCm + FeelEveryCm * 0.5f; ++Index)
	{
		if (Heights[Index] < Top.HeightCm - S.EvenCm || Heights[Index] > Top.HeightCm + S.EvenCm)
		{
			return Top;
		}
	}
	Top.DepthCm = S.OnRoomCm;
	Top.bGood = true;
	return Top;
}

/** Where his hand was felt, behind the face. */
inline float HandCm(const FTop& Top)
{
	return Top.EdgeCm > 0.f ? Top.EdgeCm + FeelEveryCm * 0.5f : FeelFirstCm;
}

/** A post, a bollard: he goes round it, nobody climbs that. Heights felt to the left and to the right of his hand. */
inline bool IsWide(float LeftCm, float RightCm, const FTop& Top)
{
	const auto Same = [&Top](float HeightCm) { return HeightCm > Top.HeightCm - 20.f && HeightCm < Top.HeightCm + 20.f; };
	return Same(LeftCm) || Same(RightCm);
}

/** Ground behind, above his feet (Nothing: none found): he can land there, and come back. */
inline bool IsGroundGood(float BackCm, const FTop& Top, const FSettings& S)
{
	return BackCm <= S.BackOverFeetCm && Top.HeightCm - BackCm <= S.BackUnderTopCm;
}

/** The character's own clips, as their distance curves and their warp windows have them. */
struct FClip
{
	const char* Name;
	/** The middle of his body is this far from the edge when the clip begins, and comes this much nearer a second. */
	float FromCm;
	float PerSecond;
	/** It can begin no later than this: there its hands start for the edge. */
	float LatestSeconds;
	/** Feet down this far behind the edge (over), by itself. */
	float LandCm;
	/** He may run on from here. */
	float FreeSeconds;
};

inline constexpr FClip OverRun{"Hurdle_1_0_run_F", 429.f, 551.f, 0.5f, 118.f, 1.12f};
inline constexpr FClip OverWalk{"Hurdle_1_0_walk_F", 237.f, 204.f, 0.73f, 85.f, 1.84f};
inline constexpr FClip OverStand{"Hurdle_1_0_stand_F_V2", 75.f, 0.f, 0.f, 92.f, 1.02f};
inline constexpr FClip OnRun{"Mantle_1_0_run_F", 337.f, 550.f, 0.33f, 0.f, 0.73f};
inline constexpr FClip OnWalk{"Mantle_1_0_walk_F", 194.f, 204.f, 0.39f, 0.f, 1.33f};
inline constexpr FClip OnStand{"Mantle_1_0_stand_F", 75.f, 0.f, 0.f, 0.f, 1.42f};

/** GapCm: from the middle of his body to the edge. Walking up close to it there is no step left to take: as from a stand. */
inline const FClip& ClipFor(EDoes Does, float SpeedCmS, float GapCm, const FSettings& S)
{
	const EPace Pace = PaceOf(SpeedCmS, S);
	const bool bOver = Does == EDoes::Over;
	if (Pace == EPace::Run)
	{
		return bOver ? OverRun : OnRun;
	}
	return Pace == EPace::Walk && GapCm > 85.f ? (bOver ? OverWalk : OnWalk) : (bOver ? OverStand : OnStand);
}

/** Where in the clip he is as far from the edge as he is now. */
inline float StartSeconds(const FClip& Clip, float GapCm)
{
	return Clip.PerSecond > 0.f ? std::clamp((Clip.FromCm - GapCm) / Clip.PerSecond, 0.f, Clip.LatestSeconds) : 0.f;
}

/** As near to the far edge as his body can come down. */
inline float NearestLandCm(const FTop& Top, const FSettings& S)
{
	return Top.DepthCm + S.LandRoomCm;
}

/** The middle of his body lands this far behind the edge: where the clip puts him, never nearer than his body needs. */
inline float LandCm(const FClip& Clip, const FTop& Top, const FSettings& S)
{
	return std::max(Clip.LandCm, NearestLandCm(Top, S));
}
} // namespace GTPVault
