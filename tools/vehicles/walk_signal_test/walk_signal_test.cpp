// The pedestrian lights (GTPWalkSignal.h), and the discs of the cars' ones (GTPCarSignal.h), against the lights of the cars (GTPTrafficLights.h), outside Unreal:
// g++ -std=c++17 -I <Public> walk_signal_test.cpp. With a file name, the pieces are written there: "piece x y z" by threes.
#include "GTPCarSignal.h"
#include "GTPTrafficLights.h"
#include "GTPWalkSignal.h"

#include <cmath>
#include <cstdio>

static int Failures = 0;

static void Check(bool bOk, const char* What)
{
	std::printf("%s %s\n", bOk ? "ok  " : "FAIL", What);
	Failures += bOk ? 0 : 1;
}

static bool Inside(const GTPWalkSignal::FMesh& Mesh, const GTPWalkSignal::FLens& Lens)
{
	for (const GTPWalkSignal::FPoint& Point : Mesh.Points)
	{
		if (std::fabs(Point.Y - Lens.Y) > Lens.HalfWidth + 1e-9 || std::fabs(Point.Z - Lens.Z) > Lens.HalfHeight + 1e-9)
		{
			return false;
		}
	}
	return !Mesh.Points.empty();
}

static double Area(const GTPWalkSignal::FMesh& Mesh)
{
	double Sum = 0.0;
	for (size_t First = 0; First + 2 < Mesh.Triangles.size(); First += 6)
	{
		const auto At = [&Mesh, First](size_t Corner) { return Mesh.Points[static_cast<size_t>(Mesh.Triangles[First + Corner])]; };
		Sum += 0.5 * std::fabs((At(1).Y - At(0).Y) * (At(2).Z - At(0).Z) - (At(2).Y - At(0).Y) * (At(1).Z - At(0).Z));
	}
	return Sum;
}

int main(int NumArgs, char** Args)
{
	using namespace GTPWalkSignal;
	const FModel& Known = Model();

	FGTPTrafficLights Lights;
	Lights.AddApproach(1, 4, 0.f);
	Lights.AddApproach(2, 4, 1.57f);
	Lights.AddApproach(3, 5, 0.3f);
	Lights.Build(FGTPLightTimings());
	bool bNeverBoth = true;
	bool bRoomToCross = true;
	bool bAsOften = true;
	for (const int Group : {0, 1})
	{
		int Green = 0;
		int Changes = 0;
		EMan Before = Shown(Lights.SecondsOfRed(4, Group, 0.f), 6.0);
		for (int Tenth = 0; Tenth < 3400; ++Tenth)
		{
			const float Time = 0.1f * static_cast<float>(Tenth);
			const EMan Man = Shown(Lights.SecondsOfRed(4, Group, Time), 6.0);
			Green += Man == EMan::Walking ? 1 : 0;
			Changes += Man != Before ? 1 : 0;
			Before = Man;
			bNeverBoth = bNeverBoth && Man != EMan::None && (Man != EMan::Walking || Lights.WalkAllowed(4, Group, Time));
			for (int Ahead = 0; Man == EMan::Walking && Ahead < 59; ++Ahead)
			{
				bRoomToCross = bRoomToCross && Lights.GroupLight(4, Group, Time + 0.1f * static_cast<float>(Ahead)) == EGTPLight::Red;
			}
		}
		// Ten turns of 34 s: 19 s of red for the cars, less the 6 to cross.
		bAsOften = bAsOften && std::abs(Green - 1300) <= 12 && Changes >= 19 && Changes <= 21;
	}
	Check(bNeverBoth, "a green man only while the cars he would cross have a red light, a red one the rest of the time");
	Check(bRoomToCross, "who steps off on the green man has six seconds before the cars go");
	Check(bAsOften, "13 s of green man in each turn of 34, on both roads");
	Check(Lights.SecondsOfRed(5, 0, 3.f) < 0.f && Shown(Lights.SecondsOfRed(5, 0, 3.f), 6.0) == EMan::None, "nothing where no light holds the cars");

	bool bPlates = true;
	for (const FLens& Lens : Known.Lenses)
	{
		FMesh Plate;
		AddPlate(Plate, Lens, PlateAhead);
		const double Whole = 4.0 * Lens.HalfWidth * Lens.HalfHeight;
		bPlates = bPlates && Inside(Plate, Lens) && Area(Plate) > 0.93 * Whole && Area(Plate) < Whole;
	}
	Check(bPlates, "a plate fills its lens, but for the corners");
	const FMesh Standing = Man(Known.Lenses[0], EMan::Standing, ManAhead);
	const FMesh Walking = Man(Known.Lenses[1], EMan::Walking, ManAhead);
	Check(Inside(Standing, Known.Lenses[0]) && Inside(Walking, Known.Lenses[1]), "each man stands within his lens");
	Check(Standing.Points[0].X > Known.Lenses[0].Front + PlateAhead + 0.3 && ManAhead > PlateAhead, "and before the plate, that stands before the painted man");
	Check(Man(Known.Lenses[2], EMan::None, ManAhead).Points.empty(), "no man, no piece");
	Check(IsMeasured({-30.46, -38.56, -0.11}, {30.81, 38.49, 299.99}) && !IsMeasured({-30.46, -38.56, -0.11}, {30.81, 38.49, 35.0}), "the measured model is known, its stump is not");

	bool bInGlass = true;
	bool bMirrored = true;
	for (int Light = 0; Light < 3; ++Light)
	{
		const GTPCarSignal::FLens Left = GTPCarSignal::LensAt(0, Light);
		const GTPCarSignal::FLens Right = GTPCarSignal::LensAt(1, Light);
		const double Turn = Left.Yaw * 3.14159265358979 / 180.0;
		const double Ahead = Left.X * std::cos(Turn) + Left.Y * std::sin(Turn);
		const double Aside = Left.Y * std::cos(Turn) - Left.X * std::sin(Turn);
		// The glass bulges to 39.1 cm, is 18 cm in radius, and its visor goes on to 66.
		bInGlass = bInGlass && Ahead + 0.5 * GTPCarSignal::DiscThick > 39.6 && Ahead < 45.0 && std::fabs(Aside - 28.8) < 0.1 && GTPCarSignal::DiscDiameter < 36.0;
		bMirrored = bMirrored && std::fabs(Left.Y + Right.Y) < 1e-9 && Left.X == Right.X && Left.Z == Right.Z && Left.Yaw == -Right.Yaw && Left.Y > 35.0;
	}
	Check(bInGlass, "the cars' discs stand in the lenses, before the glass and inside the visor");
	Check(bMirrored, "one on each side of the pole, none on its axis");
	Check(GTPCarSignal::IsMeasured(47.49, 78.14, 0.0, 350.13) && !GTPCarSignal::IsMeasured(30.8, 38.5, 0.0, 300.0), "the cars' light is known, the pedestrians' one is not taken for it");

	if (std::FILE* Out = NumArgs > 1 ? std::fopen(Args[1], "w") : nullptr)
	{
		FMesh Plates;
		for (const FLens& Lens : Known.Lenses)
		{
			AddPlate(Plates, Lens, PlateAhead);
		}
		int Number = 0;
		for (const FMesh* Mesh : {static_cast<const FMesh*>(&Plates), &Standing, &Walking})
		{
			for (const int Corner : Mesh->Triangles)
			{
				const FPoint& Point = Mesh->Points[static_cast<size_t>(Corner)];
				std::fprintf(Out, "%d %.3f %.3f %.3f\n", Number, Point.X, Point.Y, Point.Z);
			}
			++Number;
		}
		std::fclose(Out);
	}
	std::printf("%s\n", Failures == 0 ? "PASS" : "FAILED");
	return Failures == 0 ? 0 : 1;
}
