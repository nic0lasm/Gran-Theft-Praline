// A car driven into benches, bins, planters and posts (GTPCarFurniture.h, GTPBreakableLogic.h), outside Unreal.
//   g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/vehicles/furniture_test/furniture_test.cpp -o /tmp/furniture_test && /tmp/furniture_test
// Seen from above, 60 frames a second, a look every 50 ms as UGTPBreakableSubsystem. A thing the car reaches while it
// still stands stops it dead: that is the fault looked for.
#include "GTPBreakableLogic.h"
#include "GTPCarFurniture.h"

#include <cstdio>
#include <initializer_list>

using namespace GTPCarFurniture;

static int Failures = 0;
#define CHECK(Cond) do { if (!(Cond)) { std::printf("FAIL line %d: %s\n", __LINE__, #Cond); ++Failures; } } while (0)

namespace
{
constexpr float CarKg = 1200.f;
constexpr float CarHalfLength = 203.f;
constexpr float CarHalfWidth = 87.f;

struct FThing
{
	const char* Name;
	GTPBreak::EKind Kind;
	float Kg, HalfX, HalfY, Height;
};

struct FRun
{
	/** The outlines meet at all on this line. */
	bool bOnTheWay = false;
	bool bStoodInTheWay = false;
	/** Share of the speed left once past, and how deep and how long the car was in the fallen thing. */
	float Left = 1.f;
	float Deepest = 0.f;
	float Through = 0.f;
};

/** How deep two outlines are in each other (cm), 0: apart. */
float Depth(const FOutline& A, const FOutline& B)
{
	float Least = 1e9f;
	for (const FVec& Axis : {A.Along, RightOf(A.Along), B.Along, RightOf(B.Along)})
	{
		Least = std::min(Least, ReachAlong(A, Axis) + ReachAlong(B, Axis) - std::fabs(Dot(B.At - A.At, Axis)));
	}
	return std::max(0.f, Least);
}

/** The rule until 25 December: the middle of its foot in the car's box, 20 cm wider and swept 0.12 s ahead (150 cm at most). */
bool OldRule(const FOutline& Car, const FVec& V, const FVec& Foot)
{
	const float Speed = std::sqrt(Dot(V, V));
	const FVec Lead = V * (std::min(Speed * 0.12f, 150.f) / Speed);
	const float RX = ReachAlong(Car, {1.f, 0.f}) + 20.f;
	const float RY = ReachAlong(Car, {0.f, 1.f}) + 20.f;
	const float X0 = std::min(Car.At.X, Car.At.X + Lead.X) - RX, X1 = std::max(Car.At.X, Car.At.X + Lead.X) + RX;
	const float Y0 = std::min(Car.At.Y, Car.At.Y + Lead.Y) - RY, Y1 = std::max(Car.At.Y, Car.At.Y + Lead.Y) + RY;
	return Foot.X > X0 && Foot.X < X1 && Foot.Y > Y0 && Foot.Y < Y1;
}

FRun Drive(const FThing& T, float Kmh, float Offset, float TurnDeg, bool bNew, float Phase, float Frame = 1.f / 60.f)
{
	const FSettings S;
	constexpr float LookEvery = 0.05f;
	FRun R;
	const float Start = Kmh / 0.036f;
	FOutline Car{{-700.f - Phase * Start * LookEvery, 0.f}, {1.f, 0.f}, CarHalfLength, CarHalfWidth};
	FVec V{Start, 0.f};
	const float A = TurnDeg / 57.29578f;
	FOutline Thing = OutlineOf({0.f, Offset}, {0.f, Offset}, {std::cos(A), std::sin(A)}, T.HalfX, T.HalfY, T.Height, S);
	R.bOnTheWay = Touches(Car, {2000.f, 0.f}, Thing, 0.f) >= 0.f;
	bool bDown = false;
	FVec TV;
	float Spin = 0.f;
	float NextLook = 0.f;
	for (float Time = 0.f; Time < 4.f; Time += Frame)
	{
		if (Time >= NextLook)
		{
			NextLook += LookEvery;
			const float Ahead = Lead(LookEvery, Frame, S);
			const bool bMeets = bNew ? Touches(Car, V * Ahead, Thing, S.RoomCm) >= 0.f : !bDown && OldRule(Car, V, Thing.At);
			if (bMeets && !bDown)
			{
				const GTPBreak::EOutcome Outcome = GTPBreak::Resolve(T.Kind, T.Kg, CarKg, std::sqrt(Dot(V, V))).Outcome;
				if (Outcome == GTPBreak::EOutcome::Topple || Outcome == GTPBreak::EOutcome::Break)
				{
					const FShove Blow = Shove(Car, V, CarKg, Thing, {}, T.Kg, true, S);
					bDown = true;
					TV = Blow.Speed;
					Spin = Blow.Spin;
					V.X -= Blow.CarLoss;
				}
			}
			else if (bMeets && bDown)
			{
				const FShove More = Shove(Car, V, CarKg, Thing, TV, T.Kg, false, S);
				TV = More.Speed;
				V.X -= More.CarLoss;
			}
		}
		Car.At = Car.At + V * Frame;
		const float Deep = Depth(Car, Thing);
		if (!bDown && Deep > 0.f)
		{
			R.bStoodInTheWay = true;
			return R;
		}
		if (bDown)
		{
			Thing.At = Thing.At + TV * Frame;
			const float Turned = Spin * Frame;
			const FVec Along = Thing.Along;
			Thing.Along = {Along.X * std::cos(Turned) - Along.Y * std::sin(Turned), Along.X * std::sin(Turned) + Along.Y * std::cos(Turned)};
			// Scrapes along the ground.
			const float Now = std::sqrt(Dot(TV, TV));
			TV = Now > 1.f ? TV * (std::max(0.f, Now - 600.f * Frame) / Now) : FVec{};
			Spin *= std::max(0.f, 1.f - 2.f * Frame);
			R.Deepest = std::max(R.Deepest, Deep);
			R.Through += Deep > 5.f ? Frame : 0.f;
		}
	}
	R.Left = V.X / Start;
	return R;
}
}

int main()
{
	using GTPBreak::EKind;
	// Outlines measured on the PC for the bench; the others from the catalogue.
	const FThing Bench{"bench", EKind::Breakable, 90.f, 90.f, 48.f, 123.f};
	const FThing Things[] = {
		Bench,
		{"litter bin", EKind::Tippable, 15.f, 28.f, 28.f, 110.f},
		{"wheelie bin", EKind::Tippable, 45.f, 60.f, 50.f, 130.f},
		{"terrace planter", EKind::Tippable, 60.f, 60.f, 25.f, 90.f},
		{"sign on its post", EKind::Breakable, 25.f, 35.f, 5.f, 260.f},
		{"post box", EKind::Breakable, 60.f, 35.f, 30.f, 150.f},
		{"parked scooter", EKind::Tippable, 110.f, 95.f, 35.f, 115.f},
		{"crowd barrier", EKind::Tippable, 15.f, 115.f, 25.f, 110.f},
	};
	for (const FThing& T : Things)
	{
		int Met = 0, OldStops = 0, NewStops = 0;
		float Least = 1.f, Deepest = 0.f, Longest = 0.f;
		for (const float Kmh : {15.f, 20.f, 33.f, 50.f, 70.f, 100.f, 130.f})
		{
			for (float Turn = 0.f; Turn < 180.f; Turn += 15.f)
			{
				for (float Offset = -200.f; Offset <= 200.f; Offset += 10.f)
				{
					for (const float Phase : {0.f, 0.33f, 0.66f})
					{
						const FRun New = Drive(T, Kmh, Offset, Turn, true, Phase);
						if (!New.bOnTheWay)
						{
							continue;
						}
						++Met;
						NewStops += New.bStoodInTheWay;
						NewStops += Drive(T, Kmh, Offset, Turn, true, Phase, 1.f / 24.f).bStoodInTheWay;
						OldStops += Drive(T, Kmh, Offset, Turn, false, Phase).bStoodInTheWay;
						Least = std::min(Least, New.Left);
						Deepest = std::max(Deepest, New.Deepest);
						Longest = std::max(Longest, New.Through);
					}
				}
			}
		}
		std::printf("%-18s met %5d times: stopped dead %4.1f %% then %d; keeps %3.0f %% of its speed at least; at worst %2.0f cm into it, %.2f s\n", T.Name, Met,
			100. * OldStops / Met, NewStops, 100. * static_cast<double>(Least), static_cast<double>(Deepest), static_cast<double>(Longest));
		CHECK(NewStops == 0);
		// 110 kg of scooter pushed along for a while is the most a car has to give.
		CHECK(Least > 0.6f);
		CHECK(Deepest < 40.f && Longest < 0.35f);
	}
	// What is beside the car stays: a bench 10 cm off its flank, and one it drives away from.
	const FSettings S;
	const FOutline Car{{0.f, 0.f}, {1.f, 0.f}, CarHalfLength, CarHalfWidth};
	CHECK(Touches(Car, {100.f, 0.f}, {{0.f, CarHalfWidth + 48.f + 10.f}, {1.f, 0.f}, 90.f, 48.f}, S.RoomCm) < 0.f);
	CHECK(Touches(Car, {-100.f, 0.f}, {{CarHalfLength + 60.f, 0.f}, {0.f, 1.f}, 90.f, 48.f}, S.RoomCm) < 0.f);
	CHECK(Touches(Car, {100.f, 0.f}, {{CarHalfLength + 100.f, 0.f}, {0.f, 1.f}, 90.f, 48.f}, 0.f) > 0.5f);
	// Under a lamp's arms the car goes free; its post is met.
	const FOutline Lamp = OutlineOf({0.f, 150.f}, {0.f, 150.f}, {1.f, 0.f}, 80.f, 80.f, 450.f, S);
	CHECK(Touches(Car, {500.f, 0.f}, Lamp, S.RoomCm) < 0.f);
	std::printf(Failures == 0 ? "PASS\n" : "%d failure(s)\n", Failures);
	return Failures == 0 ? 0 : 1;
}
