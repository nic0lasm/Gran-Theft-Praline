#pragma once

#include "CoreMinimal.h"
#include "GTPErrand.h"
#include "GTPNature.h"
#include "GTPWalkLogic.h"
#include "Subsystems/WorldSubsystem.h"
#include "GTPPunchTest.generated.h"

class ACameraActor;
class ACharacter;
class AGTPPedestrian;
class APlayerController;
class UGTPCrowdSubsystem;
struct FGTPCrowdWalkerFragment;

/**
 * The hero's fists on the passers-by without anybody at the keyboard: -PunchTest, with -Pedestrians=mass
 * (docs/gameplay/combat.md). Three cases, each on somebody else, seen from the side:
 *   1. face to face at 90 cm, a combo of three blows: he falls at the third;
 *   2. from behind, one blow: he falls;
 *   3. a bold one, one light blow: he hits back, and his fist meets the hero.
 * The scene is made: a clear place of a walkway around the hero, somebody near brought there, the others put elsewhere.
 * He stands and looks one way until the blows are given; from then on he does what he does in the game. The third is given
 * a bold nature. A line a case, then "PunchTest: PASS" or "FAIL"; -PunchTestQuit leaves the game after it,
 * -PunchTestAfter=<seconds> (12) says when it starts. The keys do nothing and the arrest is off meanwhile.
 */
UCLASS()
class GTPMASS_API UGTPPunchTestSubsystem : public UTickableWorldSubsystem
{
	GENERATED_BODY()

public:
	virtual bool ShouldCreateSubsystem(UObject* Outer) const override;
	virtual void Deinitialize() override;
	virtual void Tick(float DeltaTime) override;
	virtual TStatId GetStatId() const override;

private:
	enum class ECase : uint8
	{
		ThreeBlows,
		FromBehind,
		HitsBack,
		Count
	};

	enum class EStage : uint8
	{
		Waits,
		Looks,   // for a clear place and somebody to bring there
		Settles, // he stands and turns the way he should
		Hits,
		Leaves, // the picture goes on for a moment
		Done
	};

	/** A place of a walkway where the two of them may stand. */
	struct FPlace
	{
		int32 Edge = 0;
		float S = 0.f;
		float Far = 0.f;
	};
	/** All those around, the nearest first, away from where somebody fell. */
	void ListPlaces(const UGTPCrowdSubsystem& Crowd, const FVector& Around);
	/** Room there for two and for the camera beside them, on level ground. */
	bool IsClear(const UGTPCrowdSubsystem& Crowd, const ACharacter& Hero, const FPlace& Place, FVector& OutAt, FVector& OutAlong) const;
	/** The scene is made, not waited for: somebody near is brought to the first clear place. False: not yet. */
	bool Choose(UGTPCrowdSubsystem& Crowd, ACharacter& Hero);
	/** He stands and looks where he is told, whatever he hears of. */
	void Hold(FGTPCrowdWalkerFragment& W) const;
	/** The others are put elsewhere, out of sight. */
	void KeepOthersOff(UGTPCrowdSubsystem& Crowd) const;
	void PlaceHero(APlayerController& PC, ACharacter& Hero) const;
	void PlaceCamera(APlayerController& PC, const ACharacter& Hero);
	void OnDamage(AActor* Instigator, AActor* Victim, float Damage, bool bMelee);
	void Go(EStage Next);
	void Close(bool bOk, const FString& Detail);
	void Finish(APlayerController& PC);
	/** The player's own view, and the police as it was. */
	void GiveBack(APlayerController& PC);

	ECase Case = ECase::ThreeBlows;
	EStage Stage = EStage::Waits;
	double StageStart = 0.0;
	double NextPress = 0.0;
	int32 Passed = 0;
	bool bListens = false;

	TWeakObjectPtr<AGTPPedestrian> Person;
	int32 PersonIndex = INDEX_NONE;
	TArray<int32> Struck;
	TArray<FPlace> Places;
	int32 NextPlace = 0;
	TArray<FVector> UsedPlaces;
	FVector PersonPlace = FVector::ZeroVector;
	/** The hero, while he does not listen to the keys. */
	TWeakObjectPtr<ACharacter> Listens;
	bool bHeld = false;
	/** His walk as it was when he was chosen: put back each frame, so that nothing carries him off. */
	GTPWalk::FWalker Kept;
	GTPWalk::FPoint LooksAt;
	FVector HeroPlace = FVector::ZeroVector;
	float HeroYaw = 0.f;
	float FirstAway = 0.f;

	TArray<float> Blows;
	double LastBlow = 0.0;
	int32 BlowsBack = 0;
	/** The crowd's own count of blows thrown at the player when this case began: those that meet nobody too. */
	int32 ThrownBefore = 0;
	float DamageBack = 0.f;

	bool bPausedCamera = false;
	UPROPERTY(Transient)
	TObjectPtr<ACameraActor> Camera;
};
