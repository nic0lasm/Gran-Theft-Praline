// People wait for the green man, at a crossing or where a walkway goes over a road (GTPCrossingLight.h, GTPRoadSide.h), and the cars get through (GTPTrafficLights.h, GTPPersonAhead.h).
// g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/pedestrians/crossing_light_test.cpp
// With the walkways and the lanes of a map: ./crossing_light_test <Map>.walkways.csv <Map>.lanes.csv

#include "GTPCrossingLight.h"
#include "GTPPersonAhead.h"
#include "GTPRoadSide.h"
#include "GTPTrafficLights.h"
#include "GTPTrafficRoom.h"
#include "walk_town.h"

#include <memory>
#include <utility>

static int Failures = 0;

static void Check(bool bOk, const char* What, double Value)
{
	std::printf("%s %s (%.2f)\n", bOk ? "ok  " : "FAIL", What, Value);
	Failures += bOk ? 0 : 1;
}

struct FSeen
{
	int Cars = 0;           // went through
	double Queue = 0.0;     // cars that stand, on average
	double ForPerson = 0.0; // the longest a car stood for somebody while its light was green, s
	int Over = 0;           // people who stepped onto the road
	int AtRed = 0;          // of them, at the red man
	int BeforeACar = 0;     // of those, with a car 3 s away or less
	int Came = 0;           // got to the kerb at the red man
	double Longest = 0.0;   // wait at the kerb, s
	int Together = 0;       // the most who set off in the same tenth of a second
	int SentAway = 0;
};

enum class ERule
{
	Clock, // as before: together for 8 s every 30, whatever the light
	Light
};

/** A road 7 m wide with a light and a crossing just past its stop line, Seconds of it. */
static FSeen Street(ERule Rule, int NumPeople, float CarEvery, float Seconds, unsigned Draw)
{
	constexpr float Dt = 1.f / 30.f;
	FGraph G;
	const auto Way = [&G](int A, int B, FPoint From, FPoint To, EKind Kind) { G.Edges.push_back(Straight(A, B, From, To, Kind)); };
	Way(0, 1, {-3000.f, -400.f}, {200.f, -400.f}, EKind::Sidewalk);
	Way(1, 2, {200.f, -400.f}, {200.f, 400.f}, EKind::Crossing);
	Way(2, 3, {200.f, 400.f}, {-3000.f, 400.f}, EKind::Sidewalk);
	Way(1, 4, {200.f, -400.f}, {3000.f, -400.f}, EKind::Sidewalk);
	Way(2, 5, {200.f, 400.f}, {3000.f, 400.f}, EKind::Sidewalk);
	G.Finalize();
	FindKerbs(G);
	FGTPTrafficLights Lights;
	Lights.AddApproach(0, 7, 0.f);
	Lights.AddApproach(1, 7, 1.57f);
	Lights.Build(FGTPLightTimings());
	FSettings S;
	S.CrossingCycleSeconds = 30.f;
	S.CrossingWalkSeconds = 8.f;
	S.CrossingWaitMax = 45.f;
	S.CrossingWeight = 3.f;
	S.PauseChancePerSecond = 0.f;
	const GTPCrossingLight::FRules Rules;
	FRng Rng(Draw * 91u);
	struct FPersonHere
	{
		FWalker W;
		float Own = 0.f;
		bool bCame = false;
	};
	std::vector<FPersonHere> People(static_cast<size_t>(NumPeople));
	for (FPersonHere& One : People)
	{
		Place(G, One.W, Rng, S);
		One.Own = Rng.Range(0.f, 1.f);
	}
	struct FCar
	{
		float X = -9000.f;
		float Speed = 800.f;
		float Stood = 0.f;
	};
	std::vector<FCar> Cars;
	FWaitRoom Room;
	FSeen Out;
	float NextCar = 0.f, Green = 0.f;
	int Set = 0, Frames = 0;
	double Standing = 0.0;
	for (float Time = 0.f; Time < Seconds; Time += Dt, ++Frames)
	{
		NextCar -= Dt;
		if (NextCar <= 0.f && (Cars.empty() || Cars.back().X > -8300.f))
		{
			Cars.emplace_back();
			NextCar = CarEvery * Rng.Range(0.5f, 1.5f);
		}
		GTPCrossingLight::FNow Now;
		Now.Red = Lights.SecondsOfRed(7, 0, Time);
		Green = GTPCrossingLight::IsGreen(Now, Rules) ? Green + Dt : 0.f;
		Now.Green = Green;
		bool bNear = false, bDangerous = false, bAny = false, bHeld = false;
		const FEdge& Over = G.Edges[1];
		FSettings Far = S;
		Far.CrossingCarSeconds = Rules.RunSeconds;
		Far.CrossingCarNear = Rules.RunNear;
		for (const FCar& Car : Cars)
		{
			const FPoint At{Car.X, 0.f};
			bHeld = Car.Speed < 30.f && Now.Red > 0.f;
			if (!bHeld)
			{
				LookAtCar(Over, At, {1.f, 0.f}, Car.Speed, 230.f, S, bNear, bDangerous);
			}
			LookAtCar(Over, At, {1.f, 0.f}, Car.Speed, 230.f, Far, bAny, bAny);
		}
		Now.bEmpty = !bAny;
		Room.NewStep(G);
		std::vector<GTPPersonAhead::FPerson> OnRoad;
		Set = Frames % 3 == 0 ? 0 : Set;
		for (FPersonHere& One : People)
		{
			FWalker& W = One.W;
			int Onto = G.Edges[static_cast<size_t>(W.Edge)].Kind == EKind::Crossing && W.S < 30.f ? W.Edge : -1;
			Onto = Onto < 0 ? LookAhead(G, W, Rng, S) : Onto;
			bool bUnsafe = false;
			if (Onto >= 0)
			{
				bUnsafe = Rule == ERule::Light ? bDangerous || GTPCrossingLight::Waits(Now, Over.Length, S.WalkSpeed * W.SpeedScale, One.Own, W.CrossingWait > 0.f, Rules)
					: (bNear || bDangerous) && CrossingUnsafe(Onto, Time, bNear, bDangerous, S);
			}
			const bool bWasOn = G.Edges[static_cast<size_t>(W.Edge)].Kind == EKind::Crossing;
			const float Waited = W.CrossingWait;
			const FStepResult R = Step(G, W, Dt, Rng, S, bUnsafe, Onto >= 0 && bDangerous, &Room);
			const bool bOn = G.Edges[static_cast<size_t>(W.Edge)].Kind == EKind::Crossing;
			Out.Longest = std::max(Out.Longest, static_cast<double>(W.CrossingWait));
			const bool bRedMan = !GTPCrossingLight::IsGreen(Now, Rules);
			if (R.bWaitingToCross && !One.bCame && bRedMan)
			{
				One.bCame = true;
				++Out.Came;
			}
			if (bOn && !bWasOn)
			{
				++Out.Over;
				Out.AtRed += bRedMan ? 1 : 0;
				Out.BeforeACar += bRedMan && bDangerous ? 1 : 0;
				One.bCame = false;
			}
			Set += Waited > 0.5f && !R.bWaitingToCross && W.CrossingWait <= Waited && R.bMoving && Waited != W.CrossingWait ? 1 : 0;
			Out.Together = std::max(Out.Together, Set);
			if (bOn && !R.bWaitingToCross)
			{
				FPoint At, Dir;
				Locate(G, W, At, Dir);
				OnRoad.push_back({At.X * 0.01f, At.Y * 0.01f, Dir.X * R.Speed * 0.01f, Dir.Y * R.Speed * 0.01f});
			}
		}
		for (size_t Index = 0; Index < Cars.size(); ++Index)
		{
			FCar& Car = Cars[Index];
			const float Person = GTPPersonAhead::Find(Car.X * 0.01f, 0.f, 0.f, Car.Speed * 0.01f, OnRoad);
			float Free = Person;
			const float Light = Lights.StopDistance(0, Time, (300.f - 230.f - Car.X) * 0.01f - 2.f, Car.Speed * 0.01f, 3.f);
			Free = Light >= 0.f && (Free < 0.f || Light < Free) ? Light : Free;
			if (Index > 0)
			{
				const float Gap = std::max(0.f, (Cars[Index - 1].X - Car.X - 460.f) * 0.01f - 1.5f);
				Free = Free < 0.f || Gap < Free ? Gap : Free;
			}
			const float Wanted = Free < 0.f ? 800.f : std::min(800.f, 100.f * std::sqrt(2.f * 3.f * Free));
			Car.Speed = Wanted < Car.Speed ? std::max(Wanted, Car.Speed - 800.f * Dt) : std::min(Wanted, Car.Speed + 200.f * Dt);
			Car.X += Car.Speed * Dt;
			Standing += Car.Speed < 30.f ? 1.0 : 0.0;
			Car.Stood = Car.Speed < 30.f && Person >= 0.f && Light < 0.f ? Car.Stood + Dt : 0.f;
			Out.ForPerson = std::max(Out.ForPerson, static_cast<double>(Car.Stood));
		}
		if (!Cars.empty() && Cars.front().X > 3000.f)
		{
			Cars.erase(Cars.begin());
			++Out.Cars;
		}
	}
	Out.Queue = Standing / std::max(Frames, 1);
	Out.SentAway = Room.SentAway;
	std::printf("     %s, %d people, a car every %.0f s: %d cars through, %.1f stand on average, %.0f s for somebody at most; %d people over, %d at the red man (%d before a car), wait %.0f s at most, %d set off together at most, %d went another way\n",
		Rule == ERule::Light ? "the light" : "as before", NumPeople, static_cast<double>(CarEvery), Out.Cars, Out.Queue, Out.ForPerson, Out.Over, Out.AtRed, Out.BeforeACar, Out.Longest, Out.Together, Out.SentAway);
	return Out;
}

static bool LoadLanes(const char* Path, std::vector<GTPCrossingLight::FLane>& Out)
{
	std::ifstream File(Path);
	std::string Line;
	std::getline(File, Line);
	while (std::getline(File, Line))
	{
		std::vector<std::string> Fields;
		std::stringstream Row(Line);
		for (std::string Field; std::getline(Row, Field, ',');)
		{
			Fields.push_back(Field);
		}
		if (Fields.size() < 9)
		{
			continue;
		}
		GTPCrossingLight::FLane& Lane = Out.emplace_back();
		Lane.Half = std::max(static_cast<float>(std::atof(Fields[4].c_str())), 2.5f) * 50.f;
		Lane.To = std::atoi(Fields[8].c_str());
		std::stringstream Points(Fields[5]), Next(Fields[6]);
		float Length = 0.f;
		for (std::string Point; std::getline(Points, Point, ';');)
		{
			FPoint P;
			if (std::sscanf(Point.c_str(), "%f %f", &P.X, &P.Y) == 2)
			{
				Length += Lane.Points.empty() ? 0.f : Distance(Lane.Points.back(), P);
				Lane.Points.push_back(P);
			}
		}
		for (int To = 0; Next >> To;)
		{
			Lane.Next.push_back(To);
		}
		Lane.bInside = GTPTrafficRoom::IsInside(std::atoi(Fields[7].c_str()), Lane.To, Length * 0.01f, GTPTrafficRoom::FSettings());
	}
	FGTPTrafficLights Lights;
	for (size_t Index = 0; Index < Out.size(); ++Index)
	{
		const std::vector<FPoint>& P = Out[Index].Points;
		if (P.size() >= 2 && Out[Index].To >= 0 && !Out[Index].bInside)
		{
			Lights.AddApproach(static_cast<int>(Index), Out[Index].To, std::atan2(P.back().Y - P[P.size() - 2].Y, P.back().X - P[P.size() - 2].X));
		}
	}
	Lights.Build(FGTPLightTimings());
	for (size_t Index = 0; Index < Out.size(); ++Index)
	{
		Out[Index].Group = Lights.GroupOf(static_cast<int>(Index));
	}
	return !Out.empty();
}

/** Everybody on the map for ten minutes, the lights going, no car in sight: who is on a lane with a light, and how he came there. */
static double WholeTown(FGraph G, const std::vector<GTPCrossingLight::FLane>& Town, const GTPCrossingLight::FRoads& Roads, bool bKerbs, float Refuge)
{
	constexpr float Dt = 1.f / 15.f;
	GTPRoadway::FLanes Lanes;
	FGTPTrafficLights Lights;
	for (size_t Index = 0; Index < Town.size(); ++Index)
	{
		const GTPCrossingLight::FLane& Lane = Town[Index];
		for (size_t Point = 1; Point < Lane.Points.size(); ++Point)
		{
			Lanes.Add(Lane.Points[Point - 1], Lane.Points[Point], Lane.Half);
		}
		if (Lane.Points.size() >= 2 && Lane.To >= 0 && !Lane.bInside)
		{
			const FPoint &A = Lane.Points[Lane.Points.size() - 2], &B = Lane.Points.back();
			Lights.AddApproach(static_cast<int>(Index), Lane.To, std::atan2(B.Y - A.Y, B.X - A.X));
		}
	}
	Lights.Build(FGTPLightTimings());
	GTPRoadSide::FPlaces Places;
	GTPRoadSide::FSettings Sides;
	Sides.Refuge = Refuge;
	const int Moved = Refuge > 0.f ? GTPRoadSide::MoveKerbs(G, Lanes, Refuge) : 0;
	Places.Find(G, Lanes, Sides);
	double InRoad = 0.0;
	const GTPCrossingLight::FRules Rules;
	std::vector<GTPCrossingLight::FSignal> Signals(G.Edges.size() + Places.Get().size());
	std::vector<float> Long(Signals.size());
	int Crossings = 0, Lit = 0, LitPlaces = 0;
	for (size_t Edge = 0; Edge < G.Edges.size(); ++Edge)
	{
		if (G.Edges[Edge].Kind == EKind::Crossing && G.Edges[Edge].Points.size() >= 2)
		{
			Signals[Edge] = Roads.Find(G.Edges[Edge].Points.front(), G.Edges[Edge].Points.back());
			Long[Edge] = GTPCrossingLight::LengthOver(G, static_cast<int>(Edge));
			++Crossings;
			Lit += Signals[Edge].IsSet() ? 1 : 0;
		}
	}
	for (size_t Index = 0; Index < Places.Get().size(); ++Index)
	{
		const GTPRoadSide::FPlace& Place = Places.Get()[Index];
		Signals[G.Edges.size() + Index] = Roads.Find(Place.Over.Points[0], Place.Over.Points[1]);
		Long[G.Edges.size() + Index] = Place.To - Place.From;
		LitPlaces += Signals[G.Edges.size() + Index].IsSet() ? 1 : 0;
	}
	FSettings S;
	S.bPurpose = true;
	S.CrossingWaitMax = 45.f;
	S.CrossingCycleSeconds = 30.f;
	FRng Rng(5);
	std::vector<FWalker> People(4000);
	std::vector<float> Own(People.size()), Green(Signals.size(), 0.f);
	for (size_t Index = 0; Index < People.size(); ++Index)
	{
		Place(G, People[Index], Rng, S);
		Own[Index] = Rng.Range(0.f, 1.f);
	}
	std::vector<GTPRoadSide::FStand> Stands(People.size());
	GTPRoadSide::FRoom SideRoom;
	FWaitRoom Room;
	int OnGreen = 0, OnRed = 0, SideGreen = 0, SideRed = 0, SideStands = 0, Tight = 0;
	double Longest = 0.0;
	float Fastest = 0.f;
	for (float Time = 0.f; Time < 600.f; Time += Dt)
	{
		Room.NewStep(G);
		SideRoom.NewStep(Places.Get().size());
		std::vector<GTPCrossingLight::FNow> Now(Signals.size());
		for (size_t Index = 0; Index < Signals.size(); ++Index)
		{
			if (Signals[Index].IsSet())
			{
				Now[Index].Red = Lights.SecondsOfRed(Signals[Index].Junction, Signals[Index].Group, Time);
				Green[Index] = GTPCrossingLight::IsGreen(Now[Index], Rules) ? Green[Index] + Dt : 0.f;
				Now[Index].Green = Green[Index];
			}
		}
		std::vector<std::pair<int, FPoint>> Standing;
		for (size_t Index = 0; Index < People.size(); ++Index)
		{
			FWalker& W = People[Index];
			const auto Waits = [&](size_t Where, float More) { return GTPCrossingLight::Waits(Now[Where], Long[Where] + More, S.WalkSpeed * W.SpeedScale, Own[Index], W.CrossingWait > 0.f, Rules); };
			int Onto = G.Edges[static_cast<size_t>(W.Edge)].Kind == EKind::Crossing && W.S < 30.f ? W.Edge : -1;
			Onto = Onto < 0 ? LookAhead(G, W, Rng, S) : Onto;
			const int Between = Onto >= 0 && Onto != W.Edge ? Places.BeforeCrossing(G, W) : -1;
			const size_t Other = G.Edges.size() + static_cast<size_t>(std::max(Between, 0));
			const bool bBoth = Between >= 0 && Signals[Other].IsSet() && Signals[Other].Junction == Signals[static_cast<size_t>(Onto)].Junction && Signals[Other].Group == Signals[static_cast<size_t>(Onto)].Group;
			const float Kerb = G.KerbBefore(W.Edge, W.bForward);
			const bool bUnsafe = Onto >= 0 && (Waits(static_cast<size_t>(Onto), Kerb) || (bBoth && Waits(Other, Kerb)));
			float Far = 0.f;
			const int Side = W.WaitSlot < 0 ? Places.Ahead(G, W, 450.f, Far) : -1;
			const bool bLitSide = Side >= 0 && Signals[G.Edges.size() + static_cast<size_t>(Side)].IsSet();
			FPoint Was, Is, Dir;
			Locate(G, W, Was, Dir);
			const int Edge = W.Edge;
			const bool bWasOn = G.Edges[static_cast<size_t>(Edge)].Kind == EKind::Crossing;
			const bool bMust = bKerbs && Side >= 0 && Waits(G.Edges.size() + static_cast<size_t>(Side), 0.f);
			if (!bMust)
			{
				GTPRoadSide::Leave(G, W, Stands[Index]);
			}
			if (bMust && GTPRoadSide::Holds(G, W, Stands[Index], SideRoom, Side, Far, Own[Index], Dt, S))
			{
				Longest = std::max(Longest, static_cast<double>(W.CrossingWait));
				Standing.push_back({Side, Was});
				InRoad += GTPRoadway::IsInRoad(Lanes, Was, 500.f) ? static_cast<double>(Dt) : 0.0;
				continue;
			}
			W.CrossingWait = bKerbs && W.WaitSlot < 0 && (Side >= 0 || Onto < 0) ? 0.f : W.CrossingWait;
			const FStepResult R = Step(G, W, Dt, Rng, S, bUnsafe, false, &Room);
			Locate(G, W, Is, Dir);
			Fastest = std::max(Fastest, R.bMoving && W.Edge == Edge ? Distance(Was, Is) / Dt : 0.f);
			Longest = std::max(Longest, R.bWaitingToCross ? static_cast<double>(W.CrossingWait) : 0.0);
			InRoad += R.bWaitingToCross && GTPRoadway::IsInRoad(Lanes, Was, 500.f) ? static_cast<double>(Dt) : 0.0;
			if (!bWasOn && G.Edges[static_cast<size_t>(W.Edge)].Kind == EKind::Crossing && Signals[static_cast<size_t>(W.Edge)].IsSet())
			{
				(Now[static_cast<size_t>(W.Edge)].Red > 1.f ? OnGreen : OnRed) += 1;
			}
			if (bLitSide && Far > 0.f && R.Speed * Dt >= Far)
			{
				(Now[G.Edges.size() + static_cast<size_t>(Side)].Red > 1.f ? SideGreen : SideRed) += 1;
			}
		}
		SideStands = std::max(SideStands, static_cast<int>(Standing.size()));
		for (size_t A = 0; A < Standing.size() && static_cast<int>(Time) % 20 == 0; ++A)
		{
			for (size_t B = A + 1; B < Standing.size(); ++B)
			{
				Tight += Standing[A].first == Standing[B].first && Distance(Standing[A].second, Standing[B].second) < 40.f ? 1 : 0;
			}
		}
	}
	std::printf("     the map, %s: %d crossings, %d with a light; %d places where a walkway goes over a lane, %d with a light. Ten minutes: onto a crossing %d with the cars at red, %d with the cars let go; over a lane elsewhere %d and %d; stand at such a place %d at most, wait %.0f s at most, %.0f cm/s\n",
		bKerbs ? "a kerb at each lane" : "kerbs at crossings only", Crossings, Lit, static_cast<int>(Places.Get().size()), LitPlaces, OnGreen, OnRed, SideGreen, SideRed, SideStands, Longest, static_cast<double>(Fastest));
	std::printf("     two in the same place there: %d times; %d kerbs moved, %.0f s waited in the middle of a road by everybody together\n", Tight, Moved, InRoad);
	if (bKerbs)
	{
		Check(OnRed * 50 <= OnGreen, "the map: onto a crossing with the cars let go", OnRed);
		Check(SideRed * 50 <= SideGreen, "the map: over a lane elsewhere with the cars let go", SideRed);
		Check(Longest < 34.0, "the map: the longest wait (s)", Longest);
	}
	return InRoad;
}

/** A walkway that ends in the gap between two carriageways: its people wait before the first and go over both. */
static void MiddleOfTheRoad()
{
	using namespace GTPWalk;
	const auto Town = []()
	{
		FGraph G;
		const auto Way = [&G](FPoint A, FPoint B, int From, int To, EKind Kind) { FEdge& E = G.Edges.emplace_back(); E.Points = {A, B}; E.Width = 300.f; E.Kind = Kind; E.NodeA = From; E.NodeB = To; };
		Way({0.f, 0.f}, {3000.f, 0.f}, 0, 1, EKind::Sidewalk);
		Way({3000.f, 0.f}, {3600.f, 0.f}, 1, 2, EKind::Crossing);
		Way({3600.f, 0.f}, {7000.f, 0.f}, 2, 3, EKind::Sidewalk);
		G.Finalize();
		FindKerbs(G);
		return G;
	};
	// Lanes from 2550 to 2900 and from 3100 to 3450: 2 m between them, where the walkway ends.
	GTPRoadway::FLanes Lanes;
	Lanes.Add({2725.f, -4000.f}, {2725.f, 4000.f}, 175.f);
	Lanes.Add({3275.f, -4000.f}, {3275.f, 4000.f}, 175.f);
	Check(GTPRoadway::IsInRoad(Lanes, {3000.f, 0.f}, 400.f) && !GTPRoadway::IsInRoad(Lanes, {3000.f, 0.f}, 150.f) && !GTPRoadway::IsInRoad(Lanes, {3000.f, 0.f}, 0.f) && !GTPRoadway::IsInRoad(Lanes, {2400.f, 0.f}, 400.f)
		&& GTPRoadway::IsInRoad(Lanes, {2725.f, 0.f}, 0.f), "middle of the road: the gap is in it, the pavement is not", 0.0);
	float Where[2] = {0.f, 0.f}, Stops[2] = {0.f, 0.f};
	for (const bool bMoved : {false, true})
	{
		FGraph G = Town();
		GTPRoadSide::FSettings Sides;
		Sides.Refuge = bMoved ? 400.f : 0.f;
		const int Moved = bMoved ? GTPRoadSide::MoveKerbs(G, Lanes, Sides.Refuge) : 0;
		GTPRoadSide::FPlaces Places;
		Places.Find(G, Lanes, Sides);
		FWaitRoom Room;
		FRng Rng(3);
		FSettings S;
		S.CrossingWaitMax = 45.f;
		FWalker W;
		W.Edge = 0;
		W.S = 1200.f;
		W.Ahead = -1;
		int Between = -1;
		float Over = -1.f;
		for (int Tick = 0; Tick < 1200; ++Tick)
		{
			Room.NewStep(G);
			const int Onto = G.Edges[static_cast<size_t>(W.Edge)].Kind == EKind::Crossing && W.S < 30.f ? W.Edge : LookAhead(G, W, Rng, S);
			Between = W.Edge == 0 && Onto >= 0 ? std::max(Between, Places.BeforeCrossing(G, W)) : Between;
			const bool bRed = Tick < 600;
			const FStepResult R = Step(G, W, 1.f / 30.f, Rng, S, Onto >= 0 && bRed, false, &Room);
			FPoint At, Dir;
			Locate(G, W, At, Dir);
			Where[bMoved ? 1 : 0] = Tick == 599 ? At.X : Where[bMoved ? 1 : 0];
			Over = Over < 0.f && Tick > 600 && At.X > 3500.f ? static_cast<float>(Tick - 600) / 30.f : Over;
			Stops[bMoved ? 1 : 0] += Tick > 660 && At.X > 2550.f && At.X < 3450.f && !R.bMoving ? 1.f : 0.f;
		}
		if (bMoved)
		{
			Check(Moved == 1 && Between == 0, "middle of the road: one kerb moved, both roads looked at", Moved);
			Check(Where[1] < 2550.f && Where[1] > 1900.f, "middle of the road: he waits before the first road", Where[1]);
			Check(Over > 0.f && Stops[1] < 1.f, "middle of the road: then goes over both without a stop", Over);
		}
	}
	Check(Where[0] > 2550.f, "middle of the road: on it before", Where[0]);

	// A piece of walkway that lies between two lanes from one end to the other: nobody waits on it for the second one.
	for (const bool bKnown : {false, true})
	{
		FGraph G = Town();
		G.Edges[0].Points = {{2980.f, -400.f}, {3000.f, 0.f}};
		G.Finalize();
		GTPRoadSide::MoveKerbs(G, Lanes, 500.f);
		if (!bKnown)
		{
			G.NoKerb.clear();
		}
		FWaitRoom Room;
		FRng Rng(3);
		FSettings S;
		S.CrossingWaitMax = 45.f;
		FWalker W;
		W.Edge = 0;
		W.S = 20.f;
		float Stood = 0.f;
		for (int Tick = 0; Tick < 900 && W.Edge != 2; ++Tick)
		{
			Room.NewStep(G);
			const int Onto = G.Edges[static_cast<size_t>(W.Edge)].Kind == EKind::Crossing && W.S < 30.f ? W.Edge : LookAhead(G, W, Rng, S);
			Stood += Step(G, W, 1.f / 30.f, Rng, S, Onto >= 0 && G.HasKerb(W.Edge, W.bForward), false, &Room).bMoving ? 0.f : 1.f / 30.f;
		}
		Check(bKnown ? Stood < 1.f : Stood > 10.f, bKnown ? "a walkway between two lanes: he does not wait on it" : "before: he stands between them", Stood);
	}
}

/** Where a walkway goes over a road without a crossing: found, held at it, let go. */
static void RoadSides()
{
	GTPWalk::FGraph G;
	const auto Way = [&G](FPoint A, FPoint B) { GTPWalk::FEdge& E = G.Edges.emplace_back(); E.Points = {A, B}; E.Width = 300.f; return static_cast<int>(G.Edges.size()) - 1; };
	const int First = Way({0.f, 0.f}, {3000.f, 0.f});
	const int Second = Way({3000.f, 0.f}, {6000.f, 0.f});
	G.Edges[0].NodeA = 0;
	G.Edges[0].NodeB = G.Edges[1].NodeA = 1;
	G.Edges[1].NodeB = 2;
	G.Finalize();
	GTPRoadway::FLanes Lanes;
	Lanes.Add({1500.f, -4000.f}, {1500.f, 4000.f}, 175.f);
	Lanes.Add({3250.f, -4000.f}, {3250.f, 4000.f}, 200.f);
	GTPRoadSide::FPlaces Places;
	Places.Find(G, Lanes);
	Check(Places.Get().size() == 2 && std::fabs(Places.Get()[0].Over.Length - 350.f) < 60.f, "road sides: two roads under two walkways", static_cast<double>(Places.Get().size()));

	const GTPWalk::FSettings Walk;
	GTPRoadSide::FRoom Room;
	const auto Someone = [](int Edge, float S, bool bForward) { GTPWalk::FWalker W; W.Edge = Edge; W.S = S; W.bForward = bForward; W.Ahead = -1; return W; };
	float Far = 0.f;
	Check(Places.Ahead(G, Someone(First, 500.f, true), 450.f, Far) < 0 && Places.Ahead(G, Someone(First, 1500.f, true), 450.f, Far) < 0 && Places.Ahead(G, Someone(First, 1800.f, true), 450.f, Far) < 0,
		"road sides: too far, on it, behind him: none", Far);
	Check(Places.Ahead(G, Someone(First, 1000.f, true), 450.f, Far) == 0 && std::fabs(Far - 325.f) < 30.f, "road sides: the one before him", Far);
	Check(Places.Ahead(G, Someone(First, 1000.f, false), 450.f, Far) == 0 && std::fabs(Far - 325.f) < 30.f, "road sides: and from the other side", Far);
	GTPWalk::FWalker Before = Someone(First, 2800.f, true);
	Before.Ahead = Second;
	Before.AheadNode = 1;
	Check(Places.Ahead(G, Before, 450.f, Far) == 1 && std::fabs(Far - 250.f) < 30.f, "road sides: at the start of the next walkway", Far);

	// Five come one after another and may not go: none on the road, none in another's place.
	std::vector<GTPWalk::FWalker> People;
	std::vector<GTPRoadSide::FStand> Stands(5);
	for (int Index = 0; Index < 5; ++Index)
	{
		People.push_back(Someone(First, 1100.f - 120.f * static_cast<float>(Index), true));
	}
	bool bAll = false;
	for (int Step = 0; Step < 600; ++Step)
	{
		Room.NewStep(Places.Get().size());
		bAll = true;
		for (size_t Index = 0; Index < People.size(); ++Index)
		{
			GTPWalk::FWalker& W = People[Index];
			W.Among = 1.f;
			const int Place = Places.Ahead(G, W, 450.f, Far);
			const bool bHeld = Place >= 0 && GTPRoadSide::Holds(G, W, Stands[Index], Room, Place, Far, 0.13f * static_cast<float>(Index), 0.05f, Walk);
			W.S += bHeld ? 0.f : 140.f * 0.05f * W.Among;
			bAll &= bHeld;
		}
	}
	int Same = 0;
	float Furthest = 0.f;
	for (size_t A = 0; A < People.size(); ++A)
	{
		Furthest = std::max(Furthest, People[A].S);
		for (size_t B = 0; B < A; ++B)
		{
			Same += Stands[A].Slot == Stands[B].Slot ? 1 : 0;
		}
	}
	Check(bAll && Furthest < 1325.f - 50.f && Same == 0, "road sides: five wait before the road, each in his place", Furthest);
	GTPRoadSide::Leave(G, People[0], Stands[0]);
	Check(Stands[0].Slot < 0 && Stands[0].End < 0, "road sides: let go, he gives his place back", Stands[0].Slot);
}

int main(int Count, char** Values)
{
	using namespace GTPCrossingLight;
	// Two roads, one lane in and one out on each arm, the light of junction 3.
	std::vector<FLane> Lanes(5);
	const auto Lane = [&Lanes](size_t Index, FPoint A, FPoint B, int To, int Group, std::vector<int> Next) { Lanes[Index].Points = {A, B}; Lanes[Index].To = To; Lanes[Index].Group = Group; Lanes[Index].Next = std::move(Next); };
	Lane(0, {-8000.f, 200.f}, {-600.f, 200.f}, 3, 0, {4});
	Lane(1, {-200.f, -8000.f}, {-200.f, -600.f}, 3, 1, {2, 4});
	Lane(2, {600.f, 200.f}, {8000.f, 200.f}, -1, -1, {});
	Lane(3, {200.f, 9000.f}, {8000.f, 9000.f}, -1, -1, {});
	Lane(4, {-500.f, 200.f}, {500.f, 200.f}, 3, -1, {2});
	Lanes[4].bInside = true;
	FRoads Roads;
	Roads.Build(Lanes);
	const auto Group = [&Roads](FPoint A, FPoint B) { const FSignal Found = Roads.Find(A, B); return Found.IsSet() ? Found.Group : -1; };
	Check(Group({-1000.f, -400.f}, {-1000.f, 600.f}) == 0 && Group({-1000.f, 600.f}, {-1000.f, -400.f}) == 0, "over the road cars come by: their light, both ways", 0.0);
	Check(Group({1000.f, -400.f}, {1000.f, 600.f}) == 0, "over the road they leave by: the light of that road", 0.0);
	Check(Group({-900.f, -1000.f}, {500.f, -1000.f}) == 1, "over the other road: its own", 0.0);
	Check(Group({-1400.f, -100.f}, {-900.f, 600.f}) == 0, "askew: the road he goes over, not the way he heads", 0.0);
	Check(Group({-1000.f, -400.f}, {-1000.f, 50.f}) == 0, "half of a crossing, up to the axis: the same", 0.0);
	Check(Group({-5000.f, -400.f}, {-5000.f, 600.f}) == -1 && Group({3000.f, 8500.f}, {3000.f, 9500.f}) == -1 && Group({-1500.f, -300.f}, {-900.f, -300.f}) == -1, "far from the junction, over a road without lights, along the road: none", 0.0);
	const FSignal Corner = Roads.Find({-1000.f, 150.f}, {100.f, -1000.f});
	Check(Corner.IsSet() && Corner.bBoth, "corner to corner over both: one of them, and it says so", Corner.Group);

	// Roads that meet at odd angles: cars come in at 0, 40 and 230 degrees. The lights sort them by the first: 230 is the
	// other group. Who leaves at 50 degrees is on the road of those who come in at 230.
	{
		const auto At = [](float Degrees, float Far) { const float Turn = Degrees * 3.14159265f / 180.f; return FPoint{std::cos(Turn) * Far, std::sin(Turn) * Far}; };
		FGTPTrafficLights Lights;
		const float Comes[3] = {0.f, 40.f, 230.f};
		std::vector<FLane> Odd(4);
		for (int Index = 0; Index < 3; ++Index)
		{
			Lights.AddApproach(Index, 7, Comes[Index] * 3.14159265f / 180.f);
			Odd[static_cast<size_t>(Index)].Points = {At(Comes[Index] + 180.f, 8000.f), At(Comes[Index] + 180.f, 500.f)};
			Odd[static_cast<size_t>(Index)].To = 7;
			Odd[static_cast<size_t>(Index)].Next = {3};
		}
		Lights.Build(FGTPLightTimings());
		for (int Index = 0; Index < 3; ++Index)
		{
			Odd[static_cast<size_t>(Index)].Group = Lights.GroupOf(Index);
		}
		Odd[3].Points = {At(50.f, 500.f), At(50.f, 8000.f)};
		const auto Out = [&](const std::vector<FLane>& Read) { FRoads Around; Around.Build(Read); const FPoint On = At(50.f, 1500.f), Aside = At(140.f, 400.f); return Around.Find({On.X - Aside.X, On.Y - Aside.Y}, {On.X + Aside.X, On.Y + Aside.Y}).Group; };
		const int In = Lights.GroupOf(2);
		Check(In >= 0 && Out(Odd) == In, "odd angles: who leaves by a road has the light of who comes by it", Out(Odd));
	}
	RoadSides();
	MiddleOfTheRoad();

	const FRules R;
	Check(!Waits({-1.f, 0.f, false}, 700.f, 140.f, 0.5f, true) && Waits({0.f, 0.f, false}, 700.f, 140.f, 0.5f, false) && Waits({5.f, 0.f, false}, 700.f, 140.f, 0.5f, false) && !Waits({12.f, 5.f, false}, 700.f, 140.f, 0.5f, true),
		"no light: not our matter; cars go, or are about to: he waits; the green man: he goes", 0.0);
	Check(Waits({8.f, 5.f, false}, 1400.f, 140.f, 0.5f, false) && !Waits({8.f, 5.f, false}, 700.f, 140.f, 0.5f, false), "a wide road is not begun so late", 0.0);
	int Going = 0;
	for (int One = 0; One < 1000; ++One)
	{
		const float Own = (static_cast<float>(One) + 0.5f) / 1000.f;
		Going += Waits({0.f, 0.f, true}, 700.f, 140.f, Own, false) ? 0 : 1;
		Failures += Waits({0.f, 0.f, false}, 700.f, 140.f, Own, false) ? 0 : 1;
	}
	Check(Going > 150 && Going < 250, "an empty road at the red man: so many of 1000 go", Going);

	for (const int People : {12, 30})
	{
		for (const float Every : {4.f, 9.f, 25.f})
		{
			FSeen Old, New;
			for (unsigned Draw = 1; Draw <= 3; ++Draw)
			{
				const FSeen A = Street(ERule::Clock, People, Every, 600.f, Draw), B = Street(ERule::Light, People, Every, 600.f, Draw);
				Old.Queue += A.Queue / 3.0;
				New.Queue += B.Queue / 3.0;
				Old.Cars += A.Cars;
				New.Cars += B.Cars;
				Old.ForPerson = std::max(Old.ForPerson, A.ForPerson);
				New.ForPerson = std::max(New.ForPerson, B.ForPerson);
				New.Over += B.Over;
				New.AtRed += B.AtRed;
				Old.Over += A.Over;
				Old.AtRed += A.AtRed;
				New.BeforeACar += B.BeforeACar;
				New.Longest = std::max(New.Longest, B.Longest);
				New.Together = std::max(New.Together, B.Together);
			}
			std::printf("     at the red man: before %d of %d, now %d of %d\n", Old.AtRed, Old.Over, New.AtRed, New.Over);
			Check(New.Queue <= Old.Queue + 0.1 && New.Cars + 3 >= Old.Cars, "no longer queue of cars than before (cars that stand)", New.Queue);
			Check(New.BeforeACar == 0, "nobody steps off before a car that comes", New.BeforeACar);
			Check(New.Over > 20 && New.AtRed * 4 <= New.Over, "a minority at the red man", static_cast<double>(New.AtRed) / New.Over);
			Check(New.Longest < 28.0, "nobody waits longer than a turn of the light (s)", New.Longest);
			Check(New.ForPerson <= 5.0, "a driver waits no longer for people (s)", New.ForPerson);
		}
	}

	if (Count > 2)
	{
		FGraph G;
		std::vector<FLane> Town;
		if (!Load(Values[1], G) || !LoadLanes(Values[2], Town))
		{
			std::printf("cannot read them\n");
			return 1;
		}
		GTPRoadway::FLanes OnCars;
		for (const FLane& Each : Town)
		{
			for (size_t Point = 1; !Each.bInside && Point < Each.Points.size(); ++Point)
			{
				OnCars.Add(Each.Points[Point - 1], Each.Points[Point], Each.Half);
			}
		}
		std::printf("     %d walkways on the lanes taken out\n", GTPRoadway::TakeOffLanes(G, OnCars, 500.f));
		MergeNear(G);
		SplitNear(G);
		JoinNear(G);
		Roads.Build(Town);
		FindGoals(G);
		FindKerbs(G);
		WholeTown(G, Town, Roads, false, 0.f);
		const double Before = WholeTown(G, Town, Roads, true, 0.f), Now = WholeTown(G, Town, Roads, true, 500.f);
		Check(Now * 3.0 < Before, "the map: a third of the time waited in the middle of a road, at most", Now / Before);
	}
	std::printf(Failures ? "%d FAILED\n" : "all good\n", Failures);
	return Failures ? 1 : 0;
}
