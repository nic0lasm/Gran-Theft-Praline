#include "GTPCityRenderTuning.h"

#include "Components/InstancedStaticMeshComponent.h"
#include "Components/StaticMeshComponent.h"
#include "Engine/StaticMesh.h"
#include "Engine/Level.h"
#include "Engine/World.h"
#include "GameFramework/Actor.h"
#include "GTPCityTuningCore.h"
#include "GTPLog.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"

DEFINE_LOG_CATEGORY_STATIC(CityRenderTuning, Log, All);   // lines read "CityRenderTuning: ..." in every build

bool UGTPCityRenderTuning::ShouldCreateSubsystem(UObject* Outer) const
{
	const UWorld* World = Cast<UWorld>(Outer);
	return World && World->IsGameWorld() && Super::ShouldCreateSubsystem(Outer);
}

bool UGTPCityRenderTuning::ParseCullList(const FString& List, TMap<FString, float>& Out)
{
	TArray<FString> Pairs;
	List.ParseIntoArray(Pairs, TEXT(","));
	for (const FString& Pair : Pairs)
	{
		FString Key, Value;
		if (!Pair.Split(TEXT("="), &Key, &Value) || Key.TrimStartAndEnd().IsEmpty())
		{
			return false;
		}
		Out.Add(Key.TrimStartAndEnd(), FCString::Atof(*Value));
	}
	return Out.Num() > 0;
}

FString UGTPCityRenderTuning::ImpliedFamily(const FString& MeshPath)
{
	// Persistent level of the quarter (import_city.py, GTP_CITY_LEVEL=quarter): plain static mesh
	// actors, recognised by their mesh folder so a map built before the tags still answers.
	if (MeshPath.Contains(TEXT("/CellProxies/")))
	{
		return TEXT("proxy");
	}
	if (MeshPath.Contains(TEXT("/Terrain/")))
	{
		return TEXT("terrain");
	}
	// Photographed fronts and shop names (place_photo_fronts.py), one folder per block.
	if (MeshPath.Contains(TEXT("/PhotoFronts/Enseignes")))
	{
		return TEXT("photonames");
	}
	if (MeshPath.Contains(TEXT("/PhotoFronts/")))
	{
		return TEXT("photofronts");
	}
	return FString();
}

void UGTPCityRenderTuning::OnWorldBeginPlay(UWorld& InWorld)
{
	Super::OnWorldBeginPlay(InWorld);
	FString List;
	if (FParse::Value(FCommandLine::Get(), TEXT("CityCull="), List, false) && !ParseCullList(List, CullM))
	{
		GTP_TRACE(CityRenderTuning, TEXT("-CityCull=%s not understood (want family=metres,...)"), *List);
		CullM.Reset();
	}
	float Below = -1.f;
	if (FParse::Value(FCommandLine::Get(), TEXT("CityPropShadowBelow="), Below))
	{
		ShadowBelowM = Below;
		bShadowBelowGiven = true;
	}
	int32 Proxies = 1;
	if (FParse::Value(FCommandLine::Get(), TEXT("CityProxies="), Proxies))
	{
		bHideProxies = Proxies == 0;
	}
	FString Names;
	if (FParse::Value(FCommandLine::Get(), TEXT("CityNoRays="), Names, false))
	{
		Names.ParseIntoArray(NoRaysFamilies, TEXT(","));
	}
	Names.Reset();
	if (FParse::Value(FCommandLine::Get(), TEXT("CityNoShadow="), Names, false))
	{
		Names.ParseIntoArray(NoShadowFamilies, TEXT(","));
	}
	int32 CellDefaults = 1;
	FParse::Value(FCommandLine::Get(), TEXT("CityCellDefaults="), CellDefaults);
	bCellDefaults = CellDefaults != 0;
	// Integer percent: -CityCellDetailScale=0.5 crashed the Shipping build at launch on M1 (11/11,
	// cause not found off the Mac), so the lever takes a whole number and is bounded.
	int32 Pct = GTPCityTuning::DefaultCellDetailPct;
	FParse::Value(FCommandLine::Get(), TEXT("CityCellDetailPct="), Pct);
	CellDetailPct = GTPCityTuning::ClampPct(Pct);
	int32 Report = 0;
	FParse::Value(FCommandLine::Get(), TEXT("CityTuneReport="), Report);
	// Cell levels get their defaults as they stream in, so the subsystem listens whenever the
	// defaults are on; the persistent level is only touched by explicit levers.
	if (CullM.Num() > 0 || ShadowBelowM >= 0.f || bHideProxies || Report != 0
		|| NoRaysFamilies.Num() > 0 || NoShadowFamilies.Num() > 0)
	{
		Apply(InWorld.PersistentLevel);
	}
	LevelAddedHandle = FWorldDelegates::LevelAddedToWorld.AddUObject(this, &UGTPCityRenderTuning::OnLevelAdded);
}

bool UGTPCityRenderTuning::IsCellLevel(const FString& LevelPackageName)
{
	return LevelPackageName.Contains(TEXT("L_City_Cell"));
}

void UGTPCityRenderTuning::CellDefaultCull(TMap<FString, float>& Out)
{
	// Compensation of the cells' furniture and details (optimisation thread, 11/11): courtyard
	// facades and shop signs drawn closer; the props and details percentage is CellDetailPct.
	Out.Add(TEXT("court"), 60.f);
	Out.Add(TEXT("sign"), 45.f);
}

void UGTPCityRenderTuning::Deinitialize()
{
	FWorldDelegates::LevelAddedToWorld.Remove(LevelAddedHandle);
	Super::Deinitialize();
}

void UGTPCityRenderTuning::OnLevelAdded(ULevel* Level, UWorld* World)
{
	if (World == GetWorld())
	{
		Apply(Level);
	}
}

void UGTPCityRenderTuning::Apply(ULevel* Level)
{
	if (!Level)
	{
		return;
	}
	const FString LevelName = Level->GetOuter()->GetName();
	const bool bCell = bCellDefaults && IsCellLevel(LevelName);
	TMap<FString, float> Cull;
	float ShadowBelow = ShadowBelowM;
	int32 SetPct = 100;
	if (bCell)
	{
		CellDefaultCull(Cull);
		if (!bShadowBelowGiven)
		{
			ShadowBelow = 1.0f;   // furniture and details under 1 m cast no shadow in the cells
		}
		SetPct = CellDetailPct;
	}
	Cull.Append(CullM);   // the command line wins over the cell defaults
	// Per family: components found (tagged or implied) and components this pass changed.
	TMap<FString, FIntPoint> Counts;
	for (AActor* Actor : Level->Actors)
	{
		if (!Actor)
		{
			continue;
		}
		TInlineComponentArray<UStaticMeshComponent*> Comps(Actor);
		for (UStaticMeshComponent* Comp : Comps)
		{
			UInstancedStaticMeshComponent* Ism = Cast<UInstancedStaticMeshComponent>(Comp);
			TArray<FString> Families;
			float SizeCm = -1.f;
			for (const FName& Tag : Comp->ComponentTags)
			{
				const FString S = Tag.ToString();
				if (S.StartsWith(TEXT("GTP_Cull_")))
				{
					Families.AddUnique(S.RightChop(9));
				}
				else if (S.StartsWith(TEXT("GTP_SizeCm=")))
				{
					SizeCm = FCString::Atof(*S.RightChop(11));
				}
			}
			if (Families.Num() == 0 && !Ism && Comp->GetStaticMesh())
			{
				const FString Implied = ImpliedFamily(Comp->GetStaticMesh()->GetPathName());
				if (!Implied.IsEmpty())
				{
					Families.Add(Implied);
				}
			}
			if (Families.Num() == 0)
			{
				continue;
			}
			bool bTouched = false;
			for (const FString& Family : Families)
			{
				if (const float* M = Cull.Find(Family))
				{
					if (*M <= 0.f)
					{
						// 0 m: never drawn (a cull distance of 0 would mean "never culled").
						if (Comp->IsVisible())
						{
							Comp->SetVisibility(false);
						}
					}
					else
					{
						const int32 End = FMath::RoundToInt(*M * 100.f);
						if (Ism)
						{
							Ism->SetCullDistances(FMath::RoundToInt(End * 0.8f), End);
						}
						else
						{
							Comp->SetCullDistance(float(End));
						}
					}
					bTouched = true;
				}
				else if (Ism && SetPct < 100 && Ism->InstanceEndCullDistance > 0
					&& (Family.StartsWith(TEXT("props_")) || Family.StartsWith(TEXT("details_"))))
				{
					// Generated distances (size class or per-row cull_m) scaled down as a whole.
					const int32 End = GTPCityTuning::ScaledEndCm(Ism->InstanceEndCullDistance, SetPct);
					Ism->SetCullDistances(GTPCityTuning::StartCm(End), End);
					bTouched = true;
				}
				if (bHideProxies && Family == TEXT("proxy") && Comp->IsVisible())
				{
					// Component visibility, not the actor's: UGTPCityStreaming hides and shows the
					// proxy actor as cells load, and both must be visible to draw.
					Comp->SetVisibility(false);
					bTouched = true;
				}
				if (NoRaysFamilies.Contains(Family) && Comp->bVisibleInRayTracing)
				{
					Comp->bVisibleInRayTracing = false;
					Comp->MarkRenderStateDirty();
					bTouched = true;
				}
				if (NoShadowFamilies.Contains(Family) && Comp->CastShadow)
				{
					Comp->SetCastShadow(false);
					bTouched = true;
				}
			}
			if (ShadowBelow >= 0.f && SizeCm >= 0.f && SizeCm < ShadowBelow * 100.f && Comp->CastShadow)
			{
				Comp->SetCastShadow(false);
				bTouched = true;
			}
			FIntPoint& C = Counts.FindOrAdd(Families[0]);
			C.X += 1;
			C.Y += bTouched ? 1 : 0;
		}
	}
	Counts.KeySort([](const FString& A, const FString& B) { return A < B; });
	FString Line;
	int32 Changed = 0;
	for (const TPair<FString, FIntPoint>& It : Counts)
	{
		Line += FString::Printf(TEXT(" %s=%d/%d"), *It.Key, It.Value.Y, It.Value.X);
		Changed += It.Value.Y;
	}
	// "<level> <changed> components changed; family=changed/found ..."
	GTP_TRACE(CityRenderTuning, TEXT("%s%s %d components changed;%s"), *LevelName, bCell ? TEXT(" (cell defaults)") : TEXT(""), Changed,
		Line.IsEmpty() ? TEXT(" no tagged component") : *Line);
}
