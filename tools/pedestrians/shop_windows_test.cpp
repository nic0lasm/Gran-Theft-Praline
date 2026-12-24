// The windows of the photographed fronts (GTPShopWindows.h). With a file written by shop_windows.py as an argument,
// also reads it and stands somebody before each of its windows.
//   g++ -std=c++17 -O2 -Wall -Wextra -IGranTheftPraline/Source/GranTheftPraline/Public tools/pedestrians/shop_windows_test.cpp -o /tmp/shop_windows_test

#include "GTPShopWindows.h"

#include <cstdio>
#include <fstream>
#include <sstream>
#include <string>

namespace
{
int Failures = 0;

void Expect(bool bGood, const char* What)
{
	std::printf("%s %s\n", bGood ? "  ok  " : " FAIL ", What);
	Failures += bGood ? 0 : 1;
}

bool Near(const GTPWalk::FPoint& A, float X, float Y) { return std::hypot(A.X - X, A.Y - Y) < 0.5f; }
} // namespace

int main(int Count, char** Words)
{
	using GTPWalk::FPoint;
	// A front along x that looks to -y: a window 2 m wide at 0 and one 3 m wide at 600.
	const std::vector<GTPShopWindows::FWindow> Street = {{FPoint{0.f, 1000.f}, FPoint{0.f, -1.f}, 200.f}, {FPoint{600.f, 1000.f}, FPoint{0.f, -1.f}, 300.f}};
	const FPoint Out{0.f, -1.f};
	FPoint Spot, Faces;
	Expect(GTPShopWindows::Find(Street, FPoint{10.f, 980.f}, Out, 85.f, Spot, Faces) && Near(Spot, 10.f, 915.f) && Near(Faces, 10.f, 1000.f),
		"before a window he stops where he is, 85 cm from the glass");
	Expect(GTPShopWindows::Find(Street, FPoint{-190.f, 980.f}, Out, 85.f, Spot, Faces) && Near(Spot, -65.f, 915.f), "beside it he goes to its near end");
	Expect(GTPShopWindows::Find(Street, FPoint{330.f, 980.f}, Out, 85.f, Spot, Faces) && Near(Spot, 485.f, 915.f), "between two he takes the nearer one");
	Expect(!GTPShopWindows::Find(Street, FPoint{-300.f, 980.f}, Out, 85.f, Spot, Faces), "too far along the front: no window");
	Expect(!GTPShopWindows::Find(Street, FPoint{0.f, 980.f}, FPoint{0.f, 1.f}, 85.f, Spot, Faces), "not through the back of the building");
	Expect(!GTPShopWindows::Find(Street, FPoint{0.f, 800.f}, Out, 85.f, Spot, Faces), "what stands two metres before the front is not it");
	Expect(!GTPShopWindows::Find({}, FPoint{0.f, 980.f}, Out, 85.f, Spot, Faces), "no file, no window");
	if (Count > 1)
	{
		std::vector<GTPShopWindows::FWindow> Real;
		std::ifstream File(Words[1]);
		std::string Line;
		std::getline(File, Line);
		while (std::getline(File, Line))
		{
			std::replace(Line.begin(), Line.end(), ',', ' ');
			std::istringstream Cells(Line);
			std::string Block;
			GTPShopWindows::FWindow W;
			Cells >> Block >> W.At.X >> W.At.Y >> W.Out.X >> W.Out.Y >> W.Width;
			Real.push_back(W);
		}
		int Bad = 0;
		for (const GTPShopWindows::FWindow& W : Real)
		{
			const FPoint Wall{W.At.X + 15.f * W.Out.X, W.At.Y + 15.f * W.Out.Y};
			const bool bFound = GTPShopWindows::Find(Real, Wall, W.Out, 85.f, Spot, Faces);
			Bad += bFound && std::hypot(Faces.X - W.At.X, Faces.Y - W.At.Y) < 1.f ? 0 : 1;
		}
		std::printf("       %d windows read, %d not found again from the pavement before them\n", static_cast<int>(Real.size()), Bad);
		Expect(!Real.empty() && Bad == 0, "every window of the file is found from the pavement before it");
	}
	std::printf(Failures == 0 ? "shop_windows_test: all good\n" : "shop_windows_test: %d FAILED\n", Failures);
	return Failures == 0 ? 0 : 1;
}
