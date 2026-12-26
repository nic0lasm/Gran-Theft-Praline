// Distant passers-by walk without sliding nor jumping (GTPFarPeople.h).
//
//   g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/pedestrians/far_people_test.cpp -o far_people_test
//
// A crowd is played for ten minutes at 60 images a second with changing speeds, as the material would show it.

#include "GTPFarPeople.h"
#include "GTPPersonColours.h"

#include <algorithm>
#include <cstdint>
#include <cstdio>
#include <vector>
#include <cstdlib>

using namespace GTPFarPeople;

static int Failures = 0;

static void Check(bool bOk, const char* What)
{
	std::printf("%s  %s\n", bOk ? "ok  " : "FAIL", What);
	Failures += bOk ? 0 : 1;
}

// What of the crowd is sent again to the renderer: 270 people within 160 m, a minute at 60 images a second, the camera turning.
static void TestSending()
{
	const FSending S;
	FSending All;
	All.bOnlyWhatShows = false;
	FEye Eye;
	Eye.HalfAngle = 40.f;
	Eye.PixelsAtMetre = 1920.f * 0.5f / std::tan(40.f * 3.14159265f / 180.f) / 100.f;
	struct FPerson
	{
		FDrawn Now;
		FDrawn Sent;
		float Speed = 0.f;
	};
	std::vector<FPerson> People(270);
	for (size_t Index = 0; Index < People.size(); ++Index)
	{
		FPerson& P = People[Index];
		const float Away = 1500.f + 14500.f * FirstPhase(static_cast<int>(Index) * 3 + 1);
		const float Way = 6.2831853f * FirstPhase(static_cast<int>(Index) * 5 + 2);
		P.Now.X = Away * std::cos(Way);
		P.Now.Y = Away * std::sin(Way);
		P.Now.Yaw = 360.f * FirstPhase(static_cast<int>(Index) * 7 + 3) - 180.f;
		// One in five stands, forty are full characters near the player: put away.
		P.Speed = Index % 5 == 0 ? 0.f : 137.f;
		P.Now.bThere = Index >= 40;
		P.Now.bEver = true;
	}
	long long Sent = 0, Asked = 0, Sentall = 0;
	float WorstSeen = 0.f, WorstUnseen = 0.f, WorstJustSeen = 0.f;
	bool bAway = true;
	const int Frames = 3600;
	for (int Frame = 0; Frame < Frames; ++Frame)
	{
		// He looks round him, up to 240 degrees a second.
		const float Look = 2.f * std::sin(static_cast<float>(Frame) / 60.f * 2.09f);
		Eye.LookX = std::cos(Look);
		Eye.LookY = std::sin(Look);
		for (FPerson& P : People)
		{
			const float Yaw = P.Now.Yaw * 3.14159265f / 180.f;
			P.Now.X += P.Speed / 60.f * std::cos(Yaw);
			P.Now.Y += P.Speed / 60.f * std::sin(Yaw);
			// What is on the screen before this image's sending, for who has just come into the picture.
			++Asked;
			Sentall += MustSend(All, Eye, P.Sent, P.Now) ? 1 : 0;
			if (MustSend(S, Eye, P.Sent, P.Now))
			{
				P.Sent = P.Now;
				++Sent;
			}
			bAway = bAway && P.Sent.bThere == P.Now.bThere;
			if (!P.Now.bThere)
			{
				continue;
			}
			const float Off = std::hypot(P.Now.X - P.Sent.X, P.Now.Y - P.Sent.Y);
			const float X = P.Now.X - Eye.X, Y = P.Now.Y - Eye.Y;
			const float Away = std::hypot(X, Y);
			const bool bInPicture = X * Eye.LookX + Y * Eye.LookY > Away * std::cos(Eye.HalfAngle * 3.14159265f / 180.f);
			float& Worst = bInPicture ? WorstSeen : WorstUnseen;
			Worst = std::max(Worst, bInPicture ? Off * Eye.PixelsAtMetre * 100.f / Away : Off);
			if (bInPicture)
			{
				WorstJustSeen = std::max(WorstJustSeen, Off);
			}
		}
	}
	std::printf("far people sent a frame: %.0f of %.0f, %.0f before; off by %.2f pixel at most in the picture (%.1f cm), %.0f cm out of it\n",
		static_cast<double>(Sent) / Frames, static_cast<double>(Asked) / Frames, static_cast<double>(Sentall) / Frames, static_cast<double>(WorstSeen), static_cast<double>(WorstJustSeen), static_cast<double>(WorstUnseen));
	Check(Sentall == Asked, "everybody is sent at each frame when asked, as before");
	Check(Sent * 2 < Asked, "less than half of them are sent");
	Check(WorstSeen <= S.Pixels + 1e-3f, "in the picture nobody is off by more than a third of a pixel, the head turning or not");
	Check(WorstUnseen <= S.UnseenOff + 1e-3f, "nobody is left behind out of the picture");
	Check(bAway, "who becomes a full character, or no longer is one, is sent at once");
	FDrawn Away, Here;
	Here.bThere = Here.bEver = true;
	Here.X = 6000.f;
	Check(MustSend(S, Eye, Away, Away), "somebody never sent is sent, even put away");
	Away.bEver = true;
	Check(!MustSend(S, Eye, Away, Away), "somebody put away is not sent again");
	Check(MustSend(S, Eye, Away, Here) && MustSend(S, Eye, Here, Away), "he is when he comes back, and when he goes");
	Eye.LookX = 1.f;
	Eye.LookY = 0.f;
	FDrawn Turned = Here;
	Check(!MustSend(S, Eye, Here, Turned), "somebody who stands still is not sent again");
	Turned.Yaw = 20.f;
	Check(MustSend(S, Eye, Here, Turned), "he is when he turns round where he stands");
	Here.Yaw = 179.99f;
	Turned.Yaw = -179.99f;
	Check(!MustSend(S, Eye, Here, Turned), "half a turn one way or the other is the same");
}

int main()
{
	TestSending();
	const FClip Idle{0.f, 320.f};
	const FClip Walk{320.f, 110.f};
	const float FrameRate = 30.f;
	const float ClipSpeed = 112.f;

	static_assert(sizeof(FPlayback) == CustomFloats * sizeof(float), "the material reads five floats");
	{
		const float Values[CustomFloats] = {1.f, 2.f, 3.f, 4.f, 5.f};
		FPlayback P;
		P.FirstFrame = Values[0];
		P.Frames = Values[1];
		P.Rate = Values[2];
		P.Looping = Values[3];
		P.StartTime = Values[4];
		const float* Raw = &P.FirstFrame;
		Check(Raw[0] == 1.f && Raw[1] == 2.f && Raw[2] == 3.f && Raw[3] == 4.f && Raw[4] == 5.f, "the five numbers are in the order of the material");
	}
	Check(std::fabs(WalkRate(ClipSpeed, ClipSpeed, 1.f) - 1.f) < 1e-5f, "at the speed of the clip it is played as it is");
	Check(WalkRate(140.f, ClipSpeed, 1.06f) < WalkRate(140.f, ClipSpeed, 0.94f), "a tall person makes fewer steps");
	Check(WalkRate(700.f, ClipSpeed, 1.f) <= FastestRate && WalkRate(10.f, ClipSpeed, 1.f) >= SlowestRate, "legs neither race nor freeze");
	Check(WalkRate(100.f, 0.f, 1.f) == 1.f, "no speed known for the clip: played as it is");
	{
		// A change of speed keeps the foot where it is: the phase does not jump.
		const double Now = 1234.5;
		const FPlayback Slow = Play(Walk, 1.f, 0.37f, Now - 7.3, FrameRate);
		const float Before = PhaseAt(Slow, Now, FrameRate);
		const FPlayback Fast = Play(Walk, 1.6f, Before, Now, FrameRate);
		Check(std::fabs(PhaseAt(Fast, Now, FrameRate) - Before) < 0.002f, "a change of speed does not make him skip a step");
	}
	{
		bool bApart = true;
		for (int Person = 1; Person < 300; ++Person)
		{
			const float D = std::fabs(FirstPhase(Person) - FirstPhase(Person - 1));
			bApart = bApart && std::fmin(D, 1.f - D) > 0.2f && FirstPhase(Person) >= 0.f && FirstPhase(Person) < 1.f;
		}
		Check(bApart, "two people who follow each other never walk in step");
	}

	// Ten minutes of 300 people.
	int Writes = 0, OutOfClip = 0, Jumps = 0;
	double WorstSlide = 0.0;
	const double Dt = 1.0 / 60.0;
	for (int Person = 0; Person < 300; ++Person)
	{
		FPlayback Shown;
		bool bShown = false;
		float LastFrame = 0.f;
		double Start = 0.0;
		for (int Image = 0; Image < 36000; ++Image)
		{
			const double Now = 5.0 + Image * Dt;
			// Walks for 40 s, stands 6 s, and his speed drifts a little all the time.
			const double Beat = std::fmod(Now + Person * 3.7, 46.0);
			const bool bStands = Beat > 40.0;
			const float Speed = bStands ? 0.f : 130.f + 25.f * static_cast<float>(std::sin(Now * 0.2 + Person));
			const FClip& Clip = Speed < StandingSpeed ? Idle : Walk;
			const float Rate = Speed < StandingSpeed ? 1.f : WalkRate(Speed, ClipSpeed, 1.f);
			const bool bNewClip = !bShown || std::fabs(Shown.FirstFrame - Clip.FirstFrame) > 0.5f;
			if (!bShown || MustChange(Shown, Clip, Rate))
			{
				Shown = Play(Clip, Rate, bShown ? PhaseAt(Shown, Now, FrameRate) : FirstPhase(Person), Now, FrameRate);
				bShown = true;
				++Writes;
				Start = Now;
			}
			const float Frame = FrameAt(Shown, Now, FrameRate);
			OutOfClip += Frame < Clip.FirstFrame - 0.01f || Frame > Clip.FirstFrame + Clip.Frames + 0.01f ? 1 : 0;
			if (!bNewClip && Now > Start)
			{
				float Step = Frame - LastFrame;
				Step += Step < -Clip.Frames * 0.5f ? Clip.Frames : 0.f;
				Jumps += Step < 0.f || Step > 2.5f ? 1 : 0;
			}
			if (Speed >= StandingSpeed)
			{
				WorstSlide = std::fmax(WorstSlide, std::fabs(static_cast<double>(Shown.Rate * ClipSpeed - Speed)) / static_cast<double>(Speed));
			}
			LastFrame = Frame;
		}
	}
	const double WritesPerImage = Writes / 36000.0;
	std::printf("300 people, 10 min: %.1f people written per image, feet off by %.0f %% of the speed at worst\n", WritesPerImage, WorstSlide * 100.0);
	Check(OutOfClip == 0, "a walk never shows a frame of somebody standing");
	Check(Jumps == 0, "no pose jumps while he keeps walking");
	Check(WorstSlide < 0.10, "his feet follow his speed within 10 %");
	Check(WritesPerImage < 3.0, "fewer than one person in a hundred is written per image");
	{
		using namespace GTPPersonColours;
		const FColour Red = FromHsv(1.f, 1.f, 0.5f);
		const FColour Blue = FromHsv(2.f / 3.f, 0.5f, 0.2f);
		Check(std::fabs(Red.R - 0.5f) < 1e-4f && Red.G < 1e-4f && Red.B < 1e-4f && std::fabs(Blue.B - 0.2f) < 1e-4f && std::fabs(Blue.R - 0.1f) < 1e-3f,
			"a hue gives its colour, and the hues go round");
		int Alike = 0;
		float Lightest = 0.f, Darkest = 1.f;
		for (int I = 0; I < 200; ++I)
		{
			const float Look = (static_cast<float>(I) + 0.5f) / 200.f;
			const FColour A = Top(Look, RangeOf(I % 2 == 0));
			const float Next = std::fmod(Look + 0.31f, 1.f);
			const FColour B = Top(Next, RangeOf(I % 2 == 0));
			Alike += std::fabs(A.R - B.R) + std::fabs(A.G - B.G) + std::fabs(A.B - B.B) < 0.03f ? 1 : 0;
			Lightest = std::fmax(Lightest, std::fmax(A.R, std::fmax(A.G, A.B)));
			Darkest = std::fmin(Darkest, std::fmin(A.R, std::fmin(A.G, A.B)));
		}
		Check(Alike == 0, "two people drawn one after the other do not wear the same");
		Check(Lightest < 0.5f && Darkest > 0.015f, "neither white nor black");
		int Bright = 0;
		for (int I = 0; I < 100; ++I)
		{
			const FColour A = Top((static_cast<float>(I) + 0.5f) / 100.f, RangeOf(I % 2 == 0));
			Bright += 0.2126f * A.R + 0.7152f * A.G + 0.0722f * A.B > 0.18f ? 1 : 0;
		}
		Check(Bright > 45 && Bright < 75, "half of the tops at least are lighter than a mid grey, not all");
		const FColour Best = Top(0.9f, RangeOf(false));
		const FColour Under = Bottom(0.9f, RangeOf(false));
		Check(Best.R > Best.B && Under.B > Under.R, "the lightest men wear beige over blue, not green over mauve");
		// A street of 600: who is kept, and what is worn in it.
		for (int Woman = 0; Woman < 2; ++Woman)
		{
			const FRange Range = RangeOf(Woman == 1);
			std::uint32_t State = 12345u + static_cast<std::uint32_t>(Woman);
			const auto Draw = [&State]()
			{
				State = State * 196314165u + 907633515u;
				return static_cast<float>(State >> 8) / 16777216.f;
			};
			const FKeeper Keeper(Range);
			const FRange Old = RangeOf(Woman == 1, true, false);
			int Pinks = 0, PinksBefore = 0, Limes = 0, Passed = 0, Kinds[3] = {0, 0, 0}, KindsBefore[3] = {0, 0, 0};
			constexpr int Street = 20000;
			for (int I = 0; I < Street; ++I)
			{
				const auto IsPink = [](float Look, const FRange& Of)
				{
					const FColour A = Top(Look, Of);
					return A.R > A.G * 1.08f && A.B > A.G * 1.04f && A.R + A.G + A.B > 0.45f;
				};
				const float Any = Draw();
				PinksBefore += IsPink(Any, Old) ? 1 : 0;
				++KindsBefore[SkinTile(Any)];
				float Look = Draw();
				for (int Try = 0; Try < 12 && Draw() >= Keeper.KeptOf(Look); ++Try)
				{
					Look = Draw();
					++Passed;
				}
				Pinks += IsPink(Look, Range) ? 1 : 0;
				const FColour Worn = Top(Look, Range);
				Limes += Worn.G > Worn.R * 1.02f && Worn.G > Worn.B * 1.04f && Worn.R + Worn.G + Worn.B > 0.6f ? 1 : 0;
				++Kinds[SkinTile(Look)];
			}
			std::printf("%s: in pink or lilac %.1f %% before, %.1f %% now; %.2f numbers passed over for each; skins %.0f %% fair, %.0f %% between, %.0f %% dark\n",
				Woman ? "women" : "men", 100.0 * PinksBefore / Street, 100.0 * Pinks / Street, static_cast<double>(Passed) / Street, 100.0 * Kinds[1] / Street, 100.0 * Kinds[2] / Street, 100.0 * Kinds[0] / Street);
			Check(PinksBefore > Street / 5 && Pinks < Street / 8, "few people in pink or lilac");
			Check(Limes < Street / 50, "hardly anybody in lime");
			Check(Passed < Street, "not too many instances for nothing");
			int Widest = 0;
			for (int Tile = 0; Tile < 3; ++Tile)
			{
				Widest = std::max(Widest, std::abs(Kinds[Tile] - KindsBefore[Tile]));
			}
			Check(Widest * 50 < Street, "as many of each skin as before, within two in a hundred");
		}
		// The four wardrobes: a street of 300 dressed as the game does, against one wardrobe for all.
		{
			std::uint32_t State = 777u;
			const auto Draw = [&State]()
			{
				State = State * 196314165u + 907633515u;
				return static_cast<float>(State >> 8) / 16777216.f;
			};
			// How far the next ones who pass are from him, as the eye has it (the square root is near enough).
			const auto Apart = [](const FColour& A, const FColour& B)
			{
				return std::fabs(std::sqrt(A.R) - std::sqrt(B.R)) + std::fabs(std::sqrt(A.G) - std::sqrt(B.G)) + std::fabs(std::sqrt(A.B) - std::sqrt(B.B));
			};
			int Alike[2] = {0, 0}, Pale = 0, Dark = 0, Mints = 0, Passed = 0, Kinds[3] = {0, 0, 0}, Who[NumWardrobes] = {0, 0, 0, 0};
			constexpr int Street = 20000;
			for (int Ways = 0; Ways < 2; ++Ways)
			{
				std::vector<FColour> Last;
				for (int I = 0; I < Street; ++I)
				{
					const int Wardrobe = Ways == 1 ? WardrobeOf(std::fmod(0.17f + 0.7548777f * static_cast<float>(I % 300), 1.f)) : static_cast<int>(Usual);
					const FRange Range = InWardrobe(RangeOf(I % 2 == 0), Wardrobe);
					const FKeeper Keeper(Range, 60);
					float Look = Draw();
					for (int Try = 0; Try < 12 && Draw() >= Keeper.KeptOf(Look); ++Try)
					{
						Look = Draw();
						Passed += Ways;
					}
					const FColour Worn = Top(Look, Range);
					for (const FColour& Other : Last)
					{
						Alike[Ways] += Apart(Worn, Other) < 0.12f ? 1 : 0;
					}
					Last.push_back(Worn);
					if (Last.size() > 13)
					{
						Last.erase(Last.begin());
					}
					if (Ways == 1)
					{
						const float Light = 0.2126f * Worn.R + 0.7152f * Worn.G + 0.0722f * Worn.B;
						Pale += Light > 0.28f ? 1 : 0;
						Dark += Light < 0.05f ? 1 : 0;
						Mints += Worn.G > 0.25f && Worn.G > Worn.R * 1.1f && Worn.G > Worn.B * 1.04f ? 1 : 0;
						++Kinds[SkinTile(Look)];
						++Who[Wardrobe];
					}
				}
			}
			std::printf("four wardrobes (%d, %d, %d, %d %%): tops alike among 14 who pass %.1f %% before, %.1f %% now; pale %.0f %%, dark %.0f %%, mint %.1f %%; %.2f passed over for each; skins %.0f, %.0f, %.0f %%\n",
				100 * Who[0] / Street, 100 * Who[1] / Street, 100 * Who[2] / Street, 100 * Who[3] / Street, 100.0 * Alike[0] / Street / 13.0, 100.0 * Alike[1] / Street / 13.0,
				100.0 * Pale / Street, 100.0 * Dark / Street, 100.0 * Mints / Street, static_cast<double>(Passed) / Street, 100.0 * Kinds[1] / Street, 100.0 * Kinds[2] / Street, 100.0 * Kinds[0] / Street);
			Check(Alike[1] * 10 < Alike[0] * 8, "fewer people dressed alike with four wardrobes");
			Check(Pale > Street / 7 && Dark > Street / 7, "some in pale clothes, some in dark ones");
			Check(Mints < Street / 25, "few in mint green");
			Check(Passed < 3 * Street / 2, "not too many instances for nothing, with four wardrobes too");
			Check(std::abs(Kinds[1] - Street * 45 / 100) < Street / 40 && std::abs(Kinds[0] - Street / 4) < Street / 40, "as many of each skin, with four wardrobes too");
		}
		const FColour Lighter = Beside({0.2f, 0.2f, 0.2f}, {0.1f, 0.1f, 0.1f}, {0.05f, 0.02f, 0.02f});
		Check(std::fabs(Lighter.R - 0.1f) < 1e-4f && std::fabs(Lighter.G - 0.04f) < 1e-4f, "the stripes stay as light beside the cloth as they were");
		Check(Melanin(0.f) < 0.5f && Melanin(1.f) > 0.99f && SkinTile(0.1f) == 1 && SkinTile(0.9f) == 0, "fair with brown hair, dark with black hair");
	}
	std::printf("%d failures\n", Failures);
	return Failures == 0 ? 0 : 1;
}
