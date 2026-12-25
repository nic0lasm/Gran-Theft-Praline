// The camera of the player who runs along a front (GTPCameraShoulder.h).
//   g++ -std=c++17 -O2 -Wall -Wextra -IGranTheftPraline/Source/GranTheftPraline/Public tools/character/camera_shoulder_test.cpp -o /tmp/camera_shoulder_test

#include "GTPCameraShoulder.h"

#include <cstdio>

namespace
{
int Failures = 0;

void Check(bool bGood, const char* What, double Value)
{
	std::printf("%s %s (%.3f)\n", bGood ? "ok  " : "FAIL", What, Value);
	Failures += bGood ? 0 : 1;
}

/** The front is on the right, Wall cm from the player's line, with pilasters 14 cm deep and 60 wide every 3 m. */
struct FFront
{
	float Wall = 50.f;
	float Relief = 14.f;
	float FaceAt(float X) const
	{
		const float In = X - 300.f * std::floor(X / 300.f);
		return Wall - (In < 60.f ? Relief : 0.f);
	}
	/** Share of the way a ball of 14 cm goes from (X, 0) to (ToX, ToY). */
	float Sweep(float X, float ToX, float ToY) const
	{
		const float Long = std::hypot(ToX - X, ToY);
		const int Steps = static_cast<int>(Long / 2.f);
		for (int Step = 0; Step <= Steps; ++Step)
		{
			const float Part = static_cast<float>(Step) / static_cast<float>(Steps);
			const float PX = X + (ToX - X) * Part;
			const float PY = ToY * Part;
			if (PY + 14.f > std::min({FaceAt(PX), FaceAt(PX - 13.f), FaceAt(PX + 13.f)}))
			{
				return Part;
			}
		}
		return 1.f;
	}
};

struct FSeen
{
	float Near = 0.f; // share of the time nearer than 120 cm
	int Flashes = 0;  // times he is hidden or shown again
	int Jumps = 0;    // more than 50 cm nearer or further in one image
	float Mean = 0.f;
	float Hidden = 0.f;
};

/** Turn: how far the view is turned off the front (degrees); it swings by 6 more, as a hand on the mouse does. */
FSeen Run(bool bNew, float Wall, float Turn, float Dt)
{
	FFront Front;
	Front.Wall = Wall;
	GTPCameraShoulder::FShoulder Shoulder;
	GTPCameraShoulder::FInHead Head;
	FSeen Seen;
	float X = 0.f, Fraction = 1.f, Was = 292.f;
	bool bHiddenBefore = false;
	int Frames = 0;
	for (float T = 0.f; T < 12.f; T += Dt, ++Frames)
	{
		X += 500.f * Dt;
		const float A = (Turn + 6.f * std::sin(1.7f * T)) / 57.29578f;
		// Forward (cos, -sin): turned from the front; right (sin, cos): to it.
		const auto Arm = [&](float Share)
		{
			const float Side = 38.f * Share;
			return Front.Sweep(X, X - 290.f * std::cos(A) + Side * std::sin(A), 290.f * std::sin(A) + Side * std::cos(A));
		};
		if (bNew)
		{
			GTPCameraShoulder::Step(Shoulder, Arm, Dt);
		}
		const float Free = Arm(Shoulder.Share);
		Fraction = Free < Fraction ? Free : Fraction + (Free - Fraction) * (1.f - std::exp(-4.f * Dt));
		const float Away = Fraction * std::hypot(290.f, 38.f * Shoulder.Share);
		const bool bHidden = bNew ? GTPCameraShoulder::StepInHead(Head, Away, 45.f, Dt) : Away < 45.f;
		Seen.Near += Away < 120.f ? 1.f : 0.f;
		Seen.Hidden += bHidden ? 1.f : 0.f;
		Seen.Mean += Away;
		Seen.Jumps += std::fabs(Away - Was) > 50.f ? 1 : 0;
		Seen.Flashes += bHidden != bHiddenBefore ? 1 : 0;
		Was = Away;
		bHiddenBefore = bHidden;
	}
	Seen.Near /= static_cast<float>(Frames);
	Seen.Hidden /= static_cast<float>(Frames);
	Seen.Mean /= static_cast<float>(Frames);
	return Seen;
}
} // namespace

int main()
{
	FSeen Sum[2];
	int Runs = 0;
	for (const float Dt : {1.f / 30.f, 1.f / 60.f, 1.f / 120.f})
	{
		for (float Wall = 49.f; Wall <= 85.f; Wall += 6.f)
		{
			for (const float Turn : {-10.f, 0.f, 8.f, 16.f, 24.f})
			{
				++Runs;
				for (const bool bNew : {false, true})
				{
					const FSeen Seen = Run(bNew, Wall, Turn, Dt);
					FSeen& To = Sum[bNew ? 1 : 0];
					To.Near += Seen.Near;
					To.Hidden += Seen.Hidden;
					To.Mean += Seen.Mean;
					To.Flashes += Seen.Flashes;
					To.Jumps += Seen.Jumps;
				}
			}
		}
	}
	for (int Which = 0; Which < 2; ++Which)
	{
		const float N = static_cast<float>(Runs);
		std::printf("     along a front, %s: %.0f cm from him on average, nearer than 120 cm %.0f %% of the time, hidden %.0f %%, in 12 s %.1f flashes and %.1f jumps\n",
			Which ? "now" : "as before", Sum[Which].Mean / N, 100.f * Sum[Which].Near / N, 100.f * Sum[Which].Hidden / N, static_cast<float>(Sum[Which].Flashes) / N, static_cast<float>(Sum[Which].Jumps) / N);
	}
	Check(Sum[1].Near < 0.35f * Sum[0].Near && Sum[1].Mean > 1.4f * Sum[0].Mean, "the camera keeps its distance along a front", Sum[1].Near / Sum[0].Near);
	Check(Sum[1].Flashes * 5 <= Sum[0].Flashes, "...and he does not flash", Sum[1].Flashes);

	// In the open it stays over his own shoulder, and comes back to it once past the wall.
	GTPCameraShoulder::FShoulder At;
	int Asked = 0;
	const auto Open = [&Asked](float) { ++Asked; return 1.f; };
	for (int Frame = 0; Frame < 600; ++Frame)
	{
		GTPCameraShoulder::Step(At, Open, 1.f / 60.f);
	}
	Check(At.Share == 1.f && Asked == 600, "in the open: his own shoulder, one look a frame", Asked);
	const auto RightTaken = [](float Share) { return Share > 0.25f ? 0.1f : 1.f; };
	for (int Frame = 0; Frame < 30; ++Frame)
	{
		GTPCameraShoulder::Step(At, RightTaken, 1.f / 60.f);
	}
	Check(std::fabs(At.Share) < 0.05f, "a wall on his right: behind his head within half a second", At.Share);
	for (int Frame = 0; Frame < 240; ++Frame)
	{
		GTPCameraShoulder::Step(At, Open, 1.f / 60.f);
	}
	Check(At.Share > 0.95f, "past it, back over his shoulder", At.Share);
	const auto Nowhere = [](float) { return 0.1f; };
	GTPCameraShoulder::Step(At, Nowhere, 1.f / 60.f);
	Check(At.Wanted == GTPCameraShoulder::Home, "his back to a wall: no place is better, it does not move", At.Wanted);
	std::printf(Failures == 0 ? "camera_shoulder_test: all good\n" : "camera_shoulder_test: %d FAILED\n", Failures);
	return Failures == 0 ? 0 : 1;
}
