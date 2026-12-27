// A car and the people who cross in front of it do not wait for each other for ever (GTPWalkLogic.h, GTPPersonAhead.h).
// The car stops at a light with its nose near the line people cross on, the light turns green, and it goes when nobody is
// in front of it; people do what the game has them do, in the same order.
// g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/pedestrians/car_and_people_test.cpp

#include "GTPPersonAhead.h"
#include "GTPWalkLogic.h"

#include <cstdio>

using namespace GTPWalk;

static int Failures = 0;

static void Check(bool bOk, const char* What, double Value)
{
	std::printf("%s %s (%.2f)\n", bOk ? "ok  " : "FAIL", What, Value);
	Failures += bOk ? 0 : 1;
}

struct FSeen
{
	int Trapped = 0;       // cars that had not gone 25 s after their light turned green
	double Longest = 0.0;  // the longest a car stood after that, s
	double Stuck = 0.0;    // the longest somebody stayed within 60 cm of a car, s
	int TurnedBack = 0;
	int SteppedOut = 0;    // times somebody got out of the way of the car that waited for him
	double Fastest = 0.0;  // of the people, cm/s
	int Entered = 0;       // frames where somebody went into the body of a car that stood
};

/** bCorner: two crossings meet in the middle of the road, and whoever goes from one to the other walks past the nose of the car both ways. */
static FSeen Watch(const FSettings& S, bool bCorner = false)
{
	constexpr float Dt = 1.f / 30.f;
	FGraph G;
	const auto Way = [&G](int A, int B, EKind Kind, FPoint From, FPoint To)
	{
		FEdge E;
		E.NodeA = A;
		E.NodeB = B;
		E.Kind = Kind;
		E.Width = 200.f;
		E.Points = {From, To};
		G.Edges.push_back(E);
	};
	// A road 7 m wide along x; people cross it along y at x = 0, a little askew as most crossings of the map.
	if (bCorner)
	{
		Way(0, 1, EKind::Sidewalk, {-2500.f, -350.f}, {-420.f, -350.f});
		Way(1, 2, EKind::Crossing, {-420.f, -350.f}, {0.f, 160.f});
		Way(2, 3, EKind::Crossing, {0.f, 160.f}, {-300.f, 550.f});
		Way(3, 4, EKind::Sidewalk, {-300.f, 550.f}, {-2500.f, 550.f});
	}
	else
	{
		Way(0, 1, EKind::Sidewalk, {-2500.f, -350.f}, {0.f, -350.f});
		Way(1, 2, EKind::Crossing, {0.f, -350.f}, {60.f, 350.f});
		Way(2, 3, EKind::Sidewalk, {60.f, 350.f}, {2500.f, 350.f});
	}
	G.Finalize();
	FSeen Out;
	int Runs = 0;
	// Where the nose stops: from 1.5 m short of the line to 1.5 m past it.
	for (float Nose = -150.f; Nose <= 150.f; Nose += 10.f)
	{
		for (unsigned Draw = 1; Draw <= 6; ++Draw, ++Runs)
		{
			FRng Rng(Draw * 77u);
			std::vector<FWalker> People(8);
			std::vector<double> Near(People.size(), 0.0);
			for (FWalker& W : People)
			{
				Place(G, W, Rng, S);
				W.S = Rng.Range(0.f, G.Edges[static_cast<size_t>(W.Edge)].Length);
			}
			FCarBox Car;
			Car.HalfLength = 230.f;
			Car.HalfWidth = 90.f;
			Car.Center = {Nose - 230.f - 1200.f, 160.f};
			float Speed = 500.f;
			double Stood = 0.0;
			bool bGone = false;
			for (double T = 0.0; T < 70.0 && !bGone; T += Dt)
			{
				const bool bGreen = T > 20.0;
				std::vector<GTPPersonAhead::FPerson> OnRoad;
				for (size_t I = 0; I < People.size(); ++I)
				{
					FWalker& W = People[I];
					FPoint Was, Is, Dir;
					Locate(G, W, Was, Dir);
					const bool bStands = Speed < S.CrossingCarFastSpeed;
					const bool bForward = W.bForward;
					const bool bWasOut = W.bOut;
					const bool bOut = StepOutOfWay(G, W, &Car, bStands ? 1 : 0, S, Dt);
					Out.SteppedOut += bOut && !bWasOut ? 1 : 0;
					const EAround Around = bStands && !bOut && W.Pause <= 0.f ? AvoidBox(G, W, Car, S, Dt) : EAround::Clear;
					const FWalker Before = W;
					FStepResult R = bOut || Around == EAround::Wait ? FStepResult() : Step(G, W, Dt, Rng, S, false);
					const bool bHeld = bStands && !bOut && HoldOutOfCar(G, W, Before, Car, S, Dt);
					W.HeldTime = bHeld ? W.HeldTime + Dt : std::max(0.f, W.HeldTime - Dt);
					if (bHeld)
					{
						R.Speed = 0.f;
						if (W.HeldTime >= S.CarWaitSeconds)
						{
							W.HeldTime = 0.f;
							TurnBack(G, W);
						}
					}
					Out.TurnedBack += Around == EAround::Wait && W.bForward != bForward ? 1 : 0;
					Locate(G, W, Is, Dir);
					Out.Fastest = std::max(Out.Fastest, static_cast<double>(Distance(Is, Was) / Dt));
					Out.Entered += Speed <= 0.f && InCarBox(Car, Is, 0.f) && !InCarBox(Car, Was, 0.f) ? 1 : 0;
					Near[I] = bStands && DepthInCar(Car, Is, 60.f) > 0.f ? Near[I] + Dt : 0.0;
					Out.Stuck = std::max(Out.Stuck, Near[I]);
					if (bOut)
					{
						OnRoad.push_back({Is.X * 0.01f, Is.Y * 0.01f, (Is.X - Was.X) / Dt * 0.01f, (Is.Y - Was.Y) / Dt * 0.01f});
					}
					else if (G.Edges[static_cast<size_t>(W.Edge)].Kind == EKind::Crossing)
					{
						OnRoad.push_back({Is.X * 0.01f, Is.Y * 0.01f, Dir.X * R.Speed * 0.01f, Dir.Y * R.Speed * 0.01f});
					}
				}
				float Free = GTPPersonAhead::Find(Car.Center.X * 0.01f, Car.Center.Y * 0.01f, 0.f, Speed * 0.01f, OnRoad);
				const float ToLight = (Nose - 230.f - Car.Center.X) * 0.01f;
				if (!bGreen && (Free < 0.f || ToLight < Free))
				{
					Free = std::max(ToLight, 0.f);
				}
				const float Wanted = Free < 0.f ? 500.f : std::min(500.f, 100.f * std::sqrt(2.f * 3.f * Free));
				Speed = Wanted < Speed ? std::max(Wanted, Speed - 800.f * Dt) : std::min(Wanted, Speed + 200.f * Dt);
				Speed = Speed < 15.f && Free >= 0.f && Free < 0.1f ? 0.f : Speed;
				Car.Center.X += Speed * Dt;
				Stood += bGreen ? Dt : 0.0;
				bGone = Car.Center.X - 230.f > 150.f;
			}
			Out.Longest = std::max(Out.Longest, Stood);
			Out.Trapped += Stood > 25.0 ? 1 : 0;
		}
	}
	std::printf("     %d cars: %d still there 25 s after their light turned green, the longest %.0f s; somebody within 60 cm of one for %.0f s at most; turned back %d times, stepped out of its way %d times\n",
		Runs, Out.Trapped, Out.Longest, Out.Stuck, Out.TurnedBack, Out.SteppedOut);
	return Out;
}

/** Somebody who walks Aside of his line, round a thing, stands before a car: does its driver still wait for him once he has stepped out of its way? */
static float LeftBefore(const FPoint& Aside, bool bTold, bool bComes, float Seconds, float& OutFastest, float HalfWidth = 95.f, EKind Kind = EKind::Crossing)
{
	constexpr float Dt = 1.f / 30.f;
	const FSettings S;
	FGraph G;
	FEdge E;
	E.NodeA = 0;
	E.NodeB = 1;
	E.Kind = Kind;
	E.Points = {{0.f, -600.f}, {0.f, 600.f}};
	G.Edges.push_back(E);
	G.Finalize();
	FCarBox Car;
	Car.HalfWidth = HalfWidth;
	Car.Center = {-330.f, 0.f};
	Car.bComes = bComes;
	FWalker W;
	W.Edge = 0;
	W.S = 600.f;
	W.AtCarTime = bComes ? 0.f : S.CarOutSeconds;
	FPoint Beside = Aside, At, Dir;
	Locate(G, W, At, Dir);
	FPoint Was{At.X + Beside.X, At.Y + Beside.Y};
	for (float Time = 0.f; Time < Seconds; Time += Dt)
	{
		StepOutOfWay(G, W, &Car, 1, S, Dt, bTold ? &Beside : nullptr);
		Locate(G, W, At, Dir);
		At = {At.X + Beside.X, At.Y + Beside.Y};
		OutFastest = std::max(OutFastest, Distance(At, Was) / Dt);
		Was = At;
	}
	return GTPPersonAhead::Find(Car.Center.X * 0.01f, Car.Center.Y * 0.01f, 0.f, 0.f, {{At.X * 0.01f, At.Y * 0.01f, 0.f, 0.f}});
}

int main()
{
	FSettings Before;
	Before.bLeaveCar = false;
	Before.CarOutSeconds = 0.f;
	Check(Watch(Before).Trapped > 20, "as it was: cars and people wait for each other", 0.0);
	const FSeen Now = Watch(FSettings());
	Check(Now.Trapped == 0, "no car waits for somebody who waits for it", Now.Trapped);
	Check(Now.Stuck < 20.0, "nobody stays against a car longer than a light lasts (s)", Now.Stuck);
	Check(Now.Entered == 0, "and nobody walks into one that stands (frames)", Now.Entered);
	// Where two crossings meet, both ways past the nose: neither left (drive of 26/12, four queues of 33 to 52 s).
	FSettings Stays;
	Stays.CarOutSeconds = 0.f;
	Check(Watch(Stays, true).Trapped > 5, "between two crossings, as it was: neither leaves", 0.0);
	const FSeen Out = Watch(FSettings(), true);
	Check(Out.Trapped == 0, "he steps out of the car's way", Out.Trapped);
	Check(Out.SteppedOut > 0 && Out.Entered == 0, "beside the car, never into it (frames)", Out.Entered);
	Check(Out.Fastest < 340.0, "and nobody jumps (cm/s)", Out.Fastest);
	// He walked round something when the car came (quai Jean Moulin, 26/12: a driver waited over six minutes).
	float Fastest = 0.f;
	Check(LeftBefore({0.f, -60.f}, false, false, 6.f, Fastest) >= 0.f, "60 cm beside his line, as it was: out of the way by his line, still before the car", 0.0);
	bool bClear = true;
	Fastest = 0.f;
	for (const FPoint Aside : {FPoint{0.f, 0.f}, FPoint{0.f, -60.f}, FPoint{0.f, 60.f}, FPoint{-50.f, 30.f}, FPoint{50.f, -30.f}})
	{
		bClear = bClear && LeftBefore(Aside, true, false, 6.f, Fastest) < 0.f;
	}
	Check(bClear, "wherever he walks, out of the way of the car once he has stepped out", 0.0);
	Check(Fastest < 200.f, "and nobody jumps (cm/s)", Fastest);
	Check(LeftBefore({0.f, 0.f}, true, true, 3.f, Fastest) < 0.f, "a car that comes on at a walk: he steps out at once", 0.0);
	// The body of our cars is 80 to 90 cm on each side: 65 cm from it he was still where the driver waits for him, 25 s each time.
	bClear = true;
	for (const float HalfWidth : {75.f, 80.f, 85.f, 87.f, 95.f, 110.f})
	{
		bClear = bClear && LeftBefore({0.f, 0.f}, true, true, 4.f, Fastest, HalfWidth) < 0.f && LeftBefore({0.f, -60.f}, true, false, 6.f, Fastest, HalfWidth) < 0.f;
	}
	Check(bClear, "however narrow the car, its driver waits for him no more", 0.0);
	Check(LeftBefore({0.f, 0.f}, true, true, 4.f, Fastest, 85.f, EKind::Sidewalk) < 0.f, "nor where a walkway goes over the road away from a crossing", 0.0);
	// Who arrives while the car comes on stops where the driver does not count him.
	{
		const FSettings S;
		FGraph G;
		FEdge E;
		E.NodeA = 0;
		E.NodeB = 1;
		E.Kind = EKind::Crossing;
		E.Points = {{0.f, -900.f}, {0.f, 900.f}};
		G.Edges.push_back(E);
		G.Finalize();
		FCarBox Car;
		Car.Center = {-330.f, 0.f};
		Car.HalfWidth = 85.f;
		Car.bComes = true;
		FWalker W;
		W.Edge = 0;
		W.S = 300.f;
		float Nearest = 1e9f;
		for (float Time = 0.f; Time < 3.9f; Time += 1.f / 30.f)
		{
			if (AvoidBox(G, W, Car, S, 1.f / 30.f) != EAround::Wait)
			{
				W.S += 140.f / 30.f;
			}
			FPoint At, Dir;
			Locate(G, W, At, Dir);
			Nearest = std::min(Nearest, std::fabs(At.Y));
		}
		Check(Nearest > 150.f, "who arrives before a car that comes on stops short of its way (cm from its middle)", Nearest);
	}
	// He stands beside the car, and it turns: its flank comes at him.
	{
		const FSettings S;
		FGraph G;
		FEdge E;
		E.NodeA = 0;
		E.NodeB = 1;
		E.Kind = EKind::Crossing;
		E.Points = {{0.f, -900.f}, {0.f, 900.f}};
		G.Edges.push_back(E);
		G.Finalize();
		const auto Deepest = [&G](const FSettings& Rules)
		{
			FCarBox Car;
			Car.HalfWidth = 85.f;
			Car.Center = {-330.f, 0.f};
			Car.bComes = true;
			FWalker W;
			W.Edge = 0;
			W.S = 960.f;
			float Deep = 0.f;
			for (float Time = 0.f; Time < 8.f; Time += 1.f / 30.f)
			{
				StepOutOfWay(G, W, &Car, 1, Rules, 1.f / 30.f);
				FPoint At, Dir;
				Locate(G, W, At, Dir);
				Deep = std::max(Deep, DepthInCar(Car, At, 60.f));
				if (Time > 2.f)
				{
					// At 2 m/s, straight on until its nose is past him, then to his side, as wide as a street corner.
					const float Yaw = std::max(0.f, std::min(1.2f, (Time - 2.6f) * 0.5f));
					Car.Forward = {std::cos(Yaw), std::sin(Yaw)};
					Car.Center = {Car.Center.X + Car.Forward.X * 200.f / 30.f, Car.Center.Y + Car.Forward.Y * 200.f / 30.f};
				}
			}
			return Deep;
		};
		FSettings Old;
		Old.CarComesKerb = 0.f;
		Check(Deepest(Old) > 5.f, "as it was, the car that turned brushed past him (cm nearer than 60)", Deepest(Old));
		Check(Deepest(S) < 30.f, "he steps further off (cm nearer than 60)", Deepest(S));
		// And nobody steps off the kerb before a car that comes on, near its nose; behind it they do.
		FCarBox Car;
		Car.Center = {-500.f, 0.f};
		bool bNear = false, bDangerous = false, bBehind = false, bFar = false;
		LookAtCarThatComes(G.Edges[0], Car.Center, Car.Forward, Car.HalfLength, S, bNear, bDangerous);
		LookAtCarThatComes(G.Edges[0], {500.f, 0.f}, Car.Forward, Car.HalfLength, S, bBehind, bBehind);
		LookAtCarThatComes(G.Edges[0], {-1500.f, 0.f}, Car.Forward, Car.HalfLength, S, bFar, bFar);
		Check(bNear && bDangerous && !bBehind && !bFar, "who arrives stays at the kerb while it passes, and no longer", 0.0);
	}
	std::printf(Failures ? "%d FAILED\n" : "all good\n", Failures);
	return Failures ? 1 : 0;
}
