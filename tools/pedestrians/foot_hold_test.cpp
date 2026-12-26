// Feet that stay where they land, and the leg that follows (GTPFootHold.h), checked without the engine:
//   g++ -std=c++17 -I GranTheftPraline/Source/GranTheftPraline/Public tools/pedestrians/foot_hold_test.cpp -o /tmp/foot_hold && /tmp/foot_hold
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>

#include "GTPFootHold.h"

namespace
{
int Failures = 0;

void Check(bool bOk, const char* What, double Value)
{
	std::printf("%s %s: %.2f\n", bOk ? "ok  " : "FAIL", What, Value);
	Failures += bOk ? 0 : 1;
}

struct FWalk
{
	/** The loop against the body's speed, and how the body is moved besides: across, and turning. */
	float Pace = 1.f;
	float Across = 0.f;
	float Turning = 0.f;
	/** Pushed and turned for this long, then as long left alone (0: always). */
	float Spell = 0.f;
	bool bLeans = false;
};

struct FSeen
{
	float Slip = 0.f;
	float Alone = 0.f;
	float Over = 0.f;
	float Furthest = 0.f;
	/** The fastest the leg is brought anywhere on top of the loop (cm/s). */
	float Fastest = 0.f;
	int Steps = 0;
};

/** A minute of one foot, drawn as the game does: the pose of a frame has what was asked at the end of the one before. */
FSeen Walk(const FWalk& How, bool bHolds)
{
	using namespace GTPFootHold;
	constexpr float Speed = 140.f, Down = 0.62f, Up = 0.4f;
	FHold Hold;
	GTPGait::FPlanted Seen;
	FSeen Out;
	float X = 0.f, Y = 0.f, Yaw = 0.f, Lean = 0.f, Phase = 0.f, Ahead = 25.f, WasX = 0.f, WasY = 0.f;
	int Loops = 0;
	for (int Frame = 0; Frame < 60 * 60; ++Frame)
	{
		const float Dt = Frame % 7 == 0 ? 0.024f : Frame % 3 == 0 ? 0.0145f : 0.0165f;
		const float Now = static_cast<float>(Frame) / 60.f;
		const bool bSpell = How.Spell <= 0.f || std::fmod(Now, 2.f * How.Spell) < How.Spell;
		const float Aside = bSpell ? How.Across : 0.f;
		Yaw += (bSpell ? How.Turning : 0.f) * Dt / 57.29578f;
		X += (Speed * std::cos(Yaw) - Aside * std::sin(Yaw)) * Dt;
		Y += (Speed * std::sin(Yaw) + Aside * std::cos(Yaw)) * Dt;
		Lean = How.bLeans ? TurnTowards(Lean, Speed, Aside, Dt) : 0.f;
		Phase = std::fmod(Phase + Dt, Down + Up);
		const bool bOn = Phase < Down;
		// The step comes round to where it began.
		Ahead += (bOn ? -Speed * How.Pace : Speed * How.Pace * Down / Up) * Dt;
		if (bOn && Phase - Dt < 0.f)
		{
			Ahead = 0.5f * Speed * How.Pace * Down;
		}
		const float Height = bOn ? 2.f : 2.f + 9.f * std::sin((Phase - Down) / Up * 3.14159f);
		const float Turned = Yaw + Lean / 57.29578f;
		const float WayX = std::cos(Turned), WayY = std::sin(Turned);
		constexpr float Side = 9.f;
		// As drawn: with what the pose was given.
		const float HadX = bHolds ? Hold.GetX() : 0.f, HadY = bHolds ? Hold.GetY() : 0.f;
		const float DrawnX = X + Ahead * WayX - Side * WayY + HadX, DrawnY = Y + Ahead * WayY + Side * WayX + HadY;
		GTPGait::FPlanted::FStep Step;
		if (Seen.Look(DrawnX, DrawnY, Height, WayX, WayY, Speed, Dt, Step))
		{
			const float Slip = std::hypot(Step.Along, Step.Across);
			Out.Slip += Slip;
			Out.Over += Slip > 10.f ? 1.f : 0.f;
			++Out.Steps;
		}
		if (Hold.Look(DrawnX, DrawnY, HadX, HadY, Height, WayX, WayY, Speed, Dt, Step))
		{
			Out.Alone += std::hypot(Step.Along, Step.Across);
			++Loops;
		}
		Out.Furthest = std::max(Out.Furthest, std::hypot(Hold.GetX(), Hold.GetY()));
		Out.Fastest = std::max(Out.Fastest, std::hypot(Hold.GetX() - WasX, Hold.GetY() - WasY) / Dt);
		WasX = Hold.GetX();
		WasY = Hold.GetY();
	}
	Out.Slip /= static_cast<float>(std::max(Out.Steps, 1));
	Out.Over /= static_cast<float>(std::max(Out.Steps, 1));
	Out.Alone /= static_cast<float>(std::max(Loops, 1));
	return Out;
}

float Long(const GTPArms::FVec& V) { return GTPArms::Length(V); }
} // namespace

int main()
{
	const struct
	{
		const char* Name;
		FWalk How;
		float AtMost;
	} Cases[] = {
		{"straight on, a loop made for him", {}, 0.6f},
		{"a loop a tenth too slow", {0.9f, 0.f, 0.f, 0.f, false}, 1.f},
		{"coming back to his line, 20 cm/s across", {1.f, 20.f, 0.f, 0.f, false}, 1.f},
		{"let past, 50 cm/s across for a second at a time", {1.f, 50.f, 0.f, 1.f, false}, 8.f},
		{"the same, the body turned the way he goes", {1.f, 50.f, 0.f, 1.f, true}, 5.f},
		{"round a corner, 60 degrees a second", {1.f, 0.f, 60.f, 1.5f, false}, 3.5f},
		{"round a corner with a loop a tenth too fast", {1.1f, 0.f, 60.f, 1.5f, false}, 5.f},
	};
	for (const auto& Each : Cases)
	{
		const FSeen Before = Walk(Each.How, false);
		const FSeen After = Walk(Each.How, true);
		std::printf("     %s: %.1f cm a step left alone (%.0f %% over 10), %.1f held (%.0f %% over 10); up to %.1f cm off the loop, brought there at %.0f cm/s\n", Each.Name,
			static_cast<double>(Before.Slip), 100.0 * static_cast<double>(Before.Over), static_cast<double>(After.Slip), 100.0 * static_cast<double>(After.Over),
			static_cast<double>(After.Furthest), static_cast<double>(After.Fastest));
		Check(After.Slip <= Each.AtMost, "held it slips no more than it may (cm)", static_cast<double>(After.Slip));
		Check(After.Steps > 40 && std::abs(After.Steps - Before.Steps) <= 2, "every step is still seen", After.Steps);
		Check(std::fabs(After.Alone - Before.Slip) < 1.f, "what the loop alone would do is still known (cm)", static_cast<double>(After.Alone));
		Check(After.Furthest <= GTPFootHold::FHold::Most + 0.01f && After.Fastest < 330.f, "nothing jumps (cm/s)", static_cast<double>(After.Fastest));
	}
	{
		// He stops: the leg is the loop's again within half a second, for good.
		GTPFootHold::FHold Hold;
		GTPGait::FPlanted::FStep Step;
		float X = 0.f;
		for (int Frame = 0; Frame < 20; ++Frame)
		{
			X += 0.5f;
			Hold.Look(X + Hold.GetX(), 0.f, Hold.GetX(), 0.f, 2.f, 1.f, 0.f, 140.f, 1.f / 60.f, Step);
		}
		Check(Hold.IsHeld() && Hold.GetX() < -5.f, "a foot carried forward is held back (cm)", static_cast<double>(Hold.GetX()));
		int Frames = 0;
		for (; Frames < 200 && Hold.IsOff(); ++Frames)
		{
			Hold.Let(1.f / 60.f);
		}
		Check(Frames < 45 && !Hold.IsHeld(), "let go, it is back at the loop's (frames)", Frames);
	}
	{
		// The leg: a knee before him, the foot 12 cm to the side, then further than it is long.
		const GTPArms::FVec Hip{0.f, 10.f, 92.f}, Knee{6.f, 10.f, 50.f}, Ankle{-8.f, 10.f, 9.f}, Toes{1.f, 0.f, 0.f};
		const GTPArms::FVec To = Ankle + GTPArms::FVec{0.f, 12.f, 0.f};
		const GTPArms::FBent Bent = GTPFootHold::Leg(Hip, Knee, Ankle, To, Toes);
		Check(Long(Bent.Wrist - To) < 0.6f, "the ankle is where it is asked (cm off)", static_cast<double>(Long(Bent.Wrist - To)));
		Check(std::fabs(Long(Bent.Elbow - Hip) - Long(Knee - Hip)) < 0.05f && std::fabs(Long(Bent.Wrist - Bent.Elbow) - Long(Ankle - Knee)) < 0.05f, "thigh and shin keep their length (cm)",
			static_cast<double>(Long(Bent.Elbow - Hip)));
		Check(Bent.Elbow.A > 3.f && std::fabs(Bent.Elbow.R - 16.f) < 3.f, "the knee still points before him (cm)", static_cast<double>(Bent.Elbow.A));
		const GTPArms::FBent Same = GTPFootHold::Leg(Hip, Knee, Ankle, Ankle, Toes);
		Check(Long(Same.Elbow - Knee) < 0.1f && Long(Same.Wrist - Ankle) < 0.1f, "asked for nothing it does nothing (cm)", static_cast<double>(Long(Same.Elbow - Knee)));
		const GTPArms::FVec Straight{0.f, 10.f, 50.f}, Foot{0.f, 10.f, 9.f};
		const GTPArms::FBent Out = GTPFootHold::Leg(Hip, Straight, Foot, Foot + GTPArms::FVec{0.f, 16.f, 0.f}, Toes);
		Check(std::fabs(Out.Wrist.R - 26.f) < 1.f && Out.Wrist.U < 12.f && std::fabs(Out.Elbow.A) < 1.f, "a straight leg reaches aside and hardly leaves the ground (cm)", static_cast<double>(Out.Wrist.U));
	}
	{
		float Turned = 0.f, Fastest = 0.f;
		for (int Frame = 0; Frame < 60; ++Frame)
		{
			const float Next = GTPFootHold::TurnTowards(Turned, 140.f, 50.f, 1.f / 60.f);
			Fastest = std::max(Fastest, (Next - Turned) * 60.f);
			Turned = Next;
		}
		Check(std::fabs(Turned - 19.7f) < 0.5f && Fastest < 140.f, "moved aside he turns the way he goes (degrees)", static_cast<double>(Turned));
		Check(GTPFootHold::TurnTowards(0.f, 10.f, 150.f, 10.f) == 0.f && GTPFootHold::TurnTowards(0.f, 60.f, 400.f, 10.f) <= GTPFootHold::MostTurned, "who stands is not turned, and nobody too far",
			static_cast<double>(GTPFootHold::TurnTowards(0.f, 60.f, 400.f, 10.f)));
	}
	std::printf("%s\n", Failures == 0 ? "all good" : "FAILED");
	return Failures == 0 ? EXIT_SUCCESS : EXIT_FAILURE;
}
