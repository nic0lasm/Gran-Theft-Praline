#pragma once

// A driver's pose at the wheel, worked out from the body's rest pose (checked by tools/vehicles/seat_pose_test).
//
// The project has no driving clip: the hero stood in the car, through its floor, and the interior view was taken from
// inside his chest. Here he is seated so that his eyes are where the camera is, the back leant, the knees bent, and his
// two hands are put on the rim, which they follow as it turns. Everything starts again from the rest pose each time:
// nothing depends on what the body was playing, nor on the bones its level of detail had stopped posing.
//
// Lengths in cm. Car axes: X forward, Y to the right, Z up. No engine types.

#include <algorithm>
#include <cmath>
#include <cstddef>
#include <vector>

namespace GTPSeatPose
{
struct FVec
{
	double X = 0.0;
	double Y = 0.0;
	double Z = 0.0;
};

inline FVec operator+(const FVec& A, const FVec& B) { return {A.X + B.X, A.Y + B.Y, A.Z + B.Z}; }
inline FVec operator-(const FVec& A, const FVec& B) { return {A.X - B.X, A.Y - B.Y, A.Z - B.Z}; }
inline FVec operator*(const FVec& A, double S) { return {A.X * S, A.Y * S, A.Z * S}; }
inline double Dot(const FVec& A, const FVec& B) { return A.X * B.X + A.Y * B.Y + A.Z * B.Z; }
inline FVec Cross(const FVec& A, const FVec& B) { return {A.Y * B.Z - A.Z * B.Y, A.Z * B.X - A.X * B.Z, A.X * B.Y - A.Y * B.X}; }
inline double Length(const FVec& A) { return std::sqrt(Dot(A, A)); }
inline FVec Unit(const FVec& A)
{
	const double L = Length(A);
	return L > 1e-9 ? A * (1.0 / L) : FVec{1.0, 0.0, 0.0};
}
/** What is left of A square to the unit vector N, as a unit vector. */
inline FVec Square(const FVec& A, const FVec& N) { return Unit(A - N * Dot(A, N)); }

struct FTurn
{
	double X = 0.0;
	double Y = 0.0;
	double Z = 0.0;
	double W = 1.0;
};

/** Second turn after First. */
inline FTurn After(const FTurn& Second, const FTurn& First)
{
	return {Second.W * First.X + Second.X * First.W + Second.Y * First.Z - Second.Z * First.Y,
		Second.W * First.Y - Second.X * First.Z + Second.Y * First.W + Second.Z * First.X,
		Second.W * First.Z + Second.X * First.Y - Second.Y * First.X + Second.Z * First.W,
		Second.W * First.W - Second.X * First.X - Second.Y * First.Y - Second.Z * First.Z};
}

inline FTurn UnitTurn(const FTurn& Q)
{
	const double L = std::sqrt(Q.X * Q.X + Q.Y * Q.Y + Q.Z * Q.Z + Q.W * Q.W);
	return L > 1e-9 ? FTurn{Q.X / L, Q.Y / L, Q.Z / L, Q.W / L} : FTurn{};
}

inline FVec Rotate(const FTurn& Q, const FVec& V)
{
	const FVec U{Q.X, Q.Y, Q.Z};
	const FVec T = Cross(U, V) * 2.0;
	return V + T * Q.W + Cross(U, T);
}

inline FTurn About(const FVec& UnitAxis, double Radians)
{
	const double S = std::sin(Radians * 0.5);
	return {UnitAxis.X * S, UnitAxis.Y * S, UnitAxis.Z * S, std::cos(Radians * 0.5)};
}

/** The shortest turn that takes the direction From to the direction To. */
inline FTurn FromTo(const FVec& From, const FVec& To)
{
	const FVec A = Unit(From);
	const FVec B = Unit(To);
	const double D = Dot(A, B);
	if (D < -0.999999)
	{
		return About(Square(std::fabs(A.X) < 0.9 ? FVec{1.0, 0.0, 0.0} : FVec{0.0, 1.0, 0.0}, A), 3.14159265358979);
	}
	const FVec C = Cross(A, B);
	return UnitTurn({C.X, C.Y, C.Z, 1.0 + D});
}

/** The turn that takes the pair of directions (F, U) to (F2, U2); U and U2 only count square to F and F2. */
inline FTurn FrameTo(const FVec& F, const FVec& U, const FVec& F2, const FVec& U2)
{
	const FTurn First = FromTo(F, F2);
	const FVec N = Unit(F2);
	const FVec Now = Square(Rotate(First, U), N);
	const FVec Want = Square(U2, N);
	const double Angle = std::atan2(Dot(Cross(Now, Want), N), Dot(Now, Want));
	return UnitTurn(After(About(N, Angle), First));
}

struct FBone
{
	FVec P;
	FTurn Q;
};

/** The bones that are moved, by index in the body's skeleton; -1: it has none of that name. */
struct FRig
{
	int Pelvis = -1;
	int Neck = -1;
	int Head = -1;
	// Left, then right.
	int UpperArm[2] = {-1, -1};
	int LowerArm[2] = {-1, -1};
	int Hand[2] = {-1, -1};
	int Thigh[2] = {-1, -1};
	int Calf[2] = {-1, -1};
	int Foot[2] = {-1, -1};
	/** Index, middle, ring, little finger, three joints each. */
	int Finger[2][4][3] = {{{-1, -1, -1}, {-1, -1, -1}, {-1, -1, -1}, {-1, -1, -1}}, {{-1, -1, -1}, {-1, -1, -1}, {-1, -1, -1}, {-1, -1, -1}}};

	/** All that the pose cannot do without; the fingers may be missing but for the first joints that give the hand's plane. */
	bool IsWhole() const
	{
		bool bWhole = Pelvis >= 0 && Neck >= 0 && Head >= 0;
		for (int S = 0; S < 2; ++S)
		{
			bWhole = bWhole && UpperArm[S] >= 0 && LowerArm[S] >= 0 && Hand[S] >= 0 && Thigh[S] >= 0 && Calf[S] >= 0 && Foot[S] >= 0
				&& Finger[S][0][0] >= 0 && Finger[S][1][0] >= 0 && Finger[S][3][0] >= 0;
		}
		return bWhole;
	}
};

struct FSeat
{
	/** Where the driver's eyes are, and from the head bone to the eyes, head upright. */
	FVec Eyes;
	FVec HeadToEyes{9.0, 0.0, 7.0};
	double BackLeanDeg = 16.0;
	/** The thighs go up towards the knees, the shins down to the pedals; the knees go apart. */
	double ThighUpDeg = 14.0;
	double ShinDownDeg = 48.0;
	double KneesApartDeg = 9.0;
	double ToesUpDeg = 28.0;
};

/** A steering wheel: Towards is its axis, towards the driver. */
struct FWheel
{
	FVec Centre;
	FVec Towards{-0.94, 0.0, 0.34};
	double Radius = 17.0;
	/** Clockwise as the driver sees it. */
	double TurnRad = 0.0;
	/** Where the hands hold the rim, from the top of the wheel. */
	double HandsDeg = 68.0;
	/** The hands go with the rim up to here, then let it slide: further round, the arm across is too short. */
	double HandsFollowDeg = 35.0;

	/** The point one hand holds (0 left, 1 right), from the top, clockwise. */
	double HeldAt(int S) const
	{
		constexpr double Rad = 3.14159265358979 / 180.0;
		return (S == 0 ? -1.0 : 1.0) * HandsDeg * Rad + std::clamp(TurnRad, -HandsFollowDeg * Rad, HandsFollowDeg * Rad);
	}
};

/** The point of the rim at Radians from the top, clockwise as the driver sees it. */
inline FVec RimAt(const FWheel& Wheel, double Radians)
{
	const FVec N = Unit(Wheel.Towards);
	const FVec Right{0.0, 1.0, 0.0};
	const FVec Across = Square(Right, N);
	const FVec Top = Cross(Across, N);
	return Wheel.Centre + (Top * std::cos(Radians) + Across * std::sin(Radians)) * Wheel.Radius;
}

class FBody
{
public:
	/** Rest: the rest pose, every bone in the body's own space; Parents: each one before its children. */
	bool Set(const std::vector<FBone>& InRest, const std::vector<int>& InParents, const FRig& InRig)
	{
		Rest = InRest;
		Parents = InParents;
		Rig = InRig;
		bSet = Rig.IsWhole() && Rest.size() == Parents.size();
		if (!bSet)
		{
			return false;
		}
		for (int S = 0; S < 2; ++S)
		{
			Upper[S] = Length(Rest[At(Rig.LowerArm[S])].P - Rest[At(Rig.UpperArm[S])].P);
			Fore[S] = Length(Rest[At(Rig.Hand[S])].P - Rest[At(Rig.LowerArm[S])].P);
		}
		bSet = Upper[0] > 1.0 && Upper[1] > 1.0 && Fore[0] > 1.0 && Fore[1] > 1.0;
		return bSet;
	}

	bool IsSet() const { return bSet; }
	const std::vector<FBone>& Pose() const { return Now; }

	/** Seated, in the car's axes, the arms as at rest. Then HandOnRim or HandTo for each hand. */
	void Sit(const FSeat& Seat)
	{
		constexpr double Rad = 3.14159265358979 / 180.0;
		const FVec X{1.0, 0.0, 0.0};
		const FVec Y{0.0, 1.0, 0.0};
		const FVec Z{0.0, 0.0, 1.0};
		Now = Rest;
		// The body looks along the car, wherever its mesh looks at rest: its left is given by its shoulders.
		const FVec Rightwards = Square(Rest[At(Rig.UpperArm[1])].P - Rest[At(Rig.UpperArm[0])].P, Z);
		TurnFrom(0, FrameTo(Rightwards, Z, Y, Z), {});
		// Back: a turn about the car's right takes up to forward, so the lean is the other way.
		TurnFrom(Rig.Pelvis, About(Y, -Seat.BackLeanDeg * Rad), Now[At(Rig.Pelvis)].P);
		TurnFrom(Rig.Neck, About(Y, Seat.BackLeanDeg * Rad), Now[At(Rig.Neck)].P);
		const FVec Move = Seat.Eyes - (Now[At(Rig.Head)].P + Seat.HeadToEyes);
		for (FBone& Bone : Now)
		{
			Bone.P = Bone.P + Move;
		}
		for (int S = 0; S < 2; ++S)
		{
			const double Out = (S == 0 ? -1.0 : 1.0) * std::sin(Seat.KneesApartDeg * Rad);
			const FVec Hip = Now[At(Rig.Thigh[S])].P;
			const FVec Thigh = Unit(X * std::cos(Seat.ThighUpDeg * Rad) + Z * std::sin(Seat.ThighUpDeg * Rad) + Y * Out);
			TurnFrom(Rig.Thigh[S], FromTo(Now[At(Rig.Calf[S])].P - Hip, Thigh), Hip);
			const FVec Knee = Now[At(Rig.Calf[S])].P;
			const FVec Shin = X * std::cos(Seat.ShinDownDeg * Rad) - Z * std::sin(Seat.ShinDownDeg * Rad);
			const FVec Before = Now[At(Rig.Foot[S])].P - Knee;
			TurnFrom(Rig.Calf[S], FromTo(Before, Shin), Knee);
			// The foot as it stood at rest (flat, along the body), then its toes up on the pedal.
			const FTurn Flat = After(FrameTo(Rightwards, Z, Y, Z), Rest[At(Rig.Foot[S])].Q);
			const FTurn& Is = Now[At(Rig.Foot[S])].Q;
			const FTurn Undo = After(Flat, {-Is.X, -Is.Y, -Is.Z, Is.W});
			TurnFrom(Rig.Foot[S], After(About(Y, -Seat.ToesUpDeg * Rad), Undo), Now[At(Rig.Foot[S])].P);
		}
	}

	/** One hand closed on the rim (0 left, 1 right). Returns how far its palm stays from it: 0, unless the arm is too short. */
	double HandOnRim(int S, const FWheel& Wheel)
	{
		const FVec Rim = RimAt(Wheel, Wheel.HeldAt(S));
		const FVec N = Unit(Wheel.Towards);
		const FVec In = Unit(Wheel.Centre - Rim);
		// The fingers go over the rim, away from the driver, the little finger towards the bottom of the wheel.
		const FVec Fingers = Unit(In * 0.35 - N);
		const FVec Palm = Square(In, Fingers);
		return HandTo(S, Rim - Fingers * PalmLength(S) - Palm * GripDepth, Fingers, Palm, 1.0);
	}

	/**
	 * One hand's wrist at Wrist, its fingers along Fingers, its palm looking along Palm, closed by Grip (0 as at rest,
	 * 1 round a rim). Returns how far the wrist stays from there.
	 */
	double HandTo(int S, const FVec& Wrist, const FVec& Fingers, const FVec& Palm, double Grip)
	{
		constexpr double Rad = 3.14159265358979 / 180.0;
		const FVec Shoulder = Now[At(Rig.UpperArm[S])].P;
		const FVec Way = Wrist - Shoulder;
		const double Far = Length(Way);
		const double Reach = std::clamp(Far, std::fabs(Upper[S] - Fore[S]) + 1.0, (Upper[S] + Fore[S]) * 0.995);
		const FVec Dir = Unit(Way);
		// The elbow hangs down, a little outwards.
		const FVec Pole = Square(FVec{0.0, S == 0 ? -0.55 : 0.55, -1.0}, Dir);
		const double Along = (Upper[S] * Upper[S] - Fore[S] * Fore[S] + Reach * Reach) / (2.0 * Reach);
		const double Off = std::sqrt(std::max(0.0, Upper[S] * Upper[S] - Along * Along));
		const FVec Elbow = Shoulder + Dir * Along + Pole * Off;
		const FVec End = Shoulder + Dir * Reach;
		TurnFrom(Rig.UpperArm[S], FromTo(Now[At(Rig.LowerArm[S])].P - Shoulder, Elbow - Shoulder), Shoulder);
		const FVec Bend = Now[At(Rig.LowerArm[S])].P;
		TurnFrom(Rig.LowerArm[S], FromTo(Now[At(Rig.Hand[S])].P - Bend, End - Bend), Bend);
		FVec F;
		FVec P;
		HandFrame(S, F, P);
		// Half of the wrist's twist is the forearm's, as in an arm.
		const FVec Axis = Unit(End - Bend);
		const FTurn Whole = FrameTo(F, P, Fingers, Palm);
		double Twist = 2.0 * std::atan2(Whole.X * Axis.X + Whole.Y * Axis.Y + Whole.Z * Axis.Z, Whole.W);
		Twist = std::atan2(std::sin(Twist), std::cos(Twist));
		TurnFrom(Rig.LowerArm[S], About(Axis, Twist * 0.5), Bend);
		HandFrame(S, F, P);
		const FVec At0 = Now[At(Rig.Hand[S])].P;
		TurnFrom(Rig.Hand[S], FrameTo(F, P, Fingers, Palm), At0);
		// Fingers: each joint bends towards the palm.
		static constexpr double JointDeg[3] = {38.0, 58.0, 38.0};
		const FVec Hinge = Unit(Cross(Unit(Fingers), Square(Palm, Unit(Fingers))));
		for (const auto& Finger : Rig.Finger[S])
		{
			for (int J = 0; J < 3; ++J)
			{
				if (Finger[J] >= 0 && Grip > 0.0)
				{
					TurnFrom(Finger[J], About(Hinge, JointDeg[J] * Rad * Grip), Now[At(Finger[J])].P);
				}
			}
		}
		return Length(Wrist - At0);
	}

	/** Which way the fingers point and the palm looks, now. */
	void HandFrame(int S, FVec& OutFingers, FVec& OutPalm) const
	{
		const FVec Wrist = Now[At(Rig.Hand[S])].P;
		OutFingers = Unit(Now[At(Rig.Finger[S][1][0])].P - Wrist);
		const FVec Across = Now[At(Rig.Finger[S][3][0])].P - Now[At(Rig.Finger[S][0][0])].P;
		// Fingers up and palm away from oneself, the left hand's little finger is on the left: the right hand is its mirror.
		OutPalm = Unit(Cross(OutFingers, Across)) * (S == 0 ? 1.0 : -1.0);
	}

	/** From the wrist to the middle of the palm, where the rim lies. */
	double PalmLength(int S) const
	{
		return 0.85 * Length(Rest[At(Rig.Finger[S][1][0])].P - Rest[At(Rig.Hand[S])].P);
	}

private:
	/** From the bones of the hand to the middle of the rim: half a palm and the rim's own thickness. */
	static constexpr double GripDepth = 2.8;

	static std::size_t At(int Bone) { return static_cast<std::size_t>(Bone); }

	/** Turns a bone and all that hangs from it about a point. */
	void TurnFrom(int Bone, const FTurn& Turn, const FVec& Pivot)
	{
		const std::size_t First = At(Bone);
		Moves.assign(Now.size(), false);
		for (std::size_t K = First; K < Now.size(); ++K)
		{
			const int Parent = Parents[K];
			if (K != First && (Parent < 0 || !Moves[At(Parent)]))
			{
				continue;
			}
			Moves[K] = true;
			Now[K].P = Pivot + Rotate(Turn, Now[K].P - Pivot);
			Now[K].Q = UnitTurn(After(Turn, Now[K].Q));
		}
	}

	std::vector<FBone> Rest;
	std::vector<FBone> Now;
	std::vector<int> Parents;
	std::vector<bool> Moves;
	FRig Rig;
	double Upper[2] = {0.0, 0.0};
	double Fore[2] = {0.0, 0.0};
	bool bSet = false;
};
} // namespace GTPSeatPose
