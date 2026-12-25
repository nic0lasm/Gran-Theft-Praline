// A body gives way to a blow and comes back (GTPFlinch.h).
// g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/pedestrians/flinch_test.cpp

#include "GTPFlinch.h"

#include <cstdio>

using namespace GTPFlinch;

static int Failures = 0;

static void Check(bool bOk, const char* What, double Value)
{
	std::printf("%s %s (%.3f)\n", bOk ? "ok  " : "FAIL", What, Value);
	Failures += bOk ? 0 : 1;
}

int main()
{
	for (const float Rate : {60.f, 20.f})
	{
		// Hit in the face: pushed towards -X while he faces X.
		FFlinch F;
		Check(!F.IsOn(), "nothing before a blow", 0.0);
		F.Hit(-1.f, 0.f, 1.f, 0.f, 1.f, LightBlow());
		float Most = 0.f, MostHead = 0.f, MostTurn = 0.f, When = 0.f, WhenHead = 0.f, Beyond = 0.f, Late = 0.f, Aside = 0.f;
		for (float Now = 1.f / Rate; Now < 2.f; Now += 1.f / Rate)
		{
			F.Advance(1.f / Rate);
			float X, Y, HeadX, HeadY;
			F.GetBack(X, Y);
			F.GetHead(HeadX, HeadY);
			When = -X > Most ? Now : When;
			WhenHead = -HeadX > MostHead ? Now : WhenHead;
			Most = std::max(Most, -X);
			MostHead = std::max(MostHead, -HeadX);
			MostTurn = std::max(MostTurn, F.GetTurn());
			Beyond = std::max(Beyond, X);
			Aside = std::max(Aside, std::fabs(Y));
			Late = Now > 0.75f ? std::max(Late, std::max(std::fabs(X), std::fabs(HeadX))) : Late;
		}
		std::printf("     %.0f images a second: back %.1f degrees at %.2f s, head %.1f at %.2f s, shoulders %.1f, swings %.1f beyond\n", Rate, Most, When, MostHead, WhenHead, MostTurn, Beyond);
		Check(std::fabs(Most - LightBlow().Back) < 1.5f, "the back goes as far as asked", Most);
		Check(MostHead > 12.f && MostTurn > 9.f, "the head and the shoulders too", MostHead);
		Check(When <= 0.151f && WhenHead >= When, "at once, the head after the back", When);
		Check(Beyond > 0.5f && Beyond < 4.f, "a little swing the other way", Beyond);
		Check(Late < 1.f && Aside < 0.01f, "over in three quarters of a second, straight", Late);
		Check(!F.IsOn(), "and then nothing at all", 0.0);
	}
	{
		FFlinch F;
		float Most = 0.f;
		for (int Blow = 0; Blow < 6; ++Blow)
		{
			F.Hit(0.f, 1.f, 1.f, 0.f, 1.f, HeavyBlow());
			for (int Image = 0; Image < 6; ++Image)
			{
				F.Advance(1.f / 60.f);
				float X, Y;
				F.GetBack(X, Y);
				Most = std::max(Most, std::sqrt(X * X + Y * Y));
			}
		}
		Check(Most <= 28.01f, "six blows in a row do not fold him in two", Most);
	}
	{
		// Facing X, the way right is +Y. Met on the right shoulder from the front: it goes back, he turns to his right.
		const auto TurnOf = [](float X, float Y)
		{
			FFlinch F;
			F.Hit(X, Y, 1.f, 0.f, 0.f, Bump(true));
			F.Advance(0.08f);
			return F.GetTurn();
		};
		Check(TurnOf(-0.8f, -0.6f) > 5.f, "met on the right from the front, he turns to his right", TurnOf(-0.8f, -0.6f));
		Check(TurnOf(-0.8f, 0.6f) < -5.f, "on the left, to his left", TurnOf(-0.8f, 0.6f));
		Check(TurnOf(0.8f, -0.6f) < -5.f, "on the right from behind, to his left", TurnOf(0.8f, -0.6f));
	}
	std::printf("%d failures\n", Failures);
	return Failures == 0 ? 0 : 1;
}
