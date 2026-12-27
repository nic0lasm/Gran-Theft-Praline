#pragma once

#include <cmath>
#include <vector>

/**
 * The street's pedestrian lights, lit (docs/gameplay/vehicles.md, 8.4). Their model has three men painted in its texture,
 * a red one and two green ones, all seen at once and dark at night. Each lens gets a dark plate that hides its man, and
 * one lens a man that shines: red and standing, or green and walking, from the lights of the cars he would cross.
 *
 * Centimetres, in the axes of the mesh: X towards who looks at it, Z up; seen from there its right is -Y. No engine types
 * here: checked by tools/vehicles/walk_signal_test.
 */
namespace GTPWalkSignal
{
struct FPoint
{
	double X = 0.0;
	double Y = 0.0;
	double Z = 0.0;
};

struct FFlat
{
	double Right = 0.0;
	double Up = 0.0;
};

struct FMesh
{
	std::vector<FPoint> Points;
	/** Three per triangle, each there twice, turned either way: a face is drawn whichever side the engine takes for its front. */
	std::vector<int> Triangles;
};

/** One lens of the model: the middle of its opening, half its size, and how far its painted man comes out. */
struct FLens
{
	double Y = 0.0;
	double Z = 0.0;
	double HalfWidth = 20.0;
	double HalfHeight = 20.0;
	double Front = 10.0;
};

struct FModel
{
	/** Bounds of the measured mesh: another model gets nothing. */
	FPoint Low;
	FPoint High;
	/** From the top. The first shows the red man, the second the green one, the third nothing. */
	FLens Lenses[3];
};

/** SM_TrafficLight_Pedestrian_A, 3 m tall, measured on 27 December: its men come out to 12 cm at most, the walls of the visors close round each plate. */
inline const FModel& Model()
{
	static const FModel Measured = {{-30.5, -38.6, -0.1}, {30.8, 38.5, 300.0},
		{{0.0, 243.6, 26.8, 28.0, 12.0}, {0.0, 169.7, 26.8, 28.0, 12.0}, {0.0, 96.8, 26.8, 28.0, 12.0}}};
	return Measured;
}

/** The mesh is the measured one, within 3 cm. */
inline bool IsMeasured(const FPoint& Low, const FPoint& High)
{
	const FModel& Known = Model();
	const double Off[6] = {Low.X - Known.Low.X, Low.Y - Known.Low.Y, Low.Z - Known.Low.Z, High.X - Known.High.X, High.Y - Known.High.Y, High.Z - Known.High.Z};
	for (const double Each : Off)
	{
		if (Each > 3.0 || Each < -3.0)
		{
			return false;
		}
	}
	return true;
}

/** How far the plates and the lit men stand before the painted ones (cm). */
constexpr double PlateAhead = 1.0;
constexpr double ManAhead = 1.4;

enum class EMan
{
	None,
	Standing,
	Walking
};

/**
 * What the light shows. SecondsOfRed: how long the cars he would cross still have a red light; 0: they do not; negative:
 * no light holds any car there, and it shows nothing. The green man goes out before the cars are let go, for who has
 * just stepped off to get across.
 */
inline EMan Shown(double SecondsOfRed, double SecondsToCross)
{
	return SecondsOfRed < 0.0 ? EMan::None : (SecondsOfRed > SecondsToCross ? EMan::Walking : EMan::Standing);
}

inline void AddFace(FMesh& Mesh, int A, int B, int C)
{
	for (const int Corner : {A, B, C, A, C, B})
	{
		Mesh.Triangles.push_back(Corner);
	}
}

/** A flat convex outline, Ahead of the lens. */
inline void AddOutline(FMesh& Mesh, const FLens& Lens, double Ahead, const std::vector<FFlat>& Outline)
{
	const int First = static_cast<int>(Mesh.Points.size());
	for (const FFlat& Corner : Outline)
	{
		Mesh.Points.push_back({Lens.Front + Ahead, Lens.Y - Corner.Right, Lens.Z + Corner.Up});
	}
	for (int Corner = 1; Corner + 1 < static_cast<int>(Outline.size()); ++Corner)
	{
		AddFace(Mesh, First, First + Corner, First + Corner + 1);
	}
}

/** From A to B, as wide as twice Radius, round at both ends; a disc when they are the same. */
inline std::vector<FFlat> Limb(const FFlat& A, const FFlat& B, double Radius)
{
	constexpr double Pi = 3.14159265358979323846;
	constexpr int Half = 8;
	const double Heading = std::atan2(B.Up - A.Up, B.Right - A.Right);
	std::vector<FFlat> Outline;
	for (int Step = 0; Step <= 2 * Half + 1; ++Step)
	{
		const bool bAtB = Step <= Half;
		const double Turn = Heading - Pi / 2.0 + Pi * static_cast<double>(bAtB ? Step : Step - 1) / static_cast<double>(Half);
		const FFlat& End = bAtB ? B : A;
		Outline.push_back({End.Right + Radius * std::cos(Turn), End.Up + Radius * std::sin(Turn)});
	}
	return Outline;
}

/** The plate over a lens, with round corners. */
inline void AddPlate(FMesh& Mesh, const FLens& Lens, double Ahead)
{
	constexpr double Pi = 3.14159265358979323846;
	const double Round = 0.25 * (Lens.HalfWidth < Lens.HalfHeight ? Lens.HalfWidth : Lens.HalfHeight);
	std::vector<FFlat> Outline;
	for (int Corner = 0; Corner < 4; ++Corner)
	{
		const double Right = (Corner == 0 || Corner == 3 ? 1.0 : -1.0) * (Lens.HalfWidth - Round);
		const double Up = (Corner < 2 ? 1.0 : -1.0) * (Lens.HalfHeight - Round);
		for (int Step = 0; Step <= 4; ++Step)
		{
			const double Turn = Pi / 2.0 * (static_cast<double>(Corner) + static_cast<double>(Step) / 4.0);
			Outline.push_back({Right + Round * std::cos(Turn), Up + Round * std::sin(Turn)});
		}
	}
	AddOutline(Mesh, Lens, Ahead, Outline);
}

/** The man, in shares of half the height of the lens. */
inline FMesh Man(const FLens& Lens, EMan Which, double Ahead)
{
	struct FStroke
	{
		FFlat A;
		FFlat B;
		double Radius;
	};
	static const std::vector<FStroke> StandingMan = {{{0.0, 0.66}, {0.0, 0.66}, 0.15}, {{-0.11, 0.33}, {-0.09, -0.02}, 0.12}, {{0.11, 0.33}, {0.09, -0.02}, 0.12},
		{{-0.27, 0.34}, {-0.29, -0.08}, 0.065}, {{0.27, 0.34}, {0.29, -0.08}, 0.065}, {{-0.11, -0.05}, {-0.11, -0.74}, 0.09}, {{0.11, -0.05}, {0.11, -0.74}, 0.09}};
	static const std::vector<FStroke> WalkingMan = {{{0.05, 0.66}, {0.05, 0.66}, 0.15}, {{0.02, 0.32}, {-0.03, -0.02}, 0.15}, {{0.05, 0.36}, {0.27, 0.12}, 0.065},
		{{0.27, 0.12}, {0.42, 0.20}, 0.055}, {{-0.01, 0.36}, {-0.24, 0.14}, 0.065}, {{-0.24, 0.14}, {-0.32, -0.08}, 0.055}, {{0.02, -0.06}, {0.22, -0.36}, 0.095},
		{{0.22, -0.36}, {0.27, -0.74}, 0.08}, {{-0.05, -0.06}, {-0.13, -0.40}, 0.095}, {{-0.13, -0.40}, {-0.37, -0.70}, 0.08}};
	FMesh Mesh;
	if (Which == EMan::None)
	{
		return Mesh;
	}
	for (const FStroke& Stroke : Which == EMan::Standing ? StandingMan : WalkingMan)
	{
		const double Size = Lens.HalfHeight;
		AddOutline(Mesh, Lens, Ahead, Limb({Stroke.A.Right * Size, Stroke.A.Up * Size}, {Stroke.B.Right * Size, Stroke.B.Up * Size}, Stroke.Radius * Size));
	}
	return Mesh;
}
}
