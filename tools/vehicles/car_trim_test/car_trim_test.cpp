// The tread put round the wheels and the plain ovals put over the badges (GTPCarTrim.h). With a file name: also writes them there.
#include "GTPCarTrim.h"

#include <array>
#include <cstdio>
#include <set>
#include <string>

using namespace GTPCarTrim;

namespace
{
int Failures = 0;

void Check(bool bOk, const std::string& What)
{
	std::printf("%s  %s\n", bOk ? "ok  " : "FAIL", What.c_str());
	Failures += bOk ? 0 : 1;
}

size_t At(int Index)
{
	return static_cast<size_t>(Index);
}

/** Every index in range, no flat triangle, each there both ways round, and the normals across their faces. */
void CheckMesh(const FMesh& Mesh, const std::string& Name)
{
	const int Points = static_cast<int>(Mesh.Points.size());
	bool bInRange = Mesh.Triangles.size() % 3 == 0 && !Mesh.Triangles.empty() && Mesh.Normals.size() == Mesh.Points.size() && Mesh.Texels.size() == Mesh.Points.size();
	for (const int Corner : Mesh.Triangles)
	{
		bInRange = bInRange && Corner >= 0 && Corner < Points;
	}
	Check(bInRange, Name + ": lists that fit together");
	if (!bInRange)
	{
		return;
	}
	std::set<std::array<int, 3>> Seen;
	int Flat = 0;
	int Askew = 0;
	for (size_t First = 0; First < Mesh.Triangles.size(); First += 3)
	{
		std::array<int, 3> T = {Mesh.Triangles[First], Mesh.Triangles[First + 1], Mesh.Triangles[First + 2]};
		const FPoint Face = Cross(Mesh.Points[At(T[1])] - Mesh.Points[At(T[0])], Mesh.Points[At(T[2])] - Mesh.Points[At(T[0])]);
		const bool bFlat = Dot(Face, Face) < 1e-12;
		Flat += bFlat ? 1 : 0;
		for (const int Corner : T)
		{
			// About along the face, one way or the other.
			Askew += !bFlat && std::fabs(Dot(Unit(Face), Mesh.Normals[At(Corner)])) < 0.35 ? 1 : 0;
		}
		std::rotate(T.begin(), std::min_element(T.begin(), T.end()), T.end());
		Seen.insert(T);
	}
	int Alone = 0;
	for (const std::array<int, 3>& T : Seen)
	{
		Alone += Seen.count({T[0], T[2], T[1]}) == 0 ? 1 : 0;
	}
	Check(Alone == 0, Name + ": seen from both sides");
	Check(Askew == 0, Name + ": normals across the faces (" + std::to_string(Askew) + " not)");
	// The middle of an oval is one point: its last ring of faces has one flat triangle in two.
	Check(Flat <= 2 * 40, Name + ": no flat faces but at the middle");
	Check(Mesh.Triangles.size() / 3 < 3000, Name + ": " + std::to_string(Mesh.Triangles.size() / 3) + " triangles");
}

void Write(std::FILE* File, const FMesh& Mesh, const std::string& Name)
{
	std::fprintf(File, "mesh %s %zu %zu\n", Name.c_str(), Mesh.Points.size(), Mesh.Triangles.size() / 3);
	for (size_t Index = 0; Index < Mesh.Points.size(); ++Index)
	{
		std::fprintf(File, "%f %f %f %f %f %f %f %f\n", Mesh.Points[Index].X, Mesh.Points[Index].Y, Mesh.Points[Index].Z, Mesh.Normals[Index].X,
			Mesh.Normals[Index].Y, Mesh.Normals[Index].Z, Mesh.Texels[Index].U, Mesh.Texels[Index].V);
	}
	for (size_t First = 0; First < Mesh.Triangles.size(); First += 3)
	{
		std::fprintf(File, "%d %d %d\n", Mesh.Triangles[First], Mesh.Triangles[First + 1], Mesh.Triangles[First + 2]);
	}
}
} // namespace

int main(int Count, char** Words)
{
	std::FILE* File = Count > 1 ? std::fopen(Words[1], "w") : nullptr;
	Check(Models().size() == 3, "three cars");
	for (const FModel& Car : Models())
	{
		const std::string Name = Car.Match;
		for (const double Side : {-1.0, 1.0})
		{
			const FMesh Ring = Tread(Car.Wheel, Side);
			CheckMesh(Ring, Name + (Side < 0.0 ? " tread, left" : " tread, right"));
			double Widest = 0.0;
			double Farthest = 0.0;
			double Outwards = 1.0;
			for (size_t Index = 0; Index < Ring.Points.size(); ++Index)
			{
				const FPoint& P = Ring.Points[Index];
				const double Away = std::hypot(P.X, P.Z);
				Widest = std::max(Widest, Away);
				Farthest = std::max(Farthest, P.Y * Side);
				Outwards = std::min(Outwards, (Ring.Normals[Index].X * P.X + Ring.Normals[Index].Z * P.Z) / Away);
			}
			Check(std::fabs(Widest - (Car.Wheel.Radius - Car.Wheel.Under)) < 0.01, Name + ": the tread stays under the modelled one");
			Check(Farthest < Car.Wheel.Outer, Name + ": and between the sides of the tyre");
			Check(Outwards > 0.2, Name + ": it looks away from the wheel's middle");
			if (File)
			{
				Write(File, Ring, Name + (Side < 0.0 ? "_tread_left" : "_tread_right"));
			}
		}
		Check(Car.Dents.size() == Car.Covers.size(), Name + ": a dent for each oval");
		for (const FCover& Oval : Car.Covers)
		{
			const FMesh Shape = Plate(Oval);
			const std::string End = Name + (Oval.End > 0.0 ? " oval, front" : " oval, rear");
			CheckMesh(Shape, End);
			bool bLooksOut = true;
			double Out = 0.0;
			for (size_t Index = 0; Index < Shape.Points.size(); ++Index)
			{
				bLooksOut = bLooksOut && Shape.Normals[Index].X * Oval.End >= 0.0;
				Out = std::max(Out, Shape.Points[Index].X * Oval.End);
			}
			Check(bLooksOut, End + ": looks away from the car");
			Check(std::fabs(Out - (Oval.Top - Oval.Edge)) < 0.01, End + ": as far out as said");
			if (File)
			{
				Write(File, Shape, Name + (Oval.End > 0.0 ? "_front" : "_rear"));
			}
		}
	}
	for (const FModel& Car : Models())
	{
		const std::string Name = Car.Match;
		Check(Car.Lamps.size() == 2 && Car.Lamps[0].End > 0.0 && Car.Lamps[1].End < 0.0, Name + ": headlights, then tail lights");
		for (const FLamp& Lamp : Car.Lamps)
		{
			const std::string End = Name + (Lamp.End > 0.0 ? " headlights" : " tail lights");
			const FMesh Shape = LitGlass(Lamp);
			CheckMesh(Shape, End);
			double LeftMost = 0.0;
			double RightMost = 0.0;
			double Nearest = 1000.0;
			double Farthest = 0.0;
			bool bLooksOut = true;
			for (size_t Index = 0; Index < Shape.Points.size(); ++Index)
			{
				const FPoint& P = Shape.Points[Index];
				LeftMost = std::min(LeftMost, P.Y);
				RightMost = std::max(RightMost, P.Y);
				Nearest = std::min(Nearest, std::fabs(P.Y));
				Farthest = std::max(Farthest, P.X * Lamp.End);
				bLooksOut = bLooksOut && Shape.Normals[Index].X * Lamp.End >= 0.0;
			}
			Check(std::fabs(LeftMost + RightMost) < 1e-9 && Nearest > 40.0 && RightMost < 85.0, End + ": one each side, alike, within the car's width");
			Check(Farthest > 170.0 && Farthest < 203.0, End + ": at the end of the car");
			Check(bLooksOut, End + ": look away from the car");
			if (File)
			{
				Write(File, Shape, Name + (Lamp.End > 0.0 ? "_headlights" : "_taillights"));
			}
		}
	}
	Check(LampStretch(10.0) == 1.0 && LampStretch(300.0) * 200.0 - 200.0 < 5.0, "lit glasses stand out a little more far away, 5 cm at most");
	Check(PushedIn(0.0, 6.0) == 0.0 && std::fabs(PushedIn(0.5, 6.0) - 3.0) < 1e-9 && PushedIn(4.0, 6.0) == 6.0, "a knock pushes the oval in, up to a full dent");
	Check(IsShown(false, 29.0, 30.0) && !IsShown(false, 31.0, 30.0) && IsShown(true, 31.0, 30.0) && !IsShown(true, 36.0, 30.0), "no blinking at the limit");
	if (File)
	{
		std::fclose(File);
	}
	std::printf(Failures == 0 ? "all good\n" : "%d failed\n", Failures);
	return Failures == 0 ? 0 : 1;
}
