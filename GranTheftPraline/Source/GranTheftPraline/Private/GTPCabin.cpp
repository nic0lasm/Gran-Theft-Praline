#include "GTPCabin.h"

#include "GTPCost.h"
#include "GTPLog.h"
#include "GTPVehicle.h"
#include "GTPWeapon.h"
#include "Components/MeshComponent.h"
#include "Components/PrimitiveComponent.h"
#include "Components/SceneComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "Engine/StaticMesh.h"
#include "GameFramework/Character.h"
#include "GameFramework/PlayerController.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Materials/MaterialInterface.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "ReferenceSkeleton.h"
#include "UObject/Package.h"
#include "UObject/UObjectGlobals.h"

DEFINE_LOG_CATEGORY_STATIC(LogGTPCabin, Log, All);

namespace
{
	bool CabinSwitch(const TCHAR* Name)
	{
		int32 Switch = 1;
		FParse::Value(FCommandLine::Get(), Name, Switch);
		return Switch != 0;
	}

	/** The body and the doors go round this cabin (-CabinShell=0: none). */
	bool TakesShell(const FGTPCabinSpec& Spec)
	{
		static const bool bShell = CabinSwitch(TEXT("CabinShell="));
		return bShell && !Spec.Body.IsNull() && !Spec.DoorLeft.IsNull() && !Spec.DoorRight.IsNull();
	}

	GTPSeatPose::FVec ToSeat(const FVector& V)
	{
		return {V.X, V.Y, V.Z};
	}

	GTPSeatPose::FBone ToSeat(const FTransform& T)
	{
		const FQuat Q = T.GetRotation();
		return {ToSeat(T.GetLocation()), {Q.X, Q.Y, Q.Z, Q.W}};
	}

	FTransform FromSeat(const GTPSeatPose::FBone& B)
	{
		return FTransform(FQuat(B.Q.X, B.Q.Y, B.Q.Z, B.Q.W), FVector(B.P.X, B.P.Y, B.P.Z));
	}

	GTPSeatPose::FRig SeatRigOf(const FReferenceSkeleton& Skeleton)
	{
		auto Find = [&Skeleton](const FString& Name) { return Skeleton.FindBoneIndex(FName(*Name)); };
		GTPSeatPose::FRig Rig;
		Rig.Pelvis = Find(TEXT("pelvis"));
		Rig.Neck = Find(TEXT("neck_01"));
		Rig.Head = Find(TEXT("head"));
		const TCHAR* const Fingers[] = {TEXT("index"), TEXT("middle"), TEXT("ring"), TEXT("pinky")};
		for (int32 Side = 0; Side < 2; ++Side)
		{
			const TCHAR* const End = Side == 0 ? TEXT("_l") : TEXT("_r");
			Rig.UpperArm[Side] = Find(FString(TEXT("upperarm")) + End);
			Rig.LowerArm[Side] = Find(FString(TEXT("lowerarm")) + End);
			Rig.Hand[Side] = Find(FString(TEXT("hand")) + End);
			Rig.Thigh[Side] = Find(FString(TEXT("thigh")) + End);
			Rig.Calf[Side] = Find(FString(TEXT("calf")) + End);
			Rig.Foot[Side] = Find(FString(TEXT("foot")) + End);
			for (int32 Finger = 0; Finger < 4; ++Finger)
			{
				for (int32 Joint = 0; Joint < 3; ++Joint)
				{
					Rig.Finger[Side][Finger][Joint] = Find(FString::Printf(TEXT("%s_0%d%s"), Fingers[Finger], Joint + 1, End));
				}
			}
		}
		return Rig;
	}
}

UGTPCabinComponent::UGTPCabinComponent()
{
	PrimaryComponentTick.bCanEverTick = true;
}

void UGTPCabinComponent::Refresh(AGTPVehicle* Car, bool bMake)
{
	static const bool bOn = CabinSwitch(TEXT("CabinView="));
	if (!Car || !bOn)
	{
		return;
	}
	UGTPCabinComponent* Cabin = Car->FindComponentByClass<UGTPCabinComponent>();
	if (Cabin && !Cabin->IsComponentTickEnabled())
	{
		// Made ahead (Prepare), it slept until now.
		Cabin->SetComponentTickEnabled(true);
	}
	if (!Cabin && bMake && Cast<APlayerController>(Car->GetController()))
	{
		Cabin = NewObject<UGTPCabinComponent>(Car, TEXT("GTPCabin"));
		Cabin->RegisterComponent();
		Cabin->Choose();
	}
	if (Cabin)
	{
		Cabin->Update();
	}
}

void UGTPCabinComponent::Prepare(AGTPVehicle* Car)
{
	static const bool bOn = CabinSwitch(TEXT("CabinView=")) && CabinSwitch(TEXT("CabinAhead="));
	if (!bOn || !Car || Car->FindComponentByClass<UGTPCabinComponent>())
	{
		return;
	}
	UGTPCabinComponent* Cabin = NewObject<UGTPCabinComponent>(Car, TEXT("GTPCabin"));
	Cabin->bAhead = true;
	Cabin->RegisterComponent();
	Cabin->Choose();
}

void UGTPCabinComponent::TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction)
{
	GTP_COST(Cabin);
	Super::TickComponent(DeltaTime, TickType, ThisTickFunction);
	Update();
	const AGTPVehicle* Car = Cast<AGTPVehicle>(GetOwner());
	SeatedSeconds = Seated.IsValid() && bInsideShown ? SeatedSeconds + DeltaTime : 0.f;
	if (!bTold && Car && SeatedSeconds > 1.f)
	{
		// Measured on what is drawn, a second later: is he where the camera and the wheel expect him?
		bTold = true;
		const USkeletalMeshComponent* Drawn = Body.Get();
		const FTransform Place = Car->GetMesh()->GetComponentTransform();
		const FVector HeadBone = Drawn ? Place.InverseTransformPosition(Drawn->GetSocketLocation(TEXT("head"))) : FVector::ZeroVector;
		const FVector HandL = Drawn ? Place.InverseTransformPosition(Drawn->GetSocketLocation(TEXT("hand_l"))) : FVector::ZeroVector;
		const FVector HandR = Drawn ? Place.InverseTransformPosition(Drawn->GetSocketLocation(TEXT("hand_r"))) : FVector::ZeroVector;
		GTP_TRACE(LogGTPCabin, TEXT("cabin: driver in %s: %s, head bone %.0f cm from the eyes (11 expected), wrists %.0f and %.0f cm from the middle of the wheel (15 to 26 expected), %.1f cm short of the rim, %d part(s) of the head hidden"),
			*Car->GetClass()->GetName(), Drawn ? (Sitter.IsSet() ? TEXT("seated") : TEXT("NOT SEATED, bones missing")) : TEXT("NO BODY FOUND"),
			FVector::Dist(HeadBone, Eyes), FVector::Dist(HandL, WheelMiddle), FVector::Dist(HandR, WheelMiddle), ShortOfRim, HiddenHead.Num());
	}
}

void UGTPCabinComponent::EndPlay(const EEndPlayReason::Type EndPlayReason)
{
	ShowInside(false);
	DropDriver();
	Super::EndPlay(EndPlayReason);
}

void UGTPCabinComponent::Update()
{
	const AGTPVehicle* Car = Cast<AGTPVehicle>(GetOwner());
	if (!Car)
	{
		return;
	}
	const bool bDriven = Cast<APlayerController>(Car->GetController()) != nullptr;
	if (bDriven && !Seated.IsValid())
	{
		TakeDriver();
	}
	if (Seated.IsValid() && Seated->GetAttachParentActor() != Car)
	{
		Leave(Seated.Get());
	}
	if (!Seated.IsValid() && GiveBackLeft == 0 && PoseHandle.IsValid())
	{
		DropDriver();
	}
	const bool bInside = bDriven && Car->IsInteriorView() && !Car->IsLookingBehind();
	if (!bBuilt && (bInside || (bAhead && StillToRead == 0)))
	{
		Build();
	}
	if (bAhead && bBuilt && !bDriven && !Seated.IsValid() && !PoseHandle.IsValid())
	{
		// Ready, and nobody in it: nothing to do until somebody drives (Refresh).
		SetComponentTickEnabled(false);
		return;
	}
	if (bInside != bInsideShown)
	{
		ShowInside(bInside);
	}
	// Each frame: the hero's parts are shown again now and then after a respawn (AGTPGameMode::ApplyPlayerVisual).
	HideHead(bInside && Seated.IsValid());
	if (bInside)
	{
		TurnWheel();
	}
}

void UGTPCabinComponent::Choose()
{
	const AGTPVehicle* Car = Cast<AGTPVehicle>(GetOwner());
	if (bChosen || !Car)
	{
		return;
	}
	bChosen = true;
	// Until the cabin is there: the usual place, and a wheel in front of it for the hands.
	Eyes = Car->GetInteriorEyes();
	const FString Name = Car->GetClass()->GetName();
	Chosen = Cabins.IndexOfByPredicate([&Name](const FGTPCabinSpec& Spec) { return !Spec.Match.IsEmpty() && Name.Contains(Spec.Match); });
	if (Chosen != INDEX_NONE && !Cabins[Chosen].Eyes.IsZero())
	{
		Eyes.X = Cabins[Chosen].Eyes.X;
		Eyes.Z = Cabins[Chosen].Eyes.Z;
	}
	WheelMiddle = Eyes - EyesFromWheel;
	static const bool bMeshes = CabinSwitch(TEXT("CabinMesh="));
	if (Chosen == INDEX_NONE || !bMeshes)
	{
		GTP_TRACE(LogGTPCabin, TEXT("cabin: %s for %s"), bMeshes ? TEXT("NONE NAMED in DefaultGame.ini") : TEXT("none (-CabinMesh=0)"), *Name);
		Chosen = INDEX_NONE;
		return;
	}
	TArray<FSoftObjectPath> Ahead = {Cabins[Chosen].Frame, Cabins[Chosen].Wheel};
	if (TakesShell(Cabins[Chosen]))
	{
		Ahead.Append({Cabins[Chosen].Body, Cabins[Chosen].DoorLeft, Cabins[Chosen].DoorRight});
	}
	for (const FSoftObjectPath& Path : Ahead)
	{
		if (Path.IsValid() && !Path.ResolveObject())
		{
			++StillToRead;
			LoadPackageAsync(Path.GetLongPackageName(), FLoadPackageAsyncDelegate::CreateWeakLambda(this,
				[this, Path](const FName&, UPackage*, EAsyncLoadingResult::Type)
				{
					--StillToRead;
					if (UObject* Read = bBuilt ? nullptr : Path.ResolveObject())
					{
						Kept.Add(Read);
					}
				}));
		}
	}
}

void UGTPCabinComponent::Build()
{
	AGTPVehicle* Car = Cast<AGTPVehicle>(GetOwner());
	USkeletalMeshComponent* Hull = Car ? Car->GetMesh() : nullptr;
	if (bBuilt || !Hull)
	{
		return;
	}
	bBuilt = true;
	FString Told = TEXT("no cabin");
	if (Chosen != INDEX_NONE)
	{
		const FGTPCabinSpec& Spec = Cabins[Chosen];
		UStaticMesh* FrameMesh = Cast<UStaticMesh>(Spec.Frame.TryLoad());
		UStaticMesh* WheelMesh = Cast<UStaticMesh>(Spec.Wheel.TryLoad());
		const double Scale = FMath::Max(0.1, static_cast<double>(Spec.Scale));
		if (WheelMesh)
		{
			// The wheel is modelled at its place in its own car, a disc that leans: its box gives its middle, its radius
			// and how much it leans.
			const FBoxSphereBounds Box = WheelMesh->GetBounds();
			const FVector Middle = Box.Origin * Scale;
			const double Across = FMath::Max(1.0, 2.0 * Box.BoxExtent.Y);
			WheelTiltDeg = static_cast<float>(FMath::RadiansToDegrees(FMath::Asin(FMath::Clamp((2.0 * Box.BoxExtent.X - 3.0) / Across, 0.15, 0.6))));
			WheelRadius = static_cast<float>(Box.BoxExtent.Y * Scale - 1.4);
			CabinPlace = Spec.Eyes.IsZero() ? FVector::ZeroVector
				: FVector(Spec.Eyes.X - EyesFromWheel.X - Middle.X, 0.0, Spec.Eyes.Z - EyesFromWheel.Z - Middle.Z);
			WheelMiddle = CabinPlace + Middle;
			Eyes = WheelMiddle + EyesFromWheel;
		}
		auto Add = [this, Car, Hull, Scale](UStaticMesh* Mesh, const TCHAR* Name) -> UStaticMeshComponent*
		{
			if (!Mesh)
			{
				return nullptr;
			}
			UStaticMeshComponent* Part = NewObject<UStaticMeshComponent>(Car, Name, RF_Transient);
			Part->SetStaticMesh(Mesh);
			Part->SetupAttachment(Hull);
			Part->SetRelativeLocation(CabinPlace);
			Part->SetRelativeScale3D(FVector(Scale));
			Part->SetCollisionEnabled(ECollisionEnabled::NoCollision);
			Part->SetGenerateOverlapEvents(false);
			Part->SetCanEverAffectNavigation(false);
			// The band of the police livery is projected through the whole car: not on its inside.
			Part->bReceivesDecals = false;
			Part->SetHiddenInGame(true);
			Part->RegisterComponent();
			return Part;
		};
		FramePart = Add(FrameMesh, TEXT("GTPCabinFrame"));
		WheelPart = Add(WheelMesh, TEXT("GTPCabinWheel"));
		FString Round = TEXT("the car's own");
		if (TakesShell(Spec))
		{
			UStaticMesh* BodyMesh = Cast<UStaticMesh>(Spec.Body.TryLoad());
			UStaticMesh* LeftMesh = Cast<UStaticMesh>(Spec.DoorLeft.TryLoad());
			UStaticMesh* RightMesh = Cast<UStaticMesh>(Spec.DoorRight.TryLoad());
			if (FrameMesh && BodyMesh && LeftMesh && RightMesh)
			{
				ShellParts.Add(Add(BodyMesh, TEXT("GTPCabinBody")));
				ShellParts.Add(Add(LeftMesh, TEXT("GTPCabinDoorLeft")));
				ShellParts.Add(Add(RightMesh, TEXT("GTPCabinDoorRight")));
				static const bool bLight = CabinSwitch(TEXT("CabinLight="));
				for (UStaticMeshComponent* Part : ShellParts)
				{
					// Like the car's own shell while the cabin shows (ShowInside).
					Part->SetCastShadow(!bLight);
					Part->bAffectDynamicIndirectLighting = !bLight;
					Part->bAffectDistanceFieldLighting = !bLight;
					Part->bVisibleInRayTracing = !bLight;
					Part->MarkRenderStateDirty();
				}
				const int32 Painted = PaintShell(Spec.Paint);
				const FBox Outside = BodyMesh->GetBoundingBox();
				Round = FString::Printf(TEXT("%s and its doors, top %.0f cm over the eyes, front at %.0f, %d slot(s) painted"), *BodyMesh->GetName(),
					CabinPlace.Z + Outside.Max.Z * Scale - Eyes.Z, CabinPlace.X + Outside.Max.X * Scale, Painted);
			}
			else
			{
				Round = FString::Printf(TEXT("NOT LOADED (body %d, doors %d %d)"), BodyMesh ? 1 : 0, LeftMesh ? 1 : 0, RightMesh ? 1 : 0);
			}
		}
		GTP_TRACE(LogGTPCabin, TEXT("cabin: round it, %s"), *Round);
		const FBox Room = FrameMesh ? FrameMesh->GetBoundingBox() : FBox(ForceInit);
		Told = FString::Printf(TEXT("frame %s, wheel %s, scale %.2f, cabin from (%.0f, %.0f, %.0f) to (%.0f, %.0f, %.0f), roof %.0f cm over the eyes"),
			FrameMesh ? *FrameMesh->GetName() : TEXT("NOT LOADED"), WheelMesh ? *WheelMesh->GetName() : TEXT("NOT LOADED"), Scale,
			CabinPlace.X + Room.Min.X * Scale, CabinPlace.Y + Room.Min.Y * Scale, CabinPlace.Z + Room.Min.Z * Scale,
			CabinPlace.X + Room.Max.X * Scale, CabinPlace.Y + Room.Max.Y * Scale, CabinPlace.Z + Room.Max.Z * Scale,
			CabinPlace.Z + Room.Max.Z * Scale - Eyes.Z);
	}
	FString Given;
	TArray<FString> Three;
	if (FParse::Value(FCommandLine::Get(), TEXT("CabinEyes="), Given, false) && Given.ParseIntoArray(Three, TEXT(",")) == 3)
	{
		Eyes = FVector(FCString::Atof(*Three[0]), FCString::Atof(*Three[1]), FCString::Atof(*Three[2]));
	}
	Kept.Reset(); // the parts hold them now
	Car->SetInteriorEyes(Eyes);
	GTP_TRACE(LogGTPCabin, TEXT("cabin: %s%s: %s; eyes at (%.0f, %.0f, %.0f), wheel at (%.0f, %.0f, %.0f), radius %.1f cm, leaning %.0f degrees"),
		*Car->GetClass()->GetName(), Car->GetController() ? TEXT("") : TEXT(", before anybody drives it"), *Told, Eyes.X, Eyes.Y, Eyes.Z, WheelMiddle.X, WheelMiddle.Y, WheelMiddle.Z, WheelRadius, WheelTiltDeg);
}

void UGTPCabinComponent::ShowInside(bool bInside)
{
	const AGTPVehicle* Car = Cast<AGTPVehicle>(GetOwner());
	bInsideShown = bInside;
	TArray<UStaticMeshComponent*, TInlineAllocator<5>> Inside = {FramePart.Get(), WheelPart.Get()};
	for (UStaticMeshComponent* Part : ShellParts)
	{
		Inside.Add(Part);
	}
	for (UStaticMeshComponent* Part : Inside)
	{
		if (Part)
		{
			Part->SetHiddenInGame(!bInside);
		}
	}
	// Our cars have painted windows: closed boxes for the light. While the cabin shows, it alone holds the light back,
	// through its own openings; the shell is still drawn (the bonnet, the mirrors).
	if (bInside && Car && FramePart && Shell.Num() == 0)
	{
		TArray<UPrimitiveComponent*> Parts;
		Car->GetComponents<UPrimitiveComponent>(Parts);
		for (UPrimitiveComponent* Part : Parts)
		{
			if (!Part || IsCabinPart(Part) || !Part->IsA<UMeshComponent>())
			{
				continue;
			}
			FShell& Was = Shell.AddDefaulted_GetRef();
			Was.Part = Part;
			Was.bShadow = Part->CastShadow != 0;
			Was.bIndirect = Part->bAffectDynamicIndirectLighting != 0;
			Was.bDistanceField = Part->bAffectDistanceFieldLighting != 0;
			Was.bRayTraced = Part->bVisibleInRayTracing != 0;
			Part->bAffectDynamicIndirectLighting = false;
			Part->bAffectDistanceFieldLighting = false;
			Part->bVisibleInRayTracing = false;
			Part->SetCastShadow(false);
			Part->MarkRenderStateDirty();
		}
	}
	else if (!bInside)
	{
		for (const FShell& Was : Shell)
		{
			if (UPrimitiveComponent* Part = Was.Part.Get())
			{
				Part->bAffectDynamicIndirectLighting = Was.bIndirect;
				Part->bAffectDistanceFieldLighting = Was.bDistanceField;
				Part->bVisibleInRayTracing = Was.bRayTraced;
				Part->SetCastShadow(Was.bShadow);
				Part->MarkRenderStateDirty();
			}
		}
		Shell.Reset();
	}
	HideOutside(bInside);
}

void UGTPCabinComponent::HideOutside(bool bHide)
{
	for (const TWeakObjectPtr<UPrimitiveComponent>& Was : HiddenOutside)
	{
		if (UPrimitiveComponent* Part = Was.Get())
		{
			Part->SetHiddenInGame(false, false);
		}
	}
	HiddenOutside.Reset();
	const AGTPVehicle* Car = Cast<AGTPVehicle>(GetOwner());
	if (!bHide || !Car)
	{
		return;
	}
	static const bool bGlassToo = CabinSwitch(TEXT("CabinGlass="));
	static const FName GlassTag(TEXT("Glass"));
	TInlineComponentArray<UMeshComponent*> Parts;
	Car->GetComponents(Parts);
	// The body and the doors are there: nothing of the shell is of use. Its physics do not need it drawn.
	const bool bAll = ShellParts.Num() > 0;
	for (UMeshComponent* Part : Parts)
	{
		if (Part && !IsCabinPart(Part) && (bAll || (bGlassToo && Part->ComponentHasTag(GlassTag))) && !Part->bHiddenInGame)
		{
			// Not SetVisibility: that is how a broken pane goes (AGTPVehicle::BreakGlass), and it must not come back.
			Part->SetHiddenInGame(true, false);
			HiddenOutside.Add(Part);
		}
	}
	GTP_TRACE(LogGTPCabin, TEXT("cabin: %d part(s) made for the outside not drawn from inside"), HiddenOutside.Num());
}

bool UGTPCabinComponent::IsCabinPart(const UPrimitiveComponent* Part) const
{
	return Part == FramePart.Get() || Part == WheelPart.Get()
		|| ShellParts.ContainsByPredicate([Part](const TObjectPtr<UStaticMeshComponent>& Each) { return Each.Get() == Part; });
}

int32 UGTPCabinComponent::PaintShell(const FLinearColor& Paint)
{
	static const FName PaintSlot(TEXT("veh_carPaint"));
	int32 Painted = 0;
	if (Paint.A <= 0.f)
	{
		return Painted;
	}
	for (UStaticMeshComponent* Part : ShellParts)
	{
		for (const FName& Name : Part->GetMaterialSlotNames())
		{
			const int32 Slot = Name.ToString().StartsWith(PaintSlot.ToString()) ? Part->GetMaterialIndex(Name) : INDEX_NONE;
			if (Slot == INDEX_NONE || !Part->GetMaterial(Slot))
			{
				continue;
			}
			if (UMaterialInstanceDynamic* Coat = Part->CreateDynamicMaterialInstance(Slot))
			{
				// An alpha of 1: this colour, not the looked-up one (GTPCarPaint.h).
				Coat->SetVectorParameterValue(TEXT("BaseColor"), FLinearColor(Paint.R, Paint.G, Paint.B, 1.f));
				++Painted;
			}
		}
	}
	return Painted;
}

void UGTPCabinComponent::HideHead(bool bHide)
{
	if (!bHide)
	{
		for (const TWeakObjectPtr<UPrimitiveComponent>& Was : HiddenHead)
		{
			if (UPrimitiveComponent* Part = Was.Get())
			{
				Part->SetHiddenInGame(false, false);
			}
		}
		HiddenHead.Reset();
		return;
	}
	const USkeletalMeshComponent* Drawn = Body.Get();
	const AActor* Look = Drawn ? Drawn->GetOwner() : nullptr;
	if (!Look)
	{
		return;
	}
	// The face, and the hair, brows and beard that hang from it.
	static const FName FaceName(TEXT("Face"));
	TInlineComponentArray<USkeletalMeshComponent*> Skins;
	Look->GetComponents(Skins);
	for (USkeletalMeshComponent* Skin : Skins)
	{
		if (!Skin || Skin->GetFName() != FaceName)
		{
			continue;
		}
		TArray<USceneComponent*> Parts;
		Skin->GetChildrenComponents(true, Parts);
		Parts.Add(Skin);
		for (USceneComponent* Each : Parts)
		{
			UPrimitiveComponent* Part = Cast<UPrimitiveComponent>(Each);
			if (Part && !Part->bHiddenInGame)
			{
				Part->SetHiddenInGame(true, false);
				HiddenHead.AddUnique(Part);
			}
		}
	}
}

GTPSeatPose::FWheel UGTPCabinComponent::WheelNow() const
{
	const AGTPVehicle* Car = Cast<AGTPVehicle>(GetOwner());
	const double Lean = FMath::DegreesToRadians(static_cast<double>(WheelTiltDeg));
	GTPSeatPose::FWheel Rim;
	Rim.Centre = ToSeat(WheelMiddle);
	Rim.Towards = {-FMath::Cos(Lean), 0.0, FMath::Sin(Lean)};
	Rim.Radius = WheelRadius;
	Rim.TurnRad = Car ? FMath::DegreesToRadians(static_cast<double>(Car->GetSteeringHand() * WheelLockDeg)) : 0.0;
	return Rim;
}

void UGTPCabinComponent::TurnWheel()
{
	if (!WheelPart)
	{
		return;
	}
	const GTPSeatPose::FWheel Rim = WheelNow();
	const GTPSeatPose::FTurn Turned = GTPSeatPose::About(Rim.Towards, Rim.TurnRad);
	const FQuat Turn(Turned.X, Turned.Y, Turned.Z, Turned.W);
	const FVector Middle = WheelMiddle - CabinPlace;
	WheelPart->SetRelativeLocationAndRotation(WheelMiddle - Turn.RotateVector(Middle), Turn);
}

void UGTPCabinComponent::TakeDriver()
{
	static const bool bOn = CabinSwitch(TEXT("DriverPose="));
	const AGTPVehicle* Car = Cast<AGTPVehicle>(GetOwner());
	ACharacter* Character = Car ? Car->GetDriver() : nullptr;
	USkeletalMeshComponent* Own = Character ? Character->GetMesh() : nullptr;
	if (!Own || Character->GetAttachParentActor() != Car)
	{
		return;
	}
	DropDriver();
	Seated = Character;
	// The player visual's body hangs from the pawn's hidden mesh (AGTPGameMode::ApplyPlayerVisual).
	TArray<USceneComponent*> Children;
	Own->GetChildrenComponents(false, Children);
	for (USceneComponent* Child : Children)
	{
		USkeletalMeshComponent* Skin = Cast<USkeletalMeshComponent>(Child);
		if (Skin && Skin->GetSkeletalMeshAsset() && Skin->IsVisible() && !Skin->LeaderPoseComponent.IsValid() && Skin->GetBoneIndex(TEXT("hand_l")) != INDEX_NONE)
		{
			Body = Skin;
			break;
		}
	}
	USkeletalMeshComponent* Drawn = Body.Get();
	if (!Drawn)
	{
		return;
	}
	const USkeletalMesh* Asset = Drawn->GetSkeletalMeshAsset();
	if (RestOf.Get() != Asset)
	{
		RestOf = Asset;
		const FReferenceSkeleton& Skeleton = Asset->GetRefSkeleton();
		const TArray<FTransform>& Local = Skeleton.GetRefBonePose();
		TArray<FTransform> Whole;
		std::vector<GTPSeatPose::FBone> Rest;
		std::vector<int> Parents;
		for (int32 Bone = 0; Bone < Local.Num(); ++Bone)
		{
			const int32 Parent = Skeleton.GetParentIndex(Bone);
			Whole.Add(Parent == INDEX_NONE ? Local[Bone] : Local[Bone] * Whole[Parent]);
			Rest.push_back(ToSeat(Whole.Last()));
			Parents.push_back(Parent);
		}
		Sitter.Set(Rest, Parents, SeatRigOf(Skeleton));
	}
	if (bOn && Sitter.IsSet())
	{
		PoseHandle = Drawn->RegisterOnBoneTransformsFinalizedDelegate(FSimpleDelegate::CreateUObject(this, &UGTPCabinComponent::PoseDriver));
	}
}

void UGTPCabinComponent::Leave(const ACharacter* Character)
{
	if (!Character || Seated.Get() != Character)
	{
		return;
	}
	HideHead(false);
	Seated = nullptr;
	// The body poses itself again; watched a few times more, for the bones it does not pose at its level of detail.
	GiveBackLeft = 4;
}

void UGTPCabinComponent::DropDriver()
{
	HideHead(false);
	if (USkeletalMeshComponent* Drawn = Body.Get(); Drawn && PoseHandle.IsValid())
	{
		Drawn->UnregisterOnBoneTransformsFinalizedDelegate(PoseHandle);
	}
	PoseHandle.Reset();
	Body = nullptr;
	Seated = nullptr;
	Written[0].Reset();
	Written[1].Reset();
	OwnPose.Reset();
	GiveBackLeft = 0;
}

void UGTPCabinComponent::PoseDriver()
{
	const AGTPVehicle* Car = Cast<AGTPVehicle>(GetOwner());
	USkeletalMeshComponent* Drawn = Body.Get();
	const USkeletalMeshComponent* Hull = Car ? Car->GetMesh() : nullptr;
	if (!Drawn || !Hull || !Sitter.IsSet() || Drawn->GetSkeletalMeshAsset() != RestOf.Get())
	{
		return;
	}
	// The pose just taken, read next by the clothes that follow this body and by whatever hangs from its bones
	// (as UGTPWeaponComponent::LeanIntoAim).
	TArray<FTransform>& Pose = const_cast<TArray<FTransform>&>(Drawn->GetComponentSpaceTransforms());
	const int32 Bones = Pose.Num();
	const bool bSits = Seated.IsValid() && Seated->GetAttachParentActor() == Car;
	if (!bSits && GiveBackLeft == 0)
	{
		return;
	}
	if (OwnPose.Num() != Bones)
	{
		OwnPose = Pose;
	}
	auto WasWritten = [this, &Pose, Bones](int32 Bone)
	{
		return (Written[0].Num() == Bones && Pose[Bone].Equals(Written[0][Bone], 0.0)) || (Written[1].Num() == Bones && Pose[Bone].Equals(Written[1][Bone], 0.0));
	};
	for (int32 Bone = 0; Bone < Bones; ++Bone)
	{
		if (!WasWritten(Bone))
		{
			OwnPose[Bone] = Pose[Bone];
		}
		else if (!bSits)
		{
			Pose[Bone] = OwnPose[Bone];
		}
	}
	if (!bSits)
	{
		// Update() ends the watch: from here, the list of those the engine is calling would change under its feet.
		--GiveBackLeft;
		return;
	}
	GTPSeatPose::FSeat Seat;
	Seat.Eyes = ToSeat(Eyes);
	Sitter.Sit(Seat);
	const GTPSeatPose::FWheel Rim = WheelNow();
	double Short = Sitter.HandOnRim(0, Rim);
	const UGTPWeaponComponent* Gun = Seated->FindComponentByClass<UGTPWeaponComponent>();
	const AController* Player = Car->GetController();
	if (Gun && Gun->IsDriveBy() && Gun->IsDrawn() && Player)
	{
		// Arm out where the player looks, not further back than his shoulder.
		FVector Aim = Hull->GetComponentTransform().InverseTransformVectorNoScale(Player->GetControlRotation().Vector());
		Aim.X = FMath::Max(Aim.X, 0.1);
		Aim = Aim.GetSafeNormal();
		const GTPSeatPose::FVec Shoulder = Sitter.Pose()[static_cast<size_t>(Drawn->GetBoneIndex(TEXT("upperarm_r")))].P;
		const FVector Left = FVector::CrossProduct(Aim, FVector::UpVector).GetSafeNormal();
		Sitter.HandTo(1, Shoulder + ToSeat(Aim * 47.0), ToSeat(Aim), ToSeat(Left), 0.8);
	}
	else
	{
		Short = FMath::Max(Short, Sitter.HandOnRim(1, Rim));
	}
	ShortOfRim = static_cast<float>(Short);
	const FTransform CarToBody = Hull->GetComponentTransform().GetRelativeTransform(Drawn->GetComponentTransform());
	const std::vector<GTPSeatPose::FBone>& Sat = Sitter.Pose();
	const int32 Count = FMath::Min(Bones, static_cast<int32>(Sat.size()));
	for (int32 Bone = 0; Bone < Count; ++Bone)
	{
		const FVector Scale = OwnPose[Bone].GetScale3D();
		Pose[Bone] = FromSeat(Sat[static_cast<size_t>(Bone)]) * CarToBody;
		Pose[Bone].NormalizeRotation();
		Pose[Bone].SetScale3D(Scale);
	}
	WrittenTurn = 1 - WrittenTurn;
	Written[WrittenTurn] = Pose;
}
