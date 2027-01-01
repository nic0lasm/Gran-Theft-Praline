#include "GTPCarriedThings.h"
#include "GTPCrowdSwitch.h"

#include "Components/StaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Materials/MaterialInterface.h"
#include "MeshDescription.h"
#include "MeshUVChannelInfo.h"
#include "Misc/PackageName.h"
#include "StaticMeshAttributes.h"
#include "UObject/Package.h"
#include "UObject/WeakObjectPtrTemplates.h"

namespace
{
	const TCHAR* const GTPAccessories = TEXT("/Game/Crowd/Character/Accessories/");

	/** The colours of the material they are given (tools/pedestrians/make_bag_materials.py): the body, the second part, the straps. */
	const FName GTPBagMain(TEXT("BagMain"));
	const FName GTPBagOther(TEXT("BagOther"));
	const FName GTPBagThird(TEXT("BagThird"));

	/** A mesh as it was copied, which has not been given it, would be seen in the engine's grey squares. */
	bool GTPWearsOurs(const UStaticMesh& Mesh)
	{
		const UMaterialInterface* Worn = Mesh.GetMaterial(0);
		FLinearColor Colour = FLinearColor::Black;
		return Worn && Worn->GetVectorParameterValue(FHashedMaterialParameterInfo(GTPBagMain), Colour);
	}

	void GTPDyeAll(UStaticMeshComponent& Thing, const FLinearColor& Main, const FLinearColor& Other, const FLinearColor& Third)
	{
		for (int32 Slot = 0; Slot < Thing.GetNumMaterials(); ++Slot)
		{
			if (UMaterialInstanceDynamic* Paint = Thing.CreateDynamicMaterialInstance(Slot, Thing.GetMaterial(Slot)))
			{
				Paint->SetVectorParameterValue(GTPBagMain, Main);
				Paint->SetVectorParameterValue(GTPBagOther, Other);
				Paint->SetVectorParameterValue(GTPBagThird, Third);
			}
		}
	}

	/** Whoever keeps them is the crowd (Prepare); here they are only found again. */
	TMap<FString, TWeakObjectPtr<UStaticMesh>> GTPThingsFound;

	UStaticMesh* GTPFindThing(const FString& Name)
	{
		if (Name.IsEmpty())
		{
			return nullptr;
		}
		if (const TWeakObjectPtr<UStaticMesh>* Known = GTPThingsFound.Find(Name))
		{
			// Kept by the crowd as long as it lives: one that is not there now was not there the first time.
			if (Known->IsValid() || Known->IsExplicitlyNull())
			{
				return Known->Get();
			}
		}
		const FString Package = GTPAccessories + Name;
		UStaticMesh* Mesh = FPackageName::DoesPackageExist(Package) ? LoadObject<UStaticMesh>(nullptr, *(Package + TEXT(".") + Name)) : nullptr;
		if (Mesh && !GTPWearsOurs(*Mesh))
		{
			UE_LOG(LogTemp, Warning, TEXT("crowd: bags: %s has not been through make_bag_materials.py, not worn"), *Name);
			Mesh = nullptr;
		}
		GTPThingsFound.Add(Name, Mesh);
		return Mesh;
	}

	/** GTPCarry::PaperBag as a mesh of the engine. */
	UStaticMesh* GTPMakePaperBag()
	{
		// One width of the picture on so many centimetres of paper.
		constexpr float Across = 40.f;
		static const FName Slots[2] = {FName(TEXT("Paper")), FName(TEXT("Cord"))};
		FMeshDescription Description;
		FStaticMeshAttributes Attributes(Description);
		Attributes.Register();
		const FPolygonGroupID Groups[2] = {Description.CreatePolygonGroup(), Description.CreatePolygonGroup()};
		TVertexAttributesRef<FVector3f> Positions = Attributes.GetVertexPositions();
		TVertexInstanceAttributesRef<FVector3f> Normals = Attributes.GetVertexInstanceNormals();
		TVertexInstanceAttributesRef<FVector3f> Tangents = Attributes.GetVertexInstanceTangents();
		TVertexInstanceAttributesRef<float> Signs = Attributes.GetVertexInstanceBinormalSigns();
		TVertexInstanceAttributesRef<FVector4f> Colours = Attributes.GetVertexInstanceColors();
		TVertexInstanceAttributesRef<FVector2f> Places = Attributes.GetVertexInstanceUVs();
		TPolygonGroupAttributesRef<FName> Names = Attributes.GetPolygonGroupMaterialSlotNames();
		Names[Groups[0]] = Slots[0];
		Names[Groups[1]] = Slots[1];
		for (const GTPCarry::FTriangle& Triangle : GTPCarry::PaperBag())
		{
			const FVector3f Normal(Triangle.Normal.X, Triangle.Normal.Y, Triangle.Normal.Z);
			const FVector3f Tangent = FVector3f::CrossProduct(FMath::Abs(Normal.Z) < 0.9f ? FVector3f::UpVector : FVector3f::ForwardVector, Normal).GetSafeNormal();
			TArray<FVertexInstanceID, TInlineAllocator<3>> Corners;
			// The engine sees a triangle from the side its corners turn clockwise on.
			for (const std::size_t Each : {std::size_t{0}, std::size_t{2}, std::size_t{1}})
			{
				const GTPCarry::FPoint& At = Triangle.At[Each];
				const FVertexID Vertex = Description.CreateVertex();
				Positions[Vertex] = FVector3f(At.X, At.Y, At.Z);
				const FVertexInstanceID Corner = Description.CreateVertexInstance(Vertex);
				Normals[Corner] = Normal;
				Tangents[Corner] = Tangent;
				Signs[Corner] = 1.f;
				Colours[Corner] = FVector4f(1.f, 1.f, 1.f, 1.f);
				Places.Set(Corner, 0, FVector2f((At.X + At.Y) / Across, -At.Z / Across));
				Corners.Add(Corner);
			}
			Description.CreateTriangle(Groups[Triangle.Slot == 1 ? 1 : 0], Corners);
		}
		UMaterialInterface* Plain = LoadObject<UMaterialInterface>(nullptr, TEXT("/Engine/BasicShapes/BasicShapeMaterial.BasicShapeMaterial"));
		UStaticMesh* Mesh = NewObject<UStaticMesh>(GetTransientPackage(), NAME_None, RF_Transient);
		for (const FName& Slot : Slots)
		{
			// The groups find their material by its name, or by their order, which is the same.
			FStaticMaterial& Material = Mesh->GetStaticMaterials().Emplace_GetRef(Plain, Slot);
#if WITH_EDITORONLY_DATA
			// The editor looks for the name it was imported under, which the game does not keep.
			Material.ImportedMaterialSlotName = Slot;
#endif
			// Only the editor works this out, from a mesh it has imported; without it the streaming of pictures stops at an
			// ensure the first time a bag is seen ("UVChannelData.bInitialized", StaticMesh.cpp).
			Material.UVChannelData = FMeshUVChannelInfo(Across);
		}
		Mesh->NeverStream = true;
		UStaticMesh::FBuildMeshDescriptionsParams How;
		How.bBuildSimpleCollision = false;
		How.bMarkPackageDirty = false;
		How.bCommitMeshDescription = false;
		// The packaged game has only this way of building one.
		How.bFastBuild = true;
		return Mesh->BuildFromMeshDescriptions({&Description}, How) ? Mesh : nullptr;
	}

	UStaticMesh* GTPPaperBagMesh()
	{
		static TWeakObjectPtr<UStaticMesh> Made;
		if (!Made.IsValid())
		{
			Made = GTPMakePaperBag();
		}
		return Made.Get();
	}
}

namespace GTPCarriedThings
{
const FName Tag(TEXT("GTPCarried"));

bool IsOn()
{
	static const bool bOn = []()
	{
		int32 Asked = 1;
		GTPCrowdSwitch::Read(TEXT("CrowdBags"), Asked);
		return Asked != 0;
	}();
	return bOn;
}

int32 Prepare(TArray<TObjectPtr<UObject>>& Keep, int32& OutWanted)
{
	Keep.Reset();
	OutWanted = 0;
	if (!IsOn())
	{
		return 0;
	}
	int32 There = 0;
	const auto Take = [&Keep, &OutWanted, &There](UStaticMesh* Mesh)
	{
		++OutWanted;
		if (Mesh)
		{
			++There;
			Keep.Add(Mesh);
		}
	};
	Take(Phone());
	for (const GTPCarry::FHandThing& Thing : GTPCarry::HandThings)
	{
		if (Thing.Mesh[0] != '\0')
		{
			Take(GTPFindThing(ANSI_TO_TCHAR(Thing.Mesh)));
		}
	}
	for (int32 Body = 0; Body < 2 * GTPBodyKinds::NumBuilds; ++Body)
	{
		Take(PackOf(Body % 2 == 1, static_cast<GTPBodyKinds::EBuild>(Body / 2)));
	}
	if (UStaticMesh* Paper = GTPPaperBagMesh())
	{
		Keep.Add(Paper);
	}
	return There;
}

GTPCarry::EHand Shown(GTPCarry::EHand Hand)
{
	const FString Name = ANSI_TO_TCHAR(GTPCarry::HandThings[static_cast<std::size_t>(Hand)].Mesh);
	return GTPFindThing(Name) ? Hand : GTPCarry::EHand::Paper;
}

const GTPCarry::FHandThing& ShapeOf(GTPCarry::EHand Hand)
{
	return GTPCarry::HandThings[static_cast<std::size_t>(Shown(Hand))];
}

UStaticMesh* MeshOf(GTPCarry::EHand Hand)
{
	const GTPCarry::EHand Is = Shown(Hand);
	return Is == GTPCarry::EHand::Paper ? GTPPaperBagMesh() : GTPFindThing(ANSI_TO_TCHAR(GTPCarry::HandThings[static_cast<std::size_t>(Is)].Mesh));
}

UStaticMesh* PackOf(bool bWoman, GTPBodyKinds::EBuild Build)
{
	return GTPFindThing(FString::Printf(TEXT("%s_%s_backpackB"), bWoman ? TEXT("f") : TEXT("m"), ANSI_TO_TCHAR(GTPCarry::PackBuild(bWoman, Build))));
}

UStaticMesh* Phone()
{
	return GTPFindThing(TEXT("phoneA"));
}

FQuat BagInHand()
{
	// Its X from the little finger to the thumb, its Z back up to the wrist.
	return FQuat(FMatrix(FPlane(0.0, 1.0, 0.0, 0.0), FPlane(0.0, 0.0, -1.0, 0.0), FPlane(-1.0, 0.0, 0.0, 0.0), FPlane(0.0, 0.0, 0.0, 1.0)));
}

FQuat PhoneInHand()
{
	// Its Y along the fingers, its screen (Z) out of the palm.
	return FQuat(FVector::UpVector, -UE_DOUBLE_HALF_PI);
}

void Dye(UStaticMeshComponent& Bag, GTPCarry::EHand Hand, float Colour)
{
	const auto Shade = [](const GTPCarry::FColour& C, float By) { return FLinearColor(C.R * By, C.G * By, C.B * By); };
	if (Hand != GTPCarry::EHand::Paper)
	{
		const GTPCarry::FColour Leather = GTPCarry::LeatherOf(Colour);
		GTPDyeAll(Bag, Shade(Leather, 1.f), Shade(Leather, 0.7f), Shade(Leather, 0.5f));
		return;
	}
	const GTPCarry::FColour Paper = GTPCarry::PaperOf(Colour);
	for (int32 Slot = 0; Slot < Bag.GetNumMaterials(); ++Slot)
	{
		if (UMaterialInstanceDynamic* Paint = Bag.CreateDynamicMaterialInstance(Slot, Bag.GetMaterial(Slot)))
		{
			Paint->SetVectorParameterValue(TEXT("Color"), Shade(Paper, Slot == 0 ? 1.f : 0.6f));
		}
	}
}

void DyePack(UStaticMeshComponent& Pack, float Colour)
{
	const GTPCarry::FColour Cloth = GTPCarry::ClothOf(Colour);
	const FLinearColor Main(Cloth.R, Cloth.G, Cloth.B);
	GTPDyeAll(Pack, Main, Main * 0.75f, FLinearColor(0.025f, 0.024f, 0.024f));
}
} // namespace GTPCarriedThings
