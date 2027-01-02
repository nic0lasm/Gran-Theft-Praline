#pragma once

// Mission state machine (ADR-0014). Pure logic: the world feeds it a context every tick
// and discrete events as they happen, it answers with commands that an adapter executes
// (show text, set waypoint, pay, make police stars...). It never calls another system,
// which is how it consumes Police, Economy, Combat and Traffic without modifying them.
// One active mission at a time in 0.9.
//
// Life of a mission: Idle -> Active -> Succeeded | Failed. Failed waits for Retry()
// (resume at the last checkpoint, or restart, or nothing, by the mission's retry policy)
// or Abort(). Reward and completion are one atomic step: GiveReward carries a RunKey
// (mission id # completion count) the economy can use to refuse a second payment, and
// SaveDirty() tells the save thread to write at once.

#include "GTPMissionTable.h"

#include <algorithm>

namespace GTPMission
{
enum class EStatus
{
	Idle,
	Active,
	Succeeded,
	Failed
};

/** What the world looks like this tick. Distances in metres, coordinates in local metres. */
struct FContext
{
	float X = 0.f;
	float Y = 0.f;
	bool bInVehicle = false;
	/** How fast he goes, on foot or at the wheel. */
	float SpeedKmh = 0.f;
	/** Tag of the vehicle the player drives (empty on foot). */
	std::string VehicleTag;
	/** 0..1 */
	float VehicleHealth = 1.f;
	/** Distance from the player to the mission vehicle, -1 when unknown. */
	float BoundVehicleDistM = -1.f;
	int Stars = 0;
	/** Id of the interior the player is in, empty outside. */
	std::string Interior;
};

struct FEvent
{
	std::string Name;
	/** Who it concerns, e.g. a vehicle tag. */
	std::string Subject;
	float Value = 0.f;
};

enum class ECommand
{
	MissionStarted,
	ShowObjective,
	SetWaypoint,
	ClearWaypoint,
	/** Make the player wanted: Amount stars at least (through the police API, ReportCrime). */
	EnsureStars,
	/** The police lose the player: he is hidden. Key: what is written over the dark picture meanwhile (hide_text), empty for none. Extra: the zone he comes out in (hide_exit). */
	LosePolice,
	/** Make sure a vehicle tagged Key exists near zone Extra. */
	SpawnVehicle,
	/**
	 * The lines of the dialogue Key are to be heard. Amount 1: the mission waits for their end, told by the event
	 * "dialogue.done" with the dialogue as its subject. Amount 0: over what he does.
	 */
	StartDialogue,
	Checkpoint,
	GiveReward,
	MissionSucceeded,
	MissionFailed
};

struct FCommand
{
	ECommand Kind = ECommand::MissionStarted;
	std::string MissionId;
	/** String key (ShowObjective), zone id (SetWaypoint), vehicle tag, fail reason. */
	std::string Key;
	std::string Extra;
	int Amount = 0;
	/** GiveReward: unique per successful run, "<mission>#<completion count>". */
	std::string RunKey;
};

/** Everything that survives a save. */
struct FSaveData
{
	std::map<std::string, int> Completions;
	std::map<std::string, float> CooldownLeft;
	std::string ActiveMission;
	int CheckpointObjective = 0;
	int Retries = 0;
};

class FRunner
{
public:
	explicit FRunner(const FTables* InTables) : Tables(InTables) {}

	EStatus GetStatus() const { return Status; }
	const std::string& GetActiveId() const { return ActiveId; }
	int GetObjectiveIndex() const { return ObjectiveIndex; }
	int GetRetries() const { return Retries; }
	const std::string& GetFailReason() const { return FailReason; }
	const std::string& GetBoundVehicle() const { return BoundVehicle; }
	int GetCompletions(const std::string& Id) const { const auto It = Completions.find(Id); return It == Completions.end() ? 0 : It->second; }
	bool SaveDirty() const { return bSaveDirty; }
	void ClearSaveDirty() { bSaveDirty = false; }

	std::vector<FCommand> TakeCommands()
	{
		std::vector<FCommand> Out;
		Out.swap(Commands);
		return Out;
	}

	/** Keeps a mission out of the game (not sure enough yet, or what it needs is off): neither offered nor started. */
	void SetHeld(const std::string& Id, bool bHeld)
	{
		if (bHeld) Held.insert(Id);
		else Held.erase(Id);
	}
	bool IsHeld(const std::string& Id) const { return Held.count(Id) > 0; }

	/** Seconds left before the mission or its objective fails by time; negative when nothing counts down. */
	float GetTimeLeft() const
	{
		const FMission* Mission = Status == EStatus::Active ? Tables->Find(ActiveId) : nullptr;
		if (!Mission)
		{
			return -1.f;
		}
		const FObjective& Objective = Mission->Objectives[ObjectiveIndex];
		float Left = -1.f;
		if (Mission->TimeLimit > 0.f && Objective.ClockRuns())
		{
			Left = std::max(0.f, Mission->TimeLimit - Elapsed);
		}
		if (Objective.TimeLimit > 0.f)
		{
			const float Own = std::max(0.f, Objective.TimeLimit - ObjectiveElapsed);
			Left = Left < 0.f ? Own : std::min(Left, Own);
		}
		return Left;
	}

	/** Why a mission cannot start now, empty when it can. */
	std::string CannotStartReason(const std::string& Id) const
	{
		const FMission* Mission = Tables->Find(Id);
		if (!Mission) return "unknown";
		if (IsHeld(Id)) return "held";
		if (Status == EStatus::Active) return "busy";
		if (!Mission->bRepeatable && GetCompletions(Id) > 0) return "done";
		const auto Cool = CooldownLeft.find(Id);
		if (Cool != CooldownLeft.end() && Cool->second > 0.f) return "cooldown";
		for (const std::string& Required : Mission->Requires)
		{
			if (GetCompletions(Required) == 0) return "locked";
		}
		return std::string();
	}

	bool Start(const std::string& Id)
	{
		if (!CannotStartReason(Id).empty())
		{
			return false;
		}
		ActiveId = Id;
		Retries = 0;
		BoundVehicle.clear();
		BeginAttempt(0, true);
		return true;
	}

	/** After Failed: resume per the retry policy. False when the policy forbids it. */
	bool Retry()
	{
		if (Status != EStatus::Failed)
		{
			return false;
		}
		const FMission* Mission = Tables->Find(ActiveId);
		if (!Mission || Mission->Retry == ERetryPolicy::None)
		{
			return false;
		}
		++Retries;
		const int From = Mission->Retry == ERetryPolicy::Checkpoint ? CheckpointObjective : 0;
		BeginAttempt(From, From == 0);
		return true;
	}

	/** Gives up the mission (active or failed). Nothing is paid. */
	void Abort()
	{
		if (Status == EStatus::Active || Status == EStatus::Failed)
		{
			Emit(ECommand::ClearWaypoint, std::string());
			Status = EStatus::Idle;
			ActiveId.clear();
		}
	}

	/** The success screen was dismissed. A failure is resolved with Retry or Abort. */
	void Acknowledge()
	{
		if (Status == EStatus::Succeeded)
		{
			Status = EStatus::Idle;
			ActiveId.clear();
		}
	}

	/** He got out of the vehicle the mission needs, and has to go back to it. */
	bool HasLeftVehicle() const { return Status == EStatus::Active && bLeftVehicle; }
	/** Got out near enough to the hideout (hide_near_m): he goes there on foot, the vehicle is fetched. */
	bool GoesToHideoutOnFoot() const { return Status == EStatus::Active && bOnFootToHideout; }
	/** The zone where a vehicle waits for him, or will on an objective to come; empty once he has it. */
	std::string VehicleZoneAhead() const
	{
		const FMission* Mission = Status == EStatus::Active ? Tables->Find(ActiveId) : nullptr;
		for (size_t Index = static_cast<size_t>(ObjectiveIndex); Mission && Index < Mission->Objectives.size(); ++Index)
		{
			const std::string Spawn = Mission->Objectives[Index].ParamStr("spawn_vehicle");
			if (const size_t At = Spawn.find('@'); At != std::string::npos)
			{
				return Spawn.substr(At + 1);
			}
		}
		return std::string();
	}
	/** The hideout he is on his way to now, empty when there is none. */
	std::string HideoutAhead() const
	{
		const FMission* Mission = Status == EStatus::Active ? Tables->Find(ActiveId) : nullptr;
		if (!Mission)
		{
			return std::string();
		}
		const FObjective& Objective = Mission->Objectives[static_cast<size_t>(ObjectiveIndex)];
		return HidesAlways(Objective) || bWayToHideout ? Objective.ParamStr("hideout") : std::string();
	}

	/** He is heard out: the lines of a talk have begun. */
	bool IsTalking() const { return Status == EStatus::Active && bTalking; }

	void Tick(float Dt, const FContext& Ctx)
	{
		for (auto& Pair : CooldownLeft)
		{
			Pair.second = std::max(0.f, Pair.second - Dt);
		}
		if (Status != EStatus::Active)
		{
			return;
		}
		const FMission* Mission = Tables->Find(ActiveId);
		if (!Mission)
		{
			return;
		}
		const FObjective& Objective = Mission->Objectives[ObjectiveIndex];
		Elapsed += Objective.ClockRuns() ? Dt : 0.f;
		ObjectiveElapsed += Dt;

		if (Mission->TimeLimit > 0.f && Elapsed > Mission->TimeLimit)
		{
			Fail("time");
			return;
		}
		if (Objective.TimeLimit > 0.f && ObjectiveElapsed > Objective.TimeLimit)
		{
			Fail("time");
			return;
		}
		SeeVehicle(Objective, Ctx, Dt);
		if (NeedsVehicle(Objective))
		{
			const float AbandonM = Objective.Param("abandon_m", 0.f);
			const float AbandonS = Objective.Param("abandon_s", 0.f);
			const bool bAway = !Ctx.bInVehicle && AbandonM > 0.f && Ctx.BoundVehicleDistM > AbandonM;
			AwayTime = bAway ? AwayTime + Dt : 0.f;
			if (bAway && AwayTime >= AbandonS)
			{
				Fail("vehicle_abandoned");
				return;
			}
			// Too damaged to be taken: said at once, he would drive it there for nothing.
			if (Ctx.bInVehicle && Ctx.VehicleTag == BoundVehicle && Ctx.VehicleHealth < Objective.Param("min_health", 0.f))
			{
				Fail("vehicle_damaged");
				return;
			}
		}
		if (Hides(Objective, Ctx, Dt))
		{
			Emit(ECommand::LosePolice, Objective.ParamStr("hide_text"), Objective.ParamStr("hide_exit"));
			Say(Objective, bHidNear && !Objective.ParamStr("done_hideout_near").empty() ? "done_hideout_near" : "done_hideout");
			HideTime = 0.f;
			HideNearTime = 0.f;
			if (Objective.Type == EObjectiveType::LoseWanted)
			{
				Advance();
			}
			return;
		}
		ShowWay(Objective, Ctx);
		if (HidesAlways(Objective))
		{
			TellAlone(Objective, Ctx, Dt);
			return;
		}
		if (Objective.Type == EObjectiveType::Talk)
		{
			TickTalk(Objective, Ctx, Dt);
			return;
		}
		if (Satisfied(Objective, Ctx, Dt))
		{
			Say(Objective, bLeftNear ? "done_near" : "done_alone");
			Advance();
		}
	}

	void OnEvent(const FEvent& Event)
	{
		if (Status != EStatus::Active)
		{
			return;
		}
		const FMission* Mission = Tables->Find(ActiveId);
		if (!Mission)
		{
			return;
		}
		const FObjective& Objective = Mission->Objectives[ObjectiveIndex];
		if (Event.Name == "player.arrested" || Event.Name == "player.died" || Event.Name == "vehicle.missing")
		{
			Fail(Event.Name);
			return;
		}
		for (const std::string& Rule : Objective.FailOn)
		{
			const size_t At = Rule.find('@');
			const std::string Name = Rule.substr(0, At);
			if (Name != Event.Name)
			{
				continue;
			}
			if (At != std::string::npos && Rule.substr(At + 1) == "bound" && Event.Subject != BoundVehicle)
			{
				continue;
			}
			Fail(Event.Name);
			return;
		}
		if (Objective.Type == EObjectiveType::WaitEvent && Event.Name == Objective.Target && Event.Value >= Objective.Param("min", 0.f))
		{
			Advance();
		}
		else if (bTalking && Event.Name == "dialogue.done" && Event.Subject == Objective.ParamStr("dialogue"))
		{
			Advance();
		}
	}

	FSaveData Save() const
	{
		FSaveData Data;
		Data.Completions = Completions;
		Data.CooldownLeft = CooldownLeft;
		if (Status == EStatus::Active || Status == EStatus::Failed)
		{
			Data.ActiveMission = ActiveId;
			Data.CheckpointObjective = CheckpointObjective;
			Data.Retries = Retries;
		}
		return Data;
	}

	/** Restores a save. A mission that was running resumes at its checkpoint. Unknown ids are dropped. */
	void Restore(const FSaveData& Data)
	{
		Completions.clear();
		CooldownLeft.clear();
		for (const auto& Pair : Data.Completions)
		{
			if (Tables->Find(Pair.first) && Pair.second > 0)
			{
				Completions[Pair.first] = Pair.second;
			}
		}
		for (const auto& Pair : Data.CooldownLeft)
		{
			if (Tables->Find(Pair.first) && Pair.second > 0.f)
			{
				CooldownLeft[Pair.first] = Pair.second;
			}
		}
		Status = EStatus::Idle;
		ActiveId.clear();
		Commands.clear();
		const FMission* Mission = Tables->Find(Data.ActiveMission);
		if (Mission && !IsHeld(Data.ActiveMission))
		{
			ActiveId = Mission->Id;
			Retries = Data.Retries;
			BoundVehicle.clear();
			const int Checkpoint = (Data.CheckpointObjective >= 0 && Data.CheckpointObjective < static_cast<int>(Mission->Objectives.size())) ? Data.CheckpointObjective : 0;
			BeginAttempt(Checkpoint, false);
		}
	}

private:
	void Emit(ECommand Kind, const std::string& Key, const std::string& Extra = std::string(), int Amount = 0, const std::string& RunKey = std::string())
	{
		FCommand Command;
		Command.Kind = Kind;
		Command.MissionId = ActiveId;
		Command.Key = Key;
		Command.Extra = Extra;
		Command.Amount = Amount;
		Command.RunKey = RunKey;
		Commands.push_back(Command);
	}

	void BeginAttempt(int FromObjective, bool bFirstStart)
	{
		const FMission* Mission = Tables->Find(ActiveId);
		Status = EStatus::Active;
		Elapsed = 0.f;
		AwayTime = 0.f;
		FailReason.clear();
		ObjectiveIndex = FromObjective;
		CheckpointObjective = FromObjective;
		if (bFirstStart)
		{
			Emit(ECommand::MissionStarted, Mission->TitleKey);
		}
		// Start effects run each time the mission restarts from its first objective.
		if (FromObjective == 0)
		{
			for (const auto& Effect : Mission->StartEffects)
			{
				if (Effect.first == "ensure_stars")
				{
					Emit(ECommand::EnsureStars, std::string(), std::string(), std::atoi(Effect.second.c_str()));
				}
				else if (Effect.first == "spawn_vehicle")
				{
					EmitSpawn(Effect.second);
				}
			}
		}
		BeginObjective();
	}

	/** "<tag>@<zone>" */
	void EmitSpawn(const std::string& What)
	{
		const size_t At = What.find('@');
		Emit(ECommand::SpawnVehicle, What.substr(0, At), At == std::string::npos ? std::string() : What.substr(At + 1));
	}

	void Say(const FObjective& Objective, const char* Param)
	{
		const std::string Dialogue = Objective.ParamStr(Param);
		if (!Dialogue.empty())
		{
			Emit(ECommand::StartDialogue, Dialogue);
		}
	}

	void EmitWay(const std::string& Zone)
	{
		Emit(Zone.empty() ? ECommand::ClearWaypoint : ECommand::SetWaypoint, Zone);
	}

	bool NeedsVehicle(const FObjective& Objective) const
	{
		return !BoundVehicle.empty() && (Objective.Type == EObjectiveType::DeliverVehicle || Objective.Type == EObjectiveType::LoseWanted);
	}

	/** Out of the mission's vehicle for a second: he is shown the way back to it, unless he brings it by leaving it there (near_m). */
	void SeeVehicle(const FObjective& Objective, const FContext& Ctx, float Dt)
	{
		bool bOut = NeedsVehicle(Objective) && !(Ctx.bInVehicle && Ctx.VehicleTag == BoundVehicle);
		const float Near = Objective.Param("near_m", 0.f);
		if (const FZone* Zone = bOut && Near > 0.f && !HeldByPolice(Objective, Ctx) ? Tables->FindZone(Objective.Target) : nullptr)
		{
			const float DX = Ctx.X - Zone->X, DY = Ctx.Y - Zone->Y;
			bOut = Ctx.bInVehicle || Ctx.BoundVehicleDistM > Near || DX * DX + DY * DY > Near * Near;
		}
		bOnFootToHideout = bOut && !Ctx.bInVehicle && LeftNearHideout(Objective, Ctx);
		bOut = bOut && !bOnFootToHideout;
		OutTime = bOut ? OutTime + Dt : 0.f;
		bLeftVehicle = OutTime >= 1.f;
	}

	/** The police are after him where the objective wants them gone (max_stars on a delivery or a talk). */
	static bool HeldByPolice(const FObjective& Objective, const FContext& Ctx)
	{
		return (Objective.Type == EObjectiveType::DeliverVehicle || Objective.Type == EObjectiveType::Talk) && Ctx.Stars > static_cast<int>(Objective.Param("max_stars", 5.f));
	}

	/** While the police keep him from the end: what to do about it (wanted_hint) and the way to the hideout; then his way again. */
	void ShowWay(const FObjective& Objective, const FContext& Ctx)
	{
		const bool bHeld = HeldByPolice(Objective, Ctx) && !bTalking;
		if (bHeld == bWayToHideout)
		{
			return;
		}
		bWayToHideout = bHeld;
		const std::string Hint = Objective.ParamStr("wanted_hint");
		const std::string Hideout = Objective.ParamStr("hideout");
		Emit(ECommand::ShowObjective, bHeld && !Hint.empty() ? Hint : Objective.HintKey, std::string(), ObjectiveIndex);
		EmitWay(bHeld && !Hideout.empty() ? Hideout : Objective.WayZone());
	}

	/** The hideout is on his way whatever the police do (hide_always). */
	static bool HidesAlways(const FObjective& Objective)
	{
		return Objective.Type == EObjectiveType::LoseWanted && Objective.Param("hide_always", 0.f) != 0.f;
	}

	/** He shook the police off by himself and has to go to the hideout all the same: told so, and told again when they are back. */
	void TellAlone(const FObjective& Objective, const FContext& Ctx, float Dt)
	{
		HoldTime = Ctx.Stars == 0 ? HoldTime + Dt : 0.f;
		const bool bNow = Ctx.Stars == 0 && (bAlone || HoldTime >= Objective.Param("hold_s", 0.f));
		if (bNow == bAlone)
		{
			return;
		}
		bAlone = bNow;
		const std::string Hint = Objective.ParamStr("alone_hint");
		Emit(ECommand::ShowObjective, bAlone && !Hint.empty() ? Hint : Objective.HintKey, std::string(), ObjectiveIndex);
		if (bAlone && !bToldAlone)
		{
			bToldAlone = true;
			Say(Objective, "done_alone");
		}
	}

	/** He and the vehicle he left are both near enough to the hideout (hide_near_m), which would take him now. */
	bool LeftNearHideout(const FObjective& Objective, const FContext& Ctx) const
	{
		const float Near = Objective.Param("hide_near_m", 0.f);
		const FZone* Zone = Near > 0.f && (Ctx.Stars > 0 || HidesAlways(Objective)) ? Tables->FindZone(Objective.ParamStr("hideout")) : nullptr;
		return Zone && Ctx.BoundVehicleDistM >= 0.f && Ctx.BoundVehicleDistM <= Near && IsWithin(*Zone, Ctx, Near);
	}

	/** The mission's vehicle stopped in the hideout for long enough, with the police after him (or always: hide_always). Being seen there does not count against him.
	 *  With hide_near_m: or held up that near to it for hide_near_s seconds (four times that with no police after him, a red light is no trap), or he comes in on foot. */
	bool Hides(const FObjective& Objective, const FContext& Ctx, float Dt)
	{
		const std::string Hideout = Objective.ParamStr("hideout");
		const bool bIn = !Hideout.empty() && (Ctx.Stars > 0 || HidesAlways(Objective)) && Ctx.bInVehicle && (BoundVehicle.empty() || Ctx.VehicleTag == BoundVehicle)
			&& Ctx.SpeedKmh <= Objective.Param("hide_kmh", 12.f) && InZone(Hideout, Ctx);
		HideTime = bIn ? HideTime + Dt : 0.f;
		if (bIn)
		{
			bHidNear = false;
			HideNearTime = 0.f;
			return HideTime >= Objective.Param("hide_s", 2.f);
		}
		const float Near = Objective.Param("hide_near_m", 0.f);
		const FZone* Zone = Near > 0.f && !BoundVehicle.empty() && (Ctx.Stars > 0 || HidesAlways(Objective)) ? Tables->FindZone(Hideout) : nullptr;
		if (Zone && !Ctx.bInVehicle)
		{
			HideNearTime = 0.f;
			bHidNear = LeftNearHideout(Objective, Ctx) && InZone(Hideout, Ctx);
			return bHidNear;
		}
		const bool bHeldUp = Zone && Ctx.VehicleTag == BoundVehicle && Ctx.SpeedKmh <= 5.f && IsWithin(*Zone, Ctx, Near);
		HideNearTime = bHeldUp ? HideNearTime + Dt : 0.f;
		bHidNear = bHeldUp && HideNearTime >= Objective.Param("hide_near_s", 4.f) * (Ctx.Stars > 0 ? 1.f : 4.f);
		return bHidNear;
	}

	void TickTalk(const FObjective& Objective, const FContext& Ctx, float Dt)
	{
		if (bTalking)
		{
			// Whoever plays the lines says when they are over. Should he never, the mission goes on all the same.
			TalkTime += Dt;
			if (TalkTime > LongestTalk)
			{
				Advance();
			}
		}
		else if (!Ctx.bInVehicle && !HeldByPolice(Objective, Ctx) && InZone(Objective.Target, Ctx))
		{
			bTalking = true;
			TalkTime = 0.f;
			Emit(ECommand::StartDialogue, Objective.ParamStr("dialogue"), std::string(), 1);
		}
	}

	void BeginObjective()
	{
		const FMission* Mission = Tables->Find(ActiveId);
		const FObjective& Objective = Mission->Objectives[ObjectiveIndex];
		ObjectiveElapsed = 0.f;
		HoldTime = 0.f;
		AwayTime = 0.f;
		HideTime = 0.f;
		HideNearTime = 0.f;
		bHidNear = false;
		bOnFootToHideout = false;
		TalkTime = 0.f;
		bTalking = false;
		bWayToHideout = false;
		bAlone = false;
		bToldAlone = false;
		bLeftNear = false;
		bLeftVehicle = false;
		OutTime = 0.f;
		if (Objective.bCheckpoint && ObjectiveIndex > CheckpointObjective)
		{
			CheckpointObjective = ObjectiveIndex;
			Emit(ECommand::Checkpoint, std::string(), std::string(), ObjectiveIndex);
		}
		Emit(ECommand::ShowObjective, Objective.HintKey, std::string(), ObjectiveIndex);
		EmitWay(Objective.WayZone());
		// Unlike the start effects these come with the objective itself, so also when a retry takes it up again.
		if (const std::string Spawn = Objective.ParamStr("spawn_vehicle"); !Spawn.empty())
		{
			EmitSpawn(Spawn);
		}
		if (const int Stars = static_cast<int>(Objective.Param("ensure_stars", 0.f)); Stars > 0)
		{
			Emit(ECommand::EnsureStars, std::string(), std::string(), Stars);
		}
		Say(Objective, "say");
	}

	static bool IsWithin(const FZone& Zone, const FContext& Ctx, float Metres)
	{
		const float DX = Ctx.X - Zone.X, DY = Ctx.Y - Zone.Y;
		return DX * DX + DY * DY <= Metres * Metres;
	}

	bool InZone(const std::string& ZoneId, const FContext& Ctx) const
	{
		const FZone* Zone = Tables->FindZone(ZoneId);
		if (!Zone)
		{
			return false;
		}
		const float DX = Ctx.X - Zone->X, DY = Ctx.Y - Zone->Y;
		return DX * DX + DY * DY <= Zone->RadiusM * Zone->RadiusM;
	}

	/** In the zone at the wheel; or near enough (near_m), stopped in a queue he cannot leave, or gone on by foot. */
	bool Delivered(const FObjective& Objective, const FContext& Ctx, float Dt)
	{
		const FZone* Zone = Tables->FindZone(Objective.Target);
		const float Near = Objective.Param("near_m", 0.f);
		if (!Zone || HeldByPolice(Objective, Ctx) || Ctx.VehicleHealth < Objective.Param("min_health", 0.f))
		{
			HoldTime = 0.f;
			return false;
		}
		if (!Ctx.bInVehicle)
		{
			bLeftNear = Near > 0.f && Ctx.BoundVehicleDistM >= 0.f && Ctx.BoundVehicleDistM <= Near && InZone(Objective.Target, Ctx);
			return bLeftNear;
		}
		if (Ctx.VehicleTag != BoundVehicle)
		{
			HoldTime = 0.f;
			return false;
		}
		if (InZone(Objective.Target, Ctx))
		{
			return true;
		}
		const float DX = Ctx.X - Zone->X, DY = Ctx.Y - Zone->Y;
		const bool bHeldUp = Near > 0.f && DX * DX + DY * DY <= Near * Near && Ctx.SpeedKmh <= 5.f;
		HoldTime = bHeldUp ? HoldTime + Dt : 0.f;
		bLeftNear = bHeldUp && HoldTime >= Objective.Param("near_s", 4.f);
		return bLeftNear;
	}

	bool Satisfied(const FObjective& Objective, const FContext& Ctx, float Dt)
	{
		switch (Objective.Type)
		{
		case EObjectiveType::GoTo:
			if (Objective.Param("in_vehicle", 0.f) != 0.f && !Ctx.bInVehicle) return false;
			if (Objective.Param("on_foot", 0.f) != 0.f && Ctx.bInVehicle) return false;
			return InZone(Objective.Target, Ctx) && Ctx.Stars <= static_cast<int>(Objective.Param("max_stars", 5.f));
		case EObjectiveType::EnterInterior:
			return !Ctx.Interior.empty() && Ctx.Interior == Objective.Target;
		case EObjectiveType::EnterVehicle:
			if (Objective.Target == "any")
			{
				return Ctx.bInVehicle;
			}
			if (Ctx.bInVehicle && Ctx.VehicleTag == Objective.Target)
			{
				BoundVehicle = Objective.Target;
				return true;
			}
			return false;
		case EObjectiveType::DeliverVehicle:
			return Delivered(Objective, Ctx, Dt);
		case EObjectiveType::LoseWanted:
			HoldTime = Ctx.Stars == 0 ? HoldTime + Dt : 0.f;
			return Ctx.Stars == 0 && HoldTime >= Objective.Param("hold_s", 0.f);
		case EObjectiveType::WaitEvent:
		case EObjectiveType::Talk:
		case EObjectiveType::Invalid:
			break;
		}
		return false;
	}

	void Advance()
	{
		const FMission* Mission = Tables->Find(ActiveId);
		++ObjectiveIndex;
		if (ObjectiveIndex < static_cast<int>(Mission->Objectives.size()))
		{
			BeginObjective();
			return;
		}
		ObjectiveIndex = static_cast<int>(Mission->Objectives.size()) - 1;
		const int Count = ++Completions[ActiveId];
		if (Mission->Cooldown > 0.f)
		{
			CooldownLeft[ActiveId] = Mission->Cooldown;
		}
		Status = EStatus::Succeeded;
		bSaveDirty = true;
		Emit(ECommand::ClearWaypoint, std::string());
		if (Mission->RewardMoney > 0)
		{
			Emit(ECommand::GiveReward, std::string(), std::string(), Mission->RewardMoney, ActiveId + "#" + std::to_string(Count));
		}
		Emit(ECommand::MissionSucceeded, Mission->TitleKey, std::string(), Mission->RewardMoney);
	}

	void Fail(const std::string& Reason)
	{
		FailReason = Reason;
		Status = EStatus::Failed;
		Emit(ECommand::ClearWaypoint, std::string());
		Emit(ECommand::MissionFailed, Reason);
	}

	const FTables* Tables = nullptr;
	EStatus Status = EStatus::Idle;
	std::string ActiveId;
	int ObjectiveIndex = 0;
	int CheckpointObjective = 0;
	int Retries = 0;
	float Elapsed = 0.f;
	float ObjectiveElapsed = 0.f;
	float HoldTime = 0.f;
	float AwayTime = 0.f;
	/** Seconds stopped in the hideout, and since the lines of a talk began. */
	float HideTime = 0.f;
	/** Seconds held up near the hideout; the last time he hid, it was from near it; he walks there. */
	float HideNearTime = 0.f;
	bool bHidNear = false;
	bool bOnFootToHideout = false;
	float TalkTime = 0.f;
	static constexpr float LongestTalk = 120.f;
	bool bTalking = false;
	/** The way shown is the one to the hideout, the police being after him. */
	bool bWayToHideout = false;
	/** With hide_always: the police have lost him by themselves; and he has heard about it. */
	bool bAlone = false;
	bool bToldAlone = false;
	/** Delivered from near and not in the zone. */
	bool bLeftNear = false;
	/** Out of the mission's vehicle, and for how long (s). */
	bool bLeftVehicle = false;
	float OutTime = 0.f;
	std::string BoundVehicle;
	std::string FailReason;
	std::map<std::string, int> Completions;
	std::map<std::string, float> CooldownLeft;
	std::set<std::string> Held;
	std::vector<FCommand> Commands;
	bool bSaveDirty = false;
};

/** Plain text form of the save data (one key=value per line, versioned, strict on read). */
inline std::string SerializeSave(const FSaveData& Data)
{
	std::ostringstream Out;
	Out << "v=1\n";
	for (const auto& Pair : Data.Completions) Out << "done=" << Pair.first << ":" << Pair.second << "\n";
	for (const auto& Pair : Data.CooldownLeft) Out << "cool=" << Pair.first << ":" << Pair.second << "\n";
	if (!Data.ActiveMission.empty()) Out << "active=" << Data.ActiveMission << ":" << Data.CheckpointObjective << ":" << Data.Retries << "\n";
	Out << "end\n";
	return Out.str();
}

/** False on any malformed or truncated input; Out is left empty then. */
inline bool DeserializeSave(const std::string& Text, FSaveData& Out)
{
	FSaveData Data;
	std::istringstream Stream(Text);
	std::string Line;
	bool bVersion = false, bEnd = false;
	while (std::getline(Stream, Line))
	{
		if (bEnd) return false;
		if (Line == "v=1") { bVersion = true; continue; }
		if (Line == "end") { bEnd = true; continue; }
		const size_t Eq = Line.find('=');
		if (!bVersion || Eq == std::string::npos) return false;
		const std::string Key = Line.substr(0, Eq);
		const std::vector<std::string> Parts = Split(Line.substr(Eq + 1), ':');
		double A = 0, B = 0;
		if ((Key == "done" || Key == "cool") && Parts.size() == 2 && !Parts[0].empty() && ParseNumber(Parts[1], A) && A >= 0)
		{
			if (Key == "done") Data.Completions[Parts[0]] = static_cast<int>(A);
			else Data.CooldownLeft[Parts[0]] = static_cast<float>(A);
		}
		else if (Key == "active" && Parts.size() == 3 && !Parts[0].empty() && ParseNumber(Parts[1], A) && ParseNumber(Parts[2], B) && A >= 0 && B >= 0)
		{
			Data.ActiveMission = Parts[0];
			Data.CheckpointObjective = static_cast<int>(A);
			Data.Retries = static_cast<int>(B);
		}
		else
		{
			return false;
		}
	}
	if (!bVersion || !bEnd) return false;
	Out = Data;
	return true;
}
} // namespace GTPMission
