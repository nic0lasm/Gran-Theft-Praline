// What people carry (GTPCarry.h): who has what, the bag beside the leg and not in it, the paper bag as it is drawn.
//   g++ -O2 -std=c++17 -I GranTheftPraline/Source/GranTheftPraline/Public tools/pedestrians/carry_test.cpp -o /tmp/carry && /tmp/carry
#include "GTPArms.h"
#include "GTPCarry.h"
#include "GTPErrand.h"

#include <algorithm>
#include <cmath>
#include <cstdio>

using namespace GTPCarry;

static int Failures = 0;

static void Check(bool bGood, const char* What, double Value)
{
	std::printf("%s %s (%.3f)\n", bGood ? "ok  " : "FAIL", What, Value);
	Failures += bGood ? 0 : 1;
}

int main()
{
	// Who has what, out of 20000 of each sex.
	double Hand[2][NumHands] = {}, Pack = 0.0, Both = 0.0, Apart = 0.0;
	constexpr int Many = 20000;
	for (int Sex = 0; Sex < 2; ++Sex)
	{
		for (int I = 0; I < Many; ++I)
		{
			const float Own = (static_cast<float>(I) + 0.5f) / static_cast<float>(Many);
			const FLoad Load = LoadOf(Own, Sex == 1);
			const GTPErrand::FWays Ways = GTPErrand::WaysOf(Own);
			Hand[Sex][static_cast<int>(Load.Hand)] += 100.0 / Many;
			Pack += Load.bPack ? 50.0 / Many : 0.0;
			Both += Load.Hand != EHand::None && Load.bPack ? 1.0 : 0.0;
			Apart += Ways.bBag != (Load.Hand != EHand::None) || Ways.bPack != Load.bPack ? 1.0 : 0.0;
		}
	}
	Check(Both == 0.0, "nobody has a bag and a backpack", Both);
	Check(Apart == 0.0, "the hands and the gestures agree on who has one", Apart);
	Check(100.0 - Hand[0][0] + Pack > 33.0, "people who carry something, of a hundred", 100.0 - Hand[0][0] + Pack);
	bool bCloth[8] = {};
	for (int I = 0; I < 1000; ++I)
	{
		const FLoad Load = LoadOf(static_cast<float>(I) / 1000.f, false);
		for (int Kind = 0; Kind < 8 && Load.bPack; ++Kind)
		{
			const FColour Is = ClothOf(Load.Colour);
			const FColour Of = ClothOf((static_cast<float>(Kind) + 0.5f) / 8.f);
			bCloth[Kind] = bCloth[Kind] || (Is.R == Of.R && Is.G == Of.G && Is.B == Of.B);
		}
	}
	const auto Seen = std::count(bCloth, bCloth + 8, true);
	Check(Seen == 8, "backpacks of so many colours, of eight", static_cast<double>(Seen));
	Check(Hand[1][2] > 5.0 && Hand[1][3] > 3.0 && Hand[1][1] > 5.0 && Hand[1][4] == 0.0, "women: handbags of two kinds and paper bags (% with a handbag)", Hand[1][2] + Hand[1][3]);
	Check(Hand[0][4] > 5.0 && Hand[0][1] > 10.0 && Hand[0][2] + Hand[0][3] == 0.0, "men: briefcases and paper bags (% with a briefcase)", Hand[0][4]);

	// The bag hangs beside the leg: hips and thigh go 19 cm to the side on the bodies of the pack, a coat 1 more.
	{
		const GTPArms::FArm Arm = GTPArms::BagArm();
		const GTPArms::FVec Shoulder{0.f, -17.f, 142.f};
		const GTPArms::FBent Bent = GTPArms::Reach(Shoulder, Shoulder + Arm.Wrist, 27.f, 25.f, Arm.Elbow);
		const GTPArms::FVec Fingers = GTPArms::Unit(Arm.Fingers);
		const GTPArms::FVec Palm = GTPArms::Unit(Arm.Palm - Fingers * GTPArms::Dot(Arm.Palm, Fingers));
		const GTPArms::FVec Grip = Bent.Wrist + Fingers * GripAlong + Palm * GripOut;
		float Inner = -100.f, Low = 1000.f;
		for (int Kind = 1; Kind < NumHands; ++Kind)
		{
			const FHandThing& Thing = HandThings[static_cast<std::size_t>(Kind)];
			const GTPArms::FVec Foot = Grip + Fingers * Thing.Hangs;
			Inner = std::max(Inner, std::max(Foot.R, Grip.R + 0.35f * (Foot.R - Grip.R)) + Thing.HalfThick);
			Low = std::min(Low, Foot.U);
		}
		Check(Inner < -19.5f, "the bag's inner side is beside the leg (cm from the middle of the body)", Inner);
		Check(Low > 20.f, "...and its foot above the ground (cm)", Low);
	}

	// The paper bag: as big as told, nothing seen from behind, few triangles.
	const std::vector<FTriangle> Bag = PaperBag();
	float Low = 0.f, High = -100.f, Wide = 0.f, Thick = 0.f, Turned = 0.f, Thin = 1000.f;
	int Cords = 0;
	for (const FTriangle& T : Bag)
	{
		const FPoint N = Cross(T.At[1] - T.At[0], T.At[2] - T.At[0]);
		const float Area = 0.5f * std::sqrt(Dot(N, N));
		Turned = std::max(Turned, 1.f - Dot(Unit(N), T.Normal));
		Thin = std::min(Thin, Area);
		Cords += T.Slot;
		for (const FPoint& P : T.At)
		{
			Low = std::min(Low, P.Z);
			High = std::max(High, P.Z);
			Wide = std::max(Wide, std::fabs(P.X));
			Thick = std::max(Thick, std::fabs(P.Y));
		}
	}
	const FHandThing& Told = HandThings[1];
	Check(std::fabs(Low + Told.Hangs) < 0.1f && std::fabs(High) < 0.5f, "the paper bag hangs from its grip as far as told (cm)", -Low);
	Check(std::fabs(Wide - Told.HalfWide) < 0.1f && Thick <= Told.HalfThick + 0.2f, "...as wide and as thick (cm)", Thick);
	Check(Turned < 1.e-3f, "...its corners turn round the way it is seen from", Turned);
	Check(Thin > 1.e-3f, "...no triangle without a surface (cm2)", Thin);
	Check(Bag.size() < 400 && Cords > 100, "...triangles", static_cast<double>(Bag.size()));

	std::printf(Failures ? "%d FAILED\n" : "all good\n", Failures);
	return Failures ? 1 : 0;
}
