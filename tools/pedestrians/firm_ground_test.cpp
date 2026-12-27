// People who stay on the pavement and not under it (GTPFirmGround.h), checked without the engine:
//   g++ -std=c++17 -I GranTheftPraline/Source/GranTheftPraline/Public tools/pedestrians/firm_ground_test.cpp -o /tmp/firm_ground && /tmp/firm_ground
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <functional>
#include <vector>

#include "GTPFirmGround.h"
#include "GTPWalkLogic.h"

namespace
{
int Failures = 0;

void Check(bool bOk, const char* What, double Value)
{
	std::printf("%s %s: %.2f\n", bOk ? "ok  " : "FAIL", What, Value);
	Failures += bOk ? 0 : 1;
}

/** One mesh of the town: its height where it is. */
struct FMesh
{
	std::function<bool(float, float)> Is;
	std::function<float(float, float)> Height;
};
using FTown = std::vector<FMesh>;

FMesh Box(float X0, float X1, float Y0, float Y1, float Z)
{
	return {[=](float X, float Y) { return X >= X0 && X <= X1 && Y >= Y0 && Y <= Y1; }, [=](float, float) { return Z; }};
}

/** UGTPCrowdSubsystem::GroundUnder: the meshes met one after the other down to one he can step onto. */
float Under(const FTown& Town, float X, float Y, float Reference, float Up, bool bFirm, int* Found = nullptr)
{
	std::vector<float> Met;
	for (const FMesh& Mesh : Town)
	{
		if (Mesh.Is(X, Y) && Mesh.Height(X, Y) <= Reference + Up && Mesh.Height(X, Y) >= Reference - 1200.f)
		{
			Met.push_back(Mesh.Height(X, Y));
		}
	}
	std::sort(Met.begin(), Met.end(), std::greater<float>());
	size_t Count = 0;
	while (Count < Met.size() && Count < 4)
	{
		if (Met[Count++] <= Reference + 35.f)
		{
			break;
		}
	}
	const int Pick = GTPWalk::PickGround(Met.data(), static_cast<int>(Count), Reference, 35.f);
	if (Pick < 0)
	{
		return Reference;
	}
	if (!bFirm)
	{
		return Met[static_cast<size_t>(Pick)];
	}
	const auto Look = [&Town](float AtX, float AtY, float Top, float Bottom, float& Out)
	{
		bool bMet = false;
		for (const FMesh& Mesh : Town)
		{
			if (Mesh.Is(AtX, AtY) && Mesh.Height(AtX, AtY) <= Top && Mesh.Height(AtX, AtY) >= Bottom && (!bMet || Mesh.Height(AtX, AtY) > Out))
			{
				Out = Mesh.Height(AtX, AtY);
				bMet = true;
			}
		}
		return bMet;
	};
	float Height = 0.f;
	const GTPFirmGround::EFound What = GTPFirmGround::Settle(X, Y, Met.data(), Pick, Reference, 35.f, Look, Height);
	if (Found && What != GTPFirmGround::EFound::Picked)
	{
		++Found[static_cast<int>(What)];
	}
	return Height;
}

struct FWent
{
	float End = 0.f;
	/** The furthest he was from the ground he should have been on, and how long (cm walked). */
	float Worst = 0.f;
	float Off = 0.f;
};

/** He walks along X at Y, looked at every 50 cm, as the move processor does; Right: where his feet should be. */
FWent Walk(const FTown& Town, float X0, float X1, float Y, float Z, bool bFirm, const std::function<float(float)>& Right, float Phase = 0.f)
{
	FWent Went;
	const float Step = X1 > X0 ? 50.f : -50.f;
	for (float X = X0 + Phase; Step > 0.f ? X <= X1 : X >= X1; X += Step)
	{
		const float Ground = Under(Town, X, Y, Z, 150.f, bFirm);
		if (!(Ground > Z + 40.f && Ground > Under(Town, X - Step * 1.2f, Y, Z, 150.f, bFirm) + 40.f))
		{
			Z = Ground;
		}
		const float By = std::fabs(Z - Right(X));
		Went.Worst = std::max(Went.Worst, By);
		Went.Off += By > 20.f ? 50.f : 0.f;
	}
	Went.End = Z;
	return Went;
}
} // namespace

int main()
{
	const auto Flat = [](float) { return 0.f; };
	// The pavement in two meshes with a joint of 4 cm, and the surface under it 42 cm down.
	const FMesh Below = Box(-10000.f, 10000.f, -10000.f, 10000.f, -42.f);
	const FTown Joint = {Box(-10000.f, 498.f, -10000.f, 10000.f, 0.f), Box(502.f, 10000.f, -10000.f, 10000.f, 0.f), Below};
	const FWent Before = Walk(Joint, 0.f, 5000.f, 0.f, 0.f, false, Flat);
	Check(Before.End < -40.f && Before.Off > 4000.f, "before: a joint, and he stays under the pavement (cm walked in it)", Before.Off);
	const FWent Now = Walk(Joint, 0.f, 5000.f, 0.f, 0.f, true, Flat);
	Check(Now.Worst < 1.f, "a joint: he goes on over it", Now.Worst);
	const FWent Sunk = Walk(Joint, 700.f, 5000.f, 0.f, -42.f, true, Flat);
	Check(Sunk.Off <= 50.f && std::fabs(Sunk.End) < 1.f, "who had sunk is on the pavement at the next look", Sunk.Off);

	// The pit of a tree, 1.5 m square and 45 cm deep, looked at wherever his steps fall.
	const FMesh Pavement = {[](float X, float Y) { return std::fabs(X - 1000.f) > 75.f || std::fabs(Y) > 75.f; }, [](float, float) { return 0.f; }};
	const FTown Pit = {Pavement, Box(-10000.f, 10000.f, -10000.f, 10000.f, -45.f)};
	float Worst = 0.f;
	for (float Phase = 0.f; Phase < 50.f; Phase += 5.f)
	{
		for (float Y = -70.f; Y <= 70.f; Y += 20.f)
		{
			Worst = std::max(Worst, Walk(Pit, 0.f, 3000.f, Y, 0.f, true, Flat, Phase).Worst);
		}
	}
	Check(Worst < 1.f, "the pit of a tree: he does not go down into it", Worst);

	// Beside a facade, half of what is around him is within the house.
	const FTown Facade = {Box(-10000.f, 498.f, 0.f, 10000.f, 0.f), Box(502.f, 10000.f, 0.f, 10000.f, 0.f), Below};
	Check(Walk(Facade, 0.f, 5000.f, 45.f, 0.f, true, Flat).Worst < 1.f, "beside a facade: he goes on over the joint", Walk(Facade, 0.f, 5000.f, 45.f, 0.f, true, Flat).Worst);
	Check(std::fabs(Walk(Facade, 700.f, 5000.f, 45.f, -42.f, true, Flat).End) < 1.f, "beside a facade: and comes up again", Walk(Facade, 700.f, 5000.f, 45.f, -42.f, true, Flat).End);

	// What stands on the pavement is not climbed, with the surface below or without: a bench, a planter, a car of the town, a low wall.
	const FMesh Street = Box(-10000.f, 10000.f, -10000.f, 10000.f, 0.f);
	const FMesh Things[] = {Box(900.f, 1100.f, -25.f, 25.f, 45.f), Box(850.f, 1150.f, -150.f, 150.f, 60.f), Box(780.f, 1220.f, -95.f, 95.f, 90.f), Box(-10000.f, 10000.f, -20.f, 20.f, 80.f)};
	float Climbed = 0.f;
	for (const FMesh& Thing : Things)
	{
		for (float Phase = 0.f; Phase < 50.f; Phase += 10.f)
		{
			Climbed = std::max(Climbed, Walk({Street, Thing}, 0.f, 3000.f, 0.f, 0.f, true, Flat, Phase).Worst);
			Climbed = std::max(Climbed, Walk({Street, Below, Thing}, 3000.f, 0.f, 10.f, 0.f, true, Flat, -Phase).Worst);
		}
	}
	Check(Climbed < 1.f, "a bench, a planter, a car, a low wall: he does not climb them", Climbed);
	int Found[3] = {0, 0, 0};
	Check(Under({Street, Box(-400.f, 400.f, -300.f, 300.f, 260.f)}, 0.f, 0.f, 0.f, 400.f, true, Found) == 0.f, "somebody put under a shelter: on the ground, not on its roof", Found[1]);

	// Real stairs down and up, 17 cm by 30, and a slope of one in five: as the ground goes.
	const auto Stairs = [](float X) { return X < 1000.f ? 0.f : X > 1900.f ? -510.f : -17.f * std::floor((X - 1000.f) / 30.f); };
	const FTown Steps = {{[](float, float) { return true; }, [&Stairs](float X, float) { return Stairs(X); }}};
	Check(Walk(Steps, 0.f, 3000.f, 0.f, 0.f, true, Stairs).Worst < 1.f && Walk(Steps, 3000.f, 0.f, 0.f, -510.f, true, Stairs).Worst < 20.f, "real stairs, down and up", Walk(Steps, 3000.f, 0.f, 0.f, -510.f, true, Stairs).Worst);
	const auto Hill = [](float X) { return -0.2f * X; };
	const FTown Slope = {{[](float X, float) { return std::fabs(X - 1000.f) > 2.f; }, [&Hill](float X, float) { return Hill(X); }}, {[](float, float) { return true; }, [&Hill](float X, float) { return Hill(X) - 50.f; }}};
	const FWent Down = Walk(Slope, 0.f, 3000.f, 0.f, 0.f, true, Hill);
	Check(Down.Worst < 15.f && Down.End == Hill(3000.f), "a joint on a slope of one in five", Down.Worst);

	// The edge of a quay, 4 m high: who goes over it is at its foot within a step, as before.
	const FTown Quay = {Box(-10000.f, 1000.f, -10000.f, 10000.f, 0.f), Box(-10000.f, 10000.f, -10000.f, 10000.f, -400.f)};
	const auto Edge = [](float X) { return X <= 1000.f ? 0.f : -400.f; };
	const FWent Over = Walk(Quay, 0.f, 3000.f, 0.f, 0.f, true, Edge, 10.f);
	Check(Over.Off <= 50.f && Over.End == -400.f, "the edge of a quay: he does not walk in the air past it (cm)", Over.Off);
	Check(Walk(Quay, 3000.f, 1100.f, 0.f, -400.f, true, Edge).Worst < 1.f, "nor is he lifted onto it from below", 0.0);

	// The log: one of six in the pavement to his calves; nobody on a slope; nobody alone.
	std::vector<GTPFirmGround::FStander> People = {{0.f, 0.f, 0.f}, {150.f, 50.f, -42.f}, {300.f, 0.f, 0.f}, {200.f, 200.f, 2.f}, {5000.f, 0.f, -42.f}, {100.f, -200.f, 0.f}};
	int Lowest = -1;
	float By = 0.f;
	const int Low = GTPFirmGround::CountLower(People, 250.f, 22.f, Lowest, By);
	Check(Low == 1 && Lowest == 1 && By > 40.f, "one lower than those around him, and who", By);
	for (GTPFirmGround::FStander& One : People)
	{
		One.Z = One.X * 0.2f;
	}
	Check(GTPFirmGround::CountLower(People, 250.f, 22.f, Lowest, By) == 0, "nobody on a slope", By);

	// Somebody placed while the player drives (27 December): the car's origin is on the road, a man's is 90 cm over it.
	Check(GTPFirmGround::StreetUnder(-47.f, true) == -47.f && GTPFirmGround::StreetUnder(43.f, false) == -47.f, "the street under the player, at the wheel and on foot", 0.0);
	{
		const float Surfaces[2] = {-30.f, -669.f}; // the pavement, and the far landscape under the town
		Check(GTPWalk::PickGround(Surfaces, 2, GTPFirmGround::StreetUnder(-47.f, true), 35.f) == 0, "placed on the pavement", 0.0);
		Check(GTPWalk::PickGround(Surfaces, 2, -47.f - 90.f, 35.f) == 1, "with the street taken 90 cm too low, 6 m under it", 0.0);
		Check(GTPFirmGround::IsStreet(-30.f, -47.f) && !GTPFirmGround::IsStreet(-669.f, -47.f), "the far landscape is not the street", 0.0);
	}

	std::printf("%s\n", Failures ? "FAILED" : "all good");
	return Failures ? 1 : 0;
}
