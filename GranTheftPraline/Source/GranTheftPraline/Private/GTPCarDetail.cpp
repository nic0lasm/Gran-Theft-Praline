#include "GTPCarDetail.h"

#include "GTPCarLevels.h"
#include "GTPLog.h"
#include "GTPVehicle.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "Engine/SkinnedAssetCommon.h"
#include "Engine/World.h"
#include "EngineUtils.h"
#include "GameFramework/PlayerController.h"
#include "Camera/PlayerCameraManager.h"
#include "Materials/MaterialInterface.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"
#include "PerPlatformProperties.h"
#include "Rendering/SkeletalMeshLODRenderData.h"
#include "Rendering/SkeletalMeshRenderData.h"

DEFINE_LOG_CATEGORY_STATIC(LogGTPCarLevels, Log, All);

namespace
{
	struct FCarLevelsState
	{
		bool bOn = true;
		GTPCarLevels::FRules Rules;
		/** The meshes whose finest level is left sooner, and the image at which it was done. */
		TMap<FName, uint64> MovedAt;
		TSet<FName> ToldMeshes;
	};

	FCarLevelsState& CarLevelsState()
	{
		static FCarLevelsState Kept = []
		{
			FCarLevelsState Read;
			int32 LevelsSwitch = 1;
			FParse::Value(FCommandLine::Get(), TEXT("CarLevels="), LevelsSwitch);
			Read.bOn = LevelsSwitch != 0;
			FParse::Value(FCommandLine::Get(), TEXT("CarFine="), Read.Rules.FineMetres);
			Read.Rules.FineMetres = FMath::Clamp(Read.Rules.FineMetres, 2.f, 50.f);
			GTP_TRACE(LogGTPCarLevels, TEXT("car levels: %s"), Read.bOn
				? *FString::Printf(TEXT("a heavy car is drawn from its finest level up to %.1f m (-CarFine=M, -CarLevels=0: as its mesh sets it)"), Read.Rules.FineMetres)
				: TEXT("as the meshes set them (-CarLevels=0)"));
			return Read;
		}();
		return Kept;
	}

	int32 VerticesOfLevel(const FSkeletalMeshRenderData& Data, int32 Level)
	{
		return Data.LODRenderData.IsValidIndex(Level) ? static_cast<int32>(Data.LODRenderData[Level].GetNumVertices()) : 0;
	}

	/** Once per mesh: its levels, from how far each is drawn on foot, and what each is made of. */
	void TellMesh(const USkeletalMesh& Mesh, const FSkeletalMeshRenderData& Data, float RadiusCm, const GTPCarLevels::FRules& Rules, float SizeBefore)
	{
		FString LevelsText;
		for (int32 Level = 0; Level < Data.LODRenderData.Num(); ++Level)
		{
			const FSkeletalMeshLODInfo* Info = Mesh.GetLODInfo(Level);
			int32 AllTriangles = 0;
			FString Pieces;
			const auto& Sections = Data.LODRenderData[Level].RenderSections;
			for (int32 Index = 0; Index < Sections.Num(); ++Index)
			{
				const int32 Triangles = static_cast<int32>(Sections[Index].NumTriangles);
				AllTriangles += Triangles;
				int32 Slot = Sections[Index].MaterialIndex;
				if (Info && Info->LODMaterialMap.IsValidIndex(Index) && Info->LODMaterialMap[Index] != INDEX_NONE)
				{
					Slot = Info->LODMaterialMap[Index];
				}
				const UMaterialInterface* Material = Mesh.GetMaterials().IsValidIndex(Slot) ? ToRawPtr(Mesh.GetMaterials()[Slot].MaterialInterface) : nullptr;
				Pieces += FString::Printf(TEXT("%s%s %d"), Pieces.IsEmpty() ? TEXT("") : TEXT(", "), *GetNameSafe(Material), Triangles);
			}
			const float Size = Info ? Info->ScreenSize.GetValue() : 0.f;
			const float From = Level == 0 ? 0.f : GTPCarLevels::MetresFor(RadiusCm, Size, Rules.ViewDegrees, Rules.Aspect);
			LevelsText += FString::Printf(TEXT(" | level %d from %.1f m (size %.2f): %d vertices, %d triangles (%s)"), Level, From, Size,
				VerticesOfLevel(Data, Level), AllTriangles, *Pieces);
		}
		GTP_TRACE(LogGTPCarLevels, TEXT("car levels: %s, radius %.0f cm, second level was from %.1f m%s"), *Mesh.GetName(), RadiusCm,
			GTPCarLevels::MetresFor(RadiusCm, SizeBefore, Rules.ViewDegrees, Rules.Aspect), *LevelsText);
	}
}

void GTPCarDetail::Prepare(USkeletalMeshComponent* Part)
{
	USkeletalMesh* Mesh = Part ? Part->GetSkeletalMeshAsset() : nullptr;
	const FSkeletalMeshRenderData* Data = Mesh ? Mesh->GetResourceForRendering() : nullptr;
	if (!Data || Data->LODRenderData.Num() < 2)
	{
		return;
	}
	FSkeletalMeshLODInfo* Second = Mesh->GetLODInfo(1);
	if (!Second)
	{
		return;
	}
	FCarLevelsState& CarLevels = CarLevelsState();
	const FName MeshName = Mesh->GetFName();
	const float RadiusCm = static_cast<float>(Mesh->GetBounds().SphereRadius);
	const float SizeBefore = Second->ScreenSize.GetValue();
	// In the editor the mesh itself would be changed, and could be saved so.
	if (CarLevels.bOn && !GIsEditor)
	{
		const float Wanted = GTPCarLevels::SecondLevelSize(VerticesOfLevel(*Data, 0), SizeBefore, RadiusCm, CarLevels.Rules);
		if (Wanted > SizeBefore + 0.001f)
		{
			Second->ScreenSize = FPerPlatformFloat(Wanted);
			Second->LODHysteresis = CarLevels.Rules.Hysteresis;
			CarLevels.MovedAt.Add(MeshName, GFrameCounter);
		}
	}
	// What draws the part copied the sizes when it was made: this one, and those of the map that start at the same image.
	if (const uint64* Moved = CarLevels.MovedAt.Find(MeshName); Moved && *Moved == GFrameCounter)
	{
		Part->MarkRenderStateDirty();
	}
	if (!CarLevels.ToldMeshes.Contains(MeshName))
	{
		CarLevels.ToldMeshes.Add(MeshName);
		TellMesh(*Mesh, *Data, RadiusCm, CarLevels.Rules, SizeBefore);
	}
}

int32 GTPCarDetail::LevelForPlayer(const USkeletalMeshComponent* Part)
{
	const USkeletalMesh* Mesh = Part ? Part->GetSkeletalMeshAsset() : nullptr;
	return Mesh && CarLevelsState().MovedAt.Contains(Mesh->GetFName()) ? 1 : 0;
}

void GTPCarDetail::Tell(const UWorld& World)
{
	const APlayerController* Viewer = World.GetFirstPlayerController();
	if (!Viewer || !Viewer->PlayerCameraManager)
	{
		return;
	}
	static const FName StaticTag(TEXT("GTPRenderStatic"));
	const FVector Eye = Viewer->PlayerCameraManager->GetCameraLocation();
	constexpr int32 MostLevels = 4;
	int32 PartsAt[MostLevels] = {};
	int64 VerticesAt[MostLevels] = {};
	int32 DrawnCars = 0, StaticParts = 0, ShadowParts = 0;
	int64 ShadowVertices = 0;
	FString Finest;
	for (TActorIterator<AGTPVehicle> It(&World); It; ++It)
	{
		TArray<const USkeletalMeshComponent*, TInlineAllocator<4>> Parts;
		Parts.Add(It->GetMesh());
		for (const USkeletalMeshComponent* Look : It->GetLookComponents())
		{
			Parts.Add(Look);
		}
		bool bDrawn = false;
		for (const USkeletalMeshComponent* Part : Parts)
		{
			const USkeletalMesh* Mesh = Part ? Part->GetSkeletalMeshAsset() : nullptr;
			const FSkeletalMeshRenderData* Data = Mesh ? Mesh->GetResourceForRendering() : nullptr;
			if (!Data || !Part->IsVisible() || !Part->WasRecentlyRendered(0.3f))
			{
				continue;
			}
			bDrawn = true;
			if (Part->ComponentHasTag(StaticTag))
			{
				// Drawn as a static mesh: the renderer picks its level by itself.
				++StaticParts;
				continue;
			}
			const int32 Level = Part->GetPredictedLODLevel();
			const int32 LevelVertices = VerticesOfLevel(*Data, Level);
			const int32 Column = FMath::Clamp(Level, 0, MostLevels - 1);
			++PartsAt[Column];
			VerticesAt[Column] += LevelVertices;
			if (Part->CastShadow)
			{
				++ShadowParts;
				ShadowVertices += LevelVertices;
			}
			if (Level == 0)
			{
				Finest += FString::Printf(TEXT("%s%s%s at %.1f m"), Finest.IsEmpty() ? TEXT("") : TEXT(", "), *Mesh->GetName(),
					It->IsPlayersCar() ? TEXT(" (the player's)") : TEXT(""), FVector::Dist(Eye, Part->Bounds.Origin) / 100.0);
			}
		}
		DrawnCars += bDrawn ? 1 : 0;
	}
	if (DrawnCars == 0)
	{
		return;
	}
	FString ByLevel;
	for (int32 Level = 0; Level < MostLevels; ++Level)
	{
		ByLevel += FString::Printf(TEXT("%slevel %d: %d (%lld k vertices)"), Level == 0 ? TEXT("") : TEXT(", "), Level, PartsAt[Level], VerticesAt[Level] / 1000);
	}
	GTP_TRACE(LogGTPCarLevels, TEXT("car levels: %d cars drawn, parts by %s, %d as static meshes | shadows: %d parts, %lld k vertices | finest: %s"),
		DrawnCars, *ByLevel, StaticParts, ShadowParts, ShadowVertices / 1000, Finest.IsEmpty() ? TEXT("none") : *Finest);
}
