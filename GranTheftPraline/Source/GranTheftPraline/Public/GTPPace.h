#pragma once

#include "CoreMinimal.h"

/**
 * Two settings that keep a slow frame from getting slower still (docs/performance/driving-pace.md).
 *
 * - One physics step for a frame of up to 22 ms. It was 16.7 ms: a frame a little late, at 58 a second, had its physics
 *   worked out twice, and was later still. Under 45 frames a second there are two steps, as before. -PhysicsStep=16.667.
 * - While the player has the game in front, Windows serves it before the programs at work behind it. Another window in
 *   front: like any other program again. Nothing is changed in those programs. -GamePriority=0.
 */
namespace GTPPace
{
	/** Once, when the game starts. */
	GRANTHEFTPRALINE_API void Start();

	/** When it ends. */
	GRANTHEFTPRALINE_API void Stop();
}
