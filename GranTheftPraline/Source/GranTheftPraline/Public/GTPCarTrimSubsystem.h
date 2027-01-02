#pragma once

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"
#include "GTPCarTrimSubsystem.generated.h"

class AGTPVehicle;
class UGTPEnvironmentSubsystem;
class UMaterialInstanceDynamic;
class UProceduralMeshComponent;
class USkeletalMeshComponent;

/**
 * Puts the pieces of GTPCarTrim.h on our three cars, within 30 m of the view: a tread all round each wheel, a plain oval
 * over each badge. They wear the car's own material, cast no shadow, and nothing is changed in the assets.
 * And at night, as far as the cars are seen, a lit glass on each of their headlights and tail lights, brighter when they brake.
 * -CarTyres=0: no treads. -CarBadges=0: the badges show. -CarTrimNear=M: other distance.
 * The police car and its kin have lamps that can shine, which nothing lit: their own paint is asked for it.
 * -CarLamps=0: the lamps light the road without shining themselves. -CarLampGreys=N: the headlights, in middle greys.
 */
UCLASS()
class GRANTHEFTPRALINE_API UGTPCarTrimSubsystem : public UTickableWorldSubsystem
{
	GENERATED_BODY()

public:
	virtual bool ShouldCreateSubsystem(UObject* Outer) const override;
	virtual void Initialize(FSubsystemCollectionBase& Collection) override;
	virtual void Tick(float DeltaTime) override;
	virtual TStatId GetStatId() const override;

private:
	struct FWorn
	{
		/** Its place in GTPCarTrim::Models(), or none: another kind of car. */
		int32 Model = INDEX_NONE;
		bool bMade = false;
		bool bShown = false;
		TArray<TWeakObjectPtr<UProceduralMeshComponent>> Tyres;
		/** One for each oval of the model, null if it was not made. */
		TArray<TWeakObjectPtr<UProceduralMeshComponent>> Ovals;
		/** The lit glasses: headlights, then tail lights. Made the first time they are wanted. */
		TWeakObjectPtr<UProceduralMeshComponent> Lamps;
		bool bLampsShown = false;
		/** Another kind of car: the paints of its own lamps, looked for the first time they are wanted. */
		bool bLookedForOwnLamps = false;
		TArray<TWeakObjectPtr<UMaterialInstanceDynamic>> OwnLamps;
		/** What they were last told (nits of the headlights, 0: out). */
		float OwnNits = 0.f;
		bool bOwnBraking = false;
	};

	void Make(AGTPVehicle& Car, USkeletalMeshComponent& Hull, FWorn& Worn);
	/** Shown or not, in the car's paint of the moment, and pushed in where the car is dented. */
	void Keep(const USkeletalMeshComponent& Hull, FWorn& Worn, bool bShow) const;

	/** The paint of the lit glasses, as bright as the hour wants. False: nothing to light. */
	bool KeepLampPaint(const UGTPEnvironmentSubsystem& Hour);
	void MakeLamps(AGTPVehicle& Car, USkeletalMeshComponent& Hull, FWorn& Worn) const;
	void KeepLamps(const USkeletalMeshComponent& Hull, FWorn& Worn, bool bShow, bool bBraking, double Metres) const;

	void KeepOwnLamps(const AGTPVehicle& Car, FWorn& Worn, float Nits, bool bBraking);

	TMap<TWeakObjectPtr<AGTPVehicle>, FWorn> Cars;
	/** Headlights, tail lights, tail lights of a car that brakes. */
	UPROPERTY(Transient)
	TArray<TObjectPtr<UMaterialInstanceDynamic>> LampPaints;
	TSet<int32> ToldModels;
	bool bTyres = true;
	bool bOvals = true;
	bool bLamps = true;
	float LampNearMetres = 250.f;
	float HeadlightGreys = 15.f;
	float LampGlowNow = -1.f;
	float NearMetres = 30.f;
	float NextLook = 0.f;
	float NextTold = 30.f;
};
