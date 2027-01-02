#include "GTPMissionSubsystem.h"

#include "Engine/Engine.h"
#include "GameFramework/Character.h"
#include "EngineUtils.h"
#include "Engine/World.h"
#include "CollisionQueryParams.h"
#include "CollisionShape.h"
#include "GameFramework/PlayerController.h"
#include "GameFramework/Pawn.h"
#include "HAL/FileManager.h"
#include "HAL/IConsoleManager.h"
#include "Kismet/GameplayStatics.h"
#include "Misc/CommandLine.h"
#include "Misc/FileHelper.h"
#include "Misc/Parse.h"
#include "Misc/Paths.h"
#include "GTPCombat.h"
#include "GTPLog.h"
#include "GTPStory.h"
#include "GTPTraffic.h"
#include "GTPVehicle.h"
// Optional neighbours: present once the reference interior branch is merged.
#if __has_include("GTPWallet.h")
#include "GTPWallet.h"
#define GTP_MISSION_HAS_WALLET 1
#endif
#if __has_include("GTPInteriorStreaming.h")
#include "GTPInteriorStreaming.h"
#define GTP_MISSION_HAS_INTERIORS 1
#endif
#include "GTPWanted.h"
#if __has_include("GTPHoldUp.h")
#include "GTPHoldUp.h"
#define GTP_MISSION_HAS_HOLDUP 1
#else
#define GTP_MISSION_HAS_HOLDUP 0
#endif

#ifndef GTP_MISSION_HAS_WALLET
#define GTP_MISSION_HAS_WALLET 0
#endif
#ifndef GTP_MISSION_HAS_INTERIORS
#define GTP_MISSION_HAS_INTERIORS 0
#endif

DEFINE_LOG_CATEGORY(LogGTPMission);

namespace
{
FString ToFString(const std::string& Text)
{
	return FString(UTF8_TO_TCHAR(Text.c_str()));
}
std::string ToStd(const FString& Text)
{
	return std::string(TCHAR_TO_UTF8(*Text));
}
FString DataDir()
{
	return FPaths::Combine(FPaths::ProjectContentDir(), TEXT("Data/Missions"));
}
} // namespace

bool UGTPMissionSubsystem::IsEnabled()
{
	int32 Value = 1;
	FParse::Value(FCommandLine::Get(), TEXT("Missions="), Value);
	return Value != 0;
}

bool UGTPMissionSubsystem::ShouldCreateSubsystem(UObject* Outer) const
{
	const UWorld* World = Cast<UWorld>(Outer);
	return IsEnabled() && World && World->IsGameWorld() && Super::ShouldCreateSubsystem(Outer);
}

TStatId UGTPMissionSubsystem::GetStatId() const
{
	RETURN_QUICK_DECLARE_CYCLE_STAT(UGTPMissionSubsystem, STATGROUP_Tickables);
}

UGTPMissionSubsystem* UGTPMissionSubsystem::Get(const UObject* WorldContext)
{
	const UWorld* World = GEngine ? GEngine->GetWorldFromContextObject(WorldContext, EGetWorldErrorMode::ReturnNull) : nullptr;
	return World ? World->GetSubsystem<UGTPMissionSubsystem>() : nullptr;
}

FString UGTPMissionSubsystem::SavePath()
{
	// Interim file until the SaveGame of ADR-0013 carries FSaveData.
	return FPaths::Combine(FPaths::ProjectSavedDir(), TEXT("SaveGames/GTPMissions.txt"));
}

static void MissionConsole(const TArray<FString>& Args, UWorld* World, int32 Which)
{
	UGTPMissionSubsystem* Missions = UGTPMissionSubsystem::Get(World);
	if (!Missions)
	{
		UE_LOG(LogGTPMission, Warning, TEXT("mission: off (-Missions=0)"));
		return;
	}
	switch (Which)
	{
	case 0:
		if (Args.Num() > 0)
		{
			Missions->StartMission(FName(*Args[0]));
		}
		break;
	case 1:
		Missions->RetryMission();
		break;
	case 2:
		Missions->AbortMission();
		break;
	default:
		if (Args.Num() > 0)
		{
			if (AGTPVehicle* Car = Cast<AGTPVehicle>(UGameplayStatics::GetPlayerPawn(World, 0)))
			{
				UGTPMissionSubsystem::TagVehicle(Car, FName(*Args[0]));
			}
		}
		break;
	}
}

static FAutoConsoleCommandWithWorldAndArgs GTPMissionStartCmd(TEXT("GTPMission.Start"), TEXT("Start a mission by id"), FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& A, UWorld* W) { MissionConsole(A, W, 0); }));
static FAutoConsoleCommandWithWorldAndArgs GTPMissionRetryCmd(TEXT("GTPMission.Retry"), TEXT("Retry the failed mission"), FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& A, UWorld* W) { MissionConsole(A, W, 1); }));
static FAutoConsoleCommandWithWorldAndArgs GTPMissionAbortCmd(TEXT("GTPMission.Abort"), TEXT("Give up the mission"), FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& A, UWorld* W) { MissionConsole(A, W, 2); }));
static FAutoConsoleCommandWithWorldAndArgs GTPMissionTagCmd(TEXT("GTPMission.TagVehicle"), TEXT("Tag the vehicle the player drives"), FConsoleCommandWithWorldAndArgsDelegate::CreateLambda([](const TArray<FString>& A, UWorld* W) { MissionConsole(A, W, 3); }));

bool UGTPMissionSubsystem::LoadTables()
{
	FString Missions, Objectives, Zones;
	const FString Dir = DataDir();
	if (!FFileHelper::LoadFileToString(Missions, *FPaths::Combine(Dir, TEXT("missions.csv"))) || !FFileHelper::LoadFileToString(Objectives, *FPaths::Combine(Dir, TEXT("objectives.csv"))) || !FFileHelper::LoadFileToString(Zones, *FPaths::Combine(Dir, TEXT("zones.csv"))))
	{
		GTP_TRACE(LogGTPMission, TEXT("mission: tables not found in %s, missions off"), *Dir);
		return false;
	}
	GTPMission::LoadTables(ToStd(Missions), ToStd(Objectives), ToStd(Zones), Tables);
	for (const std::string& Error : Tables.Errors)
	{
		UE_LOG(LogGTPMission, Error, TEXT("mission: table error: %s"), *ToFString(Error));
	}
	return Tables.Errors.empty();
}

void UGTPMissionSubsystem::Initialize(FSubsystemCollectionBase& Collection)
{
	Super::Initialize(Collection);
	bAutoStart = FParse::Param(FCommandLine::Get(), TEXT("MissionAutoStart"));
	FString Scripted;
	if (FParse::Value(FCommandLine::Get(), TEXT("MissionStart="), Scripted))
	{
		ScriptedMission = FName(*Scripted);
		FParse::Value(FCommandLine::Get(), TEXT("MissionStartDelay="), ScriptedDelay);
	}
	bTablesOk = LoadTables();
	if (!bTablesOk)
	{
		return;
	}
	for (const GTPMission::FMission& Mission : Tables.Missions)
	{
		for (const GTPMission::FObjective& Objective : Mission.Objectives)
		{
			if (Objective.Type == GTPMission::EObjectiveType::EnterVehicle)
			{
				VehicleTags.insert(Objective.Target);
			}
		}
	}
	Runner = MakeUnique<GTPMission::FRunner>(&Tables);
	// What the game does not offer: the ones not sure enough yet, and those that need an interior or a till that is off.
	const bool bAll = FParse::Param(FCommandLine::Get(), TEXT("MissionsAll"));
#if GTP_MISSION_HAS_INTERIORS && GTP_MISSION_HAS_HOLDUP
	int32 Interiors = 0;
	FParse::Value(FCommandLine::Get(), TEXT("Interiors="), Interiors);
	const bool bShops = Interiors != 0 && UGTPHoldUpSubsystem::IsEnabled();
#else
	const bool bShops = false;
#endif
	FString Left;
	for (const GTPMission::FMission& Mission : Tables.Missions)
	{
		bool bHeld = !bAll && HeldBack.Contains(ToFString(Mission.Id));
		for (const GTPMission::FObjective& Objective : Mission.Objectives)
		{
			bHeld |= Objective.Type == GTPMission::EObjectiveType::EnterInterior && !bShops;
		}
		bHeld |= Mission.Kind == "story" && !UGTPStorySubsystem::IsEnabled();
		Runner->SetHeld(Mission.Id, bHeld);
		Left += bHeld ? TEXT(" ") + ToFString(Mission.Id) : FString();
	}
	LoadSave();
	WreckHandle = AGTPVehicle::OnVehicleWrecked().AddUObject(this, &UGTPMissionSubsystem::HandleVehicleLost);
	GTP_TRACE(LogGTPMission, TEXT("mission: %d missions, %d zones, %d offered (left out:%s)"), static_cast<int32>(Tables.Missions.size()), static_cast<int32>(Tables.Zones.size()),
		GetPlayableMissions().Num(), Left.IsEmpty() ? TEXT(" none") : *Left);
}

void UGTPMissionSubsystem::Deinitialize()
{
	if (WreckHandle.IsValid())
	{
		AGTPVehicle::OnVehicleWrecked().Remove(WreckHandle);
	}
	if (UGTPWantedComponent* Wanted = UGTPWantedComponent::Find(this))
	{
		Wanted->OnArrested.RemoveAll(this);
	}
	if (UGTPCombatSubsystem* Combat = GetWorld() ? GetWorld()->GetSubsystem<UGTPCombatSubsystem>() : nullptr)
	{
		Combat->OnPlayerDied.RemoveAll(this);
	}
	if (Runner && Runner->SaveDirty())
	{
		WriteSave();
	}
	Runner.Reset();
	Super::Deinitialize();
}

void UGTPMissionSubsystem::LoadSave()
{
	FString Text;
	if (!FFileHelper::LoadFileToString(Text, *SavePath()))
	{
		return;
	}
	GTPMission::FSaveData Data;
	if (GTPMission::DeserializeSave(ToStd(Text), Data))
	{
		// A mission of the story is a few minutes long and needs its car and its people where the player is: with a new game
		// it is taken up from whoever gives it, not in the middle of a chase that is no more.
		if (const GTPMission::FMission* Left = Tables.Find(Data.ActiveMission); Left && Left->Kind == "story")
		{
			GTP_TRACE(LogGTPMission, TEXT("mission: %s was left unfinished, offered again from its start"), *ToFString(Data.ActiveMission));
			Data.ActiveMission.clear();
		}
		Runner->Restore(Data);
		Execute(Runner->TakeCommands());
	}
	else
	{
		UE_LOG(LogGTPMission, Warning, TEXT("mission: save file unreadable, starting clean"));
	}
}

void UGTPMissionSubsystem::WriteSave()
{
	const FString Path = SavePath();
	const FString Temp = Path + TEXT(".tmp");
	const FString Text = ToFString(GTPMission::SerializeSave(Runner->Save()));
	// Write beside, then move over: a crash never leaves half a file.
	if (FFileHelper::SaveStringToFile(Text, *Temp))
	{
		IFileManager::Get().Move(*Path, *Temp, true, true);
		Runner->ClearSaveDirty();
	}
}

bool UGTPMissionSubsystem::StartMission(FName MissionId)
{
	if (!Runner)
	{
		return false;
	}
	const std::string Id = ToStd(MissionId.ToString());
	const std::string Why = Runner->CannotStartReason(Id);
	if (!Why.empty())
	{
		UE_LOG(LogGTPMission, Log, TEXT("mission: cannot start %s: %s"), *MissionId.ToString(), *ToFString(Why));
		return false;
	}
	ClearResult();
	BoundTag = NAME_None;
	BoundVehicle.Reset();
	LetMissionCarGo();
	MissionBegan = GetWorld()->GetTimeSeconds();
	const bool bOk = Runner->Start(Id);
	Execute(Runner->TakeCommands());
	return bOk;
}

bool UGTPMissionSubsystem::RetryMission()
{
	if (!Runner)
	{
		return false;
	}
	ClearResult();
	MissionBegan = GetWorld()->GetTimeSeconds();
	const bool bOk = Runner->Retry();
	Execute(Runner->TakeCommands());
	return bOk;
}

void UGTPMissionSubsystem::LosePolice()
{
	if (UGTPWantedComponent* Wanted = UGTPWantedComponent::Find(this))
	{
		GTP_TRACE(LogGTPMission, TEXT("mission: hidden, the police lose him at %d star(s), %s"), Wanted->GetStars(), Wanted->IsSeenNow() ? TEXT("seen") : TEXT("not seen"));
		Wanted->ClearWanted();
	}
}

void UGTPMissionSubsystem::FallCurtain(FName TextKey, const FString& ExitZone)
{
	CurtainExit = ExitZone;
	const APlayerController* PC = UGameplayStatics::GetPlayerController(this, 0);
	CurtainText = TextKey;
	CurtainCar = PC ? Cast<AGTPVehicle>(PC->GetPawn()) : nullptr;
	Curtain.Fall();
	if (AGTPVehicle* Car = CurtainCar.Get())
	{
		Car->DisableInput(nullptr);
		Car->SetScriptedDriveInput(0.f, 0.f, 0.f, true);
	}
}

void UGTPMissionSubsystem::TendCurtain(float DeltaTime)
{
	if (!Curtain.IsOn())
	{
		return;
	}
	if (Curtain.Tick(DeltaTime))
	{
		LosePolice();
		if (TActorIterator<AGTPPoliceDirector> Police(GetWorld()); Police)
		{
			Police->SendAllAway();
		}
		FetchCar();
		if (AGTPVehicle* Car = CurtainCar.Get(); Car && !CurtainExit.IsEmpty())
		{
			BringOut(*Car, CurtainExit);
		}
	}
	if (!Curtain.IsOn())
	{
		LiftCurtain();
	}
	else if (AGTPVehicle* Car = CurtainCar.Get(); Car && Car->GetDriver())
	{
		Car->SetScriptedDriveInput(0.f, 0.f, 0.f, true);
	}
}

void UGTPMissionSubsystem::FetchCar()
{
	AGTPVehicle* Car = BoundVehicle.Get();
	APlayerController* PC = UGameplayStatics::GetPlayerController(this, 0);
	ACharacter* OnFoot = PC ? Cast<ACharacter>(PC->GetPawn()) : nullptr;
	if (CurtainCar.IsValid() || !OnFoot || !HasActiveMission())
	{
		return;
	}
	if (!Car || !Car->PutAtWheel(OnFoot, PC))
	{
		GTP_TRACE(LogGTPMission, TEXT("mission: the car is NOT fetched, %s cannot be taken"), *GetNameSafe(Car));
		return;
	}
	CurtainCar = Car;
	Car->DisableInput(nullptr);
	Car->SetScriptedDriveInput(0.f, 0.f, 0.f, true);
	GTP_TRACE(LogGTPMission, TEXT("mission: he came in on foot, the car is fetched at %s"), *Car->GetActorLocation().ToCompactString());
}

void UGTPMissionSubsystem::KeepWayClear()
{
	TActorIterator<AGTPTrafficNetwork> Network(GetWorld());
	if (!Network)
	{
		return;
	}
	// Nothing parked where the car he is to take pulls out: one 8 m ahead of it was hit a second after the start, 4 times in 15.
	const GTPMission::FZone* Waits = Tables.FindZone(Runner->VehicleZoneAhead());
	const FVector WaitsAt = !Waits ? FVector::ZeroVector : MissionCar.IsValid() ? MissionCar->GetActorLocation() : ToCm(Waits->X, Waits->Y);
	Network->KeepParkedOff(WaitsAt, !Waits ? 0.f : MissionCar.IsValid() ? 3000.f : 3000.f + Waits->RadiusM * 100.f);
	GTPMission::FObjective Objective;
	const bool bObjective = GetObjective(Objective);
	// Before he has the car: from where it waits for him, so that the streets have emptied out of his sight by then.
	const std::string Later = bObjective ? Objective.ParamStr("clear_to") : std::string();
	const GTPMission::FZone* Hideout = bObjective ? Tables.FindZone(Later.empty() ? Runner->HideoutAhead() : Later) : nullptr;
	if (!Hideout)
	{
		WayFromLane = INDEX_NONE;
		Network->KeepClearBefore(FVector::ZeroVector, 0.f);
		return;
	}
	const AGTPVehicle* From = Later.empty() ? BoundVehicle.Get() : MissionCar.Get();
	int32 Lane = INDEX_NONE;
	int32 Point = 0;
	if (From && Network->FindNearestLane(From->GetActorLocation(), static_cast<float>(From->GetActorRotation().Yaw), 1200.f, Lane, Point))
	{
		WayFromLane = Lane;
	}
	Network->KeepClearBefore(ToCm(Hideout->X, Hideout->Y), Objective.Param("clear_m", 0.f), WayFromLane);
}

void UGTPMissionSubsystem::BringOut(AGTPVehicle& Car, const FString& ZoneId)
{
	const GTPMission::FZone* Zone = Tables.FindZone(ToStd(ZoneId));
	APlayerController* PC = UGameplayStatics::GetPlayerController(this, 0);
	TActorIterator<AGTPTrafficNetwork> Network(GetWorld());
	FVector Ground;
	float Yaw = 0.f;
	if (!Zone || !Network || !PC || PC->GetPawn() != &Car || Car.IsWrecked() || !Network->FindRoomOnLane(Car, ToCm(Zone->X, Zone->Y), Zone->RadiusM * 100.f, Ground, Yaw))
	{
		GTP_TRACE(LogGTPMission, TEXT("mission: NO WAY OUT at %s, the car stays where it is"), *ZoneId);
		return;
	}
	const FVector From = Car.GetActorLocation();
	Car.PlaceAt(Ground, Yaw);
	MovedCar = &Car;
	MovedTo = Ground;
	PC->SetControlRotation(FRotator(-10.0, Yaw, 0.0));
	GTP_TRACE(LogGTPMission, TEXT("mission: the car comes out at %s, %s heading %.0f, %.0f m from where it went in"), *ZoneId, *Ground.ToCompactString(), Yaw, FVector::Dist2D(From, Ground) / 100.0);
}

void UGTPMissionSubsystem::TendMovedCar()
{
	AGTPVehicle* Car = MovedCar.Get();
	if (!Car)
	{
		return;
	}
	if (TActorIterator<AGTPTrafficNetwork> Network(GetWorld()); Network)
	{
		Network->SendFarCarsAway(MovedTo);
	}
	if (!Car->StepLaunchHold())
	{
		MovedCar.Reset();
	}
}

void UGTPMissionSubsystem::LiftCurtain()
{
	Curtain.Stop();
	if (AGTPVehicle* Car = CurtainCar.Get())
	{
		// Whoever is at its wheel by now: its pedals answer again.
		Car->EnableInput(nullptr);
		Car->SetScriptedDriveInput(0.f, 0.f, 0.f, false);
	}
	CurtainCar.Reset();
}

void UGTPMissionSubsystem::AbortMission()
{
	if (Runner)
	{
		ClearResult();
		if (HasActiveMission())
		{
			GTP_TRACE(LogGTPMission, TEXT("mission: given up %s"), *ToFString(Runner->GetActiveId()));
		}
		LetMissionCarGo();
		if (UGTPStorySubsystem* Story = UGTPStorySubsystem::Get(this))
		{
			Story->StopTalking();
		}
		LiftCurtain();
		UnheardDialogues.Reset();
		Runner->Abort();
		Execute(Runner->TakeCommands());
		CurrentHint = NAME_None;
		WriteSave();
	}
}

void UGTPMissionSubsystem::TagVehicle(AGTPVehicle* Vehicle, FName Tag)
{
	if (Vehicle)
	{
		Vehicle->Tags.AddUnique(Tag);
		UE_LOG(LogGTPMission, Log, TEXT("mission: vehicle tagged %s"), *Tag.ToString());
	}
}

void UGTPMissionSubsystem::ReportEvent(FName Name, FName Subject, float Value)
{
	if (Runner)
	{
		GTPMission::FEvent Event;
		Event.Name = ToStd(Name.ToString());
		Event.Subject = ToStd(Subject.ToString());
		Event.Value = Value;
		Runner->OnEvent(Event);
		Execute(Runner->TakeCommands());
	}
}

bool UGTPMissionSubsystem::GetWaypoint(FVector& OutLocationCm, float& OutRadiusCm) const
{
	const GTPMission::FZone* Zone = WaypointZone.IsEmpty() ? nullptr : Tables.FindZone(ToStd(WaypointZone));
	if (!Zone)
	{
		return false;
	}
	GTPMission::FObjective Objective;
	if (MissionCar.IsValid() && GetObjective(Objective) && Objective.Type == GTPMission::EObjectiveType::EnterVehicle)
	{
		OutLocationCm = MissionCar->GetActorLocation();
		OutRadiusCm = 300.f;
		return true;
	}
	if (Runner && Runner->HasLeftVehicle() && BoundVehicle.IsValid())
	{
		OutLocationCm = BoundVehicle->GetActorLocation();
		OutRadiusCm = 300.f;
		return true;
	}
	OutLocationCm = ToCm(Zone->X, Zone->Y);
	OutRadiusCm = Zone->RadiusM * 100.f;
	return true;
}

FName UGTPMissionSubsystem::GetCurrentHintKey() const
{
	GTPMission::FObjective Objective;
	if (Runner && Runner->GoesToHideoutOnFoot() && GetObjective(Objective))
	{
		if (const std::string Run = Objective.ParamStr("afoot_near_hint"); !Run.empty())
		{
			return FName(*ToFString(Run));
		}
	}
	if (Runner && Runner->HasLeftVehicle() && GetObjective(Objective))
	{
		if (const std::string Back = Objective.ParamStr("afoot_hint"); !Back.empty())
		{
			return FName(*ToFString(Back));
		}
	}
	return CurrentHint;
}

int32 UGTPMissionSubsystem::GetTimesDone(FName MissionId) const
{
	return Runner ? Runner->GetCompletions(ToStd(MissionId.ToString())) : 0;
}

bool UGTPMissionSubsystem::GetObjective(GTPMission::FObjective& Out) const
{
	const GTPMission::FMission* Mission = HasActiveMission() ? Tables.Find(Runner->GetActiveId()) : nullptr;
	if (!Mission)
	{
		return false;
	}
	Out = Mission->Objectives[Runner->GetObjectiveIndex()];
	return true;
}

bool UGTPMissionSubsystem::IsOffered(FName MissionId) const
{
	const std::string Id = ToStd(MissionId.ToString());
	return Runner && Tables.Find(Id) && !Runner->IsHeld(Id);
}

bool UGTPMissionSubsystem::RetriesAtCheckpoint() const
{
	const GTPMission::FMission* Mission = Runner ? Tables.Find(Runner->GetActiveId()) : nullptr;
	return Mission && Mission->Retry == GTPMission::ERetryPolicy::Checkpoint && Runner->Save().CheckpointObjective > 0;
}

TSubclassOf<AGTPVehicle> UGTPMissionSubsystem::CarClassFor(FName Tag) const
{
	for (const FString& Row : MissionCarClasses)
	{
		FString Name, Path;
		if (Row.Split(TEXT(":"), &Name, &Path) && FName(*Name) == Tag)
		{
			UClass* Class = FSoftClassPath(Path).TryLoadClass<AGTPVehicle>();
			if (!Class)
			{
				GTP_TRACE(LogGTPMission, TEXT("mission: car class %s does not load, any car will do for %s"), *Path, *Tag.ToString());
			}
			return Class;
		}
	}
	return nullptr;
}

TArray<FName> UGTPMissionSubsystem::GetPlayableMissions() const
{
	TArray<FName> Out;
	for (const GTPMission::FMission& Mission : Tables.Missions)
	{
		if (Runner && !Runner->IsHeld(Mission.Id))
		{
			Out.Add(FName(*ToFString(Mission.Id)));
		}
	}
	return Out;
}

TArray<UGTPMissionSubsystem::FStartMarker> UGTPMissionSubsystem::GetStartMarkers() const
{
	TArray<FStartMarker> Markers;
	if (!Runner)
	{
		return Markers;
	}
	for (const GTPMission::FMission& Mission : Tables.Missions)
	{
		const GTPMission::FZone* Zone = Tables.FindZone(Mission.StartZone);
		if (!Zone || Runner->IsHeld(Mission.Id))
		{
			continue;
		}
		FStartMarker Marker;
		Marker.MissionId = FName(*ToFString(Mission.Id));
		Marker.TitleKey = FName(*ToFString(Mission.TitleKey));
		Marker.BriefKey = FName(*ToFString(Mission.BriefKey));
		Marker.LocationCm = ToCm(Zone->X, Zone->Y);
		Marker.RadiusCm = Zone->RadiusM * 100.f;
		Marker.bAvailable = Runner->CannotStartReason(Mission.Id).empty();
		Marker.bStory = Mission.Kind == "story";
		Markers.Add(Marker);
	}
	return Markers;
}

GTPMission::FContext UGTPMissionSubsystem::BuildContext()
{
	GTPMission::FContext Ctx;
	const APawn* Pawn = UGameplayStatics::GetPlayerPawn(this, 0);
	if (!Pawn)
	{
		return Ctx;
	}
	const FVector Location = Pawn->GetActorLocation();
	Ctx.X = Location.X / 100.f;
	Ctx.Y = -Location.Y / 100.f;
	Ctx.SpeedKmh = static_cast<float>(Pawn->GetVelocity().Size()) * 0.036f;
#if GTP_MISSION_HAS_INTERIORS
	if (const UGTPInteriorStreaming* Interiors = GetWorld()->GetSubsystem<UGTPInteriorStreaming>())
	{
		Ctx.Interior = ToStd(Interiors->GetPlayerInteriorId());
	}
#endif
	if (const UGTPWantedComponent* Wanted = UGTPWantedComponent::Find(this))
	{
		// Behind the curtain they have lost him already.
		Ctx.Stars = Curtain.IsOn() ? 0 : Wanted->GetStars();
	}
	if (const AGTPVehicle* Car = Cast<AGTPVehicle>(Pawn))
	{
		Ctx.bInVehicle = true;
		Ctx.VehicleHealth = Car->GetHealthRatio();
		for (const FName& Tag : Car->Tags)
		{
			if (VehicleTags.count(ToStd(Tag.ToString())))
			{
				Ctx.VehicleTag = ToStd(Tag.ToString());
				BoundVehicle = const_cast<AGTPVehicle*>(Car);
				BoundTag = Tag;
				break;
			}
		}
	}
	if (BoundVehicle.IsValid())
	{
		Ctx.BoundVehicleDistM = FVector::Dist(Location, BoundVehicle->GetActorLocation()) / 100.f;
	}
	return Ctx;
}

void UGTPMissionSubsystem::BindWorldEvents()
{
	// Both owners are created after this subsystem, so the binding waits for the first ticks.
	if (!bWantedBound)
	{
		if (UGTPWantedComponent* Wanted = UGTPWantedComponent::Find(this))
		{
			Wanted->OnArrested.AddUObject(this, &UGTPMissionSubsystem::HandleArrested);
			bWantedBound = true;
		}
	}
	if (!bCombatBound)
	{
		if (UGTPCombatSubsystem* Combat = GetWorld()->GetSubsystem<UGTPCombatSubsystem>())
		{
			Combat->OnPlayerDied.AddUObject(this, &UGTPMissionSubsystem::HandlePlayerDied);
			bCombatBound = true;
		}
	}
}

void UGTPMissionSubsystem::HandleArrested()
{
	ReportEvent(TEXT("player.arrested"));
}

void UGTPMissionSubsystem::HandlePlayerDied(const FVector& Where)
{
	(void)Where;
	ReportEvent(TEXT("player.died"));
}

void UGTPMissionSubsystem::HandleVehicleLost(AGTPVehicle* Vehicle, EGTPVehicleLoss Loss)
{
	(void)Loss;
	if (Vehicle && !BoundTag.IsNone() && Vehicle->Tags.Contains(BoundTag) && Runner && Runner->GetStatus() == GTPMission::EStatus::Active)
	{
		ReportEvent(TEXT("vehicle.destroyed"), BoundTag);
	}
}

void UGTPMissionSubsystem::Tick(float DeltaTime)
{
	Super::Tick(DeltaTime);
	if (!Runner)
	{
		return;
	}
	BindWorldEvents();
	RunTime += DeltaTime;
	if (!ScriptedMission.IsNone() && RunTime >= ScriptedDelay)
	{
		const FName Id = ScriptedMission;
		ScriptedMission = NAME_None;
		StartMission(Id);
	}
	TendTimer += DeltaTime;
	if (TendTimer >= 1.f)
	{
		TendTimer = 0.f;
		TendCars();
		KeepWayClear();
	}
	if (HasResult())
	{
		ResultSeconds += DeltaTime;
		if (ResultSeconds > (bResultSuccess ? SuccessCardSeconds : FailureCardSeconds))
		{
			// No key answered: the card goes by itself, nobody has to find out how to close it.
			AbortMission();
		}
	}
	for (const FName& Dialogue : TArray<FName>(MoveTemp(UnheardDialogues)))
	{
		ReportEvent(TEXT("dialogue.done"), Dialogue);
	}
	TendCurtain(DeltaTime);
	TendMovedCar();
	const GTPMission::FContext Ctx = BuildContext();
	Runner->Tick(DeltaTime, Ctx);
	Execute(Runner->TakeCommands());

	if (Runner->GetStatus() != GTPMission::EStatus::Active)
	{
		// Offer the mission whose start zone the player stands in (once per entry).
		FName Offer = NAME_None;
		for (const GTPMission::FMission& Mission : Tables.Missions)
		{
			const GTPMission::FZone* Zone = Tables.FindZone(Mission.StartZone);
			if (Zone && Runner->GetStatus() != GTPMission::EStatus::Failed && Runner->CannotStartReason(Mission.Id).empty())
			{
				const float DX = Ctx.X - Zone->X, DY = Ctx.Y - Zone->Y;
				if (DX * DX + DY * DY <= Zone->RadiusM * Zone->RadiusM)
				{
					Offer = FName(*ToFString(Mission.Id));
					break;
				}
			}
		}
		if (Offer != OfferedMission)
		{
			OfferedMission = Offer;
			if (!Offer.IsNone())
			{
				OnStartAvailable.Broadcast(Offer);
				if (bAutoStart)
				{
					StartMission(Offer);
				}
			}
		}
	}
	else
	{
		OfferedMission = NAME_None;
	}

	LogTimer += DeltaTime;
	if (Runner->GetStatus() == GTPMission::EStatus::Active && LogTimer >= 5.f)
	{
		LogTimer = 0.f;
		UE_LOG(LogGTPMission, Log, TEXT("mission: %s objective %d stars %d"), *ToFString(Runner->GetActiveId()), Runner->GetObjectiveIndex(), Ctx.Stars);
	}
	if (Runner->SaveDirty())
	{
		WriteSave();
	}
}

void UGTPMissionSubsystem::BringToKerb(AGTPVehicle& Car) const
{
	UGTPStorySubsystem* Story = UGTPStorySubsystem::Get(this);
	if (!Story)
	{
		return;
	}
	float Front = 0.f, Back = 0.f, HalfWidth = 0.f;
	AGTPTrafficNetwork::GetParkedBody(Car.GetClass(), Front, Back, HalfWidth);
	const GTPKerbSide::FPavement Pavement = Story->PavementBeside(Car);
	const float Shift = GTPKerbSide::ToKerb(Pavement, HalfWidth, 25.f, 200.f);
	const FVector From = Car.GetActorLocation();
	const FVector To = From + FVector(Pavement.Away.X, Pavement.Away.Y, 0.f) * Shift;
	bool bFree = Shift > 10.f;
	if (bFree)
	{
		// What stands there, over the height of a kerb: a post, a tree, another car.
		FCollisionObjectQueryParams Solid;
		Solid.AddObjectTypesToQuery(ECC_WorldStatic);
		Solid.AddObjectTypesToQuery(ECC_WorldDynamic);
		Solid.AddObjectTypesToQuery(ECC_Vehicle);
		Solid.AddObjectTypesToQuery(ECC_PhysicsBody);
		const FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPMissionKerb), false, &Car);
		const FVector Middle = To + Car.GetActorForwardVector() * (0.5 * (Front - Back));
		const FVector Half(0.5f * (Front + Back) + 20.f, HalfWidth + 5.f, 50.f);
		bFree = !GetWorld()->OverlapAnyTestByObjectType(FVector(Middle.X, Middle.Y, From.Z + 90.0), Car.GetActorQuat(), Solid, FCollisionShape::MakeBox(Half), Params);
		if (bFree)
		{
			Car.SetActorLocation(To, false, nullptr, ETeleportType::TeleportPhysics);
		}
	}
	GTP_TRACE(LogGTPMission, TEXT("mission: the car %s, pavement %s, middle %.1f m from it, %.2f m to go to the kerb"), bFree ? TEXT("goes against the kerb") : TEXT("stays where it is"),
		Pavement.bFound ? TEXT("found") : TEXT("NOT FOUND"), Pavement.DistanceCm / 100.f, Shift / 100.f);
}

void UGTPMissionSubsystem::SpawnMissionVehicle(FName Tag, const FString& ZoneId)
{
	const GTPMission::FZone* Zone = Tables.FindZone(ToStd(ZoneId));
	const APawn* Player = UGameplayStatics::GetPlayerPawn(this, 0);
	const AGTPVehicle* Driven = Cast<AGTPVehicle>(Player);
	// Only a mission that names its car depends on it; the others take any car.
	const bool bNeeded = VehicleTags.count(ToStd(Tag.ToString())) > 0;
	if (!bNeeded && Driven)
	{
		return;
	}
	// The car of the last try serves again when he is in it, or when it still stands where it was put.
	if (AGTPVehicle* Kept = MissionCar.Get())
	{
		if (MissionCarTag == Tag && !Kept->IsWrecked()
			&& (Kept == Driven || FVector::Dist2D(Kept->GetActorLocation(), MissionCarSpot) < 500.0 || (Zone && FVector::Dist2D(Kept->GetActorLocation(), ToCm(Zone->X, Zone->Y)) < Zone->RadiusM * 100.f + 500.f)))
		{
			return;
		}
		LetMissionCarGo();
	}
	AGTPVehicle* Car = nullptr;
	const TSubclassOf<AGTPVehicle> Class = CarClassFor(Tag);
	TActorIterator<AGTPTrafficNetwork> Network(GetWorld());
	if (Zone && Network)
	{
		// Further away rather than none: the mark on the map follows the car. One of the story, which has its own class, is
		// looked for further still before a spot in the way of traffic is taken.
		const int32 Widest = Class ? 4 : 3;
		for (int32 Wider = 1; Wider <= Widest && !Car; ++Wider)
		{
			Car = Network->SpawnParkedVehicle(Tag, ToCm(Zone->X, Zone->Y), Zone->RadiusM * 100.f * static_cast<float>(Wider), Class, Wider < Widest, Class != nullptr);
		}
		if (Car && Class)
		{
			BringToKerb(*Car);
		}
	}
	MissionCar = Car;
	MissionCarTag = Tag;
	MissionCarSpot = Car ? Car->GetActorLocation() : FVector::ZeroVector;
	GTP_TRACE(LogGTPMission, TEXT("mission: car %s near %s: %s"), *Tag.ToString(), *ZoneId, Car ? *Car->GetActorLocation().ToCompactString() : TEXT("NO FREE SPOT"));
}

void UGTPMissionSubsystem::LetMissionCarGo()
{
	if (AGTPVehicle* Car = MissionCar.Get())
	{
		Car->Tags.Remove(MissionCarTag);
		LeftCars.AddUnique(Car);
	}
	MissionCar.Reset();
	MissionCarTag = NAME_None;
	BoundVehicle.Reset();
	BoundTag = NAME_None;
}

void UGTPMissionSubsystem::TendCars()
{
	const APawn* Player = UGameplayStatics::GetPlayerPawn(this, 0);
	for (int32 Index = LeftCars.Num() - 1; Player && Index >= 0; --Index)
	{
		AGTPVehicle* Car = LeftCars[Index].Get();
		if (!Car || (!Car->GetDriver() && Car != Player && FVector::Dist2D(Car->GetActorLocation(), Player->GetActorLocation()) > LeftCarDistance))
		{
			LeftCars.RemoveAt(Index);
			if (Car)
			{
				Car->Destroy();
			}
		}
	}
	// The car he has to take was wrecked or taken away before he got there: over, he would look for it until the time is up.
	GTPMission::FObjective Objective;
	if (GetObjective(Objective) && Objective.Type == GTPMission::EObjectiveType::EnterVehicle && Objective.Target != "any"
		&& (!MissionCar.IsValid() || MissionCar->IsWrecked()))
	{
		ReportEvent(TEXT("vehicle.missing"), FName(*ToFString(Objective.Target)));
	}
	// The one he has to bring back is gone, not wrecked (somebody tidied it away): without this he would look for it for ever.
	else if (HasActiveMission() && !Runner->GetBoundVehicle().empty() && FName(*ToFString(Runner->GetBoundVehicle())) == BoundTag && !BoundVehicle.IsValid()
		&& (Objective.Type == GTPMission::EObjectiveType::DeliverVehicle || Objective.Type == GTPMission::EObjectiveType::LoseWanted))
	{
		ReportEvent(TEXT("vehicle.destroyed"), BoundTag);
	}
}

void UGTPMissionSubsystem::Execute(const std::vector<GTPMission::FCommand>& Commands)
{
	using GTPMission::ECommand;
	for (const GTPMission::FCommand& Command : Commands)
	{
		const FName MissionId(*ToFString(Command.MissionId));
		switch (Command.Kind)
		{
		case ECommand::MissionStarted:
			GTP_TRACE(LogGTPMission, TEXT("mission: started %s"), *MissionId.ToString());
			break;
		case ECommand::ShowObjective:
			CurrentHint = FName(*ToFString(Command.Key));
			OnObjective.Broadcast(MissionId, CurrentHint);
			GTP_TRACE(LogGTPMission, TEXT("mission: %s objective %d (%s)"), *MissionId.ToString(), Command.Amount, *CurrentHint.ToString());
			break;
		case ECommand::SetWaypoint:
			WaypointZone = ToFString(Command.Key);
			break;
		case ECommand::ClearWaypoint:
			WaypointZone.Reset();
			break;
		case ECommand::EnsureStars:
			// Raises the level, never lowers it, no crime attached.
			if (UGTPWantedComponent* Wanted = UGTPWantedComponent::Find(this))
			{
				Wanted->EnsureMinStars(Command.Amount);
			}
			break;
		case ECommand::LosePolice:
			if (Command.Key.empty())
			{
				LosePolice();
			}
			else
			{
				FallCurtain(FName(*ToFString(Command.Key)), ToFString(Command.Extra));
			}
			break;
		case ECommand::StartDialogue:
		{
			const FName Dialogue(*ToFString(Command.Key));
			UGTPStorySubsystem* Story = UGTPStorySubsystem::Get(this);
			if (!(Story && Story->Play(Dialogue, Command.Amount != 0)) && Command.Amount != 0)
			{
				UnheardDialogues.Add(Dialogue);
			}
			break;
		}
		case ECommand::SpawnVehicle:
			SpawnMissionVehicle(FName(*ToFString(Command.Key)), ToFString(Command.Extra));
			break;
		case ECommand::Checkpoint:
			WriteSave();
			break;
		case ECommand::GiveReward:
			UE_LOG(LogGTPMission, Log, TEXT("mission: reward %d (%s)"), Command.Amount, *ToFString(Command.RunKey));
#if GTP_MISSION_HAS_WALLET
			if (UGTPWalletSubsystem* Wallet = UGTPWalletSubsystem::Get(this))
			{
				Wallet->AddMoney(Command.Amount, TEXT("mission"), FName(*ToFString(Command.RunKey)));
			}
#endif
			OnReward.Broadcast(Command.Amount, FName(*ToFString(Command.RunKey)), MissionId);
			break;
		case ECommand::MissionSucceeded:
			GTP_TRACE(LogGTPMission, TEXT("mission: %s done in %.0f s, +%d euros, %d time(s) so far"), *MissionId.ToString(), GetWorld()->GetTimeSeconds() - MissionBegan,
				Command.Amount, Runner ? Runner->GetCompletions(Command.MissionId) : 0);
			ResultMission = MissionId;
			ResultReason = NAME_None;
			ResultReward = Command.Amount;
			bResultSuccess = true;
			ResultSeconds = 0.f;
			LetMissionCarGo();
			OnSucceeded.Broadcast(MissionId, Command.Amount);
			if (Runner)
			{
				Runner->Acknowledge();
			}
			CurrentHint = NAME_None;
			break;
		case ECommand::MissionFailed:
			GTP_TRACE(LogGTPMission, TEXT("mission: %s failed after %.0f s: %s"), *MissionId.ToString(), GetWorld()->GetTimeSeconds() - MissionBegan, *ToFString(Command.Key));
			ResultMission = MissionId;
			ResultReason = FName(*ToFString(Command.Key));
			ResultReward = 0;
			bResultSuccess = false;
			ResultSeconds = 0.f;
			if (UGTPStorySubsystem* Story = UGTPStorySubsystem::Get(this))
			{
				Story->StopTalking();
			}
			LiftCurtain();
			OnFailed.Broadcast(ResultReason);
			break;
		}
	}
}
