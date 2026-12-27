#include "GTPWalkSignalSubsystem.h"

#include "Components/InstancedStaticMeshComponent.h"
#include "Components/SceneComponent.h"
#include "Engine/Level.h"
#include "Engine/StaticMesh.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GTPEnvironmentSubsystem.h"
#include "GTPLog.h"
#include "GTPTraffic.h"
#include "GameFramework/Actor.h"
#include "GameFramework/PlayerController.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Materials/MaterialInterface.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "ProceduralMeshComponent.h"

DEFINE_LOG_CATEGORY_STATIC(LogGTPWalkSignal, Log, All);

namespace
{
	/** Seconds between two looks at the lights. */
	constexpr float WalkSignalEvery = 0.1f;
	const FLinearColor WalkSignalRed(1.f, 0.03f, 0.01f);
	const FLinearColor WalkSignalGreen(0.02f, 1.f, 0.35f);

	void ShowPiece(const TWeakObjectPtr<UProceduralMeshComponent>& Weak, bool bShow)
	{
		UProceduralMeshComponent* Piece = Weak.Get();
		if (Piece && Piece->GetVisibleFlag() != bShow)
		{
			Piece->SetVisibility(bShow, false);
		}
	}
}

bool UGTPWalkSignalSubsystem::ShouldCreateSubsystem(UObject* Outer) const
{
	const UWorld* World = Cast<UWorld>(Outer);
	return World && World->IsGameWorld() && Super::ShouldCreateSubsystem(Outer);
}

TStatId UGTPWalkSignalSubsystem::GetStatId() const
{
	RETURN_QUICK_DECLARE_CYCLE_STAT(UGTPWalkSignalSubsystem, STATGROUP_Tickables);
}

void UGTPWalkSignalSubsystem::OnWorldBeginPlay(UWorld& InWorld)
{
	Super::OnWorldBeginPlay(InWorld);
	int32 Switch = 1;
	FParse::Value(FCommandLine::Get(), TEXT("WalkSignals="), Switch);
	bOn = Switch != 0 && MostLit > 0;
	if (!bOn)
	{
		GTP_TRACE(LogGTPWalkSignal, TEXT("walk signals: off, the painted men show (-WalkSignals=0)"));
		return;
	}
	bFindAgain = true;
	LevelAdded = FWorldDelegates::LevelAddedToWorld.AddUObject(this, &UGTPWalkSignalSubsystem::OnLevelAdded);
}

void UGTPWalkSignalSubsystem::Deinitialize()
{
	FWorldDelegates::LevelAddedToWorld.Remove(LevelAdded);
	Super::Deinitialize();
}

void UGTPWalkSignalSubsystem::OnLevelAdded(ULevel* Level, UWorld* InWorld)
{
	bFindAgain = bFindAgain || InWorld == GetWorld();
}

void UGTPWalkSignalSubsystem::FindGroups()
{
	bFindAgain = false;
	Groups.Reset();
	int32 Unknown = 0;
	for (TActorIterator<AActor> It(GetWorld()); It; ++It)
	{
		TInlineComponentArray<UInstancedStaticMeshComponent*> Components(*It);
		for (UInstancedStaticMeshComponent* Component : Components)
		{
			const UStaticMesh* Mesh = Component->GetStaticMesh();
			if (!Mesh || !Mesh->GetPathName().Contains(LightFolder))
			{
				continue;
			}
			// The stump of a broken one is in the same folder: told by its size, as any other model would be.
			const FBox Bounds = Mesh->GetBoundingBox();
			if (!GTPWalkSignal::IsMeasured({Bounds.Min.X, Bounds.Min.Y, Bounds.Min.Z}, {Bounds.Max.X, Bounds.Max.Y, Bounds.Max.Z}))
			{
				++Unknown;
				GTP_TRACE(LogGTPWalkSignal, TEXT("walk signals: %s NOT AS MEASURED, %s to %s: its painted men show"), *Mesh->GetName(), *Bounds.Min.ToCompactString(), *Bounds.Max.ToCompactString());
				continue;
			}
			FGroup Group;
			Group.Component = Component;
			Groups.Add(Group);
		}
	}
	ReadLights();
	const AGTPTrafficNetwork* Network = GetTraffic();
	int32 Dark = 0;
	for (const FTransform& Light : Lights)
	{
		Dark += Network && Network->SecondsOfRedAcross(Light.GetLocation(), Light.GetUnitAxis(EAxis::X)) >= 0.f ? 0 : 1;
	}
	GTP_TRACE(LogGTPWalkSignal, TEXT("walk signals: %d pedestrian light(s) in %d group(s), %d of another shape; %d follow the lights of the cars, %d stand where no light holds the cars and stay dark"), Lights.Num(),
		Groups.Num(), Unknown, Lights.Num() - Dark, Dark);
}

void UGTPWalkSignalSubsystem::ReadLights()
{
	Lights.Reset();
	for (FGroup& Group : Groups)
	{
		const UInstancedStaticMeshComponent* Component = Group.Component.Get();
		Group.Known = Component ? Component->GetInstanceCount() : 0;
		for (int32 Index = 0; Index < Group.Known; ++Index)
		{
			FTransform At;
			if (Component->GetInstanceTransform(Index, At, true))
			{
				Lights.Add(At);
			}
		}
	}
	// Their numbers have changed: every piece is put again.
	for (FPieces& Each : Lit)
	{
		Each.Light = INDEX_NONE;
	}
}

const AGTPTrafficNetwork* UGTPWalkSignalSubsystem::GetTraffic()
{
	if (!Traffic.IsValid())
	{
		const TActorIterator<AGTPTrafficNetwork> It(GetWorld());
		Traffic = It ? *It : nullptr;
	}
	return Traffic.Get();
}

bool UGTPWalkSignalSubsystem::MakeMaterials()
{
	UMaterialInterface* Paint = Cast<UMaterialInterface>(LampMaterial.TryLoad());
	bShines = Paint != nullptr;
	if (!Paint)
	{
		Paint = LoadObject<UMaterialInterface>(nullptr, TEXT("/Engine/BasicShapes/BasicShapeMaterial.BasicShapeMaterial"));
	}
	GTP_TRACE(LogGTPWalkSignal, TEXT("walk signals: painted with %s%s"), *GetNameSafe(Paint), bShines ? TEXT("") : TEXT(", LAMPS THAT DO NOT SHINE"));
	if (!Paint)
	{
		return false;
	}
	PlatePaint = UMaterialInstanceDynamic::Create(Paint, this);
	RedPaint = UMaterialInstanceDynamic::Create(Paint, this);
	GreenPaint = UMaterialInstanceDynamic::Create(Paint, this);
	const TCHAR* const Colour = bShines ? TEXT("BaseColor") : TEXT("Color");
	const FLinearColor Dark(0.012f, 0.013f, 0.014f);
	PlatePaint->SetVectorParameterValue(Colour, Dark);
	RedPaint->SetVectorParameterValue(Colour, bShines ? Dark : WalkSignalRed);
	GreenPaint->SetVectorParameterValue(Colour, bShines ? Dark : WalkSignalGreen);
	PlatePaint->SetScalarParameterValue(TEXT("Roughness"), 0.35f);
	return true;
}

UProceduralMeshComponent* UGTPWalkSignalSubsystem::AddPiece(const GTPWalkSignal::FMesh& Shape, UMaterialInstanceDynamic* Paint)
{
	TArray<FVector> Points;
	TArray<FVector> Normals;
	TArray<FVector2D> Texels;
	TArray<FProcMeshTangent> Tangents;
	TArray<int32> Triangles;
	const int32 Count = static_cast<int32>(Shape.Points.size());
	Points.Reserve(Count);
	for (const GTPWalkSignal::FPoint& Point : Shape.Points)
	{
		Points.Add(FVector(Point.X, Point.Y, Point.Z));
	}
	Normals.Init(FVector::ForwardVector, Count);
	Texels.Init(FVector2D::ZeroVector, Count);
	Tangents.Init(FProcMeshTangent(0.f, 1.f, 0.f), Count);
	Triangles.Append(Shape.Triangles.data(), static_cast<int32>(Shape.Triangles.size()));

	UProceduralMeshComponent* Piece = NewObject<UProceduralMeshComponent>(Holder, NAME_None, RF_Transient);
	Piece->SetMobility(EComponentMobility::Movable);
	Piece->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	Piece->SetGenerateOverlapEvents(false);
	Piece->SetCanEverAffectNavigation(false);
	Piece->SetCastShadow(false);
	Piece->bAffectDynamicIndirectLighting = false;
	Piece->bAffectDistanceFieldLighting = false;
	Piece->bVisibleInRayTracing = false;
	Piece->SetVisibility(false);
	Piece->SetupAttachment(Holder->GetRootComponent());
	Piece->RegisterComponent();
	Piece->CreateMeshSection(0, Points, Triangles, Normals, Texels, TArray<FColor>(), Tangents, false);
	Piece->SetMaterial(0, Paint);
	return Piece;
}

UGTPWalkSignalSubsystem::FPieces UGTPWalkSignalSubsystem::MakePieces()
{
	const GTPWalkSignal::FModel& Known = GTPWalkSignal::Model();
	GTPWalkSignal::FMesh Plates;
	for (const GTPWalkSignal::FLens& Lens : Known.Lenses)
	{
		GTPWalkSignal::AddPlate(Plates, Lens, GTPWalkSignal::PlateAhead);
	}
	FPieces Made;
	Made.Plates = AddPiece(Plates, PlatePaint);
	Made.Standing = AddPiece(GTPWalkSignal::Man(Known.Lenses[0], GTPWalkSignal::EMan::Standing, GTPWalkSignal::ManAhead), RedPaint);
	Made.Walking = AddPiece(GTPWalkSignal::Man(Known.Lenses[1], GTPWalkSignal::EMan::Walking, GTPWalkSignal::ManAhead), GreenPaint);
	return Made;
}

void UGTPWalkSignalSubsystem::Glow()
{
	const UGTPEnvironmentSubsystem* Hour = GetWorld()->GetSubsystem<UGTPEnvironmentSubsystem>();
	const float Wanted = Hour ? Hour->GetLampGlow(LampGreys) : 0.f;
	if (!bShines || FMath::Abs(Wanted - GlowNow) <= 0.05f * FMath::Max(Wanted, KINDA_SMALL_NUMBER))
	{
		return;
	}
	GlowNow = Wanted;
	RedPaint->SetVectorParameterValue(TEXT("Emissive"), WalkSignalRed * Wanted);
	GreenPaint->SetVectorParameterValue(TEXT("Emissive"), WalkSignalGreen * Wanted);
}

void UGTPWalkSignalSubsystem::Tick(float DeltaTime)
{
	Super::Tick(DeltaTime);
	NextLook -= DeltaTime;
	const UWorld* World = GetWorld();
	const APlayerController* Viewer = World ? World->GetFirstPlayerController() : nullptr;
	const AGTPTrafficNetwork* Network = bOn && NextLook <= 0.f && Viewer ? GetTraffic() : nullptr;
	if (!Network)
	{
		return;
	}
	NextLook = WalkSignalEvery;
	if (bFindAgain)
	{
		FindGroups();
	}
	for (const FGroup& Group : Groups)
	{
		const UInstancedStaticMeshComponent* Component = Group.Component.Get();
		if ((Component ? Component->GetInstanceCount() : 0) != Group.Known)
		{
			ReadLights();
			break;
		}
	}
	if (Lights.IsEmpty())
	{
		for (const FPieces& Each : Lit)
		{
			ShowPiece(Each.Plates, false);
			ShowPiece(Each.Standing, false);
			ShowPiece(Each.Walking, false);
		}
		return;
	}
	if (!Holder)
	{
		Holder = GetWorld()->SpawnActor<AActor>();
		if (!Holder || !MakeMaterials())
		{
			bOn = false;
			return;
		}
		USceneComponent* Root = NewObject<USceneComponent>(Holder, NAME_None, RF_Transient);
		Root->SetMobility(EComponentMobility::Movable);
		Holder->SetRootComponent(Root);
		Root->RegisterComponent();
	}
	Glow();

	FVector Eye = FVector::ZeroVector;
	FRotator Aim = FRotator::ZeroRotator;
	Viewer->GetPlayerViewPoint(Eye, Aim);
	TArray<TPair<double, int32>> Near;
	for (int32 Index = 0; Index < Lights.Num(); ++Index)
	{
		const double Gap = FVector::DistSquared(Eye, Lights[Index].GetLocation());
		if (Gap < FMath::Square(static_cast<double>(LitWithinCm)))
		{
			Near.Emplace(Gap, Index);
		}
	}
	Near.Sort([](const TPair<double, int32>& A, const TPair<double, int32>& B) { return A.Key < B.Key; });
	Near.SetNum(FMath::Min(Near.Num(), MostLit));

	// A light keeps its pieces as long as it is one of the nearest; the others go where they are wanted.
	TSet<int32> Wanted;
	for (const TPair<double, int32>& Each : Near)
	{
		Wanted.Add(Each.Value);
	}
	for (FPieces& Each : Lit)
	{
		if (Each.Light != INDEX_NONE && Wanted.Remove(Each.Light) == 0)
		{
			Each.Light = INDEX_NONE;
		}
	}
	for (const int32 Light : Wanted)
	{
		FPieces* Free = Lit.FindByPredicate([](const FPieces& Each) { return Each.Light == INDEX_NONE; });
		if (!Free)
		{
			Free = &Lit.Add_GetRef(MakePieces());
		}
		Free->Light = Light;
		for (const TWeakObjectPtr<UProceduralMeshComponent>& Piece : {Free->Plates, Free->Standing, Free->Walking})
		{
			if (Piece.IsValid())
			{
				Piece->SetWorldTransform(Lights[Light]);
			}
		}
	}
	for (const FPieces& Each : Lit)
	{
		const bool bUsed = Each.Light != INDEX_NONE;
		const float Red = bUsed ? Network->SecondsOfRedAcross(Lights[Each.Light].GetLocation(), Lights[Each.Light].GetUnitAxis(EAxis::X)) : -1.f;
		const GTPWalkSignal::EMan Man = GTPWalkSignal::Shown(Red, SecondsToCross);
		ShowPiece(Each.Plates, bUsed);
		ShowPiece(Each.Standing, Man == GTPWalkSignal::EMan::Standing);
		ShowPiece(Each.Walking, Man == GTPWalkSignal::EMan::Walking);
	}
	if (!bTold && !Near.IsEmpty())
	{
		bTold = true;
		GTP_TRACE(LogGTPWalkSignal, TEXT("walk signals: %d lit now, the nearest at %s; the green man goes out %.0f s before the cars go"), Near.Num(),
			*Lights[Near[0].Value].GetLocation().ToCompactString(), SecondsToCross);
	}
}
