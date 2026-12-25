#pragma once

#include "CoreMinimal.h"
#include "GTPBreakableLogic.h"
#include "Subsystems/WorldSubsystem.h"
#include "GTPBreakables.generated.h"

class AActor;
class AGTPVehicle;
class AStaticMeshActor;
class UHierarchicalInstancedStaticMeshComponent;
class UPrimitiveComponent;

namespace GTPCarFurniture
{
struct FOutline;
struct FShove;
}

GRANTHEFTPRALINE_API DECLARE_LOG_CATEGORY_EXTERN(LogGTPBreakables, Log, All);

/**
 * Street furniture that tips over or breaks when a car or the player hits it (0.4).
 *
 * The street props are instanced (one HISM actor per asset), so there is no actor per
 * object: this subsystem finds the instanced components tagged by the street's
 * placement script and, twenty times a second, tests vehicles and the player against
 * the instances near them. A hit instance is removed and replaced by a physics actor
 * thrown by the hit; GTPBreakableLogic.h decides (checked offline).
 *
 * Component tags (set by tools/city place_props.py from the placement tables):
 *   GTP_Breakable_R   tips over (bins, tables, chairs, bikes, pots)
 *   GTP_Breakable_C   breaks above an energy threshold (lamps, signs, hydrants)
 *   GTP_MassKg=<n>    mass of one object, kilograms (default 20 for R, 100 for C)
 *   GTP_BrokenMesh=<asset path>   optional: what stays in place once broken (stump, bent pole), fixed
 *   GTP_BrokenTopMesh=<asset path> optional: the part that falls, thrown as a physics body
 *   (with BrokenMesh alone, e.g. a bent sign, the instance is only replaced, no body)
 * Nothing runs when no component carries a tag. -Breakables=0 turns it off.
 *
 * Cars (GTPCarFurniture.h, 25 December): the outline of the thing is met, not the middle of its foot; once down it
 * touches no car, neither body nor wheels, and is shoved ahead and aside by rule; and a component without a tag whose
 * mesh is tagged elsewhere follows the same rule (the benches added to place Bellecour had none and stopped a car dead).
 * -CarFurniture=0 goes back.
 */
UCLASS(Config = Game)
class GRANTHEFTPRALINE_API UGTPBreakableSubsystem : public UWorldSubsystem
{
	GENERATED_BODY()

public:
	virtual bool ShouldCreateSubsystem(UObject* Outer) const override;
	virtual void OnWorldBeginPlay(UWorld& InWorld) override;
	virtual void Deinitialize() override;

	int32 GetThrownCount() const { return Thrown.Num(); }
	int32 GetTotalBroken() const { return TotalHit; }

	/** The kind and the mass of what Body holds, when it is furniture that gives way. */
	bool FindRule(const UPrimitiveComponent& Body, GTPBreak::EKind& OutKind, float& OutMassKg) const;

protected:
	/** Physics bodies alive at once; the oldest is removed beyond this. */
	UPROPERTY(Config)
	int32 MaxLiveM1 = 6;

	UPROPERTY(Config)
	int32 MaxLiveOther = 16;

	/** A thrown body disappears after this long (s). */
	UPROPERTY(Config)
	float ThrownLifetime = 25.f;

	UPROPERTY(Config)
	float CheckInterval = 0.05f;

	/** The impactor's box also covers where it will be this long ahead (s): a wide object (glass
	 *  container, bench) is tested by its centre, which a car only reaches after its body has hit
	 *  the static mesh (gate 68: a van at 34 km/h rolled over a glass container). Cars only, 0 = no lead. */
	UPROPERTY(Config)
	float LeadSeconds = 0.12f;

	UPROPERTY(Config)
	float MaxLeadCm = 150.f;

	/** Impactors slower than this are ignored (km/h). */
	UPROPERTY(Config)
	float MinImpactorKmh = 3.f;

	UPROPERTY(Config)
	float PlayerMassKg = 80.f;

private:
	struct FGroup
	{
		TWeakObjectPtr<UHierarchicalInstancedStaticMeshComponent> Component;
		GTPBreak::EKind Kind = GTPBreak::EKind::Tippable;
		float MassKg = 20.f;
		FSoftObjectPath BrokenMesh;
	FSoftObjectPath TopMesh;
	};

	void Collect();
	void RefreshImpactors();
	void Check();
	void SpawnFixed(UHierarchicalInstancedStaticMeshComponent* Source, UStaticMesh* Mesh, const FTransform& Transform);
	/** Blow: how it leaves under a car (GTPCarFurniture.h), null for the older rule. True: it gave way. */
	bool Hit(FGroup& Group, int32 InstanceIndex, const FVector& Direction, float ClosingCmS, float ImpactorMassKg, AActor* Impactor, const GTPCarFurniture::FShove* Blow = nullptr);
	void CheckCar(AGTPVehicle& Car, const FVector& Velocity, float MassKg);
	/** What is down and in the car's way is shoved again: nothing else keeps them apart. */
	void ShoveFallen(AGTPVehicle& Car, const GTPCarFurniture::FOutline& Outline, const FVector& Velocity, float MassKg, float LeadTime, double Low, double High);
	/** The car gives up LossCmS, shakes and is heard. */
	void TellCar(AGTPVehicle& Car, const FVector& Direction, float LossCmS, const FVector& Where, bool bFirst) const;
	/** Neither the bodies nor the wheels of the cars meet it. */
	static void LetCarsThrough(UPrimitiveComponent& Body);
	int32 MaxLive() const;

	TArray<FGroup> Groups;
	TArray<TWeakObjectPtr<AActor>> Impactors;
	TArray<TWeakObjectPtr<AStaticMeshActor>> Thrown;
	FTimerHandle CheckTimer;
	float NextRefresh = 0.f;
	bool bCarFurniture = true;
	int32 TotalHit = 0;
};
