// The driver's pose at the wheel (GTPSeatPose.h), outside Unreal, on a body of rounded human measures.
//   g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/vehicles/seat_pose_test/seat_pose_test.cpp -o /tmp/seat_pose_test && /tmp/seat_pose_test
// With a file: another skeleton, one "name parent px py pz qx qy qz qw" a line, each bone in the body's space.
#include "GTPSeatPose.h"

#include <cstdio>
#include <fstream>
#include <map>
#include <string>

using namespace GTPSeatPose;

static int Failures = 0;
#define CHECK(Cond) do { if (!(Cond)) { std::printf("FAIL line %d: %s\n", __LINE__, #Cond); ++Failures; } } while (0)

namespace
{
constexpr double Rad = 3.14159265358979 / 180.0;

struct FSkeleton
{
	std::vector<std::string> Names;
	std::vector<int> Parents;
	std::vector<FBone> Rest;

	int Find(const std::string& Name) const
	{
		for (std::size_t K = 0; K < Names.size(); ++K)
		{
			if (Names[K] == Name)
			{
				return static_cast<int>(K);
			}
		}
		return -1;
	}
	void Add(const std::string& Name, const std::string& Parent, const FVec& P)
	{
		Parents.push_back(Find(Parent));
		Names.push_back(Name);
		Rest.push_back({P, {}});
	}
};

/** Standing, arms at 45 degrees, looking along +Y as the engine's bodies do: his left is +X. */
FSkeleton RoundedBody()
{
	FSkeleton S;
	S.Add("root", "", {0, 0, 0});
	S.Add("pelvis", "root", {0, 0, 96});
	S.Add("spine_01", "pelvis", {0, 0, 100});
	S.Add("spine_05", "spine_01", {0, -2, 135});
	S.Add("neck_01", "spine_05", {0, -3, 152});
	S.Add("head", "neck_01", {0, -1, 164});
	for (const double Side : {1.0, -1.0})
	{
		const std::string E = Side > 0 ? "_l" : "_r";
		const double D = 0.70710678;
		auto Arm = [Side, D](double Along, double Fore) { return FVec{Side * (18 + Along * D), Fore, 146 - Along * D}; };
		S.Add("clavicle" + E, "spine_05", {Side * 3, 0, 148});
		S.Add("upperarm" + E, "clavicle" + E, Arm(0, 0));
		S.Add("lowerarm" + E, "upperarm" + E, Arm(28, 0));
		S.Add("hand" + E, "lowerarm" + E, Arm(54, 2));
		const char* const Fingers[] = {"index", "middle", "ring", "pinky"};
		for (int F = 0; F < 4; ++F)
		{
			for (int J = 0; J < 3; ++J)
			{
				// The palm looks at the thigh, the index is in front.
				S.Add(std::string(Fingers[F]) + "_0" + std::to_string(J + 1) + E, J == 0 ? "hand" + E : std::string(Fingers[F]) + "_0" + std::to_string(J) + E,
					Arm(63 + J * 3.5, 5.0 - F * 2.0));
			}
		}
		S.Add("thigh" + E, "pelvis", {Side * 9, 0, 92});
		S.Add("calf" + E, "thigh" + E, {Side * 10, 0, 50});
		S.Add("foot" + E, "calf" + E, {Side * 11, -2, 9});
		S.Add("ball" + E, "foot" + E, {Side * 12, 13, 3});
	}
	return S;
}

FSkeleton FromFile(const char* Path)
{
	FSkeleton S;
	std::ifstream In(Path);
	std::string Name;
	int Parent = -1;
	FBone B;
	while (In >> Name >> Parent >> B.P.X >> B.P.Y >> B.P.Z >> B.Q.X >> B.Q.Y >> B.Q.Z >> B.Q.W)
	{
		S.Names.push_back(Name);
		S.Parents.push_back(Parent);
		S.Rest.push_back(B);
	}
	return S;
}

FRig RigOf(const FSkeleton& S)
{
	FRig Rig;
	Rig.Pelvis = S.Find("pelvis");
	Rig.Neck = S.Find("neck_01");
	Rig.Head = S.Find("head");
	const char* const Fingers[] = {"index", "middle", "ring", "pinky"};
	for (int E = 0; E < 2; ++E)
	{
		const std::string End = E == 0 ? "_l" : "_r";
		Rig.UpperArm[E] = S.Find("upperarm" + End);
		Rig.LowerArm[E] = S.Find("lowerarm" + End);
		Rig.Hand[E] = S.Find("hand" + End);
		Rig.Thigh[E] = S.Find("thigh" + End);
		Rig.Calf[E] = S.Find("calf" + End);
		Rig.Foot[E] = S.Find("foot" + End);
		for (int F = 0; F < 4; ++F)
		{
			for (int J = 0; J < 3; ++J)
			{
				Rig.Finger[E][F][J] = S.Find(std::string(Fingers[F]) + "_0" + std::to_string(J + 1) + End);
			}
		}
	}
	return Rig;
}
}

int main(int Count, char** Args)
{
	const FSkeleton S = Count > 1 ? FromFile(Args[1]) : RoundedBody();
	const FRig Rig = RigOf(S);
	FBody Body;
	CHECK(Body.Set(S.Rest, S.Parents, Rig));
	if (!Body.IsSet())
	{
		return 1;
	}
	FSeat Seat;
	Seat.Eyes = {-22, -36, 117};
	FWheel Wheel;
	Wheel.Centre = Seat.Eyes + FVec{44, 0, -28};
	Wheel.Towards = {-std::cos(21 * Rad), 0, std::sin(21 * Rad)};
	auto P = [&Body, &S](const char* Name) { return Body.Pose()[static_cast<std::size_t>(S.Find(Name))].P; };

	double WorstReach = 0.0;
	double WorstLength = 0.0;
	for (int Turn = -90; Turn <= 90; Turn += 10)
	{
		Wheel.TurnRad = Turn * Rad;
		Body.Sit(Seat);
		for (int E = 0; E < 2; ++E)
		{
			const double Off = Body.HandOnRim(E, Wheel);
			WorstReach = std::max(WorstReach, Off);
			// The rim is within the hand: between the wrist and the finger tips, a few cm from the palm.
			const FVec Rim = RimAt(Wheel, Wheel.HeldAt(E));
			FVec F, Palm;
			Body.HandFrame(E, F, Palm);
			const FVec Way = Rim - P(E == 0 ? "hand_l" : "hand_r");
			if (Off < 0.5)
			{
				CHECK(Dot(Way, F) > 4.0 && Dot(Way, F) < 11.0);
				CHECK(Dot(Way, Palm) > 1.5 && Dot(Way, Palm) < 4.0);
			}
			// Closed: the last joint has come round on the palm's side of the first.
			const FVec Tip = P(E == 0 ? "middle_03_l" : "middle_03_r") - P(E == 0 ? "middle_01_l" : "middle_01_r");
			CHECK(Dot(Tip, Palm) > 1.0);
		}
		// Nothing stretched: every bone as far from its parent as at rest.
		for (std::size_t K = 1; K < S.Rest.size(); ++K)
		{
			if (S.Parents[K] >= 0)
			{
				const std::size_t Up = static_cast<std::size_t>(S.Parents[K]);
				WorstLength = std::max(WorstLength, std::fabs(Length(Body.Pose()[K].P - Body.Pose()[Up].P) - Length(S.Rest[K].P - S.Rest[Up].P)));
			}
		}
	}
	CHECK(WorstLength < 0.01);
	CHECK(WorstReach < 3.0);

	Wheel.TurnRad = 0.0;
	Body.Sit(Seat);
	Body.HandOnRim(0, Wheel);
	Body.HandOnRim(1, Wheel);
	CHECK(Length(P("head") + Seat.HeadToEyes - Seat.Eyes) < 0.01);
	// The left stays on the left, the knees in front of the hips, the feet below and in front of the knees.
	CHECK(P("hand_l").Y < Seat.Eyes.Y && P("hand_r").Y > Seat.Eyes.Y);
	CHECK(P("thigh_l").Y < P("thigh_r").Y);
	CHECK(P("calf_l").X > P("thigh_l").X + 35 && P("foot_l").Z < P("calf_l").Z - 20 && P("foot_l").X > P("calf_l").X);
	CHECK(P("ball_l").Z > P("foot_l").Z - 4 && P("ball_l").X > P("foot_l").X + 8);
	// The chest is out of a view that looks ahead: more than 55 degrees under the eyes, all of it.
	for (const char* Name : {"neck_01", "spine_05", "upperarm_l", "upperarm_r"})
	{
		const FVec Way = P(Name) - Seat.Eyes;
		CHECK(Way.X < 0.0 || std::atan2(-Way.Z, Way.X) > 55 * Rad);
	}
	// Both wrists are lower than the eyes and in front: the hands show in a view 55 degrees high turned 6 down.
	for (const char* Name : {"index_01_l", "index_01_r"})
	{
		const FVec Way = P(Name) - Seat.Eyes;
		const double Down = std::atan2(-Way.Z, Way.X) / Rad;
		std::printf("%s: %.0f degrees under the eyes\n", Name, Down);
		CHECK(Down > 5 && Down < 33);
	}
	for (const char* Name : {"pelvis", "spine_05", "upperarm_l", "lowerarm_l", "hand_l", "index_01_l", "pinky_01_l", "middle_03_l", "upperarm_r", "lowerarm_r", "hand_r", "index_01_r", "pinky_01_r", "thigh_l", "calf_l", "foot_l", "ball_l"})
	{
		const FVec V = P(Name);
		std::printf("  %-12s %6.1f %6.1f %6.1f\n", Name, V.X, V.Y, V.Z);
	}
	std::printf("rim: left %.1f %.1f %.1f, right %.1f %.1f %.1f\n", RimAt(Wheel, Wheel.HeldAt(0)).X, RimAt(Wheel, Wheel.HeldAt(0)).Y, RimAt(Wheel, Wheel.HeldAt(0)).Z,
		RimAt(Wheel, Wheel.HeldAt(1)).X, RimAt(Wheel, Wheel.HeldAt(1)).Y, RimAt(Wheel, Wheel.HeldAt(1)).Z);
	std::printf("wheel turned 90 degrees either way: wrists at most %.1f cm short of the rim, bones stretched %.4f cm\n", WorstReach, WorstLength);
	std::printf(Failures == 0 ? "PASS\n" : "%d failure(s)\n", Failures);
	return Failures == 0 ? 0 : 1;
}
