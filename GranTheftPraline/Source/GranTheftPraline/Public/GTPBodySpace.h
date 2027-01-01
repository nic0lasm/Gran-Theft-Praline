#pragma once

// The room each person near the player keeps, written without engine types so it can be tested outside Unreal
// (tools/pedestrians/body_space_test.cpp). Units: centimetres and seconds; x and y of the ground.
//
// The crowd walks on the lines of a graph and nobody there knows of anybody else: pictures of 23/12 show three people
// held up standing in one another, runners merged into one, the player in the middle of somebody, and a face and a
// shoe coming out of a shop window. A person keeps his place on the graph; his body is drawn beside it, by a push that
// comes when somebody (the player too) is too near or when a wall is, and goes when the reason has gone.

#include "GTPSidestep.h"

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
	/** Who walks looks two seconds ahead and steps aside in time (GTPSidestep.h); false: at Ahead, as before. */
	bool bInTime = false;
	GTPSidestep::FSettings InTime;
	/** How fast he may change the way he goes (cm/s a second), and how much faster than his pace he may be. */
	float Turns = 420.f;
	float Faster = 1.25f;
	/** Back to his place: this part of the way there a second, never faster than BackSpeed. */
	float BackPart = 1.2f;
	/** Held up by others he falls behind his place: past LagFrom that place waits for him, and stands LagOver further. */
	float LagFrom = 25.f;
	float LagOver = 60.f;
	float LagPart = 0.25f;
	/** Held up for a while he makes himself small: this near, middle to middle, instead of Gap, after so long. */
	float TightGap = 45.f;
	float TightSeconds = 1.2f;
	/** And bears to his right at this speed (cm/s): dead before the middle of three abreast neither would find a way round. */
	float RoundSpeed = 80.f;
	/** Whatever went wrong, no nearer than this: they shoulder each other apart. */
	float Touch = 42.f;
	/** Who passes somebody closer than ShoulderFrom turns the near shoulder back, by ShoulderMost degrees at TightGap. */
	float ShoulderFrom = 85.f;
	float ShoulderMost = 26.f;
	/** Who stands is passed nearer by, and looked at from less far. */
	float StandSeconds = 1.f;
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
	/** How fast the push changed in the last frame (cm/s): with his own speed, what his body was seen doing. */
	float RateX = 0.f;
	float RateY = 0.f;
	/** The part of it that is his own choice, walking among the others; the player and the walls do the rest. */
	float SteerX = 0.f;
	float SteerY = 0.f;
	/** He has taken a blow and was moved by it (GTPStagger.h): he goes round nobody and stays there until he has got over it. */
	bool bStaggers = false;
	/** He leaps out of the way of a car: he goes round nobody. */
	bool bLeaps = false;
	/** Told by Step: the part of his pace his place on the graph should go at, so that it does not leave him behind. */
	float Part = 1.f;
	/** The pace he walks at when nothing holds him up (0: not known); how long he has been held up, 0 to 1. */
	float OwnPace = 0.f;
	float Tight = 0.f;
	/** How far his shoulders are turned to let somebody by close to him (degrees, + = to his right). */
	float Shoulders = 0.f;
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

/**
 * The speed at which somebody who walks goes on among the others: his own and back to his place, bent as little as it
 * takes to walk into nobody during the next two seconds.
 */
inline GTPSidestep::FVec Among(const std::vector<FBody>& Bodies, std::size_t Index, const FPlayer& Player, float Time, const FSettings& S)
{
	using GTPSidestep::FVec;
	const FBody& B = Bodies[Index];
	const FVec At{B.X + B.PushX, B.Y + B.PushY};
	const FVec Own{B.VX, B.VY};
	const float Pace = GTPSidestep::Size(Own);
	// Behind his place he catches it up at his own pace: it waits for him. Sideways he comes back at leisure.
	const FVec Way = Own * (1.f / std::max(Pace, 1.f));
	const float Lag = -(B.PushX * Way.X + B.PushY * Way.Y);
	const float Side = Way.X * B.PushY - Way.Y * B.PushX;
	const auto Eased = [&S, Time](float Off, float Fastest) { return std::min(std::min(Off * S.BackPart + 6.f, Fastest), Off / std::max(Time, 0.001f)); };
	const float On = Eased(std::fabs(Lag), Lag > 0.f ? std::max(S.BackSpeed, B.OwnPace - Pace) : S.BackSpeed);
	const float In = Eased(std::fabs(Side), S.BackSpeed);
	const FVec Back = Way * (Lag > 0.f ? On : -On) + FVec{-Way.Y, Way.X} * ((Side > 0.f ? -In : In) + S.RoundSpeed * B.Tight);
	const FVec Went = Own + FVec{B.SteerX, B.SteerY};

	std::vector<GTPSidestep::FLimit> Limits;
	Limits.reserve(S.InTime.Most + 2);
	if (B.bWall)
	{
		// Along the wall, not into it.
		const float Clear = (At.X - B.WallX) * B.OutX + (At.Y - B.WallY) * B.OutY - S.WallGap;
		if (Clear < 80.f && Clear > -S.WallReach)
		{
			const FVec Out{B.OutX, B.OutY};
			Limits.push_back({Out * (std::min(0.f, -Clear) / 0.3f), {Out.Y, -Out.X}});
		}
	}
	const std::size_t Firm = Limits.size();
	struct FNear
	{
		float Far;
		std::size_t Who;
	};
	std::vector<FNear> Near;
	for (std::size_t J = 0; J < Bodies.size(); ++J)
	{
		const float Far = J == Index ? 1.e9f : Distance(B, Bodies[J]);
		if (Far < S.InTime.Reach)
		{
			Near.push_back({Far, J});
		}
	}
	GTPSidestep::FSettings Stands = S.InTime;
	Stands.Seconds = S.StandSeconds;
	std::sort(Near.begin(), Near.end(), [](const FNear& A, const FNear& C) { return A.Far < C.Far || (A.Far <= C.Far && A.Who < C.Who); });
	if (Near.size() > S.InTime.Most)
	{
		Near.resize(S.InTime.Most);
	}
	if (Player.bHere)
	{
		const FVec To = FVec{Player.X, Player.Y} - At;
		if (GTPSidestep::Size(To) < S.InTime.Reach && std::hypot(Player.VX, Player.VY) < S.RunSpeed)
		{
			const float Gap = (B.PlayerGap > 0.f ? B.PlayerGap : std::max(S.PlayerGap, Player.Room)) + 2.f;
			Limits.push_back(GTPSidestep::LimitOf(To, Went, {Player.VX, Player.VY}, Gap, 1.f, S.InTime));
		}
	}
	for (const FNear& One : Near)
	{
		const FBody& O = Bodies[One.Who];
		FVec To = FVec{O.X + O.PushX, O.Y + O.PushY} - At;
		if (One.Far < 1.f)
		{
			// One on the other: each his own way.
			const float Angle = Index < One.Who ? 0.7f : 0.7f + 3.14159f;
			To = {std::cos(Angle), std::sin(Angle)};
		}
		const bool bWalks = std::hypot(O.VX, O.VY) > 20.f;
		const float Gap = S.Gap + (S.TightGap - S.Gap) * std::max(B.Tight, O.Tight);
		Limits.push_back(GTPSidestep::LimitOf(To, Went, FVec{O.VX, O.VY} + (bWalks ? FVec{O.RateX, O.RateY} : FVec()), Gap, bWalks ? 0.5f : 1.f, bWalks ? S.InTime : Stands));
	}
	const FVec Goes = GTPSidestep::Choose(Limits, Firm, std::max(std::max(Pace, B.OwnPace) * S.Faster, 60.f), Own + Back);
	const FVec Change = Goes - Went;
	const float Much = GTPSidestep::Size(Change);
	const float Most = S.Turns * Time;
	return Much > Most ? Went + Change * (Most / Much) : Goes;
}

/** The turn of the shoulders of somebody who walks past others: towards the nearest, whom he faces as he goes by. */
inline float ShouldersFor(const std::vector<FBody>& Bodies, std::size_t Index, const FSettings& S)
{
	const FBody& B = Bodies[Index];
	const float Pace = std::hypot(B.VX, B.VY);
	float Turn = 0.f;
	if (Pace <= 20.f)
	{
		return Turn;
	}
	const float FX = B.VX / Pace;
	const float FY = B.VY / Pace;
	for (std::size_t J = 0; J < Bodies.size(); ++J)
	{
		const FBody& O = Bodies[J];
		const float DX = O.X + O.PushX - B.X - B.PushX;
		const float DY = O.Y + O.PushY - B.Y - B.PushY;
		if (J == Index || std::fabs(DX) > 200.f || std::fabs(DY) > 200.f)
		{
			continue;
		}
		const float Along = DX * FX + DY * FY;
		const float Side = -DX * FY + DY * FX;
		// Not for who walks beside him: he would go twisted all the way.
		const float Closing = Pace - (O.VX * FX + O.VY * FY);
		if (Closing < 60.f || Along < -70.f || std::fabs(Side) >= S.ShoulderFrom)
		{
			continue;
		}
		// Begun a third of a second before they are level, over when he has gone by.
		const float Early = 40.f + 0.35f * Closing;
		const float When = Along > 0.f ? std::max(0.f, 1.f - Along / Early) : 1.f + Along / 70.f;
		const float Near = std::min(1.f, (S.ShoulderFrom - std::fabs(Side)) / (S.ShoulderFrom - S.TightGap));
		const float His = S.ShoulderMost * Near * std::min(1.f, 1.6f * When) * (Side < 0.f ? -1.f : 1.f);
		Turn = std::fabs(His) > std::fabs(Turn) ? His : Turn;
	}
	return Turn;
}

/** Two who still come nearer than Touch part, each by half, not in a leap. */
inline void PartThem(std::vector<FBody>& Bodies, float Time, const FSettings& S)
{
	const std::vector<FBody> Before = Bodies;
	const float Most = 1.5f * S.PushSpeed * Time;
	for (int Pass = 0; Pass < 3; ++Pass)
	{
		for (std::size_t I = 0; I < Bodies.size(); ++I)
		{
			for (std::size_t J = I + 1; J < Bodies.size(); ++J)
			{
				FBody& A = Bodies[I];
				FBody& B = Bodies[J];
				const float DX = B.X + B.PushX - A.X - A.PushX;
				const float DY = B.Y + B.PushY - A.Y - A.PushY;
				if (std::fabs(DX) >= S.Touch || std::fabs(DY) >= S.Touch)
				{
					continue;
				}
				const float Far = std::hypot(DX, DY);
				if (Far >= S.Touch)
				{
					continue;
				}
				const float Angle = 2.4f * static_cast<float>(I + 1);
				const float X = Far > 1.f ? DX / Far : std::cos(Angle);
				const float Y = Far > 1.f ? DY / Far : std::sin(Angle);
				const float By = 0.5f * (S.Touch - Far);
				A.PushX -= X * By;
				A.PushY -= Y * By;
				B.PushX += X * By;
				B.PushY += Y * By;
			}
		}
	}
	for (std::size_t I = 0; I < Bodies.size(); ++I)
	{
		const float DX = Bodies[I].PushX - Before[I].PushX;
		const float DY = Bodies[I].PushY - Before[I].PushY;
		const float Far = std::hypot(DX, DY);
		if (Far > Most)
		{
			Bodies[I].PushX = Before[I].PushX + DX / Far * Most;
			Bodies[I].PushY = Before[I].PushY + DY / Far * Most;
		}
	}
}

/** One frame: the push of everybody. Cars: those that stand or hardly roll; nobody is pushed into one. */
inline void Step(std::vector<FBody>& Bodies, const FPlayer& Player, float Dt, const FSettings& S, const std::vector<FCar>& Cars = std::vector<FCar>())
{
	const float Time = std::max(0.f, std::min(Dt, 0.1f));
	std::vector<FBody> Next = Bodies;
	std::vector<float> Mosts(Bodies.size(), 0.f);
	for (std::size_t I = 0; I < Bodies.size(); ++I)
	{
		const FBody& B = Bodies[I];
		FBody& N = Next[I];
		float MX = 0.f;
		float MY = 0.f;
		bool bHeld = false;
		const float Pace = std::hypot(B.VX, B.VY);
		const bool bInTime = S.bInTime && Pace > 20.f && !B.bLeaps && !B.bStaggers;
		if (bInTime)
		{
			const GTPSidestep::FVec Goes = Among(Bodies, I, Player, Time, S);
			N.SteerX = B.bFresh ? 0.f : Goes.X - B.VX;
			N.SteerY = B.bFresh ? 0.f : Goes.Y - B.VY;
			N.PushX += N.SteerX * Time;
			N.PushY += N.SteerY * Time;
			bHeld = true;
		}
		else
		{
			N.SteerX = N.SteerY = 0.f;
		}
		for (std::size_t J = 0; J < Bodies.size(); ++J)
		{
			const FBody& O = Bodies[J];
			if (!bInTime && J != I && std::fabs(O.X - B.X) < 400.f && std::fabs(O.Y - B.Y) < 400.f)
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
		else if (!bHeld && !B.bStaggers && InWall(B, S) <= 0.f)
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
		Mosts[I] = Most;
	}
	if (S.bInTime)
	{
		PartThem(Next, Time, S);
	}
	for (std::size_t I = 0; I < Bodies.size(); ++I)
	{
		const FBody& B = Bodies[I];
		FBody& N = Next[I];
		const float Most = Mosts[I];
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
		if (S.bInTime)
		{
			// What he did, whoever made him do it.
			N.RateX = B.bFresh || Time <= 0.f ? 0.f : (N.PushX - B.PushX) / Time;
			N.RateY = B.bFresh || Time <= 0.f ? 0.f : (N.PushY - B.PushY) / Time;
			const float Pace = std::hypot(B.VX, B.VY);
			const float Lag = Pace > 20.f ? -(N.PushX * B.VX + N.PushY * B.VY) / Pace : 0.f;
			N.Part = std::max(S.LagPart, std::min(1.f, 1.f - (Lag - S.LagFrom) / S.LagOver));
			N.Shoulders = B.Shoulders + (ShouldersFor(Bodies, I, S) - B.Shoulders) * (1.f - std::exp(-Time / 0.15f));
			const float Held = N.Part < 0.8f ? 1.f : -1.f;
			N.Tight = std::max(0.f, std::min(1.f, N.Tight + Held * Time / S.TightSeconds));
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
