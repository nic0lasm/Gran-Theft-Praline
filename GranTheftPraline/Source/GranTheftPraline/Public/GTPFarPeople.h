#pragma once

#include <cmath>

/**
 * How a distant passer-by moves (docs/gameplay/pedestrians-mass.md). He is one instance of a mesh whose material reads
 * his pose in two textures, one row per frame: the game only writes five numbers per person, and only when what he
 * does changes. The material shows the frame
 *     FirstFrame + fmod(max(time - StartTime, 0) * Rate * frame rate, Frames)
 * Engine-free, tested by tools/pedestrians/far_people_test.cpp.
 */
namespace GTPFarPeople
{
constexpr int CustomFloats = 5;

/** A loop in the textures. */
struct FClip
{
	float FirstFrame = 0.f;
	float Frames = 1.f;
};

/** The five numbers of a person, in the order the material reads them. */
struct FPlayback
{
	float FirstFrame = 0.f;
	float Frames = 1.f;
	float Rate = 1.f;
	float Looping = 1.f;
	float StartTime = 0.f;
};

/** Under this speed (cm/s) he stands. */
constexpr float StandingSpeed = 5.f;

/** His legs go no slower and no faster than this, whatever his speed: beyond it a walk looks like a film played too fast. */
constexpr float SlowestRate = 0.6f;
constexpr float FastestRate = 2.2f;

/** A walk is played again at another speed when it is off by more than this share: smaller changes do not show. */
constexpr float RateTolerance = 0.08f;

/** How fast the walk is played for his feet to stay where they land: a taller person makes longer steps. */
inline float WalkRate(float Speed, float ClipSpeed, float BodyScale)
{
	const float Natural = ClipSpeed * BodyScale;
	if (Natural <= 1.f)
	{
		return 1.f;
	}
	return std::fmin(std::fmax(Speed / Natural, SlowestRate), FastestRate);
}

/** Where he is in his loop, 0 to 1. */
inline float PhaseAt(const FPlayback& Shown, double Now, float FrameRate)
{
	if (Shown.Frames <= 0.f)
	{
		return 0.f;
	}
	const double Played = std::fmax(Now - static_cast<double>(Shown.StartTime), 0.0) * static_cast<double>(Shown.Rate) * static_cast<double>(FrameRate);
	return static_cast<float>(std::fmod(Played, static_cast<double>(Shown.Frames)) / static_cast<double>(Shown.Frames));
}

/** The frame the material shows. */
inline float FrameAt(const FPlayback& Shown, double Now, float FrameRate)
{
	return Shown.FirstFrame + PhaseAt(Shown, Now, FrameRate) * Shown.Frames;
}

/** A loop played from this phase on, now. */
inline FPlayback Play(const FClip& Clip, float Rate, float Phase, double Now, float FrameRate)
{
	FPlayback Out;
	Out.FirstFrame = Clip.FirstFrame;
	Out.Frames = Clip.Frames;
	Out.Rate = Rate;
	const double PerSecond = static_cast<double>(Rate) * static_cast<double>(FrameRate);
	const double Since = PerSecond > 0.0 ? static_cast<double>(Phase) * static_cast<double>(Clip.Frames) / PerSecond : 0.0;
	Out.StartTime = static_cast<float>(Now - Since);
	return Out;
}

/** Is what he is shown doing no longer what he does? */
inline bool MustChange(const FPlayback& Shown, const FClip& Clip, float Rate)
{
	return std::fabs(Shown.FirstFrame - Clip.FirstFrame) > 0.5f || std::fabs(Shown.Rate - Rate) > RateTolerance * Shown.Rate;
}

/** Where a far body was last drawn: his place (cm), the way he faces (degrees) and his size. Not there: put away, or never drawn. */
struct FDrawn
{
	float X = 0.f;
	float Y = 0.f;
	float Z = 0.f;
	float Yaw = 0.f;
	float Side = 1.f;
	float Up = 1.f;
	bool bThere = false;
	/** Something was sent to the renderer for him, were it only that he is put away. */
	bool bEver = false;
};

/** What of the crowd is sent again to the renderer. */
struct FSending
{
	/** Off: everybody at each frame, as before. */
	bool bOnlyWhatShows = true;
	/** He is drawn again once he is off by this much of a pixel. */
	float Pixels = 0.35f;
	/** Out of the picture he may be off by this much (cm): enough for him to be where he belongs when the camera turns. */
	float UnseenOff = 50.f;
	/** Out of the picture, further than this (cm) from the camera, and outside it by this angle (degrees): his shadow is out of it too. */
	float UnseenFrom = 4000.f;
	float UnseenAngle = 25.f;
	/** Between his middle and his shoulders or his hands (cm): what a turn moves. */
	float Reach = 45.f;
};

/** What the camera sees from above: its place (cm), the way it looks (length 1), half its angle (degrees), a centimetre at a metre (pixels). */
struct FEye
{
	float X = 0.f;
	float Y = 0.f;
	float LookX = 1.f;
	float LookY = 0.f;
	float HalfAngle = 45.f;
	float PixelsAtMetre = 10.f;
};

/** Is he far out of the picture, he and his shadow? */
inline bool IsWellOutOfPicture(const FSending& S, const FEye& Eye, const FDrawn& Now)
{
	const float X = Now.X - Eye.X, Y = Now.Y - Eye.Y;
	const float Away = std::sqrt(X * X + Y * Y);
	if (Away < S.UnseenFrom)
	{
		return false;
	}
	const float Half = std::fmin(Eye.HalfAngle + S.UnseenAngle, 180.f) * 3.14159265f / 180.f;
	return X * Eye.LookX + Y * Eye.LookY < Away * std::cos(Half);
}

/** Must the renderer be told where he is now? Who stands, who is put away and who moves by less than shows is left as he was sent. */
inline bool MustSend(const FSending& S, const FEye& Eye, const FDrawn& Sent, const FDrawn& Now)
{
	if (!S.bOnlyWhatShows || !Sent.bEver || Sent.bThere != Now.bThere)
	{
		return true;
	}
	if (!Now.bThere)
	{
		return false;
	}
	if (std::fabs(Sent.Side - Now.Side) > 0.001f || std::fabs(Sent.Up - Now.Up) > 0.001f)
	{
		return true;
	}
	const float X = Now.X - Sent.X, Y = Now.Y - Sent.Y, Z = Now.Z - Sent.Z;
	const float Turn = std::fabs(std::remainder(Now.Yaw - Sent.Yaw, 360.f)) * 3.14159265f / 180.f;
	const float Off = std::sqrt(X * X + Y * Y + Z * Z) + Turn * S.Reach;
	if (IsWellOutOfPicture(S, Eye, Now))
	{
		return Off > S.UnseenOff;
	}
	// Never nearer than a metre: the height of the camera over him is left out, he can only be further.
	const float AwayX = Now.X - Eye.X, AwayY = Now.Y - Eye.Y;
	const float Away = std::fmax(std::sqrt(AwayX * AwayX + AwayY * AwayY), 100.f);
	return Off * Eye.PixelsAtMetre * 100.f / Away > S.Pixels;
}

/** A place in the loop for each person, spread evenly whatever their number: no two neighbours walk in step. */
inline float FirstPhase(int Person)
{
	const double Spread = static_cast<double>(Person) * 0.6180339887498949;
	return static_cast<float>(Spread - std::floor(Spread));
}
}
