#include "GTPStory.h"

#include "Animation/AnimSequenceBase.h"
#include "CollisionQueryParams.h"
#include "CollisionShape.h"
#include "Components/CapsuleComponent.h"
#include "Components/PointLightComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/Engine.h"
#include "Engine/SkeletalMesh.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "GTPArms.h"
#include "GTPEnvironmentSubsystem.h"
#include "GTPGameInstance.h"
#include "GTPLocalization.h"
#include "GTPLog.h"
#include "GTPMissionSubsystem.h"
#include "GTPPedestrians.h"
#include "GTPVehicle.h"
#include "GTPWanted.h"
#include "GameFramework/Pawn.h"
#include "Kismet/GameplayStatics.h"
#include "Misc/CommandLine.h"
#include "Misc/ConfigCacheIni.h"
#include "Misc/FileHelper.h"
#include "Misc/Parse.h"
#include "Misc/Paths.h"

DEFINE_LOG_CATEGORY(LogGTPStory);

namespace
{
	/** They come when the player is this near and go when he is that far (cm). */
	constexpr double PersonNear = 12000.0;
	constexpr double PersonFar = 15000.0;
	/** Who is no longer needed leaves once he is not looked at, or this far away (cm). */
	constexpr double PersonLeaves = 6000.0;
	constexpr double PersonLeast = 1500.0;
	/** He looks at the player from this near, and his face lives and his hair is the fine one from that near (cm). */
	constexpr double LooksFrom = 1400.0;
	constexpr double FaceFrom = 700.0;
	constexpr double HairFrom = 1200.0;
	/** The head goes this far round, then the whole person turns, this fast (degrees, degrees a second). */
	constexpr float HeadTurns = 50.f;
	constexpr float BodyTurns = 110.f;
	/** He who speaks further away than this is not seen to (cm). */
	constexpr double HeardFrom = 5000.0;
	/** Nearer than this the ground under him is looked at a last time; this near he comes even where none is found (cm). */
	constexpr double GroundSure = 2500.0;
	/** The wall a lamp hangs on is this near behind him (cm); further, in the open, there is its light and no lamp to be seen. */
	constexpr double WallReach = 450.0;
	/** Free for this long he is called about the next mission of the story, and where to go stays written for that long (s). */
	constexpr float CallAfter = 10.f;
	constexpr float InviteFor = 30.f;
	constexpr float CapsuleRadius = 32.f;
	constexpr float CapsuleHalf = 90.f;

	FString FromStd(const std::string& Text)
	{
		return FString(UTF8_TO_TCHAR(Text.c_str()));
	}

	GTPArms::EGesture GestureNamed(const std::string& Name)
	{
		return Name == "talk" ? GTPArms::EGesture::Talk
			: Name == "call" ? GTPArms::EGesture::Call
			: Name == "protest" ? GTPArms::EGesture::Protest
			: Name == "easy" ? GTPArms::EGesture::Easy
			: Name == "pockets" ? GTPArms::EGesture::Pockets : GTPArms::EGesture::None;
	}
}

bool UGTPStorySubsystem::IsEnabled()
{
	// DefaultGame.ini says what a version offers. A file of ours beside the saved settings wins over it, so that a packaged
	// version can be changed without building it again (the engine may empty its own Saved/Config/<platform>/Game.ini), and the
	// command line wins over both.
	static const bool bEnabled = []()
	{
		int32 Value = 0;
		GConfig->GetInt(TEXT("/Script/GranTheftPraline.GTPStorySubsystem"), TEXT("Story"), Value, GGameIni);
		const TCHAR* From = TEXT("DefaultGame.ini");
		const FString File = FPaths::ProjectSavedDir() / TEXT("Config/GTPStory.ini");
		FString Text;
		if (FFileHelper::LoadFileToString(Text, *File) && FParse::Value(*Text, TEXT("Story="), Value))
		{
			From = TEXT("Saved/Config/GTPStory.ini");
		}
		if (FParse::Value(FCommandLine::Get(), TEXT("Story="), Value))
		{
			From = TEXT("the command line");
		}
		GTP_TRACE(LogGTPStory, TEXT("story: %s by %s (the file would be %s)"), Value != 0 ? TEXT("offered") : TEXT("NOT offered"), From, *FPaths::ConvertRelativePathToFull(File));
		return Value != 0;
	}();
	return bEnabled;
}

bool UGTPStorySubsystem::ShouldCreateSubsystem(UObject* Outer) const
{
	const UWorld* World = Cast<UWorld>(Outer);
	return IsEnabled() && UGTPMissionSubsystem::IsEnabled() && World && World->IsGameWorld() && Super::ShouldCreateSubsystem(Outer);
}

TStatId UGTPStorySubsystem::GetStatId() const
{
	RETURN_QUICK_DECLARE_CYCLE_STAT(UGTPStorySubsystem, STATGROUP_Tickables);
}

UGTPStorySubsystem* UGTPStorySubsystem::Get(const UObject* WorldContext)
{
	const UWorld* World = GEngine ? GEngine->GetWorldFromContextObject(WorldContext, EGetWorldErrorMode::ReturnNull) : nullptr;
	return World ? World->GetSubsystem<UGTPStorySubsystem>() : nullptr;
}

FGTPDressCharacter& UGTPStorySubsystem::Dresser()
{
	static FGTPDressCharacter Bound;
	return Bound;
}

FGTPStreetGround& UGTPStorySubsystem::Ground()
{
	static FGTPStreetGround Bound;
	return Bound;
}

void UGTPStorySubsystem::Initialize(FSubsystemCollectionBase& Collection)
{
	Super::Initialize(Collection);
	const FString Dir = FPaths::Combine(FPaths::ProjectContentDir(), TEXT("Data/Missions"));
	FString Dialogues, People;
	if (!FFileHelper::LoadFileToString(Dialogues, *FPaths::Combine(Dir, TEXT("dialogues.csv"))) || !FFileHelper::LoadFileToString(People, *FPaths::Combine(Dir, TEXT("people.csv"))))
	{
		// The missions go on without: a dialogue that cannot be played is over at once.
		GTP_TRACE(LogGTPStory, TEXT("story: dialogues.csv or people.csv not found in %s, nobody speaks"), *Dir);
		return;
	}
	GTPDialogue::LoadDialogues(std::string(TCHAR_TO_UTF8(*Dialogues)), Book);
	GTPDialogue::LoadPeople(std::string(TCHAR_TO_UTF8(*People)), Book);
	for (const std::string& Error : Book.Errors)
	{
		UE_LOG(LogGTPStory, Error, TEXT("story: table error: %s"), *FromStd(Error));
	}
	GTP_TRACE(LogGTPStory, TEXT("story: %d dialogues, %d people"), static_cast<int32>(Book.Dialogues.size()), static_cast<int32>(Book.People.size()));
}

void UGTPStorySubsystem::Deinitialize()
{
	Lines.Stop();
	while (Standing.Num() > 0)
	{
		SendAway(Standing.Num() - 1);
	}
	Super::Deinitialize();
}

bool UGTPStorySubsystem::Play(FName Dialogue, bool bWaitedFor)
{
	const std::string Id(TCHAR_TO_UTF8(*Dialogue.ToString()));
	const std::vector<GTPDialogue::FLine>* Rows = Book.Find(Id);
	if (!Rows || Rows->empty())
	{
		GTP_TRACE(LogGTPStory, TEXT("story: no dialogue %s"), *Dialogue.ToString());
		return false;
	}
	std::vector<float> Seconds;
	float Whole = 0.f;
	for (const GTPDialogue::FLine& Line : *Rows)
	{
		Seconds.push_back(Line.Seconds > 0.f ? Line.Seconds : GTPDialogue::SecondsToRead(GTPLocString(Line.TextKey.c_str()).Len()));
		Whole += Seconds.back();
	}
	Lines.Start(Id, Seconds, bWaitedFor);
	GTP_TRACE(LogGTPStory, TEXT("story: %s, %d line(s), %.0f s%s, %d person(s) there"), *Dialogue.ToString(), static_cast<int32>(Rows->size()), Whole,
		bWaitedFor ? TEXT(", waited for") : TEXT(""), Standing.Num());
	return true;
}

void UGTPStorySubsystem::StopTalking()
{
	Lines.Stop();
}

const GTPDialogue::FLine* UGTPStorySubsystem::LineNow() const
{
	const std::vector<GTPDialogue::FLine>* Rows = Lines.IsOn() ? Book.Find(Lines.GetId()) : nullptr;
	return Rows && Lines.GetIndex() < Rows->size() ? &(*Rows)[Lines.GetIndex()] : nullptr;
}

bool UGTPStorySubsystem::GetSaid(FSaid& Out) const
{
	const GTPDialogue::FLine* Line = LineNow();
	if (!Line)
	{
		return false;
	}
	Out.NameKey = FName(*FromStd(Line->NameKey()));
	Out.TextKey = FName(*FromStd(Line->TextKey));
	Out.bWaitedFor = Lines.IsWaitedFor();
	return true;
}

bool UGTPStorySubsystem::Skip()
{
	bool bEnded = false;
	const bool bTaken = Lines.Skip(bEnded);
	if (bEnded)
	{
		EndOfLines();
	}
	return bTaken;
}

void UGTPStorySubsystem::EndOfLines()
{
	if (UGTPMissionSubsystem* Missions = UGTPMissionSubsystem::Get(this))
	{
		Missions->ReportEvent(TEXT("dialogue.done"), FName(*FromStd(Lines.GetId())));
	}
}

bool UGTPStorySubsystem::IsWanted(const GTPDialogue::FPerson& Person, const UGTPMissionSubsystem& Missions, int32& OutObjective) const
{
	const FName Mission(*FromStd(Person.Mission));
	if ((Missions.HasActiveMission() || Missions.HasFailedMission()) && Missions.GetActiveMissionId() == Mission)
	{
		OutObjective = Missions.GetObjectiveIndex();
		return OutObjective >= Person.From && OutObjective <= Person.To;
	}
	OutObjective = -1;
	return Person.From < 0 && Missions.IsOffered(Mission);
}

void UGTPStorySubsystem::Tick(float DeltaTime)
{
	Super::Tick(DeltaTime);
	if (Lines.Tick(DeltaTime))
	{
		EndOfLines();
	}
	const APawn* Pawn = UGameplayStatics::GetPlayerPawn(this, 0);
	if (!Pawn || Book.People.empty())
	{
		return;
	}
	const FVector Player = Pawn->GetActorLocation();
	InviteSeconds = FMath::Max(0.f, InviteSeconds - DeltaTime);
	TendTimer += DeltaTime;
	if (TendTimer >= 0.5f)
	{
		TendCall(Player, TendTimer);
		TendTimer = 0.f;
		TendPeople(Player);
	}
	for (int32 Index = 0; Index < Standing.Num(); ++Index)
	{
		Move(Index, Player, DeltaTime);
	}
}

void UGTPStorySubsystem::TendCall(const FVector& Player, float Seconds)
{
	const UGTPMissionSubsystem* Missions = UGTPMissionSubsystem::Get(this);
	const UGTPGameInstance* Game = GetWorld()->GetGameInstance<UGTPGameInstance>();
	const UGTPWantedComponent* Police = UGTPWantedComponent::Find(this);
	const bool bFree = Missions && !Missions->HasActiveMission() && !Missions->HasFailedMission() && !Missions->HasResult() && !Lines.IsOn()
		&& (!Game || Game->HasDismissedTitle()) && !(Police && Police->GetStars() > 0);
	FreeSeconds = bFree ? FreeSeconds + Seconds : 0.f;
	if (FreeSeconds < CallAfter)
	{
		return;
	}
	for (const UGTPMissionSubsystem::FStartMarker& Start : Missions->GetStartMarkers())
	{
		if (!Start.bStory || !Start.bAvailable || Called.Contains(Start.MissionId) || Missions->GetTimesDone(Start.MissionId) > 0)
		{
			continue;
		}
		Called.Add(Start.MissionId);
		const double Away = FVector::Dist2D(Player, Start.LocationCm);
		const std::string Id(TCHAR_TO_UTF8(*Start.MissionId.ToString()));
		// With who would call him before his eyes, he needs no call.
		if (Away > 2000.0 && Play(FName(*FromStd(GTPMission::CallDialogue(Id))), false))
		{
			InviteKey = FName(*FromStd(GTPMission::InviteKey(Id)));
			InviteSeconds = InviteFor;
			GTP_TRACE(LogGTPStory, TEXT("story: called about %s, %.0f m from its start"), *Start.MissionId.ToString(), Away / 100.0);
		}
		return;
	}
}

bool UGTPStorySubsystem::GetInvite(FName& OutTextKey) const
{
	OutTextKey = InviteKey;
	return InviteSeconds > 0.f;
}

void UGTPStorySubsystem::TendPeople(const FVector& Player)
{
	const UGTPMissionSubsystem* Missions = UGTPMissionSubsystem::Get(this);
	if (!Missions)
	{
		return;
	}
	const AGTPVehicle* Car = Missions->GetMissionCar();
	for (int32 Index = Standing.Num() - 1; Index >= 0; --Index)
	{
		const FStanding& Who = Standing[Index];
		const AGTPPedestrian* Actor = Actors[Index];
		const GTPDialogue::FPerson& Person = Book.People[static_cast<std::size_t>(Who.Row)];
		int32 Objective = 0;
		// A new car after a retry: he belongs beside that one.
		const bool bOtherCar = Person.bAtCar && Car && Who.Car.Get() != Car;
		const bool bWanted = IsWanted(Person, *Missions, Objective) && !bOtherCar;
		const double Away = Actor ? FVector::Dist2D(Actor->GetActorLocation(), Player) : 0.0;
		const bool bUnseen = Actor && Away > PersonLeast && Actor->GetBody() && !Actor->GetBody()->WasRecentlyRendered(1.f);
		if (!Actor || Away > PersonFar || (!bWanted && (bUnseen || Away > PersonLeaves)))
		{
			SendAway(Index);
		}
		else if (!Who.bFirm)
		{
			SetDown(Index, Away);
		}
	}
	for (int32 Row = 0; Row < static_cast<int32>(Book.People.size()); ++Row)
	{
		int32 Objective = 0;
		if (!GivenUp.Contains(Row) && !Standing.ContainsByPredicate([Row](const FStanding& Who) { return Who.Row == Row; })
			&& IsWanted(Book.People[static_cast<std::size_t>(Row)], *Missions, Objective))
		{
			Bring(Row, Player);
		}
	}
}

GTPKerbSide::FPavement UGTPStorySubsystem::PavementBeside(const AGTPVehicle& Car)
{
	if (!bWalkwaysRead)
	{
		bWalkwaysRead = true;
		const int32 Edges = UGTPPedestrianSubsystem::LoadWalkwaysFromCsv(UGTPPedestrianSubsystem::WalkwaysFileFor(UGameplayStatics::GetCurrentLevelName(GetWorld(), true)), Walkways);
		GTP_TRACE(LogGTPStory, TEXT("story: %d walkways read"), Edges);
	}
	const FVector At = Car.GetActorLocation();
	return GTPKerbSide::RightOf(Walkways, {static_cast<float>(At.X), static_cast<float>(At.Y)}, static_cast<float>(Car.GetActorRotation().Yaw), 700.f);
}

void UGTPStorySubsystem::HangLamp(AActor& Stand, const FVector& Where, float Yaw, float Lumens) const
{
	UWorld* World = GetWorld();
	UGTPEnvironmentSubsystem* Environment = World ? World->GetSubsystem<UGTPEnvironmentSubsystem>() : nullptr;
	if (!Environment)
	{
		return;
	}
	const FVector Front = FRotator(0.f, Yaw, 0.f).Vector();
	const FVector High = Where + FVector(0.0, 0.0, 380.0);
	FHitResult Wall;
	const FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPStoryLamp), false);
	const bool bWall = World->LineTraceSingleByObjectType(Wall, High, High - Front * WallReach, FCollisionObjectQueryParams(ECC_WorldStatic), Params);
	const FVector Globe = bWall ? FVector(Wall.ImpactPoint) + Front * 40.0 : High - Front * 150.0;
	const auto Light = [&Stand, Environment](const FVector& At, float Power, float Reach)
	{
		UPointLightComponent* Point = NewObject<UPointLightComponent>(&Stand);
		Point->SetMobility(EComponentMobility::Movable);
		Point->IntensityUnits = ELightUnits::Lumens;
		Point->Intensity = Power;
		Point->bUseTemperature = true;
		Point->Temperature = 3000.f;
		Point->AttenuationRadius = Reach;
		Point->SourceRadius = 11.f;
		Point->CastShadows = false;
		Point->SetVisibility(false);
		Point->SetupAttachment(Stand.GetRootComponent());
		Point->RegisterComponent();
		Point->SetWorldLocation(At);
		Environment->AdoptLight(Point);
	};
	// Before the globe, which it makes shine; and a quarter as much before him: lit from behind alone he was a shadow.
	Light(Globe + Front * 45.0, Lumens, 2000.f);
	Light(Where + Front * 150.0 + FVector(0.0, 0.0, 300.0), 0.25f * Lumens, 1400.f);
	UStaticMesh* Sphere = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Sphere.Sphere"));
	UStaticMesh* Rod = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Cylinder.Cylinder"));
	if (bWall && Sphere && Rod)
	{
		const auto Part = [&Stand](UStaticMesh* Mesh, const FTransform& At)
		{
			UStaticMeshComponent* Piece = NewObject<UStaticMeshComponent>(&Stand);
			Piece->SetStaticMesh(Mesh);
			Piece->SetMobility(EComponentMobility::Movable);
			Piece->SetCollisionEnabled(ECollisionEnabled::NoCollision);
			Piece->SetCastShadow(false);
			Piece->SetupAttachment(Stand.GetRootComponent());
			Piece->RegisterComponent();
			Piece->SetWorldTransform(At);
		};
		// Engine shapes of one metre: a globe of 22 cm on a rod that comes out of the wall.
		Part(Sphere, FTransform(FQuat::Identity, Globe, FVector(0.22)));
		Part(Rod, FTransform(FQuat::FindBetweenNormals(FVector::UpVector, Front), Globe - Front * 22.0, FVector(0.03, 0.03, 0.4)));
	}
	GTP_TRACE(LogGTPStory, TEXT("story: a lamp of %.0f lumens at %s, %s"), Lumens, *Globe.ToCompactString(), bWall ? *Wall.ImpactPoint.ToCompactString() : TEXT("no wall behind him"));
}

bool UGTPStorySubsystem::PlaceAtCar(const AGTPVehicle& Car, FVector& OutWhere, float& OutYaw)
{
	const UWorld* World = GetWorld();
	const USkeletalMeshComponent* Mesh = Car.GetMesh();
	if (!World || !Mesh)
	{
		return false;
	}
	// The car's own size, along its own axes: the bounds of the world grow with the way it faces.
	const FBox Box = Mesh->GetSkeletalMeshAsset() ? Mesh->GetSkeletalMeshAsset()->GetBounds().GetBox() : FBox(FVector(-220.0, -90.0, 0.0), FVector(220.0, 90.0, 180.0));
	const FTransform At = Mesh->GetComponentTransform();
	const double Beside = Box.Max.Y + 85.0, Behind = Box.Min.X - 85.0, Before = Box.Max.X + 85.0;
	// It is parked on the right of its lane: the pavement is on its right, the player gets in on its left.
	// On the pavement by the map's walkways first; beside the car where they tell nothing or something stands there.
	TArray<FVector, TInlineAllocator<8>> Places;
	if (const GTPKerbSide::FPavement Pavement = PavementBeside(Car); Pavement.bFound)
	{
		const FVector Along = Car.GetActorForwardVector().GetSafeNormal2D();
		for (const double Metres : {-1.0, 1.0, -3.0, 3.0})
		{
			const GTPWalk::FPoint On = GTPKerbSide::StandsOn(Pavement, static_cast<float>(Box.Max.Y), static_cast<float>(Along.X * Metres * 100.0), static_cast<float>(Along.Y * Metres * 100.0));
			Places.Add(FVector(On.X, On.Y, At.GetLocation().Z));
		}
	}
	const int32 OnPavement = Places.Num();
	const FVector Spots[] = {FVector(Box.Min.X * 0.5, Beside, 0.0), FVector(Box.Max.X * 0.5, Beside, 0.0), FVector(Behind, Box.Max.Y * 0.4, 0.0), FVector(Before, Box.Max.Y * 0.4, 0.0)};
	const FCollisionShape Shape = FCollisionShape::MakeCapsule(CapsuleRadius, CapsuleHalf - 20.f);
	FCollisionObjectQueryParams Solid;
	Solid.AddObjectTypesToQuery(ECC_WorldStatic);
	Solid.AddObjectTypesToQuery(ECC_WorldDynamic);
	Solid.AddObjectTypesToQuery(ECC_Vehicle);
	Solid.AddObjectTypesToQuery(ECC_PhysicsBody);
	const FCollisionQueryParams Params(SCENE_QUERY_STAT(GTPStoryPlace), false);
	for (const FVector& Spot : Spots)
	{
		Places.Add(At.TransformPosition(Spot));
	}
	for (int32 Index = 0; Index < Places.Num(); ++Index)
	{
		const FVector Where = Places[Index];
		// Well over a kerb, and under a balcony.
		if (!World->OverlapAnyTestByObjectType(FVector(Where.X, Where.Y, At.GetLocation().Z + CapsuleHalf + 25.0), FQuat::Identity, Solid, Shape, Params))
		{
			OutWhere = FVector(Where.X, Where.Y, At.GetLocation().Z);
			OutYaw = static_cast<float>((At.GetLocation() - Where).Rotation().Yaw) + 120.f; // busy with something else than his van
			GTP_TRACE(LogGTPStory, TEXT("story: beside the car, %s"), Index < OnPavement ? TEXT("on the pavement") : TEXT("NO PAVEMENT KNOWN OR FREE there"));
			return true;
		}
	}
	return false;
}

void UGTPStorySubsystem::Bring(int32 Row, const FVector& Player)
{
	UWorld* World = GetWorld();
	const UGTPMissionSubsystem* Missions = UGTPMissionSubsystem::Get(this);
	const GTPDialogue::FPerson& Person = Book.People[static_cast<std::size_t>(Row)];
	const AGTPVehicle* Car = Missions ? Missions->GetMissionCar() : nullptr;
	FStanding Who;
	Who.Row = Row;
	Who.Yaw = Person.Yaw;
	FGTPCharacterLook Look;
	Look.Number = Person.Look;
	Look.bWoman = Person.bWoman;
	Look.Where = FVector(Person.X * 100.f, -Person.Y * 100.f, Player.Z);
	if (Person.bAtCar)
	{
		// Beside a car that stands: once it is driven he is where he was, or he does not come at all.
		if (!Car || Car->GetDriver() || FVector::Dist2D(Car->GetActorLocation(), Player) > PersonNear || !PlaceAtCar(*Car, Look.Where, Who.Yaw))
		{
			return;
		}
		Who.Car = Car;
	}
	if (!World || FVector::Dist2D(Look.Where, Player) > PersonNear)
	{
		return;
	}
	const FString Name = FromStd(Person.Id);
	const double Far = FVector::Dist2D(Look.Where, Player);
	float Street = 0.f;
	if (Ground().IsBound())
	{
		if (!Ground().Execute(Look.Where, Street) && Far > GroundSure)
		{
			// Not the street, or not there yet: he comes a little later, when the player is nearer.
			if (!NoStreet.Contains(Row))
			{
				NoStreet.Add(Row);
				GTP_TRACE(LogGTPStory, TEXT("story: %s waits, no ground at %s within 1.5 m of the player's street (%.0f)"), *Name, *Look.Where.ToCompactString(), Street);
			}
			return;
		}
		NoStreet.Remove(Row);
	}
	if (!Dresser().IsBound())
	{
		// The crowd is off, or not there yet: the mission is played without them.
		return;
	}
	FActorSpawnParameters Params;
	Params.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn;
	AGTPPedestrian* Actor = World->SpawnActor<AGTPPedestrian>(Look.Where, FRotator(0.f, Who.Yaw, 0.f), Params);
	if (!Actor || !Dresser().Execute(Actor, Look) || !Look.Idle)
	{
		GTP_TRACE(LogGTPStory, TEXT("story: %s could not be dressed, the mission does without"), *Name);
		GivenUp.Add(Row);
		if (Actor)
		{
			Actor->Destroy();
		}
		return;
	}
	if (Ground().IsBound())
	{
		Look.Where.Z = Street;
	}
	Actor->SetActorLocation(Look.Where);
	Actor->PlayLoop(Look.Idle, 1.f);
	// He stands on something of his own, as the clothes of a driver on foot do (GTPDriverLook.h): bullets, fists, the aim and
	// the witnesses of a crime leave out who is attached. Walked round, not through; nothing else meets it, so that a car
	// that goes over the pavement is not stopped by a pillar.
	AActor* Stand = World->SpawnActor<AActor>(AActor::StaticClass(), FTransform(Look.Where), Params);
	UCapsuleComponent* Capsule = Stand ? NewObject<UCapsuleComponent>(Stand, TEXT("Stand")) : nullptr;
	if (Capsule)
	{
		Capsule->InitCapsuleSize(CapsuleRadius, CapsuleHalf);
		Capsule->SetCollisionObjectType(ECC_WorldDynamic);
		Capsule->SetCollisionResponseToAllChannels(ECR_Ignore);
		Capsule->SetCollisionResponseToChannel(ECC_Pawn, ECR_Block);
		Capsule->SetCollisionEnabled(ECollisionEnabled::QueryOnly);
		Capsule->SetCanEverAffectNavigation(false);
		Capsule->CanCharacterStepUpOn = ECB_No;
		Stand->SetRootComponent(Capsule);
		Capsule->RegisterComponent();
		Stand->SetActorLocation(Look.Where + FVector(0.0, 0.0, CapsuleHalf));
		Actor->AttachToActor(Stand, FAttachmentTransformRules::KeepWorldTransform);
		if (Person.Lamp > 0.f)
		{
			HangLamp(*Stand, Look.Where, Person.Yaw, Person.Lamp);
		}
	}
	Who.Face.Begin(Person.Look);
	Standing.Add(Who);
	Actors.Add(Actor);
	GTP_TRACE(LogGTPStory, TEXT("story: %s stands at %s, %.0f m from the player"), *Name, *Look.Where.ToCompactString(), FVector::Dist2D(Look.Where, Player) / 100.0);
}

void UGTPStorySubsystem::SetDown(int32 Index, double Away)
{
	AGTPPedestrian* Actor = Actors[Index];
	const FVector At = Actor->GetActorLocation();
	float Street = 0.f;
	if (Away > PersonLeaves || !Ground().IsBound())
	{
		return;
	}
	Standing[Index].bFirm = Away < GroundSure;
	if (!Ground().Execute(At, Street) || FMath::Abs(Street - At.Z) < 3.0)
	{
		return;
	}
	const FVector Lift(0.0, 0.0, Street - At.Z);
	if (AActor* Stand = Actor->GetAttachParentActor())
	{
		Stand->AddActorWorldOffset(Lift);
	}
	else
	{
		Actor->AddActorWorldOffset(Lift);
	}
	GTP_TRACE(LogGTPStory, TEXT("story: %s set down again, %.0f cm %s, %.0f m from the player"), *FromStd(Book.People[static_cast<std::size_t>(Standing[Index].Row)].Id),
		FMath::Abs(Lift.Z), Lift.Z > 0.0 ? TEXT("up") : TEXT("down"), Away / 100.0);
}

void UGTPStorySubsystem::SendAway(int32 Index)
{
	if (AGTPPedestrian* Actor = Actors[Index])
	{
		if (AActor* Stand = Actor->GetAttachParentActor())
		{
			Stand->Destroy();
		}
		Actor->Destroy();
	}
	Actors.RemoveAt(Index);
	Standing.RemoveAt(Index);
}

void UGTPStorySubsystem::Move(int32 Index, const FVector& Player, float DeltaTime)
{
	AGTPPedestrian* Actor = Actors[Index];
	const UGTPMissionSubsystem* Missions = UGTPMissionSubsystem::Get(this);
	if (!Actor || !Missions)
	{
		return;
	}
	FStanding& Who = Standing[Index];
	const GTPDialogue::FPerson& Person = Book.People[static_cast<std::size_t>(Who.Row)];
	const FVector At = Actor->GetActorLocation();
	const double Away = FVector::Dist2D(At, Player);
	const GTPDialogue::FLine* Line = LineNow();
	const bool bSpeaks = Line && Line->Speaker == Person.Speaker && Away < HeardFrom;

	int32 Objective = -1;
	IsWanted(Person, *Missions, Objective);
	const std::string Hands = bSpeaks && !Line->Gesture.empty() ? Line->Gesture : Person.HandsAt(Objective);
	// On the telephone he minds his call and not who walks by.
	const bool bLooks = Away < LooksFrom && Hands != "call";
	const float ToPlayer = static_cast<float>((Player - At).Rotation().Yaw);
	const float Off = bLooks ? FMath::FindDeltaAngleDegrees(Who.Yaw, ToPlayer) : 0.f;
	Who.bTurns = bLooks && FMath::Abs(Off) > (Who.bTurns ? 8.f : HeadTurns);
	if (Who.bTurns)
	{
		Who.Yaw = FRotator::NormalizeAxis(Who.Yaw + FMath::Clamp(Off, -BodyTurns * DeltaTime, BodyTurns * DeltaTime));
		Actor->SetActorRotation(FRotator(0.f, Who.Yaw, 0.f));
	}
	const float HeadWants = FMath::Clamp(Off, -HeadTurns, HeadTurns);
	Who.HeadYaw = FMath::FInterpTo(Who.HeadYaw, HeadWants, DeltaTime, 5.f);
	Actor->TurnHead(Who.HeadYaw);
	Actor->SetGesture(GestureNamed(Hands), static_cast<float>(Person.Look % 97u) / 97.f, bSpeaks, false);
	Actor->SetHairNear(Away < HairFrom);

	const bool bFace = AGTPPedestrian::FacesLive() && AGTPPedestrian::BlendsLoops() && Away < FaceFrom;
	if (bFace != Actor->IsFaceAlive())
	{
		Actor->SetFaceAlive(bFace);
	}
	if (Actor->IsFaceAlive())
	{
		GTPFaceLife::FAsked Asked;
		Asked.bSpeaks = bSpeaks;
		Asked.Mood = Hands == "protest" ? GTPFaceLife::EMood::Angry : GTPFaceLife::EMood::Calm;
		Asked.ToTurn = HeadWants - Who.HeadYaw;
		Who.Face.Advance(DeltaTime, Asked);
		Actor->SetFace(Who.Face.Get());
	}
}
