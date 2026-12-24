// Bullets and standing people (GTPBulletBody.h), and how long the player lasts under the fire of the police
// (GTPPoliceTactics.h, GTPWeaponLogic.h, GTPDamageLogic.h), outside Unreal.
//   g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/combat/bullet_body_test.cpp -o /tmp/bullet_body_test && /tmp/bullet_body_test
#include "GTPBulletBody.h"
#include "GTPPoliceTactics.h"
#include "GTPWeaponLogic.h"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <vector>

static int Failures = 0;
#define CHECK(Cond) do { if (!(Cond)) { std::printf("FAIL line %d: %s\n", __LINE__, #Cond); ++Failures; } } while (0)

namespace
{
constexpr float Step = 1.f / 30.f;

struct FFight
{
	int Stars = 3;
	int Officers = 2;
	float DistanceM = 15.f;
	/** The officers run up to HoldM; false: they stay where they are. */
	bool bComeCloser = false;
	float TargetCmS = 0.f;
	/** 2 m: he lets them come. In the game they shoot from GTPPoliceTactics::HoldRange. */
	float HoldM = 2.f;
};

/** Seconds the player lasts from full health without armour, 120 at most. */
float Survive(const FFight& F, unsigned Seed, int& Shots, int& OnHim)
{
	const GTPPoliceTactics::FSettings Tactics;
	const GTPWeapon::FSpec Pistol;
	std::vector<GTPWeapon::FState> Guns(static_cast<std::size_t>(F.Officers), GTPWeapon::MakeState(Pistol, 96));
	std::vector<float> Wait;
	for (int I = 0; I < F.Officers; ++I)
	{
		Wait.push_back(0.8f + 0.3f * static_cast<float>(I));
	}
	GTPWeapon::FRandom Rng(Seed);
	float Health = 100.f;
	float Metres = F.DistanceM;
	float Time = 0.f;
	while (Health > 0.f && Time < 120.f)
	{
		Time += Step;
		const bool bRuns = F.bComeCloser && Metres > F.HoldM;
		Metres = bRuns ? std::max(F.HoldM, Metres - Tactics.FootSpeedCmS * 0.01f * Step) : Metres;
		for (std::size_t I = 0; I < Guns.size(); ++I)
		{
			GTPWeapon::Tick(Guns[I], Pistol, Step);
			Wait[I] -= Step;
			if (Wait[I] > 0.f)
			{
				continue;
			}
			GTPWeapon::FSpec Spec = Pistol;
			Spec.HipSpreadDeg *= GTPPoliceTactics::SpreadFactor(Tactics, F.Stars) * GTPPoliceTactics::TargetSpread(Metres * 100.f, F.TargetCmS);
			GTPWeapon::FShot Shot;
			GTPWeapon::ReleaseTrigger(Guns[I]);
			if (GTPWeapon::PullTrigger(Guns[I], Spec, false, bRuns ? 0.8f : 0.f, false, Rng, Shot) == GTPWeapon::EFire::Fired)
			{
				++Shots;
				// The gun at 140 cm, aimed 40 cm over the middle of a man of 176 cm, as AGTPPoliceOfficer does.
				const double Flat = std::atan2(128.0 - 140.0, Metres * 100.0) + Shot.PitchDeg * 0.0174533;
				const double Yaw = Shot.YawDeg * 0.0174533;
				const GTPBulletBody::FVec Dir{std::cos(Flat) * std::cos(Yaw), std::cos(Flat) * std::sin(Yaw), std::sin(Flat)};
				const GTPBulletBody::FHit Hit = GTPBulletBody::Find({0.0, 0.0, 140.0}, Dir, {Metres * 100.0, 0.0, 0.0}, 176.0, 0.0, 6000.0);
				if (Hit.Part != GTPBulletBody::EPart::None)
				{
					++OnHim;
					Health -= GTPDamage::ComputeDamage(Pistol.Damage, GTPDamage::ZoneFromBone(GTPBulletBody::BoneOf(Hit.Part)), Metres, true);
				}
			}
			Wait[I] = GTPPoliceTactics::FireInterval(Tactics, F.Stars);
		}
	}
	return Time;
}

struct FLasts
{
	float Worst = 0.f; // one fight in twenty is shorter
	float Median = 0.f;
};

FLasts Lasts(const char* Name, const FFight& F)
{
	std::vector<float> Seconds;
	int Shots = 0;
	int OnHim = 0;
	for (unsigned Run = 1; Run <= 400; ++Run)
	{
		Seconds.push_back(Survive(F, Run * 7919u, Shots, OnHim));
	}
	std::sort(Seconds.begin(), Seconds.end());
	const FLasts L{Seconds[20], Seconds[200]};
	std::printf("%-52s %5.1f s in the worst of twenty, %5.1f s in the middle, %2d %% of the bullets on him\n", Name, L.Worst, L.Median, 100 * OnHim / std::max(1, Shots));
	return L;
}

void TestBody()
{
	using namespace GTPBulletBody;
	const FVec Feet{1000.0, 0.0, 0.0};
	const FVec Ahead{1.0, 0.0, 0.0};
	CHECK(Find({0.0, 0.0, 120.0}, Ahead, Feet, 176.0, 0.0, 6000.0).Part == EPart::Trunk);
	CHECK(std::fabs(Find({0.0, 0.0, 120.0}, Ahead, Feet, 176.0, 0.0, 6000.0).Along - 1000.0) < 0.01);
	CHECK(Find({0.0, 0.0, 165.0}, Ahead, Feet, 176.0, 0.0, 6000.0).Part == EPart::Head);
	CHECK(Find({0.0, 0.0, 40.0}, Ahead, Feet, 176.0, 0.0, 6000.0).Part == EPart::Legs);
	CHECK(Find({0.0, 0.0, 180.0}, Ahead, Feet, 176.0, 0.0, 6000.0).Part == EPart::None);   // over the head
	CHECK(Find({0.0, 30.0, 120.0}, Ahead, Feet, 176.0, 0.0, 6000.0).Part == EPart::None);  // beside
	CHECK(Find({0.0, 15.0, 165.0}, Ahead, Feet, 176.0, 0.0, 6000.0).Part == EPart::None);  // past the ear
	CHECK(Find({0.0, 0.0, 120.0}, Ahead, Feet, 176.0, 0.0, 900.0).Part == EPart::None);    // a wall 1 m in front of him
	CHECK(Find({2000.0, 0.0, 120.0}, Ahead, Feet, 176.0, 0.0, 6000.0).Part == EPart::None); // behind the gun
	CHECK(Find({1015.0, 0.0, 120.0}, Ahead, Feet, 176.0, 0.0, 6000.0).Part == EPart::Trunk); // the gun against the chest
	CHECK(Find({0.0, 0.0, 120.0}, {0.0, 0.0, 1.0}, Feet, 176.0, 0.0, 6000.0).Part == EPart::None);
	// Between the camera and the gun: not a target of the player.
	CHECK(Find({0.0, 0.0, 120.0}, Ahead, Feet, 176.0, 1100.0, 6000.0).Part == EPart::None);
	// Through his car: a third of the bullet, never the last points.
	CHECK(DamageAtTheWheel(6.f, 100.f) > 2.f && DamageAtTheWheel(6.f, 100.f) < 2.2f);
	CHECK(DamageAtTheWheel(6.f, 10.5f) <= 0.5f && DamageAtTheWheel(6.f, 9.f) == 0.f);
}
} // namespace

int main()
{
	TestBody();
	// One star: no shot, the police arrest.
	const GTPPoliceTactics::FSettings Tactics;
	CHECK(!GTPPoliceTactics::MayFire(Tactics, 1, true, 500.f, true, 0.f));

	const FLasts Still = Lasts("3 stars, 2 officers at 15 m, standing in the open", {3, 2, 15.f, false, 0.f});
	const FLasts Runs = Lasts("the same, running", {3, 2, 15.f, false, 500.f});
	const FLasts Close = Lasts("3 stars, 2 officers who run up to 2 m, standing", {3, 2, 15.f, true, 0.f});
	const FLasts CloseRuns = Lasts("the same, running", {3, 2, 15.f, true, 500.f});
	const FLasts Four = Lasts("4 stars, 3 officers who run up to 2 m, standing", {4, 3, 15.f, true, 0.f});
	const FLasts FourRuns = Lasts("the same, running", {4, 3, 15.f, true, 500.f});
	const FLasts Five = Lasts("5 stars, 4 officers who run up to 2 m, standing", {5, 4, 15.f, true, 0.f});
	// Where they really shoot from at a man who runs or fights: he is no longer arrested then, he must last.
	const float Hold = 0.01f * GTPPoliceTactics::HoldRange(Tactics, true, false, false);
	const FLasts HoldThree = Lasts("3 stars, 2 officers who hold at 5.5 m, fighting", {3, 2, 15.f, true, 0.f, Hold});
	const FLasts HoldFour = Lasts("4 stars, 3 officers who hold at 5.5 m, fighting", {4, 3, 15.f, true, 0.f, Hold});
	const FLasts HoldFourRuns = Lasts("the same, running", {4, 3, 15.f, true, 500.f, Hold});
	const FLasts HoldFive = Lasts("5 stars, 4 officers who hold at 5.5 m, fighting", {5, 4, 15.f, true, 0.f, Hold});
	const FLasts HoldFiveRuns = Lasts("the same, running", {5, 4, 15.f, true, 500.f, Hold});
	CHECK(HoldThree.Worst >= 15.f && HoldFourRuns.Worst >= 15.f && HoldFour.Worst >= 8.f && HoldFive.Worst >= 5.f && HoldFiveRuns.Worst >= 8.f);
	CHECK(Still.Worst >= 10.f);
	CHECK(Runs.Median >= 1.5f * Still.Median);
	CHECK(Close.Worst >= 10.f);
	CHECK(CloseRuns.Median > 1.3f * Close.Median);
	CHECK(Four.Worst >= 8.f && FourRuns.Median > Four.Median);
	CHECK(Five.Worst >= 5.f);
	// They are a danger all the same.
	CHECK(Close.Median <= 40.f && Five.Median <= 15.f);
	if (Failures)
	{
		std::printf("%d check(s) failed\n", Failures);
		return 1;
	}
	std::printf("bullets and people: PASS\n");
	return 0;
}
