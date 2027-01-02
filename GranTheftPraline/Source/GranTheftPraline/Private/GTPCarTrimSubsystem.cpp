#include "GTPCarTrimSubsystem.h"

#include "GTPCarTrim.h"
#include "GTPCost.h"
#include "GTPEnvironmentSubsystem.h"
#include "GTPLog.h"
#include "GTPVehicle.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/PlayerController.h"
#include "Materials/MaterialInstance.h"
#include "Materials/MaterialInstanceDynamic.h"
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
	constexpr int32 CarLampsAtOnce = 8;
	/** The same paint as the lenses of the traffic lights: its Emissive shines. */
	const TCHAR* const CarLampPaint = TEXT("/Game/Environment/City/PresquIle/Materials/M_City_Kit.M_City_Kit");
	const FLinearColor CarLampWhite(1.f, 0.93f, 0.82f);
	const FLinearColor CarLampRed(1.f, 0.02f, 0.01f);
	/** Against the headlights: the tail lights, and when it brakes. */
	constexpr float CarTailShare = 0.3f;
	constexpr float CarBrakeShare = 1.f;

	/** Of City Sample's paint for bulbs and reflectors: its lamps shine when told to. */
	bool IsLampPaint(const UMaterialInterface* Paint)
	{
		for (int32 Step = 0; Paint && Step < 8; ++Step)
		{
			if (Paint->GetName() == TEXT("MI_Veh_Light"))
			{
				return true;
			}
			const UMaterialInstance* Made = Cast<UMaterialInstance>(Paint);
			Paint = Made ? Made->Parent.Get() : nullptr;
		}
		return false;
	}
	const TCHAR* const CarTrimWheels[] = {TEXT("Phys_Wheel_FL"), TEXT("Phys_Wheel_FR"), TEXT("Phys_Wheel_BL"), TEXT("Phys_Wheel_BR")};

	void FillTrim(UProceduralMeshComponent& Piece, int32 Section, const GTPCarTrim::FMesh& Shape)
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
		Piece.CreateMeshSection(Section, Points, Triangles, Normals, Texels, TArray<FColor>(), Tangents, false);
	}

	UProceduralMeshComponent* AddTrim(AGTPVehicle& Car, USkeletalMeshComponent& Hull, const GTPCarTrim::FMesh& Shape, FName Bone, const FTransform& Place)
	{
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
		FillTrim(*Piece, 0, Shape);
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
	int32 GlassSwitch = 1;
	FParse::Value(FCommandLine::Get(), TEXT("CarTyres="), TyresSwitch);
	FParse::Value(FCommandLine::Get(), TEXT("CarBadges="), BadgesSwitch);
	FParse::Value(FCommandLine::Get(), TEXT("CarTrimNear="), NearMetres);
	FParse::Value(FCommandLine::Get(), TEXT("CarLamps="), GlassSwitch);
	FParse::Value(FCommandLine::Get(), TEXT("CarLampNear="), LampNearMetres);
	FParse::Value(FCommandLine::Get(), TEXT("CarLampGreys="), HeadlightGreys);
	bLamps = GlassSwitch != 0;
	LampNearMetres = FMath::Clamp(LampNearMetres, 10.f, 1000.f);
	HeadlightGreys = FMath::Clamp(HeadlightGreys, 0.f, 200.f);
	bTyres = TyresSwitch != 0;
	bOvals = BadgesSwitch != 0;
	NearMetres = FMath::Clamp(NearMetres, 5.f, 150.f);
	GTP_TRACE(LogGTPCarTrim, TEXT("car trim: within %.0f m, treads all round the wheels %s, plain ovals over the badges %s"), NearMetres,
		bTyres ? TEXT("on") : TEXT("off (-CarTyres=0)"), bOvals ? TEXT("on") : TEXT("off (-CarBadges=0)"));
	const FString Glasses = bLamps ? FString::Printf(TEXT("lit at night within %.0f m, headlights %.0f middle greys"), LampNearMetres, HeadlightGreys)
		: FString(TEXT("as painted (-CarLamps=0)"));
	GTP_TRACE(LogGTPCarTrim, TEXT("car trim: glasses of the lamps %s"), *Glasses);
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
	if (NextLook > 0.f || !Viewer || (!bTyres && !bOvals && !bLamps))
	{
		return;
	}
	NextLook = CarTrimEvery;
	FVector Eye = FVector::ZeroVector;
	FRotator Aim = FRotator::ZeroRotator;
	Viewer->GetPlayerViewPoint(Eye, Aim);
	int32 StillToMake = CarTrimAtOnce;
	int32 Wearing = 0;
	const UGTPEnvironmentSubsystem* Hour = bLamps ? World->GetSubsystem<UGTPEnvironmentSubsystem>() : nullptr;
	const bool bLampTime = Hour && Hour->AreCarLampsLit() && KeepLampPaint(*Hour);
	int32 LampsToMake = CarLampsAtOnce;
	int32 Shining = 0;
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
		const double Metres = FVector::Dist(Eye, Car->GetActorLocation()) / 100.0;
		if (Worn->Model == INDEX_NONE)
		{
			Worn->bLampsShown = Hour && Hour->AreCarLampsLit() && !Car->IsHidden() && !Car->IsWrecked() && GTPCarTrim::IsShown(Worn->bLampsShown, Metres, LampNearMetres);
			KeepOwnLamps(*Car, *Worn, Worn->bLampsShown ? Hour->GetGreyNits(HeadlightGreys) : 0.f, Worn->bLampsShown && Hour->IsBrakeShown(Car));
			Shining += Worn->bLampsShown && Worn->OwnLamps.Num() > 0 ? 1 : 0;
			continue;
		}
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
		const bool bLit = bLampTime && !Car->IsHidden() && Hull->IsVisible() && !Car->IsWrecked() && GTPCarTrim::IsShown(Worn->bLampsShown, Metres, LampNearMetres)
			&& !(Car->IsPlayersCar() && Car->IsInteriorView());
		if (bLit && !Worn->Lamps.IsValid() && LampsToMake > 0)
		{
			--LampsToMake;
			MakeLamps(*Car, *Hull, *Worn);
		}
		if (Worn->Lamps.IsValid())
		{
			KeepLamps(*Hull, *Worn, bLit, bLit && Hour->IsBrakeShown(Car), Metres);
			Shining += bLit ? 1 : 0;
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
		GTP_TRACE(LogGTPCarTrim, TEXT("car trim: %d car(s) wear it now, %d with lit lamps, of %d in the city"), Wearing, Shining, Cars.Num());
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

bool UGTPCarTrimSubsystem::KeepLampPaint(const UGTPEnvironmentSubsystem& Hour)
{
	if (LampPaints.Num() == 0)
	{
		UMaterialInterface* Paint = LoadObject<UMaterialInterface>(nullptr, CarLampPaint);
		if (!Paint)
		{
			GTP_TRACE(LogGTPCarTrim, TEXT("car trim: %s NOT THERE, the lamps do not shine"), CarLampPaint);
			bLamps = false;
			return false;
		}
		for (int32 Index = 0; Index < 3; ++Index)
		{
			LampPaints.Add(UMaterialInstanceDynamic::Create(Paint, this));
		}
	}
	const float Glow = Hour.GetLampGlow(HeadlightGreys);
	if (FMath::Abs(Glow - LampGlowNow) > 0.05f * FMath::Max(Glow, KINDA_SMALL_NUMBER))
	{
		LampGlowNow = Glow;
		LampPaints[0]->SetVectorParameterValue(TEXT("BaseColor"), CarLampWhite * 0.5f);
		LampPaints[0]->SetVectorParameterValue(TEXT("Emissive"), CarLampWhite * Glow);
		LampPaints[1]->SetVectorParameterValue(TEXT("BaseColor"), CarLampRed * 0.1f);
		LampPaints[1]->SetVectorParameterValue(TEXT("Emissive"), CarLampRed * (Glow * CarTailShare));
		LampPaints[2]->SetVectorParameterValue(TEXT("BaseColor"), CarLampRed * 0.1f);
		LampPaints[2]->SetVectorParameterValue(TEXT("Emissive"), CarLampRed * (Glow * CarBrakeShare));
	}
	return true;
}

void UGTPCarTrimSubsystem::MakeLamps(AGTPVehicle& Car, USkeletalMeshComponent& Hull, FWorn& Worn) const
{
	const GTPCarTrim::FModel& Model = GTPCarTrim::Models()[static_cast<size_t>(Worn.Model)];
	if (Model.Lamps.size() != 2 || LampPaints.Num() < 2)
	{
		return;
	}
	UProceduralMeshComponent* Piece = AddTrim(Car, Hull, GTPCarTrim::LitGlass(Model.Lamps[0]), NAME_None, FTransform::Identity);
	FillTrim(*Piece, 1, GTPCarTrim::LitGlass(Model.Lamps[1]));
	Piece->SetMaterial(0, LampPaints[0]);
	Piece->SetMaterial(1, LampPaints[1]);
	Worn.Lamps = Piece;
}

void UGTPCarTrimSubsystem::KeepLamps(const USkeletalMeshComponent& Hull, FWorn& Worn, bool bShow, bool bBraking, double Metres) const
{
	Worn.bLampsShown = bShow;
	UProceduralMeshComponent* Piece = Worn.Lamps.Get();
	if (!Piece)
	{
		return;
	}
	if (Piece->GetVisibleFlag() != bShow)
	{
		Piece->SetVisibility(bShow, false);
	}
	if (!bShow || LampPaints.Num() < 3)
	{
		return;
	}
	const FName Dents[] = {FName(TEXT("Dent_Front")), FName(TEXT("Dent_Rear"))};
	for (int32 End = 0; End < 2; ++End)
	{
		const bool bWhole = Hull.GetMorphTarget(Dents[End]) < static_cast<float>(GTPCarTrim::LampBreaksAt);
		if (Piece->IsMeshSectionVisible(End) != bWhole)
		{
			Piece->SetMeshSectionVisible(End, bWhole);
		}
	}
	UMaterialInterface* Tail = LampPaints[bBraking ? 2 : 1];
	if (Piece->GetMaterial(1) != Tail)
	{
		Piece->SetMaterial(1, Tail);
	}
	const FVector Stretch(GTPCarTrim::LampStretch(Metres), 1.0, 1.0);
	if (!Piece->GetRelativeScale3D().Equals(Stretch, 0.001))
	{
		Piece->SetRelativeScale3D(Stretch);
	}
}

void UGTPCarTrimSubsystem::KeepOwnLamps(const AGTPVehicle& Car, FWorn& Worn, float Nits, bool bBraking)
{
	if (!Worn.bLookedForOwnLamps)
	{
		if (Nits <= 0.f)
		{
			return;
		}
		Worn.bLookedForOwnLamps = true;
		for (const TObjectPtr<USkeletalMeshComponent>& LookPart : Car.GetLookComponents())
		{
			if (!LookPart)
			{
				continue;
			}
			for (int32 Slot = 0; Slot < LookPart->GetNumMaterials(); ++Slot)
			{
				UMaterialInterface* Paint = LookPart->GetMaterial(Slot);
				if (IsLampPaint(Paint))
				{
					Worn.OwnLamps.Add(LookPart->CreateDynamicMaterialInstance(Slot, Paint));
				}
			}
		}
		GTP_TRACE(LogGTPCarTrim, TEXT("car trim: %s: %d paint(s) of its own lamps lit"), *Car.GetClass()->GetName(), Worn.OwnLamps.Num());
	}
	if (FMath::Abs(Nits - Worn.OwnNits) <= 0.05f * Nits && bBraking == Worn.bOwnBraking)
	{
		return;
	}
	Worn.OwnNits = Nits;
	Worn.bOwnBraking = bBraking;
	const float On = Nits > 0.f ? 1.f : 0.f;
	for (const TWeakObjectPtr<UMaterialInstanceDynamic>& Each : Worn.OwnLamps)
	{
		if (UMaterialInstanceDynamic* Paint = Each.Get())
		{
			Paint->SetScalarParameterValue(TEXT("Headlight Amt LE"), On);
			Paint->SetScalarParameterValue(TEXT("Headlight Brightness LE"), Nits);
			Paint->SetScalarParameterValue(TEXT("Run Amt LE"), On);
			Paint->SetScalarParameterValue(TEXT("Run Brightness LE"), Nits * CarTailShare);
			Paint->SetScalarParameterValue(TEXT("Brake Amt LE"), bBraking ? 1.f : 0.f);
			Paint->SetScalarParameterValue(TEXT("Brake Brightness LE"), Nits * CarBrakeShare);
		}
	}
}
