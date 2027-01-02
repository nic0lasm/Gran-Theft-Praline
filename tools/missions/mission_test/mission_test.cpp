// Checks the mission tables and the mission state machine without Unreal (ADR-0014).
// Build: g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/missions/mission_test/mission_test.cpp -o mission_test
// Run:   ./mission_test <Content/Data/Missions> <tools/missions/mission_test/fixtures>
#include "GTPDialogue.h"
#include "GTPHudLabels.h"
#include "GTPMissionRunner.h"
#include "GTPStringTable.h"

#include <cstdio>
#include <fstream>
#include <iterator>

using namespace GTPMission;

static int Failures = 0;
#define CHECK(Cond)                                                    \
	do                                                                 \
	{                                                                  \
		if (!(Cond))                                                   \
		{                                                              \
			std::printf("FAIL %s:%d %s\n", __FILE__, __LINE__, #Cond); \
			++Failures;                                                \
		}                                                              \
	} while (false)

static std::string ReadFile(const std::string& Path)
{
	std::ifstream In(Path);
	if (!In)
	{
		std::printf("FAIL cannot read %s\n", Path.c_str());
		++Failures;
	}
	return std::string(std::istreambuf_iterator<char>(In), std::istreambuf_iterator<char>());
}

static FTables LoadFolder(const std::string& Dir)
{
	FTables Tables;
	LoadTables(ReadFile(Dir + "/missions.csv"), ReadFile(Dir + "/objectives.csv"), ReadFile(Dir + "/zones.csv"), Tables);
	for (const std::string& Error : Tables.Errors)
	{
		std::printf("table error: %s\n", Error.c_str());
	}
	return Tables;
}

static bool Has(const std::vector<FCommand>& Commands, ECommand Kind)
{
	for (const FCommand& C : Commands)
	{
		if (C.Kind == Kind) return true;
	}
	return false;
}
static const FCommand* Get(const std::vector<FCommand>& Commands, ECommand Kind)
{
	for (const FCommand& C : Commands)
	{
		if (C.Kind == Kind) return &C;
	}
	return nullptr;
}

static FContext At(const FTables& T, const std::string& Zone)
{
	FContext Ctx;
	Ctx.X = T.FindZone(Zone)->X;
	Ctx.Y = T.FindZone(Zone)->Y;
	return Ctx;
}

static void TestShippedTables(const std::string& Dir)
{
	const FTables T = LoadFolder(Dir);
	CHECK(T.Errors.empty());
	CHECK(T.Missions.size() == 6);
	CHECK(T.Find("act_holdup_shop") && T.Find("act_order_car") && T.Find("act_lose_cops"));

	std::set<std::string> Known;
	std::istringstream Strings(ReadFile(Dir + "/strings.tsv"));
	std::string Line;
	while (std::getline(Strings, Line))
	{
		if (Line.empty() || Line[0] == '#') continue;
		const std::vector<std::string> Cells = Split(Line, '\t');
		CHECK(Cells.size() == 3 && !Cells[1].empty() && !Cells[2].empty());
		CHECK(Known.insert(Cells[0]).second);
	}
	CHECK(MissingStringKeys(T, Known).empty());
	for (const FMission& M : T.Missions)
	{
		CHECK(M.bRepeatable); // each activity is played three times in a row by QA
		CHECK(M.RewardMoney > 0);
	}
}

static void TestHoldup(const std::string& Dir)
{
	const FTables T = LoadFolder(Dir);
	FRunner R(&T);
	CHECK(R.CannotStartReason("act_holdup_shop").empty());
	CHECK(R.Start("act_holdup_shop"));
	CHECK(R.CannotStartReason("act_order_car") == "busy");
	CHECK(Has(R.TakeCommands(), ECommand::MissionStarted));

	FContext Ctx;
	R.Tick(1.f, Ctx);
	CHECK(R.GetObjectiveIndex() == 0);
	Ctx.Interior = "fastfood_bellecour";
	R.Tick(0.1f, Ctx);
	CHECK(R.GetObjectiveIndex() == 1);
	// An event from another system for another objective does nothing.
	R.OnEvent({"holdup.alarm_raised", "", 0.f});
	CHECK(R.GetObjectiveIndex() == 1);
	R.OnEvent({"holdup.cash_taken", "", 0.f}); // below min=1
	CHECK(R.GetObjectiveIndex() == 1);
	R.OnEvent({"holdup.cash_taken", "", 312.5f});
	CHECK(R.GetObjectiveIndex() == 2);
	R.TakeCommands();

	// Out on the street with police on the player: no success until stars are 0 for 2 s.
	Ctx.Interior.clear();
	Ctx.Stars = 2;
	R.Tick(10.f, Ctx);
	CHECK(R.GetStatus() == EStatus::Active);
	Ctx.Stars = 0;
	R.Tick(1.f, Ctx);
	CHECK(R.GetStatus() == EStatus::Active);
	Ctx.Stars = 1; // seen again: hold restarts
	R.Tick(1.f, Ctx);
	Ctx.Stars = 0;
	R.Tick(1.5f, Ctx);
	CHECK(R.GetStatus() == EStatus::Active);
	R.Tick(1.f, Ctx);
	CHECK(R.GetStatus() == EStatus::Succeeded);
	const std::vector<FCommand> Out = R.TakeCommands();
	const FCommand* Reward = Get(Out, ECommand::GiveReward);
	CHECK(Reward && Reward->Amount == 150 && Reward->RunKey == "act_holdup_shop#1");
	CHECK(R.SaveDirty());
	CHECK(R.GetCompletions("act_holdup_shop") == 1);
	// Success is paid once: further ticks and events add nothing.
	R.Tick(5.f, Ctx);
	R.OnEvent({"holdup.cash_taken", "", 50.f});
	CHECK(!Has(R.TakeCommands(), ECommand::GiveReward));

	// Repeatable after the cooldown, with a new run key.
	R.Acknowledge();
	CHECK(R.CannotStartReason("act_holdup_shop") == "cooldown");
	R.Tick(61.f, Ctx);
	CHECK(R.Start("act_holdup_shop"));
	R.TakeCommands();
	Ctx.Interior = "fastfood_bellecour";
	R.Tick(0.1f, Ctx);
	R.OnEvent({"holdup.cash_taken", "", 100.f});
	Ctx.Interior.clear();
	R.Tick(3.f, Ctx);
	CHECK(R.GetStatus() == EStatus::Succeeded);
	CHECK(Get(R.TakeCommands(), ECommand::GiveReward)->RunKey == "act_holdup_shop#2");
}

static void TestFailureAndRetry(const std::string& Dir)
{
	const FTables T = LoadFolder(Dir);
	FRunner R(&T);
	R.Start("act_holdup_shop");
	FContext Ctx;
	Ctx.Interior = "fastfood_bellecour";
	R.Tick(0.1f, Ctx);
	R.OnEvent({"holdup.cash_taken", "", 80.f});
	R.TakeCommands();
	R.OnEvent({"player.arrested", "", 0.f});
	CHECK(R.GetStatus() == EStatus::Failed);
	CHECK(R.GetFailReason() == "player.arrested");
	CHECK(Has(R.TakeCommands(), ECommand::MissionFailed));
	CHECK(R.GetCompletions("act_holdup_shop") == 0);
	// Ticks and events do nothing while failed.
	R.Tick(100.f, Ctx);
	CHECK(R.GetStatus() == EStatus::Failed);
	// Retry policy "restart": back to the first objective, no reward ever paid.
	CHECK(R.Retry());
	CHECK(R.GetStatus() == EStatus::Active && R.GetObjectiveIndex() == 0 && R.GetRetries() == 1);
	CHECK(!Has(R.TakeCommands(), ECommand::GiveReward));
	R.Abort();
	CHECK(R.GetStatus() == EStatus::Idle && R.GetActiveId().empty());

	// The escape phase has its own 180 s limit.
	R.Start("act_holdup_shop");
	Ctx.Interior = "fastfood_bellecour";
	R.Tick(0.1f, Ctx);
	R.OnEvent({"holdup.cash_taken", "", 80.f});
	Ctx.Interior.clear();
	Ctx.Stars = 3;
	R.Tick(179.f, Ctx);
	CHECK(R.GetStatus() == EStatus::Active);
	R.Tick(2.f, Ctx);
	CHECK(R.GetStatus() == EStatus::Failed && R.GetFailReason() == "time");
}

static void TestCarOrder(const std::string& Dir)
{
	const FTables T = LoadFolder(Dir);
	FRunner R(&T);
	R.Start("act_order_car");
	std::vector<FCommand> Out = R.TakeCommands();
	const FCommand* Waypoint = Get(Out, ECommand::SetWaypoint);
	CHECK(Waypoint && Waypoint->Key == "z_order_search");
	const FCommand* Spawn = Get(Out, ECommand::SpawnVehicle);
	CHECK(Spawn && Spawn->Key == "order_car" && Spawn->Extra == "z_order_search");

	FContext Ctx;
	Ctx.bInVehicle = true;
	Ctx.VehicleTag = "taxi_yellow"; // wrong car
	R.Tick(1.f, Ctx);
	CHECK(R.GetObjectiveIndex() == 0);
	Ctx.VehicleTag = "order_car";
	R.Tick(0.1f, Ctx);
	CHECK(R.GetObjectiveIndex() == 1 && R.GetBoundVehicle() == "order_car");
	CHECK(Get(R.TakeCommands(), ECommand::SetWaypoint)->Key == "z_garage_fictif");

	// A different car destroyed does not matter; the ordered one is taken a little dented.
	Ctx = At(T, "z_garage_fictif");
	Ctx.bInVehicle = true;
	Ctx.VehicleTag = "taxi_yellow";
	R.OnEvent({"vehicle.destroyed", "other_car", 0.f});
	R.Tick(1.f, Ctx);
	CHECK(R.GetStatus() == EStatus::Active);
	Ctx.VehicleTag = "order_car";
	Ctx.VehicleHealth = 0.8f;
	R.Tick(1.f, Ctx);
	CHECK(R.GetStatus() == EStatus::Succeeded);
	CHECK(Get(R.TakeCommands(), ECommand::GiveReward)->Amount == 400);

	// Too damaged: said at once, not at the garage where nothing would happen.
	R.Acknowledge();
	R.Tick(61.f, Ctx);
	R.Start("act_order_car");
	Ctx = FContext();
	Ctx.bInVehicle = true;
	Ctx.VehicleTag = "order_car";
	R.Tick(0.1f, Ctx);
	Ctx.VehicleHealth = 0.3f;
	R.Tick(0.1f, Ctx);
	CHECK(R.GetStatus() == EStatus::Failed && R.GetFailReason() == "vehicle_damaged");
	R.Abort();
	Ctx.VehicleHealth = 1.f;

	// Destroyed car: fails, retry restarts from stealing a car, and a car is asked for again.
	R.Start("act_order_car");
	R.Tick(0.1f, Ctx);
	R.TakeCommands();
	R.OnEvent({"vehicle.destroyed", "order_car", 0.f});
	CHECK(R.GetStatus() == EStatus::Failed && R.GetFailReason() == "vehicle.destroyed");
	CHECK(R.Retry() && R.GetObjectiveIndex() == 0 && R.GetBoundVehicle() == "order_car"); // binding is replaced at next EnterVehicle
	CHECK(Has(R.TakeCommands(), ECommand::SpawnVehicle));

	// No car could be put there: the mission ends at once, it could never be done.
	R.OnEvent({"vehicle.missing", "order_car", 0.f});
	CHECK(R.GetStatus() == EStatus::Failed && R.GetFailReason() == "vehicle.missing");

	// Abandoned: out of the car, over 150 m away for 20 s.
	R.Abort();
	R.Start("act_order_car");
	R.Tick(0.1f, Ctx);
	Ctx.bInVehicle = false;
	Ctx.BoundVehicleDistM = 120.f;
	R.Tick(60.f, Ctx);
	CHECK(R.GetStatus() == EStatus::Active);
	Ctx.BoundVehicleDistM = 200.f;
	R.Tick(19.f, Ctx);
	CHECK(R.GetStatus() == EStatus::Active);
	R.Tick(2.f, Ctx);
	CHECK(R.GetStatus() == EStatus::Failed && R.GetFailReason() == "vehicle_abandoned");

	// Global time limit of 600 s, shown to the player.
	R.Abort();
	CHECK(R.GetTimeLeft() < 0.f);
	R.Start("act_order_car");
	Ctx = FContext();
	R.Tick(599.f, Ctx);
	CHECK(R.GetStatus() == EStatus::Active);
	CHECK(R.GetTimeLeft() > 0.5f && R.GetTimeLeft() < 1.5f);
	R.Tick(2.f, Ctx);
	CHECK(R.GetStatus() == EStatus::Failed && R.GetFailReason() == "time");
}

static void TestLoseCops(const std::string& Dir)
{
	const FTables T = LoadFolder(Dir);
	FRunner R(&T);
	R.Start("act_lose_cops");
	const std::vector<FCommand> Out = R.TakeCommands();
	const FCommand* Stars = Get(Out, ECommand::EnsureStars);
	CHECK(Stars && Stars->Amount == 2);

	FContext Ctx;
	Ctx.Stars = 2;
	R.Tick(5.f, Ctx);
	CHECK(R.GetStatus() == EStatus::Active);
	Ctx.Stars = 0;
	R.Tick(1.f, Ctx);
	Ctx.Stars = 1; // seen again: the two seconds start over
	R.Tick(1.f, Ctx);
	Ctx.Stars = 0;
	R.Tick(1.5f, Ctx);
	CHECK(R.GetStatus() == EStatus::Active);
	R.Tick(1.f, Ctx);
	CHECK(R.GetStatus() == EStatus::Succeeded);

	// A retry restarts the chase: stars are raised again.
	R.Acknowledge();
	R.Tick(61.f, Ctx);
	R.Start("act_lose_cops");
	R.TakeCommands();
	R.OnEvent({"player.died", "", 0.f});
	CHECK(R.GetStatus() == EStatus::Failed);
	CHECK(R.Retry());
	CHECK(Get(R.TakeCommands(), ECommand::EnsureStars) != nullptr);
}

static void TestTrialAndCourier(const std::string& Dir)
{
	const FTables T = LoadFolder(Dir);
	FRunner R(&T);
	// Time trial: any car will do, the clock starts at the wheel; a checkpoint passed on foot does not count.
	R.Start("act_time_trial");
	CHECK(Get(R.TakeCommands(), ECommand::SpawnVehicle)->Extra == "z_trial_car");
	FContext Ctx = At(T, "z_trial_cp1");
	R.Tick(100.f, Ctx);
	CHECK(R.GetStatus() == EStatus::Active && R.GetObjectiveIndex() == 0);
	CHECK(R.GetTimeLeft() > 79.f && R.GetTimeLeft() < 81.f); // to find a car
	Ctx.bInVehicle = true;
	R.Tick(1.f, Ctx);
	CHECK(R.GetObjectiveIndex() == 1);
	CHECK(R.GetTimeLeft() > 149.f);
	Ctx.bInVehicle = false;
	R.Tick(1.f, Ctx);
	CHECK(R.GetObjectiveIndex() == 1);
	int Index = 1;
	for (const char* Zone : {"z_trial_cp1", "z_trial_cp2", "z_trial_cp3", "z_trial_finish"})
	{
		CHECK(R.GetObjectiveIndex() == Index++);
		Ctx = At(T, Zone);
		Ctx.bInVehicle = true;
		Ctx.Stars = 2; // the police after him do not take his time away
		R.Tick(20.f, Ctx);
	}
	CHECK(R.GetStatus() == EStatus::Succeeded);
	CHECK(Get(R.TakeCommands(), ECommand::GiveReward)->Amount == 300);
	R.Acknowledge();
	R.Tick(61.f, FContext());
	R.Start("act_time_trial");
	Ctx = FContext();
	Ctx.bInVehicle = true;
	R.Tick(1.f, Ctx);
	R.Tick(151.f, Ctx);
	CHECK(R.GetStatus() == EStatus::Failed && R.GetFailReason() == "time");
	R.Abort();
	R.Start("act_time_trial"); // never got into a car
	R.Tick(181.f, FContext());
	CHECK(R.GetStatus() == EStatus::Failed && R.GetFailReason() == "time");
	R.Abort();

	// Courier: four places in order.
	R.Start("act_courier");
	R.Tick(1.f, At(T, "z_courier_statue"));
	CHECK(R.GetObjectiveIndex() == 0);
	Index = 0;
	for (const char* Zone : {"z_courier_archers", "z_courier_herriot", "z_courier_bellecour", "z_courier_statue"})
	{
		CHECK(R.GetObjectiveIndex() == Index++);
		R.Tick(1.f, At(T, Zone));
	}
	CHECK(R.GetStatus() == EStatus::Succeeded);
	CHECK(Get(R.TakeCommands(), ECommand::GiveReward)->Amount == 120);
}

/** Held back: neither offered, nor started, nor taken up again from a save. */
static void TestHeld(const std::string& Dir)
{
	const FTables T = LoadFolder(Dir);
	FRunner R(&T);
	R.SetHeld("act_lose_cops", true);
	CHECK(R.CannotStartReason("act_lose_cops") == "held");
	CHECK(!R.Start("act_lose_cops"));
	CHECK(R.CannotStartReason("act_courier").empty());
	FSaveData Data;
	Data.ActiveMission = "act_lose_cops";
	R.Restore(Data);
	CHECK(R.GetStatus() == EStatus::Idle);
	R.SetHeld("act_lose_cops", false);
	CHECK(R.Start("act_lose_cops"));
}

/** The places are near place Bellecour: a start zone never lies in another one, no way between two places is longer than 600 m. */
static void TestPlaces(const std::string& Dir)
{
	const FTables T = LoadFolder(Dir);
	const auto Apart = [&T](const std::string& A, const std::string& B)
	{
		const FZone* P = T.FindZone(A);
		const FZone* Q = T.FindZone(B);
		return std::hypot(P->X - Q->X, P->Y - Q->Y);
	};
	for (const FMission& M : T.Missions)
	{
		for (const FMission& N : T.Missions)
		{
			CHECK(M.Id == N.Id || Apart(M.StartZone, N.StartZone) > T.FindZone(M.StartZone)->RadiusM + T.FindZone(N.StartZone)->RadiusM);
		}
		std::string From = M.StartZone;
		for (const FObjective& O : M.Objectives)
		{
			const std::string To = O.WayZone();
			if (!To.empty())
			{
				CHECK(Apart(From, To) < 600.f);
				From = To;
			}
		}
	}
}

/** Every text of strings.tsv is in the table the game reads, word for word: a key that is not there shows as it is written. */
static void TestTextsInTheGame(const std::string& Dir)
{
	std::istringstream Strings(ReadFile(Dir + "/strings.tsv"));
	std::string Line;
	while (std::getline(Strings, Line))
	{
		if (Line.empty() || Line[0] == '#') continue;
		const std::vector<std::string> Cells = Split(Line, '\t');
		if (Cells.size() != 3) continue;
		const std::string French = GTPUI::Find(Cells[0].c_str(), GTPUI::ELanguage::French);
		const std::string English = GTPUI::Find(Cells[0].c_str(), GTPUI::ELanguage::English);
		if (French != Cells[1] || English != Cells[2])
		{
			std::printf("FAIL text of %s: '%s' in the game\n", Cells[0].c_str(), French.c_str());
			++Failures;
		}
	}
}

/** The Pralus van from Lulu to Lulu, as the shipped tables have it. */
static void TestVan(const std::string& Dir)
{
	const FTables T = LoadFolder(Dir);
	FRunner R(&T);
	CHECK(R.Start("story_pralus_van"));
	FContext Ctx = At(T, "z_lulu");
	Ctx.Stars = 1; // with the police after him nobody talks to him
	R.Tick(0.1f, Ctx);
	std::vector<FCommand> Out = R.TakeCommands();
	CHECK(!Has(Out, ECommand::StartDialogue) && !R.IsTalking());
	bool bTold = false;
	for (const FCommand& C : Out) bTold = bTold || C.Key == "objective.van.shake_first";
	CHECK(bTold);
	Ctx.Stars = 0;
	R.Tick(0.1f, Ctx);
	Out = R.TakeCommands();
	CHECK(Get(Out, ECommand::ShowObjective)->Key == "objective.van.talk");
	CHECK(Get(Out, ECommand::StartDialogue)->Key == "dlg_van_job" && Get(Out, ECommand::StartDialogue)->Amount == 1);
	CHECK(R.IsTalking());
	R.Tick(20.f, Ctx);
	CHECK(!Has(R.TakeCommands(), ECommand::StartDialogue)); // said once
	R.OnEvent({"dialogue.done", "another", 0.f});
	CHECK(R.GetObjectiveIndex() == 0);
	R.OnEvent({"dialogue.done", "dlg_van_job", 0.f});
	CHECK(R.GetObjectiveIndex() == 1 && !R.IsTalking());
	Out = R.TakeCommands();
	CHECK(Has(Out, ECommand::Checkpoint));
	CHECK(Get(Out, ECommand::SpawnVehicle)->Key == "pralus_van" && Get(Out, ECommand::SpawnVehicle)->Extra == "z_van");
	CHECK(Get(Out, ECommand::SetWaypoint)->Key == "z_van");

	const auto Steal = [&T, &R]()
	{
		FContext Near = At(T, "z_van");
		R.Tick(0.1f, Near);
		CHECK(R.GetObjectiveIndex() == 2);
		const FCommand Phone = *Get(R.TakeCommands(), ECommand::StartDialogue);
		CHECK(Phone.Key == "dlg_van_phone" && Phone.Amount == 0);
		Near.bInVehicle = true;
		Near.VehicleTag = "pralus_van";
		R.Tick(0.1f, Near);
		CHECK(R.GetObjectiveIndex() == 3 && R.GetBoundVehicle() == "pralus_van");
		const std::vector<FCommand> Chase = R.TakeCommands();
		CHECK(Get(Chase, ECommand::EnsureStars)->Amount == 2);
		CHECK(Get(Chase, ECommand::SetWaypoint)->Key == "z_hideout");
		CHECK(Get(Chase, ECommand::StartDialogue)->Key == "dlg_van_theft");
		Near.Stars = 2;
		Near.SpeedKmh = 50.f;
		return Near;
	};
	// Arrested, then dead in the chase: taken up again at the theft each time, with a van asked for again.
	for (const char* End : {"player.arrested", "player.died"})
	{
		Ctx = Steal();
		R.Tick(5.f, Ctx);
		R.OnEvent({End, "", 0.f});
		CHECK(R.GetStatus() == EStatus::Failed && R.GetFailReason() == End);
		CHECK(R.Retry() && R.GetObjectiveIndex() == 1);
		Out = R.TakeCommands();
		CHECK(Get(Out, ECommand::SpawnVehicle)->Key == "pralus_van" && !Has(Out, ECommand::GiveReward));
	}
	// Out of the van on the way: shown back to it, until he is at its wheel again. A second is not enough to be told.
	Ctx = Steal();
	CHECK(!R.HasLeftVehicle());
	Ctx.bInVehicle = false;
	Ctx.VehicleTag.clear();
	Ctx.BoundVehicleDistM = 5.f;
	R.Tick(0.5f, Ctx);
	CHECK(!R.HasLeftVehicle());
	R.Tick(0.6f, Ctx);
	CHECK(R.HasLeftVehicle() && R.GetObjectiveIndex() == 3);
	Ctx.bInVehicle = true;
	Ctx.VehicleTag = "taxi_yellow"; // another car is not the one
	R.Tick(1.f, Ctx);
	CHECK(R.HasLeftVehicle());
	Ctx.VehicleTag = "pralus_van";
	R.Tick(0.1f, Ctx);
	CHECK(!R.HasLeftVehicle());
	Ctx.bInVehicle = false;
	R.Tick(2.f, Ctx);
	CHECK(R.HasLeftVehicle());
	R.OnEvent({"player.died", "", 0.f});
	CHECK(!R.HasLeftVehicle() && R.Retry() && !R.HasLeftVehicle());
	R.TakeCommands();
	// Through the hideout without a stop: nothing. Stopped there, seen or not: the police lose him.
	Ctx = Steal();
	const FZone* Hideout = T.FindZone("z_hideout");
	Ctx.X = Hideout->X;
	Ctx.Y = Hideout->Y;
	R.Tick(3.f, Ctx);
	CHECK(R.GetObjectiveIndex() == 3);
	Ctx.SpeedKmh = 4.f;
	R.Tick(1.5f, Ctx);
	CHECK(R.GetObjectiveIndex() == 3);
	Ctx.SpeedKmh = 40.f; // off again too soon: from the start
	R.Tick(0.1f, Ctx);
	Ctx.SpeedKmh = 0.f;
	Ctx.VehicleTag = "taxi_yellow"; // another car hides nothing
	R.Tick(3.f, Ctx);
	CHECK(R.GetObjectiveIndex() == 3);
	Ctx.VehicleTag = "pralus_van";
	R.Tick(1.f, Ctx);
	R.Tick(1.1f, Ctx);
	Out = R.TakeCommands();
	CHECK(R.GetObjectiveIndex() == 4 && Has(Out, ECommand::LosePolice) && Get(Out, ECommand::LosePolice)->Key == "mission.van.curtain" && Get(Out, ECommand::LosePolice)->Extra == "z_van_out");
	CHECK(Get(Out, ECommand::StartDialogue)->Key == "dlg_van_plates");
	CHECK(Get(Out, ECommand::SetWaypoint)->Key == "z_van_end");
	// A new star on the way: nobody takes the van, the way goes back to the hideout, which works again.
	const FZone* End = T.FindZone("z_van_end");
	Ctx.X = End->X;
	Ctx.Y = End->Y;
	Ctx.Stars = 1;
	R.Tick(1.f, Ctx);
	Out = R.TakeCommands();
	CHECK(R.GetObjectiveIndex() == 4 && Get(Out, ECommand::SetWaypoint)->Key == "z_hideout" && Get(Out, ECommand::ShowObjective)->Key == "objective.van.shake");
	Ctx.X = Hideout->X;
	Ctx.Y = Hideout->Y;
	R.Tick(2.1f, Ctx);
	CHECK(Has(R.TakeCommands(), ECommand::LosePolice) && R.GetObjectiveIndex() == 4);
	Ctx.Stars = 0;
	Ctx.SpeedKmh = 30.f;
	R.Tick(0.1f, Ctx);
	Out = R.TakeCommands();
	CHECK(Get(Out, ECommand::SetWaypoint)->Key == "z_van_end" && Get(Out, ECommand::ShowObjective)->Key == "objective.van.deliver");
	Ctx.X = End->X;
	Ctx.Y = End->Y;
	R.Tick(0.1f, Ctx);
	CHECK(R.GetObjectiveIndex() == 5);
	R.TakeCommands();
	// At the wheel beside Lulu: he gets out first.
	Ctx.X = T.FindZone("z_lulu_end")->X;
	Ctx.Y = T.FindZone("z_lulu_end")->Y;
	R.Tick(1.f, Ctx);
	CHECK(!R.IsTalking());
	Ctx.bInVehicle = false;
	R.Tick(1.f, Ctx);
	CHECK(R.IsTalking());
	R.OnEvent({"dialogue.done", "dlg_van_pay", 0.f});
	CHECK(R.GetStatus() == EStatus::Succeeded);
	CHECK(Get(R.TakeCommands(), ECommand::GiveReward)->Amount == 1200);
	R.OnEvent({"dialogue.done", "dlg_van_pay", 0.f});
	CHECK(!Has(R.TakeCommands(), ECommand::GiveReward));

	// Away from the police by himself: the plates are to be changed all the same, and he is told so once; the van left behind; and nobody to end the lines.
	R.Acknowledge();
	R.Tick(61.f, FContext());
	R.Start("story_pralus_van");
	R.Tick(0.1f, At(T, "z_lulu"));
	CHECK(R.IsTalking());
	R.Tick(121.f, At(T, "z_lulu"));
	CHECK(R.GetObjectiveIndex() == 1);
	R.TakeCommands();
	Ctx = Steal();
	Ctx.Stars = 0;
	R.Tick(1.f, Ctx);
	R.Tick(1.1f, Ctx);
	Out = R.TakeCommands();
	CHECK(R.GetObjectiveIndex() == 3 && Get(Out, ECommand::StartDialogue)->Key == "dlg_van_alone" && Get(Out, ECommand::ShowObjective)->Key == "objective.van.plates");
	Ctx.Stars = 1;
	R.Tick(0.1f, Ctx);
	Out = R.TakeCommands();
	CHECK(Get(Out, ECommand::ShowObjective)->Key == "objective.van.shake" && !Has(Out, ECommand::StartDialogue));
	Ctx.Stars = 0;
	R.Tick(3.f, Ctx);
	Out = R.TakeCommands();
	CHECK(Get(Out, ECommand::ShowObjective)->Key == "objective.van.plates" && !Has(Out, ECommand::StartDialogue));
	Ctx.X = Hideout->X;
	Ctx.Y = Hideout->Y;
	Ctx.SpeedKmh = 0.f;
	R.Tick(2.1f, Ctx);
	CHECK(R.GetObjectiveIndex() == 4 && Has(R.TakeCommands(), ECommand::LosePolice));
	R.Abort();
	R.Start("story_pralus_van");
	R.Tick(0.1f, At(T, "z_lulu"));
	R.OnEvent({"dialogue.done", "dlg_van_job", 0.f});
	R.TakeCommands();
	Ctx = Steal();
	Ctx.bInVehicle = false;
	Ctx.BoundVehicleDistM = 200.f;
	R.Tick(26.f, Ctx);
	CHECK(R.GetStatus() == EStatus::Failed && R.GetFailReason() == "vehicle_abandoned");
	// Nothing keeps it from being offered again once the card of a failure is gone.
	CHECK(!R.CannotStartReason("nothing").empty());
	R.Abort();
	CHECK(R.CannotStartReason("story_pralus_van").empty());

	// Held up in the queue before the end (27 December, 47 m and 36 m from it): stopped there it is taken; or he comes on foot.
	for (const bool bOnFoot : {false, true})
	{
		CHECK(R.Start("story_pralus_van"));
		R.Tick(0.1f, At(T, "z_lulu"));
		R.OnEvent({"dialogue.done", "dlg_van_job", 0.f});
		R.TakeCommands();
		Ctx = Steal();
		Ctx.X = Hideout->X;
		Ctx.Y = Hideout->Y;
		Ctx.SpeedKmh = 0.f;
		R.Tick(2.1f, Ctx);
		CHECK(R.GetObjectiveIndex() == 4);
		R.TakeCommands();
		Ctx.Stars = 0;
		Ctx.X = 171.4f;
		Ctx.Y = -554.9f;
		Ctx.SpeedKmh = 20.f; // drives by
		R.Tick(10.f, Ctx);
		CHECK(R.GetObjectiveIndex() == 4);
		Ctx.SpeedKmh = 0.f;
		R.Tick(3.f, Ctx);
		CHECK(R.GetObjectiveIndex() == 4);
		if (bOnFoot)
		{
			Ctx.bInVehicle = false;
			Ctx.VehicleTag.clear();
			Ctx.BoundVehicleDistM = 40.f;
			R.Tick(1.f, Ctx);
			CHECK(R.GetObjectiveIndex() == 4); // out of it, and not there yet
			R.Tick(1.f, Ctx);
			CHECK(!R.HasLeftVehicle()); // near enough: he goes on by foot
			Ctx.Stars = 1;
			R.Tick(1.f, Ctx);
			CHECK(R.HasLeftVehicle()); // not with the police after him
			Ctx.Stars = 0;
			R.Tick(0.1f, Ctx);
			Ctx.X = End->X;
			Ctx.Y = End->Y;
			Ctx.BoundVehicleDistM = 90.f;
			R.Tick(1.f, Ctx);
			CHECK(R.GetObjectiveIndex() == 4); // left too far
			Ctx.BoundVehicleDistM = 47.f;
		}
		R.Tick(1.5f, Ctx);
		CHECK(R.GetObjectiveIndex() == 5 && Get(R.TakeCommands(), ECommand::StartDialogue)->Key == "dlg_van_near");
		R.Abort();
	}
}

/** The way to the hideout blocked: held up near it, or come in on foot, he is hidden all the same. */
static void TestHideoutNear(const std::string& Dir)
{
	const FTables T = LoadFolder(Dir);
	const FZone* Hideout = T.FindZone("z_hideout");
	const auto Chased = [&T](FRunner& R)
	{
		CHECK(R.Start("story_pralus_van"));
		R.Tick(0.1f, At(T, "z_lulu"));
		R.OnEvent({"dialogue.done", "dlg_van_job", 0.f});
		FContext Ctx = At(T, "z_van");
		R.Tick(0.1f, Ctx);
		CHECK(R.HideoutAhead().empty() && R.VehicleZoneAhead() == "z_van");
		Ctx.bInVehicle = true;
		Ctx.VehicleTag = "pralus_van";
		Ctx.BoundVehicleDistM = 0.f;
		R.Tick(0.1f, Ctx);
		CHECK(R.GetObjectiveIndex() == 3 && R.HideoutAhead() == "z_hideout" && R.VehicleZoneAhead().empty());
		R.TakeCommands();
		// Where he was arrested in the first game played on etape-4c, rue Grolee, 58 m from Nono.
		Ctx.X = 278.4f;
		Ctx.Y = -246.4f;
		Ctx.Stars = 2;
		return Ctx;
	};
	FRunner R(&T);
	CHECK(R.VehicleZoneAhead().empty() && R.Start("story_pralus_van") && R.VehicleZoneAhead() == "z_van");
	R.Abort();
	FContext Ctx = Chased(R);
	Ctx.SpeedKmh = 30.f; // drives by
	R.Tick(10.f, Ctx);
	Ctx.SpeedKmh = 2.f;
	R.Tick(3.5f, Ctx);
	Ctx.SpeedKmh = 12.f; // on again: from the start
	R.Tick(0.1f, Ctx);
	Ctx.SpeedKmh = 2.f;
	R.Tick(3.5f, Ctx);
	CHECK(R.GetObjectiveIndex() == 3);
	// Sooner than an officer at the door arrests him (6 s).
	R.Tick(0.6f, Ctx);
	std::vector<FCommand> Out = R.TakeCommands();
	CHECK(R.GetObjectiveIndex() == 4 && Get(Out, ECommand::LosePolice)->Extra == "z_van_out" && Get(Out, ECommand::StartDialogue)->Key == "dlg_van_fetched");
	CHECK(R.HideoutAhead().empty());
	// The police back on the delivery: the same again.
	R.Tick(0.1f, Ctx);
	CHECK(R.HideoutAhead() == "z_hideout");
	R.TakeCommands();
	R.Tick(4.1f, Ctx);
	Out = R.TakeCommands();
	CHECK(R.GetObjectiveIndex() == 4 && Has(Out, ECommand::LosePolice) && Get(Out, ECommand::StartDialogue)->Key == "dlg_van_fetched");
	R.Abort();

	// No police after him: a red light does not hide him, a queue that never ends does.
	Ctx = Chased(R);
	Ctx.Stars = 0;
	R.Tick(12.f, Ctx);
	CHECK(R.GetObjectiveIndex() == 3);
	R.Tick(5.f, Ctx);
	CHECK(R.GetObjectiveIndex() == 4);
	R.Abort();

	// Too far from it, or in another car: nothing.
	Ctx = Chased(R);
	Ctx.Y = Hideout->Y - 75.f;
	R.Tick(20.f, Ctx);
	Ctx.Y = Hideout->Y - 40.f;
	Ctx.VehicleTag = "taxi_yellow";
	R.Tick(20.f, Ctx);
	CHECK(R.GetObjectiveIndex() == 3);
	R.Abort();

	// On foot: on to Nono's when the van is near enough, back to it when it is not.
	Ctx = Chased(R);
	Ctx.bInVehicle = false;
	Ctx.VehicleTag.clear();
	Ctx.BoundVehicleDistM = 3.f;
	R.Tick(2.f, Ctx);
	CHECK(R.GoesToHideoutOnFoot() && !R.HasLeftVehicle() && R.GetObjectiveIndex() == 3);
	Ctx.X = Hideout->X;
	Ctx.Y = Hideout->Y;
	Ctx.BoundVehicleDistM = 90.f;
	R.Tick(2.f, Ctx);
	CHECK(!R.GoesToHideoutOnFoot() && R.HasLeftVehicle() && R.GetObjectiveIndex() == 3);
	Ctx.BoundVehicleDistM = 58.f;
	R.Tick(0.1f, Ctx);
	Out = R.TakeCommands();
	CHECK(R.GetObjectiveIndex() == 4 && Has(Out, ECommand::LosePolice) && Get(Out, ECommand::StartDialogue)->Key == "dlg_van_fetched");
	CHECK(!R.GoesToHideoutOnFoot());
	R.Abort();
	CHECK(R.HideoutAhead().empty());
}

static GTPDialogue::FBook LoadBook(const std::string& Dir)
{
	GTPDialogue::FBook Book;
	GTPDialogue::LoadDialogues(ReadFile(Dir + "/dialogues.csv"), Book);
	GTPDialogue::LoadPeople(ReadFile(Dir + "/people.csv"), Book);
	return Book;
}

/** Nothing said or shown is missing, every line can be read, and whoever is spoken to stands where the talk is. */
static void TestDialogues(const std::string& Dir)
{
	const FTables T = LoadFolder(Dir);
	const GTPDialogue::FBook Book = LoadBook(Dir);
	for (const std::string& Error : Book.Errors) std::printf("table error: %s\n", Error.c_str());
	CHECK(Book.Errors.empty() && !Book.Dialogues.empty());
	for (const std::string& Problem : GTPDialogue::Unknown(T, Book))
	{
		std::printf("FAIL %s\n", Problem.c_str());
		++Failures;
	}
	for (const std::string& Key : GTPDialogue::StringKeys(Book))
	{
		// Find gives the key itself for a text it does not have.
		const std::string French = GTPUI::Find(Key.c_str(), GTPUI::ELanguage::French);
		const std::string English = GTPUI::Find(Key.c_str(), GTPUI::ELanguage::English);
		CHECK(French != Key && English != Key);
		// Two rows of the panel at most, and never cut short by the longest time a line stays.
		CHECK(French.size() <= 125 && English.size() <= 125);
		CHECK(1.f + static_cast<float>(French.size()) / GTPDialogue::LettersPerSecond < GTPDialogue::LongestLine + 1.5f);
	}
	for (const FMission& M : T.Missions)
	{
		for (const FObjective& O : M.Objectives)
		{
			if (O.Type != EObjectiveType::Talk) continue;
			const FZone* Zone = T.FindZone(O.Target);
			const std::vector<GTPDialogue::FLine>* Lines = Book.Find(O.ParamStr("dialogue"));
			bool bThere = false;
			for (const GTPDialogue::FPerson& P : Book.People)
			{
				bThere = bThere || (P.Mission == M.Id && P.From <= O.Index && P.To >= O.Index && !P.bAtCar && std::hypot(P.X - Zone->X, P.Y - Zone->Y) < 0.5f * Zone->RadiusM
					&& Lines && (*Lines)[0].Speaker == P.Speaker);
			}
			CHECK(bThere);
		}
	}
	// What the hands do holds until the next objective that says otherwise.
	for (const GTPDialogue::FPerson& P : Book.People)
	{
		if (P.Id == "van_driver")
		{
			CHECK(P.bAtCar && P.HandsAt(0).empty() && P.HandsAt(1) == "call" && P.HandsAt(2) == "call" && P.HandsAt(3) == "protest");
		}
	}
}

/** Two starts that stand one behind the other on the screen (place Bellecour, 27 December): both names can be read. */
static void TestLabels()
{
	using namespace GTPHudLabels;
	std::vector<FBox> Taken = {{891.f, 491.f, 18.f, 18.f}, {931.f, 489.f, 18.f, 18.f}}; // their diamonds
	FBox First{800.f, 512.f, 200.f, 24.f};
	FBox Second{780.f, 510.f, 320.f, 24.f};
	CHECK(Put(First, Taken, 2.f, 1080.f) && First.Top == 512.f); // who comes first stays where he is
	CHECK(Put(Second, Taken, 2.f, 1080.f) && Second.Top == 538.f && Second.Left == 780.f);
	FBox Third{850.f, 520.f, 100.f, 24.f};
	CHECK(Put(Third, Taken, 2.f, 1080.f) && Third.Top == 564.f); // under both
	FBox Beside{1200.f, 512.f, 100.f, 24.f};
	CHECK(Put(Beside, Taken, 2.f, 1080.f) && Beside.Top == 512.f);
	FBox OverDiamond{860.f, 470.f, 100.f, 24.f};
	CHECK(Put(OverDiamond, Taken, 2.f, 1080.f) && OverDiamond.Top == 590.f); // not over the diamond of another
	const std::size_t Before = Taken.size();
	FBox NoRoom{800.f, 512.f, 200.f, 24.f};
	CHECK(!Put(NoRoom, Taken, 2.f, 620.f) && Taken.size() == Before);
	for (std::size_t A = 2; A < Taken.size(); ++A)
	{
		for (std::size_t B = 0; B < A; ++B) CHECK(!Taken[A].Meets(Taken[B], 0.f));
	}
}

static void TestLinePlayer()
{
	using namespace GTPDialogue;
	CHECK(SecondsToRead(0) == ShortestLine && SecondsToRead(60) == 5.f && SecondsToRead(1000) == LongestLine);
	FPlayer P;
	bool bEnded = true;
	CHECK(!P.IsOn() && !P.Tick(1.f) && !P.Skip(bEnded) && !bEnded);
	P.Start("d", {2.f, 3.f}, true);
	CHECK(P.IsWaitedFor() && P.GetIndex() == 0);
	CHECK(!P.Skip(bEnded)); // it has only just come: the key that ended the last one does not take it too
	CHECK(!P.Tick(1.9f) && P.GetIndex() == 0);
	CHECK(!P.Tick(0.2f) && P.GetIndex() == 1);
	CHECK(!P.Tick(0.5f));
	CHECK(P.Skip(bEnded) && bEnded && !P.IsOn() && P.GetId() == "d");
	CHECK(!P.Tick(10.f)); // the end is told once
	P.Start("d", {2.f}, false);
	CHECK(!P.IsWaitedFor() && P.IsOn());
	CHECK(P.Tick(2.f) && !P.IsOn());
	P.Start("d", {2.f}, true);
	P.Stop();
	CHECK(!P.IsOn() && !P.Tick(5.f));

	FCurtain Curtain;
	CHECK(!Curtain.IsOn() && !Curtain.Tick(1.f) && Curtain.Darkness() == 0.f);
	Curtain.Fall();
	CHECK(!Curtain.Tick(0.3f) && Curtain.Darkness() > 0.4f && Curtain.Darkness() < 0.6f);
	CHECK(Curtain.Tick(0.4f) && Curtain.Darkness() == 1.f);
	CHECK(!Curtain.Tick(1.f) && Curtain.Darkness() == 1.f); // told once
	CHECK(!Curtain.Tick(FCurtain::Down - 0.8f) && Curtain.IsOn() && Curtain.Darkness() < 1.f);
	CHECK(!Curtain.Tick(1.f) && !Curtain.IsOn() && Curtain.Darkness() == 0.f);
	Curtain.Fall();
	CHECK(Curtain.Tick(60.f) && !Curtain.IsOn()); // one long frame: what is to be done is done all the same

	FBook Bad;
	LoadDialogues("dialogue_id,index,speaker,text_key,gesture,seconds\na,0,x,k,talk,0\na,2,x,k,,0\nb,0,,k,,0\nc,0,x,k,dance,0\n", Bad);
	LoadPeople("id,speaker,mission_id,from,to,place,yaw_deg,look,woman,lamp,hands\np,x,m,0,1,nowhere,0,1,0,0,\nq,x,m,2,1,car,0,1,0,0,\nr,x,m,0,1,1.5 -2,0,1,0,0,1:dance\nok,x,m,-1,1,1.5 -2,90,3,1,700,0:talk\n", Bad);
	CHECK(Bad.Errors.size() == 6 && Bad.People.size() == 1 && Bad.People[0].Y == -2.f && Bad.People[0].bWoman && Bad.People[0].Lamp == 700.f);
	CHECK(!Unknown(FTables(), Bad).empty());
}

static void TestCheckpointsAndGates(const std::string& Dir)
{
	const FTables T = LoadFolder(Dir);
	CHECK(T.Errors.empty());
	FRunner R(&T);
	CHECK(R.CannotStartReason("m_once") == "locked");
	CHECK(R.CannotStartReason("nope") == "unknown");
	CHECK(R.Start("m_long"));
	CHECK(Get(R.TakeCommands(), ECommand::SpawnVehicle)->Extra == "za");
	R.Tick(1.f, At(T, "za"));
	CHECK(R.GetObjectiveIndex() == 1);
	CHECK(Get(R.TakeCommands(), ECommand::Checkpoint) != nullptr);
	// Mission-specific failure event on objective 1.
	R.OnEvent({"ev.bad", "", 0.f});
	CHECK(R.GetStatus() == EStatus::Failed);
	CHECK(R.Retry());
	CHECK(R.GetObjectiveIndex() == 1); // resumed at the checkpoint, not at the start
	CHECK(!Has(R.TakeCommands(), ECommand::SpawnVehicle)); // start effects only for a full restart
	R.OnEvent({"ev.one", "", 5.f});
	CHECK(R.GetObjectiveIndex() == 2);
	// Timer 30 s on the last objective; the mission has 100 s per attempt.
	FContext Far;
	R.Tick(31.f, Far);
	CHECK(R.GetStatus() == EStatus::Failed);
	CHECK(R.Retry() && R.GetObjectiveIndex() == 1); // checkpoint 1 still the last one
	R.OnEvent({"ev.one", "", 9.f});
	FContext Ctx = At(T, "zb");
	Ctx.Stars = 1;
	R.Tick(1.f, Ctx);
	CHECK(R.GetStatus() == EStatus::Active);
	Ctx.Stars = 0;
	R.Tick(1.f, Ctx);
	CHECK(R.GetStatus() == EStatus::Succeeded);
	CHECK(Get(R.TakeCommands(), ECommand::GiveReward)->Amount == 500);
	R.Acknowledge();
	CHECK(R.CannotStartReason("m_long") == "done"); // not repeatable
	CHECK(R.CannotStartReason("m_once").empty());   // unlocked by m_long

	// Retry policy "none".
	R.Start("m_once");
	R.OnEvent({"player.died", "", 0.f});
	CHECK(!R.Retry());
	R.Abort();

	// Cooldown on a repeatable.
	R.Start("m_gate");
	R.OnEvent({"ev.one", "", 0.f});
	R.Acknowledge();
	CHECK(R.CannotStartReason("m_gate") == "cooldown");
	R.Tick(29.f, FContext());
	CHECK(R.CannotStartReason("m_gate") == "cooldown");
	R.Tick(2.f, FContext());
	CHECK(R.CannotStartReason("m_gate").empty());
}

static void TestSave(const std::string& Dir)
{
	const FTables T = LoadFolder(Dir);
	FRunner R(&T);
	R.Start("m_long");
	R.Tick(1.f, At(T, "za"));
	R.OnEvent({"ev.bad", "", 0.f});
	R.Retry(); // retries = 1, checkpoint 1
	FSaveData Data = R.Save();
	CHECK(Data.ActiveMission == "m_long" && Data.CheckpointObjective == 1 && Data.Retries == 1);
	const std::string Text = SerializeSave(Data);

	FSaveData Back;
	CHECK(DeserializeSave(Text, Back));
	FRunner Loaded(&T);
	Loaded.Restore(Back);
	CHECK(Loaded.GetStatus() == EStatus::Active && Loaded.GetObjectiveIndex() == 1 && Loaded.GetRetries() == 1);

	// Completion counts and cooldowns survive, so a reward cannot be paid twice for one run.
	FRunner Done(&T);
	Done.Start("m_gate");
	Done.OnEvent({"ev.one", "", 0.f});
	Done.Acknowledge();
	FSaveData Saved;
	CHECK(DeserializeSave(SerializeSave(Done.Save()), Saved));
	FRunner After(&T);
	After.Restore(Saved);
	CHECK(After.GetCompletions("m_gate") == 1 && After.CannotStartReason("m_gate") == "cooldown");
	After.Tick(31.f, FContext());
	After.Start("m_gate");
	After.TakeCommands();
	After.OnEvent({"ev.one", "", 0.f});
	CHECK(Get(After.TakeCommands(), ECommand::GiveReward)->RunKey == "m_gate#2");

	// Corrupted, truncated, unknown version: refused. Unknown ids and bad indexes: absorbed.
	FSaveData Junk;
	CHECK(!DeserializeSave("", Junk));
	CHECK(!DeserializeSave("v=2\nend\n", Junk));
	CHECK(!DeserializeSave(Text.substr(0, Text.size() - 4), Junk));
	CHECK(!DeserializeSave("v=1\ndone=m_gate:abc\nend\n", Junk));
	CHECK(!DeserializeSave("v=1\nend\nextra=1\n", Junk));
	FSaveData Odd;
	CHECK(DeserializeSave("v=1\ndone=ghost:3\nactive=m_long:99:2\nend\n", Odd));
	FRunner Odds(&T);
	Odds.Restore(Odd);
	CHECK(Odds.GetCompletions("ghost") == 0);
	CHECK(Odds.GetStatus() == EStatus::Active && Odds.GetObjectiveIndex() == 0);
}

static void TestTableErrors()
{
	FTables T;
	LoadTables("id,kind,title_key,brief_key,start_zone,start_prompt_key,repeatable,cooldown_s,reward_money,time_limit_s,retry,start_effects,requires\n"
			   "a,m,t,b,nozone,p,0,0,10,0,restart,,\n"
			   "a,m,t,b,z,p,0,0,10,0,restart,,\n"
			   "c,m,t,b,z,p,0,0,10,0,sometimes,,\n"
			   "d,m,t,b,z,p,0,0,10,0,restart,,ghost\n"
			   "e,m,t,b,z,p,0,0,10,0,restart,,\n"
			   "f,m,t,b,z,p,0,0,10,0,restart,,\n",
			   "mission_id,index,type,target,params,hint_key,checkpoint,time_limit_s,fail_on\n"
			   "a,0,GoTo,nozone,,h,0,0,\n"
			   "d,0,Dance,x,,h,0,0,\n"
			   "d,0,WaitEvent,x,,h,0,0,\n"
			   "d,2,WaitEvent,x,,h,0,0,\n"
			   "zzz,0,WaitEvent,x,,h,0,0,\n"
			   "e,0,Talk,z,hideout=nowhere;spawn_vehicle=van,h,0,0,\n"
			   "short,row\n",
			   "id,x_m,y_m,radius_m\nz,4.8,45.7,10\nz,4.8,45.7,10\nbad,x,45.7,10\n",
			   T);
	std::string All;
	for (const std::string& E : T.Errors) All += E + "\n";
	CHECK(All.find("duplicate id z") != std::string::npos);
	CHECK(All.find("zones: bad row for 'bad'") != std::string::npos);
	CHECK(All.find("duplicate id a") != std::string::npos);
	CHECK(All.find("unknown retry 'sometimes'") != std::string::npos);
	CHECK(All.find("unknown type 'Dance'") != std::string::npos);
	CHECK(All.find("d: index 2 out of order") != std::string::npos);
	CHECK(All.find("unknown mission zzz") != std::string::npos);
	CHECK(All.find("columns, expected") != std::string::npos);
	CHECK(All.find("f has no objective") != std::string::npos);
	CHECK(All.find("unknown start zone 'nozone'") != std::string::npos);
	CHECK(All.find("bad requires 'ghost'") != std::string::npos);
	CHECK(All.find("unknown zone 'nozone'") != std::string::npos);
	CHECK(All.find("e#0: a talk without a dialogue") != std::string::npos);
	CHECK(All.find("e#0: unknown hideout 'nowhere'") != std::string::npos);
	CHECK(All.find("e#0: bad spawn_vehicle 'van'") != std::string::npos);
}

int main(int Argc, char** Argv)
{
	if (Argc < 3)
	{
		std::printf("usage: mission_test <data dir> <fixtures dir>\n");
		return 2;
	}
	const std::string Data = Argv[1], Fixtures = Argv[2];
	TestShippedTables(Data);
	TestHoldup(Data);
	TestFailureAndRetry(Data);
	TestCarOrder(Data);
	TestLoseCops(Data);
	TestTrialAndCourier(Data);
	TestHeld(Data);
	TestPlaces(Data);
	TestVan(Data);
	TestHideoutNear(Data);
	TestDialogues(Data);
	TestLinePlayer();
	TestLabels();
	TestTextsInTheGame(Data);
	TestCheckpointsAndGates(Fixtures);
	TestSave(Fixtures);
	TestTableErrors();
	std::printf(Failures ? "mission_test: %d failure(s)\n" : "mission_test: ok\n", Failures);
	return Failures ? 1 : 0;
}
