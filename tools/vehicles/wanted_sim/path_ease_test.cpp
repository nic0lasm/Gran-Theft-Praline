// The way of a police car without the jogs of the lanes (GTPPathEase.h), driven on a quay like the one of the map.
//   g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/vehicles/wanted_sim/path_ease_test.cpp -o /tmp/path_ease_test && /tmp/path_ease_test
//
// The quay: straight, seven lanes of 40 to 75 m one after the other, each starting beside the end of the last (0.5 to
// 2.6 m) and a little behind it, as the lanes of the map do. Nothing of the map is in this file.
#include "GTPDriveLogic.h"
#include "GTPPathEase.h"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <vector>

static int Failures = 0;
#define CHECK(Cond) do { if (!(Cond)) { std::printf("FAIL line %d: %s\n", __LINE__, #Cond); ++Failures; } } while (0)

namespace
{
	using FPath = std::vector<FGTPDrivePoint>;

	/** A point every 3.9 m from A to B, both ends in. */
	void Line(FPath& Path, FGTPDrivePoint A, FGTPDrivePoint B)
	{
		const float Length = std::hypot(B.X - A.X, B.Y - A.Y);
		const int Steps = std::max(1, static_cast<int>(Length / 3.9f));
		for (int Step = 0; Step <= Steps; ++Step)
		{
			const float T = static_cast<float>(Step) / static_cast<float>(Steps);
			Path.push_back({A.X + (B.X - A.X) * T, A.Y + (B.Y - A.Y) * T});
		}
	}

	FPath Quay()
	{
		const float Metres[] = {67.f, 59.f, 51.f, 75.f, 53.f, 44.f, 60.f};
		const float Aside[] = {0.f, 1.6f, -0.5f, 2.f, -0.6f, 0.8f, 2.6f};
		FPath Path;
		float X = 0.f;
		for (int Lane = 0; Lane < 7; ++Lane)
		{
			Line(Path, {X, Aside[Lane]}, {X + Metres[Lane], Aside[Lane]});
			X += Metres[Lane] - 1.f;
		}
		return Path;
	}

	/** The slowest speed (km/h) the bends of the way ask for between two of its points. */
	float SlowestKmh(const FPath& Path, std::size_t First, std::size_t Last)
	{
		FGTPDriveSettings S;
		GTPDrive::SetPoliceDriving(S);
		float Slowest = 140.f / 3.6f;
		for (std::size_t Index = First; Index < Last; ++Index)
		{
			Slowest = std::min(Slowest, GTPDrive::BendSpeedAt(Path, static_cast<int>(Index), Path[Index].X, Path[Index].Y, 5.f, S, 140.f / 3.6f));
		}
		return Slowest * 3.6f;
	}

	struct FRun
	{
		float Seconds = 0.f;
		float WidestM = 0.f;
	};

	/** A police car (3.2 m/s2, 8.5 of brakes) from 60 km/h to the end of the way. */
	FRun Drive(const FPath& Path, const FPath& Lanes)
	{
		FGTPDriveSettings S;
		GTPDrive::SetPoliceDriving(S);
		constexpr float Dt = 1.f / 60.f;
		float X = Path[0].X, Y = Path[0].Y, Yaw = 0.f, Speed = 60.f / 3.6f, Lock = 0.f;
		int Closest = 0;
		FRun Run;
		while (X < Path.back().X - 60.f && Run.Seconds < 120.f)
		{
			const FGTPDriveCommand Out = GTPDrive::Decide(Path, X, Y, Yaw, Speed, 140.f / 3.6f, -1.f, S, Closest);
			Speed = std::max(0.f, Speed + (Out.Throttle * 3.2f - Out.Brake * 8.5f - 0.3f) * Dt);
			Lock += GTPDrive::Clamp(Out.Steering - Lock, -2.5f * Dt, 2.5f * Dt);
			Yaw += Speed * std::tan(Lock * S.MaxSteerAngle) / S.WheelBase * Dt;
			X += Speed * std::cos(Yaw) * Dt;
			Y += Speed * std::sin(Yaw) * Dt;
			Run.Seconds += Dt;
			float Aside = 1.e9f;
			for (std::size_t Index = 0; Index + 1 < Lanes.size(); ++Index)
			{
				if (X >= std::min(Lanes[Index].X, Lanes[Index + 1].X) - 2.f && X <= std::max(Lanes[Index].X, Lanes[Index + 1].X) + 2.f)
				{
					Aside = std::min(Aside, std::fabs(Lanes[Index].Y - Y));
				}
			}
			Run.WidestM = std::max(Run.WidestM, Aside);
		}
		return Run;
	}
}

int main()
{
	const GTPPathEase::FSettings S;
	{
		const FPath Lanes = Quay();
		const FPath Eased = GTPPathEase::Ease(Lanes, S);
		CHECK(Eased.size() == Lanes.size());
		const float Before = SlowestKmh(Lanes, 3, Lanes.size() - 3), Now = SlowestKmh(Eased, 3, Eased.size() - 3);
		const FRun Raw = Drive(Lanes, Lanes), Smooth = Drive(Eased, Lanes);
		std::printf("the quay, seven lanes: slowest bend %.0f km/h on their points, %.0f without the jogs; %.1f s then %.1f s to drive it, at most %.1f m from a lane\n",
			static_cast<double>(Before), static_cast<double>(Now), static_cast<double>(Raw.Seconds), static_cast<double>(Smooth.Seconds), static_cast<double>(Smooth.WidestM));
		CHECK(Before < 35.f);
		CHECK(Now > 90.f);
		CHECK(Smooth.Seconds < Raw.Seconds * 0.7f);
		CHECK(Smooth.WidestM < 2.f);
		for (std::size_t Index = 1; Index < Eased.size(); ++Index)
		{
			// Where a lane starts behind the end of the last, the way no longer goes back.
			CHECK(Eased[Index].X >= Eased[Index - 1].X - 0.01f);
			CHECK(std::hypot(Eased[Index].X - Lanes[Index].X, Eased[Index].Y - Lanes[Index].Y) <= S.MostM + 0.01f);
		}
	}
	{
		// A street corner: not a point moves in it, and the two straights stay where they are.
		FPath Corner;
		Line(Corner, {0.f, 0.f}, {60.f, 0.f});
		Line(Corner, {60.f, 0.f}, {60.f, 60.f});
		const FPath Eased = GTPPathEase::Ease(Corner, S);
		float Most = 0.f, AtCorner = 0.f;
		for (std::size_t Index = 0; Index < Corner.size(); ++Index)
		{
			const float Moved = std::hypot(Eased[Index].X - Corner[Index].X, Eased[Index].Y - Corner[Index].Y);
			Most = std::max(Most, Moved);
			AtCorner = std::hypot(Corner[Index].X - 60.f, Corner[Index].Y) < 6.f ? std::max(AtCorner, Moved) : AtCorner;
		}
		std::printf("a street corner: its points move by %.2f m, the furthest anywhere by %.2f m\n", static_cast<double>(AtCorner), static_cast<double>(Most));
		CHECK(AtCorner < 0.01f);
		CHECK(Most < 0.8f);
		const float Raw = SlowestKmh(Corner, 2, Corner.size() - 2), Now = SlowestKmh(Eased, 2, Eased.size() - 2);
		CHECK(std::fabs(Raw - Now) < 3.f);
	}
	{
		// Planned again from the lane after: the same way under the car, or it would step aside at every plan.
		const FPath Lanes = Quay();
		const FPath Whole = GTPPathEase::Ease(Lanes, S);
		std::size_t Cut = 0;
		while (Lanes[Cut].X < 125.f)
		{
			++Cut;
		}
		FPath Later = GTPDrive::KeptBehind(Lanes, static_cast<int>(Cut), S.BehindM);
		const std::size_t Kept = Later.size();
		Later.insert(Later.end(), Lanes.begin() + static_cast<std::ptrdiff_t>(Cut), Lanes.end());
		const FPath Again = GTPPathEase::Ease(Later, S);
		float Most = 0.f;
		for (std::size_t Index = Cut; Index < Lanes.size(); ++Index)
		{
			Most = std::max(Most, std::hypot(Again[Index - Cut + Kept].X - Whole[Index].X, Again[Index - Cut + Kept].Y - Whole[Index].Y));
		}
		std::printf("planned again a lane later: the way moves by %.2f m at most\n", static_cast<double>(Most));
		CHECK(Most < 0.15f);
	}
	{
		// What is on the way, and how far: along it, round the corner too.
		FPath Corner;
		Line(Corner, {0.f, 0.f}, {60.f, 0.f});
		Line(Corner, {60.f, 0.f}, {60.f, 60.f});
		CHECK(std::fabs(GTPPathEase::MetresAhead(Corner, 0, 20.f, 1.f, 60.f, 2.2f) - 20.f) < 0.1f);
		CHECK(std::fabs(GTPPathEase::MetresAhead(Corner, 0, 61.f, 30.f, 100.f, 2.2f) - 90.f) < 0.1f);
		CHECK(GTPPathEase::MetresAhead(Corner, 0, 61.f, 30.f, 60.f, 2.2f) < 0.f);
		CHECK(GTPPathEase::MetresAhead(Corner, 0, 20.f, 3.5f, 60.f, 2.2f) < 0.f);
		CHECK(GTPPathEase::MetresAhead(Corner, 12, 20.f, 1.f, 60.f, 2.2f) < 0.f);
		CHECK(GTPPathEase::MetresAhead(FPath(), 0, 1.f, 1.f, 60.f, 2.2f) < 0.f);
	}
	{
		// Ways too short to say anything about, and one that stands still.
		CHECK(GTPPathEase::Ease(FPath(), S).empty());
		CHECK(GTPPathEase::Ease(FPath{{1.f, 2.f}}, S).size() == 1);
		const FPath Still(5, {3.f, 3.f});
		CHECK(GTPPathEase::Ease(Still, S).size() == 5);
		FPath Short;
		Line(Short, {0.f, 0.f}, {7.f, 0.f});
		for (const FGTPDrivePoint& Point : GTPPathEase::Ease(Short, S))
		{
			CHECK(std::isfinite(Point.X) && std::fabs(Point.Y) < 0.01f);
		}
	}
	std::printf(Failures ? "FAILED (%d)\n" : "OK\n", Failures);
	return Failures ? 1 : 0;
}
