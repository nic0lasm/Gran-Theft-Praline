// The height of the ground along a walkway (GTPWalkGround.h), checked without the engine:
//   g++ -std=c++17 -I GranTheftPraline/Source/GranTheftPraline/Public tools/pedestrians/walk_ground_test.cpp -o /tmp/walk_ground && /tmp/walk_ground
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <functional>
#include <vector>

#include "GTPFirmGround.h"
#include "GTPWalkGround.h"

namespace
{
int Failures = 0;

void Check(bool bOk, const char* What, double Value)
{
	std::printf("%s %s: %.2f\n", bOk ? "ok  " : "FAIL", What, Value);
	Failures += bOk ? 0 : 1;
}

struct FMesh
{
	std::function<bool(float, float)> Is;
	std::function<float(float)> Height;
};
using FTown = std::vector<FMesh>;

FMesh Piece(float X0, float X1, float Z, float HalfWidth = 5000.f)
{
	return {[=](float X, float Y) { return X >= X0 && X <= X1 && std::fabs(Y) <= HalfWidth; }, [=](float) { return Z; }};
}

/** UGTPCrowdSubsystem::LookAtWalkway: a walkway along X from 0 to Length. */
GTPWalkGround::FProfile Along(const FTown& Town, float Length)
{
	std::vector<GTPWalkGround::FSample> Samples;
	const auto Look = [&Town](float X, float Y, float Top, float Bottom, float& Out)
	{
		bool bMet = false;
		for (const FMesh& Mesh : Town)
		{
			if (Mesh.Is(X, Y) && Mesh.Height(X) <= Top && Mesh.Height(X) >= Bottom && (!bMet || Mesh.Height(X) > Out))
			{
				Out = Mesh.Height(X);
				bMet = true;
			}
		}
		return bMet;
	};
	for (float X = 0.f; X <= Length; X += 150.f)
	{
		GTPWalkGround::FSample& Sample = Samples.emplace_back();
		Sample.Along = X;
		for (const FMesh& Mesh : Town)
		{
			if (Mesh.Is(X, 0.f) && Mesh.Height(X) < 500.f)
			{
				Sample.Surfaces.push_back({Mesh.Height(X), false});
			}
		}
		GTPWalkGround::Merge(Sample.Surfaces);
		for (std::size_t Index = 0; Index < Sample.Surfaces.size(); ++Index)
		{
			Sample.Surfaces[Index].bThing = GTPWalkGround::IsAsked(Sample.Surfaces, Index) && !GTPFirmGround::GoesOn(X, 0.f, Sample.Surfaces[Index].Height, Look);
		}
	}
	return GTPWalkGround::Work(Samples);
}

/** The furthest it is from Right between From and To. */
float Off(const GTPWalkGround::FProfile& Profile, const std::function<float(float)>& Right, float From, float To)
{
	float Worst = Profile.IsKnown() ? 0.f : 9999.f;
	for (float X = From; Profile.IsKnown() && X <= To; X += 10.f)
	{
		Worst = std::max(Worst, std::fabs(Profile.At(X) - Right(X)));
	}
	return Worst;
}
} // namespace

int main()
{
	const auto Street = [](float) { return 50.f; };
	const FMesh Floor = Piece(-9000.f, 9000.f, -669.f);
	const FMesh Pavement = Piece(-9000.f, 9000.f, 50.f);
	Check(Off(Along({Pavement, Floor}, 3000.f), Street, 0.f, 3000.f) < 1.f, "two grounds one over the other, 7 m apart: the upper", Off(Along({Pavement, Floor}, 3000.f), Street, 0.f, 3000.f));
	Check(Off(Along({Pavement, Piece(-9000.f, 9000.f, 8.f), Floor}, 3000.f), Street, 0.f, 3000.f) < 1.f, "another 42 cm under the pavement: the pavement", 0.0);
	Check(Off(Along({Pavement, Piece(-9000.f, 9000.f, -100.f), Floor}, 3000.f), Street, 0.f, 3000.f) < 1.f, "another 1.5 m under it, nearer the street's level or not: the pavement", 0.0);

	// 8 m of it not there, over the floor of the map.
	const FTown Gap = {Piece(-9000.f, 1100.f, 50.f), Piece(1900.f, 9000.f, 50.f), Floor};
	Check(Off(Along(Gap, 3000.f), Street, 0.f, 3000.f) < 1.f, "8 m of the pavement not there: he goes on at its height", Off(Along(Gap, 3000.f), Street, 0.f, 3000.f));
	Check(!Along({Floor}, 3000.f).IsKnown(), "the town not there yet, the floor alone: not known", 0.0);
	Check(!Along({}, 3000.f).IsKnown(), "nothing at all: not known", 0.0);

	// Up from the low quay: a slope that goes on under the street.
	const FMesh Bank = {[](float, float) { return true; }, [](float X) { return std::min(20.f, -376.f + 0.16f * X); }};
	const FTown Quay = {Piece(1500.f, 9000.f, 50.f), Bank, Floor};
	const GTPWalkGround::FProfile Up = Along(Quay, 4000.f);
	Check(Off(Up, Street, 1500.f, 4000.f) < 1.f && Off(Up, Bank.Height, 0.f, 1350.f) < 1.f, "from the low quay up to the street: on the slope, then on the street and not under it", Off(Up, Street, 1500.f, 4000.f));

	// The slope alone, and the low quay: real ground, 4 m under the street.
	Check(Off(Along({Piece(-9000.f, 9000.f, -376.f), Floor}, 3000.f), [](float) { return -376.f; }, 0.f, 3000.f) < 1.f, "the low quay itself", 0.0);

	// What stands on the pavement: a bench, a planter, a car, a low wall all along it; what is over it: a shelter, a tree, an arcade all along.
	const std::vector<std::pair<const char*, FMesh>> Things = {{"a bench", Piece(900.f, 1100.f, 95.f, 25.f)}, {"a planter", Piece(850.f, 1150.f, 110.f, 150.f)}, {"a car", Piece(780.f, 1220.f, 170.f, 95.f)},
		{"a low wall all along", Piece(-9000.f, 9000.f, 130.f, 20.f)}, {"a shelter", Piece(600.f, 1100.f, 310.f, 80.f)}, {"an arcade all along", Piece(-9000.f, 9000.f, 420.f, 300.f)}};
	for (const auto& [Name, Thing] : Things)
	{
		const float Worst = std::max(Off(Along({Pavement, Thing, Floor}, 3000.f), Street, 0.f, 3000.f), Off(Along({Pavement, Piece(-9000.f, 9000.f, 8.f), Thing}, 3000.f), Street, 0.f, 3000.f));
		Check(Worst < 1.f, Name, Worst);
	}

	// The low quay goes under a road bridge 15 m wide.
	const float UnderBridge = Off(Along({Piece(-9000.f, 9000.f, -376.f), Piece(2000.f, 3500.f, 50.f), Floor}, 6000.f), [](float) { return -376.f; }, 0.f, 6000.f);
	Check(UnderBridge < 1.f, "the low quay under a bridge: he does not climb onto the bridge", UnderBridge);

	const auto Stairs = [](float X) { return X < 1000.f ? 0.f : X > 1690.f ? -391.f : -17.f * std::floor((X - 1000.f) / 30.f); };
	const float OnStairs = Off(Along({{[](float, float) { return true; }, Stairs}}, 3000.f), Stairs, 0.f, 3000.f);
	Check(OnStairs < 60.f, "real stairs: near enough for his own ground to be taken", OnStairs);

	const auto Wall = [](float X) { return X < 3000.f ? 50.f : -376.f; };
	const GTPWalkGround::FProfile Edge = Along({Piece(-9000.f, 2999.f, 50.f), Piece(-9000.f, 9000.f, -376.f), Floor}, 6000.f);
	Check(Off(Edge, Wall, 0.f, 2850.f) < 1.f && Off(Edge, Wall, 3000.f, 6000.f) < 1.f, "a quay wall gone over: the street, then the low quay", 0.0);
	const FTown Deck = {Piece(1000.f, 5000.f, 50.f), Piece(-9000.f, 1000.f, 50.f), Piece(5000.f, 9000.f, 50.f), Piece(1500.f, 4500.f, -100.f, 300.f), Floor};
	Check(Off(Along(Deck, 6000.f), Street, 0.f, 6000.f) < 1.f, "a bridge: its deck, not its arches nor the river bed", 0.0);
	const FTown Long = {Pavement, {[](float, float) { return true; }, [](float X) { return -20.f - 0.01f * X; }}, Floor};
	Check(Off(Along(Long, 15000.f), Street, 0.f, 9000.f) < 1.f, "the ground under the street that falls away slowly", 0.0);

	bool bHeld = false;
	const GTPWalkGround::FProfile Flat = Along({Pavement, Floor}, 3000.f);
	Check(GTPWalkGround::Hold(Flat, 700.f, -669.f, bHeld) == 50.f && bHeld, "who finds the floor of the map under him stays on his walkway", 0.0);
	Check(GTPWalkGround::Hold(Flat, 700.f, 33.f, bHeld) == 33.f && !bHeld, "and off the kerb he is on the road", 0.0);

	Check(GTPWalkGround::Hold(Edge, 2900.f, 50.f, bHeld) == 50.f && !bHeld, "at the head of the quay wall he stands on the street", 0.0);
	Check(GTPWalkGround::Hold(Edge, 5000.f, 50.f, bHeld) == -376.f && bHeld, "and further on he is not lifted to it", 0.0);

	std::printf("%s\n", Failures ? "FAILED" : "all good");
	return Failures ? 1 : 0;
}
