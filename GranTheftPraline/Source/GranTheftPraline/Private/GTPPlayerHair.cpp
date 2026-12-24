#include "GTPPlayerHair.h"
#include "Components/ActorComponent.h"
#include "Components/MeshComponent.h"
#include "Components/PrimitiveComponent.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "Engine/Texture.h"
#include "GameFramework/Actor.h"
#include "GTPLog.h"
#include "HAL/IConsoleManager.h"
#include "LODSyncInterface.h"
#include "Materials/MaterialInstanceDynamic.h"
#include "Materials/MaterialInterface.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "Rendering/SkeletalMeshLODRenderData.h"
#include "Rendering/SkeletalMeshRenderData.h"
#include "UObject/Package.h"
#include "UObject/UnrealType.h"

DEFINE_LOG_CATEGORY_STATIC(LogGTPPlayerHair, Log, All);

namespace
{
	const FName MelaninName(TEXT("HairMelanin"));
	const FName RednessName(TEXT("HairRedness"));
	const FName ScalpMapName(TEXT("HairAttributeMap"));
	const FName ShowBakedName(TEXT("ShowBakedGroomTextures"));
	const FName NeckOffsetName(TEXT("NeckOffset"));

	/** "Game/Crowd" for an asset anywhere under it; a material made in game counts as the one it was made from. */
	FString PackOf(const UObject* Asset)
	{
		if (const UMaterialInstanceDynamic* Dynamic = Cast<UMaterialInstanceDynamic>(Asset))
		{
			return PackOf(Dynamic->Parent.Get());
		}
		TArray<FString> Folders;
		if (Asset)
		{
			Asset->GetOutermost()->GetName().ParseIntoArray(Folders, TEXT("/"), true);
		}
		return Folders.Num() > 2 ? Folders[0] / Folders[1] : FString();
	}

	/** Takes PartName out of the visual's LOD sync, by reflection. What was done, for the log. */
	FString LeaveLODSync(AActor* Visual, const FName PartName, int32 Level)
	{
		TArray<UActorComponent*> Components;
		Visual->GetComponents(Components);
		for (UActorComponent* Sync : Components)
		{
			if (!Sync || Sync->GetClass()->GetName() != TEXT("LODSyncComponent"))
			{
				continue;
			}
			int32 Removed = 0;
			const FArrayProperty* List = FindFProperty<FArrayProperty>(Sync->GetClass(), TEXT("ComponentsToSync"));
			const FStructProperty* Entry = List ? CastField<FStructProperty>(List->Inner) : nullptr;
			const FNameProperty* EntryName = Entry ? FindFProperty<FNameProperty>(Entry->Struct, TEXT("Name")) : nullptr;
			if (EntryName)
			{
				FScriptArrayHelper_InContainer Entries(List, Sync);
				for (int32 At = Entries.Num() - 1; At >= 0; --At)
				{
					if (EntryName->GetPropertyValue_InContainer(Entries.GetRawPtr(At)) == PartName)
					{
						Entries.RemoveValues(At, 1);
						++Removed;
					}
				}
			}
			// The table that gives this part's level for each level of the body: the same level everywhere, in case the
			// sync still holds the part from before.
			int32 Levels = 0;
			const FMapProperty* Table = FindFProperty<FMapProperty>(Sync->GetClass(), TEXT("CustomLODMapping"));
			const FNameProperty* Key = Table ? CastField<FNameProperty>(Table->KeyProp) : nullptr;
			const FStructProperty* Value = Table ? CastField<FStructProperty>(Table->ValueProp) : nullptr;
			const FArrayProperty* Mapping = Value ? FindFProperty<FArrayProperty>(Value->Struct, TEXT("Mapping")) : nullptr;
			const FIntProperty* MappedLevel = Mapping ? CastField<FIntProperty>(Mapping->Inner) : nullptr;
			if (Key && MappedLevel)
			{
				FScriptMapHelper_InContainer Rows(Table, Sync);
				for (int32 Row = 0; Row < Rows.GetMaxIndex(); ++Row)
				{
					if (Rows.IsValidIndex(Row) && Key->GetPropertyValue(Rows.GetKeyPtr(Row)) == PartName)
					{
						FScriptArrayHelper_InContainer Values(Mapping, Rows.GetValuePtr(Row));
						for (int32 At = 0; At < Values.Num(); ++At)
						{
							MappedLevel->SetPropertyValue(Values.GetRawPtr(At), Level);
							++Levels;
						}
					}
				}
			}
			UFunction* Refresh = Sync->FindFunction(FName(TEXT("RefreshSyncComponents")));
			const bool bRefreshed = Removed > 0 && Refresh && Refresh->NumParms == 0;
			if (bRefreshed)
			{
				Sync->ProcessEvent(Refresh, nullptr);
			}
			return FString::Printf(TEXT("%d entry taken out of the LOD sync, %d levels of its table set to %d, %s"), Removed, Levels, Level,
				bRefreshed ? TEXT("sync refreshed") : TEXT("sync not refreshed"));
		}
		return TEXT("no LOD sync");
	}

	/**
	 * Paints the scalp in the hair's colour, on every material of the face that has a baked hair texture; with Other
	 * instead of the texture it had, when both are of the same kind (a material drawn for a virtual texture shows
	 * nothing of an ordinary one).
	 */
	void PaintScalp(AActor* Visual, float Melanin, float Redness, UTexture* Other)
	{
		TArray<USkeletalMeshComponent*> Skins;
		Visual->GetComponents(Skins);
		for (USkeletalMeshComponent* Face : Skins)
		{
			for (int32 Slot = 0; Face && Slot < Face->GetNumMaterials(); ++Slot)
			{
				UMaterialInterface* Material = Face->GetMaterial(Slot);
				UTexture* Scalp = nullptr;
				if (!Material || !Material->GetTextureParameterValue(FHashedMaterialParameterInfo(ScalpMapName), Scalp))
				{
					continue;
				}
				float WasMelanin = -1.f;
				float WasShown = -1.f;
				Material->GetScalarParameterValue(FHashedMaterialParameterInfo(MelaninName), WasMelanin);
				Material->GetScalarParameterValue(FHashedMaterialParameterInfo(ShowBakedName), WasShown);
				const bool bOther = Other && (!Scalp || Other->IsCurrentlyVirtualTextured() == Scalp->IsCurrentlyVirtualTextured());
				if (UMaterialInstanceDynamic* Painted = Face->CreateDynamicMaterialInstance(Slot, Material))
				{
					if (bOther)
					{
						Painted->SetTextureParameterValue(ScalpMapName, Other);
					}
					Painted->SetScalarParameterValue(MelaninName, Melanin);
					Painted->SetScalarParameterValue(RednessName, Redness);
					Painted->SetScalarParameterValue(ShowBakedName, 1.f);
				}
				UE_LOG(LogGTPPlayerHair, Log, TEXT("  scalp slot %d %s: had %s (%s), painted with %s, melanin %.2f -> %.2f, shown %.0f -> 1"), Slot, *Material->GetName(),
					Scalp ? *Scalp->GetName() : TEXT("nothing"), Scalp && Scalp->IsCurrentlyVirtualTextured() ? TEXT("virtual") : TEXT("not virtual"),
					bOther ? *Other->GetName() : (Other ? TEXT("the same: the other one is not the same kind of texture") : TEXT("the same")), WasMelanin, Melanin, WasShown);
			}
		}
	}

	/** What is drawn, not what was asked for: the materials of the face's sections at the level drawn last, and their scalp. */
	void SayDrawnScalp(const AActor* Visual)
	{
		TArray<USkeletalMeshComponent*> Skins;
		Visual->GetComponents(Skins);
		for (const USkeletalMeshComponent* Face : Skins)
		{
			const USkeletalMesh* Mesh = Face ? Face->GetSkeletalMeshAsset() : nullptr;
			const FSkeletalMeshRenderData* Drawn = Mesh ? Mesh->GetResourceForRendering() : nullptr;
			const int32 Level = Face ? Face->GetPredictedLODLevel() : INDEX_NONE;
			if (!Drawn || !Drawn->LODRenderData.IsValidIndex(Level))
			{
				continue;
			}
			const FSkeletalMeshLODInfo* Info = Mesh->GetLODInfo(Level);
			const auto& Sections = Drawn->LODRenderData[Level].RenderSections;
			for (int32 Index = 0; Index < Sections.Num(); ++Index)
			{
				int32 Slot = Sections[Index].MaterialIndex;
				if (Info && Info->LODMaterialMap.IsValidIndex(Index) && Info->LODMaterialMap[Index] != INDEX_NONE)
				{
					Slot = Info->LODMaterialMap[Index];
				}
				const UMaterialInterface* Material = Face->GetMaterial(Slot);
				UTexture* Scalp = nullptr;
				if (!Material || !Material->GetTextureParameterValue(FHashedMaterialParameterInfo(ScalpMapName), Scalp))
				{
					continue;
				}
				float Melanin = -1.f;
				Material->GetScalarParameterValue(FHashedMaterialParameterInfo(MelaninName), Melanin);
				UE_LOG(LogGTPPlayerHair, Log, TEXT("  drawn now: %s level %d, section %d, slot %d %s (made in game %d): scalp %s, melanin %.2f"), *Face->GetName(), Level, Index, Slot,
					*Material->GetName(), Material->IsA<UMaterialInstanceDynamic>() ? 1 : 0, Scalp ? *Scalp->GetName() : TEXT("nothing"), Melanin);
			}
		}
	}
}

void GTPPlaceFollowerBones()
{
	IConsoleVariable* Placed = IConsoleManager::Get().FindConsoleVariable(TEXT("a.UseSafeMeshPoseIndices"));
	int32 Asked = -1;
	if (Placed && FParse::Value(FCommandLine::Get(), TEXT("FreshShoulders="), Asked))
	{
		Placed->Set(Asked != 0 ? TEXT("1") : TEXT("0"), ECVF_SetByCommandline);
	}
	GTP_TRACE(LogGTPPlayerHair, TEXT("shoulders: bones that a body does not pose: %s"),
		!Placed ? TEXT("no such setting in this engine") : (Placed->GetBool() ? TEXT("placed from their parents") : TEXT("left where they were")));
}

void GTPDressPlayerHair(AActor* Visual, UPrimitiveComponent* Groom, UObject* GroomAsset, int32 ForcedLOD, UTexture* Scalp)
{
	UMeshComponent* Hair = Cast<UMeshComponent>(Groom);
	if (!Visual || !Hair || !GroomAsset)
	{
		return;
	}
	const FString Pack = PackOf(GroomAsset);
	FString Foreign;
	float Melanin = -1.f;
	float Redness = -1.f;
	for (int32 Slot = 0; Slot < Hair->GetNumMaterials(); ++Slot)
	{
		const UMaterialInterface* Material = Hair->GetMaterial(Slot);
		if (Material && PackOf(Material) != Pack)
		{
			Foreign += (Foreign.IsEmpty() ? TEXT("") : TEXT(", ")) + Material->GetPathName();
			if (Melanin < 0.f)
			{
				Material->GetScalarParameterValue(FHashedMaterialParameterInfo(MelaninName), Melanin);
				Material->GetScalarParameterValue(FHashedMaterialParameterInfo(RednessName), Redness);
			}
		}
	}
	if (!Foreign.IsEmpty())
	{
		Hair->EmptyOverrideMaterials();
		Hair->MarkRenderStateDirty();
		FString Own;
		for (int32 Slot = 0; Slot < Hair->GetNumMaterials(); ++Slot)
		{
			UMaterialInterface* Material = Hair->GetMaterial(Slot);
			Own += (Own.IsEmpty() ? TEXT("") : TEXT(", ")) + (Material ? Material->GetName() : FString(TEXT("none")));
			UMaterialInstanceDynamic* Coloured = Material && Melanin >= 0.f ? Hair->CreateDynamicMaterialInstance(Slot, Material) : nullptr;
			if (Coloured)
			{
				Coloured->SetScalarParameterValue(MelaninName, Melanin);
				Coloured->SetScalarParameterValue(RednessName, FMath::Max(0.f, Redness));
			}
		}
		UE_LOG(LogGTPPlayerHair, Log, TEXT("player hair %s: wore another character's materials (%s), now its own (%s), melanin %.2f redness %.2f"),
			*GroomAsset->GetName(), *Foreign, *Own, Melanin, Redness);
		if (Melanin >= 0.f)
		{
			PaintScalp(Visual, Melanin, FMath::Max(0.f, Redness), Scalp);
		}
	}
	ILODSyncInterface* Levels = Cast<ILODSyncInterface>(Hair);
	if (ForcedLOD >= 0 && Levels)
	{
		const int32 Was = Levels->GetForceRenderedLOD();
		const FString Said = LeaveLODSync(Visual, Hair->GetFName(), ForcedLOD);
		Levels->SetForceRenderedLOD(ForcedLOD);
		UE_LOG(LogGTPPlayerHair, Log, TEXT("player hair %s: level of detail was held at %d, now %d; %s"), *GroomAsset->GetName(), Was, Levels->GetForceRenderedLOD(), *Said);
	}
	SayDrawnScalp(Visual);
}

void GTPTuckPlayerNeck(AActor* Visual, float Cm)
{
	if (!Visual || Cm <= 0.f)
	{
		return;
	}
	TArray<USkeletalMeshComponent*> Skins;
	Visual->GetComponents(Skins);
	int32 Tucked = 0;
	float WasOffset = 0.f;
	for (USkeletalMeshComponent* Face : Skins)
	{
		for (int32 Slot = 0; Face && Slot < Face->GetNumMaterials(); ++Slot)
		{
			UMaterialInterface* Material = Face->GetMaterial(Slot);
			float Offset = 0.f;
			if (!Material || !Material->GetScalarParameterValue(FHashedMaterialParameterInfo(NeckOffsetName), Offset))
			{
				continue;
			}
			if (UMaterialInstanceDynamic* Head = Face->CreateDynamicMaterialInstance(Slot, Material))
			{
				Head->SetScalarParameterValue(NeckOffsetName, -Cm);
				WasOffset = Offset;
				++Tucked;
			}
		}
	}
	UE_LOG(LogGTPPlayerHair, Log, TEXT("player neck: %d head materials, shoulders of the head mesh %.1f cm under the clothes (were %.1f)"), Tucked, Cm, -WasOffset);
}

namespace
{
	/** How far the small bones of the shoulders are, on the body, from where their parents hold them (cm): what the head's skin hung from. */
	float ShouldersLeftBehind(const AActor* Visual, int32& OutBones, int32& OutLevel)
	{
		static const FName Small[] = {TEXT("clavicle_out_l"), TEXT("clavicle_out_r"), TEXT("clavicle_scap_l"), TEXT("clavicle_scap_r"),
			TEXT("clavicle_pec_l"), TEXT("clavicle_pec_r"), TEXT("spine_04_latissimus_l"), TEXT("spine_04_latissimus_r")};
		OutBones = 0;
		OutLevel = INDEX_NONE;
		float Worst = 0.f;
		TArray<USkeletalMeshComponent*> Skins;
		Visual->GetComponents(Skins);
		for (const USkeletalMeshComponent* Body : Skins)
		{
			const USkeletalMesh* Mesh = Body && !Body->LeaderPoseComponent.IsValid() ? Body->GetSkeletalMeshAsset() : nullptr;
			if (!Mesh)
			{
				continue;
			}
			const FReferenceSkeleton& Bones = Mesh->GetRefSkeleton();
			for (const FName& Name : Small)
			{
				const int32 Bone = Bones.FindBoneIndex(Name);
				const int32 Parent = Bone != INDEX_NONE ? Bones.GetParentIndex(Bone) : INDEX_NONE;
				if (Parent == INDEX_NONE)
				{
					continue;
				}
				const FVector Held = (Bones.GetRefBonePose()[Bone] * Body->GetSocketTransform(Bones.GetBoneName(Parent), RTS_Component)).GetLocation();
				const float Away = static_cast<float>(FVector::Dist(Held, Body->GetSocketTransform(Name, RTS_Component).GetLocation()));
				OutBones += Away > 2.f ? 1 : 0;
				Worst = FMath::Max(Worst, Away);
				OutLevel = Body->GetPredictedLODLevel();
			}
		}
		return Worst;
	}
}

void GTPTuckNeckForPose(const AActor* Visual, const USkeletalMeshComponent* Pose, float RestCm, float ArmsUpCm, float BentCm, float& Shown)
{
	if (!Visual || !Pose || RestCm <= 0.f || (ArmsUpCm <= RestCm && BentCm <= RestCm))
	{
		return;
	}
	const TCHAR* const Arms[2][2] = {{TEXT("upperarm_l"), TEXT("lowerarm_l")}, {TEXT("upperarm_r"), TEXT("lowerarm_r")}};
	float Highest = 0.f;
	for (const auto& Arm : Arms)
	{
		if (Pose->GetBoneIndex(Arm[0]) == INDEX_NONE || Pose->GetBoneIndex(Arm[1]) == INDEX_NONE)
		{
			return;
		}
		const FVector Along = (Pose->GetSocketLocation(Arm[1]) - Pose->GetSocketLocation(Arm[0])).GetSafeNormal();
		Highest = FMath::Max(Highest, FMath::RadiansToDegrees(FMath::Acos(FMath::Clamp(static_cast<float>(-Along.Z), -1.f, 1.f))));
	}
	// The back from the hips to the foot of the neck, against the vertical. Upright and walking: under 10 degrees.
	static const FName Hips(TEXT("pelvis"));
	static const FName Nape(TEXT("neck_01"));
	float Bent = 0.f;
	if (Pose->GetBoneIndex(Hips) != INDEX_NONE && Pose->GetBoneIndex(Nape) != INDEX_NONE)
	{
		const FVector Back = (Pose->GetSocketLocation(Nape) - Pose->GetSocketLocation(Hips)).GetSafeNormal();
		Bent = FMath::RadiansToDegrees(FMath::Acos(FMath::Clamp(static_cast<float>(Back.Z), -1.f, 1.f)));
	}
	// Walking and running swing the upper arm by 30 degrees or so: nothing moves then.
	const float ForArms = FMath::Lerp(RestCm, FMath::Max(RestCm, ArmsUpCm), FMath::SmoothStep(35.f, 65.f, Highest));
	const float ForBack = FMath::Lerp(RestCm, FMath::Max(RestCm, BentCm), FMath::SmoothStep(12.f, 28.f, Bent));
	const float Cm = FMath::Max(ForArms, ForBack);
	if (FMath::Abs(Cm - Shown) < 0.1f)
	{
		return;
	}
	const bool bFirst = Shown < 0.f;
	const bool bBentNow = BentCm > RestCm && ForBack >= BentCm - 0.1f && Shown < BentCm - 0.1f;
	Shown = Cm;
	int32 Moved = 0;
	TArray<USkeletalMeshComponent*> Skins;
	Visual->GetComponents(Skins);
	for (const USkeletalMeshComponent* Skin : Skins)
	{
		for (int32 Slot = 0; Skin && Slot < Skin->GetNumMaterials(); ++Slot)
		{
			UMaterialInstanceDynamic* Head = Cast<UMaterialInstanceDynamic>(Skin->GetMaterial(Slot));
			float Offset = 0.f;
			if (Head && Head->GetScalarParameterValue(FHashedMaterialParameterInfo(NeckOffsetName), Offset))
			{
				Head->SetScalarParameterValue(NeckOffsetName, -Cm);
				++Moved;
			}
		}
	}
	if (bFirst)
	{
		UE_LOG(LogGTPPlayerHair, Log, TEXT("player neck: follows the pose, %.1f cm under the clothes upright, %.1f cm with an arm out, %.1f cm bent (%d head materials)"), RestCm, ArmsUpCm, BentCm, Moved);
	}
	if (bBentNow)
	{
		int32 Behind = 0;
		int32 Level = INDEX_NONE;
		const float Away = ShouldersLeftBehind(Visual, Behind, Level);
		GTP_TRACE(LogGTPPlayerHair, TEXT("player neck: back bent by %.0f degrees, %.1f cm under the clothes; body level %d, %d of 8 small shoulder bones left behind, %.0f cm at most"),
			Bent, Cm, Level, Behind, Away);
	}
}
