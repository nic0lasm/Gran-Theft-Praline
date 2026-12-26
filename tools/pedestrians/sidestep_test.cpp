// People who walk step aside in time and nobody goes through anybody (GTPSidestep.h, GTPBodySpace.h): the crossing of
// the film of 26/12, a crowd both ways, and the street round the player with as many people as the game has.
// g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/pedestrians/sidestep_test.cpp
// With the walkways of a map, round a place of it (cm): ./sidestep_test <Map>.walkways.csv x y

#include "GTPBodySpace.h"
#include "GTPWalkFlow.h"
#include "walk_town.h"

#include <initializer_list>

static int Failures = 0;

static void Check(bool bOk, const char* What, double Value)
{
	std::printf("%s %s (%.2f)\n", bOk ? "ok  " : "FAIL", What, Value);
	Failures += bOk ? 0 : 1;
}

struct FSeen
{
	float Nearest = 1.e9f; // the nearest two were drawn, cm
	int Through = 0;       // times two came under 40 cm
	float Sideways = 0.f;  // the fastest anybody was moved across his way, cm/s
	float Still = 0.f;     // the longest anybody who walks was seen nearly standing, s
	int Turns = 0;         // times somebody went from one side to the other
	float Shoulders = 0.f; // the most anybody turned them, degrees
	double Walked = 0.0;   // seconds walked, all together
};

static GTPBodySpace::FBody At(float X, float Y, float VX)
{
	GTPBodySpace::FBody B;
	B.X = X;
	B.Y = Y;
	B.VX = VX;
	B.OwnPace = std::fabs(VX);
	return B;
}

/** People who walk along x, each at his own pace, for Seconds. */
static FSeen Watch(std::vector<GTPBodySpace::FBody> B, bool bInTime, float Seconds, float Fps)
{
	GTPBodySpace::FSettings S;
	S.bInTime = bInTime;
	const float Dt = 1.f / Fps;
	FSeen Out;
	const std::size_t N = B.size();
	std::vector<float> Side(N, 0.f), Still(N, 0.f);
	std::vector<char> In(N * N, 0);
	const std::vector<GTPBodySpace::FBody> First = B;
	for (float T = 0.f; T < Seconds; T += Dt)
	{
		for (std::size_t I = 0; I < N; ++I)
		{
			B[I].VX = First[I].VX * B[I].Part;
			B[I].X += B[I].VX * Dt;
		}
		const std::vector<GTPBodySpace::FBody> Before = B;
		GTPBodySpace::Step(B, GTPBodySpace::FPlayer(), Dt, S);
		for (std::size_t I = 0; I < N; ++I)
		{
			const float Across = (B[I].PushY - Before[I].PushY) / Dt;
			const float Along = B[I].VX + (B[I].PushX - Before[I].PushX) / Dt;
			Out.Sideways = std::max(Out.Sideways, std::fabs(Across));
			Out.Shoulders = std::max(Out.Shoulders, std::fabs(B[I].Shoulders));
			if (std::fabs(Across) > 10.f)
			{
				Out.Turns += Side[I] * Across < 0.f ? 1 : 0;
				Side[I] = Across;
			}
			Still[I] = std::fabs(Along) < 40.f ? Still[I] + Dt : 0.f;
			Out.Still = std::max(Out.Still, Still[I]);
			for (std::size_t J = I + 1; J < N; ++J)
			{
				const float Apart = GTPBodySpace::Distance(B[I], B[J]);
				Out.Nearest = std::min(Out.Nearest, Apart);
				Out.Through += Apart < 40.f && !In[I * N + J] ? 1 : 0;
				In[I * N + J] = Apart < 40.f ? 1 : 0;
			}
		}
	}
	return Out;
}

/** The street round a player who walks: 300 people on the walkways, bodies for the 36 nearest within 40 m, looked at within 25. */
static FSeen Street(const FGraph& G, FPoint Middle, bool bInTime, float Fps)
{
	constexpr std::size_t People = 300;
	const float Dt = 1.f / Fps;
	const int LookEvery = std::max(1, static_cast<int>(Fps / 10.f + 0.5f));
	FSettings S;
	S.bPurpose = true;
	GTPBodySpace::FSettings Room;
	Room.bInTime = bInTime;
	FRng Rng(77);
	FSeen Out;
	std::vector<FWalker> W(People);
	std::vector<GTPWalkFlow::FPerson> P(People);
	std::vector<GTPBodySpace::FBody> B(People);
	std::vector<char> Had(People, 0), In(People * People, 0);
	std::vector<float> Side(People, 0.f), Still(People, 0.f);
	FPoint Player = Middle;
	const auto Put = [&](FWalker& One)
	{
		for (int Try = 0; Try < 4000; ++Try)
		{
			Place(G, One, Rng, S);
			FPoint Where, Way;
			Locate(G, One, Where, Way);
			if (Distance(Where, Middle) < 12000.f && Distance(Where, Player) > 4500.f)
			{
				return;
			}
		}
	};
	for (FWalker& One : W)
	{
		Put(One);
	}
	FWaitRoom Waiting;
	for (int Now = 0; Now < static_cast<int>(Fps * 150.f); ++Now)
	{
		const float Time = static_cast<float>(Now) * Dt;
		Waiting.NewStep(G);
		std::vector<std::pair<float, std::size_t>> Near;
		for (std::size_t I = 0; I < People; ++I)
		{
			// Cars come at each crossing for half of the time: people wait there and set off together.
			const int Next = LookAhead(G, W[I], Rng, S);
			const bool bCars = Next >= 0 && std::fmod(Time + static_cast<float>(Next) * 3.7f, 40.f) < 20.f;
			const FStepResult R = Step(G, W[I], Dt, Rng, S, bCars, false, &Waiting);
			const FPoint Was = P[I].At;
			FPoint Way;
			Locate(G, W[I], P[I].At, Way);
			if (Distance(P[I].At, Middle) > 14000.f)
			{
				Put(W[I]);
				Locate(G, W[I], P[I].At, Way);
			}
			float Speed = R.Speed;
			P[I].Way = R.bMoving ? WayGone(Was, P[I].At, Way, Dt, Speed) : Way;
			P[I].Pace = S.WalkSpeed * W[I].SpeedScale;
			P[I].bWalks = R.bMoving;
			P[I].Part = W[I].Yield;
			P[I].Given = W[I].Given;
			B[I].X = P[I].At.X;
			B[I].Y = P[I].At.Y;
			B[I].VX = R.bMoving ? P[I].Way.X * Speed : 0.f;
			B[I].VY = R.bMoving ? P[I].Way.Y * Speed : 0.f;
			B[I].OwnPace = P[I].Pace;
			Near.push_back({Distance(P[I].At, Player), I});
		}
		if (Now % LookEvery == 0)
		{
			GTPWalkFlow::Look(P, static_cast<float>(LookEvery) * Dt, GTPWalkFlow::FSettings());
			for (std::size_t I = 0; I < People; ++I)
			{
				GTPWalkFlow::Follow(G, W[I], P[I]);
			}
		}
		Player = {Middle.X + std::cos(Time * 0.05f) * 3000.f, Middle.Y + std::sin(Time * 0.05f) * 3000.f};
		std::sort(Near.begin(), Near.end());
		std::vector<GTPBodySpace::FBody> Here;
		std::vector<std::size_t> Who;
		std::vector<char> Has(People, 0);
		for (std::size_t K = 0; K < 36 && Near[K].first < 4000.f; ++K)
		{
			const std::size_t I = Near[K].second;
			Has[I] = 1;
			if (!Had[I])
			{
				GTPBodySpace::FBody New;
				New.X = B[I].X;
				New.Y = B[I].Y;
				New.VX = B[I].VX;
				New.VY = B[I].VY;
				New.OwnPace = B[I].OwnPace;
				B[I] = New;
			}
			Here.push_back(B[I]);
			Who.push_back(I);
		}
		Had = Has;
		const std::vector<GTPBodySpace::FBody> Before = Here;
		GTPBodySpace::Step(Here, GTPBodySpace::FPlayer(), Dt, Room);
		for (std::size_t K = 0; K < Here.size(); ++K)
		{
			const std::size_t I = Who[K];
			B[I] = Here[K];
			if (bInTime)
			{
				W[I].Among = Here[K].Part;
			}
			if (Before[K].bFresh || !P[I].bWalks || Time < 5.f)
			{
				continue;
			}
			const float X = (Here[K].PushX - Before[K].PushX) / Dt, Y = (Here[K].PushY - Before[K].PushY) / Dt;
			const float Across = -X * P[I].Way.Y + Y * P[I].Way.X;
			Out.Walked += Dt;
			Out.Sideways = std::max(Out.Sideways, std::fabs(Across));
			if (std::fabs(Across) > 15.f)
			{
				Out.Turns += Side[I] * Across < 0.f ? 1 : 0;
				Side[I] = Across;
			}
			// Slow because his body is held, not because he lets somebody pass or comes to a kerb.
			const bool bHeld = std::hypot(Here[K].VX + X, Here[K].VY + Y) < 30.f && Here[K].Part < 0.9f;
			Still[I] = bHeld ? Still[I] + Dt : 0.f;
			Out.Still = std::max(Out.Still, Still[I]);
			for (std::size_t L = 0; L < K; ++L)
			{
				const std::size_t J = Who[L];
				if (Near[K].first < 2500.f)
				{
					const float Apart = GTPBodySpace::Distance(Here[K], Here[L]);
					Out.Nearest = std::min(Out.Nearest, Apart);
					char& Was = In[std::max(I, J) * People + std::min(I, J)];
					Out.Through += Apart < 40.f && !Was ? 1 : 0;
					Was = Apart < 40.f ? 1 : 0;
				}
			}
		}
	}
	return Out;
}

int main(int Count, char** Values)
{
	{
		// The limits themselves: alone he goes where he wants, somebody in his way he goes by.
		using namespace GTPSidestep;
		const GTPSidestep::FSettings S;
		std::vector<FLimit> None;
		FVec Goes = Choose(None, 0, 170.f, {140.f, 0.f});
		Check(std::fabs(Goes.X - 140.f) < 0.01f && std::fabs(Goes.Y) < 0.01f, "alone he goes as he wants", static_cast<double>(Goes.X));
		const std::vector<FLimit> One{LimitOf({250.f, 0.f}, {140.f, 0.f}, {0.f, 0.f}, 58.f, 1.f, S)};
		Goes = Choose(One, 0, 170.f, {140.f, 0.f});
		Check(std::fabs(Goes.Y) > 20.f && Goes.X > 110.f, "somebody stands in his way: a little aside, hardly slower", static_cast<double>(Goes.Y));
		const std::vector<FLimit> Behind{LimitOf({-100.f, 0.f}, {140.f, 0.f}, {0.f, 0.f}, 58.f, 1.f, S)};
		Goes = Choose(Behind, 0, 170.f, {140.f, 0.f});
		Check(std::fabs(Goes.X - 140.f) < 0.01f, "nobody minds who stands behind him", static_cast<double>(Goes.X));
	}
	for (const float Fps : {20.f, 60.f, 144.f})
	{
		std::printf("-- %.0f frames a second\n", static_cast<double>(Fps));
		const std::vector<GTPBodySpace::FBody> Film{At(-500.f, 6.f, 140.f), At(500.f, 35.f, -130.f), At(500.f, -35.f, -130.f)};
		FSeen Seen = Watch(Film, true, 8.f, Fps);
		Check(Seen.Nearest > 50.f, "one at two abreast, as on the film: between them, the nearest", static_cast<double>(Seen.Nearest));
		Check(Seen.Sideways < 60.f, "at a stroll sideways (cm/s)", static_cast<double>(Seen.Sideways));
		Check(Seen.Still <= 0.f, "nobody stops", static_cast<double>(Seen.Still));
		Check(Seen.Shoulders > 8.f && Seen.Shoulders < 27.f, "their shoulders turn (degrees)", static_cast<double>(Seen.Shoulders));
		Seen = Watch({At(-500.f, 0.f, 140.f), At(500.f, 0.f, -130.f), At(500.f, 65.f, -130.f), At(500.f, -65.f, -130.f)}, true, 9.f, Fps);
		Check(Seen.Through == 0 && Seen.Still < 2.f, "one at the middle of three abreast: not through him, nor stuck before him", static_cast<double>(Seen.Nearest));
		Seen = Watch({At(-500.f, 30.f, 140.f), At(-500.f, -30.f, 140.f), At(500.f, 35.f, -130.f), At(500.f, -35.f, -130.f)}, true, 8.f, Fps);
		Check(Seen.Nearest > 45.f, "two abreast at two abreast", static_cast<double>(Seen.Nearest));
		Seen = Watch({At(-300.f, 0.f, 140.f), At(-235.f, 45.f, 140.f)}, true, 5.f, Fps);
		Check(Seen.Shoulders < 0.1f, "two who walk together do not go twisted", static_cast<double>(Seen.Shoulders));

		// Twenty times, 24 people across a crossing 4 m wide, half of them each way.
		FRng Rng(3);
		FSeen Now, Then;
		for (int Time = 0; Time < 20; ++Time)
		{
			std::vector<GTPBodySpace::FBody> B;
			for (int Try = 0; Try < 1000 && B.size() < 24; ++Try)
			{
				const float Way = B.size() % 2 ? 1.f : -1.f;
				const GTPBodySpace::FBody New = At(-Way * Rng.Range(200.f, 1100.f), Rng.Range(-200.f, 200.f), Way * Rng.Range(120.f, 155.f));
				bool bFree = true;
				for (const GTPBodySpace::FBody& Other : B)
				{
					bFree &= GTPBodySpace::Distance(New, Other) > 70.f;
				}
				if (bFree)
				{
					B.push_back(New);
				}
			}
			const FSeen A = Watch(B, true, 14.f, Fps), Old = Watch(B, false, 14.f, Fps);
			Now.Nearest = std::min(Now.Nearest, A.Nearest);
			Now.Through += A.Through;
			Now.Turns += A.Turns;
			Now.Still = std::max(Now.Still, A.Still);
			Then.Through += Old.Through;
			Then.Turns += Old.Turns;
		}
		Check(Now.Through == 0, "24 people both ways on a crossing, twenty times: nobody through anybody", Now.Through);
		Check(Now.Still < 6.f, "nobody held for long (s)", static_cast<double>(Now.Still));
		Check(Now.Turns * 4 < Then.Turns, "from side to side, against the push at the last moment", static_cast<double>(Now.Turns) / std::max(1, Then.Turns));
	}
	FGraph G = Town();
	FPoint Middle{36800.f, 36800.f};
	if (Count > 3)
	{
		G = FGraph();
		if (!Load(Values[1], G))
		{
			std::printf("nothing read from %s\n", Values[1]);
			return 1;
		}
		Middle = FPoint{static_cast<float>(std::atof(Values[2])), static_cast<float>(std::atof(Values[3]))};
	}
	MergeNear(G);
	SplitNear(G);
	JoinNear(G);
	FindGoals(G);
	const FSeen Before = Street(G, Middle, false, 60.f);
	const FSeen After = Street(G, Middle, true, 60.f);
	for (const FSeen* One : {&Before, &After})
	{
		std::printf("     the street, %s: %d times one through another within 25 m, the nearest %.0f cm; sideways %.0f cm/s at most, %.1f times a minute from side to side; held %.1f s at most\n",
			One == &Before ? "aside at the last moment" : "aside in time", One->Through, static_cast<double>(One->Nearest), static_cast<double>(One->Sideways),
			One->Turns / (One->Walked / 60.0), static_cast<double>(One->Still));
	}
	Check(Before.Through > 0 || Count > 3, "the street before: people go through one another", Before.Through);
	Check(After.Through == 0, "the street now: nobody does", After.Through);
	Check(After.Turns / After.Walked < 0.3 * Before.Turns / Before.Walked, "and they go from side to side less", After.Turns / After.Walked / (Before.Turns / Before.Walked));
	Check(After.Still < 4.f, "nobody is held for long (s)", static_cast<double>(After.Still));
	std::printf(Failures ? "%d FAILED\n" : "all good\n", Failures);
	return Failures ? 1 : 0;
}
