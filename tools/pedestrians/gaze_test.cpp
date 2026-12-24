// Passers-by look at the player who runs up to them (GTPGaze.h).
// g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/pedestrians/gaze_test.cpp

#include "GTPGaze.h"

#include <cstdio>
#include <random>

using namespace GTPGaze;

static int Failures = 0;

static void Check(bool bOk, const char* What, double Value)
{
	std::printf("%s %s (%.2f)\n", bOk ? "ok  " : "FAIL", What, Value);
	Failures += bOk ? 0 : 1;
}

int main()
{
	const FSettings S;
	for (const float Fps : {30.f, 60.f, 120.f})
	{
		const float Dt = 1.f / Fps;
		std::mt19937 Random(5);
		std::uniform_real_distribution<float> Draw(0.f, 1.f);
		{
			// He walks north; the player comes at him at a run, passes a metre to his right and goes on.
			FGaze G;
			float Best = 180.f, Fastest = 0.f, After = 0.f;
			for (float T = 0.f; T < 8.f; T += Dt)
			{
				const float Y = 900.f - 440.f * T;
				FSeen Seen;
				Seen.bPlayer = true;
				Seen.Away = std::hypot(100.f, Y);
				Seen.Side = std::atan2(100.f, Y) * 57.2958f;
				Seen.Speed = 300.f;
				const float Was = G.Yaw;
				Step(G, Seen, true, false, Draw(Random), Dt, S);
				Fastest = std::max(Fastest, std::fabs(G.Yaw - Was) * Fps);
				Best = Seen.Away < 200.f && Y > 0.f ? std::min(Best, std::fabs(Seen.Side - G.Yaw)) : Best;
				After = T > 6.f ? std::max(After, std::fabs(G.Yaw)) : After;
			}
			Check(Best < 15.f, "looks at the player who runs by (degrees off)", Best);
			Check(Fastest <= S.Fastest + 1.f, "without a jerk (degrees a second)", Fastest);
			Check(After < S.AsideWalking + 1.f, "then looks where he goes", After);
		}
		{
			// The player stands before somebody who stands, for a minute.
			FGaze G;
			float Looked = 0.f;
			for (float T = 0.f; T < 60.f; T += Dt)
			{
				FSeen Seen;
				Seen.bPlayer = true;
				Seen.Away = 150.f;
				Seen.Side = 60.f;
				Step(G, Seen, false, false, Draw(Random), Dt, S);
				Looked += G.bLooks ? Dt : 0.f;
			}
			Check(Looked > 15.f && Looked < 45.f, "looks at who stands before him, not all the time (seconds of 60)", Looked);
		}
		{
			// Alone he looks to both sides, and never like an owl; hands up he looks ahead.
			FGaze G;
			float Left = 0.f, Right = 0.f;
			for (float T = 0.f; T < 120.f; T += Dt)
			{
				Step(G, FSeen(), false, false, Draw(Random), Dt, S);
				Left = std::min(Left, G.Yaw);
				Right = std::max(Right, G.Yaw);
			}
			Check(Left < -15.f && Left > -50.f && Right > 15.f && Right < 50.f, "alone he looks round him", Right - Left);
			for (float T = 0.f; T < 2.f; T += Dt)
			{
				Step(G, FSeen(), false, true, Draw(Random), Dt, S);
			}
			Check(std::fabs(G.Yaw) < 1.f, "straight ahead when he has something else to think about", G.Yaw);
		}
	}
	std::printf(Failures ? "%d FAILED\n" : "gaze: all good\n", Failures);
	return Failures ? 1 : 0;
}
