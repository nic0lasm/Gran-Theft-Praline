// Who gets which head (GTPBodyKinds.h), checked without the engine:
//   g++ -std=c++17 -I GranTheftPraline/Source/GranTheftPraline/Public tools/pedestrians/body_kinds_test.cpp -o /tmp/body_kinds && /tmp/body_kinds
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <iterator>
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
	{
		int Times[NumBuilds] = {0, 0, 0};
		int Alike = 0;
		for (std::uint32_t Who = 0; Who < 4000; ++Who)
		{
			++Times[static_cast<int>(BuildOf(Who, true, true))];
			Alike += BuildOf(Who, true, true) == BuildOf(Who + 1, true, true) ? 1 : 0;
		}
		std::printf("     of 4000 people: %d normal, %d strong, %d thin; %d as their neighbour\n", Times[0], Times[1], Times[2], Alike);
		Check(std::abs(Times[1] - 1000) < 90 && std::abs(Times[2] - 800) < 80, "one in four is strong, one in five thin");
		Check(Alike < 1800, "neighbours of the list are not of one build");
		bool bMissing = false;
		for (std::uint32_t Who = 0; Who < 4000; ++Who)
		{
			bMissing |= BuildOf(Who, false, false) != EBuild::Normal || BuildOf(Who, true, false) == EBuild::Thin || BuildOf(Who, false, true) == EBuild::Strong;
			bMissing |= BuildOfBody(static_cast<int>(Who % 60), false, false) != EBuild::Normal;
		}
		Check(!bMissing, "nobody has a build the project lacks");
		Check(Misfit(EBuild::Strong, EBuild::Strong) == 0 && Misfit(EBuild::Strong, EBuild::Normal) == 1 && Misfit(EBuild::Thin, EBuild::Strong) == 2, "a normal body rather than the opposite one");
		const FSize Strong = FarSizeOf(SizeOf(3, 1.f), EBuild::Strong), Thin = FarSizeOf(SizeOf(3, 1.f), EBuild::Thin);
		Check(Strong.Up == 1.f && Thin.Up == 1.f && Strong.Side > Thin.Side * 1.15f && Strong.Front < 1.05f, "the build changes the width, not the height, and hardly the step");
	}
	{
		const FSize Size = SizeOf(3, 0.97f);
		const FSize Own = NearSizeOf(Size, EBuild::Strong, EBuild::Strong), Lent = NearSizeOf(Size, EBuild::Strong, EBuild::Normal);
		Check(std::abs(Own.Side - Size.Side) < 1e-5f && std::abs(Own.Front - Size.Front) < 1e-5f, "a body of his build is worn as it is");
		Check(std::abs(Lent.Side - FarSizeOf(Size, EBuild::Strong).Side) < 1e-5f, "a body of another build is widened as the far mesh was");
	}
	{
		// A street: 36 people of 400 near the player, 46 bodies ready, one near person in twelve replaced each second.
		std::vector<EBuild> Bodies;
		for (int Slot = 0; Slot < 46; ++Slot)
		{
			Bodies.push_back(BuildOfBody(Slot / 2, true, true));
		}
		std::vector<int> Has(Bodies.size(), -1);
		std::uint32_t State = 77u;
		int Given = 0, Wrong = 0, Opposite = 0;
		for (int Step = 0; Step < 20000; ++Step)
		{
			int Near = 0;
			for (const int Each : Has)
			{
				Near += Each >= 0 ? 1 : 0;
			}
			if (Near >= 36)
			{
				Has[static_cast<std::size_t>(GTPWinterClothes::Next(State) * 45.99f)] = -1;
				continue;
			}
			const int Who = static_cast<int>(GTPWinterClothes::Next(State) * 399.9f);
			const EBuild Wants = BuildOf(static_cast<std::uint32_t>(Who), true, true);
			int Best = -1;
			for (int Slot = Who % 2; Slot < 46; Slot += 2)
			{
				if (Has[static_cast<std::size_t>(Slot)] < 0 && (Best < 0 || Misfit(Wants, Bodies[static_cast<std::size_t>(Slot)]) < Misfit(Wants, Bodies[static_cast<std::size_t>(Best)])))
				{
					Best = Slot;
				}
			}
			if (Best >= 0)
			{
				Has[static_cast<std::size_t>(Best)] = Who;
				++Given;
				Wrong += Misfit(Wants, Bodies[static_cast<std::size_t>(Best)]) > 0 ? 1 : 0;
				Opposite += Misfit(Wants, Bodies[static_cast<std::size_t>(Best)]) > 1 ? 1 : 0;
			}
		}
		std::printf("     36 near of 46 bodies: %d bodies given, %.1f %% of another build, %.1f %% of the opposite one\n", Given, 100.0 * Wrong / Given, 100.0 * Opposite / Given);
		Check(Wrong * 100 < Given * 25, "most people find a body of their build even in the fullest street");
	}
	{
		bool There[NumWalks];
		std::fill(std::begin(There), std::end(There), true);
		bool bRight = true, bThree = true;
		std::set<int> All;
		for (int Kind = 0; Kind < 2 * NumBuilds; ++Kind)
		{
			std::set<int> Seen;
			for (int Nth = 0; Nth < 4; ++Nth)
			{
				const int Is = WalkOfBody(Nth, Kind % 2 == 1, static_cast<EBuild>(Kind / 2), There);
				bRight &= Is >= 0 && Walks[Is].bWoman == (Kind % 2 == 1) && Walks[Is].Build == static_cast<EBuild>(Kind / 2);
				bRight &= Is >= 0 && Walks[Is].Speed > 130.f && Walks[Is].Speed < 150.f;
				Seen.insert(Is);
			}
			bThree &= Seen.size() >= 3u;
			All.insert(Seen.begin(), Seen.end());
		}
		Check(bRight, "a walk for his sex and his build, whose speed was read");
		Check(bThree && All.size() == static_cast<std::size_t>(NumWalks), "three walks at least for each, and all of them are seen");
		std::fill(std::begin(There), std::end(There), false);
		Check(WalkOfBody(0, true, EBuild::Thin, There) == -1, "none in the project: he walks as before");
		There[11] = true;
		Check(WalkOfBody(0, true, EBuild::Normal, There) == 11 && WalkOfBody(5, true, EBuild::Normal, There) == 11 && WalkOfBody(0, true, EBuild::Strong, There) == -1, "the only one there is for everybody of the kind, not for the others");
	}
	{
		bool There[NumStands];
		std::fill(std::begin(There), std::end(There), true);
		bool bRight = true, bOther = true, bNext = true;
		for (int Kind = 0; Kind < 2 * NumBuilds; ++Kind)
		{
			std::set<int> Seen;
			for (int Nth = 0; Nth < 12; ++Nth)
			{
				const bool bWoman = Kind % 2 == 1;
				const EBuild Build = static_cast<EBuild>(Kind / 2);
				const int Is = StandOf(Nth, bWoman, Build, There);
				bRight &= Is >= 0 && Stands[Is].bWoman == bWoman && Stands[Is].Build == Build;
				bNext &= Is != StandOf(Nth + 1, bWoman, Build, There);
				const int Beside = StandOf(Nth, bWoman, Build, There, Is);
				bOther &= Beside >= 0 && Beside != Is && Stands[Beside].bWoman == bWoman && Stands[Beside].Build == Build;
				Seen.insert(Is);
			}
			bRight &= Seen.size() == static_cast<std::size_t>(StandsEach);
		}
		Check(bRight, "a way to stand for his sex and his build, all four of them seen");
		Check(bNext, "another one the next time he stops");
		Check(bOther, "never the one of his neighbour");
		std::fill(std::begin(There), std::end(There), false);
		Check(StandOf(3, true, EBuild::Thin, There) == -1, "none in the project: he stands as before");
		There[13] = true;
		Check(StandOf(3, true, EBuild::Normal, There) == 13 && StandOf(3, true, EBuild::Normal, There, 13) == 13, "the only one there is: his neighbour's is better than none");
	}
	std::printf("%s\n", Failures == 0 ? "all good" : "FAILED");
	return Failures == 0 ? EXIT_SUCCESS : EXIT_FAILURE;
}
