#pragma once

#include "CoreMinimal.h"
#include "ProfilingDebugging/CsvProfiler.h"

/**
 * What the game's own code costs at each frame, by part: columns GTP/... of the engine's CSV profile (csvprofile start),
 * in milliseconds. Before it the profile said "TickActors 3 ms" and no more. Nothing is timed without a profile.
 */
CSV_DECLARE_CATEGORY_MODULE_EXTERN(GRANTHEFTPRALINE_API, GTP);

/** Times what is left of the block on the thread it runs on: GTP_COST(FarTraffic); */
#define GTP_COST(Part) CSV_SCOPED_TIMING_STAT(GTP, Part)
