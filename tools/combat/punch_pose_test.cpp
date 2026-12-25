// The trunk of somebody who punches on the run (GTPPunchPose.h), outside Unreal, on a body of rounded human measures.
//   g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/combat/punch_pose_test.cpp -o /tmp/punch_pose_test && /tmp/punch_pose_test
#include "GTPPunchPose.h"

#include <cstdio>
#include <string>

using namespace GTPSeatPose;
using GTPPunchPose::EPart;
using GTPPunchPose::FSettings;
using GTPPunchPose::FTrunk;

static int Failures = 0;
static void Check(bool bOk, const char* What)
{
	std::printf("%s %s\n", bOk ? "ok  " : "FAIL", What);
	Failures += bOk ? 0 : 1;
}

namespace
{
constexpr double Rad = 3.14159265358979 / 180.0;
const FVec Z{0.0, 0.0, 1.0};

struct FMan
{
	std::vector<std::string> Names;
	std::vector<int> Parents;
	std::vector<EPart> Parts;
	std::vector<FBone> Rest;

	std::size_t Find(const std::string& Name) const
	{
		for (std::size_t K = 0; K < Names.size(); ++K)
		{
			if (Names[K] == Name)
			{
				return K;
			}
		}
		std::printf("FAIL no bone %s\n", Name.c_str());
		++Failures;
		return 0;
	}
	void Add(const std::string& Name, int Parent, EPart Part, const FVec& P, const FTurn& Q)
	{
		Names.push_back(Name);
		Parents.push_back(Parent);
		Parts.push_back(Part);
		Rest.push_back({P, UnitTurn(Q)});
	}
};

// Facing +Y, right hand on -X, as the engine's body in its own axes. The bones' own axes are any: they must not count.
FMan MakeMan()
{
	FMan M;
	const FTurn Odd{0.5, 0.5, -0.5, 0.5};
	M.Add("pelvis", -1, EPart::Follows, {0, 0, 95}, Odd);
	M.Add("thigh_r", 0, EPart::Follows, {-10, 0, 92}, Odd);
	M.Add("spine_01", 0, EPart::Trunk, {0, -1, 99}, {0.1, 0.7, 0.1, 0.7});
	M.Add("spine_02", 2, EPart::Trunk, {0, 0, 106}, {0.2, 0.7, 0.1, 0.7});
	M.Add("spine_03", 3, EPart::Trunk, {0, 0, 113}, {0.0, 0.7, 0.2, 0.7});
	M.Add("spine_04", 4, EPart::Trunk, {0, -1, 122}, {0.1, 0.6, 0.1, 0.7});
	M.Add("spine_05", 5, EPart::Trunk, {0, -3, 136}, {0.1, 0.7, 0.1, 0.5});
	M.Add("neck_01", 6, EPart::Trunk, {0, -2, 150}, Odd);
	M.Add("head", 7, EPart::Trunk, {0, 1, 162}, Odd);
	M.Add("clavicle_r", 6, EPart::Follows, {-2, -2, 147}, Odd);
	M.Add("upperarm_r", 9, EPart::Arm, {-18, -3, 146}, Odd);
	M.Add("hand_r", 10, EPart::Follows, {-20, 0, 92}, Odd);
	return M;
}

struct FBend
{
	/** Way the trunk is turned, and how far and which way it leans in all, shared between the vertebrae (degrees). */
	double Turned = 0.0;
	double Lean = 0.0;
	double Way = 0.0;
	/** The arm: straight out, that way and that high. */
	double ArmWay = 0.0;
	double ArmUp = 0.0;
};

/** A pose of the trunk as a clip gives it: the first vertebra has half the lean already (the hips of the clip). */
std::vector<FBone> Bend(const FMan& M, const FBend& B)
{
	std::vector<FBone> Pose = M.Rest;
	std::vector<FTurn> Turns(Pose.size());
	const FVec Axis = Rotate(About(Z, B.Way * Rad), {-1.0, 0.0, 0.0});
	for (std::size_t K = 0; K < Pose.size(); ++K)
	{
		double Part = 0.0;
		const std::string& Name = M.Names[K];
		if (Name.rfind("spine_0", 0) == 0)
		{
			Part = 0.5 + 0.125 * (Name[7] - '1');
		}
		const std::size_t P = M.Parents[K] < 0 ? 0 : static_cast<std::size_t>(M.Parents[K]);
		Turns[K] = Part > 0.0 ? After(About(Axis, B.Lean * Part * Rad), About(Z, B.Turned * Part * Rad)) : K == 0 ? FTurn{} : Turns[P];
		if (Name == "thigh_r")
		{
			Turns[K] = About({1.0, 0.0, 0.0}, 0.6);
		}
		if (Name == "upperarm_r")
		{
			const FVec Out = Rotate(About(Z, B.ArmWay * Rad), FVec{0.0, std::cos(B.ArmUp * Rad), std::sin(B.ArmUp * Rad)});
			Turns[K] = FromTo(M.Rest[K + 1].P - M.Rest[K].P, Out);
		}
		Pose[K].Q = After(Turns[K], M.Rest[K].Q);
		if (K > 0)
		{
			Pose[K].P = Pose[P].P + Rotate(Turns[P], M.Rest[K].P - M.Rest[P].P);
		}
	}
	return Pose;
}

double AngleBetween(const FVec& A, const FVec& B)
{
	return std::acos(std::clamp(Dot(Unit(A), Unit(B)), -1.0, 1.0)) / Rad;
}

/** The way the chest is turned, seen from above (degrees). */
double WayOf(const FMan& M, const std::vector<FBone>& Pose, std::size_t Bone)
{
	const FTurn& R = M.Rest[Bone].Q;
	const FVec Front = Rotate(After(Pose[Bone].Q, {-R.X, -R.Y, -R.Z, R.W}), {0.0, 1.0, 0.0});
	return std::atan2(-Front.X, Front.Y) / Rad;
}

double Apart(const std::vector<FBone>& A, const std::vector<FBone>& B)
{
	double Most = 0.0;
	for (std::size_t K = 0; K < A.size(); ++K)
	{
		Most = std::max(Most, Length(A[K].P - B[K].P));
	}
	return Most;
}
} // namespace

int main()
{
	const FMan M = MakeMan();
	const FSettings S;
	FTrunk Trunk;
	Trunk.Set(M.Rest, M.Parents, M.Parts);
	const std::size_t Hips = M.Find("spine_01"), Chest = M.Find("spine_05"), Neck = M.Find("neck_01"), Arm = M.Find("upperarm_r"), Hand = M.Find("hand_r");

	{
		std::vector<FBone> Pose = M.Rest;
		const double Lean = Trunk.Straighten(Pose, 1.0, S);
		Check(Lean < 0.01 && Apart(Pose, M.Rest) < 1e-9, "a man who stands upright: nothing changes, whatever the curve of his back");
	}
	{
		// The dive of the second punch, as on the films: turned to his left, bent that way by some 70 degrees.
		const FBend Dive{80.0, 70.0, 80.0, 60.0, -60.0};
		const std::vector<FBone> Clip = Bend(M, Dive);
		std::vector<FBone> Pose = Clip;
		const double Lean = Trunk.Straighten(Pose, 1.0, S);
		const double Before = AngleBetween(Clip[Neck].P - Clip[Hips].P, Z);
		const double After_ = AngleBetween(Pose[Neck].P - Pose[Hips].P, Z);
		std::printf("     the dive: chest %.0f degrees off upright, back %.0f; then %.0f and %.0f; head %.0f cm up, then %.0f\n", Lean, Before,
			Trunk.LeanOf(Chest, Pose[Chest].Q), After_, Clip[M.Find("head")].P.Z, Pose[M.Find("head")].P.Z);
		Check(Lean > 65.0 && Before > 45.0, "the clip dives in this test");
		Check(Trunk.LeanOf(Chest, Pose[Chest].Q) <= S.MostDeg && After_ <= S.MostDeg + 3.0, "on the run the back stays within 15 degrees of upright");
		Check(Trunk.LeanOf(M.Find("head"), Pose[M.Find("head")].Q) <= S.MostDeg, "and so does the head");
		Check(std::fabs(WayOf(M, Pose, Chest) - Dive.Turned) < 12.0, "the chest is still turned as the punch turns it");
		Check(Apart({Pose[0], Pose[1], Pose[Hips]}, {Clip[0], Clip[1], Clip[Hips]}) < 1e-9, "the hips and the legs are not touched");
		std::vector<FBone> None = Clip;
		Trunk.Straighten(None, 0.0, S);
		Check(Apart(None, Clip) == 0.0 && !Trunk.Moved(Chest), "standing: the clip as it is");
	}
	{
		// The blow itself: the chest 25 degrees towards the target, the arm level.
		const std::vector<FBone> Clip = Bend(M, {-30.0, 25.0, 0.0, 0.0, 0.0});
		std::vector<FBone> Pose = Clip;
		Trunk.Straighten(Pose, 1.0, S);
		const FVec Fist = Pose[Hand].P - Clip[Hand].P;
		std::printf("     the blow: fist %.0f cm ahead of the hips, then %.0f; %.0f cm up, then %.0f\n", Clip[Hand].P.Y, Pose[Hand].P.Y, Clip[Hand].P.Z, Pose[Hand].P.Z);
		Check(AngleBetween(Pose[Hand].P - Pose[Arm].P, Clip[Hand].P - Clip[Arm].P) < 1.0, "the arm still points where the punch sends it");
		Check(std::fabs(Fist.Y) < 12.0 && std::fabs(Fist.Z) < 8.0, "the fist lands within a hand of where it did");
	}
	{
		// Every way and every lean: bones keep their length, nothing jumps from one step to the next.
		bool bWithin = true, bLengths = true;
		double Jump = 0.0, ClipJump = 0.0;
		for (int Way = 0; Way < 360; Way += 15)
		{
			std::vector<FBone> LastPose, LastClip;
			for (double Lean = 0.0; Lean <= 100.0; Lean += 1.0)
			{
				const std::vector<FBone> Clip = Bend(M, {Lean - 40.0, Lean, static_cast<double>(Way), 0.5 * Lean, 0.0});
				std::vector<FBone> Pose = Clip;
				Trunk.Straighten(Pose, 1.0, S);
				for (std::size_t K = 1; K < Pose.size(); ++K)
				{
					const std::size_t P = static_cast<std::size_t>(M.Parents[K]);
					bLengths = bLengths && std::fabs(Length(Pose[K].P - Pose[P].P) - Length(Clip[K].P - Clip[P].P)) < 1e-6;
					bWithin = bWithin && (M.Parts[K] != EPart::Trunk || Trunk.LeanOf(K, Pose[K].Q) <= S.MostDeg + 1e-6);
				}
				if (!LastPose.empty())
				{
					Jump = std::max(Jump, Apart(Pose, LastPose));
					ClipJump = std::max(ClipJump, Apart(Clip, LastClip));
				}
				LastPose = Pose;
				LastClip = Clip;
			}
		}
		std::printf("     largest step for a degree of lean: %.1f cm in the clip, %.1f straightened\n", ClipJump, Jump);
		Check(bWithin, "any lean, any way: never past 15 degrees");
		Check(bLengths, "no bone gets longer");
		Check(Jump < 1.5 * ClipJump, "no jump");
	}
	{
		bool bGrows = true;
		for (double Speed = 0.0; Speed < 700.0; Speed += 5.0)
		{
			bGrows = bGrows && GTPPunchPose::SpeedShare(Speed + 5.0, S) >= GTPPunchPose::SpeedShare(Speed, S);
		}
		Check(GTPPunchPose::SpeedShare(0.0, S) == 0.0 && GTPPunchPose::SpeedShare(100.0, S) == 0.0 && GTPPunchPose::SpeedShare(300.0, S) == 1.0 && bGrows,
			"nothing when he stands, all of it when he runs");
	}
	std::printf(Failures == 0 ? "PASS\n" : "FAIL: %d\n", Failures);
	return Failures == 0 ? 0 : 1;
}
