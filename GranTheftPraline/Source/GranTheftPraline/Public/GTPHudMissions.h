#pragma once

#include "CoreMinimal.h"

class UCanvas;
class APlayerController;
struct FKey;

/**
 * Missions on the interface (ADR-0014; the mission systems are in GTPMissionSubsystem.h).
 * Draws only what the mission subsystem exposes, holds no mission logic:
 *  - start markers on the mini-map and the full map (yellow when available, grey when not),
 *    refreshed twice a second; the current waypoint (light blue), and the GPS route to it;
 *  - the current objective at the top centre, with the time left when it counts, and in the street a diamond over
 *    the place to go, with the metres left; Backspace or D-pad left, twice, gives up;
 *  - a yellow diamond over the starts within 90 m, and on one: "Commencer : <title>", what it is about and the key,
 *    at the bottom centre; E / D-pad right starts;
 *  - what is said in a mission of the story (GTPStory.h), at the bottom centre; Enter, or A in a talk, passes to the next line;
 *  - the result card: success with the reward, or failure with the reason and
 *    Retry / Give up (Enter or A / Backspace or B). It goes by itself when no key answers it.
 * Compiles to nothing when GTPMissionSubsystem.h is absent, and does nothing with -Missions=0.
 */
namespace GTPHudMissions
{
	/** Once per HUD frame, before the maps draw: refreshes markers, waypoint and GPS. */
	void Update(const UWorld* World, const APlayerController* Controller);

	void Draw(UCanvas* Canvas, const APlayerController* Controller, float Scale);

	/** The picture is dark while the police lose him (hide_text): nothing else is to be drawn over it. */
	bool HidesAll(const UWorld* World);

	/** An activity was lost by the player's death: its result card says so itself. */
	bool TellsDeath(const UWorld* World);

	/** Key pressed: true when the missions took it (start, retry, give up, continue). */
	bool HandleKey(APlayerController* Controller, const FKey& Key);
}
