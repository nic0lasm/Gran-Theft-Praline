#pragma once

#include "CoreMinimal.h"
#include "GTPDialogue.h"
#include "GTPFaceLife.h"
#include "GTPKerbSide.h"
#include "Subsystems/WorldSubsystem.h"
#include "GTPStory.generated.h"

class AGTPPedestrian;
class AGTPVehicle;
class UAnimSequenceBase;
class UGTPMissionSubsystem;

DECLARE_LOG_CATEGORY_EXTERN(LogGTPStory, Log, All);

/** Somebody to dress: who he is always the same for the same number, and what comes back with him. */
struct FGTPCharacterLook
{
	uint32 Number = 1;
	bool bWoman = false;
	/** Where he stands (cm). */
	FVector Where = FVector::ZeroVector;
	/** The loop of somebody who stands, for his skeleton. */
	UAnimSequenceBase* Idle = nullptr;
};

/** Dresses a character of the story as somebody of the crowd. False when nothing could be put on. */
DECLARE_DELEGATE_RetVal_TwoParams(bool, FGTPDressCharacter, AGTPPedestrian* /*Person*/, FGTPCharacterLook& /*Look*/);

/** The street at a place, near the player: its height comes back (cm). False: what is there is not the street, and the height is that of the player's. */
DECLARE_DELEGATE_RetVal_TwoParams(bool, FGTPStreetGround, const FVector& /*Where*/, float& /*OutZ*/);

/**
 * The story told over the missions (docs/gameplay/missions.md): the lines said, one after the other as subtitles, and the
 * people of people.csv who stand where the mission wants them, dressed as the crowd is, and turn to the player.
 * UGTPMissionSubsystem asks for a dialogue and is told of its end by the event "dialogue.done".
 *
 * Somebody who never played a mission of the story is called about it a little after the game has begun (call_<mission>).
 * Nobody is there but within PersonNear of the player, and nothing is done when no mission needs anybody. Nobody of the
 * story can be hurt: cars and bullets go through him, only somebody on foot is stopped by him.
 *
 * Offered or not by Story in DefaultGame.ini, then by Story= in Saved/Config/GTPStory.ini, then by -Story= (the last one wins). At 0 none of this exists. Log: "story: ...".
 */
UCLASS()
class GRANTHEFTPRALINE_API UGTPStorySubsystem : public UTickableWorldSubsystem
{
	GENERATED_BODY()

public:
	virtual bool ShouldCreateSubsystem(UObject* Outer) const override;
	virtual void Initialize(FSubsystemCollectionBase& Collection) override;
	virtual void Deinitialize() override;
	virtual void Tick(float DeltaTime) override;
	virtual TStatId GetStatId() const override;

	static bool IsEnabled();
	static UGTPStorySubsystem* Get(const UObject* WorldContext);

	/** Who dresses the people: bound by the crowd (GTPMass), which this module does not know. */
	static FGTPDressCharacter& Dresser();
	/** Who knows the ground: the crowd too. */
	static FGTPStreetGround& Ground();

	/** The lines of a dialogue from now on, in place of those being said. bWaitedFor: the mission waits for their end. False: no such dialogue. */
	bool Play(FName Dialogue, bool bWaitedFor);
	void StopTalking();

	struct FSaid
	{
		FName NameKey;
		FName TextKey;
		/** The mission waits for the end of the lines. */
		bool bWaitedFor = false;
	};
	/** The line on the screen, false when nobody speaks. */
	bool GetSaid(FSaid& Out) const;
	/** The next line, asked with the key. False: there was nothing to pass. */
	bool Skip();

	/** He has just been called about a mission of the story: the text that says where to go. False: nothing to say. */
	bool GetInvite(FName& OutTextKey) const;

	/** The pavement on the right of a car, by the walkways of the map; not found without them. */
	GTPKerbSide::FPavement PavementBeside(const AGTPVehicle& Car);

	/** People who stand there now, for the automatic player and the log. */
	int32 CountPeople() const { return Standing.Num(); }

private:
	struct FStanding
	{
		/** Row of people.csv. */
		int32 Row = INDEX_NONE;
		float Yaw = 0.f;
		float HeadYaw = 0.f;
		bool bTurns = false;
		/** The ground under him was looked at from near: he stays at this height. */
		bool bFirm = false;
		GTPFaceLife::FLife Face;
		/** The car he stands beside, for who has his place there. */
		TWeakObjectPtr<const AGTPVehicle> Car;
	};

	void EndOfLines();
	const GTPDialogue::FLine* LineNow() const;
	/** Is this person there at this point of the missions? OutObjective: which one, for his hands. */
	bool IsWanted(const GTPDialogue::FPerson& Person, const UGTPMissionSubsystem& Missions, int32& OutObjective) const;
	/** Twice a second: a mission of the story never played yet, and he is free: he is called about it, once in a game. */
	void TendCall(const FVector& Player, float Seconds);
	/** Twice a second: who comes, who goes. */
	void TendPeople(const FVector& Player);
	void Bring(int32 Row, const FVector& Player);
	void SendAway(int32 Index);
	/** Up or down to the street, looked at again as the player comes: from afar it may not all have been there. */
	void SetDown(int32 Index, double Away);
	/** Beside the car, on the side away from the road, where he stands in nothing. */
	bool PlaceAtCar(const AGTPVehicle& Car, FVector& OutWhere, float& OutYaw);
	/** The lamp of who waits by a wall: on the wall behind him, with a little of it on his face. Gone with him. */
	void HangLamp(AActor& Stand, const FVector& Where, float Yaw, float Lumens) const;
	/** Every frame, for who is there: he turns to the player, his hands and his face go with what he says. */
	void Move(int32 Index, const FVector& Player, float DeltaTime);

	GTPDialogue::FBook Book;
	GTPWalk::FGraph Walkways;
	bool bWalkwaysRead = false;
	GTPDialogue::FPlayer Lines;

	/** One actor per entry of Standing. */
	UPROPERTY(Transient)
	TArray<TObjectPtr<AGTPPedestrian>> Actors;
	TArray<FStanding> Standing;
	/** Rows of people who could not be dressed: not tried again and again. */
	TSet<int32> GivenUp;
	/** Rows of people who wait for the street to be there. */
	TSet<int32> NoStreet;
	float TendTimer = 0.f;
	/** Missions he has been called about in this game, how long he has been free, and what is still written about the last call. */
	TSet<FName> Called;
	float FreeSeconds = 0.f;
	FName InviteKey;
	float InviteSeconds = 0.f;
};
