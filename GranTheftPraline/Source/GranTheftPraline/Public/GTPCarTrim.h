#pragma once

#include <algorithm>
#include <cmath>
#include <vector>

/**
 * Small pieces put on our three cars by the code, their models being left as they are (docs/performance/vehicle-cost.md, 15).
 *
 * A tread all round each wheel: the cars are one surface cut from outside, and where the wing hid the tyre there is none.
 * The twelve wheels have a tread on their lower half only, and rolling they show two thin sidewalls and the road between.
 *
 * A plain oval over each badge that can be read: a rim of bright metal, dark within.
 *
 * Centimetres, in the axes of the car's mesh: X forward, Y to its right, Z up. Colours are places in the car's own
 * textures, a single point for each piece. No engine types here: checked by tools/vehicles/car_trim_test.
 */
namespace GTPCarTrim
{
struct FPoint
{
	double X = 0.0;
	double Y = 0.0;
	double Z = 0.0;
};

inline FPoint operator-(const FPoint& A, const FPoint& B)
{
	return {A.X - B.X, A.Y - B.Y, A.Z - B.Z};
}

inline FPoint Cross(const FPoint& A, const FPoint& B)
{
	return {A.Y * B.Z - A.Z * B.Y, A.Z * B.X - A.X * B.Z, A.X * B.Y - A.Y * B.X};
}

inline double Dot(const FPoint& A, const FPoint& B)
{
	return A.X * B.X + A.Y * B.Y + A.Z * B.Z;
}

inline FPoint Unit(const FPoint& A)
{
	const double Long = std::sqrt(Dot(A, A));
	return Long > 1e-9 ? FPoint{A.X / Long, A.Y / Long, A.Z / Long} : FPoint{0.0, 0.0, 1.0};
}

/** A place in a texture (0 to 1, from its top left corner). */
struct FTexel
{
	double U = 0.0;
	double V = 0.0;
};

struct FMesh
{
	std::vector<FPoint> Points;
	std::vector<FPoint> Normals;
	std::vector<FTexel> Texels;
	/** Three per triangle. Each is there twice, turned either way: a face is drawn whichever side the engine takes for its front. */
	std::vector<int> Triangles;
};

struct FWheel
{
	/** Of the tyre as it is modelled (cm). */
	double Radius = 32.0;
	/** From the middle of the wheel to its sides (cm): towards the car, away from it. */
	double Inner = 10.0;
	double Outer = 11.0;
	/** How far under the modelled tread the new one is, for the modelled one to be seen where there is one (cm). */
	double Under = 0.4;
	FTexel Rubber;
};

/** A plain oval on the front or the rear of a car. */
struct FCover
{
	/** 1 on the front, -1 on the rear. */
	double End = 1.0;
	/** Its middle: to the car's right, and up (cm). */
	double Right = 0.0;
	double Up = 0.0;
	double HalfWidth = 9.0;
	double HalfHeight = 9.0;
	/** Its edge and its middle, from the middle of the car towards that end (cm). */
	double Edge = 200.0;
	double Top = 202.0;
	FTexel Metal;
	FTexel Dark;
};

/** What one of our cars gets. Measured on the models as they were made (tools/vehicles/prepare_vehicle.py). */
struct FModel
{
	/** Part of the name of the car's class. */
	const char* Match = "";
	FWheel Wheel;
	std::vector<FCover> Covers;
	/** How far a full dent of that end pushes the least pushed part of the badge (cm), one for each oval. */
	std::vector<double> Dents;
};

inline const std::vector<FModel>& Models()
{
	static const std::vector<FModel> All = []
	{
		const FTexel ClioMetal = {0.81702, 0.94495};
		const FTexel ClioDark = {0.80994, 0.02576};
		const FTexel PeugeotMetal = {0.10974, 0.64954};
		const FTexel PeugeotDark = {0.98669, 0.50232};
		const FTexel KangooMetal = {0.93347, 0.34851};
		const FTexel KangooDark = {0.99109, 0.51111};
		return std::vector<FModel>{
			{"ClioV", {32.2, 10.4, 11.3, 0.4, {0.12512, 0.17151}},
				{{1.0, -0.87, 68.5, 9.6, 12.2, 199.5, 202.1, ClioMetal, ClioDark}, {-1.0, -0.45, 97.05, 9.2, 3.5, 194.9, 196.0, ClioMetal, ClioDark}}, {5.9, 10.0}},
			{"208II", {31.9, 10.6, 11.6, 0.4, {0.53235, 0.41956}},
				{{1.0, 0.0, 68.7, 9.6, 6.4, 201.8, 202.3, PeugeotMetal, PeugeotDark}, {-1.0, -0.4, 97.55, 8.9, 4.6, 198.4, 199.1, PeugeotMetal, PeugeotDark}}, {6.0, 8.8}},
			{"Kangoo", {32.7, 11.3, 11.3, 0.4, {0.36365, 0.51114}}, {{1.0, -0.2, 77.9, 9.4, 11.4, 201.8, 205.3, KangooMetal, KangooDark}}, {6.3}}};
	}();
	return All;
}

inline void AddFace(FMesh& Mesh, int A, int B, int C)
{
	for (const int Corner : {A, B, C, A, C, B})
	{
		Mesh.Triangles.push_back(Corner);
	}
}

/** The section of a tyre, from its side towards the car to the other: share of the half width, share of the radius. */
inline const std::vector<FTexel>& TyreSection()
{
	static const std::vector<FTexel> Section = {{-0.97, 0.87}, {-0.88, 0.935}, {-0.77, 0.967}, {-0.60, 0.985}, {-0.35, 0.995}, {0.0, 1.0},
		{0.35, 0.995}, {0.58, 0.988}, {0.73, 0.974}, {0.82, 0.957}, {0.91, 0.925}, {0.97, 0.87}};
	return Section;
}

/** The tread, all round, about the middle of the wheel. OuterSide: 1 when away from the car is to its right, else -1. */
inline FMesh Tread(const FWheel& Wheel, double OuterSide, int Around = 32)
{
	FMesh Mesh;
	const std::vector<FTexel>& Section = TyreSection();
	const int Rows = static_cast<int>(Section.size());
	auto Across = [&Wheel](const FTexel& At) { return At.U * (At.U < 0.0 ? Wheel.Inner : Wheel.Outer); };
	auto Radius = [&Wheel](const FTexel& At) { return At.V * Wheel.Radius - Wheel.Under; };
	for (int Turn = 0; Turn <= Around; ++Turn)
	{
		const double Angle = 2.0 * 3.14159265358979323846 * static_cast<double>(Turn % Around) / static_cast<double>(Around);
		const double Forward = std::cos(Angle);
		const double Up = std::sin(Angle);
		for (int Row = 0; Row < Rows; ++Row)
		{
			const FTexel& At = Section[static_cast<size_t>(Row)];
			const FTexel& Before = Section[static_cast<size_t>(std::max(0, Row - 1))];
			const FTexel& After = Section[static_cast<size_t>(std::min(Rows - 1, Row + 1))];
			const double Along = Across(After) - Across(Before);
			const double Rise = Radius(After) - Radius(Before);
			Mesh.Points.push_back({Radius(At) * Forward, OuterSide * Across(At), Radius(At) * Up});
			Mesh.Normals.push_back(Unit({Along * Forward, -OuterSide * Rise, Along * Up}));
			Mesh.Texels.push_back(Wheel.Rubber);
			if (Turn < Around && Row + 1 < Rows)
			{
				const int Here = Turn * Rows + Row;
				AddFace(Mesh, Here, Here + 1, Here + Rows);
				AddFace(Mesh, Here + 1, Here + Rows + 1, Here + Rows);
			}
		}
	}
	return Mesh;
}

/** How far out of its edge the oval is at Share of the way from its middle to its edge: a dome. */
inline double DomeAt(const FCover& Cover, double Share)
{
	return (Cover.Top - Cover.Edge) * std::sqrt(std::max(0.0, 1.0 - Share * Share));
}

/** The oval, about the middle of its edge: a skirt that goes into the car, a metal rim, a dark dome. */
inline FMesh Plate(const FCover& Oval, int Around = 40)
{
	FMesh Mesh;
	struct FRing
	{
		double Share;
		double Out;
		bool bMetal;
		/** The way the surface looks: outwards, against away from the middle. */
		bool bSkirt;
	};
	std::vector<FRing> Rings = {{1.0, -4.0, true, true}, {1.0, 0.0, true, true}};
	for (const double Share : {1.0, 0.985, 0.95, 0.92})
	{
		Rings.push_back({Share, DomeAt(Oval, Share), true, false});
	}
	for (const double Share : {0.92, 0.8, 0.6, 0.3, 0.0})
	{
		Rings.push_back({Share, DomeAt(Oval, Share), false, false});
	}
	const int Each = Around + 1;
	for (size_t Ring = 0; Ring < Rings.size(); ++Ring)
	{
		const FRing& Is = Rings[Ring];
		for (int Turn = 0; Turn < Each; ++Turn)
		{
			const double Angle = 2.0 * 3.14159265358979323846 * static_cast<double>(Turn % Around) / static_cast<double>(Around);
			const double Side = std::cos(Angle);
			const double Up = std::sin(Angle);
			Mesh.Points.push_back({Oval.End * Is.Out, Oval.HalfWidth * Is.Share * Side, Oval.HalfHeight * Is.Share * Up});
			// Of the dome (Out / Rise)^2 + (side / half width)^2 + (up / half height)^2 = 1.
			const double Rise = std::max(0.05, Oval.Top - Oval.Edge);
			const double Out = Is.bSkirt ? 0.0 : std::max(DomeAt(Oval, Is.Share), 0.15 * Rise) / (Rise * Rise);
			Mesh.Normals.push_back(Unit({Oval.End * Out, Is.Share * Side / Oval.HalfWidth, Is.Share * Up / Oval.HalfHeight}));
			Mesh.Texels.push_back(Is.bMetal ? Oval.Metal : Oval.Dark);
			// Between the skirt and the dome, and between the rim and the dark, the two rings are at the same place.
			const bool bSamePlace = Ring + 1 < Rings.size() && Rings[Ring + 1].Share >= Is.Share && Rings[Ring + 1].Out <= Is.Out;
			if (Turn < Around && Ring + 1 < Rings.size() && !bSamePlace)
			{
				const int Here = static_cast<int>(Ring) * Each + Turn;
				AddFace(Mesh, Here, Here + 1, Here + Each);
				AddFace(Mesh, Here + 1, Here + Each + 1, Here + Each);
			}
		}
	}
	return Mesh;
}

/** How far a knock pushes an oval into the car (cm): Dent 0 to 1 as the body wears it, Deep what a full dent does there. */
inline double PushedIn(double Dent, double Deep)
{
	return std::min(1.0, std::max(0.0, Dent)) * Deep;
}

/** Shown within Near, and until a little further once shown, for a car at the limit not to blink. */
inline bool IsShown(bool bShown, double Metres, double Near)
{
	return Metres < (bShown ? Near * 1.15 : Near);
}
} // namespace GTPCarTrim
