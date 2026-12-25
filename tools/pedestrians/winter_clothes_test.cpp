// What people wear in December (GTPWinterClothes.h), checked without the engine:
//   g++ -std=c++17 -I GranTheftPraline/Source/GranTheftPraline/Public tools/pedestrians/winter_clothes_test.cpp -o /tmp/winter_clothes && /tmp/winter_clothes
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>

#include "GTPFarPeople.h"
#include "GTPWinterClothes.h"

namespace
{
int Failures = 0;

void Check(bool bOk, const char* What)
{
	std::printf("%s %s\n", bOk ? "ok  " : "FAIL", What);
	Failures += bOk ? 0 : 1;
}

float Light(const GTPPersonColours::FColour& C)
{
	return 0.2126f * C.R + 0.7152f * C.G + 0.0722f * C.B;
}

bool Alike(const GTPPersonColours::FColour& A, const GTPPersonColours::FColour& B)
{
	return std::fabs(std::sqrt(A.R) - std::sqrt(B.R)) + std::fabs(std::sqrt(A.G) - std::sqrt(B.G)) + std::fabs(std::sqrt(A.B) - std::sqrt(B.B)) < 0.12f;
}
} // namespace

int main()
{
	using namespace GTPWinterClothes;
	Check(TopAt == GTPFarPeople::CustomFloats && BottomAt == TopAt + 3 && CustomFloats == BottomAt + 3, "the two colours come right after what he does");
	for (const bool bWoman : {false, true})
	{
		int Sum = 0, Below = 0;
		for (const FCloth& Each : Tops)
		{
			Sum += bWoman ? Each.Women : Each.Men;
		}
		for (const FCloth& Each : Bottoms)
		{
			Below += bWoman ? Each.Women : Each.Men;
		}
		Check(Sum == 1000 && Below == 1000, "the shares are in a thousand");
		constexpr int People = 20000;
		int Kinds[3] = {0, 0, 0}, Pinks = 0, Worst = 0, Earths = 0, BothBlack = 0, Changed = 0, LikeOther = 0, Pairs = 0;
		int Seen[NumTops] = {};
		for (int Who = 0; Who < People; ++Who)
		{
			const FOutfit Worn = OutfitOf(static_cast<std::uint32_t>(Who), bWoman);
			const FOutfit Again = OutfitOf(static_cast<std::uint32_t>(Who), bWoman);
			Changed += Worn.Top.R != Again.Top.R || Worn.Bottom.B != Again.Bottom.B ? 1 : 0;
			++Kinds[static_cast<int>(Tops[Worn.TopIs].Kind)];
			++Seen[Worn.TopIs];
			// Lilac, pink and mint, what one saw first on the films of 25 December.
			Pinks += Light(Worn.Top) > 0.1f && (Worn.Top.B > Worn.Top.G * 1.15f && Worn.Top.R > Worn.Top.G * 1.15f) ? 1 : 0;
			Pinks += Worn.Top.G > 0.25f && Worn.Top.G > Worn.Top.R * 1.1f ? 1 : 0;
			Worst += Worn.Top.R > 0.6f || Worn.Top.R < 0.005f || Worn.Bottom.G < 0.005f ? 1 : 0;
			Earths += Tops[Worn.TopIs].bEarth && Bottoms[Worn.BottomIs].bEarth ? 1 : 0;
			BothBlack += Worn.TopIs == 0 && Worn.BottomIs == 2 ? 1 : 0;
			for (int Other = std::max(0, Who - 13); Other < Who; ++Other)
			{
				LikeOther += Alike(Worn.Top, OutfitOf(static_cast<std::uint32_t>(Other), bWoman).Top) ? 1 : 0;
				++Pairs;
			}
		}
		std::printf("%s: tops %.1f %% dark, %.1f %% neutral, %.1f %% vivid; all in black %.1f %%; two tops alike %.1f %%\n", bWoman ? "women" : "men",
			100.0 * Kinds[0] / People, 100.0 * Kinds[1] / People, 100.0 * Kinds[2] / People, 100.0 * BothBlack / People, 100.0 * LikeOther / Pairs);
		Check(Changed == 0, "the same person always wears the same");
		Check(Kinds[0] > People / 2 && Kinds[0] < People * 7 / 10, "most are in dark clothes, not all");
		Check(Kinds[2] > People / 30 && Kinds[2] < People / 12, "a few vivid ones, under one in twelve");
		Check(Pinks == 0, "no lilac, no pink, no mint");
		Check(Worst == 0, "nothing blacker than cloth, nothing that glows");
		Check(Earths == 0, "no khaki over brown");
		Check(BothBlack < People * 15 / 100, "not everybody all in black");
		bool bShares = true;
		for (int I = 0; I < NumTops; ++I)
		{
			bShares = bShares && std::abs(Seen[I] - People / 1000 * (bWoman ? Tops[I].Women : Tops[I].Men)) < People / 100;
		}
		Check(bShares, "as many of each as the list says, within one in a hundred");
	}
	// The hero sees about fourteen people at a time.
	int Without = 0;
	for (int Street = 0; Street < 1000; ++Street)
	{
		int Vivid = 0;
		for (int I = 0; I < 14; ++I)
		{
			const std::uint32_t Who = static_cast<std::uint32_t>(Street * 14 + I);
			Vivid += Tops[OutfitOf(Who, I % 2 == 0).TopIs].Kind == EKind::Vivid ? 1 : 0;
		}
		Without += Vivid == 0 ? 1 : 0;
	}
	std::printf("streets of 14 people without one vivid coat: %.0f %%\n", Without / 10.0);
	Check(Without > 250 && Without < 700, "one vivid coat in a street now and then, not always");
	std::printf("%d failures\n", Failures);
	return Failures == 0 ? 0 : 1;
}
