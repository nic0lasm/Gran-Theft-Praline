#include "GTPDriverLook.h"

#include "GTPBodyRetarget.h"
#include "GTPCost.h"
#include "GTPGameMode.h"
#include "GTPLiteDriver.h"
#include "GTPLog.h"
#include "GTPPedestrians.h"
#include "GTPPoliceOfficer.h"
#include "GTPSkinMatch.h"
#include "GTPVehicle.h"
#include "GTPWanted.h"
#include "Animation/AnimInstance.h"
#include "Components/SkeletalMeshComponent.h"
#include "Engine/SkeletalMesh.h"
#include "Engine/Texture.h"
#include "Engine/World.h"
#include "GameFramework/Character.h"
#include "GameFramework/Controller.h"
#include "GameFramework/PlayerController.h"
#include "Kismet/GameplayStatics.h"
#include "Materials/MaterialInterface.h"
#include "Misc/CommandLine.h"
#include "Misc/PackageName.h"
#include "Misc/Parse.h"

DEFINE_LOG_CATEGORY_STATIC(LogGTPDriverLook, Log, All);

namespace
{
	/** The Game Animation Sample's retarget blueprint, made for no skeleton in particular: the hero's body runs it too. */
	const TCHAR* const DriverBodyAnim = TEXT("/Game/Blueprints/RetargetedCharacters/ABP_GenericRetarget.ABP_GenericRetarget_C");
	/** Shown at the latest after this long, even if the blueprint went on changing its settings (s). */
	constexpr float DriverShowAtLatest = 0.25f;
	/** The groom ticks within this distance of the view only (cm), as for the crowd. */
	constexpr double DriverGroomCm = 2000.0;
	/** A driver on foot this far from the player (cm) and not drawn for this long (s) is taken away. */
	constexpr double DriverGoneCm = 12000.0;
	constexpr float DriverGoneSeconds = 10.f;

	/** The uniform of the officers on foot (its meshes and materials are those of the config). */
	bool GTPDressAsOfficer(AGTPPedestrian* Person)
	{
		const AGTPPoliceOfficer* Officer = GetDefault<AGTPPoliceOfficer>();
		USkeletalMesh* Body = Officer->UniformBody.IsValid() ? Cast<USkeletalMesh>(Officer->UniformBody.TryLoad()) : nullptr;
		USkeletalMesh* Face = Officer->UniformFace.IsValid() ? Cast<USkeletalMesh>(Officer->UniformFace.TryLoad()) : nullptr;
		if (!Body || !Face)
		{
			return false;
		}
		TArray<USkeletalMesh*> Clothes;
		for (const FSoftObjectPath& Path : Officer->UniformClothes)
		{
			Clothes.Add(Path.IsValid() ? Cast<USkeletalMesh>(Path.TryLoad()) : nullptr);
		}
		Person->Dress(Body, Clothes, Face, nullptr);
		TArray<USkeletalMeshComponent*> Worn;
		Person->GetComponents<USkeletalMeshComponent>(Worn);
		for (USkeletalMeshComponent* Part : Worn)
		{
			const USkeletalMesh* Mesh = Part->GetSkeletalMeshAsset();
			if (!Mesh || !Clothes.Contains(Mesh) || Officer->UniformMaterialFolder.IsEmpty())
			{
				continue;
			}
			for (int32 Slot = 0; Slot < Part->GetNumMaterials(); ++Slot)
			{
				const FString Name = FString::Printf(TEXT("MI_GTP_Uniform_%s_%d"), *Mesh->GetName(), Slot);
				if (UMaterialInterface* Own = LoadObject<UMaterialInterface>(nullptr, *FString::Printf(TEXT("%s/%s.%s"), *Officer->UniformMaterialFolder, *Name, *Name),
					nullptr, LOAD_NoWarn | LOAD_Quiet))
				{
					Part->SetMaterial(Slot, Own);
				}
			}
		}
		if (USkeletalMeshComponent* Head = Person->GetFace())
		{
			UTexture* Scalp = nullptr;
			for (const FSoftObjectPath* Path : {&Officer->UniformScalpHair, &Officer->UniformScalpHairElse})
			{
				if (!Scalp && Path->IsValid() && FPackageName::DoesPackageExist(Path->GetLongPackageName()))
				{
					Scalp = Cast<UTexture>(Path->TryLoad());
				}
			}
			GTPSkin::DressHead(Head, Scalp, 0.85f, Officer->UniformNeckTuckCm);
			float Tone = -1.f;
			GTPSkin::MatchToFace(Head, Worn, Tone);
		}
		return true;
	}
}

UGTPDriverLookComponent::UGTPDriverLookComponent()
{
	PrimaryComponentTick.bCanEverTick = true;
	PrimaryComponentTick.TickGroup = TG_PrePhysics;
}

FGTPDressPerson& UGTPDriverLookComponent::Dresser()
{
	static FGTPDressPerson Bound;
	return Bound;
}

void UGTPDriverLookComponent::Wear(ACharacter* Driver, const AGTPVehicle* Car)
{
	static const bool bOn = []
	{
		int32 Switch = 1;
		FParse::Value(FCommandLine::Get(), TEXT("DriverLook="), Switch);
		return Switch != 0;
	}();
	const APlayerController* Player = Driver ? UGameplayStatics::GetPlayerController(Driver, 0) : nullptr;
	// The player gets out of a car by the same way: at the wheel his character has no controller, the car has it.
	const bool bPlayer = Driver && (Driver->ActorHasTag(TEXT("GTPPlayerVisual")) || Driver->IsPlayerControlled()
		|| (Player && Car && Car->GetController() == Player && Car->GetDriver() == Driver) || !Driver->GetController());
	// The lite driver and the officers on foot have their own body.
	if (!bOn || !Driver || bPlayer || Driver->IsA<AGTPLiteDriver>() || !Driver->GetMesh())
	{
		return;
	}
	if (UGTPDriverLookComponent* Worn = Driver->FindComponentByClass<UGTPDriverLookComponent>())
	{
		// Out again: the pose starts from the car's seat, shown once it is right.
		Worn->Frames = 0;
		Worn->Age = 0.f;
		Worn->bReady = false;
		Worn->HideMannequin(Driver);
		return;
	}
	UGTPDriverLookComponent* Component = NewObject<UGTPDriverLookComponent>(Driver, TEXT("GTPDriverLook"));
	Component->RegisterComponent();
	FString Why;
	const bool bPolice = Car && Car->ActorHasTag(GTPPolice::PoliceTag);
	if (!Component->PutOn(Driver, bPolice, Why))
	{
		GTP_TRACE(LogGTPDriverLook, TEXT("driver: NO BODY for %s out of %s: %s, he stays a mannequin"), *Driver->GetName(), *GetNameSafe(Car), *Why);
		Component->DestroyComponent();
	}
}

bool UGTPDriverLookComponent::PutOn(ACharacter* Driver, bool bPolice, FString& OutWhy)
{
	UWorld* World = GetWorld();
	const AGTPGameMode* Mode = World ? World->GetAuthGameMode<AGTPGameMode>() : nullptr;
	UClass* BodyAnim = LoadClass<UAnimInstance>(nullptr, DriverBodyAnim);
	Retargeter = Mode && !Mode->GetPlayerVisualRetargeter().IsEmpty() ? LoadObject<UObject>(nullptr, *Mode->GetPlayerVisualRetargeter()) : nullptr;
	if (!BodyAnim || !Retargeter)
	{
		OutWhy = BodyAnim ? TEXT("the retargeter does not load") : TEXT("the retarget blueprint does not load");
		return false;
	}
	FActorSpawnParameters Params;
	Params.SpawnCollisionHandlingOverride = ESpawnActorCollisionHandlingMethod::AlwaysSpawn;
	Look = World->SpawnActor<AGTPPedestrian>(Driver->GetActorLocation(), Driver->GetActorRotation(), Params);
	if (!Look)
	{
		OutWhy = TEXT("the dressed body could not be made");
		return false;
	}
	Look->SetActorHiddenInGame(true);
	Look->SetActorEnableCollision(false);
	const bool bUniform = bPolice && GTPDressAsOfficer(Look);
	const bool bDressed = bUniform || (Dresser().IsBound() && Dresser().Execute(Look));
	USkeletalMeshComponent* Body = Look->GetBody();
	if (!bDressed || !Body || !Body->GetSkeletalMeshAsset())
	{
		OutWhy = Dresser().IsBound() ? TEXT("the crowd's clothes do not load") : TEXT("nobody to dress him (crowd off, or its characters missing)");
		return false;
	}
	// On the mannequin itself, at its place and scale: feet where its feet are, and with it when it falls.
	USkeletalMeshComponent* Own = Driver->GetMesh();
	Look->AttachToComponent(Own, FAttachmentTransformRules::SnapToTargetNotIncludingScale);
	Body->SetRelativeLocationAndRotation(FVector::ZeroVector, FRotator::ZeroRotator);
	Body->VisibilityBasedAnimTickOption = EVisibilityBasedAnimTickOption::AlwaysTickPoseAndRefreshBones;
	Body->bEnableUpdateRateOptimizations = false;
	Body->SetDisablePostProcessBlueprint(true);
	Body->SetAnimationMode(EAnimationMode::AnimationBlueprint);
	Body->SetAnimInstanceClass(BodyAnim);
	if (!Body->GetAnimInstance())
	{
		OutWhy = TEXT("the retarget blueprint does not run on this body");
		return false;
	}
	if (GTPBodyRetarget::Point(Body->GetAnimInstance(), Own, Retargeter) > 0)
	{
		// Started again with our settings, then pointed again: its own start may put the sample's back.
		Body->InitAnim(true);
		GTPBodyRetarget::Point(Body->GetAnimInstance(), Own, Retargeter);
	}
	GTPBodyRetarget::FillControllers(Body->GetAnimInstance(), Look, Driver);
	HideMannequin(Driver);
	// Mannequin first, then our settings, then the body that reads both.
	Body->AddTickPrerequisiteComponent(Own);
	Body->AddTickPrerequisiteComponent(this);

	FString Wears;
	TArray<USkeletalMeshComponent*> Worn;
	Look->GetComponents<USkeletalMeshComponent>(Worn);
	for (const USkeletalMeshComponent* Part : Worn)
	{
		Wears += FString::Printf(TEXT("%s%s"), Wears.IsEmpty() ? TEXT("") : TEXT(", "), *GetNameSafe(Part->GetSkeletalMeshAsset()));
	}
	const TCHAR* Who = bUniform ? TEXT("an officer") : (Body->GetSkeletalMeshAsset()->GetName().StartsWith(TEXT("f_")) ? TEXT("a woman") : TEXT("a man"));
	GTP_TRACE(LogGTPDriverLook, TEXT("driver: dressed as %s: %s (%s)"), Who, *Wears, *Driver->GetName());
	return true;
}

void UGTPDriverLookComponent::HideMannequin(ACharacter* Driver) const
{
	USkeletalMeshComponent* Own = Driver ? Driver->GetMesh() : nullptr;
	if (!Own)
	{
		return;
	}
	Own->VisibilityBasedAnimTickOption = EVisibilityBasedAnimTickOption::AlwaysTickPoseAndRefreshBones;
	Own->bEnableUpdateRateOptimizations = false;
	// Not HiddenInGame, which can stop the pose the dressed body reads.
	Own->SetVisibility(false, false);
	Own->SetRenderInMainPass(false);
	Own->SetRenderInDepthPass(false);
	Own->SetCastShadow(false);
}

void UGTPDriverLookComponent::Show(bool bShow)
{
	if (Look && Look->IsHidden() == bShow)
	{
		Look->SetActorHiddenInGame(!bShow);
		if (!bShow)
		{
			Look->SetHairNear(false);
		}
	}
}

void UGTPDriverLookComponent::Seated(ACharacter* Driver)
{
	if (UGTPDriverLookComponent* Worn = Driver ? Driver->FindComponentByClass<UGTPDriverLookComponent>() : nullptr)
	{
		Worn->bReady = false;
		Worn->Frames = 0;
		Worn->Age = 0.f;
		Worn->Show(false);
	}
}

void UGTPDriverLookComponent::TickComponent(float DeltaTime, ELevelTick TickType, FActorComponentTickFunction* ThisTickFunction)
{
	GTP_COST(DriverLook);
	Super::TickComponent(DeltaTime, TickType, ThisTickFunction);
	ACharacter* Driver = Cast<ACharacter>(GetOwner());
	USkeletalMeshComponent* Own = Driver ? Driver->GetMesh() : nullptr;
	USkeletalMeshComponent* Body = Look ? Look->GetBody() : nullptr;
	if (!Own || !Body || Driver->IsHidden())
	{
		Show(false);
		return;
	}
	// The sample's blueprint puts its own retargeter back at its first update, and now and then later.
	const int32 Changed = GTPBodyRetarget::Point(Body->GetAnimInstance(), Own, Retargeter);
	++Frames;
	Age += DeltaTime;
	bReady = bReady || (Frames >= 3 && Changed == 0) || Age >= DriverShowAtLatest;
	if (Own->IsVisible())
	{
		HideMannequin(Driver);
	}
	Show(bReady);

	FVector Eye = Driver->GetActorLocation();
	FRotator Aim;
	if (const APlayerController* Player = UGameplayStatics::GetPlayerController(this, 0))
	{
		Player->GetPlayerViewPoint(Eye, Aim);
	}
	const double Far = FVector::Dist(Eye, Own->GetComponentLocation());
	Look->SetHairNear(bReady && Far <= DriverGroomCm);
	// Every driver thrown out would otherwise stay, posed every frame, until the end of the game.
	FarSeconds = Far > DriverGoneCm && !Body->WasRecentlyRendered(1.f) ? FarSeconds + DeltaTime : 0.f;
	if (FarSeconds > DriverGoneSeconds)
	{
		if (AController* Mind = Driver->GetController())
		{
			Mind->Destroy();
		}
		Driver->Destroy();
	}
}

void UGTPDriverLookComponent::EndPlay(const EEndPlayReason::Type EndPlayReason)
{
	if (Look)
	{
		Look->Destroy();
		Look = nullptr;
	}
	Super::EndPlay(EndPlayReason);
}
