// Whoever runs from the player runs away from him (GTPWalkLogic.h, FSettings::bFleeWise): a shot is fired in a street,
// the people round it run and frighten others, and the hero stands there or runs after one of them.
// g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/pedestrians/flee_test.cpp
// With the walkways of a map: ./flee_test <Map>.walkways.csv

#include "walk_town.h"

#include <algorithm>

static int Failures = 0;

static void Check(bool bOk, const char* What, double Value)
{
	std::printf("%s %s (%.3f)\n", bOk ? "ok  " : "FAIL", What, Value);
	Failures += bOk ? 0 : 1;
}

struct FSeen
{
	int Ran = 0;
	int ComesNear = 0;   // ran up to him: came within 2.5 m of him from further than 4 m, on a way that led towards him
	int Stood = 0;       // times somebody stood because every way went through him
	int Turns = 0;       // times somebody turned round while he ran
	double Further = 0.0; // how much further from him they are after eight seconds (m)
};

static FSeen Shots(const FGraph& G, bool bWise, bool bChases)
{
	constexpr int People = 40, Shots = 300;
	const float Dt = 1.f / 30.f;
	FSettings S;
	S.bPurpose = true;
	S.bBrake = true;
	S.bFleeWise = bWise;
	S.FleeSeconds = 6.f;
	FRng Rng(4242);
	FSeen Out;
	for (int Shot = 0; Shot < Shots; ++Shot)
	{
		// The hero is on a walkway like everybody.
		FWalker HeroWalks;
		Place(G, HeroWalks, Rng, S);
		FPoint Hero, HeroWay;
		Locate(G, HeroWalks, Hero, HeroWay);
		std::vector<FWalker> Crowd;
		for (int Try = 0; Try < 60000 && Crowd.size() < static_cast<size_t>(People); ++Try)
		{
			FWalker W;
			Place(G, W, Rng, S);
			FPoint At, Way;
			Locate(G, W, At, Way);
			if (Distance(At, Hero) < 2500.f && Distance(At, Hero) > 150.f)
			{
				Crowd.push_back(W);
			}
		}
		const size_t Count = Crowd.size();
		std::vector<FPoint> At(Count);
		std::vector<float> Start(Count), Nearest(Count, 1e9f);
		std::vector<bool> Ran(Count, false), Far(Count, false), Told(Count, false), Up(Count, false), Was(Count, true);
		for (size_t I = 0; I < Count; ++I)
		{
			FPoint Way;
			Locate(G, Crowd[I], At[I], Way);
			Start[I] = Distance(At[I], Hero);
			if (Start[I] < 1200.f)
			{
				Flee(G, Crowd[I], Hero, S);
			}
			Was[I] = Crowd[I].bForward;
		}
		for (int Frame = 0; Frame < 30 * 8; ++Frame)
		{
			if (bChases && Count > 0)
			{
				const float To = Distance(At[0], Hero);
				if (To > 150.f)
				{
					Hero.X += (At[0].X - Hero.X) / To * 400.f * Dt;
					Hero.Y += (At[0].Y - Hero.Y) / To * 400.f * Dt;
				}
			}
			for (size_t I = 0; I < Count; ++I)
			{
				FWalker& W = Crowd[I];
				if (bWise && W.FleeTimeLeft > 0.f && Distance(W.Threat, Hero) < 500.f)
				{
					W.Threat = Hero; // as the crowd does
				}
				const bool bRunsNow = W.FleeTimeLeft > 0.f;
				const int EdgeWas = W.Edge;
				Step(G, W, Dt, Rng, S, false);
				Out.Turns += bRunsNow && EdgeWas == W.Edge && W.bForward != Was[I] ? 1 : 0;
				Out.Stood += bRunsNow && W.Pause > 0.f && W.PauseKind == EPause::Gawk ? 1 : 0;
				Was[I] = W.bForward;
				FPoint Way;
				Locate(G, W, At[I], Way);
				const float Away = Distance(At[I], Hero);
				if (bRunsNow)
				{
					Ran[I] = true;
					Far[I] = Far[I] || Away > 400.f;
					// Whom he catches up with did not run to him.
					const bool bTowards = (Hero.X - At[I].X) * Way.X + (Hero.Y - At[I].Y) * Way.Y > 0.5f * Away;
					Up[I] = Away < 400.f ? Up[I] || bTowards : false;
					Nearest[I] = Far[I] && Up[I] ? std::min(Nearest[I], Away) : Nearest[I];
				}
				if (bRunsNow && !Told[I])
				{
					Told[I] = true;
					for (size_t Other = 0; Other < Count; ++Other)
					{
						if (Other != I && Distance(At[Other], At[I]) < S.PanicRadius)
						{
							CatchPanic(G, Crowd[Other], W.Generation, At[I], S, Rng, &W.Threat);
							Was[Other] = Crowd[Other].bForward;
						}
					}
				}
			}
		}
		for (size_t I = bChases ? 1 : 0; I < Count; ++I)
		{
			Out.Ran += Ran[I] ? 1 : 0;
			Out.ComesNear += Ran[I] && Nearest[I] < 250.f ? 1 : 0;
			Out.Further += Ran[I] ? static_cast<double>(Distance(At[I], Hero) - Start[I]) / 100.0 : 0.0;
		}
	}
	Out.Further /= std::max(1, Out.Ran);
	return Out;
}

int main(int Count, char** Values)
{
	FGraph G;
	if (Count > 1)
	{
		if (!Load(Values[1], G))
		{
			std::printf("no walkways in %s\n", Values[1]);
			return 1;
		}
	}
	else
	{
		G = Town();
	}
	MergeNear(G);
	JoinNear(G);
	FindGoals(G);
	for (int Chases = 0; Chases < 2; ++Chases)
	{
		const FSeen Before = Shots(G, false, Chases == 1), Now = Shots(G, true, Chases == 1);
		const auto Share = [](const FSeen& Seen) { return 100.0 * Seen.ComesNear / std::max(1, Seen.Ran); };
		std::printf("the hero %s: %d then %d run; %.1f then %.1f %% of them pass within 2.5 m of him; %.1f then %.1f m further off after 8 s; %d turns, %d stand\n",
			Chases ? "runs after one of them" : "stands there", Before.Ran, Now.Ran, Share(Before), Share(Now), Before.Further, Now.Further, Now.Turns, Now.Stood);
		// Running at 4 m/s he catches some up at a corner, whichever way they turn.
		Check(Share(Now) < (Chases ? 0.6 : 0.2) * Share(Before), "hardly anybody runs up to him", Share(Now));
		Check(Now.Further > Before.Further, "they end further off than before", Now.Further - Before.Further);
		Check(Now.Turns < Now.Ran / 5, "they do not run to and fro", static_cast<double>(Now.Turns) / std::max(1, Now.Ran));
	}
	{
		// A dead end with him at its mouth: nobody runs through him, and who is beside him already does get away.
		FGraph Alley;
		Alley.Edges.push_back(Straight(0, 1, {0.f, 0.f}, {2000.f, 0.f}, EKind::Sidewalk));
		Alley.Edges.push_back(Straight(1, 2, {2000.f, 0.f}, {8000.f, 0.f}, EKind::Sidewalk));
		Alley.Finalize();
		FSettings S;
		S.bFleeWise = true;
		FRng Rng(5);
		FWalker W;
		W.Edge = 0;
		W.bForward = true;
		W.S = 1000.f;
		Flee(Alley, W, {1600.f, 0.f}, S);
		float Nearest = 1e9f;
		for (int Frame = 0; Frame < 30 * 10; ++Frame)
		{
			if (W.FleeTimeLeft <= 0.f && W.Pause <= 0.f)
			{
				Flee(Alley, W, {1600.f, 0.f}, S);
			}
			Step(Alley, W, 1.f / 30.f, Rng, S, false);
			FPoint At, Way;
			Locate(Alley, W, At, Way);
			Nearest = std::min(Nearest, Distance(At, {1600.f, 0.f}));
		}
		Check(Nearest > 500.f, "in a dead end nobody runs through him", static_cast<double>(Nearest));
		W = FWalker();
		W.Edge = 0;
		W.S = 1500.f;
		Flee(Alley, W, {1400.f, 0.f}, S);
		Check(W.FleeTimeLeft > 0.f && W.bForward, "beside him he runs, and away", static_cast<double>(W.FleeTimeLeft));
	}
	std::printf("%d failures\n", Failures);
	return Failures == 0 ? 0 : 1;
}
