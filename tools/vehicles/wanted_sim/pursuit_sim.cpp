// A whole pursuit, director and drivers, replayed outside Unreal: how much of a flight a police car is within 80 m.
//   g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/vehicles/wanted_sim/pursuit_sim.cpp -o /tmp/pursuit_sim && /tmp/pursuit_sim
// With the lanes of the map and flights read in the game's logs (neither is in the repository):
//   /tmp/pursuit_sim L_City_RueDeLaRepublique.lanes.csv L_City_RueDeLaRepublique.circuit.csv flight1.track flight2.track ...
//   A track is one line a second: "t km/h x_cm y_cm", from the "DemoDrive t=" lines of the -GTARun pass.
//
// The decisions are the game's own headers (way, pedals, steering, where a car is made, when one is taken away). The
// car is a bicycle that picks up at 3.2 m/s2 and brakes at 8.5, as measured on the police cars of gates 113 and 115;
// the traffic is something slower met on the way every few seconds. One try in two finds no place on his road, as in the
// game's lines. On five flights of 23/12 it gives 26 % of the time within 80 m until gate 115 (the game: 29 %), 35 %
// when a level's new car is taken for a replacement (the game: 45 %, 18 at worst) and 61 %, one flight in ten under 35,
// when that car is made on any lane where his road has no place (the game: 58 %, 21 at worst). It knows nothing of the cars that hold one another. It
// compares two ways of doing things; it does not say what the game will measure.
//
// Three flights of 25/12: 14, 95 and 40 % in the game, 78 here, for here the units took the lanes of the flight circuit
// and their clean lines. Off those lines: 53 %, 23 for one flight in ten, and 75 without the jogs of the lanes.
#include "GTPDriveLogic.h"
#include "GTPFlightCircuit.h"
#include "GTPLaneRoute.h"
#include "GTPPathEase.h"
#include "GTPPoliceIntercept.h"
#include "GTPPoliceRush.h"
#include "GTPPoliceTactics.h"
#include "GTPPoliceUpstream.h"
#include "GTPUnitRecovery.h"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <fstream>
#include <random>
#include <sstream>
#include <string>
#include <vector>

static int Failures = 0;
#define CHECK(Cond) do { if (!(Cond)) { std::printf("FAIL line %d: %s\n", __LINE__, #Cond); ++Failures; } } while (0)

namespace
{
	using FPoint = FGTPDrivePoint;
	constexpr float Dt = 0.05f;

	float Gap(const FPoint& A, const FPoint& B) { return std::hypot(A.X - B.X, A.Y - B.Y); }

	struct FLane
	{
		std::vector<FPoint> Points;
		std::vector<int> NextLanes;
		float Metres = 0.f;
	};

	/** The lanes (m), as GTPPoliceUpstream::Find and GTPPoliceIntercept::Find read them. */
	struct FCity
	{
		std::vector<FLane> Lanes;
		GTPFlightCircuit::FCircuit Circuit;
		bool bCircuit = false;

		int Num() const { return static_cast<int>(Lanes.size()); }
		const FLane& At(int Lane) const { return Lanes[static_cast<std::size_t>(Lane)]; }
		const FPoint& Place(int Lane, int Point) const { return At(Lane).Points[static_cast<std::size_t>(Point)]; }
		int NumPoints(int Lane) const { return static_cast<int>(At(Lane).Points.size()); }
		float X(int Lane, int Point) const { return Place(Lane, Point).X; }
		float Y(int Lane, int Point) const { return Place(Lane, Point).Y; }
		int NumNext(int Lane) const { return static_cast<int>(At(Lane).NextLanes.size()); }
		int Next(int Lane, int Index) const { return At(Lane).NextLanes[static_cast<std::size_t>(Index)]; }

		void Measure()
		{
			for (FLane& Lane : Lanes)
			{
				Lane.Metres = 0.f;
				for (std::size_t Index = 1; Index < Lane.Points.size(); ++Index)
				{
					Lane.Metres += Gap(Lane.Points[Index], Lane.Points[Index - 1]);
				}
			}
		}

		float Yaw(int Lane, int Point) const
		{
			return std::atan2(Y(Lane, Point + 1) - Y(Lane, Point), X(Lane, Point + 1) - X(Lane, Point));
		}

		/** Metres from Goal to the lane, from its point From on. */
		float MetresTo(int Lane, const FPoint& Goal, int From = 0) const
		{
			float Best = 1.e9f;
			for (int Index = From; Index + 1 < NumPoints(Lane); ++Index)
			{
				const FPoint& A = Place(Lane, Index);
				const FPoint& B = Place(Lane, Index + 1);
				const float Dx = B.X - A.X, Dy = B.Y - A.Y, L2 = Dx * Dx + Dy * Dy;
				const float T = L2 > 0.f ? GTPDrive::Clamp(((Goal.X - A.X) * Dx + (Goal.Y - A.Y) * Dy) / L2, 0.f, 1.f) : 0.f;
				Best = std::min(Best, Gap({A.X + Dx * T, A.Y + Dy * T}, Goal));
			}
			return Best;
		}

		/** AGTPTrafficNetwork::FindNearestLane, within 15 m. */
		bool Nearest(const FPoint& Where, float Heading, int& OutLane, int& OutPoint) const
		{
			float Best = 15.f;
			OutLane = -1;
			for (int Lane = 0; Lane < Num(); ++Lane)
			{
				for (int Point = 0; Point + 1 < NumPoints(Lane); ++Point)
				{
					const float Metres = Gap(Place(Lane, Point), Where);
					if (Metres < Best && std::cos(Yaw(Lane, Point) - Heading) >= 0.5f)
					{
						Best = Metres;
						OutLane = Lane;
						OutPoint = Point;
					}
				}
			}
			return OutLane >= 0;
		}

		float OpenRoad(int Lane, int Depth, float Budget) const
		{
			return GTPDrive::OpenRoad(Lane, Depth, Budget, [this](int L) -> const std::vector<int>& { return At(L).NextLanes; }, [this](int L) { return At(L).Metres; });
		}
	};

	/**
	 * One-way streets that cross every 75 m and every 60 m, one way then the other, as in the Presqu'ile. AsideM: every
	 * other lane of a street this far beside the one before it, as those of the map are.
	 */
	FCity MakeGrid(int Wide, int High, float StepX, float StepY, float AsideM = 0.f)
	{
		FCity City;
		std::vector<std::pair<int, int>> Ends;
		for (int Y = 0; Y < High; ++Y)
		{
			for (int X = 0; X + 1 < Wide; ++X)
			{
				const int A = Y * Wide + X;
				Ends.push_back(Y % 2 ? std::make_pair(A + 1, A) : std::make_pair(A, A + 1));
			}
		}
		for (int X = 0; X < Wide; ++X)
		{
			for (int Y = 0; Y + 1 < High; ++Y)
			{
				const int A = Y * Wide + X;
				Ends.push_back(X % 2 ? std::make_pair(A, A + Wide) : std::make_pair(A + Wide, A));
			}
		}
		for (const std::pair<int, int>& End : Ends)
		{
			FPoint A = {static_cast<float>(End.first % Wide) * StepX, static_cast<float>(End.first / Wide) * StepY};
			FPoint B = {static_cast<float>(End.second % Wide) * StepX, static_cast<float>(End.second / Wide) * StepY};
			const bool bAlongX = End.first / Wide == End.second / Wide;
			const float Aside = (bAlongX ? std::min(End.first, End.second) % Wide : std::min(End.first, End.second) / Wide) % 2 == 1 ? AsideM : 0.f;
			(bAlongX ? A.Y : A.X) += Aside;
			(bAlongX ? B.Y : B.X) += Aside;
			FLane Lane;
			const int Steps = static_cast<int>(Gap(A, B) / 4.f);
			for (int Step = 0; Step <= Steps; ++Step)
			{
				const float T = static_cast<float>(Step) / static_cast<float>(Steps);
				Lane.Points.push_back({A.X + (B.X - A.X) * T, A.Y + (B.Y - A.Y) * T});
			}
			for (std::size_t Other = 0; Other < Ends.size(); ++Other)
			{
				if (Ends[Other].first == End.second && Ends[Other].second != End.first)
				{
					Lane.NextLanes.push_back(static_cast<int>(Other));
				}
			}
			City.Lanes.push_back(Lane);
		}
		City.Measure();
		return City;
	}

	/** The lanes file of the game: lane_id,road_id,name,speed_kmh,width_m,points_ue_cm,next,... */
	FCity ReadCity(const char* File)
	{
		FCity City;
		std::ifstream In(File);
		std::string Line;
		std::getline(In, Line);
		while (std::getline(In, Line))
		{
			std::vector<std::string> Fields(1);
			bool bQuoted = false;
			for (const char Char : Line)
			{
				if (Char == '"')
				{
					bQuoted = !bQuoted;
				}
				else if (Char == ',' && !bQuoted)
				{
					Fields.emplace_back();
				}
				else
				{
					Fields.back() += Char;
				}
			}
			if (Fields.size() < 7)
			{
				continue;
			}
			FLane Lane;
			std::stringstream Points(Fields[5]);
			for (std::string Pair; std::getline(Points, Pair, ';');)
			{
				FPoint Point;
				std::stringstream(Pair) >> Point.X >> Point.Y;
				Lane.Points.push_back({Point.X * 0.01f, Point.Y * 0.01f});
			}
			std::replace(Fields[6].begin(), Fields[6].end(), ';', ' ');
			std::stringstream Next(Fields[6]);
			for (int Exit = 0; Next >> Exit;)
			{
				Lane.NextLanes.push_back(Exit);
			}
			City.Lanes.push_back(Lane);
		}
		City.Measure();
		return City;
	}

	bool ReadCircuit(FCity& City, const char* File)
	{
		std::stringstream Text;
		Text << std::ifstream(File).rdbuf();
		std::vector<GTPFlightCircuit::FRow> Lap, Approach;
		for (const GTPFlightCircuit::FRow& Row : GTPFlightCircuit::ParseRows(Text.str()))
		{
			(Row.bApproach ? Approach : Lap).push_back(Row);
		}
		std::vector<GTPFlightCircuit::FEnds> Ends;
		for (const FLane& Lane : City.Lanes)
		{
			GTPFlightCircuit::FEnds End;
			End.StartX = Lane.Points.front().X;
			End.StartY = Lane.Points.front().Y;
			End.EndX = Lane.Points.back().X;
			End.EndY = Lane.Points.back().Y;
			Ends.push_back(End);
		}
		const auto ExitsOf = [&City](int Lane) -> const std::vector<int>& { return City.At(Lane).NextLanes; };
		std::vector<int> Lanes;
		int Renumbered = 0;
		std::string Why;
		City.bCircuit = GTPFlightCircuit::Resolve(Lap, Ends, Lanes, Renumbered, Why)
			&& GTPFlightCircuit::Build(City.Num(), Lanes, ExitsOf, [&City](int Lane) { return City.At(Lane).Metres; }, City.Circuit, Why)
			&& GTPFlightCircuit::SetLines(City.Circuit, Lap, Ends, Why);
		if (City.bCircuit && GTPFlightCircuit::Resolve(Approach, Ends, Lanes, Renumbered, Why) && GTPFlightCircuit::SetApproach(City.Circuit, Lanes, ExitsOf, Why))
		{
			GTPFlightCircuit::SetApproachLines(City.Circuit, Approach, Ends, Why);
		}
		return City.bCircuit;
	}

	/** What is compared. */
	struct FWay
	{
		FGTPDriveSettings Driving;
		GTPPoliceIntercept::FSettings Wait;
		GTPPoliceIntercept::FLeftBehind Left;
		/** Until gate 115 a car that waits was made at a replacement's distances, 150 m and more. */
		bool bWaitsFar = false;
		int Cars[4] = {0, 1, 2, 3};
		/** The car a higher level adds is its own, and comes from behind when nobody is near him (SentForLevel, ComesFromInFront). */
		bool bLevelCars = true;
		/** While nobody is near him that car is looked for on his road again and again, not made on any lane (FTailSearch). */
		bool bTailSearch = true;
		/** The share of the tries that find no place on his road: the traffic behind him, his view (the game's lines). */
		float NoPlace = 0.5f;
		/** The share of the places to wait the game refuses where no circuit says how near the flight's line they are. */
		float Refused = 0.3f;
		/** How often something slower is met (1: every 4 to 14 s). */
		float Traffic = 2.5f;
		float PickUp = 3.2f;
		/** A unit left behind out of his sight is pulled along (GTPPoliceRush.h), and the speed a car made behind him rolls at, at most. */
		bool bRush = true;
		float RollKmh = 80.f;
		/** The lanes are driven without the jogs between them (GTPPathEase.h). */
		bool bEase = true;
		/** The lanes of the flight circuit are driven on its lines; the ones beside them, which half the units take, have none. */
		bool bCircuitLines = true;
		/** The traffic goes off the way of a unit that is pulled along, out of his sight (GTPPoliceRush::FClearWay). */
		bool bClearWay = true;

		FWay()
		{
			// The lanes are in metres here.
			Wait.Back = 25.f;
			Wait.MinLength = 30.f;
			Wait.Nearest *= 0.01f;
			Wait.Farthest *= 0.01f;
			for (int Stars = 1; Stars < 4; ++Stars)
			{
				Cars[Stars] = GTPPoliceTactics::Profile(Stars, 4).Cars;
			}
		}
	};

	FWay Before()
	{
		FWay Way;
		GTPDrive::SetChaseDriving(Way.Driving);
		Way.Left.Metres = 180.f;
		Way.Left.Seconds = 6.f;
		Way.Left.MinAge = 12.f;
		Way.bWaitsFar = true;
		Way.Cars[2] = 2;
		Way.Cars[3] = 3;
		Way.bLevelCars = false;
		Way.bTailSearch = false;
		Way.Refused = 0.85f;
		Way.bRush = false;
		Way.RollKmh = 50.f;
		Way.bEase = false;
		Way.bClearWay = false;
		return Way;
	}

	FWay Now()
	{
		FWay Way;
		GTPDrive::SetPoliceDriving(Way.Driving);
		return Way;
	}

	/** A driver on the lanes: FGTPLaneFollower's way of planning, with the shortest way to a goal, or at random. */
	struct FFollower
	{
		const FCity* City = nullptr;
		std::vector<int> Route;
		std::vector<FPoint> Path, Behind;
		/** bEase: Path without its jogs, OnLanes as the lanes have it. */
		std::vector<FPoint> OnLanes;
		bool bEase = true;
		bool bCircuitLines = true;
		int Closest = 0;
		int LaneEnd = 0;
		float AheadM = 50.f;
		float NextReplan = 0.f;
		bool bHasGoal = false;
		FPoint Goal;

		void Plan(std::mt19937& Dice)
		{
			float Known = 0.f;
			for (std::size_t Index = 1; Index < Route.size(); ++Index)
			{
				Known += City->At(Route[Index]).Metres;
			}
			std::vector<int> Way;
			if (bHasGoal && Known < AheadM)
			{
				const int From = Route.size() == 1 ? std::max(0, std::min(Closest - 1, City->NumPoints(Route[0]) - 2)) : 0;
				Way = GTPLaneRoute::Toward(Route.back(), City->Num(), City->MetresTo(Route.back(), Goal, From),
					[this](int Lane) -> const std::vector<int>& { return City->At(Lane).NextLanes; }, [this](int Lane) { return City->At(Lane).Metres; },
					[this](int Lane) { return City->MetresTo(Lane, Goal); });
			}
			for (std::size_t At = 0; Known < AheadM; ++At)
			{
				int Next = At < Way.size() ? Way[At] : -1;
				std::vector<int> Open;
				float Best = 1.e9f;
				for (const int Exit : City->At(Route.back()).NextLanes)
				{
					if (Next >= 0 || City->OpenRoad(Exit, 6, 200.f) < 80.f)
					{
						continue;
					}
					Open.push_back(Exit);
					const float Metres = Gap(City->At(Exit).Points.back(), Goal);
					if (bHasGoal && Metres < Best)
					{
						Best = Metres;
						Open.assign(1, Exit);
					}
				}
				if (Next < 0 && !Open.empty())
				{
					Next = Open[bHasGoal ? 0 : Dice() % Open.size()];
				}
				if (Next < 0)
				{
					break;
				}
				Route.push_back(Next);
				Known += City->At(Next).Metres;
			}
			Path = Behind;
			for (std::size_t Index = 0; Index < Route.size(); ++Index)
			{
				const std::vector<GTPFlightCircuit::FLinePoint>* Line = City->bCircuit && bCircuitLines ? City->Circuit.LineOf(Route[Index]) : nullptr;
				if (Line)
				{
					for (const GTPFlightCircuit::FLinePoint& Point : *Line)
					{
						Path.push_back({Point.X, Point.Y});
					}
				}
				else
				{
					Path.insert(Path.end(), City->At(Route[Index]).Points.begin(), City->At(Route[Index]).Points.end());
				}
				LaneEnd = Index == 0 ? static_cast<int>(Path.size()) : LaneEnd;
			}
			OnLanes = Path;
			Path = bEase ? GTPPathEase::Ease(OnLanes, GTPPathEase::FSettings()) : OnLanes;
		}

		FGTPDriveCommand Step(const FPoint& Where, float Yaw, float Speed, float TopKmh, float Obstacle, float Leader, float Time, const FGTPDriveSettings& S, std::mt19937& Dice)
		{
			const float Needed = GTPDrive::PathNeeded(TopKmh / 3.6f, S);
			if (Needed > AheadM)
			{
				AheadM = Needed;
				Plan(Dice);
			}
			if (bHasGoal && Route.size() > 1 && Time >= NextReplan)
			{
				NextReplan = Time + 2.f;
				const float Keep = Speed * Speed / (2.f * S.ComfortDecel) + 20.f;
				float Ahead = 0.f;
				for (int Index = std::max(Closest, 0); Index + 1 < std::min(LaneEnd, static_cast<int>(Path.size())); ++Index)
				{
					Ahead += Gap(Path[static_cast<std::size_t>(Index)], Path[static_cast<std::size_t>(Index) + 1]);
				}
				std::size_t Kept = 1;
				while (Kept < Route.size() && Ahead < Keep)
				{
					Ahead += City->At(Route[Kept++]).Metres;
				}
				if (Kept < Route.size())
				{
					Route.resize(Kept);
					Plan(Dice);
				}
			}
			const FGTPDriveCommand Command = GTPDrive::Decide(Path, Where.X, Where.Y, Yaw, Speed, TopKmh / 3.6f, Obstacle, S, Closest, Leader);
			if (Closest >= LaneEnd && Route.size() > 1)
			{
				Behind = GTPDrive::KeptBehind(OnLanes, LaneEnd, bEase ? GTPPathEase::FSettings().BehindM : GTPDrive::KeepBehindMetres);
				Closest += static_cast<int>(Behind.size()) - LaneEnd;
				Route.erase(Route.begin());
				Plan(Dice);
			}
			return Command;
		}
	};

	/** A car: a bicycle, 2.97 m between the axles, 45 degrees of lock at 2.5 locks a second, pedals that answer in 0.2 s. */
	struct FCar
	{
		FPoint Where;
		float Yaw = 0.f;
		float Speed = 0.f;
		float Accel = 0.f;
		float Lock = 0.f;

		void Drive(float Throttle, float Brake, float Steering, float PickUp, float Pull = 0.f)
		{
			const float Gears = Speed < 14.f ? 1.f : 14.f / Speed;
			Accel += (Throttle * PickUp * Gears + Pull - Brake * 8.5f - 0.3f - Accel) * std::min(1.f, Dt / 0.2f);
			Lock += GTPDrive::Clamp(Steering - Lock, -2.5f * Dt, 2.5f * Dt);
			Speed = std::max(0.f, Speed + Accel * Dt);
			Yaw += Speed * std::tan(Lock * 0.785f) / 2.97f * Dt;
			Where.X += Speed * std::cos(Yaw) * Dt;
			Where.Y += Speed * std::sin(Yaw) * Dt;
		}
	};

	/** The player's car, frame by frame. */
	using FFlight = std::vector<FCar>;

	/** A player who drives where he likes: a random exit at each junction, bends at 8 m/s2, 95 km/h on the straights. */
	FFlight Wander(const FCity& City, unsigned Seed, float Seconds)
	{
		std::mt19937 Dice(Seed);
		FGTPDriveSettings S;
		GTPDrive::SetChaseDriving(S);
		S.MaxLateralAccel = 12.f;
		S.ComfortDecel = 6.5f;
		int Lane = 0;
		do
		{
			Lane = static_cast<int>(Dice() % static_cast<unsigned>(City.Num()));
		}
		while (City.At(Lane).Metres < 40.f || City.OpenRoad(Lane, 10, 800.f) < 799.f);
		FFollower Driver;
		Driver.City = &City;
		Driver.Route = {Lane};
		FCar Car;
		Car.Where = City.Place(Lane, 1);
		Car.Yaw = City.Yaw(Lane, 1);
		Driver.Plan(Dice);
		FFlight Flight;
		for (float Time = 0.f; Time < Seconds; Time += Dt)
		{
			const FGTPDriveCommand Command = Driver.Step(Car.Where, Car.Yaw, Car.Speed, 95.f, -1.f, -1.f, Time, S, Dice);
			Car.Drive(Command.Throttle, Command.Brake, Command.Steering, 5.f);
			Flight.push_back(Car);
		}
		return Flight;
	}

	/** A flight of the game, one place a second, made smooth. */
	FFlight ReadFlight(const char* File)
	{
		std::vector<FCar> Seconds;
		std::ifstream In(File);
		for (std::string Line; std::getline(In, Line);)
		{
			float Second = 0.f, Kmh = 0.f;
			FCar Car;
			std::stringstream(Line) >> Second >> Kmh >> Car.Where.X >> Car.Where.Y;
			Car.Where = {Car.Where.X * 0.01f, Car.Where.Y * 0.01f};
			Car.Speed = Kmh / 3.6f;
			Seconds.push_back(Car);
		}
		FFlight Flight;
		const auto Curve = [](float A, float B, float C, float D, float U)
		{
			return 0.5f * (2.f * B + (C - A) * U + (2.f * A - 5.f * B + 4.f * C - D) * U * U + (3.f * B - A - 3.f * C + D) * U * U * U);
		};
		for (float Time = 0.f; static_cast<std::size_t>(Time) + 2 < Seconds.size(); Time += Dt)
		{
			const std::size_t I = static_cast<std::size_t>(Time);
			const float U = Time - static_cast<float>(I);
			const FCar& A = Seconds[I > 0 ? I - 1 : 0];
			const FCar& B = Seconds[I];
			const FCar& C = Seconds[I + 1];
			const FCar& D = Seconds[I + 2];
			FCar Car;
			Car.Where = {Curve(A.Where.X, B.Where.X, C.Where.X, D.Where.X, U), Curve(A.Where.Y, B.Where.Y, C.Where.Y, D.Where.Y, U)};
			Car.Speed = B.Speed + (C.Speed - B.Speed) * U;
			if (!Flight.empty())
			{
				const FPoint& Last = Flight.back().Where;
				Car.Yaw = Gap(Last, Car.Where) > 0.03f ? std::atan2(Car.Where.Y - Last.Y, Car.Where.X - Last.X) : Flight.back().Yaw;
			}
			Flight.push_back(Car);
		}
		return Flight;
	}

	struct FUnit
	{
		FCar Car;
		FFollower Follower;
		FPoint JoinGoal;
		bool bWaits = false;
		float WaitSeconds = 0.f, WaitNearest = 1.e9f, Stood = 0.f;
		float JoinUntil = 0.f;
		float Age = 0.f, LeftSeconds = 0.f, StoppedSeconds = 0.f;
		float NextSlow = 0.f, SlowSeconds = 0.f, SlowSpeed = 0.f;
		bool bSlowIsCar = false;
		float Rush = 0.f;
	};

	struct FResult
	{
		float NearShare = 0.f;
		float MeanMetres = 0.f;
		float UnitsKmh = 0.f;
		float PlayerKmh = 0.f;
		int PulledOut = 0;
	};

	/** AGTPPoliceDirector on one flight: one star at 2 s, two at 10 s, three at 30 s, as in the -GTARun pass. */
	FResult Pursue(const FCity& City, const FFlight& Flight, const FWay& Way, unsigned Seed)
	{
		std::mt19937 Dice(Seed);
		const auto Roll = [&Dice]() { return static_cast<float>(Dice() % 100000u) / 100000.f; };
		const FGTPUnitRecoverySettings Recovery;
		const GTPPoliceTactics::FCatchUp CatchUp;
		const GTPPoliceTactics::FTailSearch TailSearch;
		const GTPPoliceRush::FSettings Rush;
		const GTPPoliceRush::FClearWay ClearWay;
		float TailSince = -1.f;
		std::vector<FUnit> Units;
		FResult Out;
		int Sent = 0, LastWanted = 0;
		float NextSpawn = 3.f, NextLook = 0.f, NextTaken = 0.f;
		double Frames = 0., NearFrames = 0., Metres = 0., UnitKmh = 0., UnitFrames = 0., HisKmh = 0.;
		for (std::size_t Frame = 0; Frame < Flight.size(); ++Frame)
		{
			const float Time = static_cast<float>(Frame) * Dt;
			const FCar& He = Flight[Frame];
			const float Kmh = He.Speed * 3.6f;
			const int Stars = Time < 2.f ? 0 : (Time < 10.f ? 1 : (Time < 30.f ? 2 : 3));
			const int Wanted = Way.Cars[Stars];
			const float LevelKmh = GTPPoliceTactics::Profile(std::max(1, Stars), 4).ChaseKmh * 0.9f;
			// He sees along his own street, ahead: the buildings hide the rest.
			const auto Sees = [&He](const FPoint& Place)
			{
				const float Dx = Place.X - He.Where.X, Dy = Place.Y - He.Where.Y;
				const float Along = Dx * std::cos(He.Yaw) + Dy * std::sin(He.Yaw), Aside = std::fabs(Dy * std::cos(He.Yaw) - Dx * std::sin(He.Yaw));
				return std::hypot(Dx, Dy) < 8.f || (Along > 0.f && Along < 250.f && Aside < 9.f);
			};
			const auto IsFree = [&](const FPoint& Place)
			{
				return !Sees(Place) && std::none_of(Units.begin(), Units.end(), [&Place](const FUnit& Unit) { return Gap(Unit.Car.Where, Place) < 15.f; });
			};
			// Never within 8 m of the line a script drives (AGTPPoliceDirector::RoadblockFlightClearance).
			const auto IsOffHisLine = [&](int L, int P)
			{
				return City.bCircuit ? City.Circuit.MetresToLines(City.X(L, P), City.Y(L, P)) >= 8.f : Roll() >= Way.Refused;
			};
			const auto Make = [&](bool bFar, bool bFlank, bool bWaitTry, bool bWaitOnly, float LookedS = -1.f)
			{
				FUnit Unit;
				Unit.Follower.City = &City;
				int HisLane = -1, HisPoint = 0, Lane = -1, Point = 0;
				const bool bOnLane = Kmh > 18.f && City.Nearest(He.Where, He.Yaw, HisLane, HisPoint);
				if (bWaitTry && bOnLane)
				{
					const float Nearest = Way.bWaitsFar ? (bFar ? 150.f : 80.f) : GTPPoliceIntercept::NearestFor(Kmh, Way.Wait, 1.f);
					const float Farthest = Way.bWaitsFar && !bFar ? 168.f : Way.Wait.Farthest;
					GTPPoliceIntercept::FPlace Place;
					if (GTPPoliceIntercept::Find(City, HisLane, HisPoint, He.Where.X, He.Where.Y, Nearest, Farthest, Way.Wait, 8,
						[&City](int L) { return City.bCircuit ? City.Circuit.Next(L) : -1; }, [&](int L, int P) { return IsFree(City.Place(L, P)) && IsOffHisLine(L, P); }, Place))
					{
						Lane = Place.Lane;
						Point = Place.Point;
						Unit.bWaits = true;
						float Past = 0.f;
						int Join = 0;
						for (; Join + 1 < City.NumPoints(Place.Joins) && Past < 30.f; ++Join)
						{
							Past += Gap(City.Place(Place.Joins, Join), City.Place(Place.Joins, Join + 1));
						}
						Unit.JoinGoal = City.Place(Place.Joins, Join);
					}
				}
				if (Lane < 0 && bWaitOnly)
				{
					return false;
				}
				const float RingM = LookedS < 0.f ? 120.f : TailSearch.FarthestM(LookedS, 120.f);
				if (Lane < 0 && bOnLane && (bFar || !bFlank) && Roll() >= Way.NoPlace)
				{
					GTPPoliceUpstream::FPlace Place;
					for (int Walk = 0; Walk < 2 && Lane < 0; ++Walk)
					{
						if (GTPPoliceUpstream::Find(City, HisLane, HisPoint, He.Where.X, He.Where.Y, bFar ? 150.f : 40.f, bFar ? 255.f : RingM, 10.f, 8,
							[&Dice](int Count) { return static_cast<int>(Dice() % static_cast<unsigned>(Count)); }, [&](int L, int P) { return IsFree(City.Place(L, P)); }, Place))
						{
							Lane = Place.Lane;
							Point = Place.Point;
							Unit.Car.Speed = GTPPoliceUpstream::RollKmh(Kmh, LevelKmh, Way.RollKmh) / 3.6f;
						}
					}
				}
				if (Lane < 0 && LookedS >= 0.f && TailSearch.OwnRoadOnly(LookedS))
				{
					return false;
				}
				for (int Try = 0; Try < 60 && Lane < 0; ++Try)
				{
					const int AnyLane = static_cast<int>(Dice() % static_cast<unsigned>(City.Num()));
					if (City.NumPoints(AnyLane) < 4 || City.NumNext(AnyLane) == 0)
					{
						continue;
					}
					const int AnyPoint = 1 + static_cast<int>(Dice() % static_cast<unsigned>(City.NumPoints(AnyLane) - 3));
					const FPoint& Place = City.Place(AnyLane, AnyPoint);
					const float Away = Gap(Place, He.Where);
					const bool bInFront = GTPPoliceTactics::IsAhead(Place.X - He.Where.X, Place.Y - He.Where.Y, std::cos(He.Yaw), std::sin(He.Yaw), 0.8f);
					if (Away >= (bFar ? 150.f : (bFlank ? 64.f : 40.f)) && Away <= (bFar ? 255.f : (bFlank ? 168.f : 120.f)) && (!bFlank || bInFront) && IsFree(Place))
					{
						Lane = AnyLane;
						Point = AnyPoint;
					}
				}
				if (Lane < 0)
				{
					return false;
				}
				Unit.Car.Where = City.Place(Lane, Point);
				Unit.Car.Yaw = City.Yaw(Lane, Point);
				Unit.Follower.bEase = Way.bEase;
				Unit.Follower.bCircuitLines = Way.bCircuitLines;
				Unit.Follower.Route = {Lane};
				Unit.Follower.Closest = Point;
				Unit.Follower.bHasGoal = true;
				Unit.Follower.Goal = He.Where;
				Unit.Follower.Plan(Dice);
				Unit.Car.Speed = std::min(Unit.Car.Speed, GTPDrive::BendSpeedAt(Unit.Follower.Path, Point, Unit.Car.Where.X, Unit.Car.Where.Y,
					GTPDrive::BendHorizon(Unit.Car.Speed, Way.Driving), Way.Driving, Unit.Car.Speed));
				Unit.NextSlow = Time + 2.f + 10.f * Roll();
				Units.push_back(Unit);
				return true;
			};
			const int Chasing = static_cast<int>(Units.size());
			const int Waiting = static_cast<int>(std::count_if(Units.begin(), Units.end(), [](const FUnit& Unit) { return Unit.bWaits; }));
			Sent = Way.bLevelCars ? GTPPoliceTactics::SentForLevel(Sent, LastWanted, Wanted) : Sent;
			LastWanted = Wanted;
			if (Chasing < Wanted && Time >= NextSpawn)
			{
				const bool bFar = Sent >= Wanted;
				float NearestM = -1.f;
				for (const FUnit& Unit : Units)
				{
					const float Away = Gap(Unit.Car.Where, He.Where);
					NearestM = !Unit.bWaits && (NearestM < 0.f || Away < NearestM) ? Away : NearestM;
				}
				const bool bFlank = Way.bLevelCars ? GTPPoliceTactics::ComesFromInFront(Stars >= 2, Chasing, bFar, NearestM) : Stars >= 2 && Chasing % 2 == 1;
				const bool bWaitTry = Stars >= 2 && Waiting == 0 && Chasing >= 1 && (bFar || bFlank);
				const bool bTail = Way.bTailSearch && Kmh > 18.f && !bFlank && GTPPoliceTactics::LooksForTail(bFar, NearestM);
				TailSince = bTail ? (TailSince < 0.f ? Time : TailSince) : -1.f;
				const bool bMade = bTail ? Make(false, false, false, false, Time - TailSince)
					: Make(bFar, bFar || bFlank, bWaitTry, false) || Make(bFar, false, false, false);
				Sent += bMade ? 1 : 0;
				TailSince = bMade ? -1.f : TailSince;
				NextSpawn = Time + (bTail && !bMade ? TailSearch.RetryS : 2.f);
			}
			float Nearest = 1.e9f;
			std::size_t Left = Units.size();
			for (std::size_t Index = 0; Index < Units.size(); ++Index)
			{
				FUnit& Unit = Units[Index];
				FCar& Car = Unit.Car;
				const float Away = Gap(Car.Where, He.Where);
				Unit.Age += Dt;
				if (Unit.bWaits)
				{
					Unit.WaitSeconds += Dt;
					Unit.Stood = Kmh < Way.Wait.StandKmh ? Unit.Stood + Dt : 0.f;
					const GTPPoliceIntercept::EJoin Why = GTPPoliceIntercept::Joins(Away, Unit.WaitNearest, Kmh, Unit.WaitSeconds, Stars, Way.Wait, Unit.Stood);
					Unit.WaitNearest = std::min(Unit.WaitNearest, Away);
					if (Why == GTPPoliceIntercept::EJoin::Waits)
					{
						continue;
					}
					Unit.bWaits = false;
					Unit.JoinUntil = Why == GTPPoliceIntercept::EJoin::Comes ? Time + 6.f : 0.f;
					Out.PulledOut += Why == GTPPoliceIntercept::EJoin::Comes ? 1 : 0;
				}
				Unit.JoinUntil = Gap(Car.Where, Unit.JoinGoal) < 15.f ? 0.f : Unit.JoinUntil;
				Unit.Follower.Goal = Time < Unit.JoinUntil ? Unit.JoinGoal : He.Where;
				// What is ahead: the other units, his car below the ramming levels, and something slower now and then.
				float Obstacle = -1.f, Leader = -1.f;
				const auto Look = [&Car, &Obstacle, &Leader](const FCar& Other)
				{
					const float Dx = Other.Where.X - Car.Where.X, Dy = Other.Where.Y - Car.Where.Y;
					const float Along = Dx * std::cos(Car.Yaw) + Dy * std::sin(Car.Yaw) - 4.5f, Aside = std::fabs(Dy * std::cos(Car.Yaw) - Dx * std::sin(Car.Yaw));
					if (Along > -4.5f && Along < 55.f && Aside < 1.6f && (Obstacle < 0.f || Along < Obstacle))
					{
						Obstacle = std::max(0.f, Along);
						Leader = GTPPoliceTactics::LeaderSpeed(GTPPoliceTactics::EMet::Other, Other.Speed * std::cos(Other.Yaw - Car.Yaw));
					}
				};
				for (std::size_t Other = 0; Other < Units.size(); ++Other)
				{
					if (Other != Index)
					{
						Look(Units[Other].Car);
					}
				}
				if (Stars < 3)
				{
					Look(He);
				}
				// What slows it here stands 15 m ahead of it. One in five is no car (the scenery, one that is wrecked): it stays.
				const bool bCleared = Way.bClearWay && GTPPoliceRush::TakesOffWay(Unit.Rush, Sees(Car.Where), false, Away - 15.f, ClearWay);
				if (bCleared && Unit.SlowSeconds > 0.f && Unit.bSlowIsCar)
				{
					Unit.SlowSeconds = 0.f;
				}
				if (Time >= Unit.NextSlow && Unit.SlowSeconds <= 0.f && bCleared && Roll() < 0.8f)
				{
					Unit.NextSlow = Time + (4.f + 10.f * Roll()) / Way.Traffic;
				}
				if (Time >= Unit.NextSlow && Unit.SlowSeconds <= 0.f)
				{
					Unit.bSlowIsCar = !bCleared && Roll() < 0.8f;
					Unit.SlowSeconds = 1.5f + 2.f * Roll();
					Unit.SlowSpeed = (10.f + 25.f * Roll()) / 3.6f;
				}
				if (Unit.SlowSeconds > 0.f)
				{
					Unit.SlowSeconds -= Dt;
					Unit.NextSlow = Time + (4.f + 10.f * Roll()) / Way.Traffic;
					if (Obstacle < 0.f || Obstacle > 15.f)
					{
						Obstacle = 15.f;
						Leader = Unit.SlowSpeed;
					}
				}
				const float TopKmh = GTPPoliceTactics::CatchUpKmh(LevelKmh, Kmh, Away, Stars, CatchUp);
				FGTPDriveCommand Command = Unit.Follower.Step(Car.Where, Car.Yaw, Car.Speed, TopKmh, Obstacle, Leader, Time, Way.Driving, Dice);
				GTPUnitRecovery::Tame(Command.Throttle, Command.Brake, Command.Steering, Car.Speed, Way.Driving.MaxLateralAccel, Recovery);
				// A car just made takes 3 s to go (its lines at gates 113 and 115).
				Unit.Rush = GTPPoliceRush::Step(Unit.Rush, Way.bRush ? GTPPoliceRush::Wanted(Away, Kmh, Stars, Sees(Car.Where), true, Rush) : 0.f, Dt, Rush);
				const float Pull = GTPPoliceRush::PullFor(Unit.Rush, Command.Throttle, Command.Brake, Command.Steering, Car.Speed * 3.6f, TopKmh, Obstacle, -1.f, 4, Rush);
				Car.Drive(Unit.Age < 3.f && Car.Speed < 1.f ? 0.f : Command.Throttle, Command.Brake, Command.Steering, Way.PickUp, Pull);
				Unit.StoppedSeconds = Car.Speed < 0.3f ? Unit.StoppedSeconds + Dt : 0.f;
				Unit.LeftSeconds = GTPPoliceIntercept::LeftBehindSeconds(Unit.LeftSeconds, Dt, Away, Kmh, Stars, Way.Left);
				if (Time >= NextTaken && GTPPoliceIntercept::TakenAway(Unit.LeftSeconds, Unit.Age, Chasing - Waiting - 1, Waiting, Way.Left)
					&& (Left == Units.size() || Unit.LeftSeconds > Units[Left].LeftSeconds))
				{
					Left = Index;
				}
				Nearest = std::min(Nearest, Away);
				UnitKmh += static_cast<double>(Car.Speed * 3.6f);
				UnitFrames += 1.;
			}
			if (Left < Units.size() && Time >= NextLook)
			{
				NextLook = Time + 1.f;
				if (Make(true, true, true, true))
				{
					Units.erase(Units.begin() + static_cast<std::ptrdiff_t>(Left));
					NextTaken = Time + 10.f;
				}
			}
			Units.erase(std::remove_if(Units.begin(), Units.end(), [&](const FUnit& Unit)
				{ return !Unit.bWaits && (Gap(Unit.Car.Where, He.Where) > 300.f || Unit.StoppedSeconds > 12.f) && !Sees(Unit.Car.Where); }), Units.end());
			if (Nearest < 1.e8f)
			{
				Frames += 1.;
				NearFrames += Nearest < 80.f ? 1. : 0.;
				Metres += static_cast<double>(Nearest);
				HisKmh += static_cast<double>(Kmh);
			}
		}
		Out.NearShare = static_cast<float>(NearFrames / std::max(Frames, 1.));
		Out.MeanMetres = static_cast<float>(Metres / std::max(Frames, 1.));
		Out.UnitsKmh = static_cast<float>(UnitKmh / std::max(UnitFrames, 1.));
		Out.PlayerKmh = static_cast<float>(HisKmh / std::max(Frames, 1.));
		return Out;
	}

	struct FSum
	{
		float Mean = 0.f, Low = 0.f, High = 0.f, Metres = 0.f, UnitsKmh = 0.f, PlayerKmh = 0.f, PulledOut = 0.f;
	};

	/** Every flight Repeats times; Low and High: one flight in ten is under, one in ten over. */
	FSum Measure(const char* Name, const FCity& City, const std::vector<FFlight>& Flights, const FWay& Way, unsigned Repeats)
	{
		std::vector<float> Shares;
		FSum Sum;
		for (const FFlight& Flight : Flights)
		{
			for (unsigned Repeat = 0; Repeat < Repeats; ++Repeat)
			{
				const FResult One = Pursue(City, Flight, Way, 100u + Repeat);
				Shares.push_back(One.NearShare);
				Sum.Mean += One.NearShare;
				Sum.Metres += One.MeanMetres;
				Sum.UnitsKmh += One.UnitsKmh;
				Sum.PlayerKmh += One.PlayerKmh;
				Sum.PulledOut += static_cast<float>(One.PulledOut);
			}
		}
		const float Count = static_cast<float>(Shares.size());
		std::sort(Shares.begin(), Shares.end());
		Sum = {Sum.Mean / Count, Shares[Shares.size() / 10], Shares[Shares.size() * 9 / 10], Sum.Metres / Count, Sum.UnitsKmh / Count, Sum.PlayerKmh / Count, Sum.PulledOut / Count};
		std::printf("%-46s within 80 m %3.0f %% of the time (%.0f to %.0f), nearest %3.0f m on average, units %.0f km/h, player %.0f, %.1f car(s) pulled out as he passed\n", Name,
			static_cast<double>(Sum.Mean * 100.f), static_cast<double>(Sum.Low * 100.f), static_cast<double>(Sum.High * 100.f), static_cast<double>(Sum.Metres),
			static_cast<double>(Sum.UnitsKmh), static_cast<double>(Sum.PlayerKmh), static_cast<double>(Sum.PulledOut));
		return Sum;
	}

	void Compare(const char* Where, const FCity& City, const std::vector<FFlight>& Flights, unsigned Repeats, FSum& OutBefore, FSum& OutNow, FSum& OutPoints)
	{
		std::printf("%s\n", Where);
		OutBefore = Measure("  until gate 115", City, Flights, Before(), Repeats);
		OutNow = Measure("  now", City, Flights, Now(), Repeats);
		FWay One = Now();
		One.Driving = Before().Driving;
		Measure("    without the faster bends", City, Flights, One, Repeats);
		One = Now();
		One.bEase = false;
		OutPoints = Measure("    the lanes point by point", City, Flights, One, Repeats);
		if (City.bCircuit)
		{
			One.bCircuitLines = false;
			Measure("    the same off the circuit's lines", City, Flights, One, Repeats);
			One.bEase = true;
			Measure("    now, off the circuit's lines", City, Flights, One, Repeats);
		}
		One = Now();
		One.bRush = false;
		Measure("    without the push out of his sight", City, Flights, One, Repeats);
		One = Now();
		One.bClearWay = false;
		Measure("    the traffic stays on their way", City, Flights, One, Repeats);
		One = Now();
		One.RollKmh = 50.f;
		Measure("    made behind him at 50 km/h at most", City, Flights, One, Repeats);
		One = Now();
		One.Left = Before().Left;
		Measure("    without the unit taken away sooner", City, Flights, One, Repeats);
		One = Now();
		One.bWaitsFar = true;
		Measure("    without the nearer side streets", City, Flights, One, Repeats);
		One = Now();
		One.Cars[2] = 2;
		One.Cars[3] = 3;
		Measure("    without the car more", City, Flights, One, Repeats);
		One = Now();
		One.bLevelCars = false;
		Measure("    a level's new car taken for a replacement", City, Flights, One, Repeats);
		One = Now();
		One.bTailSearch = false;
		Measure("    any lane where his road has no place", City, Flights, One, Repeats);
		One = Now();
		One.Traffic = 4.f;
		One.PickUp = 2.7f;
		One.Refused = 0.6f;
		Measure("    heavier traffic, slower cars, fewer places", City, Flights, One, Repeats);
	}
}

int main(int Count, char** Arguments)
{
	FSum Old, New, Points;
	{
		const FCity Grid = MakeGrid(9, 12, 75.f, 60.f);
		std::vector<FFlight> Flights;
		for (unsigned Seed = 1; Seed <= 16; ++Seed)
		{
			Flights.push_back(Wander(Grid, Seed, 65.f));
		}
		Compare("One-way streets every 60 and 75 m, 16 flights at random", Grid, Flights, 2, Old, New, Points);
		CHECK(New.PlayerKmh > 45.f);
		CHECK(New.Mean > Old.Mean + 0.08f);
		CHECK(New.Mean > 0.6f && New.Low > 0.4f);
		CHECK(New.UnitsKmh > 25.f);
	}
	{
		const FCity Grid = MakeGrid(9, 12, 75.f, 60.f, 1.6f);
		std::vector<FFlight> Flights;
		for (unsigned Seed = 1; Seed <= 16; ++Seed)
		{
			Flights.push_back(Wander(Grid, Seed, 65.f));
		}
		Compare("The same streets, every other lane 1.6 m beside the one before it", Grid, Flights, 2, Old, New, Points);
		CHECK(New.Mean > 0.6f && New.Low > 0.4f);
		CHECK(New.Mean > Points.Mean && New.UnitsKmh > Points.UnitsKmh + 2.f);
	}
	if (Count > 2)
	{
		FCity City = ReadCity(Arguments[1]);
		std::vector<FFlight> Flights;
		for (unsigned Seed = 1; Seed <= 24; ++Seed)
		{
			Flights.push_back(Wander(City, Seed, 65.f));
		}
		Compare("The lanes of the map, 24 flights at random", City, Flights, 2, Old, New, Points);
		CHECK(New.Mean > Old.Mean);
		Flights.clear();
		for (int Index = 3; Index < Count; ++Index)
		{
			Flights.push_back(ReadFlight(Arguments[Index]));
		}
		CHECK(ReadCircuit(City, Arguments[2]));
		if (!Flights.empty())
		{
			Compare("The lanes of the map, the flights measured in the game", City, Flights, 6, Old, New, Points);
			CHECK(New.Mean > Old.Mean);
		}
	}
	std::printf(Failures ? "FAILED (%d)\n" : "OK\n", Failures);
	return Failures ? 1 : 0;
}
