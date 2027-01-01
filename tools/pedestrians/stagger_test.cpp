// Who takes a blow takes a few steps back (GTPStagger.h): he goes as far as asked and no further than the wall, a foot that
// is down stays where it is in the street, and both are under him at the end.
// g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/pedestrians/stagger_test.cpp

#include "GTPBodySpace.h"
#include "GTPStagger.h"

#include <cstdio>

using namespace GTPStagger;

static int Failures = 0;

static void Check(bool bOk, const char* What, double Value)
{
	std::printf("%s %s (%.3f)\n", bOk ? "ok  " : "FAIL", What, Value);
	Failures += bOk ? 0 : 1;
}

struct FSeen
{
	float Went = 0.f;
	float Took = 0.f;
	float Slip = 0.f;
	float FootOff = 0.f;
	float FootFast = 0.f;
	float DownMost = 0.f;
	float DownJump = 0.f;
	float End = 0.f;
	float Near = 1.e9f;
	int Steps = 0;
	int BothUp = 0;
};

/** One blow at so many pictures a second. Drift: something else moves him meanwhile (cm/s across). */
static FSeen Play(float Angle, const FPush& Push, float Rate, bool bLeft, float Drift = 0.f)
{
	FSeen Seen;
	FStagger One;
	const float Dt = 1.f / Rate;
	float X = 1000.f, Y = -2000.f;
	const float WX = std::cos(Angle), WY = std::sin(Angle);
	One.Begin(WX, WY, 1.f, 0.f, Push, X, Y, bLeft);
	float FX[2], FY[2], Was = 0.f;
	bool bWasUp[2] = {false, false};
	for (int Side = 0; Side < 2; ++Side)
	{
		// Where his loops have them: ten centimetres to each side.
		FX[Side] = X;
		FY[Side] = Y + (Side == 0 ? -10.f : 10.f);
	}
	for (int Frame = 0; static_cast<float>(Frame) * Dt < 1.5f; ++Frame)
	{
		const float Goes = One.Advance(Dt);
		X += WX * Goes - WY * (One.IsGoing() ? Drift * Dt : 0.f);
		Y += WY * Goes + WX * (One.IsGoing() ? Drift * Dt : 0.f);
		One.Look(X, Y, Dt);
		Seen.Took += One.IsGoing() ? Dt : 0.f;
		int Ups = 0;
		float PX[2], PY[2];
		for (int Side = 0; Side < 2; ++Side)
		{
			PX[Side] = X + One.OffX(Side);
			PY[Side] = Y + (Side == 0 ? -10.f : 10.f) + One.OffY(Side);
			const float Moved = std::hypot(PX[Side] - FX[Side], PY[Side] - FY[Side]);
			const bool bUp = One.Up(Side) > 0.f;
			Ups += bUp ? 1 : 0;
			Seen.Steps += bUp && !bWasUp[Side] ? 1 : 0;
			Seen.Slip += bUp || bWasUp[Side] ? 0.f : Moved;
			Seen.FootFast = std::max(Seen.FootFast, Moved / Dt);
			Seen.FootOff = std::max(Seen.FootOff, std::hypot(One.OffX(Side), One.OffY(Side)));
			bWasUp[Side] = bUp;
			FX[Side] = PX[Side];
			FY[Side] = PY[Side];
		}
		// Two shoes are ten centimetres wide and pass beside each other.
		Seen.Near = std::min(Seen.Near, std::hypot(PX[0] - PX[1], PY[0] - PY[1]));
		Seen.BothUp += Ups > 1 ? 1 : 0;
		Seen.DownMost = std::max(Seen.DownMost, One.Down());
		Seen.DownJump = std::max(Seen.DownJump, std::fabs(One.Down() - Was));
		Was = One.Down();
	}
	Seen.Went = std::hypot(X - 1000.f, Y + 2000.f);
	Seen.End = std::max(std::hypot(One.OffX(0), One.OffY(0)), std::hypot(One.OffX(1), One.OffY(1)));
	return Seen;
}

int main()
{
	float Shortest = 999.f, Longest = 0.f, Slowest = 0.f, Slip = 0.f, Off = 0.f, Down = 0.f, Jump = 0.f, End = 0.f, Fast = 0.f, Near = 999.f, Drifted = 0.f;
	int Fewest = 99, BothUp = 0;
	for (const bool bHeavy : {false, true})
	{
		for (const float Draw : {0.f, 0.5f, 1.f})
		{
			for (int Turn = 0; Turn < 16; ++Turn)
			{
				for (const float Rate : {30.f, 60.f, 120.f})
				{
					for (const bool bLeft : {false, true})
					{
						const FSeen Seen = Play(0.3927f * static_cast<float>(Turn), Blow(bHeavy, Draw), Rate, bLeft);
						Shortest = std::min(Shortest, Seen.Went);
						Longest = std::max(Longest, Seen.Went);
						Slowest = std::max(Slowest, Seen.Took);
						Slip = std::max(Slip, Seen.Slip);
						Off = std::max(Off, Seen.FootOff);
						Down = std::max(Down, Seen.DownMost);
						Jump = Rate > 50.f ? std::max(Jump, Seen.DownJump) : Jump;
						End = std::max(End, Seen.End);
						Fast = std::max(Fast, Seen.FootFast);
						Near = std::min(Near, Seen.Near);
						Fewest = std::min(Fewest, Seen.Steps);
						BothUp += Seen.BothUp;
						Drifted = std::max(Drifted, Play(0.3927f * static_cast<float>(Turn), Blow(bHeavy, Draw), Rate, bLeft, 25.f).Slip);
					}
				}
			}
		}
	}
	Check(Shortest >= 30.f && Longest <= 70.5f, "a blow puts him back by up to (cm)", Longest);
	Check(Shortest >= 30.f, "...and at least (cm)", Shortest);
	Check(Slowest <= 0.82f, "...within (s)", Slowest);
	Check(Fewest >= 2, "...in so many steps at least", Fewest);
	Check(BothUp == 0, "...never with both feet in the air (pictures)", BothUp);
	Check(Slip < 5.f, "a foot that is down slips, all in all (cm)", Slip);
	Check(Drifted < 5.f, "...as much when something else pushes him too (cm)", Drifted);
	Check(Off <= FStagger::Reach + 0.01f, "a foot goes from under him by (cm)", Off);
	Check(Down < 12.f, "his hips go down by (cm)", Down);
	Check(Jump < 2.f, "...without a jump (cm in a frame)", Jump);
	Check(Fast < 520.f, "a foot goes at most at (cm/s)", Fast);
	Check(End < 0.1f, "both are under him at the end (cm)", End);
	Check(Near > 7.f, "one foot is never in the other (cm)", Near);

	Check(Room(60.f, 300.f) > 59.9f, "nothing behind him: all the way (cm)", Room(60.f, 300.f));
	Check(std::fabs(Room(60.f, 76.f) - 40.f) < 0.01f, "a wall at 76 cm: he stops before it (cm)", Room(60.f, 76.f));
	Check(Room(60.f, 45.f) <= 0.f, "his back to the wall: he stays (cm)", Room(60.f, 45.f));
	FStagger None;
	None.Begin(1.f, 0.f, 1.f, 0.f, FPush{0.f, 0.7f}, 0.f, 0.f, true);
	Check(!None.IsOn() && !None.Stays() && None.Down() <= 0.f, "no step is no step", 0.0);

	// Among the others: he stays where he was pushed until he has got over it, then goes back to his place at a walk.
	{
		GTPBodySpace::FSettings Rules;
		Rules.bInTime = true;
		std::vector<GTPBodySpace::FBody> People(1);
		People[0].bFresh = false;
		FStagger One;
		One.Begin(0.f, 1.f, 0.f, -1.f, Blow(false, 1.f), 0.f, 0.f, true);
		float After = 0.f, Back = 0.f;
		for (int Frame = 0; Frame < 300; ++Frame)
		{
			const float Goes = One.Advance(1.f / 60.f);
			People[0].PushX += One.GetWayX() * Goes;
			People[0].PushY += One.GetWayY() * Goes;
			People[0].bStaggers = One.Stays();
			GTPBodySpace::Step(People, GTPBodySpace::FPlayer(), 1.f / 60.f, Rules);
			After = Frame == 110 ? People[0].PushY : After;
			Back = People[0].PushY;
		}
		Check(After > 47.f, "a second later he is still where he was pushed (cm)", After);
		Check(Back < 1.f, "...and back in his place in the end (cm)", Back);
	}
	std::printf(Failures ? "%d FAILED\n" : "all good\n", Failures);
	return Failures ? 1 : 0;
}
