// A shopping street where people do things (GTPErrand.h): enough of them stop, meet, look at windows and read their
// phones, nobody jumps, nobody stands in another or in a bench, everybody comes back to his line.
//
//   g++ -O2 -std=c++17 -I GranTheftPraline/Source/GranTheftPraline/Public tools/pedestrians/errand_test.cpp
//       -o /tmp/errand_test && /tmp/errand_test

#include "GTPErrand.h"

#include <cmath>
#include <cstdio>
#include <vector>

using namespace GTPErrand;

namespace
{
int Failures = 0;

void Check(bool bOk, const char* What, double Value)
{
	std::printf("%s  %-78s %.2f\n", bOk ? "ok  " : "FAIL", What, Value);
	Failures += bOk ? 0 : 1;
}

GTPWalk::FGraph Street(float Length, float Width)
{
	GTPWalk::FGraph G;
	const float Ends[3] = {0.f, Length, 2.f * Length};
	for (int I = 0; I < 2; ++I)
	{
		GTPWalk::FEdge E;
		E.NodeA = I;
		E.NodeB = I + 1;
		E.Width = Width;
		E.Length = Length;
		// A bend in the middle of each.
		E.Points = {{Ends[I], 0.f}, {Ends[I] + Length * 0.5f, 150.f}, {Ends[I + 1], 0.f}};
		const float Part = std::hypot(Length * 0.5f, 150.f);
		E.Cumulative = {0.f, Part, 2.f * Part};
		E.Length = 2.f * Part;
		G.Edges.push_back(E);
	}
	G.NodeEdges = {{0}, {0, 1}, {1}};
	return G;
}

struct FPerson
{
	GTPWalk::FWalker Walker;
	FErrand Errand;
	GTPStreetThings::FAside Aside;
	GTPWalk::FPoint At;
	bool bNew = true;
	bool bPut = false;
	int Trips = 0;
};

struct FSaw
{
	double Busy = 0.0, AtFirst = 0.0, Kinds[4] = {0.0, 0.0, 0.0, 0.0};
	float Jump = 0.f, Nearest = 1.e6f, InBench = 0.f, StillAside = 0.f, OffSpot = 0.f;
	double Walked = 0.0, Blocked = 0.0;
	int LongestGroup = 0;
	FTally Tally;
};

FSaw Live(float Width, int Count, bool bWindows, unsigned Seed)
{
	const GTPWalk::FGraph G = Street(9000.f, Width);
	GTPWalk::FSettings Walking;
	Walking.PauseChancePerSecond = 0.f;
	const FSettings S;
	GTPWalk::FRng Rng(Seed);
	std::vector<FPerson> People(static_cast<std::size_t>(Count));
	for (FPerson& P : People)
	{
		GTPWalk::Place(G, P.Walker, Rng, Walking);
		GTPWalk::FPoint Way;
		GTPWalk::Locate(G, P.Walker, P.At, Way);
	}
	std::vector<GTPStreetThings::FThing> Benches;
	for (int I = 0; I < 12; ++I)
	{
		GTPStreetThings::FThing T;
		T.X = 900.f + 1450.f * static_cast<float>(I);
		T.Y = (I % 2 ? 1.f : -1.f) * Width * 0.3f;
		T.HalfLength = 90.f;
		T.HalfWidth = 30.f;
		Benches.push_back(T);
	}
	GTPStreetThings::FStore Store;
	for (int I = -1; I < 14; ++I)
	{
		for (int J = -2; J <= 1; ++J)
		{
			std::vector<GTPStreetThings::FThing> Here;
			std::copy_if(Benches.begin(), Benches.end(), std::back_inserter(Here),
				[&](const GTPStreetThings::FThing& T) { return GTPStreetThings::FStore::IndexOf(T.X) == I && GTPStreetThings::FStore::IndexOf(T.Y) == J; });
			Store.Put(I, J, Here, 0.0);
		}
	}
	const FFindWindow Window = [&](const GTPWalk::FPoint& From, const GTPWalk::FPoint&, float Side, GTPWalk::FPoint& Spot, GTPWalk::FPoint& Faces)
	{
		// Facades 1.5 m beyond the walkway, on both sides.
		const float Wall = (Side > 0.f ? -1.f : 1.f) * (Width * 0.5f + 300.f);
		Spot = {From.X, Wall + (Side > 0.f ? 85.f : -85.f)};
		Faces = {From.X, Wall};
		return bWindows;
	};
	std::vector<FGroup> Groups;
	std::vector<GTPStreetThings::FThing> Standing, Scratch;
	const GTPStreetThings::FSettings Past;
	FSaw Saw;
	const float Dt = 1.f / 60.f;
	const int Frames = 60 * 300;
	double Looks = 0.0;
	for (int Frame = 0; Frame < Frames; ++Frame)
	{
		const double Now = Frame * static_cast<double>(Dt);
		if (Frame % 12 == 0)
		{
			std::vector<FSomebody> Crowd;
			std::vector<GTPStreetThings::FThing> Things = Benches;
			Standing.clear();
			for (FPerson& P : People)
			{
				Crowd.push_back({&P.Walker, &P.Errand, &P.Aside, P.At, P.bNew, P.bNew, false});
				if (P.Errand.IsOn())
				{
					Things.push_back(AsThing(P.Errand.Spot));
				}
			}
			Decide(G, Crowd, Groups, Things, Now, 0.2f, Rng, S, Window, Saw.Tally);
			for (std::size_t I = 0; I < People.size(); ++I)
			{
				People[I].bNew = false;
				People[I].bPut = Crowd[I].bPut;
				if (People[I].Errand.IsOn() && People[I].Errand.Phase == EPhase::There)
				{
					Standing.push_back(AsThing(People[I].Errand.Spot));
				}
			}
		}
		for (FPerson& P : People)
		{
			const GTPWalk::FPoint Was = P.At;
			FMoved Moved;
			const float Pace = Walking.WalkSpeed * P.Walker.SpeedScale;
			if (Walk(G, P.Walker, P.Errand, P.Aside, Pace, Dt, S, Moved))
			{
				GTPWalk::FPoint Place, Way;
				GTPWalk::Locate(G, P.Walker, Place, Way);
				P.At = {Place.X + P.Aside.X, Place.Y + P.Aside.Y};
				if (P.Errand.IsOn() && P.Errand.Phase == EPhase::There)
				{
					Saw.OffSpot = std::max(Saw.OffSpot, GTPWalk::Distance(P.At, P.Errand.Spot));
				}
			}
			else
			{
				const GTPWalk::FStepResult R = GTPWalk::Step(G, P.Walker, Dt, Rng, Walking, false);
				GTPWalk::FPoint Place, Way, Middle, Along;
				GTPWalk::Locate(G, P.Walker, Place, Way);
				const GTPWalk::FEdge& E = G.Edges[static_cast<std::size_t>(P.Walker.Edge)];
				GTPWalk::SampleEdge(E, P.Walker.bForward ? P.Walker.S : E.Length - P.Walker.S, Middle, Along);
				const float Side = (Place.X - Middle.X) * Way.Y - (Place.Y - Middle.Y) * Way.X;
				GTPStreetThings::Step(Store, P.Aside, Place, Way, R.Speed, Side, E.Width * 0.5f, Dt, Past, Scratch, &Standing);
				P.At = {Place.X + P.Aside.X, Place.Y + P.Aside.Y};
				Saw.Walked += 1.0;
				Saw.Blocked += P.Aside.bNoWay ? 1.0 : 0.0;
				for (const GTPStreetThings::FThing& T : Benches)
				{
					Saw.InBench += GTPStreetThings::Within(T, P.At.X, P.At.Y, 5.f) ? 1.f : 0.f;
				}
			}
			const bool bPut = P.bPut;
			P.bPut = false;
			if (Frame > 0 && !bPut)
			{
				Saw.Jump = std::max(Saw.Jump, GTPWalk::Distance(P.At, Was));
			}
		}
		if (Frame % 60 == 1)
		{
			double Busy = 0.0;
			for (std::size_t I = 0; I < People.size(); ++I)
			{
				const FErrand& E = People[I].Errand;
				if (!E.IsOn() || E.Phase != EPhase::There)
				{
					continue;
				}
				Busy += 1.0;
				Saw.Kinds[static_cast<int>(E.Kind)] += 1.0;
				for (std::size_t J = 0; J < I; ++J)
				{
					if (People[J].Errand.IsOn() && People[J].Errand.Phase == EPhase::There)
					{
						Saw.Nearest = std::min(Saw.Nearest, GTPWalk::Distance(People[I].At, People[J].At));
					}
				}
			}
			Saw.AtFirst = Frame == 1 ? Busy / Count : Saw.AtFirst;
			Saw.Busy += Busy / Count;
			Looks += 1.0;
		}
	}
	Saw.Busy /= Looks;
	for (double& Kind : Saw.Kinds)
	{
		Kind /= Looks * Count;
	}
	// Then nobody begins anything more: a minute later they are all back on their lines.
	for (int Frame = 0; Frame < 60 * 150; ++Frame)
	{
		for (FPerson& P : People)
		{
			FMoved Moved;
			P.Errand.Left = std::min(P.Errand.Left, 60.f);
			if (!Walk(G, P.Walker, P.Errand, P.Aside, 140.f, Dt, S, Moved))
			{
				const GTPWalk::FStepResult R = GTPWalk::Step(G, P.Walker, Dt, Rng, Walking, false);
				GTPWalk::FPoint Place, Way;
				GTPWalk::Locate(G, P.Walker, Place, Way);
				GTPStreetThings::Step(GTPStreetThings::FStore(), P.Aside, Place, Way, R.Speed, 0.f, Width * 0.5f, Dt, Past, Scratch);
			}
		}
	}
	for (const FPerson& P : People)
	{
		Saw.StillAside = std::max(Saw.StillAside, std::fabs(P.Aside.X) + std::fabs(P.Aside.Y));
	}
	return Saw;
}
} // namespace

int main()
{
	double Busy = 0.0, First = 0.0;
	for (unsigned Seed = 1; Seed <= 4; ++Seed)
	{
		const float Width = Seed % 2 ? 900.f : 500.f;
		const FSaw Saw = Live(Width, 70, true, Seed);
		std::printf("street %.0f cm wide: at something %.0f %% (window %.0f, phone %.0f, talk %.0f), %.0f %% as the street is filled; begun: %d windows, %d phones, %d groups of %d, %d found no place; no way past %.2f %%\n", Width,
			100.0 * Saw.Busy, 100.0 * Saw.Kinds[1], 100.0 * Saw.Kinds[2], 100.0 * Saw.Kinds[3], 100.0 * Saw.AtFirst, Saw.Tally.Window, Saw.Tally.Phone, Saw.Tally.Groups, Saw.Tally.Talk, Saw.Tally.NoPlace,
			100.0 * Saw.Blocked / Saw.Walked);
		Busy += Saw.Busy / 4.0;
		First += Saw.AtFirst / 4.0;
		Check(Saw.Jump < 7.f, "nobody jumps: the most in a frame (cm)", Saw.Jump);
		Check(Saw.Nearest > 55.f, "nobody stands in another (cm between the nearest two)", Saw.Nearest);
		// A corner is still brushed now and then, between somebody who stands and a bench: a few steps in five minutes.
		Check(Saw.InBench < 1.e-4 * Saw.Walked, "next to nobody walks through a bench (seconds, of 70 people in five minutes)", Saw.InBench / 60.0);
		Check(Saw.OffSpot < 1.f, "who is there stands on his spot (cm off)", Saw.OffSpot);
		Check(Saw.StillAside < 1.f, "everybody comes back to his line (cm off)", Saw.StillAside);
		Check(Saw.Kinds[1] > 0.03 && Saw.Kinds[2] > 0.03 && Saw.Kinds[3] > 0.08, "windows, phones and talk are all there", Saw.Kinds[3]);
	}
	Check(Busy > 0.30 && Busy < 0.55, "a third to a half of the street is at something", Busy);
	Check(First > 0.25, "and from the first frame", First);

	// Somebody new is put before a window at once only where the player does not see the spot.
	for (const bool bHidden : {true, false})
	{
		const GTPWalk::FGraph G = Street(9000.f, 500.f);
		GTPWalk::FRng Rng(5);
		int Put = 0;
		for (int I = 0; I < 200; ++I)
		{
			GTPWalk::FWalker W;
			W.Edge = 0;
			W.S = 3000.f;
			FErrand E;
			GTPStreetThings::FAside Aside;
			std::vector<FSomebody> Crowd(1);
			Crowd[0].Walker = &W;
			Crowd[0].Errand = &E;
			Crowd[0].Aside = &Aside;
			Crowd[0].At = {3000.f, 100.f};
			Crowd[0].bUnseen = Crowd[0].bNew = true;
			std::vector<FGroup> Groups;
			std::vector<GTPStreetThings::FThing> Things;
			FTally Tally;
			Decide(G, Crowd, Groups, Things, 0.0, 0.2f, Rng, FSettings(), [](const GTPWalk::FPoint&, const GTPWalk::FPoint&, float, GTPWalk::FPoint&, GTPWalk::FPoint&) { return false; }, Tally, nullptr,
				[bHidden](const GTPWalk::FPoint&) { return bHidden; });
			Put += Crowd[0].bPut ? 1 : 0;
		}
		Check(bHidden ? Put > 5 : Put == 0, bHidden ? "who has just come is at something at once, out of sight" : "...and never before the player's eyes", Put);
	}

	const FSaw Narrow = Live(180.f, 40, false, 9);
	Check(Narrow.Tally.Groups == 0 && Narrow.Tally.Window == 0, "nobody blocks a narrow pavement to talk", Narrow.Tally.Groups);
	Check(Narrow.Jump < 7.f, "narrow: nobody jumps (cm)", Narrow.Jump);

	// Something comes before it: a shot, a car.
	const GTPWalk::FGraph G = Street(9000.f, 500.f);
	GTPWalk::FWalker W;
	W.Edge = 0;
	W.S = 2000.f;
	FErrand E;
	GTPStreetThings::FAside Aside;
	const FSettings S;
	GTPWalk::FPoint Way;
	const GTPWalk::FPoint Spot = PointBy(G, W, 0.f, 200.f, Way);
	GTPWalk::FPoint Place;
	GTPWalk::Locate(G, W, Place, Way);
	Begin(E, EKind::Phone, Place, Spot, {0.f, 0.f}, 30.f, true, Aside, S);
	FMoved Moved;
	Check(Walk(G, W, E, Aside, 140.f, 0.016f, S, Moved) && Moved.Speed == 0.f, "he stands at his errand", Moved.Speed);
	W.FleeTimeLeft = 3.f;
	Check(!Walk(G, W, E, Aside, 140.f, 0.016f, S, Moved) && !E.IsOn() && E.RestLeft > 0.f, "who runs away has no errand any more", E.RestLeft);

	int Turns = 0, Out = 0;
	for (double Now = 0.0; Now < 60.0; Now += 0.1)
	{
		const int Speaks = WhoSpeaks(2, 3, Now);
		Turns += Speaks != WhoSpeaks(2, 3, Now + 0.1) ? 1 : 0;
		Out += Speaks < 0 || Speaks > 1 ? 1 : 0;
	}
	Check(Out == 0 && Turns >= 10, "they speak in turn (changes a minute)", Turns);
	double Bags = 0.0, Phones = 0.0;
	for (int I = 0; I < 1000; ++I)
	{
		const FWays Ways = WaysOf((static_cast<float>(I) + 0.5f) / 1000.f);
		Bags += Ways.bBag ? 0.1 : 0.0;
		Phones += Ways.Walking == GTPArms::EGesture::ReadPhone || Ways.Walking == GTPArms::EGesture::Call ? 0.1 : 0.0;
	}
	Check(Bags > 20.0 && Bags < 28.0, "bags (% of people)", Bags);
	Check(Phones > 12.0 && Phones < 20.0, "phones while walking (% of people)", Phones);
	// Who waits at a crossing: ten people in rows of any width have five ways at least, and nobody that of who stands by him.
	int Fewest = WaysToWait, Beside = 0;
	for (int End = 0; End < 30; ++End)
	{
		for (int Columns = 1; Columns <= 4; ++Columns)
		{
			std::vector<GTPArms::EGesture> Seen;
			for (int Slot = 0; Slot < 10; ++Slot)
			{
				const GTPArms::EGesture Way = WaitsWith(End, Slot, false);
				if (std::find(Seen.begin(), Seen.end(), Way) == Seen.end())
				{
					Seen.push_back(Way);
				}
				Beside += (Slot % Columns != Columns - 1 && WaitsWith(End, Slot + 1, false) == Way) || WaitsWith(End, Slot + Columns, false) == Way ? 1 : 0;
			}
			Fewest = std::min(Fewest, static_cast<int>(Seen.size()));
		}
	}
	Check(Fewest >= 5, "ten who wait: ways to hold their hands", Fewest);
	Check(Beside == 0, "...nobody that of who stands beside or behind him", Beside);
	int TwoHanded = 0;
	for (int Slot = 0; Slot < WaysToWait; ++Slot)
	{
		const GTPArms::EGesture Way = WaitsWith(0, Slot, true);
		TwoHanded += GTPArms::IsRest(Way) || Way == GTPArms::EGesture::Pockets ? 1 : 0;
	}
	Check(TwoHanded == 0, "who carries a bag uses his other hand only", TwoHanded);
	// The camera is 3 m behind the player: nobody stops by either, nor between them; 5 m before him they may.
	{
		const GTPWalk::FPoint Player{0.f, 0.f}, Eye{-300.f, 40.f};
		Check(IsInPlayersWay({-150.f, -170.f}, Player, Eye, 350.f), "by the player, beside the camera", 0);
		Check(IsInPlayersWay({-560.f, 0.f}, Player, Eye, 350.f), "right behind the camera", 0);
		Check(!IsInPlayersWay({500.f, 0.f}, Player, Eye, 350.f), "5 m before the player", 0);
		Check(!IsInPlayersWay({-150.f, -170.f}, Player, Eye, 0.f), "switched off", 0);
		Check(IsInPlayersWay({100.f, 0.f}, Player, Player, 350.f), "the camera in his eyes", 0);
	}
	std::printf(Failures ? "%d FAILED\n" : "all good\n", Failures);
	return Failures ? 1 : 0;
}
