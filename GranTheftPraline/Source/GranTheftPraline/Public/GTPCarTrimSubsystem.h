#pragma once

#include "CoreMinimal.h"
#include "Subsystems/WorldSubsystem.h"
#include "GTPCarTrimSubsystem.generated.h"

class AGTPVehicle;
class UProceduralMeshComponent;
class USkeletalMeshComponent;

/**
 * Puts the pieces of GTPCarTrim.h on our three cars, within 30 m of the view: a tread all round each wheel, a plain oval
 * over each badge. They wear the car's own material, cast no shadow, and nothing is changed in the assets.
 * -CarTyres=0: no treads. -CarBadges=0: the badges show. -CarTrimNear=M: other distance.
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
	};

	void Make(AGTPVehicle& Car, USkeletalMeshComponent& Hull, FWorn& Worn);
	/** Shown or not, in the car's paint of the moment, and pushed in where the car is dented. */
	void Keep(const USkeletalMeshComponent& Hull, FWorn& Worn, bool bShow) const;

	TMap<TWeakObjectPtr<AGTPVehicle>, FWorn> Cars;
	TSet<int32> ToldModels;
	bool bTyres = true;
	bool bOvals = true;
	float NearMetres = 30.f;
	float NextLook = 0.f;
	float NextTold = 30.f;
};
