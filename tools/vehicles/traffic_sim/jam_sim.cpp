// The traffic around a player who drives among it: the cars near him are bodies that steer, see and block each other,
// as in the game; the far ones slide along the lanes. Written after the session of 24 December, where the cars around
// the player stood for good after eight minutes (GTPTrafficJam.h).
//
// Build: g++ -O2 -std=c++17 -I ../../../GranTheftPraline/Source/GranTheftPraline/Public jam_sim.cpp -o jam_sim
// Run:   ./jam_sim lanes.csv [seconds] [runs] [options]
//        ./jam_sim grid [seconds] [runs] [options]     a grid of two-way streets, no file needed
//        ./jam_sim check                               the grid, the rules before against the rules of now (exit code 1 if not better)
//   options: before      none of the rules of GTPTrafficJam.h
//            no-look no-ring no-count no-ends    without one of them
//            blind       the player's car stops behind whatever is ahead of it, as -DemoRoute drives
//            stands      the player stops after two minutes and stands there
//            no-together one lane at a time through a junction; no-room: cars come onto a full way (GTPTrafficRoom.h)
//            lines       a line every 30 s
//            foot=X,Y    the player stands there on foot, no car of his on the road (metres; 95,495: the middle of place Bellecour)
//            far         thirty far cars beside the driven ones, as in the game (AGTPFarTraffic)
#include "GTPDriveLogic.h"
#include "GTPTrafficFar.h"
#include "GTPTrafficGhost.h"
#include "GTPTrafficHeld.h"
#include "GTPTrafficJam.h"
#include "GTPTrafficLights.h"
#include "GTPTrafficRoom.h"

#include <algorithm>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <fstream>
#include <random>
#include <sstream>
#include <string>
#include <vector>

namespace
{
	using GTPTrafficJam::FBody;

	struct FLane
	{
		std::vector<FGTPDrivePoint> Points; // metres
		std::vector<int> Next;
		float Speed = 8.3f;
		int ToJunction = -1, FromJunction = -1;
		bool bInside = false;
		float Length = 0.f;
	};

	float LengthOf(const std::vector<FGTPDrivePoint>& P, int From, int To)
	{
		float Sum = 0.f;
		for (int K = std::max(From, 0); K < To && K + 1 < static_cast<int>(P.size()); ++K)
		{
			Sum += std::hypot(P[static_cast<size_t>(K) + 1].X - P[static_cast<size_t>(K)].X, P[static_cast<size_t>(K) + 1].Y - P[static_cast<size_t>(K)].Y);
		}
		return Sum;
	}

	std::vector<std::string> Split(const std::string& S, char Sep)
	{
		std::vector<std::string> Out;
		std::stringstream In(S);
		std::string Item;
		while (std::getline(In, Item, Sep))
		{
			Out.push_back(Item);
		}
		return Out;
	}

	std::vector<std::string> CsvRow(const std::string& Line)
	{
		std::vector<std::string> Out(1);
		bool bQuoted = false;
		for (const char C : Line)
		{
			if (C == '"')
			{
				bQuoted = !bQuoted;
			}
			else if (C == ',' && !bQuoted)
			{
				Out.emplace_back();
			}
			else
			{
				Out.back() += C;
			}
		}
		return Out;
	}

	std::vector<FLane> ReadLanes(const char* Path)
	{
		std::vector<FLane> Lanes;
		std::ifstream File(Path);
		std::string Line;
		std::getline(File, Line);
		while (std::getline(File, Line))
		{
			if (!Line.empty() && Line.back() == '\r')
			{
				Line.pop_back();
			}
			const std::vector<std::string> F = CsvRow(Line);
			if (F.size() < 9)
			{
				continue;
			}
			FLane L;
			L.Speed = std::stof(F[3]) / 3.6f;
			for (const std::string& P : Split(F[5], ';'))
			{
				const std::vector<std::string> XY = Split(P, ' ');
				L.Points.push_back({std::stof(XY[0]) / 100.f, std::stof(XY[1]) / 100.f});
			}
			for (const std::string& N : Split(F[6], ' '))
			{
				if (!N.empty())
				{
					L.Next.push_back(std::stoi(N));
				}
			}
			L.FromJunction = std::stoi(F[7]);
			L.ToJunction = std::stoi(F[8]);
			Lanes.push_back(L);
		}
		return Lanes;
	}

	/** Size by Size crossroads Block metres apart, as standing_sim.cpp's. */
	std::vector<FLane> GridLanes(int Size, float Block)
	{
		struct FEdge
		{
			int FromX, FromY, ToX, ToY;
		};
		std::vector<FEdge> Edges;
		for (int Y = 0; Y < Size; ++Y)
		{
			for (int X = 0; X < Size; ++X)
			{
				if (X + 1 < Size)
				{
					Edges.push_back({X, Y, X + 1, Y});
					Edges.push_back({X + 1, Y, X, Y});
				}
				if (Y + 1 < Size)
				{
					Edges.push_back({X, Y, X, Y + 1});
					Edges.push_back({X, Y + 1, X, Y});
				}
			}
		}
		std::vector<FLane> Lanes;
		for (const FEdge& E : Edges)
		{
			FLane L;
			L.Speed = 30.f / 3.6f;
			L.ToJunction = E.ToY * Size + E.ToX;
			const float Dx = static_cast<float>(E.ToX - E.FromX), Dy = static_cast<float>(E.ToY - E.FromY);
			for (float Along = 7.f; Along <= Block - 7.f + 0.01f; Along += 4.f)
			{
				L.Points.push_back({(static_cast<float>(E.FromX) * Block) + Dx * Along - Dy * 1.75f, (static_cast<float>(E.FromY) * Block) + Dy * Along + Dx * 1.75f});
			}
			Lanes.push_back(L);
		}
		for (size_t From = 0; From < Edges.size(); ++From)
		{
			for (size_t To = 0; To < Edges.size(); ++To)
			{
				const bool bJoins = Edges[To].FromX == Edges[From].ToX && Edges[To].FromY == Edges[From].ToY;
				const bool bBack = Edges[To].ToX == Edges[From].FromX && Edges[To].ToY == Edges[From].FromY;
				if (bJoins && !bBack)
				{
					Lanes[From].Next.push_back(static_cast<int>(To));
				}
			}
		}
		return Lanes;
	}

	enum ELimit { None, CarAhead, Queue, RedLight, Junction, Held, Wedged, LimitCount };

	struct FCar
	{
		int Id = 0;
		bool bOnRoad = false, bGhost = true;
		float X = 0.f, Y = 0.f, Yaw = 0.f, V = 0.f, Along = 0.f;
		float Stopped = 0.f, Push = 0.f, BackOff = 0.f, Stand = 0.f, BackLeft = 0.f, Driven = 0.f, Blocked = 0.f, LookIn = 0.f, Free = -1.f, NoAsk = 0.f, Go = 0.f, TriedX = 0.f, TriedY = 0.f;
		int Tried = 0;
		int Wedges = 0;
		int Closest = 0, LaneLength = 0;
		std::vector<int> Route;
		std::vector<FGTPDrivePoint> Path;
		FGTPJunctionClaims Junctions;
		int Limit = None;
		int Blocker = -1; // the car its own body would touch first (FreeAhead)
		int Ahead = -1; // the car its probe or its queue meets (an index; the player last)

		FBody Body() const { return {X, Y, std::cos(Yaw), std::sin(Yaw), 2.1f, 0.92f}; }
	};

	struct FOptions
	{
		float Duration = 900.f;
		bool bLook = true, bRing = true, bCount = true, bEnds = true, bInTurn = true, bBlind = false, bStands = false, bLines = false;
		/** On foot at FootX, FootY, and the far cars (AGTPFarTraffic). */
		bool bFoot = false, bFar = false;
		float FootX = 0.f, FootY = 0.f;
		/** The rules of GTPTrafficRoom.h. */
		bool bTogether = true, bRoom = true;
		unsigned Seed = 1;
	};

	struct FResult
	{
		float Moving = 0.f, MovingLate = 0.f, LongestJam = 0.f, PlayerMetres = 0.f, PlayerStood = 0.f, Within100 = 0.f;
		int Rings = 0, BackedOff = 0, TakenStuck = 0, Passed = 0, GivenBack = 0, WentFirst = 0, Swapped = 0, TurnedAway = 0, Empty = 0;
		float NearMoving = 0.f, OnRoad = 0.f; // cars that move within 100 m of him, and cars on the road, on average
	};

	/** A far car (FFarCar of AGTPFarTraffic): it slides along the lanes, sees the cars of its own lane and the lights. */
	struct FFar
	{
		int Lane = -1, Index = 0;
		float Along = 0.f, V = 0.f, X = 0.f, Y = 0.f;
	};

	/** Metres from the front of a car to the first body within Radius of the line straight ahead (UGTPAIDriverComponent::ProbeAhead). */
	float Probe(const FBody& Own, const FBody& Other, float Length, float Radius)
	{
		for (float Along = 0.f; Along <= Length; Along += 0.5f)
		{
			const float Px = Own.X + Own.DirX * (2.3f + Along), Py = Own.Y + Own.DirY * (2.3f + Along);
			const float Dx = Px - Other.X, Dy = Py - Other.Y;
			const float Lx = std::max(0.f, std::fabs(Dx * Other.DirX + Dy * Other.DirY) - Other.HalfLength);
			const float Ly = std::max(0.f, std::fabs(-Dx * Other.DirY + Dy * Other.DirX) - Other.HalfWidth);
			if (Lx * Lx + Ly * Ly < Radius * Radius)
			{
				return Along;
			}
		}
		return -1.f;
	}

	FResult Run(const std::vector<FLane>& Lanes, const FOptions& Options)
	{
		const GTPTrafficJam::FSettings Jam;
		const float Dt = 0.05f, MinSpawn = 40.f, MaxCar = 150.f, StuckSeconds = 35.f, RouteAhead = 50.f, SpawnRoom = 15.f;
		const int NumCars = 28;
		FGTPDriveSettings S;
		std::mt19937 Rng(Options.Seed * 7919u);
		FResult Out;

		// Lanes that never end, for the player: a lane is left out until none of the rest leads only to lanes left out.
		std::vector<bool> bEnds(Lanes.size(), false);
		for (bool bAgain = true; bAgain;)
		{
			bAgain = false;
			for (size_t Index = 0; Index < Lanes.size(); ++Index)
			{
				bool bOpen = false;
				for (const int Next : Lanes[Index].Next)
				{
					bOpen = bOpen || !bEnds[static_cast<size_t>(Next)];
				}
				if (!bEnds[Index] && !bOpen)
				{
					bEnds[Index] = bAgain = true;
				}
			}
		}
		FGTPTrafficLights Lights;
		std::vector<int> Ring, Open;
		for (int Index = 0; Index < static_cast<int>(Lanes.size()); ++Index)
		{
			const FLane& Lane = Lanes[static_cast<size_t>(Index)];
			const std::vector<FGTPDrivePoint>& P = Lane.Points;
			if (P.size() >= 2 && !Lane.bInside)
			{
				Lights.AddApproach(Index, Lane.ToJunction, std::atan2(P.back().Y - P[P.size() - 2].Y, P.back().X - P[P.size() - 2].X));
			}
			if (P.size() >= 4 && !Lane.Next.empty())
			{
				Ring.push_back(Index);
				if (!bEnds[static_cast<size_t>(Index)])
				{
					Open.push_back(Index);
				}
			}
		}
		Lights.Build(FGTPLightTimings());
		FGTPJunctionTable Table;
		Table.bInTurn = Options.bInTurn;
		FGTPHeldLanes HeldLanes;
		HeldLanes.Reset(static_cast<int>(Lanes.size()));
		double Now = 0.0;
		auto ExitsOf = [&Lanes](int Lane, const auto& Visit)
		{
			for (const int Exit : Lanes[static_cast<size_t>(Lane)].Next)
			{
				Visit(Exit);
			}
		};
		auto IsShut = [&](int Lane) { return HeldLanes.IsShut(Lane, ExitsOf, Now); };

		// The last one is the player's car.
		std::vector<FCar> Cars(static_cast<size_t>(NumCars) + 1);
		const int Player = NumCars;
		std::vector<FFar> Fars(Options.bFar ? 30u : 0u);

		// The ways that cross a junction together, and the cars on the way of each lane (GTPTrafficRoom.h).
		const GTPTrafficRoom::FSettings RoomRules;
		std::vector<GTPTrafficRoom::FEnds> Ends;
		for (const FLane& Lane : Lanes)
		{
			Ends.push_back(GTPTrafficRoom::EndsOf(Lane.Points));
		}
		if (Options.bTogether)
		{
			Table.Together = GTPTrafficRoom::FindTogether(Ends, [&Lanes](int Lane) { return Lanes[static_cast<size_t>(Lane)].ToJunction; }, ExitsOf, RoomRules);
		}
		auto CarsAhead = [&](int From)
		{
			return GTPTrafficRoom::CarsAhead(From,
				[&](int Lane)
				{
					int On = 0;
					for (int Index = 0; Index < NumCars; ++Index)
					{
						On += Cars[static_cast<size_t>(Index)].bOnRoad && Cars[static_cast<size_t>(Index)].Route[0] == Lane ? 1 : 0;
					}
					for (const FFar& F : Fars)
					{
						On += F.Lane == Lane ? 1 : 0;
					}
					return On;
				},
				[&](int Lane) { return Lanes[static_cast<size_t>(Lane)].Length; },
				[&](int Lane)
				{
					for (const int Next : Lanes[static_cast<size_t>(Lane)].Next)
					{
						if (!bEnds[static_cast<size_t>(Next)])
						{
							return Next;
						}
					}
					return -1;
				},
				RoomRules);
		};
		auto IsFull = [&](int Lane) { return Options.bRoom && GTPTrafficRoom::IsFull(CarsAhead(Lane), RoomRules); };
		auto Plan = [&](FCar& C)
		{
			const bool bPlayer = C.Id == Player + 1;
			float Ahead = 0.f;
			for (size_t K = 1; K < C.Route.size(); ++K)
			{
				Ahead += Lanes[static_cast<size_t>(C.Route[K])].Length;
			}
			while (Ahead < RouteAhead)
			{
				// The traffic too, when it has the choice, takes a lane that leads somewhere.
				std::vector<int> Next = Lanes[static_cast<size_t>(C.Route.back())].Next;
				if (bPlayer || (Options.bEnds && !bEnds[static_cast<size_t>(C.Route.back())]))
				{
					Next.erase(std::remove_if(Next.begin(), Next.end(), [&](int L) { return bEnds[static_cast<size_t>(L)]; }), Next.end());
				}
				if (Next.empty())
				{
					break;
				}
				const int Pick = bPlayer ? Next[Rng() % Next.size()] : HeldLanes.Pick(static_cast<int>(Next.size()), [&Next](int I) { return Next[static_cast<size_t>(I)]; }, IsShut,
					[&Rng](int N) { return static_cast<int>(Rng() % static_cast<unsigned>(N)); });
				C.Route.push_back(Pick);
				Ahead += Lanes[static_cast<size_t>(Pick)].Length;
			}
			C.Path.clear();
			for (const int Index : C.Route)
			{
				const std::vector<FGTPDrivePoint>& P = Lanes[static_cast<size_t>(Index)].Points;
				C.Path.insert(C.Path.end(), P.begin(), P.end());
			}
			C.LaneLength = static_cast<int>(Lanes[static_cast<size_t>(C.Route[0])].Points.size());
		};
		auto Put = [&](FCar& C, int Lane, int Point, float Speed)
		{
			const std::vector<FGTPDrivePoint>& P = Lanes[static_cast<size_t>(Lane)].Points;
			const FGTPDrivePoint At = P[static_cast<size_t>(Point)], Then = P[static_cast<size_t>(Point) + 1];
			C.Junctions.Clear(Table, C.Id);
			const int Id = C.Id;
			C = FCar();
			C.Id = Id;
			C.bOnRoad = true;
			C.X = At.X;
			C.Y = At.Y;
			C.Yaw = std::atan2(Then.Y - At.Y, Then.X - At.X);
			C.Closest = Point;
			C.V = Speed;
			C.Route.assign(1, Lane);
			Plan(C);
		};
		for (int Index = 0; Index <= NumCars; ++Index)
		{
			Cars[static_cast<size_t>(Index)].Id = Index + 1;
		}
		FCar& Hero = Cars[static_cast<size_t>(Player)];
		if (Options.bFoot)
		{
			// Not a body for the traffic: he stands in the middle of the square, and looks one way.
			Hero.X = Options.FootX;
			Hero.Y = Options.FootY;
			Hero.Yaw = 6.2831853f * static_cast<float>(Rng() % 1000u) / 1000.f;
		}
		else
		{
			Put(Hero, Open[Rng() % Open.size()], 1, 0.f);
			Hero.bGhost = false;
		}

		auto Seen = [&](const FCar& C)
		{
			// His camera: six metres behind his car, 60 degrees each way, down his street (the houses hide the rest).
			const float Ex = Hero.X - 6.f * std::cos(Hero.Yaw), Ey = Hero.Y - 6.f * std::sin(Hero.Yaw);
			const float Dx = C.X - Ex, Dy = C.Y - Ey, Away = std::hypot(Dx, Dy);
			const float Cos = Away > 0.1f ? (Dx * std::cos(Hero.Yaw) + Dy * std::sin(Hero.Yaw)) / Away : 1.f;
			return Cos > 0.5f && (Away < (Options.bFoot ? 90.f : 45.f) || std::fabs(-Dx * std::sin(Hero.Yaw) + Dy * std::cos(Hero.Yaw)) < 12.f);
		};
		auto PutOnRoad = [&](FCar& C)
		{
			for (int Try = 0; Try < 120; ++Try)
			{
				const int Lane = Ring[Rng() % Ring.size()];
				const std::vector<FGTPDrivePoint>& P = Lanes[static_cast<size_t>(Lane)].Points;
				const int Point = 1 + static_cast<int>(Rng() % (P.size() - 3));
				FCar Place;
				Place.X = P[static_cast<size_t>(Point)].X;
				Place.Y = P[static_cast<size_t>(Point)].Y;
				const float Away = std::hypot(Place.X - Hero.X, Place.Y - Hero.Y);
				if (Away < MinSpawn || Away > MaxCar || IsShut(Lane) || Seen(Place) || IsFull(Lane))
				{
					continue;
				}
				bool bFree = true;
				for (const FCar& O : Cars)
				{
					bFree = bFree && !(O.bOnRoad && std::hypot(O.X - Place.X, O.Y - Place.Y) < SpawnRoom);
				}
				if (bFree)
				{
					Put(C, Lane, Point, std::min(Lanes[static_cast<size_t>(Lane)].Speed, 30.f / 3.6f));
					return true;
				}
			}
			return false;
		};
		/** Moves a body, or not when it would run into another: the car stands against it. */
		auto Move = [&](FCar& C, float Metres, float Steering)
		{
			const float NewYaw = GTPDrive::WrapAngle(C.Yaw + Metres / S.WheelBase * std::tan(Steering * S.MaxSteerAngle));
			FBody New = C.Body();
			New.DirX = std::cos(NewYaw);
			New.DirY = std::sin(NewYaw);
			New.X += New.DirX * Metres;
			New.Y += New.DirY * Metres;
			for (const FCar& O : Cars)
			{
				if (O.bOnRoad && !O.bGhost && O.Id != C.Id && std::hypot(O.X - C.X, O.Y - C.Y) < 6.f)
				{
					const FBody B = O.Body();
					if (GTPTrafficJam::Touch(New, B, 0.f) && (!GTPTrafficJam::Touch(C.Body(), B, 0.f) || std::hypot(New.X - B.X, New.Y - B.Y) < std::hypot(C.X - B.X, C.Y - B.Y)))
					{
						// Two bodies of metal slide along each other a little.
						const float Away = std::max(0.1f, std::hypot(New.X - B.X, New.Y - B.Y));
						C.X += 0.01f * (New.X - B.X) / Away;
						C.Y += 0.01f * (New.Y - B.Y) / Away;
						C.V *= 0.5f;
						return;
					}
				}
			}
			C.X = New.X;
			C.Y = New.Y;
			C.Yaw = NewYaw;
			C.Driven += Metres;
		};
		auto RoomBehind = [&](const FCar& C, float Most, int& OutBy)
		{
			OutBy = -1;
			FBody B = C.Body();
			for (float Done = 0.f; Done < Most; Done += 0.25f)
			{
				B.X -= B.DirX * 0.25f;
				B.Y -= B.DirY * 0.25f;
				for (const FCar& O : Cars)
				{
					if (O.bOnRoad && !O.bGhost && O.Id != C.Id && GTPTrafficJam::Touch(B, O.Body(), 0.15f))
					{
						OutBy = O.Id - 1;
						return Done;
					}
				}
			}
			return Most;
		};

		// The far cars: placed 120 to 250 m from him, and each one that comes within 90 m takes the part of the farthest
		// driven ghost, which becomes the far car in its place (AGTPFarTraffic::Tick and Promote).
		std::vector<GTPFar::FLanePath> Paths;
		for (const FLane& Lane : Lanes)
		{
			Paths.push_back(GTPFar::MakeLanePath(Lane.Points));
		}
		auto PlaceFar = [&](FFar& F)
		{
			F.Lane = -1;
			for (int Try = 0; Try < 400 && F.Lane < 0; ++Try)
			{
				const int Lane = Ring[Rng() % Ring.size()];
				const std::vector<FGTPDrivePoint>& P = Lanes[static_cast<size_t>(Lane)].Points;
				const int Point = 1 + static_cast<int>(Rng() % (P.size() - 3));
				FCar Place;
				Place.X = P[static_cast<size_t>(Point)].X;
				Place.Y = P[static_cast<size_t>(Point)].Y;
				const float Away = std::hypot(Place.X - Hero.X, Place.Y - Hero.Y);
				bool bFree = Away >= 120.f && Away <= 250.f && !Seen(Place) && !IsFull(Lane);
				for (const FCar& O : Cars)
				{
					bFree = bFree && !(O.bOnRoad && std::hypot(O.X - Place.X, O.Y - Place.Y) < 15.f);
				}
				for (const FFar& O : Fars)
				{
					bFree = bFree && !(&O != &F && O.Lane >= 0 && std::hypot(O.X - Place.X, O.Y - Place.Y) < 15.f);
				}
				if (bFree)
				{
					F = {Lane, Point, 0.f, Lanes[static_cast<size_t>(Lane)].Speed * 0.8f, Place.X, Place.Y};
				}
			}
		};
		auto TickFar = [&]()
		{
			std::vector<std::vector<float>> Occupants(Lanes.size());
			for (const FFar& F : Fars)
			{
				if (F.Lane >= 0)
				{
					Occupants[static_cast<size_t>(F.Lane)].push_back(GTPFar::DistanceOnLane(Paths[static_cast<size_t>(F.Lane)], F.Index, F.Along));
				}
			}
			for (int Index = 0; Index < NumCars; ++Index)
			{
				const FCar& C = Cars[static_cast<size_t>(Index)];
				if (C.bOnRoad)
				{
					Occupants[static_cast<size_t>(C.Route[0])].push_back(GTPFar::DistanceOnLane(Paths[static_cast<size_t>(C.Route[0])], C.Closest, 0.f));
				}
			}
			for (FFar& F : Fars)
			{
				if (F.Lane < 0)
				{
					if (Rng() % 20u == 0u)
					{
						PlaceFar(F);
					}
					continue;
				}
				const size_t On = static_cast<size_t>(F.Lane);
				const float At = GTPFar::DistanceOnLane(Paths[On], F.Index, F.Along);
				const float StopAt = Lights.StopDistance(F.Lane, static_cast<float>(Now), Paths[On].Length - At, F.V, 3.f);
				F.V = GTPGhost::NextSpeed(F.V, GTPFar::WantSpeed(Lanes[On].Speed, GTPFar::GapAhead(At, Occupants[On]), StopAt, 8.f, 3.f), 2.f, 6.f, Dt);
				FGTPDrivePoint Moved{F.X, F.Y};
				float Yaw = 0.f;
				bool bDeadEnd = false;
				if (!GTPGhost::Advance(Paths[On].Points, F.Index, F.Along, F.V * Dt, Moved, Yaw) && F.V > 0.f)
				{
					std::vector<int> Next = Lanes[On].Next;
					if (Options.bEnds && !bEnds[On])
					{
						Next.erase(std::remove_if(Next.begin(), Next.end(), [&](int L) { return bEnds[static_cast<size_t>(L)]; }), Next.end());
					}
					bDeadEnd = Next.empty();
					F.V = bDeadEnd ? 0.f : F.V;
					if (!bDeadEnd)
					{
						F.Lane = Next[Rng() % Next.size()];
						F.Index = 0;
						F.Along = 0.f;
					}
				}
				F.X = Moved.X;
				F.Y = Moved.Y;
				const float Away = std::hypot(F.X - Hero.X, F.Y - Hero.Y);
				bool bSwapped = false;
				FCar Place;
				Place.X = F.X;
				Place.Y = F.Y;
				const bool bToFull = Away < 90.f && IsFull(F.Lane) && !Seen(Place);
				Out.TurnedAway += bToFull ? 1 : 0;
				if (Away < 90.f && !bToFull)
				{
					std::vector<float> Distances;
					std::vector<int> Who;
					for (int Index = 0; Index < NumCars; ++Index)
					{
						const FCar& C = Cars[static_cast<size_t>(Index)];
						if (C.bOnRoad && C.bGhost)
						{
							Distances.push_back(100.f * std::hypot(C.X - Hero.X, C.Y - Hero.Y));
							Who.push_back(Index);
						}
					}
					const int Pick = GTPFar::PickSwap(Distances, 9000.f, 100.f * Away);
					if (Pick >= 0)
					{
						FCar& C = Cars[static_cast<size_t>(Who[static_cast<size_t>(Pick)])];
						const FFar Was = F;
						F = {C.Route[0], std::min(C.Closest, static_cast<int>(Lanes[static_cast<size_t>(C.Route[0])].Points.size()) - 2), 0.f, C.V, C.X, C.Y};
						Put(C, Was.Lane, std::min(Was.Index, static_cast<int>(Lanes[static_cast<size_t>(Was.Lane)].Points.size()) - 2), Was.V);
						bSwapped = true;
						++Out.Swapped;
					}
				}
				if (!bSwapped && (bToFull || Away < 50.f || Away > 250.f || bDeadEnd) && !Seen(Place))
				{
					PlaceFar(F);
				}
			}
		};
		for (FFar& F : Fars)
		{
			PlaceFar(F);
		}

		float NextSpawn = 0.f, NextSample = 10.f, NextRing = 0.f, JamSince = -1.f;
		int Samples = 0, LateSamples = 0;
		for (float T = 0.f; T < Options.Duration; T += Dt)
		{
			Now = static_cast<double>(T);
			if (T >= NextSpawn)
			{
				NextSpawn = T + 0.5f;
				int PutNow = 0;
				for (int Index = 0; Index < NumCars && PutNow < 4; ++Index)
				{
					FCar& C = Cars[static_cast<size_t>(Index)];
					PutNow += !C.bOnRoad && PutOnRoad(C) ? 1 : 0;
				}
			}
			TickFar();
			for (int Index = 0; Index <= NumCars; ++Index)
			{
				FCar& C = Cars[static_cast<size_t>(Index)];
				if (!C.bOnRoad)
				{
					continue;
				}
				const bool bPlayer = Index == Player;
				const float Away = std::hypot(C.X - Hero.X, C.Y - Hero.Y);
				if (!bPlayer)
				{
					const bool bWants = GTPGhost::WantsGhost(C.bGhost, Away, 90.f, 70.f);
					bool bInside = false;
					if (C.bGhost && !bWants)
					{
						for (const FCar& O : Cars)
						{
							bInside = bInside || (O.bOnRoad && !O.bGhost && O.Id != C.Id && GTPTrafficJam::Touch(C.Body(), O.Body(), 0.1f));
						}
					}
					if (!bInside)
					{
						C.Along = bWants && !C.bGhost ? 0.f : C.Along;
						C.bGhost = bWants;
					}
				}
				const FLane& Lane = Lanes[static_cast<size_t>(C.Route[0])];
				C.Stopped = std::fabs(C.V) < 0.3f ? C.Stopped + Dt : 0.f;
				if (std::fabs(C.Driven) > Jam.FreeAfterMetres || C.bGhost)
				{
					C.Driven = 0.f;
					if (Options.bCount)
					{
						C.Wedges = 0;
					}
				}
				C.Limit = None;
				C.Ahead = -1;
				float Obstacle = -1.f, Leader = -1.f;
				if (!C.bGhost)
				{
					const FBody Own = C.Body();
					for (int Other = 0; Other <= NumCars; ++Other)
					{
						const FCar& O = Cars[static_cast<size_t>(Other)];
						if (Other == Index || !O.bOnRoad || std::hypot(O.X - C.X, O.Y - C.Y) > 48.f)
						{
							continue;
						}
						const float Hit = Probe(Own, O.Body(), 40.f, 0.9f);
						if (Hit >= 0.f && (Obstacle < 0.f || Hit < Obstacle))
						{
							Obstacle = Hit;
							C.Limit = CarAhead;
							C.Ahead = Other;
							Leader = std::max(0.f, O.V * std::cos(O.Yaw - C.Yaw));
						}
					}
				}
				// Standing behind a car: is it on its way at all?
				bool bCreep = false;
				auto Look = [&]()
				{
					if (!C.bGhost && (C.Stopped > Jam.LookAfter || C.Free >= 0.f))
					{
						C.LookIn -= Dt;
						if (C.LookIn <= 0.f)
						{
							C.LookIn = 0.25f;
							std::vector<FBody> Others;
							std::vector<int> Who;
							for (int Other = 0; Other <= NumCars; ++Other)
							{
								const FCar& O = Cars[static_cast<size_t>(Other)];
								if (O.bOnRoad && Other != Index && std::hypot(O.X - C.X, O.Y - C.Y) < 20.f)
								{
									Others.push_back(O.Body());
									Who.push_back(Other);
								}
							}
							const bool bWasFree = C.Free >= 0.f;
							int By = -1;
							const float Free = GTPTrafficJam::FreeAhead(C.Path, C.Closest, C.Body(), Others, S, Jam.SideMargin, 14.f, &By);
							C.Free = Free >= Jam.FreeToGo || (bWasFree && Free >= 2.f) ? Free : -1.f;
							C.Blocker = By >= 0 && Free < 4.f ? Who[static_cast<size_t>(By)] : -1;
							Out.Passed += !bWasFree && C.Free >= 0.f ? 1 : 0;
						}
						bCreep = C.Free >= 0.f && C.Limit != None;
					}
					else
					{
						C.Free = -1.f;
						C.Blocker = -1;
					}
					if (bCreep)
					{
						Obstacle = C.Free + S.SafeGap - 1.f;
						C.Limit = None;
						Leader = -1.f;
					}
				};
				if (bPlayer)
				{
					if (Options.bLook && !Options.bBlind)
					{
						Look();
					}
					int Closest = C.Closest;
					const float Cruise = Options.bStands && T > 120.f ? 0.f : 40.f / 3.6f;
					const FGTPDriveCommand Command = GTPDrive::Decide(C.Path, C.X, C.Y, C.Yaw, C.V, std::min(Cruise, bCreep ? Jam.CreepSpeed : 30.f / 3.6f), Obstacle, S, Closest);
					C.Closest = Closest;
					C.V = std::max(0.f, C.V + (Command.Throttle * 2.6f - Command.Brake * 8.f) * Dt);
					const float WasX = C.X, WasY = C.Y;
					Move(C, C.V * Dt, Command.Steering);
					Out.PlayerMetres += std::hypot(C.X - WasX, C.Y - WasY);
					Out.PlayerStood = std::max(Out.PlayerStood, C.Stopped);
				}
				else
				{
					// The nearest car of its lane or the next one, as AGTPTrafficNetwork::GapAlongLanes.
					const int Next = C.Route.size() > 1 ? C.Route[1] : -1;
					for (int Other = 0; Other < NumCars; ++Other)
					{
						const FCar& O = Cars[static_cast<size_t>(Other)];
						if (Other == Index || !O.bOnRoad)
						{
							continue;
						}
						float Along = -1.f;
						if (O.Route[0] == C.Route[0] && O.Closest > C.Closest)
						{
							Along = LengthOf(Lane.Points, C.Closest, O.Closest);
						}
						else if (Next >= 0 && O.Route[0] == Next)
						{
							Along = LengthOf(Lane.Points, C.Closest, static_cast<int>(Lane.Points.size()) - 1) + LengthOf(Lanes[static_cast<size_t>(Next)].Points, 0, O.Closest);
						}
						const float Gap = std::max(0.f, Along - 4.2f);
						if (Along >= 0.f && Along < 40.f && (Obstacle < 0.f || Gap < Obstacle))
						{
							Obstacle = Gap;
							C.Limit = Queue;
							C.Ahead = Other;
							Leader = -1.f;
						}
					}
					if (Options.bLook)
					{
						Look();
					}
					const FGTPDrivePoint End = Lane.Points.back(), BeforeEnd = Lane.Points[Lane.Points.size() - 2];
					const float Ex = End.X - BeforeEnd.X, Ey = End.Y - BeforeEnd.Y, El = std::hypot(Ex, Ey);
					const float ToLaneEnd = El < 1e-4f ? std::hypot(End.X - C.X, End.Y - C.Y) : ((End.X - C.X) * Ex + (End.Y - C.Y) * Ey) / El;
					const float LightStop = Lights.StopDistance(C.Route[0], T, ToLaneEnd, C.V, S.ComfortDecel);
					if (LightStop >= 0.f && (Obstacle < 0.f || LightStop < Obstacle))
					{
						Obstacle = LightStop;
						C.Limit = RedLight;
					}
					if (LightStop >= 0.f)
					{
						C.Junctions.Drop(Table, C.Id, Lane.ToJunction);
					}
					C.Go -= Dt;
					const float AskedLine = C.Junctions.Update(Table, C.Id, LightStop >= 0.f || C.NoAsk > 0.f || C.Go > 0.f ? -1 : Lane.ToJunction, End, C.X, C.Y, C.V, S.ComfortDecel, C.Stopped, C.Route[0], false,
						C.Route.size() > 1 ? C.Route[1] : -1);
					const float StopLine = Lane.bInside ? -1.f : AskedLine;
					if (C.NoAsk > 0.f)
					{
						// It lets the others through first: held where it stands, before its junction.
						C.NoAsk -= Dt;
						Obstacle = 0.f;
						C.Limit = Held;
					}
					if (StopLine >= 0.f && (Obstacle < 0.f || StopLine < Obstacle))
					{
						Obstacle = StopLine;
						C.Limit = Junction;
					}
					if (C.bGhost)
					{
						int DecideClosest = C.Closest;
						const FGTPDriveCommand Command = GTPDrive::Decide(C.Path, C.X, C.Y, C.Yaw, C.V, Lane.Speed, Obstacle, S, DecideClosest);
						C.V = GTPGhost::NextSpeed(std::max(0.f, C.V), Command.TargetSpeed, 2.f, 6.f, Dt);
						FGTPDrivePoint Position{C.X, C.Y};
						GTPGhost::Advance(C.Path, C.Closest, C.Along, C.V * Dt, Position, C.Yaw);
						C.X = Position.X;
						C.Y = Position.Y;
					}
					else if (C.BackLeft > 0.f)
					{
						// Asked to back off: straight back, then it lets the others go.
						C.Limit = Held;
						C.V = std::max(-1.5f, C.V - 2.f * Dt);
						const float WasX = C.X, WasY = C.Y;
						Move(C, C.V * Dt, 0.f);
						const float Moved = std::hypot(C.X - WasX, C.Y - WasY);
						C.BackLeft = Moved > 0.f ? C.BackLeft - Moved : 0.f;
						if (C.BackLeft <= 0.f)
						{
							C.BackLeft = 0.f;
							C.V = 0.f;
							C.Stand = Jam.LetGoSeconds;
						}
					}
					else if (C.Stand > 0.f)
					{
						C.Limit = Held;
						C.Stand -= Dt;
						C.V = 0.f;
					}
					else
					{
						int Closest = C.Closest;
						const FGTPDriveCommand Command = GTPDrive::Decide(C.Path, C.X, C.Y, C.Yaw, C.V, bCreep ? std::min(Lane.Speed, Jam.CreepSpeed) : Lane.Speed, Obstacle, S, Closest, Leader);
						C.Closest = Closest;
						if (C.BackOff > 0.f)
						{
							C.BackOff -= Dt;
							C.Limit = Wedged;
							C.V = std::max(-2.f, C.V - 2.f * Dt);
							Move(C, C.V * Dt, -Command.Steering);
						}
						else
						{
							C.Push = Command.Throttle > 0.5f && std::fabs(C.V) < 0.3f ? C.Push + Dt : 0.f;
							if (!Options.bCount && C.V > 3.f)
							{
								C.Wedges = 0;
							}
							C.Limit = C.Push > 1.f ? Wedged : C.Limit;
							if (C.Push > 3.f)
							{
								C.Push = 0.f;
								C.BackOff = 1.5f;
								++C.Wedges;
							}
							C.V = std::max(0.f, std::max(0.f, C.V) + (Command.Throttle * 2.6f - Command.Brake * 8.f) * Dt);
							Move(C, C.V * Dt, Command.Steering);
						}
					}
					if (HeldLanes.ShouldReport(C.Stopped, C.Limit == CarAhead || C.Limit == Queue, false))
					{
						HeldLanes.Report(C.Route[0], Now);
					}
					const std::vector<int>& Exits = Lane.Next;
					if (C.Route.size() > 1 && (ToLaneEnd > 8.f || std::fabs(C.V) < 0.3f)
						&& FGTPHeldLanes::ShouldTurnAway(C.Route[1], static_cast<int>(Exits.size()), [&Exits](int I) { return Exits[static_cast<size_t>(I)]; }, IsShut))
					{
						C.Route.resize(1);
						Plan(C);
					}
				}
				if (C.Closest >= C.LaneLength && C.Route.size() > 1)
				{
					C.Closest -= C.LaneLength;
					C.Route.erase(C.Route.begin());
					Plan(C);
				}
				if (!bPlayer)
				{
					const bool bDeadEnd = C.Route.size() == 1 && Lanes[static_cast<size_t>(C.Route[0])].Next.empty() && C.Closest >= C.LaneLength - 2 && C.V < 0.5f;
					const bool bStuck = bDeadEnd || C.Stopped > StuckSeconds || C.Wedges >= 3;
					if (((Away > MaxCar || bStuck) && !Seen(C)) || (Options.bEnds && bDeadEnd && Away > 80.f))
					{
						Out.TakenStuck += Away > MaxCar ? 0 : 1;
						C.Junctions.Clear(Table, C.Id);
						C.bOnRoad = false;
					}
				}
			}
			if (Options.bRing && T >= NextRing)
			{
				NextRing = T + 1.f;
				std::vector<GTPTrafficJam::FWaiting> Waiting(Cars.size());
				for (size_t Index = 0; Index < Cars.size(); ++Index)
				{
					const FCar& C = Cars[Index];
					if (!C.bOnRoad)
					{
						continue;
					}
					Waiting[Index].Stood = C.Stand > 0.f || C.BackLeft > 0.f || C.NoAsk > 0.f ? 0.f : C.Stopped;
					if (C.Blocker >= 0)
					{
						Waiting[Index].For = C.Blocker;
					}
					else if (C.Limit == CarAhead || C.Limit == Queue)
					{
						Waiting[Index].For = C.Ahead;
					}
					else if (C.Limit == Junction || C.Limit == RedLight)
					{
						const int At = Lanes[static_cast<size_t>(C.Route[0])].ToJunction;
						Waiting[Index].For = Table.HolderOtherThan(At, C.Id) - 1;
					}
				}
				std::vector<bool> bDone(Cars.size(), false);
				for (int Start = 0; Start <= NumCars; ++Start)
				{
					const std::vector<int> Found = GTPTrafficJam::FindRing(Waiting, Start, Jam.RingAfter);
					bool bNew = !Found.empty();
					for (const int Each : Found)
					{
						bNew = bNew && !bDone[static_cast<size_t>(Each)];
						bDone[static_cast<size_t>(Each)] = true;
					}
					if (!bNew)
					{
						continue;
					}
					++Out.Rings;
					int Best = -1;
					bool bGave = false;
					int Rear = -1;
					float RearRoom = 0.f;
					float BestRoom = Jam.LeastBackOff;
					for (const int Each : Found)
					{
						FCar& C = Cars[static_cast<size_t>(Each)];
						if (Each != Player && C.Free >= Jam.FreeToGo && C.Go <= 0.f && !bGave)
						{
							// Its way is free, only its turn or the room beyond holds it: it goes first.
							C.Go = Jam.LetGoSeconds;
							++Out.WentFirst;
							bGave = true;
						}
					}
					for (const int Each : Found)
					{
						FCar& C = Cars[static_cast<size_t>(Each)];
						if (Each == Player || bGave)
						{
							continue;
						}
						// It stands before the junction it keeps: given back.
						const int At = Lanes[static_cast<size_t>(C.Route[0])].ToJunction;
						// Not twice at the same place: what did not undo the ring will not.
						const bool bAgain = C.Tried > 0 && std::hypot(C.X - C.TriedX, C.Y - C.TriedY) < 3.f;
						bool bKeeps = false;
						for (const FGTPJunctionClaims::FClaim& Claim : C.Junctions.Claims)
						{
							bKeeps = bKeeps || (!bAgain && Claim.Junction == At);
						}
						if (bKeeps)
						{
							C.Junctions.Drop(Table, C.Id, At);
							C.NoAsk = Jam.LetGoSeconds;
							C.Tried = 1;
							C.TriedX = C.X;
							C.TriedY = C.Y;
							++Out.GivenBack;
							bGave = true;
							break;
						}
						int Behind = -1;
						const float Room = C.bGhost ? 0.f : RoomBehind(C, Jam.BackOffMetres, Behind);
						// No room: the last of those who stand behind it makes some.
						int Last = -1;
						float LastRoom = 0.f;
						for (int Step = 0; Room <= Jam.LeastBackOff && Step < 8 && Behind >= 0 && Behind != Player && LastRoom <= Jam.LeastBackOff; ++Step)
						{
							Last = Behind;
							const FCar& B = Cars[static_cast<size_t>(Last)];
							LastRoom = B.bGhost || B.BackLeft > 0.f || std::cos(B.Yaw - C.Yaw) < 0.5f ? 0.f : RoomBehind(B, Jam.BackOffMetres, Behind);
						}
						if (LastRoom > Jam.LeastBackOff && Best < 0)
						{
							Rear = Last;
							RearRoom = LastRoom;
						}
						if (Room > BestRoom)
						{
							BestRoom = Room;
							Best = Each;
						}
					}
					Best = Best >= 0 || bGave ? Best : Rear;
					BestRoom = Best >= 0 && Best == Rear ? RearRoom : BestRoom;
					if (Best >= 0 && !bGave)
					{
						Cars[static_cast<size_t>(Best)].BackLeft = BestRoom - 0.2f;
						++Out.BackedOff;
					}
				}
			}
			if (T >= NextSample)
			{
				NextSample += 10.f;
				int Moving = 0, OnRoad = 0, Within = 0, NearMoving = 0;
				int Why[LimitCount] = {};
				for (int Index = 0; Index < NumCars; ++Index)
				{
					const FCar& C = Cars[static_cast<size_t>(Index)];
					OnRoad += C.bOnRoad ? 1 : 0;
					Moving += C.bOnRoad && std::fabs(C.V) > 1.f ? 1 : 0;
					NearMoving += C.bOnRoad && std::fabs(C.V) > 1.f && std::hypot(C.X - Hero.X, C.Y - Hero.Y) < 100.f ? 1 : 0;
					Within += C.bOnRoad && std::hypot(C.X - Hero.X, C.Y - Hero.Y) < 100.f ? 1 : 0;
					Why[C.Limit] += C.bOnRoad && std::fabs(C.V) <= 1.f ? 1 : 0;
				}
				const float Share = OnRoad > 0 ? 100.f * static_cast<float>(Moving) / static_cast<float>(OnRoad) : 0.f;
				if (T > 60.f)
				{
					++Samples;
					Out.Moving += Share;
					Out.Within100 += static_cast<float>(Within);
					Out.NearMoving += static_cast<float>(NearMoving);
					Out.OnRoad += static_cast<float>(OnRoad);
					Out.Empty += Moving == 0 ? 1 : 0;
					if (T > Options.Duration * 0.5f)
					{
						++LateSamples;
						Out.MovingLate += Share;
					}
				}
				JamSince = Share > 20.f ? -1.f : (JamSince < 0.f ? T : JamSince);
				Out.LongestJam = std::max(Out.LongestJam, JamSince < 0.f ? 0.f : T - JamSince + 10.f);
				if (Options.bLines && static_cast<int>(T + 0.5f) % 30 == 0)
				{
					std::printf("  t=%4.0f moving %2d of %2d (within 100 m %2d) | car %d queue %d red %d junction %d held %d wedged %d none %d | player stood %.0f s\n", T, Moving, OnRoad, Within,
						Why[CarAhead], Why[Queue], Why[RedLight], Why[Junction], Why[Held], Why[Wedged], Why[None], Hero.Stopped);
				}
			}
		}
		Out.Moving /= static_cast<float>(std::max(1, Samples));
		Out.Within100 /= static_cast<float>(std::max(1, Samples));
		Out.NearMoving /= static_cast<float>(std::max(1, Samples));
		Out.OnRoad /= static_cast<float>(std::max(1, Samples));
		Out.MovingLate /= static_cast<float>(std::max(1, LateSamples));
		return Out;
	}

	struct FSummary
	{
		float Moving = 0.f, Late = 0.f, WorstJam = 0.f, Jams = 0.f;
		int HeldUp = 0; // runs in which the player stood three minutes or more
	};

	FSummary RunAll(const std::vector<FLane>& Lanes, FOptions Options, int Runs, const char* Name, bool bEach)
	{
		FSummary Sum;
		int Rings = 0, First = 0, Given = 0, Back = 0, Taken = 0, Passed = 0, Swapped = 0, Away = 0, Empty = 0;
		float Metres = 0.f, Stood = 0.f, Within = 0.f, NearMoving = 0.f, OnRoad = 0.f;
		for (int Index = 1; Index <= Runs; ++Index)
		{
			Options.Seed = static_cast<unsigned>(Index);
			const FResult R = Run(Lanes, Options);
			if (bEach)
			{
				std::printf("run %2d: moving %.0f %% (second half %.0f %%), longest jam %.0f s, player %.0f m, stood %.0f s at most; rings %d, went first %d, given back %d, backed off %d, passed %d, taken away stuck %d\n", Index,
					R.Moving, R.MovingLate, R.LongestJam, R.PlayerMetres, R.PlayerStood, R.Rings, R.WentFirst, R.GivenBack, R.BackedOff, R.Passed, R.TakenStuck);
			}
			Sum.Moving += R.Moving / static_cast<float>(Runs);
			Sum.Late += R.MovingLate / static_cast<float>(Runs);
			Sum.WorstJam = std::max(Sum.WorstJam, R.LongestJam);
			Sum.Jams += R.LongestJam >= 60.f ? 1.f : 0.f;
			Sum.HeldUp += R.PlayerStood >= 180.f ? 1 : 0;
			Rings += R.Rings;
			First += R.WentFirst;
			Given += R.GivenBack;
			Back += R.BackedOff;
			Taken += R.TakenStuck;
			Passed += R.Passed;
			Metres += R.PlayerMetres / static_cast<float>(Runs);
			Within += R.Within100 / static_cast<float>(Runs);
			NearMoving += R.NearMoving / static_cast<float>(Runs);
			OnRoad += R.OnRoad / static_cast<float>(Runs);
			Swapped += R.Swapped;
			Away += R.TurnedAway;
			Empty += R.Empty;
			Stood = std::max(Stood, R.PlayerStood);
		}
		std::printf("%s, %d runs of %.0f s: moving %.0f %% (second half %.0f %%), a jam of a minute or more in %.0f runs, longest %.0f s; within 100 m %.1f; player %.0f m, stood %.0f s at most, three minutes or more in %d runs; "
			"rings %d, went first %d, given back %d, backed off %d, passed %d, taken away stuck %d\n", Name, Runs, Options.Duration, Sum.Moving, Sum.Late, Sum.Jams, Sum.WorstJam, Within, Metres, Stood, Sum.HeldUp, Rings, First, Given, Back, Passed, Taken);
		std::printf("  cars on the road %.1f, moving within 100 m %.1f, samples with none moving %d; far cars swapped %d, sent elsewhere rather than into a full street %d\n", OnRoad, NearMoving, Empty, Swapped, Away);
		return Sum;
	}
}

int main(int Argc, char** Argv)
{
	if (Argc < 2)
	{
		std::fprintf(stderr, "usage: jam_sim lanes.csv|grid|check [seconds] [runs] [before] [no-look] [no-ring] [no-count] [no-ends] [no-turn] [no-together] [no-room] [no-inside] [blind] [stands] [lines]\n");
		return 2;
	}
	const bool bCheck = std::strcmp(Argv[1], "check") == 0;
	std::vector<FLane> Lanes = bCheck || std::strcmp(Argv[1], "grid") == 0 ? GridLanes(6, 70.f) : ReadLanes(Argv[1]);
	if (Lanes.empty())
	{
		std::fprintf(stderr, "no lane read from %s\n", Argv[1]);
		return 2;
	}
	for (FLane& Lane : Lanes)
	{
		Lane.Length = LengthOf(Lane.Points, 0, 1 << 20);
		Lane.bInside = GTPTrafficRoom::IsInside(Lane.FromJunction, Lane.ToJunction, Lane.Length, GTPTrafficRoom::FSettings());
	}
	FOptions Options;
	Options.Duration = Argc > 2 ? static_cast<float>(std::atof(Argv[2])) : 900.f;
	const int Runs = Argc > 3 ? std::max(1, std::atoi(Argv[3])) : 8;
	for (int Index = 4; Index < Argc; ++Index)
	{
		const bool bBefore = std::strcmp(Argv[Index], "before") == 0;
		Options.bLook = Options.bLook && !bBefore && std::strcmp(Argv[Index], "no-look") != 0;
		Options.bRing = Options.bRing && !bBefore && std::strcmp(Argv[Index], "no-ring") != 0;
		Options.bCount = Options.bCount && !bBefore && std::strcmp(Argv[Index], "no-count") != 0;
		Options.bEnds = Options.bEnds && !bBefore && std::strcmp(Argv[Index], "no-ends") != 0;
		Options.bInTurn = Options.bInTurn && !bBefore && std::strcmp(Argv[Index], "no-turn") != 0;
		Options.bBlind = Options.bBlind || std::strcmp(Argv[Index], "blind") == 0;
		Options.bStands = Options.bStands || std::strcmp(Argv[Index], "stands") == 0;
		Options.bLines = Options.bLines || std::strcmp(Argv[Index], "lines") == 0;
		Options.bTogether = Options.bTogether && !bBefore && std::strcmp(Argv[Index], "no-together") != 0;
		Options.bRoom = Options.bRoom && !bBefore && std::strcmp(Argv[Index], "no-room") != 0;
		if (bBefore || std::strcmp(Argv[Index], "no-inside") == 0)
		{
			for (FLane& Lane : Lanes)
			{
				Lane.bInside = false;
			}
		}
		Options.bFar = Options.bFar || std::strcmp(Argv[Index], "far") == 0;
		Options.bFoot = Options.bFoot || std::sscanf(Argv[Index], "foot=%f,%f", &Options.FootX, &Options.FootY) == 2;
	}
	if (bCheck)
	{
		// What the rules have to keep on a grid with no file: at least 15 % more cars moving than without them, and
		// the player held up for three minutes or more in a quarter of the runs at most of those where he was.
		Options = FOptions();
		Options.Duration = 600.f;
		const FSummary Now = RunAll(Lanes, Options, 10, "the rules of now", false);
		Options.bLook = Options.bRing = Options.bCount = Options.bEnds = Options.bInTurn = Options.bTogether = Options.bRoom = false;
		const FSummary Before = RunAll(Lanes, Options, 10, "without them", false);
		const bool bBetter = Now.Moving >= 1.15f * Before.Moving && Before.HeldUp >= 4 && Now.HeldUp * 4 <= Before.HeldUp;
		std::printf(bBetter ? "PASS\n" : "FAIL\n");
		return bBetter ? 0 : 1;
	}
	RunAll(Lanes, Options, Runs, Argv[1], true);
	return 0;
}
