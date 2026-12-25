#pragma once

#include "CoreMinimal.h"
#include "Components/ActorComponent.h"
#include "GTPSeatPose.h"
#include "UObject/SoftObjectPath.h"
#include "GTPCabin.generated.h"

class ACharacter;
class AGTPVehicle;
class UPrimitiveComponent;
class USkeletalMesh;
class USkeletalMeshComponent;
class UStaticMesh;
class UStaticMeshComponent;

/** The inside of a kind of car: the cabin (dashboard, seats, doors, roof) and its steering wheel, two meshes of City Sample. */
USTRUCT()
struct FGTPCabinSpec
{
	GENERATED_BODY()

	/** Part of the name of the car's class. */
	UPROPERTY(EditAnywhere, Category = "Cabin")
	FString Match;

	UPROPERTY(EditAnywhere, Category = "Cabin")
	FSoftObjectPath Frame;

	UPROPERTY(EditAnywhere, Category = "Cabin")
	FSoftObjectPath Wheel;

	/** Size of the cabin in this car: 1 in the car it was made for. */
	UPROPERTY(EditAnywhere, Category = "Cabin")
	float Scale = 1.f;

	/**
	 * Where the driver's eyes are in the car (cm, X forward, Z up; Y comes from the steering wheel): the cabin is moved
	 * so that its own driver has his eyes there. Zero: the cabin's own car, it stays where it was modelled.
	 */
	UPROPERTY(EditAnywhere, Category = "Cabin")
	FVector Eyes = FVector::ZeroVector;

	/**
	 * What goes round the cabin: the body of the car it was made for (pillars, roof, bonnet) and its two front doors, with
	 * their mirrors. All three or none. While they show, nothing of the car's own outside is drawn.
	 */
	UPROPERTY(EditAnywhere, Category = "Cabin")
	FSoftObjectPath Body;

	UPROPERTY(EditAnywhere, Category = "Cabin")
	FSoftObjectPath DoorLeft;

	UPROPERTY(EditAnywhere, Category = "Cabin")
	FSoftObjectPath DoorRight;

	/** The paint of that body, for its bonnet and mirrors to be those of this car. Alpha 0: the one it comes with. */
	UPROPERTY(EditAnywhere, Category = "Cabin")
	FLinearColor Paint = FLinearColor(0.f, 0.f, 0.f, 0.f);
};

/**
 * The inside of the car the player drives (key V), and the hero at its wheel.
 *
 * Our three cars are shells: neither dashboard nor steering wheel. And the hero stood in the seat, the interior camera
 * inside his chest. Here a cabin that the project already has is put in the car while the view is inside, its wheel
 * turns with the steering, the camera is at the eyes that go with that wheel, his head is not drawn, and his body sits
 * (GTPSeatPose.h) with both hands on the rim, in the two views. A gun out of the window: the right hand holds it.
 *
 * Made by AGTPVehicle::SetInteriorView for the player's car only; costs nothing on the others.
 * Round it, the body and the doors of the car the cabin was made for: from inside, a shell modelled to be seen from outside
 * is not there (its faces look the other way) but for torn edges. It has pillars, a roof, door cards and real mirrors.
 * -CabinShell=0: as before.
 * That body lets the light in, as the car's own shell does (-CabinLight=0: it does not): with its shadow the whole cabin was
 * black at noon but for a few patches of sun on the carpet and the sill, taken for gaps in the floor.
 * The panes of our cars are not drawn from inside (-CabinGlass=0: as before): copies of the painted windows pushed 4 mm
 * out, made to be seen from outside; where the push folded the finest triangles over, those face the driver.
 * -CabinView=0: as before. -CabinMesh=0: no cabin. -DriverPose=0: he stands. -CabinEyes=X,Y,Z: other eyes (cm).
 */
UCLASS(ClassGroup = (Vehicle), Config = Game)
class GRANTHEFTPRALINE_API UGTPCabinComponent : public UActorComponent
{
	GENERATED_BODY()

public:
	UGTPCabinComponent();

	/** The player's car changed hands or view: what shows is set again at once. */
	static void Refresh(AGTPVehicle* Car, bool bMake);

	/**
	 * He stands by a car he may take: its cabin is read from disk and built, not shown, so that the first look inside finds it
	 * there. Made at that look, the body and the doors came 0.9 s after the dashboard: the engine draws a part once what its
	 * materials need is compiled, and only starts on it when the part is made. -CabinAhead=0: at the first look.
	 */
	static void Prepare(AGTPVehicle* Car);

	/** The driver leaves the seat: his own pose and his head come back. */
	void Leave(const ACharacter* Character);

	virtual void TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction) override;
	virtual void EndPlay(const EEndPlayReason::Type EndPlayReason) override;

	UPROPERTY(Config, EditAnywhere, Category = "Cabin")
	TArray<FGTPCabinSpec> Cabins;

	/** From the middle of the steering wheel to the driver's eyes (cm). */
	UPROPERTY(Config, EditAnywhere, Category = "Cabin")
	FVector EyesFromWheel = FVector(-44.f, 0.f, 28.f);

	/** The steering wheel at full lock (degrees). */
	UPROPERTY(Config, EditAnywhere, Category = "Cabin")
	float WheelLockDeg = 100.f;

private:
	void Update();
	/** Finds the cabin of this car and has it read from disk ahead of the first look inside. */
	void Choose();
	/** Builds the two meshes in the car, hidden, and works out where the eyes and the wheel are. */
	void Build();
	void ShowInside(bool bInside);
	void HideHead(bool bHide);
	void HideOutside(bool bHide);
	/** One of the meshes put in the car by this component. */
	bool IsCabinPart(const UPrimitiveComponent* Part) const;
	/** Gives the borrowed body the colour of this car; returns the slots painted. */
	int32 PaintShell(const FLinearColor& Paint);
	void TurnWheel();
	/** The hero's drawn body (the pawn's own mesh is hidden), when he is in the seat. */
	void TakeDriver();
	void DropDriver();
	/** Just after the body's own pose: the seated one instead. */
	void PoseDriver();
	/** The rim in the car's axes, turned as the player steers. */
	GTPSeatPose::FWheel WheelNow() const;

	UPROPERTY(Transient)
	TObjectPtr<UStaticMeshComponent> FramePart;

	UPROPERTY(Transient)
	TObjectPtr<UStaticMeshComponent> WheelPart;

	/** Body and doors round the cabin; empty when the car keeps its own outside. */
	UPROPERTY(Transient)
	TArray<TObjectPtr<UStaticMeshComponent>> ShellParts;

	/** Read from disk ahead of the first look inside: kept until then. */
	UPROPERTY(Transient)
	TArray<TObjectPtr<UObject>> Kept;

	TWeakObjectPtr<ACharacter> Seated;
	TWeakObjectPtr<USkeletalMeshComponent> Body;
	TWeakObjectPtr<const USkeletalMesh> RestOf;
	FDelegateHandle PoseHandle;

	GTPSeatPose::FBody Sitter;
	/** The last two poses written, and what the body itself had in each bone: given back when he gets out. */
	TArray<FTransform> Written[2];
	TArray<FTransform> OwnPose;
	int32 WrittenTurn = 0;
	/** Evaluations of the body still watched after he got out. */
	int32 GiveBackLeft = 0;

	TArray<TWeakObjectPtr<UPrimitiveComponent>> HiddenHead;
	/** What drew the car from outside, with the shadow, indirect light and ray tracing it had. */
	struct FShell
	{
		TWeakObjectPtr<UPrimitiveComponent> Part;
		bool bShadow = false;
		bool bIndirect = false;
		bool bDistanceField = false;
		bool bRayTraced = false;
	};
	TArray<FShell> Shell;
	/** What is drawn from outside only, hidden while the view is inside; it was drawn before. */
	TArray<TWeakObjectPtr<UPrimitiveComponent>> HiddenOutside;

	/** Of the meshes asked for ahead, those not read yet; and built before anybody was in the car. */
	int32 StillToRead = 0;
	bool bAhead = false;

	int32 Chosen = INDEX_NONE;
	bool bChosen = false;
	bool bBuilt = false;
	bool bInsideShown = false;
	/** In the car's axes (cm). */
	FVector Eyes = FVector::ZeroVector;
	FVector CabinPlace = FVector::ZeroVector;
	FVector WheelMiddle = FVector::ZeroVector;
	float WheelRadius = 17.f;
	float WheelTiltDeg = 21.f;
	float SeatedSeconds = 0.f;
	float ShortOfRim = 0.f;
	bool bTold = false;
};
