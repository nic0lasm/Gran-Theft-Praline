#pragma once

#include <algorithm>
#include <cmath>

/**
 * Where a passer-by turns his head (docs/gameplay/pedestrians-mass.md): at the player who runs up to him or stops before
 * him, and now and then to one side as anybody does in a street. On the film of 24/12 he looked straight ahead whatever
 * happened, even when the player ran past at less than a metre. Engine-free, tested by tools/pedestrians/gaze_test.cpp.
 */
namespace GTPGaze
{
struct FSettings
{
	/** A head goes no further round than this (degrees); past Behind he does not see. */
	float Most = 65.f;
	float Behind = 105.f;
	/** The player is looked at from here when he runs, and from there when he walks or stands (cm). */
	float RunSeen = 700.f;
	float NearSeen = 220.f;
	float RunSpeed = 250.f;
	/** Once seen he is looked at for this long at least, then for a while no more unless he runs. */
	float LookSeconds = 1.4f;
	float LongestLook = 5.f;
	float Rest = 6.f;
	/** How far he looks aside by himself, standing and walking. */
	float AsideStanding = 45.f;
	float AsideWalking = 18.f;
	/** How fast the head follows (part of the way a second) and how fast it may turn (degrees a second). */
	float Follow = 6.f;
	float Fastest = 220.f;
};

/** What a person sees of the player: how far, on which side of where his body faces (degrees), and how fast he goes. */
struct FSeen
{
	bool bPlayer = false;
	float Away = 1.e6f;
	float Side = 0.f;
	float Speed = 0.f;
};

struct FGaze
{
	/** Where the head is turned (degrees, + = to his right) and where it goes. */
	float Yaw = 0.f;
	float Want = 0.f;
	float Aside = 0.f;
	float NextAside = 0.f;
	float Looked = 0.f;
	float LookLeft = 0.f;
	float RestLeft = 0.f;
	bool bLooks = false;
	/** Among people who talk: where he looks, when not at the player (GTPTalkLife::Looks). */
	bool bTalks = false;
	float TalkSide = 0.f;
};

/** One frame. Draw: a number drawn between 0 and 1. True when he begins to look at the player. */
inline bool Step(FGaze& G, const FSeen& Seen, bool bWalks, bool bBusy, float Draw, float Dt, const FSettings& S)
{
	const bool bRuns = Seen.Speed > S.RunSpeed;
	const bool bSees = Seen.bPlayer && !bBusy && std::fabs(Seen.Side) < S.Behind && Seen.Away < (bRuns ? S.RunSeen : S.NearSeen);
	const bool bWas = G.bLooks;
	G.RestLeft = std::max(0.f, G.RestLeft - Dt);
	if (bSees && (bRuns || G.RestLeft <= 0.f))
	{
		G.LookLeft = S.LookSeconds;
	}
	G.LookLeft = std::max(0.f, G.LookLeft - Dt);
	G.bLooks = !bBusy && Seen.bPlayer && G.LookLeft > 0.f && std::fabs(Seen.Side) < S.Behind + 15.f;
	G.Looked = G.bLooks ? G.Looked + Dt : 0.f;
	if (G.bLooks && !bRuns && G.Looked > S.LongestLook)
	{
		// He has seen enough of somebody who stands there.
		G.bLooks = false;
		G.LookLeft = 0.f;
		G.RestLeft = S.Rest;
	}
	G.NextAside -= Dt;
	if (G.NextAside <= 0.f)
	{
		// One time in three straight ahead.
		const float Part = Draw < 0.33f ? 0.f : (Draw - 0.665f) / 0.335f;
		G.Aside = Part;
		G.NextAside = 1.5f + 4.f * std::fabs(std::sin(Draw * 91.7f));
	}
	float Want = bBusy ? 0.f : G.Aside * (bWalks ? S.AsideWalking : S.AsideStanding);
	if (G.bTalks && !bBusy)
	{
		Want = std::max(-S.Most, std::min(G.TalkSide, S.Most));
	}
	if (G.bLooks)
	{
		Want = std::max(-S.Most, std::min(Seen.Side, S.Most));
	}
	G.Want = Want;
	const float Most = S.Fastest * Dt;
	const float Turn = (Want - G.Yaw) * (1.f - std::exp(-S.Follow * Dt));
	G.Yaw += std::max(-Most, std::min(Turn, Most));
	return G.bLooks && !bWas;
}
} // namespace GTPGaze
