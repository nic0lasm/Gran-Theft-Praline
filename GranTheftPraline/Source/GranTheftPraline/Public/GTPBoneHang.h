#pragma once

#include <cmath>

/**
 * Where to hang from a bone something that was modelled in the space of the whole body, as hair is on the head
 * (docs/gameplay/pedestrians-mass.md). With the inverse of the bone's reference pose it falls in place, on a body as
 * tall as it is wide. But the engine multiplies scales axis by axis, each in its own space: the head bone lies on its
 * side (its first axis points up), so the way from the head down to the feet was stretched by the WIDTH of the body and
 * the head itself by its height. Somebody 6 % narrower than tall wore his hair ten centimetres over his skull, somebody
 * 6 % broader over his eyes. Engine-free, tested by tools/pedestrians/bone_hang_test.cpp.
 */
namespace GTPBoneHang
{
struct FVec
{
	double X = 0.0;
	double Y = 0.0;
	double Z = 0.0;
};

struct FTurn
{
	double X = 0.0;
	double Y = 0.0;
	double Z = 0.0;
	double W = 1.0;
};

inline FVec Cross(const FVec& A, const FVec& B)
{
	return {A.Y * B.Z - A.Z * B.Y, A.Z * B.X - A.X * B.Z, A.X * B.Y - A.Y * B.X};
}

inline FVec Rotate(const FTurn& Q, const FVec& V)
{
	const FVec Axis{Q.X, Q.Y, Q.Z};
	FVec T = Cross(Axis, V);
	T = {2.0 * T.X, 2.0 * T.Y, 2.0 * T.Z};
	const FVec U = Cross(Axis, T);
	return {V.X + Q.W * T.X + U.X, V.Y + Q.W * T.Y + U.Y, V.Z + Q.W * T.Z + U.Z};
}

inline FTurn Inverse(const FTurn& Q)
{
	return {-Q.X, -Q.Y, -Q.Z, Q.W};
}

/**
 * The place to give the thing, relative to the bone, with the inverse of the bone's rotation: the bone is turned by Turn
 * and stands at Place in the reference pose of a body drawn at Scale (width, depth and height of the body itself).
 */
inline FVec Along(const FTurn& Turn, const FVec& Place, const FVec& Scale)
{
	const FVec Back = Rotate(Inverse(Turn), {-Place.X * Scale.X, -Place.Y * Scale.Y, -Place.Z * Scale.Z});
	const auto Undo = [](double Way, double By) { return std::fabs(By) > 1e-4 ? Way / By : Way; };
	return {Undo(Back.X, Scale.X), Undo(Back.Y, Scale.Y), Undo(Back.Z, Scale.Z)};
}

/** How far from its place (cm) the thing was with the plain inverse, for the log. */
inline double WasOff(const FTurn& Turn, const FVec& Place, const FVec& Scale)
{
	const FVec Right = Along(Turn, Place, Scale);
	const FVec Plain = Rotate(Inverse(Turn), {-Place.X, -Place.Y, -Place.Z});
	const double X = (Plain.X - Right.X) * Scale.X;
	const double Y = (Plain.Y - Right.Y) * Scale.Y;
	const double Z = (Plain.Z - Right.Z) * Scale.Z;
	return std::sqrt(X * X + Y * Y + Z * Z);
}
} // namespace GTPBoneHang
