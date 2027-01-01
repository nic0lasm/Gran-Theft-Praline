#include "GTPCarTrimSubsystem.h"

#include "GTPCarTrim.h"
#include "GTPCost.h"
#include "GTPLog.h"
#include "GTPVehicle.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/PlayerController.h"
#include "Materials/MaterialInterface.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "ProceduralMeshComponent.h"

DEFINE_LOG_CATEGORY_STATIC(LogGTPCarTrim, Log, All);

namespace
{
	/** Seconds between two looks round, and how many cars get their pieces at one of them. */
	constexpr float CarTrimEvery = 0.2f;
	constexpr int32 CarTrimAtOnce = 2;
	const TCHAR* const CarTrimWheels[] = {TEXT("Phys_Wheel_FL"), TEXT("Phys_Wheel_FR"), TEXT("Phys_Wheel_BL"), TEXT("Phys_Wheel_BR")};

	UProceduralMeshComponent* AddTrim(AGTPVehicle& Car, USkeletalMeshComponent& Hull, const GTPCarTrim::FMesh& Shape, FName Bone, const FTransform& Place)
	{
		TArray<FVector> Points;
		TArray<FVector> Normals;
		TArray<FVector2D> Texels;
		TArray<FProcMeshTangent> Tangents;
		TArray<int32> Triangles;
		const int32 Count = static_cast<int32>(Shape.Points.size());
		Points.Reserve(Count);
		Normals.Reserve(Count);
		Texels.Reserve(Count);
		for (const GTPCarTrim::FPoint& Point : Shape.Points)
		{
			Points.Add(FVector(Point.X, Point.Y, Point.Z));
		}
		for (const GTPCarTrim::FPoint& Normal : Shape.Normals)
		{
			Normals.Add(FVector(Normal.X, Normal.Y, Normal.Z));
		}
		for (const GTPCarTrim::FTexel& Texel : Shape.Texels)
		{
			Texels.Add(FVector2D(Texel.U, Texel.V));
		}
		Tangents.Init(FProcMeshTangent(0.f, 1.f, 0.f), Count);
		Triangles.Append(Shape.Triangles.data(), static_cast<int32>(Shape.Triangles.size()));

		UProceduralMeshComponent* Piece = NewObject<UProceduralMeshComponent>(&Car, NAME_None, RF_Transient);
		Piece->SetMobility(EComponentMobility::Movable);
		Piece->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		Piece->SetGenerateOverlapEvents(false);
		Piece->SetCanEverAffectNavigation(false);
		Piece->SetCastShadow(false);
		Piece->bAffectDynamicIndirectLighting = false;
		Piece->bAffectDistanceFieldLighting = false;
		Piece->bVisibleInRayTracing = false;
		Piece->SetVisibility(false);
		Piece->SetupAttachment(&Hull, Bone);
		Piece->SetRelativeTransform(Place);
		Piece->RegisterComponent();
		Piece->CreateMeshSection(0, Points, Triangles, Normals, Texels, TArray<FColor>(), Tangents, false);
		Piece->SetMaterial(0, Hull.GetMaterial(0));
		return Piece;
	}
}

bool UGTPCarTrimSubsystem::ShouldCreateSubsystem(UObject* Outer) const
{
	const UWorld* World = Cast<UWorld>(Outer);
	return World && World->IsGameWorld() && Super::ShouldCreateSubsystem(Outer);
}

void UGTPCarTrimSubsystem::Initialize(FSubsystemCollectionBase& Collection)
{
	Super::Initialize(Collection);
	int32 TyresSwitch = 1;
	int32 BadgesSwitch = 1;
	FParse::Value(FCommandLine::Get(), TEXT("CarTyres="), TyresSwitch);
	FParse::Value(FCommandLine::Get(), TEXT("CarBadges="), BadgesSwitch);
	FParse::Value(FCommandLine::Get(), TEXT("CarTrimNear="), NearMetres);
	bTyres = TyresSwitch != 0;
	bOvals = BadgesSwitch != 0;
	NearMetres = FMath::Clamp(NearMetres, 5.f, 150.f);
	GTP_TRACE(LogGTPCarTrim, TEXT("car trim: within %.0f m, treads all round the wheels %s, plain ovals over the badges %s"), NearMetres,
		bTyres ? TEXT("on") : TEXT("off (-CarTyres=0)"), bOvals ? TEXT("on") : TEXT("off (-CarBadges=0)"));
}

TStatId UGTPCarTrimSubsystem::GetStatId() const
{
	RETURN_QUICK_DECLARE_CYCLE_STAT(UGTPCarTrimSubsystem, STATGROUP_Tickables);
}

void UGTPCarTrimSubsystem::Tick(float DeltaTime)
{
	GTP_COST(CarTrim);
	Super::Tick(DeltaTime);
	NextLook -= DeltaTime;
	NextTold -= DeltaTime;
	UWorld* World = GetWorld();
	const APlayerController* Viewer = World ? World->GetFirstPlayerController() : nullptr;
	if (NextLook > 0.f || !Viewer || (!bTyres && !bOvals))
	{
		return;
	}
	NextLook = CarTrimEvery;
	FVector Eye = FVector::ZeroVector;
	FRotator Aim = FRotator::ZeroRotator;
	Viewer->GetPlayerViewPoint(Eye, Aim);
	int32 StillToMake = CarTrimAtOnce;
	int32 Wearing = 0;
	for (TActorIterator<AGTPVehicle> It(World); It; ++It)
	{
		AGTPVehicle* Car = *It;
		USkeletalMeshComponent* Hull = Car->GetMesh();
		if (!Hull)
		{
			continue;
		}
		FWorn* Worn = Cars.Find(Car);
		if (!Worn)
		{
			Worn = &Cars.Add(Car);
			const FString Name = Car->GetClass()->GetName();
			const std::vector<GTPCarTrim::FModel>& Models = GTPCarTrim::Models();
			for (int32 Index = 0; Index < static_cast<int32>(Models.size()); ++Index)
			{
				if (Name.Contains(ANSI_TO_TCHAR(Models[static_cast<size_t>(Index)].Match)))
				{
					Worn->Model = Index;
					break;
				}
			}
		}
		if (Worn->Model == INDEX_NONE)
		{
			continue;
		}
		const double Metres = FVector::Dist(Eye, Car->GetActorLocation()) / 100.0;
		const bool bShow = !Car->IsHidden() && Hull->IsVisible() && GTPCarTrim::IsShown(Worn->bShown, Metres, NearMetres);
		// Not while he looks from inside: what is then drawn of the car was chosen when he got in (GTPCabin.h).
		if (bShow && !Worn->bMade && StillToMake > 0 && !(Car->IsPlayersCar() && Car->IsInteriorView()))
		{
			--StillToMake;
			Make(*Car, *Hull, *Worn);
		}
		if (Worn->bMade)
		{
			Keep(*Hull, *Worn, bShow);
			Wearing += bShow ? 1 : 0;
		}
	}
	if (NextTold <= 0.f)
	{
		NextTold = 30.f;
		for (auto It = Cars.CreateIterator(); It; ++It)
		{
			if (!It->Key.IsValid())
			{
				It.RemoveCurrent();
			}
		}
		GTP_TRACE(LogGTPCarTrim, TEXT("car trim: %d car(s) wear it now, of %d in the city"), Wearing, Cars.Num());
	}
}

void UGTPCarTrimSubsystem::Make(AGTPVehicle& Car, USkeletalMeshComponent& Hull, FWorn& Worn)
{
	Worn.bMade = true;
	const USkeletalMesh* Mesh = Hull.GetSkeletalMeshAsset();
	if (!Mesh)
	{
		return;
	}
	const GTPCarTrim::FModel& Model = GTPCarTrim::Models()[static_cast<size_t>(Worn.Model)];
	FString Wheels;
	if (bTyres)
	{
		for (const TCHAR* const WheelName : CarTrimWheels)
		{
			const FName Bone(WheelName);
			if (Hull.GetBoneIndex(Bone) == INDEX_NONE)
			{
				Wheels += FString::Printf(TEXT(" %s NOT THERE"), WheelName);
				continue;
			}
			const FTransform AtRest(Mesh->GetComposedRefPoseMatrix(Bone));
			const FVector Middle = AtRest.GetLocation();
			// Where the wheel of the measured model is, a radius above the ground: another model would get a tread beside its wheels.
			if (FMath::Abs(Middle.Z - Model.Wheel.Radius) > 4.0 || FMath::Abs(Middle.Y) < 50.0)
			{
				Wheels += FString::Printf(TEXT(" %s NOT AS MEASURED (%.0f %.0f %.0f)"), WheelName, Middle.X, Middle.Y, Middle.Z);
				continue;
			}
			// In the car's axes about the middle of the wheel, said in those of its bone: it then turns and steers with it.
			const FTransform Place = FTransform(Middle).GetRelativeTransform(AtRest);
			Worn.Tyres.Add(AddTrim(Car, Hull, GTPCarTrim::Tread(Model.Wheel, Middle.Y > 0.0 ? 1.0 : -1.0), Bone, Place));
			Wheels += FString::Printf(TEXT(" (%.0f %.0f %.0f)"), Middle.X, Middle.Y, Middle.Z);
		}
	}
	if (bOvals)
	{
		for (const GTPCarTrim::FCover& Oval : Model.Covers)
		{
			Worn.Ovals.Add(AddTrim(Car, Hull, GTPCarTrim::Plate(Oval), NAME_None, FTransform(FVector(Oval.End * Oval.Edge, Oval.Right, Oval.Up))));
		}
	}
	bool bToldAlready = false;
	ToldModels.Add(Worn.Model, &bToldAlready);
	if (!bToldAlready)
	{
		GTP_TRACE(LogGTPCarTrim, TEXT("car trim: %s: %d tread(s), wheels at%s; %d plain oval(s) for %d badge(s); painted with %s"), *Car.GetClass()->GetName(),
			Worn.Tyres.Num(), Wheels.IsEmpty() ? TEXT(" none") : *Wheels, Worn.Ovals.Num(), static_cast<int32>(Model.Covers.size()), *GetNameSafe(Hull.GetMaterial(0)));
	}
}

void UGTPCarTrimSubsystem::Keep(const USkeletalMeshComponent& Hull, FWorn& Worn, bool bShow) const
{
	Worn.bShown = bShow;
	UMaterialInterface* Paint = Hull.GetMaterial(0);
	auto Wear = [Paint, bShow](UProceduralMeshComponent* Piece)
	{
		if (Piece && Piece->GetVisibleFlag() != bShow)
		{
			Piece->SetVisibility(bShow, false);
		}
		if (Piece && bShow && Piece->GetMaterial(0) != Paint)
		{
			Piece->SetMaterial(0, Paint);
		}
	};
	for (const TWeakObjectPtr<UProceduralMeshComponent>& Tyre : Worn.Tyres)
	{
		Wear(Tyre.Get());
	}
	const GTPCarTrim::FModel& Model = GTPCarTrim::Models()[static_cast<size_t>(Worn.Model)];
	for (int32 Index = 0; Index < Worn.Ovals.Num(); ++Index)
	{
		UProceduralMeshComponent* Piece = Worn.Ovals[Index].Get();
		Wear(Piece);
		if (!Piece || !bShow)
		{
			continue;
		}
		const GTPCarTrim::FCover& Oval = Model.Covers[static_cast<size_t>(Index)];
		const float Dent = Hull.GetMorphTarget(Oval.End > 0.0 ? FName(TEXT("Dent_Front")) : FName(TEXT("Dent_Rear")));
		const FVector Place(Oval.End * (Oval.Edge - GTPCarTrim::PushedIn(Dent, Model.Dents[static_cast<size_t>(Index)])), Oval.Right, Oval.Up);
		if (!Piece->GetRelativeLocation().Equals(Place, 0.05))
		{
			Piece->SetRelativeLocation(Place);
		}
	}
}
