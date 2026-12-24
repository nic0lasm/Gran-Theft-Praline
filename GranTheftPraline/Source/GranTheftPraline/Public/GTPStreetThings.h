#pragma once

// What stands on the pavement (benches, bins, posts, planters, trunks) and how a passer-by goes round it, written
// without engine types so it can be tested outside Unreal (tools/pedestrians/street_things_test.cpp). Units:
// centimetres and seconds; x and y of the ground.
//
// The walkways are lines drawn along the streets: nothing in them says that a bench stands on one, and a woman walked
// through it (film of 24/12). He keeps his place on the graph; where he is seen is moved aside of it, soon enough to
// walk past without a jerk, and comes back once he is past.

#include "GTPWalkLogic.h"

#include <algorithm>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <iterator>
#include <unordered_map>
#include <vector>

namespace GTPStreetThings
{
struct FSettings
{
	/** From the middle of a person to the side of the thing. */
	float Gap = 32.f;
	/** How far ahead he looks: this much, or as far as he goes in LookSeconds. */
	float Look = 340.f;
	float LookSeconds = 1.2f;
	/** This far behind him a thing still counts: he does not come back into it. */
	float Behind = 25.f;
	/** Never further than this from his place, and this far off the walkway at most. */
	float Most = 260.f;
	float OffWalkway = 50.f;
	/** The ways past are tried this far apart. */
	float Try = 13.f;
	/** How fast he goes aside, a part of his speed, and at least this fast (cm/s). */
	float Slope = 0.65f;
	float Slowest = 45.f;
	/** Between two looks. */
	float Every = 0.15f;
};

/** A thing seen from above: its middle, the way it points (length 1), half its length and half its width. */
struct FThing
{
	float X = 0.f;
	float Y = 0.f;
	float FX = 1.f;
	float FY = 0.f;
	float HalfLength = 50.f;
	float HalfWidth = 50.f;
};

/** Does the piece of line from (X, Y) going Length along (DX, DY), length 1, meet the thing made Gap wider all round? */
inline bool Meets(const FThing& T, float X, float Y, float DX, float DY, float Length, float Gap)
{
	const float RX = X - T.X;
	const float RY = Y - T.Y;
	const float From[2] = {RX * T.FX + RY * T.FY, -RX * T.FY + RY * T.FX};
	const float Way[2] = {DX * T.FX + DY * T.FY, -DX * T.FY + DY * T.FX};
	const float Half[2] = {T.HalfLength + Gap, T.HalfWidth + Gap};
	float First = 0.f;
	float Last = Length;
	for (int Axis = 0; Axis < 2; ++Axis)
	{
		if (std::fabs(Way[Axis]) < 1.e-4f)
		{
			if (std::fabs(From[Axis]) >= Half[Axis])
			{
				return false;
			}
			continue;
		}
		const float A = (-Half[Axis] - From[Axis]) / Way[Axis];
		const float B = (Half[Axis] - From[Axis]) / Way[Axis];
		First = std::max(First, std::min(A, B));
		Last = std::min(Last, std::max(A, B));
	}
	return First < Last;
}

inline bool Within(const FThing& T, float X, float Y, float Gap)
{
	const float RX = X - T.X;
	const float RY = Y - T.Y;
	return std::fabs(RX * T.FX + RY * T.FY) < T.HalfLength + Gap && std::fabs(-RX * T.FY + RY * T.FX) < T.HalfWidth + Gap;
}

/** The things known, by squares of the town that are looked at one after the other. */
class FStore
{
public:
	static constexpr float Square = 1500.f;

	static int IndexOf(float Value) { return static_cast<int>(std::floor(Value / Square)); }

	void Put(int I, int J, std::vector<FThing> Things, double Now)
	{
		FSquare& S = Squares[Key(I, J)];
		S.Things.swap(Things);
		S.When = Now;
	}

	/** When this square was looked at last; a very old time when it never was. */
	double WhenSeen(int I, int J) const
	{
		const auto Found = Squares.find(Key(I, J));
		return Found == Squares.end() ? -1.e9 : Found->second.When;
	}

	/** Forgets the squares further than Reach from there. */
	void KeepNear(float X, float Y, float Reach)
	{
		for (auto It = Squares.begin(); It != Squares.end();)
		{
			const int I = static_cast<int>(static_cast<std::int32_t>(It->first >> 32));
			const int J = static_cast<int>(static_cast<std::int32_t>(It->first & 0xffffffffu));
			const float DX = (static_cast<float>(I) + 0.5f) * Square - X;
			const float DY = (static_cast<float>(J) + 0.5f) * Square - Y;
			It = std::hypot(DX, DY) > Reach ? Squares.erase(It) : std::next(It);
		}
	}

	/** Adds to Out the things whose middle is in a square that comes within Reach of there. */
	void Near(float X, float Y, float Reach, std::vector<FThing>& Out) const
	{
		for (int I = IndexOf(X - Reach); I <= IndexOf(X + Reach); ++I)
		{
			for (int J = IndexOf(Y - Reach); J <= IndexOf(Y + Reach); ++J)
			{
				const auto Found = Squares.find(Key(I, J));
				if (Found == Squares.end())
				{
					continue;
				}
				for (const FThing& T : Found->second.Things)
				{
					const float Far = Reach + T.HalfLength + T.HalfWidth;
					if (std::fabs(T.X - X) < Far && std::fabs(T.Y - Y) < Far)
					{
						Out.push_back(T);
					}
				}
			}
		}
	}

	std::size_t Num() const
	{
		std::size_t Count = 0;
		for (const auto& Each : Squares)
		{
			Count += Each.second.Things.size();
		}
		return Count;
	}
	std::size_t NumSquares() const { return Squares.size(); }

private:
	struct FSquare
	{
		std::vector<FThing> Things;
		double When = 0.0;
	};

	static std::uint64_t Key(int I, int J)
	{
		return (static_cast<std::uint64_t>(static_cast<std::uint32_t>(I)) << 32) | static_cast<std::uint32_t>(J);
	}

	std::unordered_map<std::uint64_t, FSquare> Squares;
};

/** What a person keeps: how far from his place on the graph he is, and how far he wants to be. */
struct FAside
{
	float X = 0.f;
	float Y = 0.f;
	float ToX = 0.f;
	float ToY = 0.f;
	float NextLook = 0.f;
	/** Just put there: beside the thing at once, nobody saw him in it. */
	bool bFresh = true;
	/** The last look found no way past. */
	bool bNoWay = false;

	bool IsAside() const { return std::fabs(X) + std::fabs(Y) > 5.f; }
};

/**
 * How far to his left (- = right) of his place somebody at At who walks along Way (length 1) should go to pass the
 * things: the least that does, rather on the side he is on already (Now). RoomLeft, RoomRight: how much walkway there
 * is on each side of his place. False when there is no way past; he goes on as he is.
 */
inline bool WayPast(const std::vector<FThing>& Things, const GTPWalk::FPoint& At, const GTPWalk::FPoint& Way, float Speed, float Now, float RoomLeft, float RoomRight,
	const FSettings& S, float& OutLeft)
{
	const float Length = std::max(S.Look, Speed * S.LookSeconds) + S.Behind;
	// The left of (x, y) is (y, -x), as in GTPWalk::Locate.
	const auto IsClear = [&](float Left, float Ahead, float DX, float DY, float Far, float Gap)
	{
		const float X = At.X + Way.Y * Left + Way.X * Ahead;
		const float Y = At.Y - Way.X * Left + Way.Y * Ahead;
		return std::none_of(Things.begin(), Things.end(), [&](const FThing& T) { return Meets(T, X, Y, DX, DY, Far, Gap); });
	};
	const auto IsFree = [&](float Left) { return IsClear(Left, -S.Behind, Way.X, Way.Y, Length, S.Gap); };
	// And the slanted steps that take him there: not across the corner of what he is walking past.
	const auto CanGoTo = [&](float Left)
	{
		const float Aside = Left - Now;
		const float Ahead = std::fabs(Aside) / S.Slope;
		const float Far = std::hypot(Aside, Ahead);
		return Far < 1.f || IsClear(Now, 0.f, (Way.X * Ahead + Way.Y * Aside) / Far, (Way.Y * Ahead - Way.X * Aside) / Far, Far, S.Gap * 0.7f);
	};
	if (IsFree(0.f) && CanGoTo(0.f))
	{
		OutLeft = 0.f;
		return true;
	}
	// On his way back from further aside (a shop window) he stays level with it until he is past.
	if (std::fabs(Now) > S.Try && IsFree(Now) && !CanGoTo(0.f))
	{
		OutLeft = Now;
		return true;
	}
	bool bFound = false;
	float Best = 0.f;
	const int Steps = static_cast<int>(S.Most / S.Try);
	for (int Step = 0; Step <= Steps; ++Step)
	{
		for (const float Hand : {1.f, -1.f})
		{
			const float Left = Hand * static_cast<float>(Step) * S.Try;
			const float Room = Hand > 0.f ? RoomLeft : RoomRight;
			const float Off = std::max(0.f, std::fabs(Left) - std::max(Room, 0.f));
			// Off the walkway only where there is no other way; changing sides costs him what he has walked already.
			const float Cost = std::fabs(Left) + 3.f * Off + 0.5f * std::fabs(Left - Now);
			if (Off > S.OffWalkway || (bFound && Cost >= Best) || !IsFree(Left))
			{
				continue;
			}
			// A way he cannot get to without touching something is taken for want of a better one.
			const float Whole = CanGoTo(Left) ? Cost : Cost + 1000.f;
			if (!bFound || Whole < Best)
			{
				bFound = true;
				Best = Whole;
				OutLeft = Left;
			}
		}
	}
	return bFound;
}

/**
 * One frame of somebody whose place on the graph is At: Aside is moved towards the way past, looked for now and then.
 * People: those who stand there, walked round as things are.
 * Side: how far to the left of the middle of his walkway his place is, Half: half the width of the walkway.
 */
inline void Step(const FStore& Store, FAside& Aside, const GTPWalk::FPoint& At, const GTPWalk::FPoint& Way, float Speed, float Side, float Half, float Dt, const FSettings& S,
	std::vector<FThing>& Scratch, const std::vector<FThing>* People = nullptr)
{
	Aside.NextLook -= Dt;
	if (Aside.NextLook <= 0.f)
	{
		Aside.NextLook = S.Every;
		Scratch.clear();
		const float Reach = std::max(S.Look, Speed * S.LookSeconds);
		Store.Near(At.X, At.Y, Reach, Scratch);
		if (People)
		{
			std::copy_if(People->begin(), People->end(), std::back_inserter(Scratch),
				[&](const FThing& T) { return std::fabs(T.X - At.X) < Reach + T.HalfLength && std::fabs(T.Y - At.Y) < Reach + T.HalfLength; });
		}
		float Left = 0.f;
		const float Now = Aside.X * Way.Y - Aside.Y * Way.X;
		Aside.bNoWay = !Scratch.empty() && !WayPast(Scratch, At, Way, Speed, Now, Half - Side, Half + Side, S, Left);
		Left = Aside.bNoWay ? Now : Left;
		Aside.ToX = Way.Y * Left;
		Aside.ToY = -Way.X * Left;
	}
	const float DX = Aside.ToX - Aside.X;
	const float DY = Aside.ToY - Aside.Y;
	const float Far = std::hypot(DX, DY);
	const float Part = Aside.bFresh || Far < 0.01f ? 1.f : std::min(1.f, std::max(Speed * S.Slope, S.Slowest) * Dt / Far);
	Aside.X += DX * Part;
	Aside.Y += DY * Part;
	Aside.bFresh = false;
}
} // namespace GTPStreetThings
