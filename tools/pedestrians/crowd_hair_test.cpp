// The same hair from afar and near (GTPCrowdHair.h), checked without the engine:
//   g++ -std=c++17 -I GranTheftPraline/Source/GranTheftPraline/Public tools/pedestrians/crowd_hair_test.cpp -o /tmp/crowd_hair && /tmp/crowd_hair
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <iterator>
#include <random>
#include <vector>

#include "GTPBodyKinds.h"
#include "GTPCrowdHair.h"

namespace
{
using namespace GTPCrowdHair;

int Failures = 0;

void Check(bool bOk, const char* What)
{
	std::printf("%s %s\n", bOk ? "ok  " : "FAIL", What);
	Failures += bOk ? 0 : 1;
}

struct FStyle
{
	const char* Name;
	float Weight;
};

// As the game makes the two lists: one in five of those who draw hair loss, the buzz cut or a mere paint keeps it.
constexpr FStyle Men[] = {{"AfroFade", 1.f}, {"CurlyFade", 1.f}, {"SideSweptFringe", 1.f}, {"HairLoss", 0.2f}, {"BuzzCut", 0.2f}, {"Messy", 0.2f}, {"", 0.11f}};
constexpr FStyle Women[] = {{"Coil", 1.f}, {"Pixie", 1.f}, {"LowPonytail", 1.f}, {"Updo", 1.f}, {"BobCurly", 1.f}};

struct FList
{
	std::vector<float> Weights;
	std::vector<EShape> Shapes;
	explicit FList(const FStyle* From, std::size_t Count)
	{
		for (std::size_t I = 0; I < Count; ++I)
		{
			Weights.push_back(From[I].Weight);
			Shapes.push_back(ShapeOf(From[I].Name));
		}
	}
	int Of(float Drawn) const { return Pick(Weights.data(), static_cast<int>(Weights.size()), Drawn); }
	EShape Shape(int Style) const { return Shapes[static_cast<std::size_t>(Style)]; }
};

struct FBody
{
	bool bWoman = false;
	GTPBodyKinds::EBuild Build = GTPBodyKinds::EBuild::Normal;
	int Hair = 0;
	int Has = -1;
	int Last = -1;
	int Since = 0;
};

struct FTally
{
	int Given = 0;
	int Same = 0;
	int Shape = 0;
	int Build = 0;
};

/** Three hundred people round a player who walks on, on ground Broad metres broad; 36 of the 46 bodies go to the nearest within 25 m. */
FTally Walk(const FList (&Lists)[2], bool bByHair, float Broad)
{
	std::mt19937 Rng(12);
	std::uniform_real_distribution<float> Any(0.f, 1.f);
	constexpr int People = 300;
	struct FPerson
	{
		float X, Y, Vx;
		bool bWoman;
		GTPBodyKinds::EBuild Build;
		int Hair;
	};
	std::vector<FPerson> Crowd;
	for (int I = 0; I < People; ++I)
	{
		const std::uint32_t Who = static_cast<std::uint32_t>(I);
		const bool bWoman = Any(Rng) < 0.5f;
		Crowd.push_back({Any(Rng) * 160.f - 80.f, (Any(Rng) - 0.5f) * Broad, Any(Rng) < 0.5f ? 1.4f : -1.4f, bWoman, GTPBodyKinds::BuildOf(Who, true, true), Lists[bWoman ? 1 : 0].Of(DrawnBy(Who))});
	}
	std::vector<FBody> Bodies(46);
	for (int Slot = 0; Slot < 46; ++Slot)
	{
		FBody& Body = Bodies[static_cast<std::size_t>(Slot)];
		Body.bWoman = Slot % 2 == 1;
		Body.Build = GTPBodyKinds::BuildOfBody(Slot / 2, true, true);
		Body.Hair = Lists[Body.bWoman ? 1 : 0].Of(DrawnByBody(Slot / 2));
	}
	FTally Out;
	for (int Step = 0; Step < 3000; ++Step)
	{
		std::vector<std::pair<float, int>> Near;
		for (int I = 0; I < People; ++I)
		{
			FPerson& P = Crowd[static_cast<std::size_t>(I)];
			P.X += P.Vx * 0.2f - 0.5f;
			P.X = P.X < -80.f ? P.X + 160.f : (P.X > 80.f ? P.X - 160.f : P.X);
			const float Away = std::sqrt(P.X * P.X + P.Y * P.Y);
			if (Away < 25.f)
			{
				Near.push_back({Away, I});
			}
		}
		std::sort(Near.begin(), Near.end());
		Near.resize(std::min<std::size_t>(Near.size(), 36));
		for (FBody& Body : Bodies)
		{
			if (Body.Has >= 0 && std::none_of(Near.begin(), Near.end(), [&Body](const std::pair<float, int>& N) { return N.second == Body.Has; }))
			{
				Body.Last = Body.Has;
				Body.Has = -1;
				Body.Since = Step;
			}
		}
		for (const std::pair<float, int>& N : Near)
		{
			if (std::any_of(Bodies.begin(), Bodies.end(), [&N](const FBody& Body) { return Body.Has == N.second; }))
			{
				continue;
			}
			FPerson& P = Crowd[static_cast<std::size_t>(N.second)];
			const FList& List = Lists[P.bWoman ? 1 : 0];
			FBody* Best = nullptr;
			int BestMisfit = 0;
			for (FBody& Body : Bodies)
			{
				if (Body.Has >= 0 || Body.bWoman != P.bWoman)
				{
					continue;
				}
				const int Fit = Body.Last == N.second ? -1
					: 2 * GTPBodyKinds::Misfit(P.Build, Body.Build) + (bByHair ? Misfit(P.Hair, List.Shape(P.Hair), Body.Hair, List.Shape(Body.Hair)) : 0);
				if (!Best || Fit < BestMisfit || (Fit == BestMisfit && Body.Since < Best->Since))
				{
					Best = &Body;
					BestMisfit = Fit;
				}
			}
			if (!Best)
			{
				continue;
			}
			Best->Has = N.second;
			++Out.Given;
			Out.Same += Best->Hair == P.Hair ? 1 : 0;
			Out.Shape += List.Shape(Best->Hair) == List.Shape(P.Hair) ? 1 : 0;
			Out.Build += Best->Build == P.Build ? 1 : 0;
			// He keeps what he was seen with.
			P.Hair = bByHair ? Best->Hair : P.Hair;
		}
	}
	return Out;
}
} // namespace

int main()
{
	const FList Lists[2] = {FList(Men, std::size(Men)), FList(Women, std::size(Women))};
	Check(ShapeOf("Updo") == EShape::Bun && ShapeOf("AfroFade") == EShape::Short && ShapeOf("HairLoss") == EShape::Bare && ShapeOf("") == EShape::Bare, "the pack's styles have an outline, an unknown one is bare");
	Check(Misfit(2, EShape::Tied, 2, EShape::Tied) == 0 && Misfit(0, EShape::Short, 1, EShape::Short) == 1 && Misfit(2, EShape::Tied, 3, EShape::Bun) == 4 && Misfit(0, EShape::Short, 3, EShape::Bun) == 6,
		"his own style, then the same outline, then the next");
	const float Nothing[2] = {0.f, 0.f};
	Check(Pick(Nothing, 2, 0.5f) == -1 && Pick(Nothing, 0, 0.5f) == -1 && Lists[1].Of(1.f) == 4 && Lists[1].Of(0.f) == 0, "no style, no choice; the ends of the list are in it");
	for (const int Sex : {0, 1})
	{
		const FList& List = Lists[Sex];
		const int Count = static_cast<int>(List.Weights.size());
		float Sum = 0.f;
		for (const float Weight : List.Weights)
		{
			Sum += Weight;
		}
		std::vector<int> Of(static_cast<std::size_t>(Count), 0), OfBodies(static_cast<std::size_t>(Count), 0);
		for (int I = 0; I < 20000; ++I)
		{
			++Of[static_cast<std::size_t>(List.Of(DrawnBy(static_cast<std::uint32_t>(I))))];
		}
		for (int I = 0; I < 23; ++I)
		{
			++OfBodies[static_cast<std::size_t>(List.Of(DrawnByBody(I)))];
		}
		bool bShares = true, bThere = true;
		for (int I = 0; I < Count; ++I)
		{
			const float Share = List.Weights[static_cast<std::size_t>(I)] / Sum;
			bShares = bShares && std::fabs(static_cast<float>(Of[static_cast<std::size_t>(I)]) / 20000.f - Share) < 0.012f;
			bThere = bThere && (Share < 0.1f || std::abs(OfBodies[static_cast<std::size_t>(I)] - static_cast<int>(std::lround(Share * 23.f))) <= 1);
		}
		Check(bShares, "as many of each as the weights say");
		Check(bThere, "and among the twenty-three bodies of a sex too");
	}
	int Shades[NumShades] = {0, 0, 0};
	float Off = 0.f;
	for (int I = 0; I <= 1000; ++I)
	{
		const float Look = static_cast<float>(I) / 1000.f;
		++Shades[ShadeOf(Look)];
		Off = std::max(Off, Look > 0.05f ? std::fabs(MelaninOf(ShadeOf(Look)) - GTPPersonColours::Melanin(Look)) : 0.f);
	}
	std::printf("     shades: %d %d %d in a thousand, %.3f of melanin from the skull at most\n", Shades[0], Shades[1], Shades[2], Off);
	Check(std::min({Shades[0], Shades[1], Shades[2]}) > 150 && Off < 0.11f, "brown, dark brown and black, close to the paint under them");
	const auto Share = [](int Part, int Whole) { return 100.0 * Part / std::max(Whole, 1); };
	const auto Say = [&Share](const char* Where, const FTally& T)
	{
		std::printf("     %s: a body given %d times: same hair %.0f %%, same outline %.0f %%, same build %.0f %%\n", Where, T.Given, Share(T.Same, T.Given), Share(T.Shape, T.Given), Share(T.Build, T.Given));
	};
	// About two dozen people within 25 m, as in rue de la République; then more than there are bodies.
	const FTally Before = Walk(Lists, false, 160.f), Now = Walk(Lists, true, 160.f), Packed = Walk(Lists, true, 40.f);
	Say("without looking at the hair", Before);
	Say("now", Now);
	Say("now, every body taken", Packed);
	Check(Share(Now.Shape, Now.Given) > 90.0, "nine times in ten the outline he had from afar is the one he has near");
	Check(Share(Now.Same, Now.Given) > 2.0 * Share(Before.Same, Before.Given), "and his own style far oftener than by chance");
	Check(Share(Packed.Shape, Packed.Given) > 80.0, "four times in five in a packed street");
	Check(Share(Now.Build, Now.Given) > 50.0, "without giving everybody the wrong shoulders");
	return Failures == 0 ? 0 : 1;
}
