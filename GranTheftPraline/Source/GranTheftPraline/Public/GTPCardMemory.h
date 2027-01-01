#pragma once

#include "CoreMinimal.h"

/**
 * The textures give way when the graphics card is nearly full (docs/performance/card-memory.md; rules in GTPCardRoom.h).
 *
 * Twice a second: what Windows allows the game of the card's memory, and what it uses. Less than 600 MB free, and the
 * textures kept in case they serve again are given back in steps (r.Streaming.PoolSize); plenty of room for a while, and
 * they are allowed more again. Other programs take their share too: what Windows allows goes down with them.
 *
 * -CardRoom=0: as before. -CardRoom=MB: another room kept free. -CardAllowed=MB: as if Windows allowed this much at
 * most, to try it without filling the card.
 */
namespace GTPCardMemory
{
	/** Once, when the game starts. */
	GRANTHEFTPRALINE_API void Start();

	/** When it ends. */
	GRANTHEFTPRALINE_API void Stop();
}
