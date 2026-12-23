#include "GTPHudMissions.h"

#include "GTPLocalization.h"
#include "GTPMinimap.h"
#include "CanvasItem.h"
#include "Engine/Canvas.h"
#include "Engine/Engine.h"
#include "Engine/Font.h"
#include "Engine/World.h"
#include "GameFramework/Pawn.h"
#include "GameFramework/HUD.h"
#include "GameFramework/PlayerController.h"
#include "InputCoreTypes.h"
#include "RenderUtils.h"

#if __has_include("GTPMissionSubsystem.h")
#define GTP_HAS_MISSIONS 1
#include "GTPMissionSubsystem.h"
#else
#define GTP_HAS_MISSIONS 0
#endif

#if GTP_HAS_MISSIONS

namespace
{
	TArray<UGTPMissionSubsystem::FStartMarker> CachedMarkers;
	double LastRefresh = -1.0;
	FName Offered = NAME_None;
	FVector LastWaypoint = FVector(TNumericLimits<double>::Max());
	bool bGpsFromMission = false;
	/** Second of the first press on the key that gives up: the second one within AbandonSeconds does it. */
	double AbandonAskedAt = -1.0e9;
	constexpr double AbandonSeconds = 3.0;
	/** A start is shown in the street from this far (cm). */
	constexpr double StartSeenCm = 9000.0;

	FString Loc(const FName& Key)
	{
		const FTCHARToUTF8 Utf8(*Key.ToString());
		return GTPLocString(Utf8.Get());
	}

	void PutText(UCanvas* Canvas, const FString& Value, const FVector2D& At, float Scale, const FLinearColor& Color, bool bCentre)
	{
		const UFont* Font = GEngine ? GEngine->GetMediumFont() : nullptr;
		if (!Font)
		{
			return;
		}
		FCanvasTextItem Item(At, FText::FromString(Value), Font, Color);
		Item.Scale = FVector2D(Scale);
		Item.bCentreX = bCentre;
		Item.BlendMode = SE_BLEND_Translucent;
		Item.EnableShadow(FLinearColor(0.f, 0.f, 0.f, 0.9f), FVector2D(1.f, 1.f));
		Canvas->DrawItem(Item);
	}

	/** Width of a line at this scale (pixels): the panels fit their text, whatever the language. */
	float WidthOf(const APlayerController* Controller, const FString& Value, float Scale)
	{
		const AHUD* Hud = Controller ? Controller->GetHUD() : nullptr;
		float Width = 0.f;
		float Height = 0.f;
		if (Hud && GEngine)
		{
			Hud->GetTextSize(Value, Width, Height, GEngine->GetMediumFont(), Scale);
		}
		return Width;
	}

	/** A place shown in the street itself: a diamond over it, its name when given, and the metres left. */
	void DrawPlace(UCanvas* Canvas, const FVector& Player, const FVector& Place, const FString& Name, const FLinearColor& Color, float Scale)
	{
		// The tables give no height: the ground under the player's feet is right within a metre or two on this side of the city.
		const FVector At(Place.X, Place.Y, Player.Z + 110.0);
		const FVector Seen = Canvas->Project(At);
		const float Edge = 60.f * Scale;
		if (Seen.Z <= 0.0 || Seen.X < Edge || Seen.X > Canvas->ClipX - Edge || Seen.Y < Edge || Seen.Y > Canvas->ClipY - Edge)
		{
			return;
		}
		const float Half = 9.f * Scale;
		const FVector2D Middle(Seen.X, Seen.Y);
		const FVector2D Up(Middle.X, Middle.Y - Half), Down(Middle.X, Middle.Y + Half), Left(Middle.X - Half, Middle.Y), Right(Middle.X + Half, Middle.Y);
		for (const FVector2D& Tip : {Up, Down})
		{
			FCanvasTriangleItem Triangle(Left, Tip, Right, GWhiteTexture);
			Triangle.SetColor(Color);
			Triangle.BlendMode = SE_BLEND_Translucent;
			Canvas->DrawItem(Triangle);
		}
		const FString Metres = FString::Printf(TEXT("%d m"), FMath::RoundToInt(static_cast<float>(FVector::Dist2D(Player, Place)) * 0.01f));
		PutText(Canvas, Name.IsEmpty() ? Metres : Name + TEXT("  ") + Metres, FVector2D(Middle.X, Middle.Y + 12.f * Scale), 0.75f * Scale, FLinearColor::White, true);
	}

	void DrawPanel(UCanvas* Canvas, const FVector2D& Min, const FVector2D& Size)
	{
		FCanvasTileItem Tile(Min, Size, FLinearColor(0.f, 0.f, 0.f, 0.55f));
		Tile.BlendMode = SE_BLEND_Translucent;
		Canvas->DrawItem(Tile);
	}
}

void GTPHudMissions::Update(const UWorld* World, const APlayerController* Controller)
{
	UGTPMissionSubsystem* Missions = UGTPMissionSubsystem::Get(World);
	UGTPMinimapSubsystem* Minimap = World ? World->GetSubsystem<UGTPMinimapSubsystem>() : nullptr;
	const APawn* Pawn = Controller ? Controller->GetPawn() : nullptr;
	if (!Missions || !Minimap || !Pawn)
	{
		return;
	}
	const FVector Player = Pawn->GetActorLocation();

	// Start markers: refreshed twice a second (GetStartMarkers allocates).
	const double Now = FPlatformTime::Seconds();
	if (Now - LastRefresh >= 0.5)
	{
		LastRefresh = Now;
		CachedMarkers = Missions->GetStartMarkers();
		TArray<UGTPMinimapSubsystem::FMapMarker> Markers;
		Offered = NAME_None;
		const bool bFree = !Missions->HasActiveMission() && !Missions->HasResult();
		for (const UGTPMissionSubsystem::FStartMarker& M : CachedMarkers)
		{
			UGTPMinimapSubsystem::FMapMarker Marker;
			Marker.WorldCm = FVector2D(M.LocationCm.X, M.LocationCm.Y);
			Marker.Color = M.bAvailable ? FLinearColor(1.f, 0.85f, 0.1f) : FLinearColor(0.5f, 0.5f, 0.5f);
			Marker.bClampToEdge = false;
			Markers.Add(Marker);
			if (bFree && M.bAvailable && FVector::Dist2D(Player, M.LocationCm) <= M.RadiusCm)
			{
				Offered = M.MissionId;
			}
		}
		Minimap->SetMarkers(TEXT("Missions.Start"), Markers);

		// Waypoint: a marker on the maps and the GPS destination (the player's own destination is left alone).
		FVector Waypoint;
		float Radius = 0.f;
		if (Missions->HasActiveMission() && Missions->GetWaypoint(Waypoint, Radius))
		{
			TArray<UGTPMinimapSubsystem::FMapMarker> Mark;
			UGTPMinimapSubsystem::FMapMarker Marker;
			Marker.WorldCm = FVector2D(Waypoint.X, Waypoint.Y);
			Marker.Color = FLinearColor(0.3f, 0.85f, 1.f);
			Marker.bClampToEdge = true;
			Mark.Add(Marker);
			Minimap->SetMarkers(TEXT("Missions.Waypoint"), Mark);
			if (FVector::Dist2D(Waypoint, LastWaypoint) > 100.0)
			{
				LastWaypoint = Waypoint;
				bGpsFromMission = true;
				Minimap->SetDestination(FVector2D(Waypoint.X, Waypoint.Y), Player);
			}
		}
		else
		{
			Minimap->SetMarkers(TEXT("Missions.Waypoint"), TArray<UGTPMinimapSubsystem::FMapMarker>());
			LastWaypoint = FVector(TNumericLimits<double>::Max());
			if (bGpsFromMission)
			{
				bGpsFromMission = false;
				Minimap->ClearDestination();
			}
		}
	}
}

void GTPHudMissions::Draw(UCanvas* Canvas, const APlayerController* Controller, float Scale)
{
	const UGTPMissionSubsystem* Missions = Canvas && Controller ? UGTPMissionSubsystem::Get(Controller) : nullptr;
	if (!Missions)
	{
		return;
	}
	const float CentreX = Canvas->ClipX * 0.5f;

	if (Missions->HasResult())
	{
		// Result card in the middle of the screen.
		const bool bSuccess = Missions->ResultIsSuccess();
		FString Title;
		FString Detail;
		if (bSuccess)
		{
			Title = GTPLocFormat("mission.result.success", {FText::AsNumber(Missions->GetResultReward())}).ToString();
		}
		else
		{
			Title = GTPLocString("mission.result.failed");
			Detail = Loc(FName(*(FString(TEXT("mission.fail.")) + Missions->GetResultReason().ToString())));
		}
		// Under the top edge, not over the player: he may be driving, and the card goes by itself.
		const FString Keys = GTPLocString(bSuccess ? "mission.keys.close" : "mission.keys.retry");
		const float Widest = FMath::Max3(WidthOf(Controller, Title, 1.5f * Scale), WidthOf(Controller, Detail, Scale), WidthOf(Controller, Keys, 0.8f * Scale));
		const FVector2D Size(FMath::Max(480.f * Scale, Widest + 60.f * Scale), (Detail.IsEmpty() ? 104.f : 140.f) * Scale);
		const FVector2D Min(CentreX - Size.X * 0.5f, 90.f * Scale);
		DrawPanel(Canvas, Min, Size);
		PutText(Canvas, Title, FVector2D(CentreX, Min.Y + 16.f * Scale), 1.5f * Scale,
			bSuccess ? FLinearColor(0.45f, 0.9f, 0.45f) : FLinearColor(0.95f, 0.35f, 0.3f), true);
		if (!Detail.IsEmpty())
		{
			PutText(Canvas, Detail, FVector2D(CentreX, Min.Y + 60.f * Scale), 1.f * Scale, FLinearColor::White, true);
		}
		PutText(Canvas, Keys,
			FVector2D(CentreX, Min.Y + Size.Y - 34.f * Scale), 0.8f * Scale, FLinearColor(0.85f, 0.85f, 0.8f), true);
		return;
	}

	if (Missions->HasActiveMission())
	{
		const FName Hint = Missions->GetCurrentHintKey();
		if (!Hint.IsNone())
		{
			// What to do, the time left when it counts, and how to give up.
			const FString Text = Loc(Hint);
			const float Left = Missions->GetTimeLeft();
			const int32 Seconds = FMath::CeilToInt(FMath::Max(0.f, Left));
			const bool bAsked = FPlatformTime::Seconds() - AbandonAskedAt < AbandonSeconds;
			const FString Keys = GTPLocString(bAsked ? "mission.keys.abandon_again" : "mission.keys.abandon");
			const FString Clock = Left < 0.f ? FString() : FString::Printf(TEXT("%d:%02d"), Seconds / 60, Seconds % 60);
			const float Widest = FMath::Max(WidthOf(Controller, Text, Scale), WidthOf(Controller, Keys, 0.7f * Scale));
			const float ClockWidth = Clock.IsEmpty() ? 0.f : 90.f * Scale;
			const FVector2D Size(FMath::Max(360.f * Scale, Widest + 40.f * Scale) + ClockWidth, 62.f * Scale);
			const FVector2D Min(CentreX - Size.X * 0.5f, 20.f * Scale);
			DrawPanel(Canvas, Min, Size);
			const float TextX = CentreX - ClockWidth * 0.5f;
			PutText(Canvas, Text, FVector2D(TextX, Min.Y + 7.f * Scale), 1.f * Scale, FLinearColor(1.f, 0.92f, 0.5f), true);
			PutText(Canvas, Keys, FVector2D(TextX, Min.Y + 36.f * Scale), 0.7f * Scale, bAsked ? FLinearColor(1.f, 0.6f, 0.4f) : FLinearColor(0.85f, 0.85f, 0.8f), true);
			if (!Clock.IsEmpty())
			{
				PutText(Canvas, Clock, FVector2D(Min.X + Size.X - 52.f * Scale, Min.Y + 14.f * Scale), 1.3f * Scale,
					Left < 15.f ? FLinearColor(1.f, 0.4f, 0.3f) : FLinearColor::White, true);
			}
		}
		FVector Place;
		float Radius = 0.f;
		if (const APawn* Pawn = Controller->GetPawn(); Pawn && Missions->GetWaypoint(Place, Radius) && FVector::Dist2D(Pawn->GetActorLocation(), Place) > Radius * 0.5f)
		{
			DrawPlace(Canvas, Pawn->GetActorLocation(), Place, FString(), FLinearColor(0.3f, 0.85f, 1.f, 0.9f), Scale);
		}
		return;
	}

	if (const APawn* Pawn = Controller->GetPawn(); Pawn && Offered.IsNone())
	{
		for (const UGTPMissionSubsystem::FStartMarker& M : CachedMarkers)
		{
			if (M.bAvailable && FVector::Dist2D(Pawn->GetActorLocation(), M.LocationCm) < StartSeenCm)
			{
				DrawPlace(Canvas, Pawn->GetActorLocation(), M.LocationCm, Loc(M.TitleKey), FLinearColor(1.f, 0.85f, 0.1f, 0.9f), Scale);
			}
		}
	}

	if (!Offered.IsNone())
	{
		FString Title;
		FString Brief;
		for (const UGTPMissionSubsystem::FStartMarker& M : CachedMarkers)
		{
			if (M.MissionId == Offered)
			{
				Title = Loc(M.TitleKey);
				Brief = Loc(M.BriefKey);
			}
		}
		const FString Line = GTPLocFormat("mission.start.prompt", {FText::FromString(Title)}).ToString();
		const FString Keys = GTPLocString("mission.keys.start");
		const float Widest = FMath::Max3(WidthOf(Controller, Line, Scale), WidthOf(Controller, Brief, 0.75f * Scale), WidthOf(Controller, Keys, 0.75f * Scale));
		const FVector2D Size(FMath::Max(420.f * Scale, Widest + 40.f * Scale), 92.f * Scale);
		// Above the line of the game's messages (AGTPHUD::DrawMessage, 150 px from the bottom).
		const FVector2D Min(CentreX - Size.X * 0.5f, Canvas->ClipY - 270.f * Scale);
		DrawPanel(Canvas, Min, Size);
		PutText(Canvas, Line, FVector2D(CentreX, Min.Y + 8.f * Scale), 1.f * Scale, FLinearColor::White, true);
		PutText(Canvas, Brief, FVector2D(CentreX, Min.Y + 37.f * Scale), 0.75f * Scale, FLinearColor(0.95f, 0.95f, 0.9f), true);
		PutText(Canvas, Keys, FVector2D(CentreX, Min.Y + 63.f * Scale), 0.75f * Scale, FLinearColor(1.f, 0.92f, 0.5f), true);
	}
}

bool GTPHudMissions::HandleKey(APlayerController* Controller, const FKey& Key)
{
	UGTPMissionSubsystem* Missions = Controller ? UGTPMissionSubsystem::Get(Controller) : nullptr;
	if (!Missions)
	{
		return false;
	}
	const bool bConfirm = Key == EKeys::Enter || Key == EKeys::Gamepad_FaceButton_Bottom;
	const bool bCancel = Key == EKeys::BackSpace || Key == EKeys::Gamepad_FaceButton_Right;
	if (Missions->HasResult())
	{
		if (Missions->ResultIsSuccess())
		{
			if (bConfirm || bCancel)
			{
				Missions->AbortMission(); // clears the result
				// The buttons keep their use: he may be driving, and the card needs no answer.
				return Key == EKeys::Enter || Key == EKeys::BackSpace;
			}
		}
		else if (bConfirm)
		{
			Missions->RetryMission();
			return true;
		}
		else if (bCancel)
		{
			Missions->AbortMission();
			return true;
		}
		return false;
	}
	if (Missions->HasActiveMission() && (Key == EKeys::BackSpace || Key == EKeys::Gamepad_DPad_Left))
	{
		// Twice within three seconds: a key touched by mistake does not lose what he has done.
		const double Now = FPlatformTime::Seconds();
		if (Now - AbandonAskedAt < AbandonSeconds)
		{
			AbandonAskedAt = -1.0e9;
			Missions->AbortMission();
		}
		else
		{
			// The first press still does what the button does in the game (D-pad left: the other shoulder).
			AbandonAskedAt = Now;
			return false;
		}
		return true;
	}
	if (!Offered.IsNone() && !Missions->HasActiveMission() && (Key == EKeys::E || Key == EKeys::Gamepad_DPad_Right))
	{
		const FName Mission = Offered;
		Offered = NAME_None;
		return Missions->StartMission(Mission);
	}
	return false;
}

#else // no mission subsystem in this build

void GTPHudMissions::Update(const UWorld*, const APlayerController*) {}
void GTPHudMissions::Draw(UCanvas*, const APlayerController*, float) {}
bool GTPHudMissions::HandleKey(APlayerController*, const FKey&) { return false; }

#endif
