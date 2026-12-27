#pragma once

#include "CoreMinimal.h"
#include "GTPWalkSignal.h"
#include "Subsystems/WorldSubsystem.h"
#include "UObject/SoftObjectPath.h"
#include "GTPWalkSignalSubsystem.generated.h"

class AActor;
class AGTPTrafficNetwork;
class UInstancedStaticMeshComponent;
class ULevel;
class UMaterialInstanceDynamic;
class UProceduralMeshComponent;

/**
 * Lights the pedestrian lights of the street (GTPWalkSignal.h): their painted men hidden, the one of the moment lit, from
 * the lights of the cars of their junction (AGTPTrafficNetwork::SecondsOfRedAcross). The nearest ones to the view only.
 * -WalkSignals=0: the painted men, as before.
 */
UCLASS(Config = Game)
class GRANTHEFTPRALINE_API UGTPWalkSignalSubsystem : public UTickableWorldSubsystem
{
	GENERATED_BODY()

public:
	virtual bool ShouldCreateSubsystem(UObject* Outer) const override;
	virtual void OnWorldBeginPlay(UWorld& InWorld) override;
	virtual void Deinitialize() override;
	virtual void Tick(float DeltaTime) override;
	virtual TStatId GetStatId() const override;

	/** What the people who cross go by too (UGTPCrowdSubsystem). */
	float GetSecondsToCross() const { return SecondsToCross; }

protected:
	/** Folder of the model: its instances are the lights (tools/city/details.py puts one on each kerb of a signalled crossing). */
	UPROPERTY(Config)
	FString LightFolder = TEXT("/TrafficLight_Pedestrian/");

	/** Lit material, with the colours BaseColor and Emissive and the number Roughness; without it, BasicShapeMaterial, that does not shine. */
	UPROPERTY(Config)
	FSoftObjectPath LampMaterial = FSoftObjectPath(TEXT("/Game/Environment/City/PresquIle/Materials/M_City_Kit.M_City_Kit"));

	/** Lights lit at once, and how far from the view (cm). */
	UPROPERTY(Config)
	int32 MostLit = 16;

	UPROPERTY(Config)
	float LitWithinCm = 12000.f;

	/** The green man goes out this long before the cars get their green (s). */
	UPROPERTY(Config)
	float SecondsToCross = 6.f;

	/** Brightness of a lit man, in middle greys of the picture. */
	UPROPERTY(Config)
	float LampGreys = 3.f;

private:
	struct FGroup
	{
		TWeakObjectPtr<UInstancedStaticMeshComponent> Component;
		int32 Known = INDEX_NONE;
	};

	/** The pieces put on one light. */
	struct FPieces
	{
		TWeakObjectPtr<UProceduralMeshComponent> Plates;
		TWeakObjectPtr<UProceduralMeshComponent> Standing;
		TWeakObjectPtr<UProceduralMeshComponent> Walking;
		/** Its place in Lights, or none. */
		int32 Light = INDEX_NONE;
	};

	void OnLevelAdded(ULevel* Level, UWorld* InWorld);
	/** The components that hold the lights, in the levels there now. */
	void FindGroups();
	/** Where each light stands, read again when one was broken. */
	void ReadLights();
	bool MakeMaterials();
	FPieces MakePieces();
	UProceduralMeshComponent* AddPiece(const GTPWalkSignal::FMesh& Shape, UMaterialInstanceDynamic* Paint);
	void Glow();
	const AGTPTrafficNetwork* GetTraffic();

	TArray<FGroup> Groups;
	TArray<FTransform> Lights;
	TArray<FPieces> Lit;
	TWeakObjectPtr<AGTPTrafficNetwork> Traffic;
	FDelegateHandle LevelAdded;
	bool bOn = false;
	bool bFindAgain = false;
	bool bTold = false;
	bool bShines = false;
	float NextLook = 0.f;
	float GlowNow = -1.f;

	UPROPERTY(Transient)
	TObjectPtr<AActor> Holder;

	UPROPERTY(Transient)
	TObjectPtr<UMaterialInstanceDynamic> PlatePaint;

	UPROPERTY(Transient)
	TObjectPtr<UMaterialInstanceDynamic> RedPaint;

	UPROPERTY(Transient)
	TObjectPtr<UMaterialInstanceDynamic> GreenPaint;
};
