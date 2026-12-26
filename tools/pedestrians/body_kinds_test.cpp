// Who gets which head (GTPBodyKinds.h), checked without the engine:
//   g++ -std=c++17 -I GranTheftPraline/Source/GranTheftPraline/Public tools/pedestrians/body_kinds_test.cpp -o /tmp/body_kinds && /tmp/body_kinds
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <set>
#include <vector>

#include "GTPBodyKinds.h"

namespace
{
int Failures = 0;

void Check(bool bOk, const char* What)
{
	std::printf("%s %s\n", bOk ? "ok  " : "FAIL", What);
	Failures += bOk ? 0 : 1;
}
} // namespace

int main()
{
	using namespace GTPBodyKinds;
	Check(DealtAt(0, 0) == 0 && DealtAt(5, 1) == 0 && DealtAt(-1, 6) == 0, "no head or a single one: no choice");
	for (int Cards = 2; Cards <= MostHeads; ++Cards)
	{
		bool bTwice = false, bInPack = true;
		int Least = 1 << 20, Most = 0;
		std::vector<int> Times(static_cast<std::size_t>(Cards), 0);
		std::set<std::vector<int>> Orders;
		for (int Pack = 0; Pack < 200; ++Pack)
		{
			std::vector<int> Order;
			for (int I = 0; I < Cards; ++I)
			{
				const int Turn = Pack * Cards + I;
				const int Card = DealtAt(Turn, Cards);
				bTwice |= Turn > 0 && Card == DealtAt(Turn - 1, Cards);
				++Times[static_cast<std::size_t>(Card)];
				Order.push_back(Card);
			}
			Orders.insert(Order);
			std::sort(Order.begin(), Order.end());
			for (int I = 0; I < Cards; ++I)
			{
				bInPack &= Order[static_cast<std::size_t>(I)] == I;
			}
		}
		for (const int Each : Times)
		{
			Least = std::min(Least, Each);
			Most = std::max(Most, Each);
		}
		std::printf("     %d heads: %d orders in 200 packs\n", Cards, static_cast<int>(Orders.size()));
		Check(!bTwice, "never the same head twice running");
		Check(bInPack && Least == Most, "each head as often as the others, all of them before one comes back");
		Check(Cards < 4 || Orders.size() > 20u, "the order changes from pack to pack");
	}
	{
		// The 23 bodies of a sex kept ready: any six dressed one after the other show four faces of the five at least.
		int Fewest = 99;
		for (int From = 0; From + 6 <= 23; ++From)
		{
			std::set<int> Seen;
			for (int I = 0; I < 6; ++I)
			{
				Seen.insert(DealtAt(From + I, 5));
			}
			Fewest = std::min(Fewest, static_cast<int>(Seen.size()));
		}
		std::printf("     six bodies in a row: at least %d heads of 5\n", Fewest);
		Check(Fewest >= 4, "six people in a row have four faces or more");
	}
	{
		float Least = 9.f, Most = 0.f, Sum = 0.f;
		bool bLong = false;
		for (std::uint32_t Who = 0; Who < 5000; ++Who)
		{
			const FSize Size = SizeOf(Who, 1.05f);
			Least = std::min(Least, Size.Side / 1.05f);
			Most = std::max(Most, Size.Side / 1.05f);
			Sum += Size.Side / 1.05f;
			bLong |= Size.Front != 1.05f || Size.Up != 1.05f;
		}
		std::printf("     width for his height: %.3f to %.3f, %.3f on average\n", static_cast<double>(Least), static_cast<double>(Most), static_cast<double>(Sum / 5000.f));
		Check(Least >= 1.f - SlimSpread && Least < 0.965f && Most <= 1.f + SlimSpread && Most > 1.035f, "some are broader, some narrower, none by more than the spread");
		Check(std::abs(Sum / 5000.f - 1.f) < 0.002f, "as many of the one as of the other");
		Check(!bLong, "a step is as long as his height makes it");
		Check(SizeOf(12, 0.96f).Side == SizeOf(12, 0.96f).Side && SizeOf(12, 1.f).Side != SizeOf(13, 1.f).Side, "always the same person, never his neighbour");
	}
	std::printf("%s\n", Failures == 0 ? "all good" : "FAILED");
	return Failures == 0 ? EXIT_SUCCESS : EXIT_FAILURE;
}
