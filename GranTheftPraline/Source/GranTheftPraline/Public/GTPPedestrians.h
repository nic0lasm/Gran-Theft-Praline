#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "GTPArms.h"
#include "GTPBodyKinds.h"
#include "GTPCarry.h"
#include "GTPFaceLife.h"
#include "GTPFlinch.h"
#include "GTPWalkLogic.h"
#include "Subsystems/WorldSubsystem.h"

#include <vector>

#include "GTPPedestrians.generated.h"

class AGTPVehicle;
class UAnimSequenceBase;
class UInstancedStaticMeshComponent;
class UStaticMesh;
class UAnimInstance;
class USceneComponent;
class USkeletalMesh;
class USkeletalMeshComponent;
class UStaticMeshComponent;
class UMeshComponent;
class UStaticMesh;

/**
 * A person on foot, not the player: a skeletal mesh played by a single animation
 * (no animation blueprint, no movement component, no physics until hit). The
 * pedestrian subsystem moves it; the actor itself never ticks.
 */
UCLASS(NotBlueprintable)
class GRANTHEFTPRALINE_API AGTPPedestrian : public AActor
{
	GENERATED_BODY()

public:
	AGTPPedestrian();

	USkeletalMeshComponent* GetBody() const { return Body; }

	/** Height scale and clothing colour of this person (variety from one mesh). */
	void ApplyLook(float HeightScale, const FLinearColor& Clothes, const TArray<FName>& TintParameters, float WidthScale = 1.f);
	/** The size of his body (width, depth, height), and his hair on his head again: its place depends on it. Returns what PlaceHair does. */
	float SetSize(const FVector& Scale);

	/**
	 * Plays Animation looping at PlayRate (no change when it is already playing), coming to it from the one before over
	 * LoopFadeSeconds. Under it, for what Share leaves, another loop: a walk mixed with the standing loop makes shorter
	 * steps (GTPGait::StrideFor). -CrowdGait=0: from one loop to the next in one frame, one at a time.
	 */
	void PlayLoop(UAnimSequenceBase* Animation, float PlayRate, UAnimSequenceBase* Under = nullptr, float Share = 1.f);
	static bool BlendsLoops();
	static constexpr float LoopFadeSeconds = 0.3f;
	/** The loop asked for last, and whether the body is done coming to it. */
	UAnimSequenceBase* GetLoop() const;
	bool IsLoopSettled() const;
	/** The next loop is there at once: the body is given to somebody else. */
	void ForgetLoop();

	/** Turns the head on top of the loop, to the right when positive (degrees). No effect without BlendsLoops. */
	void TurnHead(float Degrees);
	/** Turns the shoulders on the hips, the head left where it looks (GTPBodySpace.h: he lets somebody by close to him). */
	void TurnShoulders(float Degrees);

	/** From the next pose on, a foot (0 left, 1 right) this far from where the loops have it, in the street (GTPFootHold.h); and how far it is now. */
	void HoldFoot(int32 Side, const FVector& Off);
	FVector GetFootOff(int32 Side) const;

	/**
	 * What he does with his hands on top of the loop (GTPArms.h), with what he holds for it: a phone in the right hand,
	 * a shopping bag in the left one. Own: a number between 0 and 1 that is the person's. Blow: how far a
	 * fist is out (GTPArms::PoseOf). No effect without BlendsLoops.
	 */
	void SetGesture(GTPArms::EGesture Gesture, float Own, bool bSpeaks, bool bBag, bool bSits = false, float Blow = 0.f);

	/**
	 * Sits down behind where he stands, or gets up (GTPSeat.h): his hips go Back (cm) onto a seat Height above the ground,
	 * his feet stay. bHurry: he gets up at once, something happens. No effect without BlendsLoops.
	 */
	void SetSeat(bool bSits, float Back, float Height, bool bHurry, float Own = -1.f);

	/** He stands for a while, alone, speaking or listening: his weight, his back and his head live (GTPTalkLife.h). No effect without BlendsLoops. */
	void SetStand(bool bStands, bool bSpeaks, bool bListens, float Own);

	/** His hips so much lower (cm) than his loops have them, his feet where they are (GTPStagger.h). */
	void LowerHips(float Down);

	/** His body gives way to a blow that pushes him Towards (in the world) and comes back (GTPFlinch.h). No effect without BlendsLoops. */
	void Flinch(const FVector& Towards, const GTPFlinch::FPush& How);

	/**
	 * What he carries (GTPCarry.h, GTPCarriedThings.h): which bag SetGesture shows in his left hand, and the backpack on
	 * his back, there from now on. For the body of that sex and build. No effect with CrowdBags=0.
	 */
	void Carry(const GTPCarry::FLoad& Load, bool bWoman, GTPBodyKinds::EBuild Build);

	/** Has he his phone, or his bag, in his hand to be seen? */
	bool ShowsPhone() const { return bPhoneShown; }
	bool ShowsBag() const { return bBagShown; }
	/**
	 * He opens his hands: what he shows in them falls to the ground at GroundZ (AGTPDroppedThing) and is his no more.
	 * Drift: the speed he goes at. The caller stops asking for it (SetGesture).
	 */
	void LetGo(bool bPhone, bool bBag, float GroundZ, const FVector& Drift);

	/** Cost switches (ADR-0005): no contact shadow, decals, occlusion, GI or per-bone blur, fixed bounds. */
	void MakeCheap();

	/** Seconds between animation updates of the body (0 = every frame). */
	void SetAnimInterval(float Seconds);
	float GetAnimInterval() const { return AnimInterval; }

	/** Shadow, level of detail and drawing, set by distance from the viewer. */
	void SetDetail(bool bVisible, bool bCastShadow, int32 ForcedLOD);

	/**
	 * Dresses the person as an assembled character (City Sample Crowds): BodyMesh on the body, each garment a
	 * skeletal mesh component following the body's pose, a face with its own animation. Null entries are skipped.
	 */
	void Dress(USkeletalMesh* BodyMesh, const TArray<USkeletalMesh*>& Clothes, USkeletalMesh* Face, TSubclassOf<UAnimInstance> FaceAnim);

	/** The face of an assembled character (Dress), null without one. */
	USkeletalMeshComponent* GetFace() const { return FaceComponent; }

	/**
	 * His face lives (GTPFaceAnim.h): it blinks, looks and speaks as SetFace says, for the price of a pose of its own; or it
	 * follows the body as a garment does, eyes open. No effect without a face of the pack, or with -CrowdFaces=0. True when
	 * it lives.
	 */
	bool SetFaceAlive(bool bAlive);
	bool IsFaceAlive() const { return bFaceAlive; }
	void SetFace(const GTPFaceLife::FFace& Look);
	static bool FacesLive();
	/** All a living face needs is made with the body, its first pose on the animation threads (CrowdFacesReady=0: all when it wakes). */
	static bool FacesReady();
	/** A face asleep is drawn where the body has the head, even one put to sleep out of sight (CrowdHeadsKept=0: as before). */
	static bool HeadsKept();
	/** His face is asleep and drawn in an old pose: the head may be beside the neck. For the log. */
	bool IsHeadLeftBehind() const;
	/** What the last first pose of his face cost (ms), once: of the game thread, and until it was there. */
	bool TakeFaceCost(double& Game, double& Whole);
	/** What a living face is made of at its level, for the log. */
	FString SayFace() const;
	/** Where the upper lid is from the head (cm), to know from the log whether it shuts; false when it cannot be read. */
	bool GetLid(FVector& OutPlace) const;

	/**
	 * Hair as a mesh on the head of an assembled character, taken off by the next Dress. A static mesh is fixed to the
	 * head bone, where it was modelled on the head in the reference pose (City Sample's "helmet" meshes); a skeletal
	 * mesh follows the body's pose like a garment. Returns the component, null when the head bone is not found.
	 */
	UMeshComponent* SetHair(UStaticMesh* Fixed, USkeletalMesh* Skinned);

	/**
	 * A groom of City Sample's crowd on the face of an assembled character (Dress), with the binding Epic made for
	 * that face, taken off by the next Dress. The groom component's class is found by name: the HairStrands plugin
	 * is not a dependency of this module (as for the player's grooms). bCards asks for the cards of the groom in
	 * place of its strands. OutSaid: what was done, or why not, for the log. Null when it could not be made.
	 */
	UMeshComponent* SetGroom(UObject* Groom, UObject* Binding, bool bCards, FString& OutSaid);

	/**
	 * Puts the hair hung from the head bone where the head is, whatever the size of the body (GTPBoneHang.h). Returns how far
	 * from there (cm) it would be, or is with -CrowdHairOnHead=0 (or in DefaultGame.ini, [GTPCrowdSwitches]).
	 */
	float PlaceHair();

	/**
	 * Near the viewer the groom shows and ticks and the far hair mesh (SetHair with a static mesh) is hidden; far
	 * from him, or hidden, the reverse: a groom's tick is its game-thread cost. No effect without a groom. True when
	 * the groom shows.
	 */
	bool SetHairNear(bool bNear);
	bool IsHairNear() const { return bHairNear; }

	/**
	 * The levels he is drawn at, no finer than these (GTPPersonCost.h): Least for the body and what he wears, Face for his
	 * face, which has no level of its own. SetDetail may ask for a coarser one.
	 */
	void SetLevels(int32 Least, int32 Face);
	/**
	 * When he casts a shadow (SetDetail): do his clothes too, or his body, his face and a skirt only? The body is not
	 * whole under the clothes (hands, no trunk nor legs): without them nothing but his head and his hands is on the ground.
	 */
	void SetClothesShadow(bool bAll);
	bool HasClothesShadow() const { return bClothesShadow; }
	int32 GetLeastLevel() const { return LeastLevel; }
	int32 GetFaceLevel() const { return FaceLevel; }
	/** The face near the camera: seen from 3 m or more it is the same as the finest one. */
	static constexpr int32 FaceNearLevel = 3;
	/** Triangles of what he wears (of his body when he wears nothing) and of his face, level after level; empty before Dress. */
	const std::vector<int>& GetWornTriangles() const { return WornTriangles; }
	const std::vector<int>& GetFaceTriangles() const { return FaceTriangles; }

	/** What this person has the graphics card do at the levels drawn now: vertices posed, triangles, sections (a draw each). */
	struct FDrawnCost
	{
		int32 Vertices = 0;
		int32 Triangles = 0;
		int32 Draws = 0;
		/** Drawn again in the shadow maps. */
		int32 ShadowTriangles = 0;
		int32 ShadowDraws = 0;
		int32 BodyLevel = 0;
		int32 FaceLevel = 0;
		bool bGroom = false;
	};
	/** False when nothing of the person has been drawn for a moment. */
	bool GetDrawnCost(FDrawnCost& Out) const;
	/** The levels of a mesh for the log: vertices, triangles, sections and the size on screen each one starts from. */
	static FString SayLevels(const USkeletalMesh& Mesh);

	bool IsRagdoll() const { return bRagdoll; }

	/**
	 * Hit by a car: physics takes over, the subsystem takes the body away a few seconds later. Launch is the velocity
	 * the whole body leaves with (cm/s). By: the car that hit, when there is one. As long as it falls the body is kept
	 * within the bounds of GTPImpact::FBodyBounds (how fast and how high it may go) and slides off a car it lands on.
	 */
	bool StartRagdoll(const FVector& Launch, const AActor* By = nullptr);

	/** What the bodies that fell did, since the start of the game, for the log. */
	struct FRagdollTally
	{
		int32 Started = 0;
		/** Frames where a part was going faster or higher than the bounds and was brought back. */
		int32 Bounded = 0;
		/** Bodies that lay on a car and were slid off its side; that had to be dropped through it. */
		int32 SlidOff = 0;
		int32 Dropped = 0;
		/** The highest a pelvis went above the ground its person stood on (cm). */
		float HighestCm = 0.f;
		/** The fastest a part was found going before it was bounded (cm/s). */
		float FastestCmS = 0.f;
		/** Falls during which the crowd wanted the body for somebody else and left it (CanBeTaken, NoteKeptFalling). */
		int32 KeptFalling = 0;
		/** Bodies taken while they still fell or moved: the 8 s of GTPImpact::FallHoldMaxSeconds were over, or another rule took them. */
		int32 TakenMoving = 0;
	};
	static const FRagdollTally& GetRagdollTally();

	virtual void Tick(float DeltaTime) override;

	/** Back to the standing pose, ready to be placed again. */
	void ResetBody();

	/**
	 * Can the body be taken from its person now (given to somebody else, put away)? Always, but for a body that fell:
	 * that one stays until it has been down for its 3 s and none of its parts moves, 8 s at most
	 * (GTPImpact::BodyCanBeTaken). Taken while it fell, it lost its physics and its collision in one frame, in the
	 * middle of its contacts.
	 */
	bool CanBeTaken() const;
	/** The crowd wanted this body for somebody else and left it because it falls: counted once a fall. */
	void NoteKeptFalling();

private:
	UPROPERTY(VisibleAnywhere)
	TObjectPtr<USceneComponent> Root;

	UPROPERTY(VisibleAnywhere)
	TObjectPtr<USkeletalMeshComponent> Body;

	UPROPERTY(Transient)
	TObjectPtr<UAnimSequenceBase> CurrentAnimation;

	UPROPERTY(Transient)
	TArray<TObjectPtr<USkeletalMeshComponent>> Parts;

	UPROPERTY(Transient)
	TObjectPtr<USkeletalMeshComponent> FaceComponent;

	UPROPERTY(Transient)
	TObjectPtr<UStaticMeshComponent> HairComponent;

	UPROPERTY(Transient)
	TObjectPtr<UMeshComponent> GroomComponent;

	bool bHairNear = false;

	bool bFaceAlive = false;

	bool bClothesShadow = true;
	/** To each part of him, what bShadow and bClothesShadow give it. */
	void GiveShadows();
	int32 LeastLevel = 0;
	int32 FaceLevel = FaceNearLevel;
	std::vector<int> WornTriangles;
	std::vector<int> FaceTriangles;

	/** The phone, then the bag and its two handles; made the first time they are needed. */
	UPROPERTY(Transient)
	TArray<TObjectPtr<UStaticMeshComponent>> Held;
	UStaticMeshComponent* Hold(const TCHAR* Name, bool bRightHand, const FVector& Along, const FVector& Size, const FLinearColor& Colour);
	bool bHeldLooked = false;
	/** The bag of who has the body now, given its mesh and its colour. */
	void DressBag();
	/** The backpack on his shoulders, whatever the size of the body. */
	void PlacePack();
	UPROPERTY(Transient)
	TObjectPtr<UStaticMeshComponent> PackComponent;
	GTPCarry::FLoad Carried;
	bool bCarriedWoman = false;
	GTPBodyKinds::EBuild CarriedBuild = GTPBodyKinds::EBuild::Normal;
	/** How the left hand lies on its bone: X along the fingers, Z out of the palm. */
	FQuat BagHand = FQuat::Identity;
	bool bPhoneShown = false;
	/** The pack's phone, which lies another way than the slab it replaces. */
	bool bPhoneMesh = false;
	/** Dropped while his hand still comes down from it: not shown again before the next time he takes one out. */
	bool bPhoneGone = false;
	bool bPhoneAtEar = false;
	bool bBagShown = false;

	bool bRagdoll = false;
	/**
	 * A body that has been down for a few seconds leaves the cars' way: no query sees it any more (the traffic's
	 * probe ahead took it for an obstacle and a queue waited behind it as long as it lay there) and the cars pass
	 * over it without touching it. It still lies on the ground, with its physics.
	 */
	void SettleRagdoll();
	FTimerHandle SettleTimer;
	/** One frame of a falling body: its parts back within the bounds, and off the car it lies on. */
	void BoundRagdoll(float DeltaTime);
	/** The car that hit, its speed then, the ground the person stood on, and what this fall did (for the log). */
	TWeakObjectPtr<const AActor> RagdollBy;
	float RagdollCarSpeed = 0.f;
	float RagdollGroundZ = 0.f;
	float RagdollAge = 0.f;
	float RagdollOnCarSeconds = 0.f;
	float RagdollHighest = 0.f;
	int32 RagdollBounded = 0;
	bool bRagdollSlid = false;
	bool bRagdollDropped = false;
	/** World time of the fall; down for its 3 s (SettleRagdoll ran); the crowd was refused this body during this fall. */
	double RagdollSince = 0.0;
	bool bRagdollDown = false;
	bool bRagdollKept = false;
	/** Where the body sits under the actor, kept when it falls: it comes back there, upright, when it is given again. */
	FTransform BodyRelative = FTransform::Identity;
	float AnimInterval = 0.f;
	bool bShadow = true;
	bool bShown = true;
	int32 LOD = -1;
};

/** A person was hit by a car (Car may be null) or scared into running away, at Location. */
DECLARE_MULTICAST_DELEGATE_TwoParams(FGTPPedestrianEvent, const FVector& /*Location*/, AActor* /*Cause*/);

/**
 * Pedestrians for the streets that have a walkways file (version 0.4).
 *
 * Walkways come from Content/City/Pedestrians/<MapName>.walkways.csv (written by
 * tools/city/pedestrians.py, staged with the game). The subsystem keeps a fixed
 * pool of people, sized by the graphics profile, and moves them along the walkway
 * graph with the rules of GTPWalkLogic.h. People appear and disappear only out of
 * sight. Cost limits (ADR-0005): one animation per person and no animation
 * blueprint, only MaxVisible people drawn, no shadow and a lower level of detail
 * with distance, nothing drawn beyond DrawDistance.
 *
 * Count: -Pedestrians=N on the command line (0 turns them off), else the
 * density of the active profile (DensityM1, DensityFidelity, DensityUltra).
 */
UCLASS(Config = Game)
class GRANTHEFTPRALINE_API UGTPPedestrianSubsystem : public UTickableWorldSubsystem
{
	GENERATED_BODY()

public:
	virtual bool ShouldCreateSubsystem(UObject* Outer) const override;
	virtual void OnWorldBeginPlay(UWorld& InWorld) override;
	virtual void Deinitialize() override;
	virtual void Tick(float DeltaTime) override;
	virtual TStatId GetStatId() const override;

	/** Path of the walkways file for a map name, under the project content folder. */
	static FString WalkwaysFileFor(const FString& MapName);

	/** Reads a walkways CSV (pedestrians.py format) into Graph; returns the number of edges. */
	static int32 LoadWalkwaysFromCsv(const FString& Path, GTPWalk::FGraph& OutGraph);

	int32 GetActiveCount() const;

	/**
	 * Makes everybody within Radius (cm) of Location run away from it: a shot, an explosion,
	 * a police charge. Cause is passed on to OnPedestrianScared. Returns how many ran.
	 */
	int32 ScareAround(const FVector& Location, float Radius, AActor* Cause = nullptr);

	/**
	 * People within Radius (cm) of Location who are not running stop and look at it for a few seconds
	 * (a crash, a fight, a shot far away). Returns how many. Called by the car-hit reaction and,
	 * beyond the scare radius, by loud sounds.
	 */
	int32 GawkAround(const FVector& Location, float Radius);

	/**
	 * Lends one pedestrian of the pool (a customer in a shop, a bystander in a scene): placed at
	 * Location facing YawDegrees, idle, drawn with full detail. The pool never moves or retires
	 * it until ReturnToPool; the borrower may play its own looping animation with
	 * AGTPPedestrian::PlayLoop. Takes a free one, else the farthest walking one (not ragdolled).
	 * Returns nullptr when pedestrians are off or nobody can be lent.
	 */
	AGTPPedestrian* AcquireFromPool(const FVector& Location, float YawDegrees = 0.f);

	/** Gives a lent pedestrian back: hidden and free, the pool walks it again later. */
	void ReturnToPool(AGTPPedestrian* Actor);

	/** How many pedestrians are lent out now. */
	int32 GetBorrowedCount() const;

	/**
	 * Traffic lights hook: return true when people may NOT set off across the crossing at Where
	 * walking along WalkDirection (world, unit): the roads they cross are not red. Unset = they
	 * only look out for cars. Set by the code that owns the lights (e.g. from
	 * AGTPTrafficNetwork::IsWalkAllowed).
	 */
	TFunction<bool(const FVector& Where, const FVector& WalkDirection)> CrossingBlockedQuery;

	/** Police and other systems listen here (a person hit by a car / frightened into running). */
	FGTPPedestrianEvent OnPedestrianHit;
	FGTPPedestrianEvent OnPedestrianScared;

protected:
	/** People per graphics profile. */
	UPROPERTY(Config)
	int32 DensityM1 = 12;

	UPROPERTY(Config)
	int32 DensityFidelity = 24;

	UPROPERTY(Config)
	int32 DensityUltra = 40;

	/** Ultra profile: a dense street (people simulated as full characters, drawn at once, and the far crowd). */
	UPROPERTY(Config)
	int32 MaxVisibleUltra = 80;

	UPROPERTY(Config)
	int32 FarCrowdUltra = 300;

	/** Body width varies by up to this fraction around 1 (silhouette variety, besides height and clothes). */
	UPROPERTY(Config)
	float WidthSpread = 0.10f;

	/** Chance that a person who sees the player attack somebody (or hit one) takes out the phone: nearest witness, cosmetic call. */
	UPROPERTY(Config)
	float CallPoliceChance = 0.6f;

	/** Chance that a person frightened by the player on foot fights back instead of fleeing. */
	UPROPERTY(Config)
	float FightBackChance = 0.06f;

	UPROPERTY(Config)
	float FightDamage = 6.f;

	UPROPERTY(Config)
	float FightSeconds = 14.f;

	/** At most this many people are drawn at once, the closest ones (0 = no limit). */
	UPROPERTY(Config)
	int32 MaxVisible = 10;

	/** Skeletal meshes to pick from; empty = the mesh of the player's character. */
	UPROPERTY(Config)
	TArray<FSoftObjectPath> Meshes;

	UPROPERTY(Config)
	FSoftObjectPath WalkAnimation;

	UPROPERTY(Config)
	FSoftObjectPath IdleAnimation;

	UPROPERTY(Config)
	FSoftObjectPath RunAnimation;

	/** Optional loop for people on their phone (they stand in the idle pose without it). */
	UPROPERTY(Config)
	FSoftObjectPath PhoneAnimation;

	// Hands-up loop for held-up people; empty = searched by name among the skeleton's animations (-PedHandsUp= overrides).
	UPROPERTY(Config)
	FSoftObjectPath HandsUpAnimation;

	/** Walking speed the walk animation was made for (cm/s): play rate = speed / this. */
	UPROPERTY(Config)
	float AnimationWalkSpeed = 140.f;

	UPROPERTY(Config)
	float RunAnimationSpeed = 340.f;

	/** Cost levers, each on by default; -PedCheap=0/1, -PedAnimRate=0/1, -PedSpread=0/1 and -PedMaxVisible=N override them for a measurement. */
	UPROPERTY(Config)
	bool bCheapRendering = true;

	/** Animation updates less often with distance (every frame < 15 m, 1/20 s < 25 m, 1/12 s < 50 m, 1/8 s beyond). */
	UPROPERTY(Config)
	bool bReduceAnimRate = true;

	/** People not drawn are updated 5 times a second instead of every frame. */
	UPROPERTY(Config)
	bool bSpreadFarUpdates = true;

	/**
	 * Far crowd (layer 3, ADR-0005): this many extra people are simulated as data only (5 Hz, no
	 * actor) and drawn as instances of FarCrowdMesh beyond the pool's reach; one coming closer than
	 * PromoteDistance takes a free place in the pool and becomes a full character. 0 or no mesh = off.
	 * -PedFar=N overrides the count.
	 */
	UPROPERTY(Config)
	int32 FarCrowdCount = 0;

	/** Static mesh of a person in a walking pose (baked from the skeletal mesh in the editor). */
	UPROPERTY(Config)
	FSoftObjectPath FarCrowdMesh = FSoftObjectPath(TEXT("/Game/Characters/Far/SM_PedFar_A.SM_PedFar_A"));

	UPROPERTY(Config)
	float PromoteDistance = 4000.f;

	/** Far people appear between these distances, out of sight (cm). */
	UPROPERTY(Config)
	float FarMinDistance = 4500.f;

	UPROPERTY(Config)
	float FarMaxDistance = 25000.f;

	/** Height of a person varies by up to this fraction around 1. */
	UPROPERTY(Config)
	float HeightSpread = 0.06f;

	/** Vector parameters of the body materials set to a clothing colour (those that exist). */
	UPROPERTY(Config)
	TArray<FName> TintParameters = {FName(TEXT("Tint")), FName(TEXT("BaseColor")), FName(TEXT("Color"))};

	/** The mannequin faces +Y: yaw applied to the mesh so it faces the walking direction. */
	UPROPERTY(Config)
	float MeshYawOffset = -90.f;

	/** Closer than this to the viewer: shadow and full detail (cm). */
	UPROPERTY(Config)
	float DetailDistance = 2000.f;

	/** Beyond DetailDistance the mesh is drawn from this level of detail (0-based, clamped to what the mesh has). */
	UPROPERTY(Config)
	int32 FarLOD = 2;

	/** Beyond this distance people are not drawn (cm). */
	UPROPERTY(Config)
	float DrawDistance = 9000.f;

	/** People appear no closer than this, out of sight (cm). */
	UPROPERTY(Config)
	float MinSpawnDistance = 2500.f;

	/** ...and no farther than this. */
	UPROPERTY(Config)
	float MaxSpawnDistance = 11000.f;

	/** People farther than this, out of sight, are moved closer to the player (cm). */
	UPROPERTY(Config)
	float MaxDistance = 14000.f;

	/** They step aside from the player closer than this (cm). */
	UPROPERTY(Config)
	float PersonalSpace = 130.f;

	/** A car faster than this (cm/s) coming at someone within FleeRadius makes them run. */
	UPROPERTY(Config)
	float FleeCarSpeed = 900.f;

	UPROPERTY(Config)
	float FleeRadius = 1400.f;

	/** A car faster than this (cm/s) touching someone knocks them down (needs a physics asset). */
	UPROPERTY(Config)
	float HitCarSpeed = 500.f;

	UPROPERTY(Config)
	bool bRagdollOnHit = true;

	UPROPERTY(Config)
	float RagdollSeconds = 8.f;

	/** A car this close (cm) to a crossing, moving, makes people wait at the kerb. */
	UPROPERTY(Config)
	float CrossingLookRadius = 2200.f;

private:
	struct FPerson
	{
		TWeakObjectPtr<AGTPPedestrian> Actor;
		GTPWalk::FWalker Walker;
		FVector Location = FVector::ZeroVector;
		float GroundZ = 0.f;
		float Yaw = 0.f;
		float RagdollLeft = 0.f;
		float Distance = 0.f;
		bool bActive = false;
		bool bRunning = false;
		bool bIdle = false;
		bool bDrawn = false;
		/** Lent out by AcquireFromPool: the pool leaves it alone. */
		bool bBorrowed = false;
		/** This fleeing person has already passed its panic on (reset when it stops running). */
		bool bPanicSpread = false;
		bool bFighter = false;
		float FightLeft = 0.f;
		float FightCooldown = 0.f;
		TWeakObjectPtr<AActor> FightTarget;
		/** Index of the partner this person follows (a pair walking together), -1 = walks alone. */
		int32 Leader = -1;
		float FarAccumulated = 0.f;
		GTPWalk::FStepResult LastResult;
		GTPWalk::FPoint Pos;
		GTPWalk::FPoint Dir;
	};

	int32 ChooseDensity() const;
	void RefreshCars();
	void RefreshViewer();
	void RefreshDetail();
	bool IsSeen(const FVector& Location) const;
	bool TrySpawn(FPerson& Person);
	void Activate(FPerson& Person, const GTPWalk::FPoint& P, const GTPWalk::FPoint& D);
	void SeparatePeople();
	void SpreadPanic();
	void OnThreatState(AActor* Body, int32 NewState);
	void TickDemo();
	void CallPoliceFrom(const FVector& Where);
	void UpdateFighter(FPerson& Person, float DeltaTime);
	void InitFarCrowd(UWorld& InWorld);
	void TickFarCrowd(float DeltaTime);
	bool PlaceFarAgent(int32 Index);
	bool PromoteToPool(const GTPWalk::FWalker& Walker, const FVector& Location);
	void Retire(FPerson& Person);
	void MoveGroundTo(FPerson& Person, bool bSnap);
	void Update(FPerson& Person, float DeltaTime);
	void LogStats();
	bool CarNear(const FVector& Where, float Radius, float MinSpeed, FVector* OutCarLocation = nullptr, FVector* OutCarVelocity = nullptr) const;
	USkeletalMesh* PickMesh();
	static FLinearColor Palette(float Pick);

	/** Best animation of the mesh's skeleton whose name has one of Words (walk, idle...). */
	static UAnimSequenceBase* FindAnimation(const USkeletalMesh* Mesh, const TArray<FString>& Words);

	GTPWalk::FGraph Graph;
	GTPWalk::FSettings Settings;
	GTPWalk::FRng Rng{0x50454421u};
	/** -PedDemo=panic|gawk|shot: repeats that event next to the closest drawn person (for filming and measuring). */
	FString DemoMode;
	float NextDemo = 8.f;
	TArray<FPerson> People;
	int32 Wanted = 0;

	struct FCar
	{
		FVector Location;
		FVector Velocity;
	};
	TArray<FCar> Cars;

	FVector ViewerLocation = FVector::ZeroVector;
	FVector ViewerForward = FVector::ForwardVector;
	FVector PlayerLocation = FVector::ZeroVector;
	bool bHasViewer = false;
	float NextCarRefresh = 0.f;
	float NextDetailRefresh = 0.f;
	float NextSpawn = 0.f;
	float NextStats = 10.f;
	float Clock = 0.f;
	int32 GroundCursor = 0;
	int32 SpawnedTotal = 0;
	int32 FledTotal = 0;
	int32 HitTotal = 0;

	struct FFarAgent
	{
		GTPWalk::FWalker Walker;
		bool bActive = false;
		bool bShown = false;
	};
	TArray<FFarAgent> FarAgents;
	float FarAccumulated = 0.f;

	UPROPERTY(Transient)
	TObjectPtr<UInstancedStaticMeshComponent> FarInstances;

	UPROPERTY(Transient)
	TArray<TObjectPtr<USkeletalMesh>> LoadedMeshes;

	UPROPERTY(Transient)
	TObjectPtr<UAnimSequenceBase> Walk;

	UPROPERTY(Transient)
	TObjectPtr<UAnimSequenceBase> Idle;

	UPROPERTY(Transient)
	TObjectPtr<UAnimSequenceBase> Run;

	UPROPERTY(Transient)
	TObjectPtr<UAnimSequenceBase> Phone;

	UPROPERTY(Transient)
	TObjectPtr<UAnimSequenceBase> HandsUp;

};
