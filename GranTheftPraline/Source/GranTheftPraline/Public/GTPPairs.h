#pragma once

#include "GTPTalkLife.h"
#include "GTPWalkLogic.h"

#include <algorithm>
#include <cmath>
#include <functional>

/**
 * Some walk with somebody (docs/gameplay/pedestrians-mass.md). On every film of the crowd each walks alone; in a street one
 * in four at least is with somebody. One of the two goes where he goes, as before; the other walks beside him, at his pace,
 * behind him where there is no room for two, and they talk now and then. When something happens to one of them each is on his
 * own again. Engine-free, tested by tools/pedestrians/pairs_test.cpp. Units: centimetres, seconds, degrees; x and y of the
 * ground (Unreal: y is to the right of x).
 */
namespace GTPPairs
{
struct FSettings
{
	/** From one to the other, side by side and one behind the other. */
	float Beside = 76.f;
	float Behind = 105.f;
	/** How fast the other goes round him from one side to behind him (degrees a second), and how fast the two turn together. */
	float Round = 95.f;
	float Turn = 80.f;
	/** He makes good what he is off by in about this part of it a second, never faster than this much over the pace. */
	float Catches = 2.6f;
	float Faster = 75.f;
	/** Behind for want of room, for this long at least. */
	float Stays = 1.5f;
	float Touch = 62.f;
	/** Nobody walks nearer to a thing than this, nor sets off beside him with a thing so far ahead. */
	float Clear = 32.f;
	float Ahead = 130.f;
	/** Further than this from each other they are no more together; nearer than this on the same way they join again. */
	float Lost = 450.f;
	float Near = 300.f;
};

/** Of eight people one walks with the next: the number of their pair, -1 for who walks alone. */
inline int PairOf(int Person) { return Person % 8 < 2 ? Person / 8 : -1; }
inline bool LeadsPair(int Person) { return Person % 8 == 0; }

/** Told by the one who leads at the end of his frame. */
struct FLead
{
	GTPWalk::FWalker Walker;
	GTPWalk::FPoint At;
	/** The way he is turned, and how fast he goes. */
	float Yaw = 0.f;
	float Speed = 0.f;
	/** Nothing keeps him from walking with somebody. */
	bool bFree = false;
	double When = -1.0;
	/** Told by the other one: the part of his pace he is held to by people in his way. */
	float Among = 1.f;
	/** And where he was when he was last with him. */
	GTPWalk::FPoint Other;
	double With = -1.0;
};

/** Of the other one. */
struct FPair
{
	int Index = -1;
	bool bLeads = false;
	bool bTogether = false;
	/** Where he is round the one who leads: 90 to his right, 180 behind him, 270 to his left. */
	float Angle = 90.f;
	/** The way the two go, which turns slower than one does. */
	float Heading = 0.f;
	float BehindLeft = 0.f;
	double NextTry = 0.0;
};

struct FMoved
{
	GTPWalk::FPoint At;
	GTPWalk::FPoint Way;
	float Speed = 0.f;
};

/** Nothing has happened to him: he may walk with somebody. Waiting at a crossing he does. */
inline bool IsFree(const GTPWalk::FWalker& W)
{
	const bool bLooksAt = W.Pause > 0.f && (W.PauseKind == GTPWalk::EPause::Gawk || W.PauseKind == GTPWalk::EPause::HandsUp);
	return W.Edge >= 0 && W.FleeTimeLeft <= 0.f && W.Down <= 0.f && W.DodgeTimeLeft <= 0.f && W.DodgeReact < 0.f && !bLooksAt && !W.bOut;
}

inline float Degrees(float Angle)
{
	const float Turns = std::floor((Angle + 180.f) / 360.f);
	return Angle - 360.f * Turns;
}

/** From the one who leads to the other one, at Angle round him, when the two go towards Heading. */
inline GTPWalk::FPoint OffsetAt(float Angle, float Heading, const FSettings& S)
{
	const float A = Angle / 57.29578f;
	const float Side = std::fabs(std::sin(A));
	const float Far = S.Behind + (S.Beside - S.Behind) * Side;
	const float H = Heading / 57.29578f;
	const float Along = std::cos(A) * Far;
	const float Right = std::sin(A) * Far;
	return {std::cos(H) * Along - std::sin(H) * Right, std::sin(H) * Along + std::cos(H) * Right};
}

/** Is something in the way there? (GTPStreetThings::Within, the cars that stand.) */
using FIsTaken = std::function<bool(const GTPWalk::FPoint& Where, float Gap)>;

/** Is there room for the other one on that side of him (90 or 270), here and a step further? bIs: he is there already. */
inline bool HasRoom(const GTPWalk::FGraph& G, const FLead& Lead, float Angle, float Heading, bool bIs, const FIsTaken& IsTaken, const FSettings& S)
{
	if (!G.IsValidEdge(Lead.Walker.Edge))
	{
		return false;
	}
	// Lateral counts to his left; who is there already keeps his place a little longer.
	const float Half = G.Edges[static_cast<std::size_t>(Lead.Walker.Edge)].Width * 0.5f;
	const float His = Lead.Walker.Lateral + (Angle > 180.f ? S.Beside : -S.Beside);
	if (std::fabs(His) > Half + (bIs ? 25.f : 5.f) && std::fabs(His) > std::fabs(Lead.Walker.Lateral))
	{
		return false;
	}
	if (!IsTaken)
	{
		return true;
	}
	const GTPWalk::FPoint Off = OffsetAt(Angle, Heading, S);
	const float H = Heading / 57.29578f;
	const float Gap = S.Clear + (bIs ? 0.f : 10.f);
	for (const float Ahead : {0.f, 0.5f * S.Ahead, S.Ahead})
	{
		if (IsTaken({Lead.At.X + Off.X + std::cos(H) * Ahead, Lead.At.Y + Off.Y + std::sin(H) * Ahead}, Gap))
		{
			return false;
		}
	}
	return true;
}

/** They set off together, the other one on the side there is room on; bAt: he stands at At already and takes the side he is on. */
inline void Join(FPair& P, const GTPWalk::FGraph& G, const FLead& Lead, const GTPWalk::FPoint* At, const FIsTaken& IsTaken, const FSettings& S)
{
	P.bTogether = true;
	P.Heading = Lead.Yaw;
	P.BehindLeft = 0.f;
	if (At)
	{
		const float H = Lead.Yaw / 57.29578f;
		const float DX = At->X - Lead.At.X, DY = At->Y - Lead.At.Y;
		const float Along = DX * std::cos(H) + DY * std::sin(H);
		const float Right = -DX * std::sin(H) + DY * std::cos(H);
		const float Angle = std::atan2(Right, Along) * 57.29578f;
		// Before him he is beside him soon; the other way round the circle goes through nobody.
		P.Angle = Right >= 0.f ? std::max(90.f, Angle) : std::min(270.f, 360.f + Angle);
		return;
	}
	P.Angle = HasRoom(G, Lead, 90.f, P.Heading, false, IsTaken, S) ? 90.f : HasRoom(G, Lead, 270.f, P.Heading, false, IsTaken, S) ? 270.f : 180.f;
}

/**
 * One frame of the other one, who is at At: beside the one who leads, or behind him where there is no room. Late: how long ago
 * the one who leads told where he is (s). False: they have lost each other.
 */
inline bool Step(FPair& P, const GTPWalk::FGraph& G, const FLead& Lead, const GTPWalk::FPoint& At, float Late, float Dt, const FIsTaken& IsTaken, const FSettings& S, FMoved& Out)
{
	P.Heading = Degrees(P.Heading + std::max(-S.Turn * Dt, std::min(S.Turn * Dt, Degrees(Lead.Yaw - P.Heading))));
	// The side he is on, the other one, or behind.
	P.BehindLeft = std::max(0.f, P.BehindLeft - Dt);
	const float Mine = P.Angle <= 180.f ? 90.f : 270.f;
	float Wanted = 180.f;
	if (HasRoom(G, Lead, Mine, P.Heading, std::fabs(P.Angle - Mine) < 20.f, IsTaken, S))
	{
		Wanted = Mine;
	}
	else if (HasRoom(G, Lead, 360.f - Mine, P.Heading, false, IsTaken, S))
	{
		Wanted = 360.f - Mine;
	}
	const bool bBehind = Wanted > 179.f && Wanted < 181.f;
	P.BehindLeft = bBehind ? S.Stays : P.BehindLeft;
	if (!bBehind && P.BehindLeft > 0.f && std::fabs(P.Angle - 180.f) < 5.f)
	{
		Wanted = 180.f;
	}
	// Standing he does not walk round him.
	const float Round = S.Round * std::min(1.f, Lead.Speed / 60.f) * Dt;
	P.Angle += std::max(-Round, std::min(Round, Wanted - P.Angle));

	const float Y = Lead.Yaw / 57.29578f;
	const GTPWalk::FPoint Goes{std::cos(Y), std::sin(Y)};
	const GTPWalk::FPoint Off = OffsetAt(P.Angle, P.Heading, S);
	const float DX = Lead.At.X + Goes.X * Lead.Speed * Late + Off.X - At.X;
	const float DY = Lead.At.Y + Goes.Y * Lead.Speed * Late + Off.Y - At.Y;
	const float Far = std::hypot(DX, DY);
	if (Far > S.Lost)
	{
		P.bTogether = false;
		return false;
	}
	float VX = Goes.X * Lead.Speed;
	float VY = Goes.Y * Lead.Speed;
	// He does not shuffle for a few centimetres when they stand.
	if (Lead.Speed > 10.f || Far > 22.f)
	{
		VX += DX * S.Catches;
		VY += DY * S.Catches;
	}
	// The other one turns short before him: he makes room.
	const float FromX = At.X - Lead.At.X, FromY = At.Y - Lead.At.Y;
	const float Apart = std::hypot(FromX, FromY);
	if (Apart < S.Touch && Apart > 1.f)
	{
		VX += FromX / Apart * (S.Touch - Apart) * 6.f;
		VY += FromY / Apart * (S.Touch - Apart) * 6.f;
	}
	const float Most = Lead.Speed + S.Faster;
	const float Speed = std::hypot(VX, VY);
	const float Part = Speed > Most ? Most / Speed : 1.f;
	Out.Speed = Speed * Part;
	Out.At = {At.X + VX * Part * Dt, At.Y + VY * Part * Dt};
	Out.Way = Out.Speed > 35.f ? GTPWalk::FPoint{VX / Speed, VY / Speed} : Goes;
	return true;
}

/**
 * Puts the walker of the other one level with the one who leads, on the same walkway: what makes him choose his way, wait
 * and turn is the other's to do. What happens to him alone (a car, a fright) stays his.
 */
inline void Level(const GTPWalk::FGraph& G, GTPWalk::FWalker& W, const FPair& P, const FLead& Lead, const FSettings& S)
{
	const GTPWalk::FWalker& L = Lead.Walker;
	if (!G.IsValidEdge(L.Edge))
	{
		return;
	}
	const GTPWalk::FEdge& E = G.Edges[static_cast<std::size_t>(L.Edge)];
	const float A = P.Angle / 57.29578f;
	W.Edge = L.Edge;
	W.bForward = L.bForward;
	W.S = std::max(0.f, std::min(E.Length, L.S + std::cos(A) * S.Behind - 6.f));
	const float Half = E.Width * 0.5f;
	W.Lateral = W.LateralTarget = std::max(-Half, std::min(Half, L.Lateral - std::sin(A) * S.Beside));
	W.Lane = Half > 1.f ? W.Lateral / Half : 0.f;
	W.SpeedScale = L.SpeedScale;
	W.Goal = L.Goal;
	W.Pace = L.Pace;
	W.Unfade = L.Unfade;
	W.InSide = L.InSide;
	W.OutSide = L.OutSide;
	W.InKeep = L.InKeep;
	W.OutKeep = L.OutKeep;
	W.Stretch = L.Stretch;
	W.bOnRoad = L.bOnRoad;
	W.Ahead = W.AheadNode = -1;
	W.WaitSlot = W.WaitEnd = -1;
	W.WaitHold = L.WaitHold;
	W.CrossingWait = 0.f;
	W.PauseAhead = GTPWalk::EPause::None;
	W.Pause = 0.f;
	W.PauseKind = GTPWalk::EPause::None;
	W.Yield = 1.f;
	W.Given = 0.f;
	W.BlockedTime = W.HeldTime = W.AtCarTime = 0.f;
}

/** Do they talk just now? Two times in three, for a quarter of a minute or so. */
inline bool Talk(int Pair, double Now)
{
	const double Long = 14.0 + static_cast<double>(Pair % 5);
	const int Block = static_cast<int>(std::fmod(std::floor(std::max(0.0, Now) / Long), 100000.0));
	return GTPTalkLife::Lot(Block + 17 * Pair, 0.37f) < 0.66f;
}

/** Which of the two has the word: 0 the one who leads, 1 the other; -1 nobody. */
inline int WhoSpeaks(int Pair, double Now) { return Talk(Pair, Now) ? GTPTalkLife::WhoSpeaks(2, Pair + 40, Now) : -1; }

/**
 * Where he looks as they talk (degrees, + to his right): at the other one for a second or two, then where he goes again. To: where
 * the other one is.
 */
inline float Looks(double Now, float Own, bool bSpeaks, float To)
{
	const double T = std::max(0.0, Now) + 61.0 * static_cast<double>(Own);
	const int Beat = static_cast<int>(std::fmod(std::floor(T / 1.5), 1000000.0));
	// One look in two or three, never two looks away from where he walks without a look back.
	const bool bLooks = Beat % 2 == 0 && GTPTalkLife::Lot(Beat, Own) < (bSpeaks ? 0.75f : 0.9f);
	return bLooks ? std::max(-52.f, std::min(52.f, To * 0.7f)) : 0.f;
}
} // namespace GTPPairs
