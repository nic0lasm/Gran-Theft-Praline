#pragma once

// The room each person near the player keeps, written without engine types so it can be tested outside Unreal
// (tools/pedestrians/body_space_test.cpp). Units: centimetres and seconds; x and y of the ground.
//
// The crowd walks on the lines of a graph and nobody there knows of anybody else: pictures of 23/12 show three people
// held up standing in one another, runners merged into one, the player in the middle of somebody, and a face and a
// shoe coming out of a shop window. A person keeps his place on the graph; his body is drawn beside it, by a push that
// comes when somebody (the player too) is too near or when a wall is, and goes when the reason has gone.

#include <algorithm>
#include <cmath>
#include <cstddef>
#include <vector>

namespace GTPBodySpace
{
struct FSettings
{
	/** From the middle of one person to the middle of another. */
	float Gap = 58.f;
	/** From the middle of a person to the middle of the player. */
	float PlayerGap = 62.f;
	/** A person who walks steps aside for whoever he will meet within this distance. */
	float Ahead = 160.f;
	/** Never further than this from his place on the graph (a wall may ask for more). */
	float MaxPush = 110.f;
	/** How fast a body is pushed, by a person and by the player, and how fast it goes back to its place. */
	float PushSpeed = 160.f;
	float PlayerPushSpeed = 380.f;
	/** Who stands and must leave more room to an armed player (FPlayer::Room) steps back at a walk, slower as he gets there. */
	float RoomSpeed = 120.f;
	/** Who sees the player run up to him steps out of his way before he is there: this long ahead, this far off his line. */
	float RunSpeed = 250.f;
	float RunSeconds = 1.1f;
	float RunGap = 95.f;
	float RunStepSpeed = 170.f;
	float BackSpeed = 50.f;
	/** No going back while that would bring him this near the gap again. */
	float Slack = 8.f;
	/** From the middle of a person to a wall; deeper in it than WallReach nothing of him shows, and he stays. */
	float WallGap = 34.f;
	float WallReach = 60.f;
	float WallSpeed = 250.f;
	/** From the middle of a person to the body of a car that stands, and how fast he is out of it. */
	float CarGap = 28.f;
	float CarSpeed = 350.f;
};

/** A car seen from above: its middle, the way it points (length 1), half its length and half its width. */
struct FCar
{
	float X = 0.f;
	float Y = 0.f;
	float FX = 1.f;
	float FY = 0.f;
	float HalfLength = 230.f;
	float HalfWidth = 95.f;
	/** It rolls: people go to its sides, never along before it. */
	bool bRolls = false;
};

struct FBody
{
	/** His place on the graph and how he moves there (cm/s). */
	float X = 0.f;
	float Y = 0.f;
	float VX = 0.f;
	float VY = 0.f;
	/** Drawn at X + PushX, Y + PushY. */
	float PushX = 0.f;
	float PushY = 0.f;
	/** The wall beside him: a point of its face and the way out of it (length 1). */
	bool bWall = false;
	float WallX = 0.f;
	float WallY = 0.f;
	float OutX = 0.f;
	float OutY = 0.f;
	/** The room he keeps from the player when it is not FSettings::PlayerGap: he fights him. 0: as everybody. */
	float PlayerGap = 0.f;
	/** He crouches or lies: he makes no more room for an armed player than for anybody. */
	bool bStays = false;
	/** Just given to this person: put out of the wall at once, nobody saw him there. */
	bool bFresh = true;
};

struct FPlayer
{
	bool bHere = false;
	float X = 0.f;
	float Y = 0.f;
	float VX = 0.f;
	float VY = 0.f;
	/** He holds a gun on somebody: the room people leave him, when it is more than the gap they keep anyway. */
	float Room = 0.f;
};

inline float Distance(const FBody& A, const FBody& B)
{
	return std::hypot(A.X + A.PushX - B.X - B.PushX, A.Y + A.PushY - B.Y - B.PushY);
}

/** How much further out of the wall he must be (0 when he is clear of it, or too deep in it to be seen). */
inline float InWall(const FBody& B, const FSettings& S)
{
	if (!B.bWall)
	{
		return 0.f;
	}
	const float Base = (B.X - B.WallX) * B.OutX + (B.Y - B.WallY) * B.OutY;
	const float Clear = Base + B.PushX * B.OutX + B.PushY * B.OutY;
	return Base < -S.WallReach ? 0.f : std::max(0.f, S.WallGap - Clear);
}

/** How far within the car's body, made Gap wider all round, the place (X, Y) is; the shortest way out (length 1). */
inline float InCar(const FCar& Car, float X, float Y, float Gap, float& OutX, float& OutY)
{
	const float DX = X - Car.X;
	const float DY = Y - Car.Y;
	const float Along = DX * Car.FX + DY * Car.FY;
	const float Side = -DX * Car.FY + DY * Car.FX;
	const float ByEnd = Car.HalfLength + Gap - std::fabs(Along);
	const float BySide = Car.HalfWidth + Gap - std::fabs(Side);
	if (ByEnd <= 0.f || BySide <= 0.f)
	{
		return 0.f;
	}
	const bool bEnd = ByEnd < BySide && !Car.bRolls;
	const float Way = (bEnd ? Along : Side) < 0.f ? -1.f : 1.f;
	OutX = (bEnd ? Car.FX : -Car.FY) * Way;
	OutY = (bEnd ? Car.FY : Car.FX) * Way;
	return bEnd ? ByEnd : BySide;
}

/**
 * What B must move by to stay clear of somebody at (X, Y) who moves at (VX, VY): away from him when both stand or he
 * is touched, aside when he walks towards him. Share: the part of it that is B's to do (1 for the player's).
 */
inline bool Aside(const FBody& B, float X, float Y, float VX, float VY, float Gap, float Share, int Index, const FSettings& S, float& OutX, float& OutY)
{
	const float DX = X - (B.X + B.PushX);
	const float DY = Y - (B.Y + B.PushY);
	const float Dist = std::hypot(DX, DY);
	const float Speed = std::hypot(B.VX, B.VY);
	if (Speed > 20.f)
	{
		const float FX = B.VX / Speed;
		const float FY = B.VY / Speed;
		const float Along = DX * FX + DY * FY;
		const float Side = -DX * FY + DY * FX;
		const float Closing = Speed - (VX * FX + VY * FY);
		const float Reach = Closing > 20.f ? S.Ahead : Gap;
		if (Along > -Gap * 0.5f && Along < Reach && std::fabs(Side) < Gap)
		{
			// Dead ahead: everybody to the same hand, so that two who meet do not step the same way.
			const float Way = std::fabs(Side) < 3.f ? 1.f : (Side > 0.f ? -1.f : 1.f);
			const float By = (Gap - std::fabs(Side)) * Share * Way;
			OutX += -FY * By;
			OutY += FX * By;
			return true;
		}
		return Dist < Gap;
	}
	if (Dist >= Gap)
	{
		return false;
	}
	float AX = 0.f;
	float AY = 0.f;
	if (Dist > 1.f)
	{
		AX = -DX / Dist;
		AY = -DY / Dist;
	}
	else
	{
		// One on the other: each his own way.
		const float Angle = 2.4f * static_cast<float>(Index + 1);
		AX = std::cos(Angle);
		AY = std::sin(Angle);
	}
	OutX += AX * (Gap - Dist) * Share;
	OutY += AY * (Gap - Dist) * Share;
	return true;
}

/**
 * The player runs and his line goes by B within RunGap, soon: how far aside B must step, away from the line (0: none).
 * Not from where the player is behind his back.
 */
inline float FromRunner(const FBody& B, const FPlayer& Player, const FSettings& S, float& OutX, float& OutY)
{
	const float Speed = std::hypot(Player.VX, Player.VY);
	if (Speed < S.RunSpeed)
	{
		return 0.f;
	}
	const float FX = Player.VX / Speed;
	const float FY = Player.VY / Speed;
	const float DX = B.X + B.PushX - Player.X;
	const float DY = B.Y + B.PushY - Player.Y;
	const float Along = DX * FX + DY * FY;
	const float Side = -DX * FY + DY * FX;
	const float Walk = std::hypot(B.VX, B.VY);
	const bool bBack = Walk > 20.f && -(DX * B.VX + DY * B.VY) < -0.5f * Walk * std::hypot(DX, DY);
	if (Along < -20.f || Along > Speed * S.RunSeconds || std::fabs(Side) >= S.RunGap || bBack)
	{
		return 0.f;
	}
	// Dead on his line: to the player's right.
	const float Way = std::fabs(Side) < 3.f ? 1.f : (Side < 0.f ? -1.f : 1.f);
	OutX = -FY * Way;
	OutY = FX * Way;
	return S.RunGap - std::fabs(Side);
}

/** One frame: the push of everybody. Cars: those that stand or hardly roll; nobody is pushed into one. */
inline void Step(std::vector<FBody>& Bodies, const FPlayer& Player, float Dt, const FSettings& S, const std::vector<FCar>& Cars = std::vector<FCar>())
{
	const float Time = std::max(0.f, std::min(Dt, 0.1f));
	std::vector<FBody> Next = Bodies;
	for (std::size_t I = 0; I < Bodies.size(); ++I)
	{
		const FBody& B = Bodies[I];
		FBody& N = Next[I];
		float MX = 0.f;
		float MY = 0.f;
		bool bHeld = false;
		for (std::size_t J = 0; J < Bodies.size(); ++J)
		{
			const FBody& O = Bodies[J];
			if (J != I && std::fabs(O.X - B.X) < 400.f && std::fabs(O.Y - B.Y) < 400.f)
			{
				bHeld |= Aside(B, O.X + O.PushX, O.Y + O.PushY, O.VX, O.VY, S.Gap, 0.5f, static_cast<int>(I), S, MX, MY);
				bHeld |= Distance(B, O) < S.Gap + S.Slack;
			}
		}
		float Most = S.PushSpeed * Time;
		if (Player.bHere)
		{
			float PX = 0.f;
			float PY = 0.f;
			const float Gap = B.PlayerGap > 0.f ? B.PlayerGap : S.PlayerGap;
			const float Room = B.PlayerGap > 0.f || B.bStays ? Gap : std::max(Gap, Player.Room);
			const float D = std::hypot(Player.X - B.X - B.PushX, Player.Y - B.Y - B.PushY);
			if (Aside(B, Player.X, Player.Y, 0.f, 0.f, Room, 1.f, static_cast<int>(I), S, PX, PY))
			{
				const float Asked = std::hypot(PX, PY);
				if (D >= Gap && Room > Gap && Asked > 0.f && std::hypot(B.VX, B.VY) <= 20.f)
				{
					// Nobody touches him: he steps back, he is not thrown.
					const float Eased = std::min(S.RoomSpeed, 12.f + 4.f * Asked) * Time;
					PX *= std::min(1.f, Eased / Asked);
					PY *= std::min(1.f, Eased / Asked);
				}
				MX += PX;
				MY += PY;
				Most = D < Gap ? S.PlayerPushSpeed * Time : Most;
				bHeld = true;
			}
			bHeld |= D < Room + S.Slack;
			float RX = 0.f;
			float RY = 0.f;
			const float Off = FromRunner(B, Player, S, RX, RY);
			if (Off > 0.f && D >= S.PlayerGap)
			{
				MX += RX * Off;
				MY += RY * Off;
				Most = std::max(Most, S.RunStepSpeed * Time);
				bHeld = true;
			}
		}
		const float Move = std::hypot(MX, MY);
		if (Move > 0.01f)
		{
			const float Part = std::min(1.f, Most / Move);
			N.PushX += MX * Part;
			N.PushY += MY * Part;
		}
		else if (!bHeld && InWall(B, S) <= 0.f)
		{
			const float Far = std::hypot(N.PushX, N.PushY);
			float Back = std::min(Far, S.BackSpeed * Time);
			if (B.bWall && Far > 0.f)
			{
				// Not back into the wall that put him there.
				const float Inward = -(-N.PushX * B.OutX - N.PushY * B.OutY) / Far;
				const float Clear = (B.X + B.PushX - B.WallX) * B.OutX + (B.Y + B.PushY - B.WallY) * B.OutY - S.WallGap;
				Back = Inward > 0.01f ? std::min(Back, std::max(0.f, Clear) / Inward) : Back;
			}
			if (Far > 0.f)
			{
				N.PushX -= N.PushX / Far * Back;
				N.PushY -= N.PushY / Far * Back;
			}
		}
		// A car may have put him further than that: then no further, and back at a walk.
		const float Far = std::hypot(N.PushX, N.PushY);
		const float Bound = Player.bHere && Player.Room > 0.f ? std::max(S.MaxPush, Player.Room + 2.f * S.Slack) : S.MaxPush;
		const float Cap = std::max(Bound, std::hypot(B.PushX, B.PushY) - S.PushSpeed * Time);
		if (Far > Cap)
		{
			N.PushX *= Cap / Far;
			N.PushY *= Cap / Far;
		}
		// Out of a car's body, whoever pushes him there. Between it and the player he goes along it.
		for (const FCar& Car : Cars)
		{
			float WX = 0.f;
			float WY = 0.f;
			if (InCar(Car, N.X + N.PushX, N.Y + N.PushY, S.CarGap, WX, WY) <= 0.f)
			{
				continue;
			}
			if (Player.bHere && !B.bFresh)
			{
				const float FromX = N.X + N.PushX - Player.X;
				const float FromY = N.Y + N.PushY - Player.Y;
				if (std::hypot(FromX, FromY) < S.PlayerGap)
				{
					const float Past = -FromX * WY + FromY * WX;
					const float Way = std::fabs(Past) < 3.f ? (I % 2 ? 1.f : -1.f) : (Past < 0.f ? -1.f : 1.f);
					N.PushX += -WY * Way * S.PushSpeed * Time;
					N.PushY += WX * Way * S.PushSpeed * Time;
				}
			}
			const float Within = InCar(Car, N.X + N.PushX, N.Y + N.PushY, S.CarGap, WX, WY);
			const float Out = B.bFresh ? Within : std::min(Within, S.CarSpeed * Time + Most);
			N.PushX += WX * Out;
			N.PushY += WY * Out;
		}
		// The wall last: it does not give way.
		const float Deep = InWall(N, S);
		if (Deep > 0.f)
		{
			const float Out = B.bFresh ? Deep : std::min(Deep, S.WallSpeed * Time + Most);
			N.PushX += N.OutX * Out;
			N.PushY += N.OutY * Out;
		}
		N.bFresh = false;
	}
	Bodies.swap(Next);
}

/** People drawn within the body of a car. */
inline int WithinCars(const std::vector<FBody>& Bodies, const std::vector<FCar>& Cars)
{
	int Count = 0;
	for (const FBody& Body : Bodies)
	{
		for (const FCar& Car : Cars)
		{
			float WX = 0.f;
			float WY = 0.f;
			if (InCar(Car, Body.X + Body.PushX, Body.Y + Body.PushY, 0.f, WX, WY) > 0.f)
			{
				++Count;
				break;
			}
		}
	}
	return Count;
}

/** Pairs nearer than Near to each other; where the graph has them when bOnGraph, where they are drawn otherwise. */
inline int PairsNearer(const std::vector<FBody>& Bodies, float Near, bool bOnGraph)
{
	int Count = 0;
	for (std::size_t I = 0; I < Bodies.size(); ++I)
	{
		for (std::size_t J = I + 1; J < Bodies.size(); ++J)
		{
			const float D = bOnGraph ? std::hypot(Bodies[I].X - Bodies[J].X, Bodies[I].Y - Bodies[J].Y) : Distance(Bodies[I], Bodies[J]);
			Count += D < Near ? 1 : 0;
		}
	}
	return Count;
}
} // namespace GTPBodySpace
