#pragma once

// What people do in a street besides walking through it, written without engine types so it can be tested outside
// Unreal (tools/pedestrians/errand_test.cpp). Units: centimetres and seconds; x and y of the ground.
//
// On the films of 24/12 everybody walks, empty-handed, at the same pace: nobody is there for anything. Here some stop
// before a window, some read a phone by the side of the way, some meet and talk. Who does leaves his line, walks to his
// spot (his place on the graph waits for him), stays, and comes back to it. And each has his ways: a phone, a bag, a
// hand in his pocket as he walks.

#include "GTPArms.h"
#include "GTPCarry.h"
#include "GTPSeat.h"
#include "GTPStreetThings.h"
#include "GTPWalkLogic.h"

#include <algorithm>
#include <cmath>
#include <cstddef>
#include <functional>
#include <vector>

namespace GTPErrand
{
enum class EKind : int
{
	None = 0,
	Window = 1, // looks at a shop window
	Phone = 2,  // stands by the side with his phone
	Talk = 3,   // stands with others and talks
	Bench = 4   // sits on a bench (GTPSeat.h)
};

enum class EPhase : int
{
	Going = 0,
	There = 1
};

struct FSettings
{
	/** Of those who are put in the street out of sight, the part who are at something already. */
	float PutWindow = 0.13f;
	float PutPhone = 0.09f;
	float PutTalk = 0.13f; // each brings one or two others
	float PutBench = 0.16f; // where there is one with room
	/** Of those who walk, how often one stops at a window, for his phone, or to talk with somebody near (a second). */
	float StopWindow = 0.02f;
	float StopPhone = 0.007f;
	float StopTalk = 0.0075f;
	/** The same for who has a free bench within BenchNear before him. */
	float StopBench = 0.02f;
	float BenchNear = 900.f;
	/** Who is near enough to come over and talk, and, out of sight, to be put there. */
	float MeetNear = 700.f;
	float PutNear = 4000.f;
	/** A walkway narrower than this is no place to stand and talk. */
	float TalkWidth = 220.f;
	float WindowMin = 6.f;
	float WindowMax = 22.f;
	float PhoneMin = 10.f;
	float PhoneMax = 40.f;
	float TalkMin = 25.f;
	float TalkMax = 90.f;
	float BenchMin = 25.f;
	float BenchMax = 100.f;
	/** From the middle of a group to each of those in it, for two; a little more for three. */
	float TalkRadius = 47.f;
	/** From a window to who looks at it. */
	float WindowGap = 85.f;
	/** No window further off the walkway than this. */
	float WindowOff = 220.f;
	/** A spot is never further than this from the line he leaves. */
	float Furthest = 700.f;
	/** Nothing else to do for so long after an errand. */
	float Rest = 25.f;
};

/** What a person is at. */
struct FErrand
{
	EKind Kind = EKind::None;
	EPhase Phase = EPhase::Going;
	/** Where he stands for it and what he turns to there. */
	GTPWalk::FPoint Spot;
	GTPWalk::FPoint Faces;
	float Left = 0.f;
	/** How long he has been on his way there: a way that is not free is given up. */
	float Gone = 0.f;
	/** Of those who talk: their group and their place in it. */
	int Group = -1;
	int Seat = 0;
	/** Of who sits: how far his hips go back from where he stands, and the height of the seat. */
	float SeatBack = 0.f;
	float SeatHeight = 0.f;
	float RestLeft = 0.f;

	bool IsOn() const { return Kind != EKind::None; }
};

struct FMoved
{
	GTPWalk::FPoint Way;
	float Speed = 0.f;
};

/** Leaves it: he goes back to his line as he walks on (GTPStreetThings::Step brings Aside back). */
inline void End(FErrand& E, const FSettings& S)
{
	E.Phase = EPhase::Going;
	E.Kind = EKind::None;
	E.Group = -1;
	E.RestLeft = S.Rest;
}

/**
 * Sends him to a spot. Place: his place on the graph. False when it is too far. bAtOnce: he is put there, nobody sees it.
 */
inline bool Begin(FErrand& E, EKind Kind, const GTPWalk::FPoint& Place, const GTPWalk::FPoint& Spot, const GTPWalk::FPoint& Faces, float Seconds, bool bAtOnce,
	GTPStreetThings::FAside& Aside, const FSettings& S)
{
	if (GTPWalk::Distance(Place, Spot) > S.Furthest)
	{
		return false;
	}
	E.Kind = Kind;
	E.Phase = bAtOnce ? EPhase::There : EPhase::Going;
	E.Spot = Spot;
	E.Faces = Faces;
	E.Left = Seconds;
	E.Gone = 0.f;
	if (bAtOnce)
	{
		Aside.X = Aside.ToX = Spot.X - Place.X;
		Aside.Y = Aside.ToY = Spot.Y - Place.Y;
		Aside.bFresh = false;
	}
	return true;
}

/** One frame of somebody at an errand; Walk: his pace (cm/s). His place on the graph stays where it is. */
inline FMoved Step(FErrand& E, GTPStreetThings::FAside& Aside, const GTPWalk::FPoint& Place, float Walk, float Dt, const FSettings& S)
{
	FMoved Out;
	const float X = E.Spot.X - Place.X;
	const float Y = E.Spot.Y - Place.Y;
	const float DX = X - Aside.X;
	const float DY = Y - Aside.Y;
	const float Far = std::hypot(DX, DY);
	if (E.Phase == EPhase::Going)
	{
		E.Gone += Dt;
		// Slower over the last step: he stops, he is not stopped.
		const float Pace = Walk * std::min(std::min(1.f, 0.35f + Far / 90.f), std::min(1.f, 0.4f + E.Gone / 0.6f));
		const float Step = std::min(Far, Pace * Dt);
		if (Far > 0.01f)
		{
			Out.Way = {DX / Far, DY / Far};
			Aside.X += Out.Way.X * Step;
			Aside.Y += Out.Way.Y * Step;
			Out.Speed = Pace;
		}
		if (Far - Step < 1.f)
		{
			E.Phase = EPhase::There;
		}
		else if (E.Gone > 2.f * S.Furthest / std::max(Walk, 30.f))
		{
			End(E, S);
		}
	}
	if (E.Phase == EPhase::There)
	{
		E.Left -= Dt;
		const float FX = E.Faces.X - E.Spot.X;
		const float FY = E.Faces.Y - E.Spot.Y;
		const float Long = std::hypot(FX, FY);
		Out.Way = Long > 1.f ? GTPWalk::FPoint{FX / Long, FY / Long} : Out.Way;
		Out.Speed = 0.f;
		if (E.Left <= 0.f)
		{
			End(E, S);
		}
	}
	Aside.ToX = Aside.X;
	Aside.ToY = Aside.Y;
	Aside.bFresh = false;
	Aside.bNoWay = false;
	return Out;
}

/** People who talk: where the group stands, how many are in it, and until when. */
struct FGroup
{
	GTPWalk::FPoint Middle;
	float Turn = 0.f;
	/** 0: nobody's, free for another group. */
	int Size = 0;
	/** Clock of the crowd (s). */
	double Since = 0.0;
	double Until = 0.0;
	/** How many of them stand there, and how many are left (told by the caller). */
	int There = 0;
	int Left = 0;
};

/** It is over: they have talked enough, the others have gone, or nobody has come. */
inline bool IsOver(const FGroup& G, double Now)
{
	return G.Size > 0 && (Now > G.Until || (Now > G.Since + 0.5 && G.Left < 2) || (Now > G.Since + 15.0 && G.There < 2));
}

/** The spot of the Index-th of a group. */
inline GTPWalk::FPoint SpotIn(const FGroup& G, int Index, const FSettings& S)
{
	const float Radius = S.TalkRadius * (G.Size > 2 ? 1.f + 0.17f * static_cast<float>(G.Size - 2) : 1.f);
	const float Angle = G.Turn + 6.2831853f * static_cast<float>(Index) / static_cast<float>(std::max(G.Size, 1));
	return {G.Middle.X + Radius * std::cos(Angle), G.Middle.Y + Radius * std::sin(Angle)};
}

/** Who has the word in a group now: each for a few seconds, never the same twice in a row for two. */
inline int WhoSpeaks(int Joined, int Group, double Now)
{
	if (Joined < 2)
	{
		return -1;
	}
	const int Turn = static_cast<int>(std::floor(Now / 4.3 + 0.37 * Group));
	return ((Turn % Joined) + Joined) % Joined;
}

/** What a person has with him and does with his hands as he walks; Own: a number between 0 and 1 that is his. */
struct FWays
{
	GTPArms::EGesture Walking = GTPArms::EGesture::None;
	bool bBag = false;
	/** On his back (GTPCarry::LoadOf; shown when the bags are on). */
	bool bPack = false;
};

inline FWays WaysOf(float Own)
{
	// Out of a hundred who walk 24 carry a bag. And 10 read their phone, 6 call, 18 have a hand or both in their pockets.
	FWays W;
	W.bBag = Own * 100.f < GTPCarry::InHand;
	W.bPack = !W.bBag && Own * 100.f < GTPCarry::InHand + GTPCarry::OnBack;
	const float P = 100.f * (Own * 41.f - std::floor(Own * 41.f));
	W.Walking = P < 10.f ? GTPArms::EGesture::ReadPhone
		: P < 16.f ? GTPArms::EGesture::Call
		: P < 25.f ? GTPArms::EGesture::Pocket
		: P < 34.f && !W.bBag ? GTPArms::EGesture::Pockets
							  : GTPArms::EGesture::None;
	return W;
}

/** His pace, a part of the common one: who reads his phone or carries something is slower. */
inline float PaceOf(const FWays& W)
{
	return (W.Walking == GTPArms::EGesture::ReadPhone ? 0.8f : 1.f) * (W.bBag ? 0.94f : 1.f);
}

/** What he does with his hands at his errand, once he is there. */
inline GTPArms::EGesture GestureAt(EKind Kind, float Own)
{
	const float P = Own * 23.f - std::floor(Own * 23.f);
	switch (Kind)
	{
	case EKind::Window:
		return P < 0.3f ? GTPArms::EGesture::Pocket : P < 0.45f ? GTPArms::EGesture::Pockets : GTPArms::EGesture::None;
	case EKind::Phone:
		return P < 0.62f ? GTPArms::EGesture::ReadPhone : GTPArms::EGesture::Call;
	case EKind::Talk:
		return GTPArms::EGesture::Talk;
	case EKind::Bench:
		// The others have their hands on their knees.
		return P < 0.42f ? GTPArms::EGesture::ReadPhone : P < 0.52f ? GTPArms::EGesture::Call : GTPArms::EGesture::None;
	default:
		return GTPArms::EGesture::None;
	}
}

/** Somebody with a bag in his left hand does with the other one what can be done with one. */
inline GTPArms::EGesture OneHanded(GTPArms::EGesture Gesture)
{
	return Gesture == GTPArms::EGesture::Crossed ? GTPArms::EGesture::None
		: GTPArms::IsRest(Gesture) || Gesture == GTPArms::EGesture::Pockets ? GTPArms::EGesture::Pocket
																			 : Gesture;
}

/** Somebody with a backpack: no hands behind his back; walking with nothing to do, two in five hold a strap. */
inline GTPArms::EGesture WithPack(GTPArms::EGesture Gesture, float Own, bool bWalks)
{
	return Gesture == GTPArms::EGesture::Behind ? GTPArms::EGesture::Pocket
		: Gesture == GTPArms::EGesture::None && bWalks && GTPCarry::Part(Own, 43.f) < 0.4f ? GTPArms::EGesture::Strap
																						   : Gesture;
}

constexpr int WaysToWait = 7;

/**
 * What somebody who waits at a crossing does with his hands, when he had nothing to do with them on his way. By his
 * place in the group (FWalker::WaitSlot, up to four side by side) and not by lot: nobody has the way of who stands
 * beside, before or behind him.
 */
inline GTPArms::EGesture WaitsWith(int End, int Slot, bool bBag)
{
	constexpr GTPArms::EGesture Ways[WaysToWait] = {GTPArms::EGesture::Crossed, GTPArms::EGesture::None, GTPArms::EGesture::Pockets, GTPArms::EGesture::Clasped,
		GTPArms::EGesture::ReadPhone, GTPArms::EGesture::Behind, GTPArms::EGesture::Pocket};
	const GTPArms::EGesture Way = Ways[static_cast<std::size_t>((std::max(0, End) + std::max(0, Slot)) % WaysToWait)];
	return bBag ? OneHanded(Way) : Way;
}

/** The same before a window, and of those who listen: who had his arms along his body there has them otherwise, half of the time. */
inline GTPArms::EGesture StandsWith(EKind Kind, float Own, bool bBag)
{
	const float P = Own * 31.f - std::floor(Own * 31.f);
	const GTPArms::EGesture Way = Kind == EKind::Window ? (P < 0.3f ? GTPArms::EGesture::Behind : P < 0.5f ? GTPArms::EGesture::Crossed : GTPArms::EGesture::None)
		: Kind == EKind::Talk ? (P < 0.35f ? GTPArms::EGesture::Crossed : P < 0.5f ? GTPArms::EGesture::Clasped : GTPArms::EGesture::None)
							  : GTPArms::EGesture::None;
	return bBag ? OneHanded(Way) : Way;
}

/** Nobody stops here: a crossing, or too near the end of the walkway, where the others turn and wait. */
inline bool MayStopAt(const GTPWalk::FGraph& G, const GTPWalk::FWalker& W, float Ends = 400.f)
{
	return G.IsValidEdge(W.Edge) && G.Edges[static_cast<std::size_t>(W.Edge)].Kind != GTPWalk::EKind::Crossing && W.S > Ends
		&& W.S < G.Edges[static_cast<std::size_t>(W.Edge)].Length - Ends;
}

/** He walks and nothing else is on: he is free for an errand. */
inline bool IsFree(const GTPWalk::FWalker& W, const FErrand& E)
{
	return !E.IsOn() && W.Pause <= 0.f && W.PauseAhead == GTPWalk::EPause::None && W.FleeTimeLeft <= 0.f && W.DodgeTimeLeft <= 0.f && W.DodgeReact < 0.f
		&& W.Down <= 0.f && W.WaitSlot < 0 && W.Ahead < 0 && W.HeldTime <= 0.f && W.CrossingWait <= 0.f;
}

/** Something happens to him that comes before any errand. */
inline bool MustLeave(const GTPWalk::FWalker& W)
{
	return W.FleeTimeLeft > 0.f || W.DodgeTimeLeft > 0.f || W.DodgeReact >= 0.f || W.Down > 0.f || W.Pause > 0.f;
}

/**
 * Puts his place on the graph level with where he stands, on walkway Edge, without moving him: he comes back to his
 * line straight across from there. The nearest place of the walkway, never one of its ends.
 */
inline void Anchor(const GTPWalk::FGraph& G, GTPWalk::FWalker& W, int Edge, const GTPWalk::FPoint& Stands, GTPStreetThings::FAside& Aside)
{
	if (!G.IsValidEdge(Edge))
	{
		return;
	}
	const GTPWalk::FEdge& E = G.Edges[static_cast<std::size_t>(Edge)];
	float Best = 1.e12f;
	float Along = 0.f;
	for (std::size_t I = 1; I < E.Points.size(); ++I)
	{
		const GTPWalk::FPoint& A = E.Points[I - 1];
		const float VX = E.Points[I].X - A.X;
		const float VY = E.Points[I].Y - A.Y;
		const float Long2 = std::max(VX * VX + VY * VY, 1.f);
		const float T = std::min(1.f, std::max(0.f, ((Stands.X - A.X) * VX + (Stands.Y - A.Y) * VY) / Long2));
		const float Far = std::hypot(A.X + VX * T - Stands.X, A.Y + VY * T - Stands.Y);
		if (Far < Best)
		{
			Best = Far;
			Along = E.Cumulative[I - 1] + (E.Cumulative[I] - E.Cumulative[I - 1]) * T;
		}
	}
	if (W.Edge != Edge)
	{
		W.Edge = Edge;
		W.Ahead = -1;
		W.AheadNode = -1;
		W.WaitSlot = -1;
		W.WaitHold = 0.f;
		W.InKeep = 0.f;
		W.OutKeep = 0.f;
		W.CrossingWait = 0.f;
		W.bOnRoad = false;
		const float Half = E.Width * 0.5f;
		W.Lateral = W.LateralTarget = std::max(-Half, std::min(Half, W.Lateral));
	}
	W.S = std::min(std::max(W.bForward ? Along : E.Length - Along, 1.f), std::max(E.Length - 1.f, 1.f));
	W.Pace = 0.f;
	GTPWalk::FPoint Place, Way;
	GTPWalk::Locate(G, W, Place, Way);
	Aside.X = Aside.ToX = Stands.X - Place.X;
	Aside.Y = Aside.ToY = Stands.Y - Place.Y;
	Aside.bFresh = false;
}

/** The point of his walkway Ahead of him and Left of its middle line (- = to his right). */
inline GTPWalk::FPoint PointBy(const GTPWalk::FGraph& G, const GTPWalk::FWalker& W, float Ahead, float Left, GTPWalk::FPoint& OutWay)
{
	const GTPWalk::FEdge& E = G.Edges[static_cast<std::size_t>(W.Edge)];
	const float S = std::min(std::max(W.S + Ahead, 1.f), std::max(E.Length - 1.f, 1.f));
	GTPWalk::FPoint Middle, Way;
	GTPWalk::SampleEdge(E, W.bForward ? S : E.Length - S, Middle, Way);
	OutWay = W.bForward ? Way : GTPWalk::FPoint{-Way.X, -Way.Y};
	return {Middle.X + OutWay.Y * Left, Middle.Y - OutWay.X * Left};
}

/**
 * Is there room to stand there, with a way left between him and the things for the others, and nothing in the way from
 * where he is? Those who stand already count among the things.
 */
inline bool IsRoom(const std::vector<GTPStreetThings::FThing>& Things, const GTPWalk::FPoint& From, const GTPWalk::FPoint& Spot, bool bWalksThere, float Gap = 90.f)
{
	const float DX = Spot.X - From.X;
	const float DY = Spot.Y - From.Y;
	const float Far = std::hypot(DX, DY);
	return std::none_of(Things.begin(), Things.end(), [&](const GTPStreetThings::FThing& T)
	{
		return GTPStreetThings::Within(T, Spot.X, Spot.Y, Gap)
			|| (bWalksThere && Far > 1.f && !GTPStreetThings::Within(T, From.X, From.Y, 25.f) && GTPStreetThings::Meets(T, From.X, From.Y, DX / Far, DY / Far, Far, 25.f));
	});
}

/** Somebody who stands, for the others to walk round him. */
inline GTPStreetThings::FThing AsThing(const GTPWalk::FPoint& Stands)
{
	GTPStreetThings::FThing T;
	T.X = Stands.X;
	T.Y = Stands.Y;
	T.HalfLength = T.HalfWidth = 22.f;
	return T;
}

/** Somebody of the crowd as the choice of errands sees him. */
struct FSomebody
{
	GTPWalk::FWalker* Walker = nullptr;
	FErrand* Errand = nullptr;
	GTPStreetThings::FAside* Aside = nullptr;
	/** Where he is seen; told back when he is put somewhere at once. */
	GTPWalk::FPoint At;
	/** Just put in the street, or there where nobody looks: he may be at something at once. */
	bool bUnseen = false;
	bool bNew = false;
	bool bPut = false;
	/** He carries something: he does not sit down with it. */
	bool bLoaded = false;
};

struct FTally
{
	int Window = 0;
	int Phone = 0;
	int Talk = 0;
	int Groups = 0;
	int Bench = 0;
	/** Those who wanted to and found no place. */
	int NoPlace = 0;
};

/** Finds a window near a place of the walkway, looking to one side (1 left, -1 right): the spot before it and the point looked at. */
using FFindWindow = std::function<bool(const GTPWalk::FPoint& From, const GTPWalk::FPoint& Way, float Side, GTPWalk::FPoint& OutSpot, GTPWalk::FPoint& OutFaces)>;

/** May somebody be put on this place at once? Not before the eyes of the player. */
using FIsUnseen = std::function<bool(const GTPWalk::FPoint& Where)>;

/** Is this a place to stand at? Not the road (GTPRoadway.h). */
using FMayStand = std::function<bool(const GTPWalk::FPoint& Where)>;

/**
 * Is this place right by the player, by the camera behind him or between the two? Who stops there for a minute hides a third
 * of the picture (gens-place-sud, 1 January). Room: 0, nobody minds.
 */
inline bool IsInPlayersWay(const GTPWalk::FPoint& Where, const GTPWalk::FPoint& Player, const GTPWalk::FPoint& Eye, float Room)
{
	const float DX = Player.X - Eye.X, DY = Player.Y - Eye.Y;
	const float Long = DX * DX + DY * DY;
	const float Part = Long > 1.f ? std::max(0.f, std::min(1.f, ((Where.X - Eye.X) * DX + (Where.Y - Eye.Y) * DY) / Long)) : 0.f;
	return std::hypot(Where.X - Eye.X - DX * Part, Where.Y - Eye.Y - DY * Part) < Room;
}

/** Will he get up in time to go when his errand is over? Before that he sits, once he has turned his back to the bench. */
inline bool Sits(const FErrand& E) { return E.Kind == EKind::Bench && E.Phase == EPhase::There && E.Left > GTPSeat::UpSeconds + 0.1f; }

/**
 * Now and then (Seconds after the last time): who begins an errand, and which groups are over. Things: what stands on
 * the pavement around and who stands there already; those who begin are added.
 */
inline void Decide(const GTPWalk::FGraph& G, std::vector<FSomebody>& People, std::vector<FGroup>& Groups, std::vector<GTPStreetThings::FThing>& Things, double Now, float Seconds,
	GTPWalk::FRng& Rng, const FSettings& S, const FFindWindow& FindWindow, FTally& Tally, const std::vector<GTPSeat::FBench>* Benches = nullptr, const FIsUnseen& IsUnseen = nullptr,
	const FMayStand& MayStand = nullptr)
{
	for (FGroup& Each : Groups)
	{
		Each.There = Each.Left = 0;
	}
	for (FSomebody& P : People)
	{
		FErrand& E = *P.Errand;
		E.RestLeft = std::max(0.f, E.RestLeft - Seconds);
		if (E.Kind == EKind::Talk && E.Group >= 0 && E.Group < static_cast<int>(Groups.size()))
		{
			FGroup& Of = Groups[static_cast<std::size_t>(E.Group)];
			++Of.Left;
			Of.There += E.Phase == EPhase::There ? 1 : 0;
		}
	}
	for (std::size_t Index = 0; Index < Groups.size(); ++Index)
	{
		if (!IsOver(Groups[Index], Now))
		{
			continue;
		}
		Groups[Index].Size = 0;
		for (FSomebody& P : People)
		{
			if (P.Errand->Kind == EKind::Talk && P.Errand->Group == static_cast<int>(Index))
			{
				// They do not all turn away in the same frame.
				P.Errand->Group = -1;
				P.Errand->Left = P.Errand->Phase == EPhase::There ? Rng.Range(0.2f, 1.8f) : 0.f;
				P.Errand->Phase = EPhase::There;
			}
		}
	}
	const auto Sends = [&](FSomebody& P, int Edge, EKind Kind, const GTPWalk::FPoint& Spot, const GTPWalk::FPoint& Faces, float Long, bool bAtOnce)
	{
		if (bAtOnce)
		{
			Anchor(G, *P.Walker, Edge, Spot, *P.Aside);
			P.At = Spot;
			P.bPut = true;
		}
		GTPWalk::FPoint Place, Way;
		GTPWalk::Locate(G, *P.Walker, Place, Way);
		if (!Begin(*P.Errand, Kind, Place, Spot, Faces, Long, bAtOnce, *P.Aside, S))
		{
			return false;
		}
		Things.push_back(AsThing(Spot));
		return true;
	};
	const auto MayAppear = [&IsUnseen, &MayStand](bool bAtOnce, const GTPWalk::FPoint& Spot)
	{
		return (!MayStand || MayStand(Spot)) && (!bAtOnce || !IsUnseen || IsUnseen(Spot));
	};
	for (std::size_t Index = 0; Index < People.size(); ++Index)
	{
		FSomebody& P = People[Index];
		const bool bNew = P.bNew;
		P.bNew = false;
		if (!IsFree(*P.Walker, *P.Errand) || !MayStopAt(G, *P.Walker) || (!bNew && P.Errand->RestLeft > 0.f))
		{
			continue;
		}
		const bool bAtOnce = bNew && P.bUnseen;
		const float Draw = Rng.Next();
		const float Window = bAtOnce ? S.PutWindow : S.StopWindow * Seconds;
		const float Phone = Window + (bAtOnce ? S.PutPhone : S.StopPhone * Seconds);
		const float Talk = Phone + (bAtOnce ? S.PutTalk : S.StopTalk * Seconds);
		const float Bench = Talk + (!Benches || Benches->empty() || P.bLoaded ? 0.f : bAtOnce ? S.PutBench : S.StopBench * Seconds);
		if (Draw >= Bench)
		{
			continue;
		}
		const int Edge = P.Walker->Edge;
		if (Draw >= Talk)
		{
			GTPWalk::FPoint Place, Ahead;
			GTPWalk::Locate(G, *P.Walker, Place, Ahead);
			GTPSeat::FPlace Found;
			// The bench is among the things: its places are nearer to it than others stand.
			const GTPSeat::FMayTake MayTake = [&](const GTPSeat::FPlace& Each)
			{
				return IsRoom(Things, P.At, Each.Spot, !bAtOnce, 24.f) && MayAppear(bAtOnce, Each.Spot);
			};
			const GTPSeat::FMayTake IsFreePlace = [&](const GTPSeat::FPlace& Each)
			{
				return std::none_of(Things.begin(), Things.end(), [&](const GTPStreetThings::FThing& T) { return T.HalfLength < 23.f && GTPStreetThings::Within(T, Each.Spot.X, Each.Spot.Y, 1.f); });
			};
			if (GTPSeat::Find(*Benches, P.At, bAtOnce ? nullptr : &Ahead, Edge, bAtOnce ? S.PutNear : S.BenchNear, Rng, MayTake, IsFreePlace, Found)
				&& Sends(P, Found.Edge, EKind::Bench, Found.Spot, Found.Faces, Rng.Range(S.BenchMin, S.BenchMax), bAtOnce))
			{
				P.Errand->SeatBack = Found.Back;
				P.Errand->SeatHeight = Found.Height;
				++Tally.Bench;
			}
			continue;
		}
		const float Half = G.Edges[static_cast<std::size_t>(Edge)].Width * 0.5f;
		GTPWalk::FPoint Way;
		// The side he walks on, a few steps ahead: he does not turn back for it.
		const float Hand = P.Walker->Lateral < 0.f ? -1.f : 1.f;
		const float Ahead = bAtOnce ? 0.f : Rng.Range(120.f, 260.f);
		if (Draw < Window)
		{
			bool bFound = false;
			for (const float Side : {Hand, -Hand})
			{
				GTPWalk::FPoint Spot, Faces;
				const GTPWalk::FPoint From = PointBy(G, *P.Walker, Ahead, 0.f, Way);
				// Not over the road to the shops of the other side.
				if (FindWindow(From, Way, Side, Spot, Faces) && GTPWalk::Distance(From, Spot) < Half + S.WindowOff && IsRoom(Things, P.At, Spot, !bAtOnce) && MayAppear(bAtOnce, Spot) && Sends(P, Edge, EKind::Window, Spot, Faces, Rng.Range(S.WindowMin, S.WindowMax), bAtOnce))
				{
					bFound = true;
					break;
				}
			}
			++(bFound ? Tally.Window : Tally.NoPlace);
			continue;
		}
		if (Draw < Phone)
		{
			// By the edge of the walkway, his back to it or nearly.
			const float Left = Hand * std::max(Half - 25.f, 0.f);
			const GTPWalk::FPoint Spot = PointBy(G, *P.Walker, Ahead, Left, Way);
			const float Turn = Rng.Range(-0.8f, 0.8f);
			const GTPWalk::FPoint Faces{Spot.X + 200.f * (-Way.Y * Hand + Way.X * Turn), Spot.Y + 200.f * (Way.X * Hand + Way.Y * Turn)};
			const bool bFound = IsRoom(Things, P.At, Spot, !bAtOnce) && MayAppear(bAtOnce, Spot) && Sends(P, Edge, EKind::Phone, Spot, Faces, Rng.Range(S.PhoneMin, S.PhoneMax), bAtOnce);
			++(bFound ? Tally.Phone : Tally.NoPlace);
			continue;
		}
		if (Half * 2.f < S.TalkWidth)
		{
			++Tally.NoPlace;
			continue;
		}
		// One or two others, the nearest who are free.
		std::vector<std::size_t> With;
		const std::size_t Others = Rng.Next() < 0.3f ? 2 : 1;
		while (With.size() < Others)
		{
			float Nearest = bAtOnce ? S.PutNear : S.MeetNear;
			std::size_t Who = People.size();
			for (std::size_t Other = 0; Other < People.size(); ++Other)
			{
				const FSomebody& O = People[Other];
				const float Far = GTPWalk::Distance(O.At, P.At);
				if (Other == Index || Far >= Nearest || std::find(With.begin(), With.end(), Other) != With.end() || !IsFree(*O.Walker, *O.Errand) || !MayStopAt(G, *O.Walker, 100.f)
					|| (bAtOnce ? !O.bUnseen : O.Walker->Edge != Edge || O.Errand->RestLeft > 0.f))
				{
					continue;
				}
				Nearest = Far;
				Who = Other;
			}
			if (Who == People.size())
			{
				break;
			}
			With.push_back(Who);
		}
		if (With.empty())
		{
			++Tally.NoPlace;
			continue;
		}
		FGroup Group;
		Group.Size = static_cast<int>(With.size()) + 1;
		Group.Middle = PointBy(G, *P.Walker, Ahead, Hand * std::max(Half - 80.f, 0.f), Way);
		Group.Turn = Rng.Range(0.f, 6.2831853f);
		Group.Since = Now;
		Group.Until = Now + Rng.Range(S.TalkMin, S.TalkMax);
		bool bRoom = true;
		for (int Seat = 0; Seat < Group.Size && bRoom; ++Seat)
		{
			const FSomebody& Who = Seat == 0 ? P : People[With[static_cast<std::size_t>(Seat - 1)]];
			bRoom = IsRoom(Things, Who.At, SpotIn(Group, Seat, S), !bAtOnce) && MayAppear(bAtOnce, SpotIn(Group, Seat, S));
		}
		if (!bRoom)
		{
			++Tally.NoPlace;
			continue;
		}
		std::size_t Slot = 0;
		while (Slot < Groups.size() && Groups[Slot].Size > 0)
		{
			++Slot;
		}
		if (Slot == Groups.size())
		{
			Groups.emplace_back();
		}
		Groups[Slot] = Group;
		++Tally.Groups;
		for (int Seat = 0; Seat < Group.Size; ++Seat)
		{
			FSomebody& Who = Seat == 0 ? P : People[With[static_cast<std::size_t>(Seat - 1)]];
			// The group says when it is over, long before this.
			if (Sends(Who, Edge, EKind::Talk, SpotIn(Group, Seat, S), Group.Middle, 2.f * S.TalkMax, bAtOnce))
			{
				Who.Errand->Group = static_cast<int>(Slot);
				Who.Errand->Seat = Seat;
				++Tally.Talk;
			}
		}
	}
}

/**
 * One frame of somebody at an errand, who stands on his spot or goes there; his place on the graph is brought level
 * with him once he is there. False: he is at none, or something came before it, and he walks as the others do.
 */
inline bool Walk(const GTPWalk::FGraph& G, GTPWalk::FWalker& W, FErrand& E, GTPStreetThings::FAside& Aside, float Pace, float Dt, const FSettings& S, FMoved& Out)
{
	if (!E.IsOn())
	{
		return false;
	}
	if (MustLeave(W) || !G.IsValidEdge(W.Edge))
	{
		End(E, S);
		return false;
	}
	GTPWalk::FPoint Place, Way;
	GTPWalk::Locate(G, W, Place, Way);
	const bool bWasThere = E.Phase == EPhase::There;
	Out = Step(E, Aside, Place, Pace, Dt, S);
	if (E.IsOn() && !bWasThere && E.Phase == EPhase::There)
	{
		Anchor(G, W, W.Edge, E.Spot, Aside);
	}
	W.Pace = 0.f;
	return true;
}
} // namespace GTPErrand
