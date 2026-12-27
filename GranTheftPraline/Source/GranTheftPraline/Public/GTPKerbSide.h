#pragma once

// Where the pavement is beside a parked car, by the walkways of the map: the car of a story mission is brought against the
// kerb and its driver stands on the pavement, not between the two. Plain C++ (no engine), checked by tools/vehicles/kerb_test.
#include <algorithm>
#include <cmath>

#include "GTPWalkLogic.h"

namespace GTPKerbSide
{
	struct FPavement
	{
		bool bFound = false;
		/** The point of the walkway's middle line beside the car (cm). */
		GTPWalk::FPoint Middle;
		/** From the car to it, square to the car. */
		GTPWalk::FPoint Away;
		float DistanceCm = 0.f;
		float WidthCm = 0.f;
	};

	/**
	 * The nearest pavement on the right of a car that stands at Car and faces YawDegrees, within WithinCm of its middle. The
	 * middle line may pass under the car: parked with its wheels on a narrow pavement, it stands on that line, and none was found.
	 */
	inline FPavement RightOf(const GTPWalk::FGraph& Walkways, const GTPWalk::FPoint& Car, float YawDegrees, float WithinCm)
	{
		FPavement Out;
		const float Yaw = YawDegrees * 0.01745329252f;
		const float RightX = -std::sin(Yaw), RightY = std::cos(Yaw);
		float Best = WithinCm;
		for (const GTPWalk::FEdge& Edge : Walkways.Edges)
		{
			if (Edge.Kind != GTPWalk::EKind::Sidewalk)
			{
				continue;
			}
			for (std::size_t I = 0; I + 1 < Edge.Points.size(); ++I)
			{
				const GTPWalk::FPoint& A = Edge.Points[I];
				const GTPWalk::FPoint& B = Edge.Points[I + 1];
				const float DX = B.X - A.X, DY = B.Y - A.Y;
				const float LengthSq = DX * DX + DY * DY;
				if (LengthSq < 1.f)
				{
					continue;
				}
				// One that goes along the car, not one that crosses its way.
				if (std::fabs(DX * RightX + DY * RightY) > 0.5f * std::sqrt(LengthSq))
				{
					continue;
				}
				const float T = std::clamp(((Car.X - A.X) * DX + (Car.Y - A.Y) * DY) / LengthSq, 0.f, 1.f);
				const GTPWalk::FPoint On{A.X + T * DX, A.Y + T * DY};
				const float ToX = On.X - Car.X, ToY = On.Y - Car.Y;
				const float Aside = ToX * RightX + ToY * RightY;
				const float Along = std::fabs(ToX * RightY - ToY * RightX);
				if (Aside <= -0.5f * Edge.Width || Aside >= Best || Along > 200.f)
				{
					continue;
				}
				Best = Aside;
				Out.bFound = true;
				Out.Middle = On;
				Out.Away = {RightX, RightY};
				Out.DistanceCm = Aside;
				Out.WidthCm = Edge.Width;
			}
		}
		return Out;
	}

	/** How much further right the car goes to stand against the kerb, GapCm from it; never back towards the lane. */
	inline float ToKerb(const FPavement& Pavement, float CarHalfWidthCm, float GapCm, float MostCm)
	{
		return Pavement.bFound ? std::clamp(Pavement.DistanceCm - 0.5f * Pavement.WidthCm - CarHalfWidthCm - GapCm, 0.f, MostCm) : 0.f;
	}

	/**
	 * Where somebody stands on it: a little further than its middle, so that people pass before him, and clear of the car,
	 * which may stand on it itself.
	 */
	inline GTPWalk::FPoint StandsOn(const FPavement& Pavement, float CarHalfWidthCm, float AlongX, float AlongY)
	{
		constexpr float Room = 45.f;
		const float Further = std::max(0.25f * Pavement.WidthCm, CarHalfWidthCm + Room - Pavement.DistanceCm);
		return {Pavement.Middle.X + Pavement.Away.X * Further + AlongX, Pavement.Middle.Y + Pavement.Away.Y * Further + AlongY};
	}
}
