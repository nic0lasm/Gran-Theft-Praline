#pragma once

#include "CoreMinimal.h"
#include "GTPLiteDriver.h"
#include "GTPPoliceFoot.h"
#include "GTPPoliceTactics.h"
#include "GTPUnitAvoid.h"
#include "GTPPoliceOfficer.generated.h"

class UAnimSequenceBase;
class UGTPWeaponComponent;
class UMeshComponent;

/** One rigid piece of the uniform (a cap, a vest, a belt): a static mesh hung on a bone of the body. */
USTRUCT()
struct FGTPOfficerAccessory
{
	GENERATED_BODY()

	/** Static mesh asset. */
	UPROPERTY()
	FSoftObjectPath Mesh;

	/** Bone of the body it follows (head, pelvis, ...). A bone the body does not have: the piece is left out. */
	UPROPERTY()
	FName Bone;

	/** Place, turn and size of the piece in the bone's own space (cm, degrees). */
	UPROPERTY()
	FVector Location = FVector::ZeroVector;

	UPROPERTY()
	FRotator Rotation = FRotator::ZeroRotator;

	UPROPERTY()
	float Scale = 1.f;
};

/**
 * A police officer on foot (ADR-0004, tactics in GTPPoliceTactics.h). Put on the ground by the
 * AGTPPoliceDirector when the player is on foot near a police car (or the car is stuck).
 * It runs at the player while the level is high enough and the police see them, goes to the last
 * known position and then sweeps a widening circle around it while searching, and shoots at three
 * stars or more (two once the player has fired or threatened), through the weapon of the combat
 * layer (UGTPWeaponComponent::FireAt). No navigation mesh: it steers straight and slides along
 * walls; the real path comes with the alleys (traboules) scenario.
 *
 * A pawn of its own with a light body (the AGTPLiteDriver mesh logic: the player's mesh unless
 * -LiteDriverMesh= says otherwise), one actor tick, no camera.
 *
 * The uniform (video of candidate 59: the officers were the player's orange mannequin with a pistol): when
 * UniformBody is set and loads, the officer is an assembled character of City Sample Crowds, like the people of
 * the street: a body, garments and a face that follow its pose, a colour on the garments, and rigid pieces hung on
 * its bones. Everything is read from the config, nothing is made here. -PoliceUniform=0 keeps the old body.
 */
UCLASS(NotBlueprintable, Config = Game)
class GRANTHEFTPRALINE_API AGTPPoliceOfficer : public AGTPLiteDriver
{
	GENERATED_BODY()

public:
	AGTPPoliceOfficer(const FObjectInitializer& ObjectInitializer);

	virtual void Tick(float DeltaSeconds) override;

	/** Slot among the officers of the director, for the search pattern. */
	void SetSlot(int32 InIndex, int32 InCount)
	{
		SlotIndex = InIndex;
		SlotCount = FMath::Max(1, InCount);
	}

	/** Points chosen by EQS (UGTPPoliceQueries), best first: the officer visits them in turn while searching; empty = the circle sweep. */
	void SetSearchPoints(const TArray<FVector>& Points) { SearchPoints = Points; }

	/** The walkways he goes by to where he does not see the player (GTPPoliceFoot.h); none: straight, round what he meets. */
	void SetWalkways(const TSharedPtr<GTPWalk::FGraph>& InWalkways) { Walkways = InWalkways; }
	/** Nothing left to shoot with (no round, or the gun was knocked out of his hand): he goes for the player to seize him. */
	bool IsEmptyHanded() const;
	/** Dead or on the ground: he is not on his way to anybody. */
	bool IsOutOfAction() const;
	/** Seconds spent far from the player (AGTPPoliceDirector::DropLeftOfficers). */
	float LeftSeconds = 0.f;

	/** Looping run animation; empty = the mesh's reference pose (slides). -PoliceRunAnim= overrides. */
	UPROPERTY(Config, EditAnywhere, Category = "Police")
	FSoftObjectPath RunAnimation;

	/** The uniform's body (a skeletal mesh of City Sample Crowds); empty or not loadable = no uniform. */
	UPROPERTY(Config, EditAnywhere, Category = "Police|Uniform")
	FSoftObjectPath UniformBody;

	/** Garments made for that body (skeletal meshes on its skeleton): they follow its pose. */
	UPROPERTY(Config, EditAnywhere, Category = "Police|Uniform")
	TArray<FSoftObjectPath> UniformClothes;

	/** The head (the crowd's bodies have none of their own); it follows the body's pose. */
	UPROPERTY(Config, EditAnywhere, Category = "Police|Uniform")
	FSoftObjectPath UniformFace;

	/** Short hair painted on that head: the first of these that is in the project (the hero's, then the pack's); none = bare. */
	UPROPERTY(Config, EditAnywhere, Category = "Police|Uniform")
	FSoftObjectPath UniformScalpHair = FSoftObjectPath(TEXT("/Game/MetaHumans/GTP/Nicolito/T_GTP_FadeHair.T_GTP_FadeHair"));
	UPROPERTY(Config, EditAnywhere, Category = "Police|Uniform")
	FSoftObjectPath UniformScalpHairElse = FSoftObjectPath(TEXT("/Game/Crowd/Character/Shared/Textures/Hair/Hair_S_AfroFade_baked/Hair_S_AfroFade_baked.Hair_S_AfroFade_baked"));

	/** Shoulders of the head mesh this far under the shirt (cm): the skin came through it when he runs. 0 = as made. */
	UPROPERTY(Config, EditAnywhere, Category = "Police|Uniform")
	float UniformNeckTuckCm = 4.f;

	/** Looping run animation made for the uniform's body (another skeleton than the mannequin's). */
	UPROPERTY(Config, EditAnywhere, Category = "Police|Uniform")
	FSoftObjectPath UniformRunAnimation;

	/** What he plays when he stands, on that same body. Empty: the run loop is held still. -PoliceStand=0: he runs on the spot, as before. */
	UPROPERTY(Config, EditAnywhere, Category = "Police|Uniform")
	FSoftObjectPath UniformIdleAnimation;

	/** Yaw of the uniform's body inside the capsule. */
	UPROPERTY(Config, EditAnywhere, Category = "Police|Uniform")
	float UniformYawOffset = -90.f;

	/** The colour of the garments (navy blue). Given to the materials in the two ways below; both empty: no colour. */
	UPROPERTY(Config, EditAnywhere, Category = "Police|Uniform")
	FLinearColor UniformColour = FLinearColor(0.012f, 0.02f, 0.06f, 1.f);

	/**
	 * Folder of the garments' own materials: for slot N of the garment G, MI_GTP_Uniform_G_N when it exists (navy
	 * blue children of Epic's materials, made in the editor by tools/police/unreal/make_police_look.py, out of Git).
	 * Cooked materials: nothing is made at run time, unlike the two ways below.
	 */
	UPROPERTY(Config, EditAnywhere, Category = "Police|Uniform")
	FString UniformMaterialFolder = TEXT("/Game/Crowd/GTP/Police");

	/** Vector parameters of the garments' materials that take the colour (a dynamic material instance per slot). */
	UPROPERTY(Config, EditAnywhere, Category = "Police|Uniform")
	TArray<FName> UniformColourParameters;

	/** First of the four custom primitive data floats that take the colour, for materials that read it there; -1 = none. */
	UPROPERTY(Config, EditAnywhere, Category = "Police|Uniform")
	int32 UniformColourDataIndex = -1;

	/** Cap, vest, belt: rigid pieces on the bones of the body. */
	UPROPERTY(Config, EditAnywhere, Category = "Police|Uniform")
	TArray<FGTPOfficerAccessory> UniformAccessories;

protected:
	virtual void BeginPlay() override;
	virtual void EndPlay(const EEndPlayReason::Type EndPlayReason) override;

private:
	bool HasLineOfSight(const FVector& From, const AActor& Target) const;
	/**
	 * Something within a step along Direction (flat, unit length): scenery or a car, Ignored left out (the one he is
	 * after). OutNormal: the way its face is turned, flat.
	 */
	bool IsWayBlocked(const FVector& Direction, const AActor* Ignored, FVector& OutNormal) const;
	/** Round what stands in his way, the same hand on it until the way is free (GTPUnitAvoid.h). */
	FGTPFootDetour Detour;
	/** The way on foot to where he goes when he does not see the player. */
	TSharedPtr<GTPWalk::FGraph> Walkways;
	GTPPoliceFoot::FSettings FootSettings;
	GTPPoliceFoot::FWalk Walk;
	bool bWalkTold = false;
	/** Standing on a car (it drove into him, or he got out onto it): he jumps off, to the side. */
	void GetOffCars();
	float NextJumpOffTime = 0.f;
	/** Told once in the log that he has nothing left to shoot with. */
	bool bEmptyTold = false;
	int32 JumpsOff = 0;
	/** Puts the uniform on; false when there is none to put on (the body the lite driver chose stays). */
	bool WearUniform();

	/** The run loop while he moves, the other one while he stands. */
	void PlayStride();
	/** The level is back to zero (an arrest, a death, a pursuit lost): he stops where he is and puts his weapon away. */
	void StandDown();
	UPROPERTY(Transient)
	TObjectPtr<UAnimSequenceBase> RunLoop;
	UPROPERTY(Transient)
	TObjectPtr<UAnimSequenceBase> StandLoop;
	bool bStandsStill = false;
	bool bRunLoopOn = true;
	bool bStoodDown = false;
	/** Stands where he shoots from (GTPPoliceTactics::HoldRange). */
	bool bHoldsFire = false;
	/** Says once how far his feet are from the ground, measured on his bones. */
	void WatchFeet();
	bool bFeetTold = false;
	bool bDeadTold = false;
	int32 FeetLooks = 0;
	float LowestFootCm = 0.f;

	/** The garments, the face and the rigid pieces. */
	UPROPERTY(Transient)
	TArray<TObjectPtr<UMeshComponent>> UniformParts;

	UPROPERTY(VisibleAnywhere)
	TObjectPtr<UGTPWeaponComponent> Weapon;

	TArray<FVector> SearchPoints;
	GTPPoliceTactics::FSettings Tactics;
	int32 SlotIndex = 0;
	int32 SlotCount = 1;
	float FireCooldown = 0.f;
	float SpawnTime = 0.f;
	float SearchSeconds = 0.f;
	float NextLosTime = 0.f;
	bool bLosCached = false;
};
