#include "GTPCarriedThings.h"
#include "GTPCrowdSwitch.h"

#include "Components/StaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Materials/MaterialInterface.h"
#include "MeshDescription.h"
#include "Misc/PackageName.h"
#include "StaticMeshAttributes.h"
#include "UObject/Package.h"
#include "UObject/WeakObjectPtrTemplates.h"

namespace
{
	const TCHAR* const GTPAccessories = TEXT("/Game/Crowd/Character/Accessories/");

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
			if (Known->IsValid())
			{
				return Known->Get();
			}
		}
		const FString Package = GTPAccessories + Name;
		UStaticMesh* Mesh = FPackageName::DoesPackageExist(Package) ? LoadObject<UStaticMesh>(nullptr, *(Package + TEXT(".") + Name)) : nullptr;
		GTPThingsFound.Add(Name, Mesh);
		return Mesh;
	}

	/** GTPCarry::PaperBag as a mesh of the engine. */
	UStaticMesh* GTPMakePaperBag()
	{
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
				Places.Set(Corner, 0, FVector2f((At.X + At.Y) / 40.f, -At.Z / 40.f));
				Corners.Add(Corner);
			}
			Description.CreateTriangle(Groups[Triangle.Slot == 1 ? 1 : 0], Corners);
		}
		UMaterialInterface* Plain = LoadObject<UMaterialInterface>(nullptr, TEXT("/Engine/BasicShapes/BasicShapeMaterial.BasicShapeMaterial"));
		UStaticMesh* Mesh = NewObject<UStaticMesh>(GetTransientPackage(), NAME_None, RF_Transient);
		Mesh->GetStaticMaterials().Add(FStaticMaterial(Plain, Slots[0], Slots[0]));
		Mesh->GetStaticMaterials().Add(FStaticMaterial(Plain, Slots[1], Slots[1]));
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
	for (int32 Which = 1; Which <= 2; ++Which)
	{
		for (int32 Body = 0; Body < 2 * GTPBodyKinds::NumBuilds; ++Body)
		{
			Take(PackOf(Which, Body % 2 == 1, static_cast<GTPBodyKinds::EBuild>(Body / 2)));
		}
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

UStaticMesh* PackOf(int32 Which, bool bWoman, GTPBodyKinds::EBuild Build)
{
	return Which < 1 || Which > 2 ? nullptr
		: GTPFindThing(FString::Printf(TEXT("%s_%s_backpack%s"), bWoman ? TEXT("f") : TEXT("m"), ANSI_TO_TCHAR(GTPCarry::PackBuild(bWoman, Build)), Which == 1 ? TEXT("A") : TEXT("B")));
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
	if (Hand == GTPCarry::EHand::Paper)
	{
		const GTPCarry::FColour Paper = GTPCarry::PaperOf(Colour);
		for (int32 Slot = 0; Slot < Bag.GetNumMaterials(); ++Slot)
		{
			if (UMaterialInstanceDynamic* Paint = Bag.CreateDynamicMaterialInstance(Slot, Bag.GetMaterial(Slot)))
			{
				Paint->SetVectorParameterValue(TEXT("Color"), Shade(Paper, Slot == 0 ? 1.f : 0.6f));
			}
		}
		return;
	}
	static const FName Main(TEXT("A_CrowdColor_main"));
	static const FName Other(TEXT("A_CrowdColor_var"));
	const GTPCarry::FColour Leather = GTPCarry::LeatherOf(Colour);
	for (int32 Slot = 0; Slot < Bag.GetNumMaterials(); ++Slot)
	{
		UMaterialInterface* Made = Bag.GetMaterial(Slot);
		FLinearColor Was = FLinearColor::Black;
		if (!Made || !Made->GetVectorParameterValue(FHashedMaterialParameterInfo(Main), Was))
		{
			continue;
		}
		if (UMaterialInstanceDynamic* Paint = Bag.CreateDynamicMaterialInstance(Slot, Made))
		{
			Paint->SetVectorParameterValue(Main, Shade(Leather, 1.f));
			Paint->SetVectorParameterValue(Other, Shade(Leather, 0.8f));
		}
	}
}
} // namespace GTPCarriedThings
