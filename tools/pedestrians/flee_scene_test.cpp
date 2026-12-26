// The scene -FleeTest plays again and again (GTPFleeScene.h): the same street, people and places at every launch, enough
// of them around the hero for as long as it lasts, and a count of the images that is right.
// g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/pedestrians/flee_scene_test.cpp
// With the walkways of a map: ./flee_scene_test <Map>.walkways.csv

#include "GTPFleeScene.h"
#include "GTPPoseShare.h"
#include "walk_town.h"

#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdint>

static int Failures = 0;

static void Check(bool bOk, const char* What, double Value)
{
	std::printf("%s %s (%.3f)\n", bOk ? "ok  " : "FAIL", What, Value);
	Failures += bOk ? 0 : 1;
}

struct FPlayed
{
	/** Bodies posed an image, and people who run within 30 m of him: on average and at the least. */
	double Poses = 0.0;
	double Runners = 0.0;
	int Fewest = 1000;
	/** Those who left the street before the end. */
	int Gone = 0;
	std::vector<FPoint> Ends;
};

/** One flight of eight seconds, at 60 images a second. */
static FPlayed Play(const FGraph& G, const GTPFleeScene::FSettings& S, const GTPFleeScene::FRun& Run, bool bShares, float HeroSpeed)
{
	GTPWalk::FSettings Walks;
	Walks.bPurpose = true;
	Walks.bBrake = true;
	Walks.bFleeWise = true;
	std::vector<FWalker> People = GTPFleeScene::People(G, S, Run);
	const FPoint Threat = GTPFleeScene::PlaceOf(Run, -S.Threat);
	for (FWalker& W : People)
	{
		Flee(G, W, Threat, Walks);
		W.FleeTimeLeft = 9.f;
	}
	const std::vector<int> Street = GTPFleeScene::Lanes(G, S, Run);
	GTPPoseShare::FSettings Rules;
	Rules.Whole = bShares ? Rules.Whole : 0;
	GTPPoseShare::FShare Share;
	std::vector<GTPPoseShare::FPerson> Poses(People.size());
	FRng Rng(12);
	FPlayed Out;
	constexpr int Images = 480;
	constexpr float Dt = 1.f / 60.f;
	for (int Image = 0; Image < Images; ++Image)
	{
		const FPoint Hero = GTPFleeScene::PlaceOf(Run, std::min(Run.Length, HeroSpeed * Dt * static_cast<float>(Image)));
		int Near = 0;
		for (std::size_t Each = 0; Each < People.size(); ++Each)
		{
			Step(G, People[Each], Dt, Rng, Walks, false);
			FPoint At, Way;
			Locate(G, People[Each], At, Way);
			const float Away = Distance(At, Hero);
			Near += Away < 3000.f && People[Each].FleeTimeLeft > 0.f ? 1 : 0;
			Poses[Each].Distance = Away;
			// The camera is behind him and looks where he runs.
			Poses[Each].bInPicture = GTPFleeScene::AlongOf(Run, At) > GTPFleeScene::AlongOf(Run, Hero) - 200.f;
		}
		Share.Give(Rules, Poses, 1.f);
		Out.Poses += static_cast<double>(GTPPoseShare::PosesAnImage(Poses, Dt)) / Images;
		Out.Runners += static_cast<double>(Near) / Images;
		Out.Fewest = std::min(Out.Fewest, Near);
	}
	for (const FWalker& W : People)
	{
		Out.Gone += std::find(Street.begin(), Street.end(), W.Edge) == Street.end() ? 1 : 0;
		FPoint At, Way;
		Locate(G, W, At, Way);
		Out.Ends.push_back(At);
	}
	return Out;
}

static void TestScene(const FGraph& G, const GTPFleeScene::FSettings& S)
{
	const std::vector<GTPFleeScene::FRun> Runs = GTPFleeScene::Runs(G, S);
	Check(!Runs.empty(), "a street to run along", static_cast<double>(Runs.size()));
	if (Runs.empty())
	{
		return;
	}
	const GTPFleeScene::FRun& Run = Runs.front();
	std::printf("     from (%.0f %.0f) towards (%.0f %.0f), walkway %d, %d side by side\n", static_cast<double>(Run.Start.X), static_cast<double>(Run.Start.Y),
		static_cast<double>(GTPFleeScene::PlaceOf(Run, Run.Length).X), static_cast<double>(GTPFleeScene::PlaceOf(Run, Run.Length).Y), Run.Edge,
		static_cast<int>(GTPFleeScene::Lanes(G, S, Run).size()));
	const std::vector<FWalker> People = GTPFleeScene::People(G, S, Run);
	Check(static_cast<int>(People.size()) == S.People, "everybody has a place", static_cast<double>(People.size()));
	float Nearest = 1e9f, OnHisWay = 1e9f;
	bool bSameWay = true;
	for (std::size_t A = 0; A < People.size(); ++A)
	{
		FPoint At, Way;
		Locate(G, People[A], At, Way);
		bSameWay = bSameWay && GTPFleeScene::Dot(Way, Run.Along) > 0.9f;
		OnHisWay = std::min(OnHisWay, std::fabs(GTPFleeScene::BesideOf(Run, At)));
		for (std::size_t B = 0; B < A; ++B)
		{
			FPoint Other, OtherWay;
			Locate(G, People[B], Other, OtherWay);
			Nearest = std::min(Nearest, Distance(At, Other));
		}
	}
	Check(Nearest > 90.f, "nobody stands in somebody else (cm)", static_cast<double>(Nearest));
	Check(OnHisWay > 30.f, "nobody stands on his way (cm)", static_cast<double>(OnHisWay));
	Check(bSameWay, "all look the way he runs", 1.0);
	float Close = 1e9f;
	const std::vector<FWalker> Others = GTPFleeScene::Others(G, S, Run, 272);
	const std::vector<FWalker> Again = GTPFleeScene::Others(G, S, Run, 272);
	bool bSame = Others.size() == Again.size();
	for (std::size_t Each = 0; Each < Others.size(); ++Each)
	{
		FPoint At, Way;
		Locate(G, Others[Each], At, Way);
		Close = std::min(Close, GTPFleeScene::FromRun(S, Run, At));
		bSame = bSame && Others[Each].Edge == Again[Each].Edge && Others[Each].S == Again[Each].S && Others[Each].bForward == Again[Each].bForward;
	}
	Check(Others.size() == 272 && Close > 5000.f, "the others are away from it (cm)", static_cast<double>(Close));
	Check(bSame, "and always at the same places", 1.0);

	const FPlayed Shared = Play(G, S, Run, true, 500.f);
	const FPlayed Twice = Play(G, S, Run, true, 500.f);
	const FPlayed Before = Play(G, S, Run, false, 500.f);
	float Apart = 0.f;
	for (std::size_t Each = 0; Each < Shared.Ends.size(); ++Each)
	{
		Apart = std::max(Apart, Distance(Shared.Ends[Each], Twice.Ends[Each]));
	}
	Check(Apart < 1.f, "the same flight twice ends at the same places (cm)", static_cast<double>(Apart));
	Check(Shared.Runners > 24.0, "people who run within 30 m of him, on average", Shared.Runners);
	Check(Shared.Fewest >= 18, "and at the least", Shared.Fewest);
	Check(Shared.Gone == 0, "nobody turns into another street before the end", Shared.Gone);
	Check(Before.Poses > Shared.Poses + 4.0, "bodies posed an image by distance alone", Before.Poses);
	Check(Shared.Poses < 16.0, "and with the count kept", Shared.Poses);
	// A hero slowed down, or quicker: still among them.
	for (const float Speed : {350.f, 420.f, 600.f})
	{
		const FPlayed Other = Play(G, S, Run, true, Speed);
		Check(Other.Runners > 20.0, "still around him at another speed", Other.Runners);
	}
}

static void TestCount()
{
	std::vector<GTPFleeScene::FImage> Images;
	for (int Each = 0; Each < 200; ++Each)
	{
		// One image out of ten takes 20 ms, one out of a hundred 40.
		GTPFleeScene::FImage I;
		I.Ms = Each % 100 == 99 ? 40.f : Each % 10 == 0 ? 20.f : 16.f;
		I.GameMs = 0.5f * I.Ms;
		I.CardMs = Each == 3 ? 89000.f : Each == 4 ? 0.f : 0.75f * I.Ms;
		I.Poses = Each < 100 ? 10.f : 14.f;
		I.Runners = 25;
		Images.push_back(I);
	}
	const GTPFleeScene::FCount All = GTPFleeScene::Count(Images);
	Check(All.Images == 200 && std::fabs(All.Seconds - 3.328f) < 1e-3f, "images counted, and how long they took (s)", static_cast<double>(All.Seconds));
	Check(All.Median == 16.f && All.GameMedian == 8.f, "the median (ms)", static_cast<double>(All.Median));
	Check(All.CardMedian == 12.f && All.Card99 == 30.f, "the graphics card, without what its clock gets wrong (ms)", static_cast<double>(All.Card99));
	Check(All.Worst99 == 20.f, "the 99th centile: two images of two hundred are over it (ms)", static_cast<double>(All.Worst99));
	Check(All.Slow == 22 && std::fabs(All.SlowShare - 11.f) < 1e-3f, "the share under 58 a second (%)", static_cast<double>(All.SlowShare));
	Check(All.Poses == 12.f && All.MostPoses == 14.f && All.Runners == 25.f, "bodies posed an image", static_cast<double>(All.Poses));
	const GTPFleeScene::FCount Half = GTPFleeScene::Count(Images, 100, 100);
	Check(Half.Images == 100 && Half.Poses == 14.f, "of one flight only", static_cast<double>(Half.Poses));
	Check(GTPFleeScene::Count({}).Images == 0, "nothing counted, nothing told", 0.0);
}

void TestMachine()
{
	using GTPFleeScene::FWork;
	// Eight seconds of 24 processors: the game takes a third, another program two of them.
	const FWork Then{1000.0, 700.0, 100.0}, Now{1192.0, 700.0 + 112.0, 100.0 + 64.0};
	const float Others = GTPFleeScene::OthersShare(Then, Now);
	Check(std::fabs(Others - 100.f * 16.f / 192.f) < 1e-3f && Others > GTPFleeScene::OthersMatter, "what another program takes is seen (%)", static_cast<double>(Others));
	const float Quiet = GTPFleeScene::OthersShare(Then, FWork{1192.0, 700.0 + 125.0, 164.0});
	Check(Quiet < GTPFleeScene::OthersMatter, "a quiet machine is said quiet (%)", static_cast<double>(Quiet));
	Check(GTPFleeScene::OthersShare(Then, Then) == 0.f && GTPFleeScene::OthersShare(Then, FWork{1010.0, 712.0, 101.0}) == 0.f, "nothing told, nothing said", 0.0);
	std::vector<std::uint32_t> Table;
	const std::uint32_t First = GTPFleeScene::SameWork(Table);
	Check(GTPFleeScene::SameWork(Table) == First, "the same work is the same each time", static_cast<double>(First));
	const auto From = std::chrono::steady_clock::now();
	GTPFleeScene::SameWork(Table);
	const double Ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - From).count();
	std::printf("the same work takes %.2f ms here\n", Ms);
	Check(Ms < 50.0, "and it is short (ms)", Ms);
}

int main(int Count, char** Values)
{
	GTPFleeScene::FSettings S;
	FGraph G;
	if (Count > 1)
	{
		if (!Load(Values[1], G))
		{
			std::printf("no walkways in %s\n", Values[1]);
			return 1;
		}
		MergeNear(G);
		SplitNear(G);
		JoinNear(G);
		FindGoals(G);
	}
	else
	{
		G = Town();
		MergeNear(G);
		SplitNear(G);
		JoinNear(G);
		FindGoals(G);
		S.Place = FPoint{35000.f, 35000.f};
	}
	TestScene(G, S);
	TestCount();
	TestMachine();
	std::printf(Failures == 0 ? "all good\n" : "%d failed\n", Failures);
	return Failures == 0 ? 0 : 1;
}
