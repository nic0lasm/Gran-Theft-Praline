#pragma once

// The way a police car drives, without the jogs of the lanes. Written without engine types
// (tools/vehicles/wanted_sim/path_ease_test.cpp; the whole pursuit: pursuit_sim.cpp).
//
// Where two lanes meet, the second one starts up to 4.6 m beside the end of the first, or behind it. A driver who reads
// the points one by one takes each of these steps for a bend: on the straight quay Jules Courmont, five of them in 350 m,
// worth 10 to 64 km/h (tools: the bend speeds of GTPDriveLogic.h on the lanes of the map). The lanes of the flight
// circuit have a line of their own; the ones beside them do not. Three flights of 25/12: a unit alone on the quay, with
// nothing ahead of it, brakes from 82 to 34 km/h, then again, while the player does 99; within 80 m of him 14, 95 and
// 40 % of the time with the same code, the 95 being the flight whose units took the lanes of the circuit.
//
// So the way is averaged over some metres on each side of every point, where it goes on in the same direction. A real
// corner keeps its points. No point is added nor taken away: whoever counts them counts the same.

#include <algorithm>
#include <cmath>
#include <cstddef>
#include <vector>

namespace GTPPathEase
{
	struct FSettings
	{
		/** Averaged twice over this much of the way on each side (m): a step of 2.5 m becomes a bend of 160 m of radius. */
		float HalfM = 10.f;
		/** The way before and the way after turn by less than this (radians, 20 degrees): all of it. From CornerRad (40): none. */
		float StraightRad = 0.35f;
		float CornerRad = 0.7f;
		/** No point goes further than this from where the lane has it (m). */
		float MostM = 2.5f;
		/** The end of the lanes already driven that is kept for the average (m): both passes and the look at the corner. */
		float BehindM = 40.f;
	};

	/** Path without its jogs. TPoint: two floats, X and Y (m). The first and the last points stay. */
	template <typename TPoint>
	std::vector<TPoint> Ease(const std::vector<TPoint>& Path, const FSettings& S)
	{
		const std::size_t Points = Path.size();
		if (Points < 3)
		{
			return Path;
		}
		std::vector<float> Along(Points, 0.f);
		for (std::size_t Index = 1; Index < Points; ++Index)
		{
			Along[Index] = Along[Index - 1] + std::hypot(Path[Index].X - Path[Index - 1].X, Path[Index].Y - Path[Index - 1].Y);
		}
		const int Last = static_cast<int>(Along.back());
		if (Last < 4)
		{
			return Path;
		}
		const auto At = [Last](int Metre) { return static_cast<std::size_t>(std::clamp(Metre, 0, Last)); };
		// The way, metre by metre.
		std::vector<TPoint> Raw(static_cast<std::size_t>(Last) + 1, Path.front());
		std::size_t Next = 1;
		for (int Metre = 0; Metre <= Last; ++Metre)
		{
			const float Here = static_cast<float>(Metre);
			while (Next + 1 < Points && Along[Next] < Here)
			{
				++Next;
			}
			const TPoint& A = Path[Next - 1];
			const TPoint& B = Path[Next];
			const float Length = Along[Next] - Along[Next - 1];
			const float Share = Length > 1.e-4f ? std::clamp((Here - Along[Next - 1]) / Length, 0.f, 1.f) : 0.f;
			Raw[At(Metre)].X = A.X + (B.X - A.X) * Share;
			Raw[At(Metre)].Y = A.Y + (B.Y - A.Y) * Share;
		}
		std::vector<TPoint> Mean = Raw;
		for (int Pass = 0; Pass < 2; ++Pass)
		{
			const std::vector<TPoint> From = Mean;
			for (int Metre = 0; Metre <= Last; ++Metre)
			{
				const int Half = std::min({static_cast<int>(S.HalfM), Metre, Last - Metre});
				float X = 0.f, Y = 0.f;
				for (int Other = Metre - Half; Other <= Metre + Half; ++Other)
				{
					X += From[At(Other)].X;
					Y += From[At(Other)].Y;
				}
				const float Count = static_cast<float>(2 * Half + 1);
				Mean[At(Metre)].X = X / Count;
				Mean[At(Metre)].Y = Y / Count;
			}
		}
		const int Near = static_cast<int>(S.HalfM * 0.8f), Far = static_cast<int>(S.HalfM * 2.2f);
		std::vector<TPoint> Out = Path;
		for (std::size_t Index = 1; Index + 1 < Points; ++Index)
		{
			// The direction of the way some metres before the point and some metres after it: a jog in between does not count.
			const int Metre = static_cast<int>(Along[Index] + 0.5f);
			const float Ax = Raw[At(Metre - Near)].X - Raw[At(Metre - Far)].X, Ay = Raw[At(Metre - Near)].Y - Raw[At(Metre - Far)].Y;
			const float Bx = Raw[At(Metre + Far)].X - Raw[At(Metre + Near)].X, By = Raw[At(Metre + Far)].Y - Raw[At(Metre + Near)].Y;
			if (std::hypot(Ax, Ay) < 3.f || std::hypot(Bx, By) < 3.f)
			{
				continue;
			}
			const float Turn = std::fabs(std::atan2(Ax * By - Ay * Bx, Ax * Bx + Ay * By));
			const float Straight = std::clamp((S.CornerRad - Turn) / (S.CornerRad - S.StraightRad), 0.f, 1.f);
			const int Before = static_cast<int>(Along[Index]);
			const float Share = Along[Index] - static_cast<float>(Before);
			const TPoint& A = Mean[At(Before)];
			const TPoint& B = Mean[At(Before + 1)];
			const float Dx = A.X + (B.X - A.X) * Share - Path[Index].X, Dy = A.Y + (B.Y - A.Y) * Share - Path[Index].Y;
			const float Metres = std::hypot(Dx, Dy);
			const float Taken = Straight * (Metres > S.MostM ? S.MostM / Metres : 1.f);
			Out[Index].X = Path[Index].X + Dx * Taken;
			Out[Index].Y = Path[Index].Y + Dy * Taken;
		}
		return Out;
	}

	/**
	 * How far ahead on Path, from its point From on, the place (X, Y) is (m): negative when it is not within AsideM of the
	 * next AheadM metres of it.
	 */
	template <typename TPoint>
	float MetresAhead(const std::vector<TPoint>& Path, int From, float X, float Y, float AheadM, float AsideM)
	{
		float Along = 0.f;
		for (std::size_t Index = static_cast<std::size_t>(std::max(From, 0)); Index + 1 < Path.size() && Along < AheadM; ++Index)
		{
			const float Dx = Path[Index + 1].X - Path[Index].X, Dy = Path[Index + 1].Y - Path[Index].Y;
			const float Length = std::hypot(Dx, Dy);
			if (Length > 1.e-4f)
			{
				const float Share = std::clamp(((X - Path[Index].X) * Dx + (Y - Path[Index].Y) * Dy) / (Length * Length), 0.f, 1.f);
				if (std::hypot(Path[Index].X + Dx * Share - X, Path[Index].Y + Dy * Share - Y) <= AsideM && Along + Length * Share <= AheadM)
				{
					return Along + Length * Share;
				}
			}
			Along += Length;
		}
		return -1.f;
	}
}
