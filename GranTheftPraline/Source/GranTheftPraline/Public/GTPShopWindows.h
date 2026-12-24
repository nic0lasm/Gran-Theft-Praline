#pragma once

#include "GTPWalkLogic.h"

#include <algorithm>
#include <cmath>
#include <vector>

/**
 * The shop windows of the photographed fronts (tools/pedestrians/shop_windows.py): a front is one mesh, its name does
 * not tell a window from a porch. Who looks at such a front goes to the window beside him, or on his way when there is
 * none. Engine-free, tested by tools/pedestrians/shop_windows_test.cpp. Centimetres.
 */
namespace GTPShopWindows
{
struct FWindow
{
	/** The middle of the glass, on the ground, and the way it looks (length 1). */
	GTPWalk::FPoint At;
	GTPWalk::FPoint Out;
	float Width = 0.f;
};

/** Further along the front than this from the edge of a window, one goes on. */
constexpr float Beside = 150.f;
/** The glass is behind the face of the front, and the picture is hung before the wall: no more than this between them. */
constexpr float Deep = 90.f;

/**
 * The window beside the place Hit of a front that looks to Out: the point of the glass he turns to and the spot Gap
 * before it. The spot stays within the width of the window, as near as may be to where he was.
 */
inline bool Find(const std::vector<FWindow>& Windows, const GTPWalk::FPoint& Hit, const GTPWalk::FPoint& Out, float Gap, GTPWalk::FPoint& OutSpot, GTPWalk::FPoint& OutFaces)
{
	float Nearest = Beside;
	bool bFound = false;
	for (const FWindow& W : Windows)
	{
		const float DX = Hit.X - W.At.X;
		const float DY = Hit.Y - W.At.Y;
		if (std::fabs(DX) > 1000.f || std::fabs(DY) > 1000.f || W.Out.X * Out.X + W.Out.Y * Out.Y < 0.9f || std::fabs(DX * W.Out.X + DY * W.Out.Y) > Deep)
		{
			continue;
		}
		const float Along = -DX * W.Out.Y + DY * W.Out.X;
		const float Off = std::fabs(Along) - W.Width * 0.5f;
		if (Off >= Nearest)
		{
			continue;
		}
		Nearest = std::max(Off, 0.f);
		bFound = true;
		const float Most = std::max(W.Width * 0.5f - 35.f, 0.f);
		const float To = std::min(std::max(Along, -Most), Most);
		OutFaces = GTPWalk::FPoint{W.At.X - W.Out.Y * To, W.At.Y + W.Out.X * To};
		OutSpot = GTPWalk::FPoint{OutFaces.X + W.Out.X * Gap, OutFaces.Y + W.Out.Y * Gap};
		if (Off <= 0.f)
		{
			break;
		}
	}
	return bFound;
}
} // namespace GTPShopWindows
