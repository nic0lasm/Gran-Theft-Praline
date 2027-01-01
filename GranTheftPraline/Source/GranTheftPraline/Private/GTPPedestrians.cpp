#include "GTPPedestrians.h"
#include "GTPBoneHang.h"
#include "GTPCarriedThings.h"
#include "GTPCityMap.h"
#include "GTPCombat.h"
#include "GTPDroppedThing.h"
#include "GTPCrowdSwitch.h"
#include "GTPFaceAnim.h"
#include "GTPPersonAnim.h"

#include "AssetRegistry/AssetRegistryModule.h"
#include "Animation/AnimInstance.h"
#include "Animation/AnimSequence.h"
#include "Animation/AnimSequenceBase.h"
#include "Components/InstancedStaticMeshComponent.h"
#include "Components/PrimitiveComponent.h"
#include "Components/SceneComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Materials/MaterialInterface.h"
#include "Math/RotationMatrix.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "ReferenceSkeleton.h"
#include "Rendering/SkeletalMeshLODRenderData.h"
#include "Rendering/SkeletalMeshRenderData.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/Character.h"
#include "GameFramework/PlayerController.h"
#include "Camera/PlayerCameraManager.h"
#include "GTPGraphicsProfile.h"
#include "GTPHealth.h"
#include "GTPImpactLogic.h"
#include "GTPThreat.h"
#include "GTPAudioWorld.h"
#include "GTPTraffic.h"
#include "GTPVehicle.h"
#include "Kismet/GameplayStatics.h"
#include "Misc/CommandLine.h"
#include "PhysicsEngine/BodyInstance.h"
#include "Misc/FileHelper.h"
#include "Misc/Paths.h"
#include "Misc/Parse.h"
#include "TimerManager.h"
#include "UObject/UnrealType.h"
#include "Engine/GameInstance.h"

#if __has_include("GTPLog.h")
#include "GTPLog.h"
#else
#include <cstdio>
// Same idea as GTPLog.h: a line that survives Shipping (UE_LOG is compiled out there).
#if NO_LOGGING
#define GTP_TRACE(CategoryName, Format, ...) \
	do \
	{ \
		const FString GTPTraceLine = FString::Printf(TEXT("%s: %s"), TEXT(#CategoryName), *FString::Printf(Format, ##__VA_ARGS__)); \
		std::fputs(TCHAR_TO_UTF8(*GTPTraceLine), stdout); \
		std::fputc('\n', stdout); \
		std::fflush(stdout); \
	} while (false)
#else
#define GTP_TRACE(CategoryName, Format, ...) UE_LOG(CategoryName, Log, Format, ##__VA_ARGS__)
#endif
#endif

DEFINE_LOG_CATEGORY_STATIC(LogGTPPedestrians, Log, All);

// ---------------------------------------------------------------- AGTPPedestrian

AGTPPedestrian::AGTPPedestrian()
{
	// Ticks only while its body falls (StartRagdoll to ResetBody), to keep it within bounds.
	PrimaryActorTick.bCanEverTick = true;
	PrimaryActorTick.bStartWithTickEnabled = false;
	Root = CreateDefaultSubobject<USceneComponent>(TEXT("Root"));
	SetRootComponent(Root);
	Body = CreateDefaultSubobject<USkeletalMeshComponent>(TEXT("Body"));
	Body->SetupAttachment(Root);
	Body->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	Body->SetGenerateOverlapEvents(false);
	Body->SetCanEverAffectNavigation(false);
	Body->SetAnimationMode(EAnimationMode::AnimationSingleNode);
	// Nothing to pose while nobody sees the body.
	Body->VisibilityBasedAnimTickOption = EVisibilityBasedAnimTickOption::OnlyTickPoseWhenRendered;
}

void AGTPPedestrian::ApplyLook(float HeightScale, const FLinearColor& Clothes, const TArray<FName>& TintParameters, float WidthScale)
{
	SetSize(FVector(HeightScale * WidthScale, HeightScale * WidthScale, HeightScale));
	// An assembled character (City Sample Crowds) keeps its own cooked materials: a tint parameter it does not have
	// would only make dynamic instances (suspected of the packaged "uncooked shader map" errors) and cost memory.
	if (Parts.Num() > 0)
	{
		return;
	}
	for (int32 Slot = 0; Slot < Body->GetNumMaterials(); ++Slot)
	{
		if (UMaterialInstanceDynamic* Material = Body->CreateAndSetMaterialInstanceDynamic(Slot))
		{
			// A parameter the material does not have is ignored.
			for (const FName& Parameter : TintParameters)
			{
				Material->SetVectorParameterValue(Parameter, Clothes);
			}
		}
	}
}

namespace
{
	/** What one level of a mesh is made of, told by its sections: they are there even when the level is not loaded. */
	void GTPAddLevel(const USkeletalMesh* Mesh, int32 Level, int32& Vertices, int32& Triangles, int32& Sections)
	{
		const FSkeletalMeshRenderData* Drawn = Mesh ? Mesh->GetResourceForRendering() : nullptr;
		if (!Drawn || Drawn->LODRenderData.Num() == 0)
		{
			return;
		}
		for (const FSkelMeshRenderSection& Section : Drawn->LODRenderData[FMath::Clamp(Level, 0, Drawn->LODRenderData.Num() - 1)].RenderSections)
		{
			Vertices += static_cast<int32>(Section.NumVertices);
			Triangles += static_cast<int32>(Section.NumTriangles);
			++Sections;
		}
	}
}

void AGTPPedestrian::Dress(USkeletalMesh* BodyMesh, const TArray<USkeletalMesh*>& Clothes, USkeletalMesh* Face, TSubclassOf<UAnimInstance> FaceAnim)
{
	if (BodyMesh)
	{
		Body->SetSkeletalMesh(BodyMesh);
	}
	for (USkeletalMeshComponent* Old : Parts)
	{
		if (Old)
		{
			Old->DestroyComponent();
		}
	}
	Parts.Reset();
	FaceComponent = nullptr;
	bFaceAlive = false;
	if (HairComponent)
	{
		HairComponent->DestroyComponent();
		HairComponent = nullptr;
	}
	if (GroomComponent)
	{
		GroomComponent->DestroyComponent();
		GroomComponent = nullptr;
	}
	bHairNear = false;
	auto AddPart = [this](USkeletalMesh* Mesh, const TCHAR* Name, bool bFollower, UClass* Kind, UClass* Anim) -> USkeletalMeshComponent*
	{
		if (!Mesh)
		{
			return nullptr;
		}
		USkeletalMeshComponent* Part = NewObject<USkeletalMeshComponent>(this, Kind, Name);
		Part->SetSkeletalMesh(Mesh);
		if (Anim)
		{
			// Before it is registered, which makes what its mesh's own blueprint needs: given later, that is made again.
			Part->SetAnimInstanceClass(Anim);
		}
		Part->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		Part->SetGenerateOverlapEvents(false);
		Part->SetCanEverAffectNavigation(false);
		Part->bCastContactShadow = false;
		Part->bReceivesDecals = false;
		Part->bUseAttachParentBound = true;
		if (bFollower)
		{
			// Never registered for ticking at all: the body pose leader refreshes it (a disabled tick still counts).
			Part->PrimaryComponentTick.bCanEverTick = false;
		}
		Part->AttachToComponent(Body, FAttachmentTransformRules::SnapToTargetNotIncludingScale);
		Part->RegisterComponent();
		Parts.Add(Part);
		return Part;
	};
	int32 Index = 0;
	for (USkeletalMesh* Garment : Clothes)
	{
		if (USkeletalMeshComponent* Part = AddPart(Garment, *FString::Printf(TEXT("Garment%d"), Index++), true, USkeletalMeshComponent::StaticClass(), nullptr))
		{
			Part->SetLeaderPoseComponent(Body);
			// A follower of the body pose costs nothing of its own: the leader refreshes it, no tick needed.
			Part->SetComponentTickEnabled(false);
			// A garment is drawn at the body's level of detail (the engine's own rule for attached parts), so the
			// coarser level asked of the body far from the player holds for the clothes too.
			Part->bSyncAttachParentLOD = true;
		}
	}
	// A face that may live is registered to tick, and stands still until it does.
	const bool bMayLive = !FaceAnim && FacesLive() && FacesReady();
	if (USkeletalMeshComponent* FacePart = AddPart(Face, TEXT("Face"), !FaceAnim && !FacesLive(), bMayLive ? UGTPFaceMesh::StaticClass() : USkeletalMeshComponent::StaticClass(),
		bMayLive ? UGTPFaceAnim::StaticClass() : nullptr))
	{
		// The face has 15 material slots on its finest level: seen from 3 m or more, a coarse level is the same face.
		FacePart->SetForcedLOD(FaceNearLevel + 1);
		if (FaceAnim)
		{
			FacePart->SetAnimationMode(EAnimationMode::AnimationBlueprint);
			FacePart->SetAnimInstanceClass(FaceAnim);
		}
		else
		{
			// No face animation blueprint (it needs City Sample's C++): follow the body by bone name, or the head
			// stays alone in its reference pose where the actor started (a floating head).
			FacePart->SetLeaderPoseComponent(Body);
			FacePart->SetComponentTickEnabled(false);
		}
		FaceComponent = FacePart;
	}
	SetLevels(0, FaceNearLevel);
	// New clothes cast theirs like any part just made: told again what they should.
	GiveShadows();
	const auto Count = [](const USkeletalMesh* Mesh, int32 Level)
	{
		int32 Vertices = 0, Triangles = 0, Sections = 0;
		GTPAddLevel(Mesh, Level, Vertices, Triangles, Sections);
		return Triangles;
	};
	const USkeletalMesh* Under = Body->GetSkeletalMeshAsset();
	WornTriangles.assign(static_cast<std::size_t>(Under ? Under->GetLODNum() : 0), 0);
	for (std::size_t Level = 0; Level < WornTriangles.size(); ++Level)
	{
		for (const USkeletalMesh* Garment : Clothes)
		{
			WornTriangles[Level] += Garment ? Count(Garment, static_cast<int32>(Level)) : 0;
		}
		// The clothes are what is seen; without any, the body.
		WornTriangles[Level] = WornTriangles[Level] > 0 ? WornTriangles[Level] : Count(Under, static_cast<int32>(Level));
	}
	FaceTriangles.assign(static_cast<std::size_t>(Face ? Face->GetLODNum() : 0), 0);
	for (std::size_t Level = 0; Level < FaceTriangles.size(); ++Level)
	{
		FaceTriangles[Level] = Count(Face, static_cast<int32>(Level));
	}
}

bool AGTPPedestrian::FacesLive()
{
	static const bool bLive = []()
	{
		int32 Asked = 1;
		GTPCrowdSwitch::Read(TEXT("CrowdFaces"), Asked);
		return Asked != 0;
	}();
	return bLive;
}

bool AGTPPedestrian::FacesReady()
{
	static const bool bReady = []()
	{
		int32 Asked = 1;
		GTPCrowdSwitch::Read(TEXT("CrowdFacesReady"), Asked);
		return Asked != 0;
	}();
	return bReady;
}

bool AGTPPedestrian::HeadsKept()
{
	static const bool bKept = []()
	{
		int32 Asked = 1;
		GTPCrowdSwitch::Read(TEXT("CrowdHeadsKept"), Asked);
		return Asked != 0;
	}();
	return bKept;
}

bool AGTPPedestrian::IsHeadLeftBehind() const
{
	const UGTPFaceMesh* Own = Cast<UGTPFaceMesh>(FaceComponent);
	return Own && !bFaceAlive && Own->IsLeftBehind();
}

bool AGTPPedestrian::TakeFaceCost(double& Game, double& Whole)
{
	UGTPFaceMesh::FCost Cost;
	UGTPFaceMesh* Own = Cast<UGTPFaceMesh>(FaceComponent);
	if (!Own || !Own->TakeCost(Cost))
	{
		return false;
	}
	Game = Cost.Game;
	Whole = Cost.Whole;
	return true;
}

bool AGTPPedestrian::SetFaceAlive(bool bAlive)
{
	const bool bWanted = bAlive && FacesLive() && FaceComponent && FaceComponent->PrimaryComponentTick.bCanEverTick;
	if (bWanted == bFaceAlive || !FaceComponent)
	{
		return bFaceAlive;
	}
	bFaceAlive = bWanted;
	// A part made to spare its pose while nobody sees it asks its own tick whether it was seen. Asleep it has no tick: put
	// to sleep out of sight, it would be drawn in the pose of that day for good, the head beside the neck. A garment always
	// sends its own, and so does a face; those that live are few, and in front of the camera.
	const EVisibilityBasedAnimTickOption Sends = HeadsKept() ? EVisibilityBasedAnimTickOption::AlwaysTickPoseAndRefreshBones
		: EVisibilityBasedAnimTickOption::OnlyTickPoseWhenRendered;
	if (UGTPFaceMesh* Own = Cast<UGTPFaceMesh>(FaceComponent))
	{
		if (bWanted)
		{
			Own->VisibilityBasedAnimTickOption = Sends;
			// The head is where the body has it in the same frame: the body first.
			Own->AddTickPrerequisiteComponent(Body);
			Own->LetGo();
		}
		else
		{
			Own->Follow(Body);
		}
		return bWanted;
	}
	if (!bWanted)
	{
		FaceComponent->SetComponentTickEnabled(false);
		FaceComponent->SetLeaderPoseComponent(Body, true);
		return false;
	}
	FaceComponent->SetLeaderPoseComponent(nullptr);
	FaceComponent->VisibilityBasedAnimTickOption = Sends;
	// The head is where the body has it in the same frame: the body first.
	FaceComponent->AddTickPrerequisiteComponent(Body);
	if (!Cast<UGTPFaceAnim>(FaceComponent->GetAnimInstance()))
	{
		FaceComponent->SetAnimationMode(EAnimationMode::AnimationBlueprint);
		FaceComponent->SetAnimInstanceClass(UGTPFaceAnim::StaticClass());
	}
	FaceComponent->SetComponentTickEnabled(true);
	// A pose at once: the reference pose would be drawn for a frame.
	FaceComponent->TickPose(0.f, false);
	FaceComponent->RefreshBoneTransforms(nullptr);
	return true;
}

void AGTPPedestrian::SetFace(const GTPFaceLife::FFace& Look)
{
	if (UGTPFaceAnim* Living = bFaceAlive && FaceComponent ? Cast<UGTPFaceAnim>(FaceComponent->GetAnimInstance()) : nullptr)
	{
		Living->SetFace(Look);
	}
}

FString AGTPPedestrian::SayFace() const
{
	const USkeletalMesh* Mesh = FaceComponent ? FaceComponent->GetSkeletalMeshAsset() : nullptr;
	if (!Mesh)
	{
		return TEXT("no face");
	}
	const FReferenceSkeleton& Skeleton = Mesh->GetRefSkeleton();
	int32 Lids = 0, Eyes = 0, Jaws = 0;
	for (const FBoneIndexType Bone : FaceComponent->RequiredBones)
	{
		const FString Name = Skeleton.IsValidIndex(Bone) ? Skeleton.GetBoneName(Bone).ToString() : FString();
		Lids += Name.Contains(TEXT("Eyelid")) ? 1 : 0;
		Eyes += Name.EndsWith(TEXT("_Eye")) ? 1 : 0;
		Jaws += Name.Contains(TEXT("Jaw")) ? 1 : 0;
	}
	const UAnimInstance* After = FaceComponent->GetPostProcessInstance();
	return FString::Printf(TEXT("%s at level %d: %d bones posed of %d, lids %d, eyes %d, jaw %d; controls turned into bones by %s"), *Mesh->GetName(), FaceComponent->GetPredictedLODLevel(),
		FaceComponent->RequiredBones.Num(), Skeleton.GetNum(), Lids, Eyes, Jaws, After ? *After->GetClass()->GetName() : TEXT("NOTHING: the face will not move"));
}

bool AGTPPedestrian::GetLid(FVector& OutPlace) const
{
	const USkeletalMesh* Mesh = bFaceAlive && FaceComponent ? FaceComponent->GetSkeletalMeshAsset() : nullptr;
	if (!Mesh)
	{
		return false;
	}
	// The one in the middle of the left upper lid of the pack's faces.
	static const FName Lid(TEXT("FACIAL_L_EyelidUpperA2"));
	static const FName Other(TEXT("FACIAL_L_EyelidUpperA"));
	static const FName HeadBone(TEXT("head"));
	const TArray<FTransform>& At = FaceComponent->GetComponentSpaceTransforms();
	int32 Bone = FaceComponent->GetBoneIndex(Lid);
	Bone = Bone != INDEX_NONE && FaceComponent->RequiredBones.Contains(static_cast<FBoneIndexType>(Bone)) ? Bone : FaceComponent->GetBoneIndex(Other);
	const int32 Head = FaceComponent->GetBoneIndex(HeadBone);
	if (!At.IsValidIndex(Bone) || !At.IsValidIndex(Head))
	{
		return false;
	}
	OutPlace = At[Head].InverseTransformPosition(At[Bone].GetLocation());
	return true;
}

void AGTPPedestrian::SetLevels(int32 Least, int32 Face)
{
	if (Least != LeastLevel)
	{
		LeastLevel = Least;
		// The engine still picks by the size on screen, from this one on; the garments follow the body.
		Body->OverrideMinLOD(Least);
	}
	if (Face != FaceLevel)
	{
		FaceLevel = Face;
		if (FaceComponent)
		{
			// 1-based, 0 = automatic. The body, whose pose it follows, passes the change on at its next one.
			FaceComponent->SetForcedLOD(Face + 1);
		}
	}
}

namespace
{
	const FName GTPHeadBone(TEXT("head"));
	/** Between the shoulders: a backpack goes along with them. */
	const FName GTPPackBone(TEXT("spine_05"));

	/**
	 * Where a bone is in the mesh's own space in the reference pose. For the head, hair was modelled around it there, so hair
	 * hung from the bone with the inverse of this sits on the head in any pose. False when the mesh has no such bone.
	 */
	bool GTPBoneInMesh(const USkeletalMesh* Mesh, const FName& Name, FTransform& OutBone)
	{
		if (!Mesh)
		{
			return false;
		}
		const FReferenceSkeleton& Skeleton = Mesh->GetRefSkeleton();
		const int32 First = Skeleton.FindBoneIndex(Name);
		if (First == INDEX_NONE)
		{
			return false;
		}
		OutBone = FTransform::Identity;
		for (int32 Bone = First; Bone != INDEX_NONE; Bone = Skeleton.GetParentIndex(Bone))
		{
			OutBone = OutBone * Skeleton.GetRefBonePose()[Bone];
		}
		return true;
	}

	bool GTPHeadInMesh(const USkeletalMesh* Mesh, FTransform& OutHead) { return GTPBoneInMesh(Mesh, GTPHeadBone, OutHead); }
}

UMeshComponent* AGTPPedestrian::SetHair(UStaticMesh* Fixed, USkeletalMesh* Skinned)
{
	if (HairComponent)
	{
		HairComponent->DestroyComponent();
		HairComponent = nullptr;
	}
	if (Skinned)
	{
		// Skinned to the head's bones: it follows the body's pose, as a garment does.
		USkeletalMeshComponent* Part = NewObject<USkeletalMeshComponent>(this, TEXT("HairSkinned"));
		Part->SetSkeletalMesh(Skinned);
		Part->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		Part->SetGenerateOverlapEvents(false);
		Part->SetCanEverAffectNavigation(false);
		Part->bCastContactShadow = false;
		Part->bReceivesDecals = false;
		Part->bUseAttachParentBound = true;
		Part->PrimaryComponentTick.bCanEverTick = false;
		Part->AttachToComponent(Body, FAttachmentTransformRules::SnapToTargetNotIncludingScale);
		Part->RegisterComponent();
		Part->SetLeaderPoseComponent(Body);
		Part->SetComponentTickEnabled(false);
		Part->bSyncAttachParentLOD = true;
		Part->SetCastShadow(bShadow);
		Parts.Add(Part);
		return Part;
	}
	const USkeletalMesh* Reference = FaceComponent && FaceComponent->GetSkeletalMeshAsset() ? FaceComponent->GetSkeletalMeshAsset() : Body->GetSkeletalMeshAsset();
	FTransform HeadInMesh = FTransform::Identity;
	if (!Fixed || Body->GetBoneIndex(GTPHeadBone) == INDEX_NONE || !GTPHeadInMesh(Reference, HeadInMesh))
	{
		return nullptr;
	}
	HairComponent = NewObject<UStaticMeshComponent>(this, TEXT("Hair"));
	HairComponent->SetStaticMesh(Fixed);
	HairComponent->SetMobility(EComponentMobility::Movable);
	HairComponent->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	HairComponent->SetGenerateOverlapEvents(false);
	HairComponent->SetCanEverAffectNavigation(false);
	HairComponent->SetCastShadow(false);
	HairComponent->bReceivesDecals = false;
	HairComponent->PrimaryComponentTick.bCanEverTick = false;
	HairComponent->AttachToComponent(Body, FAttachmentTransformRules::KeepRelativeTransform, GTPHeadBone);
	HairComponent->SetRelativeTransform(HeadInMesh.Inverse());
	HairComponent->RegisterComponent();
	PlaceHair();
	return HairComponent;
}

float AGTPPedestrian::SetSize(const FVector& Scale)
{
	SetActorScale3D(Scale);
	PlacePack();
	return PlaceHair();
}

float AGTPPedestrian::PlaceHair()
{
	static const bool bOnHead = []()
	{
		int32 Asked = 1;
		GTPCrowdSwitch::Read(TEXT("CrowdHairOnHead"), Asked);
		return Asked != 0;
	}();
	FTransform HeadInMesh = FTransform::Identity;
	const USkeletalMesh* Reference = FaceComponent && FaceComponent->GetSkeletalMeshAsset() ? FaceComponent->GetSkeletalMeshAsset() : Body->GetSkeletalMeshAsset();
	if ((!HairComponent && !GroomComponent) || !GTPHeadInMesh(Reference, HeadInMesh))
	{
		return 0.f;
	}
	const FQuat Q = HeadInMesh.GetRotation();
	const FVector At = HeadInMesh.GetLocation();
	const FVector Size = Body->GetComponentScale();
	const GTPBoneHang::FTurn Turn{Q.X, Q.Y, Q.Z, Q.W};
	const GTPBoneHang::FVec Place{At.X, At.Y, At.Z};
	const GTPBoneHang::FVec Scale{Size.X, Size.Y, Size.Z};
	if (bOnHead)
	{
		const GTPBoneHang::FVec Way = GTPBoneHang::Along(Turn, Place, Scale);
		const FVector There(Way.X, Way.Y, Way.Z);
		for (USceneComponent* Hair : {static_cast<USceneComponent*>(HairComponent.Get()), static_cast<USceneComponent*>(GroomComponent.Get())})
		{
			// Skinned hair and a groom without a head bone hang from no bone: they follow the body as it is.
			if (Hair && Hair->GetAttachSocketName() == GTPHeadBone)
			{
				Hair->SetRelativeLocation(There);
			}
		}
	}
	return static_cast<float>(GTPBoneHang::WasOff(Turn, Place, Scale));
}

namespace
{
	// Reaches UPrimitiveComponent::PrecachePSOs whether the engine declares it public or protected. Never made.
	struct FGTPPrecacheAccess : public UPrimitiveComponent
	{
		using UPrimitiveComponent::PrecachePSOs;
	};

	/**
	 * Asks for the render pipeline states of a component made in game, before it registers. The engine does it itself
	 * for a static or a skinned mesh, but a groom only asks when it is loaded from disk (its PostLoad): one made here
	 * reached CreateSceneProxy without having asked, and the engine's check in PSOPrecache.cpp said so with a handled
	 * ensure (36 Error lines in each run of gates 65 and 66). The assets must be on the component already.
	 */
	void GTPPrecachePSOs(UPrimitiveComponent* Part)
	{
		if (Part)
		{
			(Part->*(&FGTPPrecacheAccess::PrecachePSOs))();
		}
	}
}

UMeshComponent* AGTPPedestrian::SetGroom(UObject* Groom, UObject* Binding, bool bCards, FString& OutSaid)
{
	if (GroomComponent)
	{
		GroomComponent->DestroyComponent();
		GroomComponent = nullptr;
	}
	bHairNear = false;
	UClass* GroomClass = FindObject<UClass>(nullptr, TEXT("/Script/HairStrandsCore.GroomComponent"));
	if (!GroomClass || !GroomClass->IsChildOf(UMeshComponent::StaticClass()))
	{
		OutSaid = TEXT("no groom component class (HairStrands plugin not loaded)");
		return nullptr;
	}
	if (!Groom || !FaceComponent)
	{
		OutSaid = Groom ? TEXT("no face to bind it to") : TEXT("no groom");
		return nullptr;
	}
	// The assets are set on the new component before it registers, as a blueprint's template has them: it builds
	// its resources from them when it registers, on the skeletal mesh it is attached to.
	const FObjectPropertyBase* GroomProp = FindFProperty<FObjectPropertyBase>(GroomClass, TEXT("GroomAsset"));
	const FObjectPropertyBase* BindingProp = FindFProperty<FObjectPropertyBase>(GroomClass, TEXT("BindingAsset"));
	if (!GroomProp || !Groom->IsA(GroomProp->PropertyClass))
	{
		OutSaid = FString::Printf(TEXT("%s is not what the component's GroomAsset takes"), *Groom->GetName());
		return nullptr;
	}
	if (Binding && (!BindingProp || !Binding->IsA(BindingProp->PropertyClass)))
	{
		OutSaid = FString::Printf(TEXT("%s is not what the component's BindingAsset takes"), *Binding->GetName());
		return nullptr;
	}
	UMeshComponent* Part = NewObject<UMeshComponent>(this, GroomClass, TEXT("Groom"));
	if (!Part)
	{
		OutSaid = TEXT("the groom component could not be made");
		return nullptr;
	}
	GroomProp->SetObjectPropertyValue_InContainer(Part, Groom);
	if (Binding)
	{
		BindingProp->SetObjectPropertyValue_InContainer(Part, Binding);
	}
	const FBoolProperty* CardsProp = FindFProperty<FBoolProperty>(GroomClass, TEXT("bUseCards"));
	if (bCards && CardsProp)
	{
		CardsProp->SetPropertyValue_InContainer(Part, true);
	}
	Part->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	Part->SetGenerateOverlapEvents(false);
	Part->SetCanEverAffectNavigation(false);
	Part->bReceivesDecals = false;
	Part->SetCastShadow(false);
	// Bodies are not among what rays meet (r.RayTracing.Geometry.SkeletalMeshes=0): their hair alone floated there, and
	// was built anew at every image. -CrowdHairRays=1: as before.
	static const bool bRays = []()
	{
		int32 Asked = 0;
		FParse::Value(FCommandLine::Get(), TEXT("CrowdHairRays="), Asked);
		return Asked != 0;
	}();
	Part->bVisibleInRayTracing = bRays;
	// City Sample's grooms follow the skin of the face on their four finest levels only ("Skinning"); on the others
	// ("Rigid", from about ten metres) the engine draws the hair where the component is. Hung from the face itself, as
	// it was, the hair stayed where the head is in the reference pose, behind the head of somebody who leans forward.
	// Hung from the head bone it is on the head on every level; the finest levels do not read the component's place.
	// The component's own AttachmentName would do the same but shrinks its bounds to the hair, hence coarser levels.
	FTransform HeadInMesh = FTransform::Identity;
	const bool bOnHead = GTPHeadInMesh(FaceComponent->GetSkeletalMeshAsset(), HeadInMesh);
	if (bOnHead)
	{
		Part->AttachToComponent(FaceComponent, FAttachmentTransformRules::KeepRelativeTransform, GTPHeadBone);
		Part->SetRelativeTransform(HeadInMesh.Inverse());
	}
	else
	{
		Part->AttachToComponent(FaceComponent, FAttachmentTransformRules::SnapToTargetNotIncludingScale);
	}
	// Groom, binding and cards are set: the pipeline states are asked for now, before the scene proxy is made.
	GTPPrecachePSOs(Part);
	Part->RegisterComponent();
	// Hidden and still until the person is near (SetHairNear).
	Part->SetVisibility(false, false);
	Part->SetComponentTickEnabled(false);
	GroomComponent = Part;
	PlaceHair();
	OutSaid = FString::Printf(TEXT("groom %s, binding %s, %s, %s, pipeline states asked for before it registered"), *Groom->GetName(), Binding ? *Binding->GetName() : TEXT("NONE (it will not follow the head)"),
		!bCards ? TEXT("strands left to the asset's levels") : (CardsProp ? TEXT("cards asked for (bUseCards)") : TEXT("cards NOT asked for: the component has no bUseCards")),
		bOnHead ? TEXT("hung from the head bone") : TEXT("NOT hung from the head bone (the face has none)"));
	return Part;
}

bool AGTPPedestrian::SetHairNear(bool bNear)
{
	if (!GroomComponent)
	{
		return false;
	}
	if (bNear != bHairNear)
	{
		bHairNear = bNear;
		GroomComponent->SetVisibility(bNear, false);
		GroomComponent->SetComponentTickEnabled(bNear);
		if (HairComponent)
		{
			HairComponent->SetVisibility(!bNear, false);
		}
	}
	return bHairNear;
}

void AGTPPedestrian::MakeCheap()
{
	Body->bCastContactShadow = false;
	Body->bReceivesDecals = false;
	Body->bUseAsOccluder = false;
	Body->bAffectDynamicIndirectLighting = false;
	Body->bAffectDistanceFieldLighting = false;
	Body->bPerBoneMotionBlur = false;
	Body->bComponentUseFixedSkelBounds = true;
}

void AGTPPedestrian::SetAnimInterval(float Seconds)
{
	if (!FMath::IsNearlyEqual(Seconds, AnimInterval))
	{
		AnimInterval = Seconds;
		Body->SetComponentTickInterval(Seconds);
	}
}

bool AGTPPedestrian::BlendsLoops()
{
	static const bool bBlends = []()
	{
		int32 Asked = 1;
		FParse::Value(FCommandLine::Get(), TEXT("CrowdGait="), Asked);
		return Asked != 0;
	}();
	return bBlends;
}

UAnimSequenceBase* AGTPPedestrian::GetLoop() const
{
	const UGTPPersonAnim* Person = Cast<UGTPPersonAnim>(Body->GetAnimInstance());
	return Person ? Person->GetLoop() : CurrentAnimation.Get();
}

bool AGTPPedestrian::IsLoopSettled() const
{
	const UGTPPersonAnim* Person = Cast<UGTPPersonAnim>(Body->GetAnimInstance());
	return !Person || Person->IsSettled();
}

void AGTPPedestrian::HoldFoot(int32 Side, const FVector& Off)
{
	if (UGTPPersonAnim* Person = Cast<UGTPPersonAnim>(Body->GetAnimInstance()))
	{
		Person->SetFootOff(Side, Off.IsNearlyZero(0.001) ? FVector::ZeroVector : Body->GetComponentTransform().InverseTransformVector(Off));
	}
}

FVector AGTPPedestrian::GetFootOff(int32 Side) const
{
	const UGTPPersonAnim* Person = Cast<UGTPPersonAnim>(Body->GetAnimInstance());
	return Person ? Body->GetComponentTransform().TransformVector(Person->GetFootOff(Side)) : FVector::ZeroVector;
}

void AGTPPedestrian::TurnHead(float Degrees)
{
	if (UGTPPersonAnim* Person = Cast<UGTPPersonAnim>(Body->GetAnimInstance()))
	{
		Person->TurnHead(Degrees);
	}
}

void AGTPPedestrian::TurnShoulders(float Degrees)
{
	if (UGTPPersonAnim* Person = Cast<UGTPPersonAnim>(Body->GetAnimInstance()))
	{
		Person->TurnShoulders(Degrees);
	}
}

UStaticMeshComponent* AGTPPedestrian::Hold(const TCHAR* Name, bool bRightHand, const FVector& Along, const FVector& Size, const FLinearColor& Colour)
{
	// A hand's own axes are not the same in every rig: they are read on its knuckles in the reference pose.
	const FName Hand(bRightHand ? TEXT("hand_r") : TEXT("hand_l"));
	const FName Knuckles[3] = {FName(bRightHand ? TEXT("middle_01_r") : TEXT("middle_01_l")), FName(bRightHand ? TEXT("index_01_r") : TEXT("index_01_l")),
		FName(bRightHand ? TEXT("pinky_01_r") : TEXT("pinky_01_l"))};
	const USkeletalMesh* Mesh = Body->GetSkeletalMeshAsset();
	UStaticMesh* Cube = LoadObject<UStaticMesh>(nullptr, TEXT("/Engine/BasicShapes/Cube.Cube"));
	if (!Mesh || !Cube || Body->GetBoneIndex(Hand) == INDEX_NONE)
	{
		return nullptr;
	}
	const FReferenceSkeleton& Skeleton = Mesh->GetRefSkeleton();
	const int32 HandBone = Skeleton.FindBoneIndex(Hand);
	FVector At[3];
	for (int32 Each = 0; Each < 3; ++Each)
	{
		FTransform Place = FTransform::Identity;
		int32 Bone = Skeleton.FindBoneIndex(Knuckles[Each]);
		for (; Bone != INDEX_NONE && Bone != HandBone; Bone = Skeleton.GetParentIndex(Bone))
		{
			Place = Place * Skeleton.GetRefBonePose()[Bone];
		}
		if (Bone == INDEX_NONE)
		{
			return nullptr;
		}
		At[Each] = Place.GetLocation();
	}
	const FVector Fingers = At[0].GetSafeNormal();
	const FVector Palm = (FVector::CrossProduct(Fingers, At[2] - At[1]) * (bRightHand ? -1.0 : 1.0)).GetSafeNormal();
	if (Fingers.IsNearlyZero() || Palm.IsNearlyZero())
	{
		return nullptr;
	}
	// X along the fingers, Z out of the palm.
	const FQuat Turn = FRotationMatrix::MakeFromXZ(Fingers, Palm).ToQuat();
	UStaticMeshComponent* Thing = NewObject<UStaticMeshComponent>(this, Name);
	Thing->SetStaticMesh(Cube);
	Thing->SetMobility(EComponentMobility::Movable);
	Thing->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	Thing->SetGenerateOverlapEvents(false);
	Thing->SetCanEverAffectNavigation(false);
	Thing->SetCastShadow(false);
	Thing->bReceivesDecals = false;
	Thing->bAffectDistanceFieldLighting = false;
	Thing->PrimaryComponentTick.bCanEverTick = false;
	Thing->SetCullDistance(3500.f);
	Thing->AttachToComponent(Body, FAttachmentTransformRules::KeepRelativeTransform, Hand);
	// The engine's cube is 100 cm.
	Thing->SetRelativeTransform(FTransform(Turn, Turn.RotateVector(Along), Size / 100.0));
	Thing->SetVisibility(false, false);
	Thing->RegisterComponent();
	if (UMaterialInterface* Base = LoadObject<UMaterialInterface>(nullptr, TEXT("/Engine/BasicShapes/BasicShapeMaterial.BasicShapeMaterial")))
	{
		UMaterialInstanceDynamic* Paint = UMaterialInstanceDynamic::Create(Base, this);
		Paint->SetVectorParameterValue(TEXT("Color"), Colour);
		Thing->SetMaterial(0, Paint);
	}
	return Thing;
}

void AGTPPedestrian::Carry(const GTPCarry::FLoad& Load, bool bWoman, GTPBodyKinds::EBuild Build)
{
	if (!GTPCarriedThings::IsOn() || (Load.Hand == Carried.Hand && Load.bPack == Carried.bPack && Load.Colour == Carried.Colour && bWoman == bCarriedWoman && Build == CarriedBuild))
	{
		return;
	}
	Carried = Load;
	bCarriedWoman = bWoman;
	CarriedBuild = Build;
	DressBag();
	UStaticMesh* Pack = Load.bPack ? GTPCarriedThings::PackOf(bWoman, Build) : nullptr;
	if (!Pack || Body->GetBoneIndex(GTPPackBone) == INDEX_NONE)
	{
		if (PackComponent)
		{
			PackComponent->SetVisibility(false, false);
		}
		return;
	}
	if (!PackComponent)
	{
		PackComponent = NewObject<UStaticMeshComponent>(this, TEXT("Backpack"));
		PackComponent->SetStaticMesh(Pack);
		PackComponent->SetMobility(EComponentMobility::Movable);
		PackComponent->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		PackComponent->SetGenerateOverlapEvents(false);
		PackComponent->SetCanEverAffectNavigation(false);
		PackComponent->bReceivesDecals = false;
		PackComponent->bAffectDistanceFieldLighting = false;
		PackComponent->bVisibleInRayTracing = false;
		PackComponent->PrimaryComponentTick.bCanEverTick = false;
		PackComponent->SetCullDistance(6000.f);
		PackComponent->ComponentTags.AddUnique(GTPCarriedThings::Tag);
		PackComponent->AttachToComponent(Body, FAttachmentTransformRules::KeepRelativeTransform, GTPPackBone);
		PackComponent->RegisterComponent();
		GiveShadows();
	}
	PackComponent->SetStaticMesh(Pack);
	PackComponent->EmptyOverrideMaterials();
	GTPCarriedThings::DyePack(*PackComponent, Load.Colour);
	PackComponent->SetVisibility(true, false);
	PlacePack();
}

void AGTPPedestrian::PlacePack()
{
	FTransform BoneInMesh = FTransform::Identity;
	if (!PackComponent || !GTPBoneInMesh(Body->GetSkeletalMeshAsset(), GTPPackBone, BoneInMesh))
	{
		return;
	}
	// In the space of the body it looks along Y; hung from the bone as hair is (GTPBoneHang.h), from where it goes.
	const GTPCarry::FPackPlace Place = GTPCarry::PackPlace(bCarriedWoman, CarriedBuild);
	const FQuat Q = BoneInMesh.GetRotation();
	const FVector At = BoneInMesh.GetLocation() - FVector(0.0, -Place.Back, Place.Up);
	const FVector Size = Body->GetComponentScale();
	const GTPBoneHang::FVec Way = GTPBoneHang::Along({Q.X, Q.Y, Q.Z, Q.W}, {At.X, At.Y, At.Z}, {Size.X, Size.Y, Size.Z});
	PackComponent->SetRelativeLocationAndRotation(FVector(Way.X, Way.Y, Way.Z), Q.Inverse() * FQuat(FVector::UpVector, UE_DOUBLE_PI));
}

void AGTPPedestrian::DressBag()
{
	UStaticMeshComponent* Bag = Held.IsValidIndex(1) ? Held[1].Get() : nullptr;
	const GTPCarry::EHand Kind = GTPCarriedThings::Shown(Carried.Hand);
	UStaticMesh* Mesh = Bag ? GTPCarriedThings::MeshOf(Kind) : nullptr;
	if (!Mesh)
	{
		return;
	}
	Bag->SetStaticMesh(Mesh);
	Bag->EmptyOverrideMaterials();
	Bag->SetRelativeTransform(FTransform(BagHand * GTPCarriedThings::BagInHand(), BagHand.RotateVector(FVector(GTPCarry::GripAlong, 0.0, GTPCarry::GripOut))));
	GTPCarriedThings::Dye(*Bag, Kind, Carried.Colour);
}

void AGTPPedestrian::SetSeat(bool bSits, float Back, float Height, bool bHurry, float Own)
{
	if (UGTPPersonAnim* Person = Cast<UGTPPersonAnim>(Body->GetAnimInstance()))
	{
		// In the body's own size, and which way it is mounted on the actor.
		const float Size = FMath::Max(static_cast<float>(Body->GetComponentScale().Z), 0.1f);
		Person->SetSeat(bSits, Back / Size, Height / Size, bHurry, Body->GetRelativeRotation().UnrotateVector(FVector::ForwardVector), Own);
	}
}

void AGTPPedestrian::SetStand(bool bStands, bool bSpeaks, bool bListens, float Own)
{
	if (UGTPPersonAnim* Person = Cast<UGTPPersonAnim>(Body->GetAnimInstance()))
	{
		Person->SetStand(bStands, bSpeaks, bListens, Own, Body->GetRelativeRotation().UnrotateVector(FVector::ForwardVector));
	}
}

void AGTPPedestrian::LowerHips(float Down)
{
	if (UGTPPersonAnim* Person = Cast<UGTPPersonAnim>(Body->GetAnimInstance()))
	{
		Person->LowerHips(Down / FMath::Max(static_cast<float>(Body->GetComponentScale().Z), 0.1f));
	}
}

void AGTPPedestrian::Flinch(const FVector& Towards, const GTPFlinch::FPush& How)
{
	UGTPPersonAnim* Person = Cast<UGTPPersonAnim>(Body->GetAnimInstance());
	const FVector To = Body->GetComponentQuat().UnrotateVector(Towards.GetSafeNormal2D());
	if (Person && !bRagdoll && !To.IsNearlyZero())
	{
		Person->Flinch(To, Body->GetRelativeRotation().UnrotateVector(FVector::ForwardVector), FMath::RandBool() ? 1.f : -1.f, How);
	}
}

void AGTPPedestrian::LetGo(bool bPhone, bool bBag, float GroundZ, const FVector& Drift)
{
	if (bPhone && bPhoneShown && Held.IsValidIndex(0) && Held[0])
	{
		AGTPDroppedThing::Drop(GetWorld(), {Held[0].Get()}, GTPLetGo::FThing{7.4f, 0.4f, false}, GroundZ, Drift, GetActorForwardVector());
		Held[0]->SetVisibility(false, false);
		bPhoneShown = false;
		bPhoneGone = true;
	}
	if (bBag && bBagShown && Held.Num() >= 4 && Held[1])
	{
		const FVector Away = Held[1]->GetComponentLocation() - GetActorLocation();
		if (GTPCarriedThings::IsOn())
		{
			const GTPCarry::FHandThing& Thing = GTPCarriedThings::ShapeOf(Carried.Hand);
			AGTPDroppedThing::Drop(GetWorld(), {Held[1].Get()}, GTPLetGo::FThing{0.5f * Thing.Hangs, Thing.HalfThick, true}, GroundZ, Drift, Away,
				FTransform(GTPCarriedThings::BagInHand().Inverse(), FVector(0.0, 0.0, -0.5 * Thing.Hangs)));
		}
		else
		{
			AGTPDroppedThing::Drop(GetWorld(), {Held[1].Get(), Held[2].Get(), Held[3].Get()}, GTPLetGo::FThing(), GroundZ, Drift, Away);
		}
		for (int32 Each = 1; Each < 4; ++Each)
		{
			if (Held[Each])
			{
				Held[Each]->SetVisibility(false, false);
			}
		}
		bBagShown = false;
	}
}

void AGTPPedestrian::SetGesture(GTPArms::EGesture Gesture, float Own, bool bSpeaks, bool bBag, bool bSits, float Blow)
{
	UGTPPersonAnim* Person = Cast<UGTPPersonAnim>(Body->GetAnimInstance());
	if (!Person)
	{
		return;
	}
	Person->SetGesture(Gesture, Own, bSpeaks, bBag, bSits, Blow);
	bPhoneGone = bPhoneGone && Person->HoldsPhone();
	const bool bPhone = Person->HoldsPhone() && !bPhoneGone;
	if (!bHeldLooked && (bPhone || bBag))
	{
		bHeldLooked = true;
		// Paper bags of the shops, no name on them; the colour stays with the body.
		static const FLinearColor Papers[5] = {FLinearColor(0.42f, 0.28f, 0.15f), FLinearColor(0.75f, 0.74f, 0.7f), FLinearColor(0.03f, 0.03f, 0.035f),
			FLinearColor(0.05f, 0.12f, 0.09f), FLinearColor(0.3f, 0.03f, 0.04f)};
		const FLinearColor Paper = Papers[FMath::Clamp(static_cast<int32>(FMath::Frac(Own * 17.f) * 5.f), 0, 4)];
		Held.Add(Hold(TEXT("Phone"), true, FVector(GTPArms::PhoneIn(false).Along, GTPArms::PhoneIn(false).Aside, GTPArms::PhoneIn(false).Out), FVector(14.8, 7.2, 0.8), FLinearColor(0.012f, 0.012f, 0.014f)));
		if (GTPCarriedThings::IsOn())
		{
			// A phone and a bag as they are, the handles are the bag's own.
			UStaticMesh* Phone = GTPCarriedThings::Phone();
			if (Held[0] && Phone)
			{
				Held[0]->SetStaticMesh(Phone);
				Held[0]->EmptyOverrideMaterials();
				Held[0]->SetRelativeRotation(Held[0]->GetRelativeRotation().Quaternion() * GTPCarriedThings::PhoneInHand());
				Held[0]->SetRelativeScale3D(FVector::OneVector);
				bPhoneMesh = true;
			}
			Held.Add(Hold(TEXT("Bag"), false, FVector(GTPCarry::GripAlong, 0.0, GTPCarry::GripOut), FVector(100.0), Paper));
			Held.Add(nullptr);
			Held.Add(nullptr);
			BagHand = Held[1] ? Held[1]->GetRelativeRotation().Quaternion() : FQuat::Identity;
			for (const TObjectPtr<UStaticMeshComponent>& Thing : Held)
			{
				if (Thing)
				{
					Thing->ComponentTags.AddUnique(GTPCarriedThings::Tag);
					// As the bodies: rays meet none of them.
					Thing->bVisibleInRayTracing = false;
					Thing->MarkRenderStateDirty();
				}
			}
			DressBag();
			GiveShadows();
		}
		else
		{
			Held.Add(Hold(TEXT("Bag"), false, FVector(38.0, 0.0, 1.5), FVector(33.0, 27.0, 11.0), Paper));
			Held.Add(Hold(TEXT("BagHandleA"), false, FVector(15.5, 5.0, 1.5), FVector(13.0, 0.6, 0.6), Paper * 0.6f));
			Held.Add(Hold(TEXT("BagHandleB"), false, FVector(15.5, -5.0, 1.5), FVector(13.0, 0.6, 0.6), Paper * 0.6f));
		}
		if (!Held[0] || !Held[1])
		{
			GTP_TRACE(LogGTPPedestrians, TEXT("pedestrian %s: nothing to hold in the hands (no hand, no knuckles in the rig, or no cube)"), *GetName());
		}
	}
	if (Held.Num() < 4)
	{
		return;
	}
	if (bPhone != bPhoneShown)
	{
		bPhoneShown = bPhone;
		if (Held[0])
		{
			Held[0]->SetVisibility(bPhone, false);
		}
	}
	const bool bAtEar = bPhone && Person->HoldsAtEar();
	if (Held[0] && bPhone && bAtEar != bPhoneAtEar)
	{
		// From the turn of the hand's own axes, whichever way it lay before.
		const FQuat Lying = bPhoneMesh ? GTPCarriedThings::PhoneInHand() : FQuat::Identity;
		const FQuat Hand = Held[0]->GetRelativeRotation().Quaternion() * Lying.Inverse() * FQuat(FVector::UpVector, FMath::DegreesToRadians(-GTPArms::PhoneIn(bPhoneAtEar).Turn));
		const GTPArms::FHeld Lies = GTPArms::PhoneIn(bAtEar);
		bPhoneAtEar = bAtEar;
		Held[0]->SetRelativeLocationAndRotation(Hand.RotateVector(FVector(Lies.Along, Lies.Aside, Lies.Out)), Hand * FQuat(FVector::UpVector, FMath::DegreesToRadians(Lies.Turn)) * Lying);
	}
	if (bBag != bBagShown)
	{
		bBagShown = bBag;
		for (int32 Each = 1; Each < 4; ++Each)
		{
			if (Held[Each])
			{
				Held[Each]->SetVisibility(bBag, false);
			}
		}
	}
}

void AGTPPedestrian::ForgetLoop()
{
	bPhoneGone = false;
	if (UGTPPersonAnim* Person = Cast<UGTPPersonAnim>(Body->GetAnimInstance()))
	{
		Person->Forget();
	}
}

void AGTPPedestrian::PlayLoop(UAnimSequenceBase* Animation, float PlayRate, UAnimSequenceBase* Under, float Share)
{
	if (!Animation || bRagdoll)
	{
		return;
	}
	if (BlendsLoops())
	{
		UGTPPersonAnim* Person = Cast<UGTPPersonAnim>(Body->GetAnimInstance());
		if (!Person && Body->GetSkeletalMeshAsset())
		{
			Body->SetAnimInstanceClass(UGTPPersonAnim::StaticClass());
			Person = Cast<UGTPPersonAnim>(Body->GetAnimInstance());
		}
		if (Person)
		{
			CurrentAnimation = Animation;
			Person->Show(Animation, PlayRate, Under, Share, LoopFadeSeconds);
			return;
		}
	}
	if (CurrentAnimation != Animation)
	{
		CurrentAnimation = Animation;
		Body->SetAnimation(Animation);
		Body->SetPlayRate(PlayRate);
		Body->Play(true);
		// Not everybody in step.
		Body->SetPosition(FMath::FRand() * Animation->GetPlayLength(), false);
	}
	else
	{
		Body->SetPlayRate(PlayRate);
	}
}

bool AGTPPedestrian::GetDrawnCost(FDrawnCost& Out) const
{
	Out = FDrawnCost();
	if (!bShown || !Body->WasRecentlyRendered(0.2f))
	{
		return false;
	}
	const auto Add = [&Out](const USkeletalMeshComponent* Part)
	{
		int32 Vertices = 0, Triangles = 0, Sections = 0;
		GTPAddLevel(Part->GetSkeletalMeshAsset(), Part->GetPredictedLODLevel(), Vertices, Triangles, Sections);
		Out.Vertices += Vertices;
		Out.Triangles += Triangles;
		Out.Draws += Sections;
		Out.ShadowTriangles += Part->CastShadow ? Triangles : 0;
		Out.ShadowDraws += Part->CastShadow ? Sections : 0;
	};
	Add(Body);
	for (const USkeletalMeshComponent* Part : Parts)
	{
		if (Part && Part->IsVisible())
		{
			Add(Part);
		}
	}
	Out.BodyLevel = Body->GetPredictedLODLevel();
	Out.FaceLevel = FaceComponent ? FaceComponent->GetPredictedLODLevel() : 0;
	Out.bGroom = bHairNear;
	return true;
}

FString AGTPPedestrian::SayLevels(const USkeletalMesh& Mesh)
{
	FString Said;
	for (int32 Level = 0; Level < Mesh.GetLODNum(); ++Level)
	{
		int32 Vertices = 0, Triangles = 0, Sections = 0;
		GTPAddLevel(&Mesh, Level, Vertices, Triangles, Sections);
		const FSkeletalMeshLODInfo* Info = Mesh.GetLODInfo(Level);
		Said += FString::Printf(TEXT("%slevel %d from %.2f of the screen: %d vertices, %d triangles, %d sections"), Level > 0 ? TEXT("; ") : TEXT(""), Level,
			Info ? Info->ScreenSize.Default : 0.f, Vertices, Triangles, Sections);
	}
	return Said;
}

void AGTPPedestrian::SetClothesShadow(bool bAll)
{
	if (bAll != bClothesShadow)
	{
		bClothesShadow = bAll;
		GiveShadows();
	}
}

void AGTPPedestrian::GiveShadows()
{
	Body->SetCastShadow(bShadow);
	for (USkeletalMeshComponent* Part : Parts)
	{
		if (!Part)
		{
			continue;
		}
		const USkeletalMesh* Mesh = Part->GetSkeletalMeshAsset();
		const bool bWide = Part == FaceComponent || (Mesh && Mesh->GetName().Contains(TEXT("skirt")));
		Part->SetCastShadow(bShadow && (bClothesShadow || bWide));
	}
	if (GTPCarriedThings::IsOn())
	{
		for (const TObjectPtr<UStaticMeshComponent>& Thing : Held)
		{
			if (Thing)
			{
				Thing->SetCastShadow(bShadow && bClothesShadow);
			}
		}
		if (PackComponent)
		{
			PackComponent->SetCastShadow(bShadow && bClothesShadow);
		}
	}
}

void AGTPPedestrian::SetDetail(bool bVisible, bool bCastShadow, int32 ForcedLOD)
{
	if (!bVisible)
	{
		SetHairNear(false);
	}
	if (bVisible != bShown)
	{
		bShown = bVisible;
		// The actor flag too, so other systems (footsteps) can tell by IsHidden().
		SetActorHiddenInGame(!bVisible);
		Body->SetVisibility(bVisible, false);
	}
	if (bCastShadow != bShadow)
	{
		bShadow = bCastShadow;
		GiveShadows();
	}
	if (ForcedLOD != LOD)
	{
		LOD = ForcedLOD;
		// SetForcedLOD takes 1-based levels, 0 = automatic.
		Body->SetForcedLOD(ForcedLOD < 0 ? 0 : ForcedLOD + 1);
	}
}

namespace
{
	AGTPPedestrian::FRagdollTally GTPRagdollTally;
	const GTPImpact::FBodyBounds GTPBodyBounds = GTPImpact::FBodyBounds();
}

const AGTPPedestrian::FRagdollTally& AGTPPedestrian::GetRagdollTally()
{
	return GTPRagdollTally;
}

bool AGTPPedestrian::StartRagdoll(const FVector& Launch, const AActor* By)
{
	if (bRagdoll || !Body->GetPhysicsAsset())
	{
		return false;
	}
	// One cap for every physical body (ADR-0006): m1 3, lite 6; -Ragdoll=0 refuses all.
	// A refused pedestrian stays animated and runs.
	UGTPRagdollSubsystem* Cap = GetWorld() ? GetWorld()->GetSubsystem<UGTPRagdollSubsystem>() : nullptr;
	if (Cap && !Cap->TryClaimExternal(this))
	{
		return false;
	}
	bRagdoll = true;
	BodyRelative = Body->GetRelativeTransform();
	// A falling body is refreshed every frame, however far (the reduced pose rate of distant people would make it jerk).
	SetAnimInterval(0.f);
	Body->SetCollisionEnabled(ECollisionEnabled::QueryAndPhysics);
	Body->SetCollisionProfileName(TEXT("Ragdoll"));
	Body->SetSimulatePhysics(true);
	// The bounds of the fall. The actor stands on the person's ground; the car's speed caps the body's.
	RagdollBy = By;
	RagdollCarSpeed = FMath::Max(static_cast<float>(Launch.Size2D()), By ? static_cast<float>(By->GetVelocity().Size2D()) : 0.f);
	RagdollGroundZ = static_cast<float>(GetActorLocation().Z);
	RagdollAge = 0.f;
	RagdollOnCarSeconds = 0.f;
	RagdollHighest = 0.f;
	RagdollBounded = 0;
	bRagdollSlid = false;
	bRagdollDropped = false;
	RagdollSince = GetWorld() ? GetWorld()->GetTimeSeconds() : 0.0;
	bRagdollDown = false;
	bRagdollKept = false;
	// A part that starts inside the car is pushed out of it gently, not thrown.
	for (FBodyInstance* Part : Body->Bodies)
	{
		if (Part)
		{
			Part->SetMaxDepenetrationVelocity(GTPBodyBounds.MaxUpCmS);
		}
	}
	// The whole body leaves together: an impulse on the pelvis alone made it somersault.
	const GTPImpact::FVec Leaves = GTPImpact::BoundVelocity({static_cast<float>(Launch.X), static_cast<float>(Launch.Y), static_cast<float>(Launch.Z)}, 0.f, RagdollCarSpeed, GTPBodyBounds);
	Body->SetAllPhysicsLinearVelocity(FVector(Leaves.X, Leaves.Y, Leaves.Z), false);
	SetActorTickEnabled(true);
	++GTPRagdollTally.Started;
	GetWorldTimerManager().SetTimer(SettleTimer, this, &AGTPPedestrian::SettleRagdoll, 3.f, false);
	GTP_TRACE(LogGTPPedestrians, TEXT("pedestrian %s: falls, leaves at %.0f cm/s along the ground and %.0f up (asked %.0f and %.0f), %s at %.0f km/h"), *GetName(),
		GTPImpact::Length2D(Leaves), Leaves.Z, Launch.Size2D(), Launch.Z, By ? TEXT("car") : TEXT("no car, pushed"), RagdollCarSpeed * 0.036f);
	return true;
}

void AGTPPedestrian::Tick(float DeltaTime)
{
	Super::Tick(DeltaTime);
	if (bRagdoll)
	{
		BoundRagdoll(DeltaTime);
	}
	else
	{
		SetActorTickEnabled(false);
	}
}

void AGTPPedestrian::BoundRagdoll(float DeltaTime)
{
	const GTPImpact::FBodyBounds& B = GTPBodyBounds;
	const FVector Pelvis = Body->GetSocketLocation(TEXT("pelvis"));
	const float Height = static_cast<float>(Pelvis.Z) - RagdollGroundZ;
	RagdollHighest = FMath::Max(RagdollHighest, Height);
	GTPRagdollTally.HighestCm = FMath::Max(GTPRagdollTally.HighestCm, Height);

	// Lying on a car? Off its nearer side first; dropped through it if that did not do.
	GTPImpact::FOnCarState OnCar;
	OnCar.Age = RagdollAge;
	OnCar.Seconds = RagdollOnCarSeconds;
	const GTPImpact::EOnCar Lies = bRagdollDropped ? GTPImpact::EOnCar::No
		: GTPImpact::StepOnCar(OnCar, Height, static_cast<float>(Body->GetPhysicsLinearVelocity().Z), DeltaTime, B);
	RagdollAge = OnCar.Age;
	RagdollOnCarSeconds = OnCar.Seconds;
	const AActor* Car = RagdollBy.Get();
	FVector Slide = FVector::ZeroVector;
	bool bSlide = false;
	if (Lies == GTPImpact::EOnCar::Slide && Car && FVector::DistSquared2D(Car->GetActorLocation(), Pelvis) < FMath::Square(400.0))
	{
		const FVector Right = Car->GetActorRightVector().GetSafeNormal2D();
		const double Side = FVector::DotProduct(Pelvis - Car->GetActorLocation(), Right) >= 0.0 ? 1.0 : -1.0;
		const FVector CarVelocity = Car->GetVelocity();
		Slide = FVector(CarVelocity.X, CarVelocity.Y, 0.0) + Right * Side * B.SlideCmS;
		bSlide = true;
		if (!bRagdollSlid)
		{
			bRagdollSlid = true;
			++GTPRagdollTally.SlidOff;
			GTP_TRACE(LogGTPPedestrians, TEXT("pedestrian %s: lies on the car, pelvis %.0f cm above the ground: slid off its %s side"), *GetName(), Height, Side > 0.0 ? TEXT("right") : TEXT("left"));
		}
	}
	else if (Lies == GTPImpact::EOnCar::Drop)
	{
		bRagdollDropped = true;
		++GTPRagdollTally.Dropped;
		Body->SetCollisionResponseToChannel(ECC_Vehicle, ECR_Ignore);
		GTP_TRACE(LogGTPPedestrians, TEXT("pedestrian %s: still %.0f cm above the ground after %.1f s on a car: the cars hold it no more, it drops"), *GetName(), Height, RagdollOnCarSeconds);
	}

	bool bBounded = false;
	for (FBodyInstance* Part : Body->Bodies)
	{
		if (!Part || !Part->IsInstanceSimulatingPhysics())
		{
			continue;
		}
		const FVector Was = Part->GetUnrealWorldVelocity();
		const GTPImpact::FVec Kept = GTPImpact::BoundVelocity({static_cast<float>(Was.X), static_cast<float>(Was.Y), static_cast<float>(Was.Z)}, Height, RagdollCarSpeed, B);
		FVector Now(Kept.X, Kept.Y, Kept.Z);
		if (bSlide)
		{
			Now.X = Slide.X;
			Now.Y = Slide.Y;
		}
		if (!Now.Equals(Was, 1.0))
		{
			bBounded = bBounded || !bSlide;
			GTPRagdollTally.FastestCmS = FMath::Max(GTPRagdollTally.FastestCmS, static_cast<float>(Was.Size()));
			Part->SetLinearVelocity(Now, false);
		}
		const FVector Spin = Part->GetUnrealWorldAngularVelocityInRadians();
		const GTPImpact::FVec SpinKept = GTPImpact::BoundSpin({static_cast<float>(Spin.X), static_cast<float>(Spin.Y), static_cast<float>(Spin.Z)}, B);
		const FVector SpinNow(SpinKept.X, SpinKept.Y, SpinKept.Z);
		if (!SpinNow.Equals(Spin, 0.01))
		{
			bBounded = true;
			Part->SetAngularVelocityInRadians(SpinNow, false);
		}
	}
	if (bBounded)
	{
		++RagdollBounded;
		++GTPRagdollTally.Bounded;
	}
}

void AGTPPedestrian::SettleRagdoll()
{
	if (!bRagdoll)
	{
		return;
	}
	// A walking person has no collision at all: a body on the ground is the only pedestrian the traffic's probe
	// ahead can meet, and it waited behind it until the body was taken away (gate of candidate 62: one body, five
	// queues, 65 s). Down for 3 s, the body keeps its physics against the town only.
	Body->SetCollisionEnabled(ECollisionEnabled::PhysicsOnly);
	Body->SetCollisionResponseToChannel(ECC_Vehicle, ECR_Ignore);
	Body->SetCollisionResponseToChannel(ECC_Pawn, ECR_Ignore);
	bRagdollDown = true;
	GTP_TRACE(LogGTPPedestrians, TEXT("pedestrian %s: down for 3 s, the body leaves the cars' way (no query sees it, vehicles pass over it); pelvis went %.0f cm above the ground at most, %d frames brought back within bounds%s%s"),
		*GetName(), RagdollHighest, RagdollBounded, bRagdollSlid ? TEXT(", slid off a car") : TEXT(""), bRagdollDropped ? TEXT(", dropped through a car") : TEXT(""));
}

void AGTPPedestrian::ResetBody()
{
	if (UGTPCombatSubsystem* Combat = UGTPCombatSubsystem::Get(this))
	{
		Combat->ForgetBody(this);
	}
	GetWorldTimerManager().ClearTimer(SettleTimer);
	SetActorTickEnabled(false);
	if (bRagdoll)
	{
		if (UGTPRagdollSubsystem* Cap = GetWorld() ? GetWorld()->GetSubsystem<UGTPRagdollSubsystem>() : nullptr)
		{
			Cap->ReleaseExternal(this);
		}
		// Taken while it still fell or moved (CanBeTaken says when it should not be): said, the first times.
		if (!bRagdollDown || Body->IsAnyRigidBodyAwake())
		{
			if (++GTPRagdollTally.TakenMoving <= 10)
			{
				GTP_TRACE(LogGTPPedestrians, TEXT("pedestrian %s: its body is taken %.1f s after it fell, %s, %s (%d taken so)"), *GetName(),
					GetWorld() ? GetWorld()->GetTimeSeconds() - RagdollSince : 0.0, bRagdollDown ? TEXT("down for its 3 s") : TEXT("before its 3 s down"),
					Body->IsAnyRigidBodyAwake() ? TEXT("a part still moving") : TEXT("asleep"), GTPRagdollTally.TakenMoving);
			}
		}
		Body->SetSimulatePhysics(false);
		Body->SetCollisionEnabled(ECollisionEnabled::NoCollision);
		// A skeletal mesh that simulates stays attached and takes the turn of its pelvis: attaching it again "snapping to
		// the target" does nothing (already attached), and placing it back at the origin left it lying, with no physics,
		// for every person the body was given to afterwards (candidate 49 in the editor: 22 lines of 36 showed people
		// aimed at lying with a roll of 66 to 169 degrees; gate 48: "head -1 above its root", a dark mass on the ground).
		// Same way back as the player's ragdoll: attached, then its own place and turn under the actor.
		Body->AttachToComponent(Root, FAttachmentTransformRules::KeepWorldTransform);
		Body->SetRelativeTransform(BodyRelative, false, nullptr, ETeleportType::TeleportPhysics);
		bRagdoll = false;
		CurrentAnimation = nullptr;
		Body->SetAnimationMode(EAnimationMode::AnimationSingleNode);
	}
}

bool AGTPPedestrian::CanBeTaken() const
{
	if (!bRagdoll)
	{
		return true;
	}
	const UWorld* World = GetWorld();
	const float FallSeconds = World ? static_cast<float>(World->GetTimeSeconds() - RagdollSince) : GTPImpact::FallHoldMaxSeconds;
	return GTPImpact::BodyCanBeTaken(true, bRagdollDown, Body && Body->IsAnyRigidBodyAwake(), FallSeconds);
}

void AGTPPedestrian::NoteKeptFalling()
{
	if (bRagdoll && !bRagdollKept)
	{
		bRagdollKept = true;
		++GTPRagdollTally.KeptFalling;
	}
}

// ---------------------------------------------------------------- subsystem

FString UGTPPedestrianSubsystem::WalkwaysFileFor(const FString& MapName)
{
	return FPaths::ProjectContentDir() / TEXT("City/Pedestrians") / (GTPCityDataName(MapName) + TEXT(".walkways.csv"));
}

int32 UGTPPedestrianSubsystem::LoadWalkwaysFromCsv(const FString& Path, GTPWalk::FGraph& OutGraph)
{
	TArray<FString> Rows;
	if (!FFileHelper::LoadFileToStringArray(Rows, *Path) || Rows.Num() < 2)
	{
		return 0;
	}
	OutGraph = GTPWalk::FGraph();
	for (int32 RowIndex = 1; RowIndex < Rows.Num(); ++RowIndex)
	{
		// edge_id,road_id,kind,node_a,node_b,width_m,points_ue_cm (road_id is empty on links)
		TArray<FString> Fields;
		Rows[RowIndex].ParseIntoArray(Fields, TEXT(","), false);
		if (Fields.Num() < 7)
		{
			continue;
		}
		GTPWalk::FEdge Edge;
		Edge.Kind = static_cast<GTPWalk::EKind>(FCString::Atoi(*Fields[2]));
		Edge.NodeA = FCString::Atoi(*Fields[3]);
		Edge.NodeB = FCString::Atoi(*Fields[4]);
		Edge.Width = FCString::Atof(*Fields[5]) * 100.f;
		Edge.FacadeSide = Fields.Num() > 7 ? FMath::Clamp(FCString::Atoi(*Fields[7]), -1, 1) : 0;
		TArray<FString> Points;
		Fields[6].TrimEnd().ParseIntoArray(Points, TEXT(";"));
		for (const FString& Point : Points)
		{
			FString X, Y;
			if (Point.Split(TEXT(" "), &X, &Y))
			{
				Edge.Points.push_back({FCString::Atof(*X), FCString::Atof(*Y)});
			}
		}
		if (Edge.Points.size() >= 2 && Edge.NodeA >= 0 && Edge.NodeB >= 0)
		{
			OutGraph.Edges.push_back(MoveTemp(Edge));
		}
	}
	OutGraph.Finalize();
	return OutGraph.Edges.size();
}

bool UGTPPedestrianSubsystem::ShouldCreateSubsystem(UObject* Outer) const
{
	const UWorld* World = Cast<UWorld>(Outer);
	return World && World->IsGameWorld() && Super::ShouldCreateSubsystem(Outer);
}

TStatId UGTPPedestrianSubsystem::GetStatId() const
{
	RETURN_QUICK_DECLARE_CYCLE_STAT(UGTPPedestrianSubsystem, STATGROUP_Tickables);
}

int32 UGTPPedestrianSubsystem::GetActiveCount() const
{
	int32 Count = 0;
	for (const FPerson& P : People)
	{
		Count += P.bActive ? 1 : 0;
	}
	return Count;
}

int32 UGTPPedestrianSubsystem::ChooseDensity() const
{
	// -Pedestrians=N sets the density, =mass leaves the people to the Mass crowd (GTPMass), =legacy keeps this system.
	FString Mode;
	if (!FParse::Value(FCommandLine::Get(), TEXT("Pedestrians="), Mode))
	{
		return 0; // the Mass crowd is the default (GTPMass); -Pedestrians=legacy brings this system back
	}
	{
		if (Mode.Equals(TEXT("mass"), ESearchCase::IgnoreCase))
		{
			return 0;
		}
		if (!Mode.Equals(TEXT("legacy"), ESearchCase::IgnoreCase))
		{
			return FMath::Max(0, FCString::Atoi(*Mode));
		}
	}
	FString Profile = TEXT("m1");
	if (const UGameInstance* GI = GetWorld()->GetGameInstance())
	{
		if (const UGTPGraphicsProfile* Gfx = GI->GetSubsystem<UGTPGraphicsProfile>())
		{
			Profile = Gfx->GetActiveProfile();
		}
	}
	if (Profile == TEXT("ultra"))
	{
		return DensityUltra;
	}
	return Profile == TEXT("fidelity") ? DensityFidelity : DensityM1;
}

FLinearColor UGTPPedestrianSubsystem::Palette(float Pick)
{
	// Everyday clothes of a French city street: dark, navy, grey, beige, olive, brick, denim, white.
	static const FLinearColor Colours[] = {
		FLinearColor(0.02f, 0.02f, 0.025f), FLinearColor(0.02f, 0.035f, 0.10f), FLinearColor(0.18f, 0.18f, 0.19f),
		FLinearColor(0.42f, 0.34f, 0.24f), FLinearColor(0.12f, 0.14f, 0.06f), FLinearColor(0.30f, 0.07f, 0.04f),
		FLinearColor(0.07f, 0.12f, 0.25f), FLinearColor(0.70f, 0.70f, 0.68f)};
	constexpr int32 Count = UE_ARRAY_COUNT(Colours);
	return Colours[FMath::Min(Count - 1, static_cast<int32>(Pick * Count))];
}

USkeletalMesh* UGTPPedestrianSubsystem::PickMesh()
{
	if (LoadedMeshes.Num() == 0)
	{
		return nullptr;
	}
	return LoadedMeshes[FMath::Min(LoadedMeshes.Num() - 1, static_cast<int32>(Rng.Next() * LoadedMeshes.Num()))];
}

UAnimSequenceBase* UGTPPedestrianSubsystem::FindAnimation(const USkeletalMesh* Mesh, const TArray<FString>& Words)
{
	if (!Mesh || !Mesh->GetSkeleton())
	{
		return nullptr;
	}
	TArray<FAssetData> Assets;
	FAssetRegistryModule::GetRegistry().GetAssetsByPath(FName(TEXT("/Game")), Assets, true);
	const FTopLevelAssetPath SequenceClass = UAnimSequence::StaticClass()->GetClassPathName();
	FAssetData Best;
	int32 BestScore = 0;
	for (const FAssetData& Asset : Assets)
	{
		if (Asset.AssetClassPath != SequenceClass)
		{
			continue;
		}
		const FString Name = Asset.AssetName.ToString().ToLower();
		bool bWord = false;
		for (const FString& Word : Words)
		{
			bWord |= Name.Contains(Word);
		}
		if (!bWord)
		{
			continue;
		}
		// Prefer a plain forward loop: "fwd" or a leading "f", no turn, start, stop or in-place variants.
		int32 Score = 10;
		Score += (Name.Contains(TEXT("fwd")) || Name.Contains(TEXT("_f_")) || Name.Contains(TEXT("forward"))) ? 5 : 0;
		Score += Name.Contains(TEXT("loop")) ? 3 : 0;
		Score -= (Name.Contains(TEXT("turn")) || Name.Contains(TEXT("start")) || Name.Contains(TEXT("stop")) || Name.Contains(TEXT("pivot"))
			|| Name.Contains(TEXT("back")) || Name.Contains(TEXT("left")) || Name.Contains(TEXT("right")) || Name.Contains(TEXT("strafe"))) ? 8 : 0;
		if (Score > BestScore)
		{
			UAnimSequenceBase* Candidate = Cast<UAnimSequenceBase>(Asset.GetAsset());
			if (Candidate && Candidate->GetSkeleton() == Mesh->GetSkeleton())
			{
				BestScore = Score;
				Best = Asset;
			}
		}
	}
	return BestScore > 0 ? Cast<UAnimSequenceBase>(Best.GetAsset()) : nullptr;
}

void UGTPPedestrianSubsystem::OnWorldBeginPlay(UWorld& InWorld)
{
	Super::OnWorldBeginPlay(InWorld);
	// Traffic lights (GTPTrafficLights.h): wait for the red of the roads being crossed.
	TSharedRef<TWeakObjectPtr<AGTPTrafficNetwork>> Cached = MakeShared<TWeakObjectPtr<AGTPTrafficNetwork>>();
	CrossingBlockedQuery = [this, Cached](const FVector& Where, const FVector& Direction)
	{
		TWeakObjectPtr<AGTPTrafficNetwork>& Network = *Cached;
		if (!Network.IsValid())
		{
			// Found once (the game mode spawns it at start), again only if it goes away.
			TActorIterator<AGTPTrafficNetwork> It(GetWorld());
			if (!It)
			{
				return false;
			}
			Network = *It;
		}
		return !Network->IsWalkAllowed(Where, Direction);
	};
	// A loud crash or a shot (GTPAudioWorld.h) scares the passers-by around it.
	if (UGTPAudioWorld* AudioWorld = InWorld.GetSubsystem<UGTPAudioWorld>())
	{
		AudioWorld->OnLoudSound.AddWeakLambda(this, [this](const FVector& Location, float Radius, AActor* Cause)
		{
			ScareAround(Location, Radius, Cause);
			// Further than the ones who ran: stop and look.
			GawkAround(Location, Radius * 2.5f);
		});
	}
	Wanted = ChooseDensity();
	{
		FString ProfileName = TEXT("m1");
		if (const UGameInstance* GI = InWorld.GetGameInstance())
		{
			if (const UGTPGraphicsProfile* Gfx = GI->GetSubsystem<UGTPGraphicsProfile>())
			{
				ProfileName = Gfx->GetActiveProfile();
			}
		}
		if (ProfileName == TEXT("ultra"))
		{
			MaxVisible = FMath::Max(MaxVisible, MaxVisibleUltra);
			FarCrowdCount = FMath::Max(FarCrowdCount, FarCrowdUltra);
		}
	}
	FParse::Value(FCommandLine::Get(), TEXT("PedDemo="), DemoMode);
	if (!DemoMode.IsEmpty())
	{
		// Demo: people appear around the player, in view, so that the event can be filmed.
		MinSpawnDistance = 500.f;
		MaxSpawnDistance = FMath::Min(MaxSpawnDistance, 3500.f);
	}
	int32 Override = 0;
	if (FParse::Value(FCommandLine::Get(), TEXT("PedMaxVisible="), Override))
	{
		MaxVisible = Override;
	}
	if (FParse::Value(FCommandLine::Get(), TEXT("PedCheap="), Override))
	{
		bCheapRendering = Override != 0;
	}
	if (FParse::Value(FCommandLine::Get(), TEXT("PedAnimRate="), Override))
	{
		bReduceAnimRate = Override != 0;
	}
	if (FParse::Value(FCommandLine::Get(), TEXT("PedSpread="), Override))
	{
		bSpreadFarUpdates = Override != 0;
	}
	if (Wanted <= 0)
	{
		GTP_TRACE(LogGTPPedestrians, TEXT("pedestrians: off"));
		return;
	}
	const FString File = WalkwaysFileFor(UGameplayStatics::GetCurrentLevelName(&InWorld, true));
	const int32 Edges = LoadWalkwaysFromCsv(File, Graph);
	if (Edges == 0)
	{
		GTP_TRACE(LogGTPPedestrians, TEXT("no pedestrians: %s not found"), *File);
		Wanted = 0;
		return;
	}

	for (const FSoftObjectPath& Path : Meshes)
	{
		if (USkeletalMesh* Mesh = Cast<USkeletalMesh>(Path.TryLoad()))
		{
			LoadedMeshes.Add(Mesh);
		}
	}
	if (LoadedMeshes.Num() == 0)
	{
		// The player's own character: same skeleton as the animations of the Game Animation Sample.
		if (const ACharacter* Player = Cast<ACharacter>(UGameplayStatics::GetPlayerPawn(&InWorld, 0)))
		{
			if (Player->GetMesh() && Player->GetMesh()->GetSkeletalMeshAsset())
			{
				LoadedMeshes.Add(Player->GetMesh()->GetSkeletalMeshAsset());
			}
		}
	}
	if (LoadedMeshes.Num() == 0)
	{
		// The player pawn has no main mesh (a MetaHuman keeps its body in other components): the game's mannequin.
		if (USkeletalMesh* Fallback = Cast<USkeletalMesh>(FSoftObjectPath(TEXT("/Game/Characters/UEFN_Mannequin/Meshes/SKM_UEFN_Mannequin.SKM_UEFN_Mannequin")).TryLoad()))
		{
			LoadedMeshes.Add(Fallback);
		}
	}
	if (LoadedMeshes.Num() == 0)
	{
		GTP_TRACE(LogGTPPedestrians, TEXT("no pedestrians: no skeletal mesh (none configured, the player has none, the mannequin is missing)"));
		Wanted = 0;
		return;
	}
	// -PedWalk= / -PedIdle= / -PedRun= (asset paths) override the config; anything still missing
	// is found among the animations of the mesh's skeleton by name (walk, idle, run or jog).
	auto Resolve = [&](const FSoftObjectPath& Configured, const TCHAR* Param, const TArray<FString>& Words) -> UAnimSequenceBase*
	{
		FString Override;
		if (FParse::Value(FCommandLine::Get(), Param, Override) && !Override.IsEmpty())
		{
			return Cast<UAnimSequenceBase>(FSoftObjectPath(Override).TryLoad());
		}
		if (Configured.IsValid())
		{
			return Cast<UAnimSequenceBase>(Configured.TryLoad());
		}
		return FindAnimation(LoadedMeshes[0], Words);
	};
	Walk = Resolve(WalkAnimation, TEXT("PedWalk="), {TEXT("walk")});
	Idle = Resolve(IdleAnimation, TEXT("PedIdle="), {TEXT("idle")});
	Run = Resolve(RunAnimation, TEXT("PedRun="), {TEXT("run"), TEXT("jog")});
	// Optional: no default search, a phone loop is only played if one is named.
	Phone = Cast<UAnimSequenceBase>(PhoneAnimation.TryLoad());
	HandsUp = Resolve(HandsUpAnimation, TEXT("PedHandsUp="), {TEXT("handsup")});
	if (!HandsUp)
	{
		HandsUp = FindAnimation(LoadedMeshes[0], {TEXT("hands"), TEXT("up")});
	}
	if (!HandsUp)
	{
		HandsUp = FindAnimation(LoadedMeshes[0], {TEXT("surrender")});
	}
	GTP_TRACE(LogGTPPedestrians, TEXT("hands-up animation: %s"), HandsUp ? *HandsUp->GetPathName() : TEXT("none found (set HandsUpAnimation or -PedHandsUp=)"));
	GTP_TRACE(LogGTPPedestrians, TEXT("animations: walk=%s idle=%s run=%s"),
		Walk ? *Walk->GetPathName() : TEXT("none"), Idle ? *Idle->GetPathName() : TEXT("none"), Run ? *Run->GetPathName() : TEXT("none"));
	if (LoadedMeshes.Num() == 0 || !Walk)
	{
		GTP_TRACE(LogGTPPedestrians, TEXT("no pedestrians: mesh (%d) or walk animation (%s) missing, see tools/pedestrians/find_walk_assets.py"),
			LoadedMeshes.Num(), *WalkAnimation.ToString());
		Wanted = 0;
		return;
	}
	if (!Idle)
	{
		Idle = Walk;
	}
	if (!Run)
	{
		Run = Walk;
	}

	People.SetNum(Wanted);
	FActorSpawnParameters Params;
	Params.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn;
	for (FPerson& P : People)
	{
		AGTPPedestrian* Actor = InWorld.SpawnActor<AGTPPedestrian>(FVector(0.f, 0.f, -100000.f), FRotator::ZeroRotator, Params);
		if (!Actor)
		{
			continue;
		}
		Actor->GetBody()->SetSkeletalMesh(PickMesh());
		Actor->ApplyLook(Rng.Range(1.f - HeightSpread, 1.f + HeightSpread), Palette(Rng.Next()), TintParameters, Rng.Range(1.f - WidthSpread, 1.f + WidthSpread));
		Actor->GetBody()->SetRelativeRotation(FRotator(0.f, MeshYawOffset, 0.f));
		Actor->SetDetail(false, false, -1);
		if (bCheapRendering)
		{
			Actor->MakeCheap();
		}
		if (UGTPThreatSubsystem::IsEnabled())
		{
			// Armed people aiming at them: the shared fear system drives hands up, backing away and running
			// (-ThreatResponse=1); locomotion stays with this subsystem.
			if (UGTPThreatResponseComponent* Fear = NewObject<UGTPThreatResponseComponent>(Actor, TEXT("Fear")))
			{
				const float Pick = Rng.Next();
				Fear->SetTemperament(Pick < 0.45f ? EGTPTemperament::Fleeing : (Pick < 0.85f ? EGTPTemperament::Compliant : EGTPTemperament::Frozen));
				Fear->RegisterComponent();
				Fear->OnThreatState.AddWeakLambda(this, [this](AActor* Body, EGTPThreatState /*Old*/, EGTPThreatState New)
				{
					OnThreatState(Body, static_cast<int32>(New));
				});
			}
		}
		P.Actor = Actor;
	}
	GTP_TRACE(LogGTPPedestrians, TEXT("pedestrians: on (%d), %d walkway edges, %d visible at most"), Wanted, Edges, MaxVisible);
	InitFarCrowd(InWorld);
}

void UGTPPedestrianSubsystem::InitFarCrowd(UWorld& InWorld)
{
	int32 Count = FarCrowdCount;
	FParse::Value(FCommandLine::Get(), TEXT("PedFar="), Count);
	UStaticMesh* Mesh = Cast<UStaticMesh>(FarCrowdMesh.TryLoad());
	if (Count <= 0 || !Mesh)
	{
		GTP_TRACE(LogGTPPedestrians, TEXT("far crowd: off (count %d, mesh %s)"), Count, Mesh ? TEXT("set") : TEXT("missing"));
		return;
	}
	AActor* Holder = InWorld.SpawnActor<AActor>();
	if (!Holder)
	{
		return;
	}
	FarInstances = NewObject<UInstancedStaticMeshComponent>(Holder, TEXT("FarCrowd"));
	FarInstances->SetStaticMesh(Mesh);
	FarInstances->SetMobility(EComponentMobility::Movable);
	FarInstances->SetCollisionEnabled(ECollisionEnabled::NoCollision);
	FarInstances->SetCastShadow(false);
	FarInstances->bAffectDynamicIndirectLighting = false;
	FarInstances->bAffectDistanceFieldLighting = false;
	FarInstances->bReceivesDecals = false;
	// Two floats per instance for a vertex animation material: walk cycle phase and speed scale
	// (the material reads Time itself, so no per-frame cost here). Plain static meshes ignore them.
	FarInstances->NumCustomDataFloats = 2;
	FarInstances->SetCullDistances(0, static_cast<int32>(FarMaxDistance));
	Holder->SetRootComponent(FarInstances);
	FarInstances->RegisterComponent();
	FarAgents.SetNum(Count);
	for (int32 i = 0; i < Count; ++i)
	{
		// All instances exist from the start, parked far below the map until their agent is placed.
		const int32 Instance = FarInstances->AddInstance(FTransform(FRotator::ZeroRotator, FVector(0.f, 0.f, -100000.f), FVector(0.001f)), true);
		FarInstances->SetCustomDataValue(Instance, 0, Rng.Next(), false);
		FarInstances->SetCustomDataValue(Instance, 1, Rng.Range(0.9f, 1.1f), false);
	}
	GTP_TRACE(LogGTPPedestrians, TEXT("far crowd: on (%d)"), Count);
}

bool UGTPPedestrianSubsystem::PlaceFarAgent(int32 Index)
{
	FFarAgent& Agent = FarAgents[Index];
	for (int32 Try = 0; Try < 20; ++Try)
	{
		GTPWalk::FWalker W;
		if (!GTPWalk::Place(Graph, W, Rng, Settings))
		{
			return false;
		}
		GTPWalk::FPoint P, D;
		GTPWalk::Locate(Graph, W, P, D);
		const float Distance = FVector::Dist2D(FVector(P.X, P.Y, 0.f), PlayerLocation);
		if (Distance >= FarMinDistance && Distance <= FarMaxDistance && !IsSeen(FVector(P.X, P.Y, PlayerLocation.Z)))
		{
			Agent.Walker = W;
			Agent.bActive = true;
			return true;
		}
	}
	return false;
}

bool UGTPPedestrianSubsystem::PromoteToPool(const GTPWalk::FWalker& Walker, const FVector& Location)
{
	for (FPerson& P : People)
	{
		if (!P.bActive && !P.bBorrowed && P.Actor.IsValid())
		{
			P.Walker = Walker;
			P.Leader = -1;
			GTPWalk::FPoint Pt, Dir;
			GTPWalk::Locate(Graph, P.Walker, Pt, Dir);
			Activate(P, Pt, Dir);
			return true;
		}
	}
	return false;
}

void UGTPPedestrianSubsystem::TickFarCrowd(float DeltaTime)
{
	if (!FarInstances || FarAgents.Num() == 0)
	{
		return;
	}
	// Layer 3: simulated 5 times a second, no actor. Updates are spread, never all in one frame.
	FarAccumulated += DeltaTime;
	if (FarAccumulated < 0.2f)
	{
		return;
	}
	const float Elapsed = FarAccumulated;
	FarAccumulated = 0.f;
	for (int32 i = 0; i < FarAgents.Num(); ++i)
	{
		FFarAgent& Agent = FarAgents[i];
		if (!Agent.bActive && !PlaceFarAgent(i))
		{
			continue;
		}
		GTPWalk::Step(Graph, Agent.Walker, Elapsed, Rng, Settings, false);
		GTPWalk::FPoint P, D;
		GTPWalk::Locate(Graph, Agent.Walker, P, D);
		const FVector Location(P.X, P.Y, PlayerLocation.Z);
		const float Distance = FVector::Dist2D(Location, PlayerLocation);
		if (Distance < PromoteDistance && PromoteToPool(Agent.Walker, Location))
		{
			Agent.bActive = false;
			Agent.bShown = false;
			FarInstances->UpdateInstanceTransform(i, FTransform(FRotator::ZeroRotator, FVector(0.f, 0.f, -100000.f), FVector(0.001f)), true, false, true);
			continue;
		}
		if (Distance > FarMaxDistance * 1.1f && !IsSeen(Location))
		{
			Agent.bActive = false; // placed again closer, out of sight, next time
			continue;
		}
		const FRotator Facing(0.f, FMath::RadiansToDegrees(FMath::Atan2(D.Y, D.X)) + MeshYawOffset, 0.f);
		FarInstances->UpdateInstanceTransform(i, FTransform(Facing, Location, FVector::OneVector), true, false, true);
		Agent.bShown = true;
	}
	FarInstances->MarkRenderStateDirty();
}

void UGTPPedestrianSubsystem::Deinitialize()
{
	for (FPerson& P : People)
	{
		if (AGTPPedestrian* A = P.Actor.Get())
		{
			A->Destroy();
		}
	}
	People.Reset();
	Super::Deinitialize();
}

void UGTPPedestrianSubsystem::RefreshViewer()
{
	const APlayerController* PC = GetWorld()->GetFirstPlayerController();
	bHasViewer = PC && PC->PlayerCameraManager;
	if (!bHasViewer)
	{
		return;
	}
	ViewerLocation = PC->PlayerCameraManager->GetCameraLocation();
	ViewerForward = PC->PlayerCameraManager->GetCameraRotation().Vector();
	const APawn* Pawn = PC->GetPawn();
	PlayerLocation = Pawn ? Pawn->GetActorLocation() : ViewerLocation;
}

bool UGTPPedestrianSubsystem::IsSeen(const FVector& Location) const
{
	// Cheap: the view cone only (no trace). A person behind a wall in the cone waits for the next try.
	const FVector To = (Location - ViewerLocation).GetSafeNormal();
	return FVector::DotProduct(To, ViewerForward) > FMath::Cos(FMath::DegreesToRadians(65.f));
}

void UGTPPedestrianSubsystem::RefreshCars()
{
	Cars.Reset();
	for (TActorIterator<AGTPVehicle> It(GetWorld()); It; ++It)
	{
		Cars.Add({It->GetActorLocation(), It->GetVelocity()});
	}
}

bool UGTPPedestrianSubsystem::CarNear(const FVector& Where, float Radius, float MinSpeed, FVector* OutCarLocation, FVector* OutCarVelocity) const
{
	for (const FCar& Car : Cars)
	{
		if (FVector::DistSquaredXY(Car.Location, Where) < Radius * Radius && Car.Velocity.SizeSquared2D() > MinSpeed * MinSpeed)
		{
			if (OutCarLocation)
			{
				*OutCarLocation = Car.Location;
			}
			if (OutCarVelocity)
			{
				*OutCarVelocity = Car.Velocity;
			}
			return true;
		}
	}
	return false;
}

void UGTPPedestrianSubsystem::MoveGroundTo(FPerson& Person, bool bSnap)
{
	// The walkways are flat lines: find the ground under the feet (kerbs, ramps, the bridge).
	FHitResult Hit;
	const FVector Top(Person.Location.X, Person.Location.Y, FMath::Max(PlayerLocation.Z, Person.GroundZ) + 400.f);
	FCollisionQueryParams Query(SCENE_QUERY_STAT(GTPPedestrianGround), false);
	if (GetWorld()->LineTraceSingleByChannel(Hit, Top, Top - FVector(0.f, 0.f, 1600.f), ECC_Visibility, Query))
	{
		Person.GroundZ = bSnap ? Hit.ImpactPoint.Z : FMath::FInterpTo(Person.GroundZ, Hit.ImpactPoint.Z, 0.2f, 8.f);
	}
	else if (bSnap)
	{
		Person.GroundZ = PlayerLocation.Z;
	}
}

bool UGTPPedestrianSubsystem::TrySpawn(FPerson& Person)
{
	AGTPPedestrian* Actor = Person.Actor.Get();
	if (!Actor)
	{
		return false;
	}
	for (int32 Try = 0; Try < 30; ++Try)
	{
		GTPWalk::FWalker W;
		if (!GTPWalk::Place(Graph, W, Rng, Settings))
		{
			return false;
		}
		GTPWalk::FPoint P, D;
		GTPWalk::Locate(Graph, W, P, D);
		const FVector Location(P.X, P.Y, PlayerLocation.Z);
		const float Distance = FVector::Dist2D(Location, PlayerLocation);
		if (Distance < MinSpawnDistance || Distance > MaxSpawnDistance)
		{
			continue;
		}
		// Out of sight, unless so far that it is a speck in the street's end.
		if (IsSeen(Location) && Distance < DrawDistance)
		{
			continue;
		}
		if (CarNear(Location, 400.f, 0.f))
		{
			continue;
		}
		Person.Walker = W;
		Person.Leader = -1;
		Activate(Person, P, D);
		// Sometimes two people walk together: the partner takes a free place beside this one.
		if (Rng.Next() < Settings.GroupChance)
		{
			const int32 LeaderIndex = static_cast<int32>(&Person - People.GetData());
			for (FPerson& Other : People)
			{
				if (!Other.bActive && !Other.bBorrowed && Other.Actor.IsValid() && &Other != &Person)
				{
					Other.Walker = GTPWalk::FWalker();
					GTPWalk::Follow(Graph, Other.Walker, Person.Walker, Settings);
					GTPWalk::FPoint OP, OD;
					GTPWalk::Locate(Graph, Other.Walker, OP, OD);
					Other.Leader = LeaderIndex;
					Activate(Other, OP, OD);
					++SpawnedTotal;
					break;
				}
			}
		}
		++SpawnedTotal;
		return true;
	}
	return false;
}

void UGTPPedestrianSubsystem::Activate(FPerson& Person, const GTPWalk::FPoint& P, const GTPWalk::FPoint& D)
{
	AGTPPedestrian* Actor = Person.Actor.Get();
	Person.Location = FVector(P.X, P.Y, PlayerLocation.Z);
	Person.GroundZ = PlayerLocation.Z;
	MoveGroundTo(Person, true);
	Person.Yaw = FMath::RadiansToDegrees(FMath::Atan2(D.Y, D.X));
	Person.Pos = P;
	Person.Dir = D;
	Person.bActive = true;
	Person.bRunning = false;
	Person.bIdle = false;
	Person.bDrawn = false;
	Person.RagdollLeft = 0.f;
	Actor->ResetBody();
	Actor->SetActorLocationAndRotation(FVector(Person.Location.X, Person.Location.Y, Person.GroundZ), FRotator(0.f, Person.Yaw, 0.f), false, nullptr, ETeleportType::TeleportPhysics);
}

void UGTPPedestrianSubsystem::SeparatePeople()
{
	// Walkers closer than the personal distance step sideways round each other (pairs excepted).
	for (int32 i = 0; i < People.Num(); ++i)
	{
		FPerson& A = People[i];
		if (!A.bActive || A.Leader >= 0 || (A.Actor.IsValid() && A.Actor->IsRagdoll()) || A.Walker.FleeTimeLeft > 0.f)
		{
			continue;
		}
		for (int32 j = 0; j < People.Num(); ++j)
		{
			const FPerson& B = People[j];
			if (i != j && B.bActive && B.Leader != i && A.Leader != j)
			{
				GTPWalk::Separate(Graph, A.Walker, A.Pos, A.Dir, B.Pos, Settings);
			}
		}
	}
}

AGTPPedestrian* UGTPPedestrianSubsystem::AcquireFromPool(const FVector& Location, float YawDegrees)
{
	FPerson* Pick = nullptr;
	for (FPerson& P : People)
	{
		if (!P.bActive && !P.bBorrowed && P.Actor.IsValid())
		{
			Pick = &P;
			break;
		}
	}
	if (!Pick)
	{
		// Nobody free: take the walker farthest from the player (never a ragdoll).
		float Best = -1.f;
		for (FPerson& P : People)
		{
			if (P.bActive && !P.bBorrowed && P.Actor.IsValid() && !P.Actor->IsRagdoll() && P.Distance > Best)
			{
				Best = P.Distance;
				Pick = &P;
			}
		}
		if (Pick)
		{
			Retire(*Pick);
		}
	}
	if (!Pick)
	{
		return nullptr;
	}
	AGTPPedestrian* Actor = Pick->Actor.Get();
	Pick->bBorrowed = true;
	Pick->bActive = false;
	Actor->ResetBody();
	Actor->SetDetail(true, true, -1);
	Actor->SetActorLocationAndRotation(Location, FRotator(0.f, YawDegrees, 0.f), false, nullptr, ETeleportType::TeleportPhysics);
	Actor->PlayLoop(Idle.Get() ? Idle.Get() : Walk.Get(), 1.f);
	return Actor;
}

void UGTPPedestrianSubsystem::ReturnToPool(AGTPPedestrian* Actor)
{
	for (FPerson& P : People)
	{
		if (P.bBorrowed && P.Actor.Get() == Actor)
		{
			P.bBorrowed = false;
			Retire(P);
			return;
		}
	}
}

int32 UGTPPedestrianSubsystem::GetBorrowedCount() const
{
	int32 Count = 0;
	for (const FPerson& P : People)
	{
		Count += P.bBorrowed ? 1 : 0;
	}
	return Count;
}

void UGTPPedestrianSubsystem::Retire(FPerson& Person)
{
	Person.bActive = false;
	const int32 Index = static_cast<int32>(&Person - People.GetData());
	for (FPerson& Other : People)
	{
		Other.Leader = Other.Leader == Index ? -1 : Other.Leader;
	}
	Person.Leader = -1;
	if (AGTPPedestrian* A = Person.Actor.Get())
	{
		A->ResetBody();
		A->SetDetail(false, false, -1);
		A->SetActorLocation(FVector(0.f, 0.f, -100000.f), false, nullptr, ETeleportType::TeleportPhysics);
	}
}

void UGTPPedestrianSubsystem::CallPoliceFrom(const FVector& Where)
{
	// The closest person who saw it (drawn, standing or walking, not frightened yet) takes out the phone.
	// The crime itself reaches the police through the witness logic of the wanted component.
	if (Rng.Next() >= CallPoliceChance)
	{
		return;
	}
	FPerson* Best = nullptr;
	float BestDistance = 3000.f;
	for (FPerson& P : People)
	{
		if (!P.bActive || !P.bDrawn || P.bBorrowed || P.bFighter || (P.Actor.IsValid() && P.Actor->IsRagdoll()) || P.Walker.FleeTimeLeft > 0.f)
		{
			continue;
		}
		const float D = FVector::Dist2D(P.Location, Where);
		if (D > 300.f && D < BestDistance)
		{
			BestDistance = D;
			Best = &P;
		}
	}
	if (Best)
	{
		GTPWalk::Freeze(Best->Walker, {float(Where.X), float(Where.Y)}, 8.f, GTPWalk::EPause::Phone);
	}
}

void UGTPPedestrianSubsystem::UpdateFighter(FPerson& Person, float DeltaTime)
{
	AGTPPedestrian* Actor = Person.Actor.Get();
	AActor* Target = Person.FightTarget.Get();
	Person.FightLeft -= DeltaTime;
	if (!Actor || !Target || Person.FightLeft <= 0.f)
	{
		// Calms down and leaves the scene: a new passer-by takes the place.
		Person.bFighter = false;
		Retire(Person);
		return;
	}
	const FVector To = Target->GetActorLocation() - Person.Location;
	const float Distance = To.Size2D();
	const FVector Dir = To.GetSafeNormal2D();
	const float RunSpeed = 340.f;
	if (Distance > 110.f)
	{
		Person.Location += Dir * RunSpeed * DeltaTime;
		Actor->PlayLoop(Run, RunSpeed / RunAnimationSpeed);
	}
	else
	{
		Actor->PlayLoop(Idle.Get(), 1.f);
		Person.FightCooldown -= DeltaTime;
		if (Person.FightCooldown <= 0.f)
		{
			Person.FightCooldown = 1.2f;
			if (UGTPHealthComponent* Health = Target->FindComponentByClass<UGTPHealthComponent>())
			{
				Health->ApplyDamage(FightDamage, EGTPDamageCause::Melee, Actor, true);
			}
		}
	}
	Person.Yaw = FRotator::NormalizeAxis(Dir.Rotation().Yaw);
	Actor->SetActorLocationAndRotation(FVector(Person.Location.X, Person.Location.Y, Person.GroundZ), FRotator(0.f, Person.Yaw, 0.f), false, nullptr, ETeleportType::None);
}

void UGTPPedestrianSubsystem::Update(FPerson& Person, float DeltaTime)
{
	AGTPPedestrian* Actor = Person.Actor.Get();
	if (!Actor)
	{
		Person.bActive = false;
		return;
	}
	if (Actor->IsRagdoll())
	{
		Person.RagdollLeft -= DeltaTime;
		return;
	}
	if (Person.bFighter)
	{
		UpdateFighter(Person, DeltaTime);
		return;
	}

	// Cars: wait at crossings, run from a fast one, get knocked down by one.
	bool bCrossingUnsafe = false;
	const GTPWalk::FEdge& Edge = Graph.Edges[Person.Walker.Edge];
	if (Edge.Kind == GTPWalk::EKind::Crossing && Person.Walker.S < 30.f)
	{
		const FVector Mid(Edge.Points[Edge.Points.size() / 2].X, Edge.Points[Edge.Points.size() / 2].Y, 0.f);
		const GTPWalk::FPoint& From = Person.Walker.bForward ? Edge.Points.front() : Edge.Points.back();
		const GTPWalk::FPoint& To = Person.Walker.bForward ? Edge.Points.back() : Edge.Points.front();
		const FVector CrossingDirection = FVector(To.X - From.X, To.Y - From.Y, 0.f).GetSafeNormal();
		bCrossingUnsafe = CarNear(Mid, CrossingLookRadius, 150.f)
			|| (CrossingBlockedQuery && CrossingBlockedQuery(Mid, CrossingDirection));
	}
	FVector CarLocation, CarVelocity;
	if (Cars.Num() > 0 && CarNear(Person.Location, FleeRadius, FleeCarSpeed, &CarLocation, &CarVelocity))
	{
		const FVector ToPerson = (Person.Location - CarLocation).GetSafeNormal2D();
		const float Distance = FVector::Dist2D(Person.Location, CarLocation);
		const bool bComingAtThem = FVector::DotProduct(CarVelocity.GetSafeNormal2D(), ToPerson) > 0.6f;
		if (bComingAtThem && Person.Walker.FleeTimeLeft <= 0.f)
		{
			GTPWalk::Flee(Graph, Person.Walker, {float(CarLocation.X), float(CarLocation.Y)}, Settings);
			++FledTotal;
			OnPedestrianScared.Broadcast(Person.Location, nullptr);
		}
		if (bRagdollOnHit && bComingAtThem && Distance < 170.f && CarVelocity.Size2D() > HitCarSpeed)
		{
			if (Actor->StartRagdoll(CarVelocity * 0.4f + FVector(0.f, 0.f, 200.f)))
			{
				Person.RagdollLeft = RagdollSeconds;
				++HitTotal;
				OnPedestrianHit.Broadcast(Person.Location, nullptr);
				GawkAround(Person.Location, 2500.f);
				CallPoliceFrom(Person.Location);
				return;
			}
		}
	}

	// A car passing close on the same walkway: step away from it towards the facade side.
	if (Cars.Num() > 0 && Person.Walker.FleeTimeLeft <= 0.f && Person.Leader < 0)
	{
		FVector NearCar;
		if (CarNear(Person.Location, 320.f, 150.f, &NearCar))
		{
			GTPWalk::Separate(Graph, Person.Walker, Person.Pos, Person.Dir, {float(NearCar.X), float(NearCar.Y)}, Settings, 320.f);
		}
	}

	GTPWalk::FStepResult R;
	if (Person.Leader >= 0 && People.IsValidIndex(Person.Leader) && People[Person.Leader].bActive)
	{
		// Half of a pair: stays beside the partner and does what the partner does.
		const FPerson& Partner = People[Person.Leader];
		GTPWalk::Follow(Graph, Person.Walker, Partner.Walker, Settings);
		R = Partner.LastResult;
	}
	else
	{
		Person.Leader = -1;
		R = GTPWalk::Step(Graph, Person.Walker, DeltaTime, Rng, Settings, bCrossingUnsafe);
	}
	Person.LastResult = R;
	GTPWalk::FPoint P, D;
	GTPWalk::Locate(Graph, Person.Walker, P, D);
	Person.Pos = P;
	Person.Dir = D;
	FVector Wanted2D(P.X, P.Y, 0.f);

	// Social space: step aside for the player (display only, the walker keeps its line).
	const FVector Away = Wanted2D - FVector(PlayerLocation.X, PlayerLocation.Y, 0.f);
	const float PlayerDistance = Away.Size2D();
	if (PlayerDistance < PersonalSpace && PlayerDistance > 1.f)
	{
		Wanted2D += Away.GetSafeNormal2D() * FMath::Min(80.f, (PersonalSpace - PlayerDistance) * 0.6f);
	}
	Person.Location = FVector(Wanted2D.X, Wanted2D.Y, 0.f);
	Person.Distance = FVector::Dist2D(Person.Location, PlayerLocation);

	// Looking at a window: face the facade; otherwise the way it walks.
	const GTPWalk::FPoint Facing = GTPWalk::Facing(Graph, Person.Walker);
	const float TargetYaw = FMath::RadiansToDegrees(FMath::Atan2(Facing.Y, Facing.X));
	Person.Yaw = FMath::RInterpTo(FRotator(0.f, Person.Yaw, 0.f), FRotator(0.f, TargetYaw, 0.f), DeltaTime, 8.f).Yaw;
	Actor->SetActorLocationAndRotation(FVector(Person.Location.X, Person.Location.Y, Person.GroundZ), FRotator(0.f, Person.Yaw, 0.f), false, nullptr, ETeleportType::None);

	const bool bRun = R.bFleeing && R.bMoving;
	const bool bStand = !R.bMoving;
	if (Person.bDrawn)
	{
		if (bStand)
		{
			const bool bPhone = Person.Walker.PauseKind == GTPWalk::EPause::Phone && Phone;
			const bool bHandsUp = Person.Walker.PauseKind == GTPWalk::EPause::HandsUp && HandsUp;
			Actor->PlayLoop(bHandsUp ? HandsUp.Get() : bPhone ? Phone.Get() : Idle.Get(), 1.f);
		}
		else if (bRun)
		{
			Actor->PlayLoop(Run, R.Speed / RunAnimationSpeed);
		}
		else
		{
			Actor->PlayLoop(Walk, R.Speed / AnimationWalkSpeed);
		}
	}
}

void UGTPPedestrianSubsystem::RefreshDetail()
{
	// Rank by distance: the closest MaxVisible within DrawDistance are drawn.
	TArray<FPerson*, TInlineAllocator<64>> Order;
	for (FPerson& P : People)
	{
		if (P.bActive)
		{
			Order.Add(&P);
		}
	}
	Order.Sort([](const FPerson& A, const FPerson& B) { return A.Distance < B.Distance; });
	int32 Shown = 0;
	for (FPerson* P : Order)
	{
		AGTPPedestrian* Actor = P->Actor.Get();
		if (!Actor)
		{
			continue;
		}
		const bool bDraw = P->Distance <= DrawDistance && (MaxVisible <= 0 || Shown < MaxVisible);
		Shown += bDraw ? 1 : 0;
		const bool bNear = P->Distance <= DetailDistance;
		const int32 NumLODs = Actor->GetBody()->GetSkeletalMeshAsset() ? Actor->GetBody()->GetSkeletalMeshAsset()->GetLODNum() : 1;
		const int32 Far = FMath::Clamp(FarLOD, 0, FMath::Max(0, NumLODs - 1));
		Actor->SetDetail(bDraw, bDraw && bNear, bNear ? -1 : Far);
		if (bReduceAnimRate)
		{
			Actor->SetAnimInterval(P->Distance < 1500.f ? 0.f : P->Distance < 2500.f ? 0.05f : P->Distance < 5000.f ? 0.083f : 0.125f);
		}
		P->bDrawn = bDraw;
	}
}

int32 UGTPPedestrianSubsystem::ScareAround(const FVector& Location, float Radius, AActor* Cause)
{
	int32 Count = 0;
	for (FPerson& P : People)
	{
		if (!P.bActive || (P.Actor.IsValid() && P.Actor->IsRagdoll()) || FVector::Dist2D(P.Location, Location) > Radius)
		{
			continue;
		}
		const APawn* CausePawn = Cast<APawn>(Cause);
		if (CausePawn && CausePawn->IsPlayerControlled() && !P.bBorrowed && !P.bFighter && Rng.Next() < FightBackChance)
		{
			// Some do not run: they go for the player.
			P.bFighter = true;
			P.FightLeft = FightSeconds;
			P.FightCooldown = 0.6f;
			P.FightTarget = Cause;
			P.Walker.Pause = 0.f;
			++Count;
			continue;
		}
		GTPWalk::Flee(Graph, P.Walker, {float(Location.X), float(Location.Y)}, Settings);
		++FledTotal;
		++Count;
		OnPedestrianScared.Broadcast(P.Location, Cause);
	}
	return Count;
}

int32 UGTPPedestrianSubsystem::GawkAround(const FVector& Location, float Radius)
{
	int32 Count = 0;
	const GTPWalk::FPoint Point{float(Location.X), float(Location.Y)};
	for (FPerson& P : People)
	{
		if (!P.bActive || P.bBorrowed || (P.Actor.IsValid() && P.Actor->IsRagdoll()) || FVector::Dist2D(P.Location, Location) > Radius)
		{
			continue;
		}
		Count += GTPWalk::Gawk(P.Walker, Point, Rng, Settings) ? 1 : 0;
	}
	return Count;
}

void UGTPPedestrianSubsystem::OnThreatState(AActor* Body, int32 NewState)
{
	const UWorld* World = GetWorld();
	const UGTPThreatSubsystem* Threat = World ? World->GetSubsystem<UGTPThreatSubsystem>() : nullptr;
	if (!Threat)
	{
		return;
	}
	const FVector Origin = Threat->GetOrigin();
	const GTPWalk::FPoint From{float(Origin.X), float(Origin.Y)};
	for (FPerson& P : People)
	{
		if (!P.bActive || P.Actor.Get() != Body)
		{
			continue;
		}
		switch (static_cast<EGTPThreatState>(NewState))
		{
		case EGTPThreatState::Alarmed:
			GTPWalk::Freeze(P.Walker, From, 3.f, GTPWalk::EPause::Gawk);
			break;
		case EGTPThreatState::HandsUp:
		case EGTPThreatState::Complying:
			GTPWalk::Freeze(P.Walker, From, 60.f, GTPWalk::EPause::HandsUp);
			break;
		case EGTPThreatState::Backing:
		case EGTPThreatState::Fleeing:
			GTPWalk::Flee(Graph, P.Walker, From, Settings);
			++FledTotal;
			OnPedestrianScared.Broadcast(P.Location, Threat->GetSource());
			break;
		case EGTPThreatState::Calm:
			if (P.Walker.PauseKind == GTPWalk::EPause::HandsUp)
			{
				P.Walker.Pause = 0.f;
			}
			break;
		default:
			break;
		}
		return;
	}
}

void UGTPPedestrianSubsystem::SpreadPanic()
{
	// Each person who starts running passes the panic on once to the quiet people around, a few steps at most.
	for (FPerson& P : People)
	{
		if (!P.bActive)
		{
			continue;
		}
		if (P.Walker.FleeTimeLeft <= 0.f)
		{
			P.bPanicSpread = false;
			continue;
		}
		if (P.bPanicSpread)
		{
			continue;
		}
		P.bPanicSpread = true;
		for (FPerson& Other : People)
		{
			if (&Other == &P || !Other.bActive || Other.bBorrowed || (Other.Actor.IsValid() && Other.Actor->IsRagdoll())
				|| FVector::Dist2D(Other.Location, P.Location) > Settings.PanicRadius)
			{
				continue;
			}
			if (GTPWalk::CatchPanic(Graph, Other.Walker, P.Walker.Generation, P.Pos, Settings, Rng))
			{
				++FledTotal;
				OnPedestrianScared.Broadcast(Other.Location, nullptr);
			}
		}
	}
}

void UGTPPedestrianSubsystem::TickDemo()
{
	if (DemoMode.IsEmpty() || Clock < NextDemo)
	{
		return;
	}
	// The closest drawn person is where the event happens.
	// Preferably somebody in view, 8 to 22 m away (closest to 14 m); else the closest drawn one.
	FPerson* Best = nullptr;
	float BestScore = TNumericLimits<float>::Max();
	for (FPerson& P : People)
	{
		if (!P.bActive || !P.bDrawn || P.bBorrowed)
		{
			continue;
		}
		const bool bInView = P.Distance >= 800.f && P.Distance <= 2200.f && IsSeen(P.Location);
		const float Score = bInView ? FMath::Abs(P.Distance - 1400.f) : 100000.f + P.Distance;
		if (Score < BestScore)
		{
			BestScore = Score;
			Best = &P;
		}
	}
	if (!Best)
	{
		return;
	}
	NextDemo = Clock + 25.f;
	const FVector Where = Best->Location;
	GTP_TRACE(LogGTPPedestrians, TEXT("demo %s at %s"), *DemoMode, *Where.ToCompactString());
	if (DemoMode == TEXT("panic"))
	{
		ScareAround(Where, 400.f, nullptr);
	}
	else if (DemoMode == TEXT("gawk"))
	{
		OnPedestrianHit.Broadcast(Where, nullptr);
		GawkAround(Where, 2500.f);
	}
	else if (DemoMode == TEXT("holdup"))
	{
		// A gun pointed at everybody within 12 m: they freeze with their hands up (the threat response does the same in play).
		for (FPerson& P : People)
		{
			if (P.bActive && P.bDrawn && !P.bBorrowed && FVector::Dist(P.Actor.IsValid() ? P.Actor->GetActorLocation() : Where, Where) < 1200.f)
			{
				GTPWalk::Freeze(P.Walker, GTPWalk::FPoint{float(Where.X), float(Where.Y)}, 20.f, GTPWalk::EPause::HandsUp);
			}
		}
	}
	else if (DemoMode == TEXT("shot"))
	{
		if (UGTPAudioWorld* AudioWorld = GetWorld() ? GetWorld()->GetSubsystem<UGTPAudioWorld>() : nullptr)
		{
			AudioWorld->OnLoudSound.Broadcast(Where, 1500.f, nullptr);
		}
	}
}

void UGTPPedestrianSubsystem::Tick(float DeltaTime)
{
	Super::Tick(DeltaTime);
	if (Wanted <= 0 || People.Num() == 0)
	{
		return;
	}
	Clock += DeltaTime;
	RefreshViewer();
	if (!bHasViewer)
	{
		return;
	}
	if (Clock >= NextCarRefresh)
	{
		NextCarRefresh = Clock + 0.4f;
		RefreshCars();
	}

	SeparatePeople();
	SpreadPanic();
	TickDemo();
	TickFarCrowd(DeltaTime);
	for (FPerson& P : People)
	{
		if (!P.bActive)
		{
			continue;
		}
		if (bSpreadFarUpdates && !P.bDrawn)
		{
			// Nobody sees this one: move it 5 times a second with the time that went by.
			P.FarAccumulated += DeltaTime;
			if (P.FarAccumulated < 0.2f)
			{
				continue;
			}
			const float Elapsed = P.FarAccumulated;
			P.FarAccumulated = 0.f;
			Update(P, Elapsed);
			continue;
		}
		P.FarAccumulated = 0.f;
		Update(P, DeltaTime);
	}

	// Ground height: a few people per frame, round robin.
	for (int32 i = 0; i < 3 && People.Num() > 0; ++i)
	{
		GroundCursor = (GroundCursor + 1) % People.Num();
		FPerson& P = People[GroundCursor];
		if (P.bActive && P.bDrawn && !(P.Actor.IsValid() && P.Actor->IsRagdoll()))
		{
			MoveGroundTo(P, false);
		}
	}

	if (Clock >= NextDetailRefresh)
	{
		NextDetailRefresh = Clock + 0.3f;
		RefreshDetail();
		for (FPerson& P : People)
		{
			if (!P.bActive)
			{
				continue;
			}
			const bool bFar = P.Distance > MaxDistance;
			const bool bDown = P.Actor.IsValid() && P.Actor->IsRagdoll() && P.RagdollLeft <= 0.f;
			// Never a body in the middle of its fall (AGTPPedestrian::CanBeTaken).
			if ((bFar || bDown) && !IsSeen(P.Location) && (!P.Actor.IsValid() || P.Actor->CanBeTaken()))
			{
				Retire(P);
			}
		}
	}

	// One person appears at a time.
	if (Clock >= NextSpawn)
	{
		NextSpawn = Clock + 0.15f;
		if (GetActiveCount() < Wanted)
		{
			for (FPerson& P : People)
			{
				if (!P.bActive && !P.bBorrowed)
				{
					TrySpawn(P);
					break;
				}
			}
		}
	}

	if (Clock >= NextStats)
	{
		NextStats = Clock + 10.f;
		LogStats();
	}
}

void UGTPPedestrianSubsystem::LogStats()
{
	int32 Drawn = 0, Active = 0;
	for (const FPerson& P : People)
	{
		Active += P.bActive ? 1 : 0;
		Drawn += (P.bActive && P.bDrawn) ? 1 : 0;
	}
	int32 Far = 0;
	for (const FFarAgent& A : FarAgents)
	{
		Far += A.bShown ? 1 : 0;
	}
	GTP_TRACE(LogGTPPedestrians, TEXT("active=%d drawn=%d wanted=%d spawned=%d fled=%d hit=%d far=%d"),
		Active, Drawn, Wanted, SpawnedTotal, FledTotal, HitTotal, Far);
}
