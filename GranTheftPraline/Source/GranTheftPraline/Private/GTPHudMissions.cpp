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
#include "GTPHudLabels.h"
#include "GTPMissionSubsystem.h"
#include "GTPStory.h"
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
	/** "You died" comes after he has been seen to fall (s). */
	constexpr double DeathCardDelay = 1.8;
	double ResultSeenAt = -1.0;

	/** The result card is on the screen: at once, or a little after a death. */
	bool IsCardShown(const UGTPMissionSubsystem& Missions)
	{
		static const FName Died(TEXT("player.died"));
		return Missions.HasResult() && ResultSeenAt >= 0.0
			&& (Missions.GetResultReason() != Died || FPlatformTime::Seconds() - ResultSeenAt >= DeathCardDelay);
	}

	/** A start is shown in the street from this far (cm). */
	constexpr double StartSeenCm = 9000.0;
	/** A mission of the story, from this far: from where the game starts to who gives it. */
	constexpr double StorySeenCm = 40000.0;

	/** Yellow for the activities, the colour of a praline for the story. */
	FLinearColor StartColor(const UGTPMissionSubsystem::FStartMarker& Marker)
	{
		return Marker.bStory ? FLinearColor(1.f, 0.32f, 0.42f) : FLinearColor(1.f, 0.85f, 0.1f);
	}

	FString Loc(const FName& Key)
	{
		const FTCHARToUTF8 Utf8(*Key.ToString());
		return GTPLocString(Utf8.Get());
	}

	/** Heights of the lines (pixels at 1080p): readable in a browser window too, 1.7 times what they were or more. */
	constexpr float TitlePx = 30.f;
	constexpr float BodyPx = 25.f;
	constexpr float KeysPx = 22.f;
	constexpr float ResultPx = 40.f;
	constexpr float ClockPx = 38.f;
	constexpr float PlacePx = 22.f;
	/** Under 810 lines the texts stop shrinking with the picture. */
	constexpr float LeastTextScale = 0.75f;

	/** Size of a line at scale 1: measured through the canvas, the engine fonts have no metrics of their own. */
	FVector2D SizeOf(const APlayerController* Controller, const FString& Value)
	{
		const AHUD* Hud = Controller ? Controller->GetHUD() : nullptr;
		float Width = 0.f;
		float Height = 0.f;
		if (Hud && GEngine)
		{
			Hud->GetTextSize(Value, Width, Height, GEngine->GetMediumFont(), 1.f);
		}
		return FVector2D(Width, Height);
	}

	/** The font scale that gives lines this high (pixels). */
	float FontScaleFor(const APlayerController* Controller, float HeightPx)
	{
		return HeightPx / FMath::Max(1.f, static_cast<float>(SizeOf(Controller, TEXT("Ag")).Y));
	}

	float WidthOf(const APlayerController* Controller, const FString& Value, float HeightPx)
	{
		return static_cast<float>(SizeOf(Controller, Value).X) * FontScaleFor(Controller, HeightPx);
	}

	void PutText(UCanvas* Canvas, const APlayerController* Controller, const FString& Value, const FVector2D& At, float HeightPx, const FLinearColor& Color, bool bCentre)
	{
		const UFont* Font = GEngine ? GEngine->GetMediumFont() : nullptr;
		if (!Font)
		{
			return;
		}
		FCanvasTextItem Item(At, FText::FromString(Value), Font, Color);
		Item.Scale = FVector2D(FontScaleFor(Controller, HeightPx));
		Item.bCentreX = bCentre;
		Item.BlendMode = SE_BLEND_Translucent;
		Item.EnableShadow(FLinearColor(0.f, 0.f, 0.f, 0.95f), FVector2D(FMath::Max(1.f, HeightPx / 14.f)));
		Canvas->DrawItem(Item);
	}

	void DrawPanel(UCanvas* Canvas, const FVector2D& Min, const FVector2D& Size)
	{
		// Dark enough for white letters over a sunlit pavement.
		FCanvasTileItem Tile(Min, Size, FLinearColor(0.f, 0.f, 0.f, 0.72f));
		Tile.BlendMode = SE_BLEND_Translucent;
		Canvas->DrawItem(Tile);
	}

	struct FHudLine
	{
		FString Text;
		float HeightPx = BodyPx;
		FLinearColor Color = FLinearColor::White;
	};

	/** A line cut between words where it would be wider than that. */
	void AddWrapped(TArray<FHudLine>& Lines, const APlayerController* Controller, const FString& Text, float HeightPx, const FLinearColor& Color, float MostWidth)
	{
		if (Text.IsEmpty())
		{
			return;
		}
		TArray<FString> Words;
		Text.ParseIntoArray(Words, TEXT(" "));
		FString Current;
		for (const FString& Word : Words)
		{
			const FString Longer = Current.IsEmpty() ? Word : Current + TEXT(" ") + Word;
			if (!Current.IsEmpty() && WidthOf(Controller, Longer, HeightPx) > MostWidth)
			{
				Lines.Add({Current, HeightPx, Color});
				Current = Word;
			}
			else
			{
				Current = Longer;
			}
		}
		Lines.Add({Current, HeightPx, Color});
	}

	/** The widest a panel of the middle of the screen may be: clear of the stars and of the money, on the right. */
	float MostPanelWidth(const UCanvas* Canvas, float Scale, float TextScale)
	{
		return FMath::Max(300.f * TextScale, FMath::Min(740.f * TextScale, Canvas->ClipX - 660.f * Scale));
	}

	constexpr float PanelPad = 20.f;
	constexpr float LineStep = 1.3f;

	FVector2D PanelSize(const APlayerController* Controller, const TArray<FHudLine>& Lines, float RightRoom, float TextScale)
	{
		FVector2D Size(0.0, 0.0);
		for (const FHudLine& Line : Lines)
		{
			Size.X = FMath::Max(Size.X, static_cast<double>(WidthOf(Controller, Line.Text, Line.HeightPx)));
			Size.Y += Line.HeightPx * LineStep;
		}
		return FVector2D(Size.X + RightRoom + 2.0 * PanelPad * TextScale, Size.Y + 1.2 * PanelPad * TextScale);
	}

	/** The panel and its lines, one under the other: none can cover another, whatever their number. */
	void DrawLines(UCanvas* Canvas, const APlayerController* Controller, const TArray<FHudLine>& Lines, const FVector2D& Min, const FVector2D& Size, float RightRoom, float TextScale)
	{
		DrawPanel(Canvas, Min, Size);
		double Top = Min.Y + 0.6 * PanelPad * TextScale;
		for (const FHudLine& Line : Lines)
		{
			PutText(Canvas, Controller, Line.Text, FVector2D(Min.X + (Size.X - RightRoom) * 0.5, Top + Line.HeightPx * (LineStep - 1.f) * 0.5), Line.HeightPx, Line.Color, true);
			Top += Line.HeightPx * LineStep;
		}
	}

	/** A place shown in the street itself: a diamond over it, its name when given, and the metres left. */
	struct FPlace
	{
		FVector At = FVector::ZeroVector;
		FString Name;
		FLinearColor Color = FLinearColor::White;
	};

	/** Places, the one that matters most first: it keeps its label where it is, those that would cover it go under it. */
	void DrawPlaces(UCanvas* Canvas, const APlayerController* Controller, const FVector& Player, const TArray<FPlace>& Places, float Scale)
	{
		const float Edge = 60.f * Scale;
		const float Half = 9.f * Scale;
		TArray<TPair<const FPlace*, FVector2D>> Shown;
		std::vector<GTPHudLabels::FBox> Taken;
		for (const FPlace& Place : Places)
		{
			// The tables give no height: the ground under the player's feet is right within a metre or two on this side of the city.
			const FVector Seen = Canvas->Project(FVector(Place.At.X, Place.At.Y, Player.Z + 110.0));
			if (Seen.Z <= 0.0 || Seen.X < Edge || Seen.X > Canvas->ClipX - Edge || Seen.Y < Edge || Seen.Y > Canvas->ClipY - Edge)
			{
				continue;
			}
			const FVector2D Middle(Seen.X, Seen.Y);
			Shown.Emplace(&Place, Middle);
			Taken.push_back({static_cast<float>(Middle.X) - Half, static_cast<float>(Middle.Y) - Half, 2.f * Half, 2.f * Half});
			const FVector2D Up(Middle.X, Middle.Y - Half), Down(Middle.X, Middle.Y + Half), Left(Middle.X - Half, Middle.Y), Right(Middle.X + Half, Middle.Y);
			for (const FVector2D& Tip : {Up, Down})
			{
				FCanvasTriangleItem Triangle(Left, Tip, Right, GWhiteTexture);
				Triangle.SetColor(Place.Color);
				Triangle.BlendMode = SE_BLEND_Translucent;
				Canvas->DrawItem(Triangle);
			}
		}
		const float Px = PlacePx * FMath::Max(Scale, LeastTextScale);
		for (const TPair<const FPlace*, FVector2D>& Each : Shown)
		{
			const FPlace& Place = *Each.Key;
			const FString Metres = FString::Printf(TEXT("%d m"), FMath::RoundToInt(static_cast<float>(FVector::Dist2D(Player, Place.At)) * 0.01f));
			const FString Text = Place.Name.IsEmpty() ? Metres : Place.Name + TEXT("  ") + Metres;
			const float Width = WidthOf(Controller, Text, Px) + Px * 0.8f;
			GTPHudLabels::FBox Label{static_cast<float>(Each.Value.X) - Width * 0.5f, static_cast<float>(Each.Value.Y) + 12.f * Scale, Width, Px * 1.2f};
			if (!GTPHudLabels::Put(Label, Taken, 2.f * Scale, Canvas->ClipY))
			{
				continue;
			}
			DrawPanel(Canvas, FVector2D(Label.Left, Label.Top), FVector2D(Label.Width, Label.Height));
			PutText(Canvas, Controller, Text, FVector2D(Each.Value.X, Label.Top + Px * 0.1f), Px, FLinearColor::White, true);
		}
	}

	/** What is being said, at the bottom of the picture: who, his words, and the key that passes on. */
	void DrawSaid(UCanvas* Canvas, const APlayerController* Controller, float Scale)
	{
		const UGTPStorySubsystem* Story = UGTPStorySubsystem::Get(Controller);
		UGTPStorySubsystem::FSaid Said;
		if (!Story || !Story->GetSaid(Said))
		{
			return;
		}
		const float TextScale = FMath::Max(Scale, LeastTextScale);
		// Between the map on the left and the driving panel on the right.
		const float MostWidth = FMath::Max(300.f * TextScale, FMath::Min(900.f * TextScale, Canvas->ClipX - 820.f * Scale)) - 2.f * PanelPad * TextScale;
		TArray<FHudLine> Lines;
		AddWrapped(Lines, Controller, Loc(Said.NameKey), KeysPx * TextScale, FLinearColor(1.f, 0.55f, 0.6f), MostWidth);
		AddWrapped(Lines, Controller, Loc(Said.TextKey), TitlePx * TextScale, FLinearColor::White, MostWidth);
		AddWrapped(Lines, Controller, GTPLocString(Said.bWaitedFor ? "mission.keys.skip" : "mission.keys.skip_driving"), 0.8f * KeysPx * TextScale, FLinearColor(0.75f, 0.75f, 0.72f), MostWidth);
		const FVector2D Size = PanelSize(Controller, Lines, 0.f, TextScale);
		// Over the messages of the game (AGTPHUD::DrawMessage), which keep their place.
		DrawLines(Canvas, Controller, Lines, FVector2D((Canvas->ClipX - Size.X) * 0.5, Canvas->ClipY - 165.f * Scale - Size.Y), Size, 0.f, TextScale);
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
	ResultSeenAt = !Missions->HasResult() ? -1.0 : ResultSeenAt < 0.0 ? Now : ResultSeenAt;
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
			Marker.Color = M.bAvailable ? StartColor(M) : FLinearColor(0.5f, 0.5f, 0.5f);
			// The story is on the edge of the map when it is further away, so that it is found; not while something is played.
			Marker.bClampToEdge = M.bStory && M.bAvailable && bFree;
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
	if (const float Dark = Missions->GetDarkness(); Dark > 0.f)
	{
		FCanvasTileItem Tile(FVector2D::ZeroVector, FVector2D(Canvas->ClipX, Canvas->ClipY), FLinearColor(0.f, 0.f, 0.f, Dark));
		Tile.BlendMode = SE_BLEND_Translucent;
		Canvas->DrawItem(Tile);
		if (Dark > 0.5f)
		{
			const float Px = FMath::Max(Scale, LeastTextScale);
			TArray<FHudLine> Lines;
			AddWrapped(Lines, Controller, Loc(Missions->GetCurtainText()), TitlePx * Px, FLinearColor::White, Canvas->ClipX * 0.6f);
			const FVector2D Size = PanelSize(Controller, Lines, 0.f, Px);
			DrawLines(Canvas, Controller, Lines, FVector2D((Canvas->ClipX - Size.X) * 0.5, Canvas->ClipY * 0.42), Size, 0.f, Px);
			DrawSaid(Canvas, Controller, Scale);
			return;
		}
	}
	DrawSaid(Canvas, Controller, Scale);
	const float CentreX = Canvas->ClipX * 0.5f;
	const float TextScale = FMath::Max(Scale, LeastTextScale);
	const float MostWidth = MostPanelWidth(Canvas, Scale, TextScale) - 2.f * PanelPad * TextScale;
	const FLinearColor KeysColor(0.92f, 0.92f, 0.88f);
	TArray<FHudLine> Lines;

	if (Missions->HasResult())
	{
		if (!IsCardShown(*Missions))
		{
			return;
		}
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
		AddWrapped(Lines, Controller, Title, ResultPx * TextScale, bSuccess ? FLinearColor(0.45f, 0.95f, 0.45f) : FLinearColor(1.f, 0.42f, 0.36f), MostWidth);
		AddWrapped(Lines, Controller, Detail, TitlePx * TextScale, FLinearColor::White, MostWidth);
		AddWrapped(Lines, Controller, Keys, KeysPx * TextScale, KeysColor, MostWidth);
		const FVector2D Size = PanelSize(Controller, Lines, 0.f, TextScale);
		DrawLines(Canvas, Controller, Lines, FVector2D(CentreX - Size.X * 0.5f, 90.f * Scale), Size, 0.f, TextScale);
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
			const float ClockRoom = Clock.IsEmpty() ? 0.f : WidthOf(Controller, TEXT("00:00"), ClockPx * TextScale) + PanelPad * TextScale;
			AddWrapped(Lines, Controller, Text, TitlePx * TextScale, FLinearColor(1.f, 0.92f, 0.5f), MostWidth - ClockRoom);
			AddWrapped(Lines, Controller, Keys, KeysPx * TextScale, bAsked ? FLinearColor(1.f, 0.65f, 0.45f) : KeysColor, MostWidth - ClockRoom);
			const FVector2D Size = PanelSize(Controller, Lines, ClockRoom, TextScale);
			const FVector2D Min(CentreX - Size.X * 0.5f, 20.f * Scale);
			DrawLines(Canvas, Controller, Lines, Min, Size, ClockRoom, TextScale);
			if (!Clock.IsEmpty())
			{
				PutText(Canvas, Controller, Clock, FVector2D(Min.X + Size.X - ClockRoom * 0.5f - PanelPad * TextScale * 0.5f, Min.Y + (Size.Y - ClockPx * TextScale) * 0.5f), ClockPx * TextScale,
					Left < 15.f ? FLinearColor(1.f, 0.45f, 0.35f) : FLinearColor::White, true);
			}
		}
		FVector Place;
		float Radius = 0.f;
		if (const APawn* Pawn = Controller->GetPawn(); Pawn && Missions->GetWaypoint(Place, Radius) && FVector::Dist2D(Pawn->GetActorLocation(), Place) > Radius * 0.5f)
		{
			DrawPlaces(Canvas, Controller, Pawn->GetActorLocation(), {FPlace{Place, FString(), FLinearColor(0.3f, 0.85f, 1.f, 0.9f)}}, Scale);
		}
		return;
	}

	if (const APawn* Pawn = Controller->GetPawn(); Pawn && Offered.IsNone())
	{
		const FVector Player = Pawn->GetActorLocation();
		TArray<const UGTPMissionSubsystem::FStartMarker*> Starts;
		for (const UGTPMissionSubsystem::FStartMarker& M : CachedMarkers)
		{
			if (M.bAvailable && FVector::Dist2D(Player, M.LocationCm) < (M.bStory ? StorySeenCm : StartSeenCm))
			{
				Starts.Add(&M);
			}
		}
		// The story first, then the nearest.
		Starts.Sort([&Player](const UGTPMissionSubsystem::FStartMarker& A, const UGTPMissionSubsystem::FStartMarker& B)
		{
			return A.bStory != B.bStory ? A.bStory : FVector::DistSquared2D(Player, A.LocationCm) < FVector::DistSquared2D(Player, B.LocationCm);
		});
		TArray<FPlace> Places;
		for (const UGTPMissionSubsystem::FStartMarker* M : Starts)
		{
			Places.Add(FPlace{M->LocationCm, Loc(M->TitleKey), StartColor(*M).CopyWithNewOpacity(0.9f)});
		}
		DrawPlaces(Canvas, Controller, Player, Places, Scale);
	}

	FName Invite;
	if (const UGTPStorySubsystem* Story = UGTPStorySubsystem::Get(Controller); Offered.IsNone() && Story && Story->GetInvite(Invite))
	{
		// Who has just called him, and where to go: a new player knows neither Lulu nor the pink mark.
		AddWrapped(Lines, Controller, Loc(Invite), TitlePx * TextScale, FLinearColor(1.f, 0.92f, 0.5f), MostWidth);
		const FVector2D Size = PanelSize(Controller, Lines, 0.f, TextScale);
		DrawLines(Canvas, Controller, Lines, FVector2D(CentreX - Size.X * 0.5f, 20.f * Scale), Size, 0.f, TextScale);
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
		AddWrapped(Lines, Controller, Line, TitlePx * TextScale, FLinearColor::White, MostWidth);
		AddWrapped(Lines, Controller, Brief, BodyPx * TextScale, FLinearColor(0.95f, 0.95f, 0.9f), MostWidth);
		AddWrapped(Lines, Controller, Keys, KeysPx * TextScale, FLinearColor(1.f, 0.92f, 0.5f), MostWidth);
		const FVector2D Size = PanelSize(Controller, Lines, 0.f, TextScale);
		// Where the line of the activity comes once it has started: at the bottom it hid his legs.
		DrawLines(Canvas, Controller, Lines, FVector2D(CentreX - Size.X * 0.5f, 20.f * Scale), Size, 0.f, TextScale);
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
		if (!IsCardShown(*Missions))
		{
			return false; // Nothing asked yet: a key held as he falls answers no card.
		}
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
	// The line on the screen has been read. Enter at any time; the button of the pad has its own use at the wheel, so only when
	// somebody speaks to him and he stands there for it.
	if (UGTPStorySubsystem* Story = UGTPStorySubsystem::Get(Controller); Story && bConfirm)
	{
		UGTPStorySubsystem::FSaid Said;
		if (Story->GetSaid(Said) && (Key == EKeys::Enter || Said.bWaitedFor))
		{
			Story->Skip();
			return true;
		}
	}
	if (Missions->IsBehindCurtain() && (Key == EKeys::F || Key == EKeys::Gamepad_FaceButton_Top || Key == EKeys::Tab || Key == EKeys::Gamepad_LeftShoulder))
	{
		return true; // Neither out of the car nor a weapon in the dark.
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

bool GTPHudMissions::HidesAll(const UWorld* World)
{
	const UGTPMissionSubsystem* Missions = World ? UGTPMissionSubsystem::Get(World) : nullptr;
	return Missions && Missions->GetDarkness() > 0.5f;
}

bool GTPHudMissions::TellsDeath(const UWorld* World)
{
	const UGTPMissionSubsystem* Missions = World ? UGTPMissionSubsystem::Get(World) : nullptr;
	return Missions && Missions->HasResult() && Missions->GetResultReason() == FName(TEXT("player.died"));
}

#else // no mission subsystem in this build

void GTPHudMissions::Update(const UWorld*, const APlayerController*) {}
void GTPHudMissions::Draw(UCanvas*, const APlayerController*, float) {}
bool GTPHudMissions::HandleKey(APlayerController*, const FKey&) { return false; }
bool GTPHudMissions::HidesAll(const UWorld*) { return false; }
bool GTPHudMissions::TellsDeath(const UWorld*) { return false; }

#endif
