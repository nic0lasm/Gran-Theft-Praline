// Passers-by let each other pass where their ways meet (GTPWalkFlow.h): as many people as the game puts round the
// player, watched with and without it.
// g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/pedestrians/walk_flow_test.cpp
// With the walkways of a map, round a place of it (cm): ./walk_flow_test <Map>.walkways.csv [x y]

#include "GTPWalkFlow.h"
#include "walk_town.h"

static int Failures = 0;

static void Check(bool bOk, const char* What, double Value)
{
	std::printf("%s %s (%.3f)\n", bOk ? "ok  " : "FAIL", What, Value);
	Failures += bOk ? 0 : 1;
}

struct FSeen
{
	double InOneAnother = 0.0; // part of the time somebody is within 45 cm of somebody else, %
	double Packed = 0.0;       // part of the time somebody has three others within 1.5 m, %
	double Pace = 0.0;         // the part of his pace he goes at, on average
	double Slow = 0.0;         // part of the time under half his pace, %
	double Longest = 0.0;      // the longest time under half his pace, s
};

static FSeen Watch(const FGraph& G, FPoint Middle, bool bFlow)
{
	constexpr int People = 300;
	const float Dt = 1.f / 30.f;
	FSettings S;
	S.bPurpose = true;
	const GTPWalkFlow::FSettings Flow;
	FRng Rng(77);
	std::vector<FWalker> Walkers(People);
	std::vector<GTPWalkFlow::FPerson> Look(People);
	std::vector<float> SlowFor(People, 0.f);
	const auto PutNear = [&](FWalker& W)
	{
		for (int Try = 0; Try < 4000; ++Try)
		{
			Place(G, W, Rng, S);
			FPoint At, Way;
			Locate(G, W, At, Way);
			if (Distance(At, Middle) < 12000.f)
			{
				return;
			}
		}
	};
	for (FWalker& W : Walkers)
	{
		PutNear(W);
	}
	FSeen Out;
	long Looks = 0, Times = 0;
	for (int Now = 0; Now < 30 * 240; ++Now)
	{
		const bool bLook = Now % 3 == 0;
		for (int I = 0; I < People; ++I)
		{
			FWalker& W = Walkers[static_cast<size_t>(I)];
			GTPWalkFlow::FPerson& P = Look[static_cast<size_t>(I)];
			LookAhead(G, W, Rng, S);
			const bool bMoves = Step(G, W, Dt, Rng, S, false).bMoving;
			const FPoint Was = P.At;
			FPoint Way;
			Locate(G, W, P.At, Way);
			if (Distance(P.At, Middle) > 14000.f)
			{
				PutNear(W);
				Locate(G, W, P.At, Way);
			}
			float Speed = 0.f;
			P.Way = bMoves ? WayGone(Was, P.At, Way, Dt, Speed) : Way;
			P.Pace = S.WalkSpeed * W.SpeedScale;
			P.bWalks = bMoves;
			P.Part = W.Yield;
			P.Given = W.Given;
			Out.Pace += W.Yield;
			Out.Slow += W.Yield < 0.5f ? 1.0 : 0.0;
			SlowFor[static_cast<size_t>(I)] = W.Yield < 0.5f ? SlowFor[static_cast<size_t>(I)] + Dt : 0.f;
			Out.Longest = std::max(Out.Longest, static_cast<double>(SlowFor[static_cast<size_t>(I)]));
			++Times;
		}
		if (!bLook)
		{
			continue;
		}
		if (bFlow)
		{
			GTPWalkFlow::Look(Look, 3.f * Dt, Flow);
			for (int I = 0; I < People; ++I)
			{
				GTPWalkFlow::Follow(G, Walkers[static_cast<size_t>(I)], Look[static_cast<size_t>(I)]);
			}
		}
		for (int I = 0; I < People && Now > 30 * 20; ++I)
		{
			int Close = 0, Beside = 0;
			for (int J = 0; J < People; ++J)
			{
				const float Apart = I == J ? 1e6f : Distance(Look[static_cast<size_t>(I)].At, Look[static_cast<size_t>(J)].At);
				Close += Apart < 45.f ? 1 : 0;
				Beside += Apart < 150.f ? 1 : 0;
			}
			Out.InOneAnother += Close > 0 ? 1.0 : 0.0;
			Out.Packed += Beside >= 3 ? 1.0 : 0.0;
			++Looks;
		}
	}
	Out.InOneAnother *= 100.0 / static_cast<double>(Looks);
	Out.Packed *= 100.0 / static_cast<double>(Looks);
	Out.Pace /= static_cast<double>(Times);
	Out.Slow *= 100.0 / static_cast<double>(Times);
	std::printf("     %s: within 45 cm of somebody %.2f %% of the time, three others within 1.5 m %.2f %%; pace %.2f, under half of it %.1f %% of the time and %.1f s at most\n",
		bFlow ? "they let each other pass" : "each on his own", Out.InOneAnother, Out.Packed, Out.Pace, Out.Slow, Out.Longest);
	return Out;
}

int main(int Count, char** Values)
{
	// Two whose ways cross, one of whom will be there first; two one behind the other.
	{
		const GTPWalkFlow::FSettings S;
		std::vector<GTPWalkFlow::FPerson> Two(2);
		Two[0].At = {-200.f, 0.f};
		Two[0].Way = {1.f, 0.f};
		Two[1].At = {0.f, -240.f};
		Two[1].Way = {0.f, 1.f};
		Two[0].Pace = Two[1].Pace = 140.f;
		Two[0].bWalks = Two[1].bWalks = true;
		Check(GTPWalkFlow::PartFor(Two[0], Two[1], true, S) > 0.99f, "who will be there first goes on", GTPWalkFlow::PartFor(Two[0], Two[1], true, S));
		Check(GTPWalkFlow::PartFor(Two[1], Two[0], false, S) < 0.5f, "the other lets him through", GTPWalkFlow::PartFor(Two[1], Two[0], false, S));
		Two[1].At = {-120.f, 10.f};
		Two[1].Way = {1.f, 0.f};
		Two[1].Pace = 100.f;
		Check(GTPWalkFlow::PartFor(Two[0], Two[1], true, S) < 0.75f, "behind somebody slower he slows down", GTPWalkFlow::PartFor(Two[0], Two[1], true, S));
		Check(GTPWalkFlow::PartFor(Two[1], Two[0], false, S) > 0.99f, "who is followed goes on", GTPWalkFlow::PartFor(Two[1], Two[0], false, S));
		// Together (GTPPairs.h) the one behind does not mind the other; somebody who crosses holds up both.
		Two[0].Pair = Two[1].Pair = 3;
		GTPWalkFlow::Look(Two, 0.5f, S);
		Check(Two[0].Part > 0.99f && Two[1].Part > 0.99f && Two[0].Past == 0.f, "two who walk together do not mind each other", Two[0].Part);
		std::vector<GTPWalkFlow::FPerson> Three(3);
		Three[0] = Two[0];
		Three[0].At = {-200.f, 0.f};
		Three[1] = Two[0];
		Three[1].At = {-200.f, -700.f};
		Three[2].At = {0.f, 170.f};
		Three[2].Way = {0.f, -1.f};
		Three[2].Pace = 140.f;
		Three[2].bWalks = true;
		GTPWalkFlow::Look(Three, 0.1f, S);
		Check(Three[0].Part < 0.99f && std::fabs(Three[0].Part - Three[1].Part) < 0.001f, "what holds up one holds up both", Three[0].Part);
	}
	FGraph G = Town();
	FPoint Middle{36800.f, 36800.f};
	if (Count > 1)
	{
		G = FGraph();
		if (!Load(Values[1], G))
		{
			std::printf("nothing read from %s\n", Values[1]);
			return 1;
		}
		Middle = Count > 3 ? FPoint{static_cast<float>(std::atof(Values[2])), static_cast<float>(std::atof(Values[3]))} : G.Edges[0].Points[0];
	}
	MergeNear(G);
	SplitNear(G);
	JoinNear(G);
	FindGoals(G);
	const FSeen Before = Watch(G, Middle, false);
	const FSeen After = Watch(G, Middle, true);
	Check(After.InOneAnother < Before.InOneAnother * 0.6, "in one another, against each on his own", After.InOneAnother / Before.InOneAnother);
	Check(After.Packed < Before.Packed * 0.8, "packed, against each on his own", After.Packed / Before.Packed);
	Check(After.Pace > 0.85, "the pace they keep", After.Pace);
	Check(After.Longest < 5.0, "nobody is held for long (s)", After.Longest);
	std::printf(Failures ? "%d FAILED\n" : "all good\n", Failures);
	return Failures ? 1 : 0;
}
