// Nobody stops on the road, and nobody stays between two cars (GTPRoadway.h, GTPErrand.h, GTPRoundCar.h).
// g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/pedestrians/roadway_test.cpp
// With the walkways and the lanes of a map: ./roadway_test <Map>.walkways.csv <Map>.lanes.csv

#include "GTPErrand.h"
#include "GTPRoadway.h"
#include "GTPRoundCar.h"
#include "walk_town.h"

static int Failures = 0;

static void Check(bool bOk, const char* What, double Value)
{
	std::printf("%s %s (%.2f)\n", bOk ? "ok  " : "FAIL", What, Value);
	Failures += bOk ? 0 : 1;
}

struct FSeen
{
	int People = 0;
	int Over = 0;          // are on the other side at the end
	double Still = 0.0;    // the longest somebody stood without a break, s
	float Deepest = 0.f;   // the furthest anybody was seen within a car, cm
	float Jump = 0.f;      // the longest step in one frame, cm/s
	int Turns = 0;
};

/** People over a crossing 14 m long, cars on it, and the player perhaps; as the game does it, with and without the way round. */
static FSeen Cross(const std::vector<FCarBox>& Cars, bool bRound, float Seconds, const GTPStreetThings::FThing* Player = nullptr, float LeavesAfter = 1.e9f, bool bDrives = false)
{
	constexpr float Dt = 1.f / 30.f;
	FGraph G;
	const auto Way = [&G](int A, int B, EKind Kind, FPoint From, FPoint To) { G.Edges.push_back(Straight(A, B, From, To, Kind)); G.Edges.back().Width = 200.f; };
	Way(0, 1, EKind::Sidewalk, {-2500.f, -700.f}, {0.f, -700.f});
	Way(1, 2, EKind::Crossing, {0.f, -700.f}, {0.f, 700.f});
	Way(2, 3, EKind::Sidewalk, {0.f, 700.f}, {2500.f, 700.f});
	G.Finalize();
	GTPRoadway::FLanes Lanes;
	Lanes.Add({-3000.f, -350.f}, {3000.f, -350.f}, 350.f);
	Lanes.Add({-3000.f, 350.f}, {3000.f, 350.f}, 350.f);
	FSeen Out;
	for (unsigned Draw = 1; Draw <= 24; ++Draw)
	{
		FRng Rng(Draw * 91u);
		FSettings S;
		S.bPurpose = false;
		S.PauseChancePerSecond = 0.f;
		FSettings Road = S;
		Road.CarWaitSeconds = 1.e6f;
		FWalker W;
		W.Edge = 1;
		W.S = 40.f;
		W.SpeedScale = Rng.Range(0.85f, 1.15f);
		W.Lateral = W.LateralTarget = Rng.Range(-90.f, 90.f);
		GTPRoundCar::FRound R;
		GTPStreetThings::FAside Aside;
		GTPRoundCar::FTally Tally;
		FPoint Was, Unused;
		Locate(G, W, Was, Unused);
		double Still = 0.0;
		bool bOver = false;
		std::vector<FCarBox> Going = Cars;
		std::vector<float> Waited(Cars.size(), 0.f);
		for (float T = 0.f; T < Seconds && !bOver; T += Dt)
		{
			// Their drivers wait for whoever is in front of them, come on at a walk after 6 s, and drive off otherwise.
			for (std::size_t Car = 0; bDrives && Car < Going.size(); ++Car)
			{
				const float DX = Was.X - Going[Car].Center.X, DY = Was.Y - Going[Car].Center.Y;
				const float Nose = DX * Going[Car].Forward.X + DY * Going[Car].Forward.Y - Going[Car].HalfLength;
				const bool bHeld = Nose > -30.f && Nose < (Going[Car].bComes ? 60.f : 400.f) && std::fabs(DY * Going[Car].Forward.X - DX * Going[Car].Forward.Y) < 150.f;
				Waited[Car] = bHeld || Going[Car].bComes ? Waited[Car] + Dt : 0.f;
				Going[Car].bComes = Waited[Car] > 6.f && Waited[Car] < 16.f;
				const float Goes = bHeld || T < 2.f ? 0.f : Going[Car].bComes ? 60.f * Dt : 120.f * Dt;
				Going[Car].Center.X += Going[Car].Forward.X * Goes;
				Going[Car].Center.Y += Going[Car].Forward.Y * Goes;
			}
			const std::vector<FCarBox> Now = T < LeavesAfter ? Going : std::vector<FCarBox>();
			std::vector<GTPStreetThings::FThing> Things;
			for (const FCarBox& Car : Now)
			{
				Things.push_back(GTPRoundCar::AsThing(Car, S));
			}
			if (Player)
			{
				Things.push_back(*Player);
			}
			GTPRoundCar::FMoved Moved;
			const auto MayGo = [&](const FPoint& P) { return Lanes.IsOn(P, 100.f); };
			const float Turned = W.bForward ? 1.f : -1.f;
			const bool bAtIt = bRound && GTPRoundCar::Take(G, W, R, Aside, Things, MayGo, S.WalkSpeed * W.SpeedScale, Dt, GTPRoundCar::FSettings(), Moved, Tally);
			FPoint Beside{Aside.X, Aside.Y};
			const bool bOut = !bAtIt && (W.bOut || W.AtCarTime > 0.f || std::any_of(Now.begin(), Now.end(), [](const FCarBox& Car) { return Car.bComes; })) && StepOutOfWay(G, W, Now.data(), static_cast<int>(Now.size()), S, Dt, &Beside);
			Aside.X = Beside.X;
			Aside.Y = Beside.Y;
			if (!bAtIt && !bOut)
			{
				const FSettings& Rule = bRound ? Road : S;
				EAround Around = EAround::Clear;
				for (const FCarBox& Car : Now)
				{
					Around = AvoidBox(G, W, Car, Rule, Dt);
					if (Around == EAround::Wait)
					{
						break;
					}
				}
				W.BlockedTime = bRound && Around != EAround::Wait ? std::max(0.f, W.BlockedTime - Dt) : W.BlockedTime;
				const FWalker Before = W;
				if (Around != EAround::Wait)
				{
					Step(G, W, Dt, Rng, S, false);
				}
				bool bHeld = false;
				for (const FCarBox& Car : Now)
				{
					bHeld |= HoldOutOfCar(G, W, Before, Car, S, Dt);
				}
				W.HeldTime = bHeld ? W.HeldTime + Dt : std::max(0.f, W.HeldTime - Dt);
				if (bHeld && W.HeldTime >= Rule.CarWaitSeconds)
				{
					W.HeldTime = 0.f;
					TurnBack(G, W);
				}
				Aside.X -= std::max(-2.f, std::min(2.f, Aside.X));
				Aside.Y -= std::max(-2.f, std::min(2.f, Aside.Y));
			}
			Out.Turns += W.Edge == 1 && (W.bForward ? 1.f : -1.f) * Turned < 0.f ? 1 : 0;
			FPoint At;
			Locate(G, W, At, Unused);
			At.X += Aside.X;
			At.Y += Aside.Y;
			const float Gone = Distance(At, Was) / Dt;
			Was = At;
			Out.Jump = std::max(Out.Jump, Gone);
			Still = Gone < 15.f ? Still + static_cast<double>(Dt) : 0.0;
			Out.Still = std::max(Out.Still, Still);
			for (const FCarBox& Car : Now)
			{
				Out.Deepest = std::max(Out.Deepest, DepthInCar(Car, At, 0.f));
			}
			bOver = W.Edge == 2 || (W.Edge == 1 && W.bForward && W.S > 1390.f);
		}
		++Out.People;
		Out.Over += bOver ? 1 : 0;
	}
	return Out;
}

static FCarBox CarAt(float X, float Y, float Turn = 0.f)
{
	FCarBox Car;
	Car.Center = {X, Y};
	Car.Forward = {std::cos(Turn), std::sin(Turn)};
	return Car;
}

static bool LoadLanes(const char* Path, GTPRoadway::FLanes& Out)
{
	std::ifstream File(Path);
	std::string Line;
	std::getline(File, Line);
	std::vector<std::vector<FPoint>> All;
	std::vector<std::string> Nexts;
	while (std::getline(File, Line))
	{
		std::vector<std::string> Fields;
		std::stringstream Row(Line);
		for (std::string Field; std::getline(Row, Field, ',');)
		{
			Fields.push_back(Field);
		}
		if (Fields.size() < 6)
		{
			continue;
		}
		const float Half = std::max(static_cast<float>(std::atof(Fields[4].c_str())), 2.5f) * 50.f;
		std::vector<FPoint>& Points = All.emplace_back();
		std::stringstream Cells(Fields[5]);
		for (std::string Point; std::getline(Cells, Point, ';');)
		{
			FPoint P;
			if (std::sscanf(Point.c_str(), "%f %f", &P.X, &P.Y) == 2)
			{
				Points.push_back(P);
			}
		}
		for (std::size_t I = 1; I < Points.size(); ++I)
		{
			Out.Add(Points[I - 1], Points[I], Half);
		}
		Nexts.push_back(Fields.size() > 6 ? Fields[6] : std::string());
	}
	for (std::size_t I = 0; I < All.size(); ++I)
	{
		std::stringstream Next(Nexts[I]);
		for (std::size_t To = 0; Next >> To;)
		{
			if (To < All.size() && !All[I].empty() && !All[To].empty())
			{
				GTPRoadway::AddLink(Out, All[I].back(), All[To].front());
			}
		}
	}
	return Out.Num() > 0;
}

/** People put and stopped all over the walkways for a while: how many stood at something, and how many of them on the road. */
static void Stop(const FGraph& G, const GTPRoadway::FLanes& Lanes, bool bNew, int& Stood, int& OnRoad)
{
	FRng Rng(5);
	GTPErrand::FSettings S;
	FSettings Walk;
	Walk.bPurpose = true;
	GTPErrand::FTally Tally;
	const GTPErrand::FFindWindow None = [](const FPoint&, const FPoint&, float, FPoint&, FPoint&) { return false; };
	Stood = OnRoad = 0;
	for (int Time = 0; Time < 60; ++Time)
	{
		std::vector<FWalker> W(300);
		std::vector<GTPErrand::FErrand> E(W.size());
		std::vector<GTPStreetThings::FAside> A(W.size());
		std::vector<GTPErrand::FSomebody> People(W.size());
		std::vector<GTPErrand::FGroup> Groups;
		std::vector<GTPStreetThings::FThing> Things;
		for (std::size_t I = 0; I < W.size(); ++I)
		{
			do
			{
				W[I].Edge = std::min(static_cast<int>(Rng.Next() * static_cast<float>(G.Edges.size())), static_cast<int>(G.Edges.size()) - 1);
			} while (!G.IsValidEdge(W[I].Edge));
			W[I].S = Rng.Next() * G.Edges[static_cast<std::size_t>(W[I].Edge)].Length;
			PickLane(G, W[I], Rng, Walk);
			FPoint Unused;
			People[I].Walker = &W[I];
			People[I].Errand = &E[I];
			People[I].Aside = &A[I];
			Locate(G, W[I], People[I].At, Unused);
			People[I].bNew = People[I].bUnseen = I % 2 == 0;
		}
		for (int Again = 0; Again < 40; ++Again)
		{
			GTPErrand::Decide(G, People, Groups, Things, Again * 0.5, 0.5f, Rng, S, None, Tally, nullptr, nullptr,
				bNew ? GTPErrand::FMayStand([&Lanes](const FPoint& P) { return !Lanes.IsOn(P, 40.f); }) : GTPErrand::FMayStand());
		}
		for (const GTPErrand::FErrand& One : E)
		{
			Stood += One.IsOn() ? 1 : 0;
			OnRoad += One.IsOn() && Lanes.IsOn(One.Spot, 0.f) ? 1 : 0;
		}
	}
}

/** A low quay of three lines put over a street: gone, with what led only to it; the pavement and the way that crosses stay. */
static void OffLanes()
{
	FGraph G;
	GTPRoadway::FLanes Lanes;
	Lanes.Add({0.f, -9000.f}, {0.f, 9000.f}, 175.f);
	G.Edges.push_back(Straight(0, 1, {20.f, -5000.f}, {-20.f, 5000.f}, EKind::Pedestrian));
	G.Edges.push_back(Straight(2, 3, {900.f, -5000.f}, {900.f, 5000.f}, EKind::Pedestrian));
	G.Edges.push_back(Straight(4, 5, {400.f, -5200.f}, {400.f, 5200.f}, EKind::Sidewalk));
	G.Edges.push_back(Straight(6, 4, {-3000.f, -5200.f}, {400.f, -5200.f}, EKind::Sidewalk));
	G.Edges.push_back(Straight(0, 4, {20.f, -5000.f}, {400.f, -5200.f}, EKind::Crossing));
	G.Edges.push_back(Straight(5, 7, {400.f, 5200.f}, {-400.f, 5200.f}, EKind::Crossing));
	G.Edges.push_back(Straight(7, 8, {-400.f, 5200.f}, {-400.f, -4000.f}, EKind::Sidewalk));
	G.Edges.push_back(Straight(9, 10, {5000.f, -5000.f}, {5000.f, 5000.f}, EKind::Pedestrian));
	G.Finalize();
	const int Taken = GTPRoadway::TakeOffLanes(G, Lanes);
	const bool bGone = !G.IsValidEdge(0) && !G.IsValidEdge(1) && !G.IsValidEdge(4);
	const bool bKept = G.IsValidEdge(2) && G.IsValidEdge(3) && G.IsValidEdge(5) && G.IsValidEdge(6) && G.IsValidEdge(7);
	Check(Taken == 2 && bGone, "a low quay on the lanes: its lines and the crossing to them are gone", Taken);
	Check(bKept, "the pavement, what crosses the road and a way further off stay", Taken);
	Check(GTPRoadway::TakeOffLanes(G, Lanes) == 0, "a second time: nothing more", 0.0);
	MergeNear(G);
	JoinNear(G);
	Check(!G.IsValidEdge(0) && !G.IsValidEdge(1) && !G.IsValidEdge(4) && G.IsValidEdge(2), "the corners made one: what was taken out does not come back", 0.0);
}

/** A walkway along the row of trees between two lanes: taken out where they count as one road. */
static void OffStrip()
{
	for (const float Refuge : {0.f, 500.f})
	{
		FGraph G;
		GTPRoadway::FLanes Lanes;
		Lanes.Add({-400.f, -9000.f}, {-400.f, 9000.f}, 200.f);
		Lanes.Add({400.f, -9000.f}, {400.f, 9000.f}, 200.f);
		G.Edges.push_back(Straight(0, 1, {10.f, -3000.f}, {-10.f, 3000.f}, EKind::Sidewalk));
		G.Edges.push_back(Straight(2, 3, {900.f, -3000.f}, {900.f, 3000.f}, EKind::Sidewalk));
		G.Edges.push_back(Straight(0, 2, {10.f, -3000.f}, {900.f, -3000.f}, EKind::Crossing));
		G.Edges.push_back(Straight(1, 3, {-10.f, 3000.f}, {900.f, 3000.f}, EKind::Crossing));
		G.Finalize();
		const int Taken = GTPRoadway::TakeOffLanes(G, Lanes, Refuge);
		Check(Taken == (Refuge > 0.f ? 1 : 0) && G.IsValidEdge(0) == (Refuge <= 0.f) && G.IsValidEdge(2) == (Refuge <= 0.f) && G.IsValidEdge(1), Refuge > 0.f ? "between two lanes of one road: nobody walks there" : "the lanes apart: they do", Taken);
	}
}

/**
 * A car comes on, he makes way, and then it stands for a minute for its turn at the junction (quai Jean Moulin, 2 January):
 * how long until he is over the road.
 */
static float PastHeldCar(float Still)
{
	constexpr float Dt = 1.f / 30.f;
	FGraph G;
	G.Edges.push_back(Straight(0, 1, {-2500.f, -700.f}, {0.f, -700.f}, EKind::Sidewalk));
	G.Edges.push_back(Straight(1, 2, {0.f, -700.f}, {0.f, 700.f}, EKind::Crossing));
	G.Edges.push_back(Straight(2, 3, {0.f, 700.f}, {2500.f, 700.f}, EKind::Sidewalk));
	G.Finalize();
	FSettings S;
	S.PauseChancePerSecond = 0.f;
	S.CarOutStill = Still;
	FSettings Road = S;
	Road.CarWaitSeconds = 1.e6f;
	FRng Rng(5);
	FWalker W;
	W.Edge = 1;
	W.S = 620.f;
	GTPRoundCar::FRound Round;
	GTPStreetThings::FAside Aside;
	GTPRoundCar::FTally Tally;
	for (float T = 0.f; T < 90.f; T += Dt)
	{
		FCarBox Car;
		Car.Center = {-330.f, 0.f};
		Car.bComes = T < 3.f;
		const std::vector<GTPStreetThings::FThing> Things{GTPRoundCar::AsThing(Car, S)};
		GTPRoundCar::FMoved Moved;
		const auto Anywhere = [](const FPoint&) { return true; };
		if ((Round.IsOn() || W.BlockedTime > 0.f) && GTPRoundCar::Take(G, W, Round, Aside, Things, Anywhere, S.WalkSpeed, Dt, GTPRoundCar::FSettings(), Moved, Tally))
		{
			continue;
		}
		FPoint Beside{Aside.X, Aside.Y};
		const bool bOut = (W.bOut || W.AtCarTime > 0.f || Car.bComes) && StepOutOfWay(G, W, &Car, 1, S, Dt, &Beside);
		Aside.X = Beside.X;
		Aside.Y = Beside.Y;
		if (!bOut && AvoidBox(G, W, Car, Road, Dt) != EAround::Wait)
		{
			W.BlockedTime = std::max(0.f, W.BlockedTime - Dt);
			Step(G, W, Dt, Rng, S, false);
		}
		if (W.Edge != 1)
		{
			return T;
		}
	}
	return 90.f;
}

int main(int Count, char** Values)
{
	OffLanes();
	OffStrip();
	const float Waits = PastHeldCar(0.f), Passes = PastHeldCar(1.f);
	Check(Waits > 30.f, "beside a car that waits for its turn, before: he stands with it", Waits);
	Check(Passes < 15.f, "now he goes round it", Passes);
	GTPRoadway::FLanes Lanes;
	Lanes.Add({-2500.f, 40.f}, {2500.f, 40.f}, 150.f);
	Check(Lanes.IsOn({1234.f, 180.f}, 0.f) && !Lanes.IsOn({1234.f, 200.f}, 0.f) && Lanes.IsOn({1234.f, 200.f}, 40.f) && !Lanes.IsOn({1234.f, 180.f}, -30.f), "the side of a lane", 0.0);
	Check(!Lanes.IsOn({2700.f, 40.f}, 40.f) && !Lanes.IsOn({9000.f, 9000.f}, 40.f), "off the lanes", 0.0);

	int Before = 0;
	for (const float Turn : {0.f, 0.35f, -0.5f, 1.3f})
	{
		for (float X = -220.f; X <= 220.f; X += 55.f)
		{
			const FSeen Old = Cross({CarAt(X, -200.f, Turn)}, false, 25.f);
			const FSeen New = Cross({CarAt(X, -200.f, Turn)}, true, 25.f);
			Before += Old.People - Old.Over;
			if (New.Over != New.People || New.Still > 1.2 || New.Deepest > 1.f || New.Jump > 420.f)
			{
				std::printf("     a car at %.0f turned %.2f: %d of %d over, stood %.1f s, %.0f cm in it, %.0f cm/s\n", static_cast<double>(X), static_cast<double>(Turn), New.Over, New.People, New.Still,
					static_cast<double>(New.Deepest), static_cast<double>(New.Jump));
				Check(false, "a car across the crossing: everybody goes round it", static_cast<double>(X));
			}
		}
	}
	Check(true, "a car across the crossing, 36 ways: everybody is over; before, so many of 864 were not after 25 s", Before);

	// The film: the front of one car on the crossing, the next behind it on the other lane, the player beside.
	GTPStreetThings::FThing Player;
	Player.X = -90.f;
	Player.Y = -330.f;
	Player.HalfLength = Player.HalfWidth = 25.f;
	const std::vector<FCarBox> Film{CarAt(190.f, -180.f, 0.2f), CarAt(-120.f, 330.f, 0.1f)};
	const FSeen Old = Cross(Film, false, 40.f, &Player), New = Cross(Film, true, 40.f, &Player);
	Check(New.Over == New.People && New.Still < 2.0 && New.Deepest < 1.f, "between two cars and the player: over, the longest anybody stood", New.Still);
	std::printf("     before: %d of %d over, stood %.1f s, turned back %d times; now %d times\n", Old.Over, Old.People, Old.Still, Old.Turns, New.Turns);
	double Longest = 0.0;
	float Deepest = 0.f;
	int Left = 0;
	for (float X = -500.f; X <= 500.f; X += 50.f)
	{
		const FSeen One = Cross({CarAt(X, -330.f), CarAt(-X, 330.f, 3.1416f)}, true, 40.f, nullptr, 1.e9f, true);
		Longest = std::max(Longest, One.Still);
		Deepest = std::max(Deepest, One.Deepest);
		Left += One.People - One.Over;
	}
	Check(Left == 0 && Longest < 6.0, "a car each way whose drivers wait and drive off: everybody is over, the longest anybody stood", Longest);
	Check(Deepest < 25.f, "and none of them walks into one that moves (cm)", static_cast<double>(Deepest));
	// Bumper to bumper over both lanes: no way. He turns back and does not go to and fro.
	std::vector<FCarBox> Wall;
	for (float X = -2700.f; X < 2800.f; X += 480.f)
	{
		Wall.push_back(CarAt(X, 0.f));
	}
	const FSeen Shut = Cross(Wall, true, 20.f);
	Check(Shut.Over == 0 && Shut.Deepest < 1.f && Shut.Turns <= 3 * Shut.People, "a row of cars bumper to bumper: he turns back, no to and fro (times)", static_cast<double>(Shut.Turns) / Shut.People);
	const FSeen Go = Cross(Wall, true, 40.f, nullptr, 3.f);
	Check(Go.Over + 12 >= Go.People, "and when they have gone he goes on", Go.Over);

	if (Count > 2)
	{
		FGraph G;
		GTPRoadway::FLanes Town;
		if (!Load(Values[1], G) || !LoadLanes(Values[2], Town))
		{
			std::printf("cannot read them\n");
			return 1;
		}
		const int Taken = GTPRoadway::TakeOffLanes(G, Town, 500.f);
		Check(Taken < 15, "the map: few walkways lie on the lanes", Taken);
		MergeNear(G);
		SplitNear(G);
		JoinNear(G);
		FindGoals(G);
		int Stood = 0, OnRoad = 0, StoodNow = 0, OnRoadNow = 0;
		Stop(G, Town, false, Stood, OnRoad);
		Stop(G, Town, true, StoodNow, OnRoadNow);
		Check(OnRoadNow == 0 && StoodNow * 10 > Stood * 8, "the map: nobody stands on a lane, as many stand", StoodNow);
		std::printf("     before: %d stood, %d of them on a lane; now %d and %d\n", Stood, OnRoad, StoodNow, OnRoadNow);
	}
	std::printf(Failures ? "%d FAILED\n" : "all good\n", Failures);
	return Failures ? 1 : 0;
}
