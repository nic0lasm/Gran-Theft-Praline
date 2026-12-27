#pragma once

// The trunk of somebody who punches on the run (checked by tools/combat/punch_pose_test.cpp).
//
// The punches are made for a man who stands: his hips go down and his back dives to one side before the second one. Only
// the back and the arms are taken from them, the legs keep running: at five metres a second that dive, head towards the
// ground, looks like a fall. Here every vertebra keeps the way it is turned (the blow comes from there) and may lean only
// so far from upright; what leans less than that is not touched. The arms follow the chest, but for the first degrees,
// which they keep to themselves: the fist still goes where the punch sends it.
//
// In the axes of the body, Z up, cm. No engine types.

#include "GTPSeatPose.h"

#include <algorithm>
#include <cmath>
#include <cstddef>
#include <vector>

namespace GTPPunchPose
{
using GTPSeatPose::FBone;
using GTPSeatPose::FTurn;
using GTPSeatPose::FVec;

struct FSettings
{
	/** A lean up to FreeDeg is left as it is; beyond, it comes near MostDeg without ever going past it. */
	double FreeDeg = 8.0;
	double MostDeg = 15.0;
	/** What the arms may turn back at the shoulder, to keep the way the punch gives them. */
	double ArmsKeepDeg = 20.0;
	/** Nothing changes below the first speed, everything counts from the second (cm/s). A walk is about 165, a run 500. */
	double FromSpeed = 120.0;
	double FullSpeed = 280.0;
};

enum class EPart : int
{
	/** Goes with its parent. */
	Follows = 0,
	/** A vertebra, the neck or the head: held upright. */
	Trunk = 1,
	/** The upper arm: goes with the chest but for ArmsKeepDeg. */
	Arm = 2
};

/** How much of the correction counts at this speed over the ground (0 to 1). */
inline double SpeedShare(double Speed, const FSettings& S)
{
	const double T = std::clamp((Speed - S.FromSpeed) / std::max(1.0, S.FullSpeed - S.FromSpeed), 0.0, 1.0);
	return T * T * (3.0 - 2.0 * T);
}

/** The lean shown for a lean of the clip (degrees). */
inline double Allowed(double LeanDeg, const FSettings& S)
{
	const double Room = std::max(0.01, S.MostDeg - S.FreeDeg);
	return LeanDeg <= S.FreeDeg ? LeanDeg : S.FreeDeg + Room * (1.0 - std::exp(-(LeanDeg - S.FreeDeg) / Room));
}

class FTrunk
{
public:
	/** InRest: each bone in the body's axes, in the skeleton's rest pose, where he stands upright. Parents come first. */
	void Set(const std::vector<FBone>& InRest, const std::vector<int>& InParents, const std::vector<EPart>& InParts)
	{
		Up.clear();
		Parents.clear();
		Parts.clear();
		if (InRest.size() != InParents.size() || InRest.size() != InParts.size())
		{
			return;
		}
		for (const FBone& Bone : InRest)
		{
			// Upright, in the bone's own axes: its lean is where that direction points now. The curve of the back does not count.
			Up.push_back(GTPSeatPose::Rotate({-Bone.Q.X, -Bone.Q.Y, -Bone.Q.Z, Bone.Q.W}, {0.0, 0.0, 1.0}));
		}
		Parents = InParents;
		Parts = InParts;
	}

	std::size_t Num() const { return Up.size(); }

	/** How far that bone leans from upright (degrees). */
	double LeanOf(std::size_t Bone, const FTurn& Q) const
	{
		const FVec Now = GTPSeatPose::Rotate(Q, Up[Bone]);
		return std::atan2(std::sqrt(Now.X * Now.X + Now.Y * Now.Y), Now.Z) * Deg;
	}

	/** Straightens the pose, Share of the way (0: not a bit is changed). Returns how far the most leant vertebra was. */
	double Straighten(std::vector<FBone>& Pose, double Share, const FSettings& S)
	{
		const std::size_t Bones = std::min(Up.size(), Pose.size());
		Turned.assign(Bones, FTurn{});
		Was.resize(Bones);
		bMoves.assign(Bones, 0);
		double Most = 0.0;
		for (std::size_t Bone = 0; Bone < Bones; ++Bone)
		{
			Was[Bone] = Pose[Bone];
			const int Parent = Parents[Bone];
			const bool bWithParent = Parent >= 0 && bMoves[static_cast<std::size_t>(Parent)] != 0;
			FTurn Turn = bWithParent ? Turned[static_cast<std::size_t>(Parent)] : FTurn{};
			bMoves[Bone] = bWithParent ? 1 : 0;
			if (Parts[Bone] == EPart::Trunk)
			{
				const double Lean = LeanOf(Bone, Was[Bone].Q);
				Most = std::max(Most, Lean);
				const double Back = Share * (Lean - Allowed(Lean, S));
				Turn = Back > 1e-6 ? Upwards(GTPSeatPose::Rotate(Was[Bone].Q, Up[Bone]), Back) : FTurn{};
				bMoves[Bone] = bWithParent || Back > 1e-6 ? 1 : 0;
			}
			else if (Parts[Bone] == EPart::Arm && bWithParent)
			{
				Turn = LessOf(Turn, S.ArmsKeepDeg);
			}
			if (bMoves[Bone] == 0)
			{
				continue;
			}
			Turned[Bone] = Turn;
			Pose[Bone].Q = GTPSeatPose::UnitTurn(GTPSeatPose::After(Turn, Was[Bone].Q));
			if (bWithParent)
			{
				const std::size_t P = static_cast<std::size_t>(Parent);
				Pose[Bone].P = Pose[P].P + GTPSeatPose::Rotate(Turned[P], Was[Bone].P - Was[P].P);
			}
		}
		return Most;
	}

	/** Did the last Straighten move that bone? */
	bool Moved(std::size_t Bone) const { return Bone < bMoves.size() && bMoves[Bone] != 0; }

private:
	static constexpr double Deg = 180.0 / 3.14159265358979;

	/** The turn that brings Now nearer to upright by that many degrees. */
	static FTurn Upwards(const FVec& Now, double Degrees)
	{
		const FVec Axis = GTPSeatPose::Cross(Now, {0.0, 0.0, 1.0});
		const FVec Round = GTPSeatPose::Length(Axis) > 1e-6 ? GTPSeatPose::Unit(Axis) : FVec{1.0, 0.0, 0.0};
		return GTPSeatPose::About(Round, Degrees / Deg);
	}

	/** The same turn, fewer degrees; none if it had no more than that. */
	static FTurn LessOf(const FTurn& Q, double Degrees)
	{
		const double Sin = std::sqrt(Q.X * Q.X + Q.Y * Q.Y + Q.Z * Q.Z);
		const double Angle = 2.0 * std::atan2(Sin, std::fabs(Q.W)) * Deg;
		if (Sin < 1e-9 || Angle <= Degrees)
		{
			return {};
		}
		const double Sign = Q.W < 0.0 ? -1.0 : 1.0;
		return GTPSeatPose::About(FVec{Q.X, Q.Y, Q.Z} * (Sign / Sin), (Angle - Degrees) / Deg);
	}

	std::vector<FVec> Up;
	std::vector<int> Parents;
	std::vector<EPart> Parts;
	// Kept from one call to the next: no memory asked for at each frame.
	std::vector<FTurn> Turned;
	std::vector<FBone> Was;
	std::vector<unsigned char> bMoves;
};
} // namespace GTPPunchPose
