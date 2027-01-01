#pragma once

// People who walk in the same street let each other pass, written without engine types so it can be tested outside
// Unreal (tools/pedestrians/walk_flow_test.cpp). Units: centimetres and seconds.
//
// A walker follows his line on the graph and knows of nobody. Where several lines meet, five or six people came to the
// same place at the same time and went through one another (film of 24/12); the push of GTPBodySpace.h moves the drawn
// body by a metre at most, too little for six. Here he looks two seconds ahead and slows down: behind somebody who goes
// the same way, and before somebody who will be at the crossing point first. Nobody stops for long, nobody turns round.

#include "GTPWalkLogic.h"

#include <algorithm>
#include <cmath>
#include <cstddef>
#include <vector>

namespace GTPWalkFlow
{
struct FSettings
{
	/** How far ahead he looks, and how near they would come to each other for it to matter. */
	float Seconds = 2.f;
	float Near = 75.f;
	/** Behind somebody who goes his way he keeps this far, middle to middle. */
	float Behind = 170.f;
	/** Two who go the same way side by side: this far apart sideways they do not mind each other. */
	float Abreast = 60.f;
	/** He slows down to this part of his pace at most, for this long at most, and minds nobody for a while after. */
	float Slowest = 0.3f;
	float Patience = 3.f;
	float Rest = 1.5f;
	/** How fast his pace changes, a second. */
	float Ease = 1.6f;
};

struct FPerson
{
	GTPWalk::FPoint At;
	/** The way he walks (length 1) and his own pace (cm/s), what he would do if he were alone. */
	GTPWalk::FPoint Way;
	float Pace = 0.f;
	/** He walks: who stands, waits or runs away neither gives way nor is waited for here. */
	bool bWalks = false;
	/** What is kept from one look to the next: the part of his pace he goes at, and for how long he has given way. */
	float Part = 1.f;
	float Given = 0.f;
	/** Told by a look: how far to his left he should go to walk past somebody slower (cm, - = to his right). */
	float Past = 0.f;
	/** Walks with somebody (GTPPairs.h): the two do not mind each other, and what holds up one holds up both. -1: alone. */
	int Pair = -1;
};

/** The part of his pace A should go at because of B. */
inline float PartFor(const FPerson& A, const FPerson& B, bool bFirst, const FSettings& S)
{
	const float DX = B.At.X - A.At.X;
	const float DY = B.At.Y - A.At.Y;
	const float Ahead = DX * A.Way.X + DY * A.Way.Y;
	const float Side = std::fabs(-DX * A.Way.Y + DY * A.Way.X);
	const float Same = A.Way.X * B.Way.X + A.Way.Y * B.Way.Y;
	if (Same > 0.7f)
	{
		// The same way: the one behind keeps his distance. Level with each other, one of the two lets the other go first.
		const bool bBehind = Ahead > 5.f || (Ahead > -5.f && !bFirst);
		if (!bBehind || Side > S.Abreast || Ahead > S.Behind)
		{
			return 1.f;
		}
		const float His = std::min(1.f, B.Pace * B.Part / std::max(A.Pace, 1.f));
		return std::max(S.Slowest, His * std::min(1.f, 0.55f + 0.45f * Ahead / S.Behind));
	}
	if (Same < -0.7f)
	{
		return 1.f; // face to face each steps aside (GTPBodySpace::Aside)
	}
	// Their ways cross: where are they when they are nearest, if both go on?
	const float VX = B.Way.X * B.Pace - A.Way.X * A.Pace;
	const float VY = B.Way.Y * B.Pace - A.Way.Y * A.Pace;
	const float V2 = VX * VX + VY * VY;
	if (V2 < 100.f)
	{
		return 1.f;
	}
	const float When = -(DX * VX + DY * VY) / V2;
	if (When <= 0.f || When > S.Seconds || std::hypot(DX + VX * When, DY + VY * When) > S.Near)
	{
		return 1.f;
	}
	// The one who still has the longer way to the place where the lines cross lets the other through.
	const float Cross = A.Way.X * B.Way.Y - A.Way.Y * B.Way.X;
	const float Mine = std::fabs(Cross) > 0.05f ? (DX * B.Way.Y - DY * B.Way.X) / Cross : 0.f;
	const float Yours = std::fabs(Cross) > 0.05f ? (DX * A.Way.Y - DY * A.Way.X) / Cross : 0.f;
	const float Later = Mine / std::max(A.Pace, 1.f) - Yours / std::max(B.Pace, 1.f);
	const bool bLast = std::fabs(Later) < 0.05f ? !bFirst : Later > 0.f;
	return bLast ? S.Slowest : 1.f;
}

/** How far to his left A goes to walk past B, who goes his way more slowly before him; 0: nothing to walk past. */
inline float PastOf(const FPerson& A, const FPerson& B, bool bFirst, const FSettings& S)
{
	const float DX = B.At.X - A.At.X;
	const float DY = B.At.Y - A.At.Y;
	const float Ahead = DX * A.Way.X + DY * A.Way.Y;
	const float Left = DX * A.Way.Y - DY * A.Way.X; // the left of (x, y) is (y, -x), as in GTPWalk::Locate
	const bool bBehind = Ahead > 5.f || (Ahead > -5.f && !bFirst);
	if (!bBehind || Ahead > S.Behind || std::fabs(Left) > S.Abreast || A.Way.X * B.Way.X + A.Way.Y * B.Way.Y < 0.7f)
	{
		return 0.f;
	}
	return Left > 0.f ? Left - S.Abreast - 5.f : Left + S.Abreast + 5.f;
}

/** What a look told him: his pace, and his line when there is room for it on this walkway. */
inline void Follow(const GTPWalk::FGraph& G, GTPWalk::FWalker& W, const FPerson& P)
{
	W.Yield = P.Part;
	W.Given = P.Given;
	if (P.Past == 0.f || !G.IsValidEdge(W.Edge) || G.Edges[static_cast<std::size_t>(W.Edge)].Kind == GTPWalk::EKind::Crossing || W.WaitSlot >= 0
		|| W.PauseAhead != GTPWalk::EPause::None || std::fabs(W.LateralTarget - W.Lateral) > 5.f)
	{
		return;
	}
	const float Half = G.Edges[static_cast<std::size_t>(W.Edge)].Width * 0.5f;
	const float Room = Half * 0.95f;
	// The other side of him where this one is too narrow.
	const float Other = P.Past > 0.f ? P.Past - 130.f : P.Past + 130.f;
	const float To = std::fabs(W.Lateral + P.Past) <= Room ? W.Lateral + P.Past : W.Lateral + Other;
	if (Half > 1.f && std::fabs(To) <= Room)
	{
		W.LateralTarget = To;
		W.Lane = To / Half;
	}
}

/** One look, Dt after the last: the part of his pace everybody goes at. */
inline void Look(std::vector<FPerson>& People, float Dt, const FSettings& S)
{
	// By x, so that each is only compared with those of a few metres round him.
	std::vector<std::size_t> Order;
	Order.reserve(People.size());
	for (std::size_t I = 0; I < People.size(); ++I)
	{
		if (People[I].bWalks)
		{
			Order.push_back(I);
		}
	}
	std::sort(Order.begin(), Order.end(), [&People](std::size_t A, std::size_t B) { return People[A].At.X < People[B].At.X; });
	std::vector<float> Wanted(People.size(), 1.f);
	const float Reach = 600.f;
	for (FPerson& P : People)
	{
		P.Past = 0.f;
	}
	const auto Mind = [&People, &Wanted, &S](std::size_t A, std::size_t B)
	{
		if (People[A].Pair >= 0 && People[A].Pair == People[B].Pair)
		{
			return;
		}
		Wanted[A] = std::min(Wanted[A], PartFor(People[A], People[B], A < B, S));
		const float Past = PastOf(People[A], People[B], A < B, S);
		People[A].Past = Past != 0.f ? Past : People[A].Past;
	};
	for (std::size_t I = 0; I < Order.size(); ++I)
	{
		const std::size_t A = Order[I];
		for (std::size_t J = I + 1; J < Order.size() && People[Order[J]].At.X - People[A].At.X < Reach; ++J)
		{
			const std::size_t B = Order[J];
			if (std::fabs(People[B].At.Y - People[A].At.Y) < Reach)
			{
				Mind(A, B);
				Mind(B, A);
			}
		}
	}
	std::vector<float> OfPair;
	for (std::size_t I = 0; I < People.size(); ++I)
	{
		if (People[I].Pair >= 0)
		{
			const std::size_t Pair = static_cast<std::size_t>(People[I].Pair);
			OfPair.resize(std::max(OfPair.size(), Pair + 1), 1.f);
			OfPair[Pair] = std::min(OfPair[Pair], Wanted[I]);
		}
	}
	for (std::size_t I = 0; I < People.size(); ++I)
	{
		Wanted[I] = People[I].Pair >= 0 ? OfPair[static_cast<std::size_t>(People[I].Pair)] : Wanted[I];
	}
	for (std::size_t I = 0; I < People.size(); ++I)
	{
		FPerson& P = People[I];
		// Patience runs out while he gives way; below zero he rests from it.
		if (!P.bWalks)
		{
			P.Part = 1.f;
			P.Given = 0.f;
			continue;
		}
		if (P.Given < 0.f)
		{
			P.Given = std::min(0.f, P.Given + Dt);
			Wanted[I] = 1.f;
		}
		else if (Wanted[I] < 0.7f)
		{
			P.Given += Dt;
			P.Given = P.Given > S.Patience ? -S.Rest : P.Given;
		}
		else
		{
			P.Given = std::max(0.f, P.Given - Dt);
		}
		const float Most = S.Ease * Dt;
		P.Part += std::max(-Most, std::min(Most, Wanted[I] - P.Part));
	}
}
} // namespace GTPWalkFlow
