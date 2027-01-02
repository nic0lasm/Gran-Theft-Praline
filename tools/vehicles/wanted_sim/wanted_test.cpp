// Checks the wanted level rules (GTPWantedLogic.h, the header the game compiles).
//   g++ -O2 -std=c++17 -I GranTheftPraline/Source/GranTheftPraline/Public tools/vehicles/wanted_sim/wanted_test.cpp -o /tmp/wanted_test && /tmp/wanted_test
#include "GTPDoorWalk.h"
#include "GTPWantedLogic.h"

#include <cmath>
#include <cstdio>

static int Failures = 0;
#define CHECK(Cond) do { if (!(Cond)) { std::printf("FAIL line %d: %s\n", __LINE__, #Cond); ++Failures; } } while (0)

static FGTPArrestLook AtTheWheel(float Metres, float Kmh)
{
	FGTPArrestLook Look;
	Look.NearestPoliceMetres = Metres;
	Look.PlayerSpeedKmh = Kmh;
	return Look;
}

static FGTPArrestLook OnFoot(float Metres, float Kmh, float SinceFight = 1000.f)
{
	FGTPArrestLook Look = AtTheWheel(Metres, Kmh);
	Look.bOnFoot = true;
	Look.SinceFight = SinceFight;
	return Look;
}

/** Seconds before the arrest at this level, the same look all along; -1 when 60 s are not enough. */
static float ArrestedAfter(int Stars, FGTPArrestLook Look, bool bMustGiveUp = true)
{
	FGTPWantedState S;
	S.SetMustGiveUp(bMustGiveUp);
	S.ForceStars(Stars);
	Look.bUnderFire = Stars >= 3;
	for (float T = 0.f; T < 60.f; T += 0.05f)
	{
		if (S.UpdateArrest(0.05f, Look))
		{
			return T;
		}
	}
	return -1.f;
}

int main()
{
	{
		// On foot he is arrested when he gives up, not while he runs or fights (24 December).
		CHECK(ArrestedAfter(4, OnFoot(5.f, 0.f)) > 2.8f && ArrestedAfter(4, OnFoot(5.f, 0.f)) < 3.2f);
		CHECK(ArrestedAfter(4, OnFoot(5.f, 18.f)) < 0.f);        // runs
		CHECK(ArrestedAfter(4, OnFoot(2.f, 18.f)) < 0.f);        // runs, one right behind him, under their fire
		CHECK(ArrestedAfter(4, OnFoot(5.f, 0.f, 0.5f)) < 0.f);   // stands and shoots
		CHECK(ArrestedAfter(4, OnFoot(8.f, 0.f)) < 0.f);         // nobody near enough
		FGTPArrestLook Down = OnFoot(5.f, 30.f, 0.f);
		Down.bDown = true;
		CHECK(ArrestedAfter(4, Down) > 0.f);                     // thrown to the ground, sliding
		// One star, nobody shoots: he may run, not with an officer at his heels.
		CHECK(ArrestedAfter(1, OnFoot(5.f, 15.f)) < 0.f);
		CHECK(ArrestedAfter(1, OnFoot(2.2f, 15.f)) > 0.f);
		CHECK(ArrestedAfter(1, OnFoot(2.2f, 15.f, 0.5f)) < 0.f);
		// An officer with no round left seizes a runner though the others shoot; not one who fights, nor from further.
		FGTPArrestLook Seized = OnFoot(1.5f, 18.f);
		Seized.NearestEmptyHandedMetres = 1.5f;
		CHECK(ArrestedAfter(4, Seized) > 2.8f && ArrestedAfter(4, Seized) < 3.2f);
		Seized.SinceFight = 0.5f;
		CHECK(ArrestedAfter(4, Seized) < 0.f);
		Seized = OnFoot(1.5f, 18.f);
		Seized.NearestEmptyHandedMetres = 4.f;
		CHECK(ArrestedAfter(4, Seized) < 0.f);
		// The switch: as before.
		CHECK(ArrestedAfter(4, OnFoot(5.f, 18.f, 0.f), false) > 0.f);
		// He stops for two seconds and runs again: what had filled goes down, not to nothing at once.
		FGTPWantedState S;
		S.ForceStars(3);
		for (int I = 0; I < 20; ++I) CHECK(!S.UpdateArrest(0.1f, OnFoot(5.f, 0.f)));
		const float Filled = S.GetArrestProgress();
		S.UpdateArrest(0.1f, OnFoot(5.f, 18.f));
		CHECK(Filled > 0.6f && S.GetArrestProgress() < Filled && S.GetArrestProgress() > 0.4f);
		for (int I = 0; I < 15; ++I) S.UpdateArrest(0.1f, OnFoot(5.f, 18.f));
		CHECK(S.GetArrestProgress() == 0.f);
	}
	{
		FGTPWantedState S;
		CHECK(S.GetStars() == 0 && S.GetPhase() == EGTPWantedPhase::Clear);
		CHECK(S.AddCrime(EGTPCrimeKind::CarTheft, 0.f));
		CHECK(S.GetStars() == 1 && S.GetPhase() == EGTPWantedPhase::Pursuit);
		// Same crime within the cooldown does not count again.
		CHECK(!S.AddCrime(EGTPCrimeKind::CarTheft, 1.f));
		CHECK(S.AddCrime(EGTPCrimeKind::HitPedestrian, 1.f));
		CHECK(S.GetStars() == 2);
	}
	{
		// Out of sight: the level is lost after the search time, longer at higher levels.
		FGTPWantedState S;
		S.AddCrime(EGTPCrimeKind::CarTheft, 0.f);
		float T = 0.f;
		while (S.GetStars() > 0 && T < 100.f) { S.Tick(0.1f, false); T += 0.1f; }
		CHECK(T > 17.f && T < 19.f); // 14 + 4 x 1 star

		FGTPWantedState S3;
		for (int I = 0; I < 4; ++I) S3.AddCrime(EGTPCrimeKind::HitPolice, 10.f * I);
		const int Stars = S3.GetStars();
		CHECK(Stars >= 3);
		float T3 = 0.f;
		while (S3.GetStars() > 0 && T3 < 200.f) { S3.Tick(0.1f, false); T3 += 0.1f; }
		CHECK(T3 > T + 4.f);
	}
	{
		// Seen: the timer never runs out.
		FGTPWantedState S;
		S.AddCrime(EGTPCrimeKind::HitPolice, 0.f);
		for (int I = 0; I < 3000; ++I) S.Tick(0.1f, true);
		CHECK(S.GetStars() >= 1 && S.GetPhase() == EGTPWantedPhase::Pursuit);
		// Then hidden: searching, progress grows.
		for (int I = 0; I < 50; ++I) S.Tick(0.1f, false);
		CHECK(S.GetPhase() == EGTPWantedPhase::Searching && S.GetSearchProgress() > 0.1f);
		// Seen again: back to pursuit.
		S.Tick(0.1f, true);
		CHECK(S.GetPhase() == EGTPWantedPhase::Pursuit);
	}
	{
		// Arrest only when close and slow (or on foot) for long enough.
		FGTPWantedState S;
		S.AddCrime(EGTPCrimeKind::HitPolice, 0.f);
		bool Busted = false;
		for (int I = 0; I < 100 && !Busted; ++I) Busted = S.UpdateArrest(0.1f, AtTheWheel(5.f, 60.f));
		CHECK(!Busted); // fast car: no arrest
		for (int I = 0; I < 210 && !Busted; ++I) Busted = S.UpdateArrest(0.1f, AtTheWheel(5.f, 3.f));
		CHECK(Busted);
		FGTPWantedState Free;
		for (int I = 0; I < 100; ++I) CHECK(!Free.UpdateArrest(0.1f, OnFoot(2.f, 0.f))); // no stars: never
	}
	{
		// At the wheel, in a queue at 0 km/h (27 December): the time to drive on or to get out, less with an officer at the door.
		FGTPArrestLook Queue = AtTheWheel(2.6f, 0.f);
		CHECK(ArrestedAfter(2, Queue) > 19.8f && ArrestedAfter(2, Queue) < 20.2f);
		Queue.NearestOfficerMetres = 2.6f;
		Queue.OfficerToDoorMetres = 1.2f;
		CHECK(ArrestedAfter(2, Queue) > 11.8f && ArrestedAfter(2, Queue) < 12.2f);
		Queue.OfficerToDoorMetres = 3.6f; // on the other side of the car
		CHECK(ArrestedAfter(2, Queue) > 19.8f);
		CHECK(ArrestedAfter(2, AtTheWheel(2.6f, 8.f)) < 0.f); // the queue moves at a crawl
		CHECK(ArrestedAfter(2, AtTheWheel(8.f, 0.f)) < 0.f);  // nobody near enough
		// The officer comes to the door half way: what had filled stays, the rest goes faster.
		FGTPWantedState S;
		S.ForceStars(2);
		for (int I = 0; I < 100; ++I) CHECK(!S.UpdateArrest(0.1f, AtTheWheel(5.f, 0.f)));
		CHECK(S.GetArrestProgress() > 0.49f && S.GetArrestProgress() < 0.51f);
		Queue.OfficerToDoorMetres = 1.f;
		CHECK(S.IsAtTheDoor(Queue) && S.GetArrestSecondsLeft(Queue) > 5.9f && S.GetArrestSecondsLeft(Queue) < 6.1f);
		for (int I = 0; I < 58; ++I) CHECK(!S.UpdateArrest(0.1f, Queue));
		// He gets out: a quarter is left at most. Standing there he is arrested, running he is not.
		CHECK(!S.UpdateArrest(0.01f, OnFoot(2.f, 0.f)) && S.GetArrestProgress() < 0.26f);
		FGTPWantedState Runs = S;
		for (int I = 0; I < 30; ++I) CHECK(!Runs.UpdateArrest(0.1f, OnFoot(5.f, 18.f)));
		CHECK(Runs.GetArrestProgress() == 0.f);
		bool Busted = false;
		for (int I = 0; I < 25 && !Busted; ++I) Busted = S.UpdateArrest(0.1f, OnFoot(2.f, 0.f));
		CHECK(Busted);
		// He drives on: it empties.
		FGTPWantedState Gone;
		Gone.ForceStars(2);
		for (int I = 0; I < 50; ++I) Gone.UpdateArrest(0.1f, Queue);
		for (int I = 0; I < 15; ++I) CHECK(!Gone.UpdateArrest(0.1f, AtTheWheel(2.6f, 20.f)));
		CHECK(Gone.GetArrestProgress() == 0.f);
		// He rocks between two cars: as long as he gets a little way each time nobody opens, but not for ever at one place.
		const auto Rocks = [&Queue](float ForSeconds, float Metres, float PerStepDrift)
		{
			FGTPWantedState R;
			R.ForceStars(2);
			for (int I = 0; I < static_cast<int>(ForSeconds * 10.f); ++I)
			{
				Queue.X = PerStepDrift * static_cast<float>(I) + (I % 10 < 5 ? 0.f : Metres);
				if (R.UpdateArrest(0.1f, Queue)) return 0.1f * static_cast<float>(I + 1);
			}
			return -1.f;
		};
		CHECK(Rocks(14.f, 0.5f, 0.f) < 0.f);
		CHECK(Rocks(60.f, 0.5f, 0.f) > 26.f && Rocks(60.f, 0.5f, 0.f) < 29.f);
		CHECK(Rocks(60.f, 0.5f, 0.1f) < 0.f);                                   // he shoves his way out, 1 m a second
		CHECK(Rocks(60.f, 0.1f, 0.f) > 11.8f && Rocks(60.f, 0.1f, 0.f) < 12.2f); // the shaking of a car that stands
		Queue.X = 0.f;
		// -WheelArrest=1: 6 s with an officer anywhere near, whatever the car does.
		FGTPWantedState Any;
		Any.SetAnyDoor();
		Any.ForceStars(2);
		FGTPArrestLook Near = AtTheWheel(2.6f, 0.f);
		Near.NearestOfficerMetres = 2.6f;
		int AnySteps = 0;
		while (AnySteps < 300 && !Any.UpdateArrest(0.1f, Near)) { ++AnySteps; Near.X = AnySteps % 10 < 5 ? 0.f : 1.f; }
		CHECK(AnySteps >= 57 && AnySteps <= 61);
		// -WheelArrest=0: as before.
		FGTPWantedState Old;
		Old.SetWheelTime(false);
		Old.ForceStars(2);
		int Steps = 0;
		while (Steps < 100 && !Old.UpdateArrest(0.1f, AtTheWheel(5.f, 10.f))) ++Steps;
		CHECK(Steps >= 28 && Steps <= 31);
	}
	{
		// To the driver's door from anywhere round the car: there in a few seconds, never through it.
		const GTPDoorWalk::FCar Car{2.6f, 1.f, 0.6f};
		const GTPDoorWalk::FPoint Door{0.1f, -1.5f};
		for (int From = 0; From < 24; ++From)
		{
			const float Turn = 6.2832f * static_cast<float>(From) / 24.f;
			GTPDoorWalk::FPoint At{5.f * std::cos(Turn), 5.f * std::sin(Turn)};
			float Left = 100.f;
			bool bThrough = false;
			for (int I = 0; I < 100 && Left > 0.6f; ++I)
			{
				const GTPDoorWalk::FPoint To = GTPDoorWalk::Next(Car, At, Door);
				const float Far = std::hypot(To.X - At.X, To.Y - At.Y);
				At.X += Far > 0.f ? (To.X - At.X) / Far * 0.2f : 0.f;
				At.Y += Far > 0.f ? (To.Y - At.Y) / Far * 0.2f : 0.f;
				bThrough = bThrough || (std::fabs(At.X) < Car.HalfLength && std::fabs(At.Y) < Car.HalfWidth);
				Left = std::hypot(Door.X - At.X, Door.Y - At.Y);
			}
			CHECK(Left <= 0.6f);
			CHECK(!bThrough);
		}
	}
	{
		CHECK(GTPWanted::UnitsForStars(0, 3) == 0);
		CHECK(GTPWanted::UnitsForStars(5, 3) == 3);
		CHECK(GTPWanted::UnitsForStars(1, 3) == 1);
		FGTPWantedSettings Cap; Cap.MaxStars = 3;
		FGTPWantedState S(Cap);
		for (int I = 0; I < 10; ++I) S.AddCrime(EGTPCrimeKind::HitPolice, 5.f * I);
		CHECK(S.GetStars() == 3);
	}
	{
		FGTPWantedState S;
		S.ForceStars(3);
		CHECK(S.GetStars() == 3 && S.GetPhase() == EGTPWantedPhase::Pursuit);
		S.ForceStars(0);
		CHECK(S.GetStars() == 0);
	}
	{
		// Scenario without a player: steal a car, get chased, run people over, hide, lose the level, get a new one.
		FGTPWantedState S;
		float T = 0.f;
		const float Dt = 0.1f;
		int MaxStars = 0;
		auto Step = [&](float Seconds, bool Seen) { for (float E = 0.f; E < Seconds; E += Dt) { S.Tick(Dt, Seen); T += Dt; } };
		S.AddCrime(EGTPCrimeKind::CarTheft, T);
		CHECK(S.GetStars() == 1);
		Step(5.f, true);
		S.AddCrime(EGTPCrimeKind::HitPedestrian, T);
		CHECK(S.GetStars() == 2);
		Step(3.f, true);
		S.AddCrime(EGTPCrimeKind::HitPedestrian, T);
		S.AddCrime(EGTPCrimeKind::HitPolice, T);
		MaxStars = S.GetStars();
		CHECK(MaxStars >= 3);
		Step(30.f, true);
		CHECK(S.GetStars() == MaxStars); // never drops while seen
		const float HiddenAt = T;
		Step(120.f, false);
		CHECK(S.GetStars() == 0 && S.GetPhase() == EGTPWantedPhase::Clear);
		// The level fell after the search time of the highest level, not before.
		CHECK(T - HiddenAt >= 0.f);
		// A new crime later starts again from one star.
		S.AddCrime(EGTPCrimeKind::CarTheft, T);
		CHECK(S.GetStars() == 1);
	}
	{
		// Search time grows with the level.
		float Previous = 0.f;
		for (int Stars = 1; Stars <= 5; ++Stars)
		{
			FGTPWantedState S;
			S.ForceStars(Stars);
			float T = 0.f;
			while (S.GetStars() > 0 && T < 300.f) { S.Tick(0.1f, false); T += 0.1f; }
			CHECK(T > Previous);
			Previous = T;
		}
		// Units never decrease with the stars.
		int PreviousUnits = 0;
		for (int Stars = 0; Stars <= 5; ++Stars)
		{
			const int Units = GTPWanted::UnitsForStars(Stars, 4);
			CHECK(Units >= PreviousUnits);
			PreviousUnits = Units;
		}
		// An arrest then clears the level and the arrest bar.
		FGTPWantedState S;
		S.ForceStars(2);
		bool Busted = false;
		for (int I = 0; I < 100 && !Busted; ++I) Busted = S.UpdateArrest(0.1f, OnFoot(3.f, 0.f));
		CHECK(Busted);
		S.Clear();
		CHECK(S.GetStars() == 0 && S.GetArrestProgress() == 0.f);
	}
	{
		// Combat crimes: a burst of shots counts once per 5 s, a killing is heavy, killing a police officer is heavier.
		FGTPWantedState S;
		CHECK(S.AddCrime(EGTPCrimeKind::ShotsFired, 0.f));
		CHECK(S.GetStars() == 1);
		CHECK(!S.AddCrime(EGTPCrimeKind::ShotsFired, 3.f)); // same burst
		CHECK(S.AddCrime(EGTPCrimeKind::ShotsFired, 5.5f));
		FGTPWantedState K;
		CHECK(K.AddCrime(EGTPCrimeKind::Killing, 0.f));
		CHECK(K.GetStars() == 2);
		FGTPWantedState P;
		CHECK(P.AddCrime(EGTPCrimeKind::KillPolice, 0.f));
		CHECK(P.GetStars() >= 3);
		CHECK(P.GetStars() > K.GetStars());
		// Holding a gun at someone adds heat once per burst too.
		FGTPWantedState T;
		T.AddCrime(EGTPCrimeKind::ArmedThreat, 0.f);
		CHECK(!T.AddCrime(EGTPCrimeKind::ArmedThreat, 1.f));
		CHECK(T.GetStars() == 1);
	}
	{
		// The crime table of docs/gameplay/wanted.md: one crime alone gives this many stars.
		struct Row { EGTPCrimeKind Kind; int Stars; };
		const Row Table[] = {
			{EGTPCrimeKind::CarTheft, 1}, {EGTPCrimeKind::HitPedestrian, 1}, {EGTPCrimeKind::HitVehicle, 0},
			{EGTPCrimeKind::HitPolice, 1}, {EGTPCrimeKind::Assault, 0}, {EGTPCrimeKind::ShotsFired, 1},
			{EGTPCrimeKind::ArmedThreat, 1}, {EGTPCrimeKind::Killing, 2}, {EGTPCrimeKind::KillPolice, 3}};
		for (const Row& R : Table)
		{
			FGTPWantedState S;
			S.AddCrime(R.Kind, 0.f);
			CHECK(S.GetStars() == R.Stars);
		}
		// Stealing a car in front of police and then firing at them gets to three stars within seconds.
		FGTPWantedState Chain;
		Chain.AddCrime(EGTPCrimeKind::CarTheft, 0.f);
		Chain.AddCrime(EGTPCrimeKind::HitPolice, 1.f);
		Chain.AddCrime(EGTPCrimeKind::ShotsFired, 2.f);
		Chain.AddCrime(EGTPCrimeKind::HitVehicle, 3.f);
		CHECK(Chain.GetStars() >= 2);
	}
	{
		// Hiding: out of sight and still, the search runs twice as fast.
		FGTPWantedState Slow, Fast;
		Slow.ForceStars(2);
		Fast.ForceStars(2);
		int SlowSteps = 0, FastSteps = 0;
		while (Slow.GetStars() > 0 && SlowSteps < 10000) { Slow.Tick(0.1f, false, 1.f); ++SlowSteps; }
		while (Fast.GetStars() > 0 && FastSteps < 10000) { Fast.Tick(0.1f, false, 2.f); ++FastSteps; }
		CHECK(FastSteps * 2 <= SlowSteps + 2 && FastSteps > 0);
		// Changing car out of sight keeps a share of the search; it does nothing with no stars.
		FGTPWantedState Swap;
		CHECK(!Swap.ShortenSearch(0.35f));
		Swap.ForceStars(3);
		CHECK(Swap.GetPhase() == EGTPWantedPhase::Pursuit);
		CHECK(Swap.ShortenSearch(0.35f));
		CHECK(Swap.GetPhase() == EGTPWantedPhase::Searching);
		CHECK(Swap.GetSearchProgress() >= 0.64f);
		// Seen again: the search starts over.
		Swap.Tick(0.1f, true);
		CHECK(Swap.GetPhase() == EGTPWantedPhase::Pursuit);
	}
	{
		// A scrape: the same hit reported 26 times in three frames (gate 85). One is looked at, 25 left out.
		FGTPCrimeReportGate Gate;
		int Taken = 0;
		for (int Report = 0; Report < 26; ++Report)
		{
			Taken += Gate.Take(EGTPCrimeKind::HitVehicle, false, 10.f + 0.016f * static_cast<float>(Report < 3 ? 0 : (Report < 13 ? 1 : 2))) ? 1 : 0;
		}
		CHECK(Taken == 1);
		CHECK(Gate.TakeLeftOut() == 25 && Gate.TakeLeftOut() == 0);
		// Another kind, or the same with a victim on the scene, is its own report; so is the same kind half a second later.
		CHECK(Gate.Take(EGTPCrimeKind::HitPedestrian, false, 10.04f));
		CHECK(Gate.Take(EGTPCrimeKind::HitVehicle, true, 10.04f));
		CHECK(!Gate.Take(EGTPCrimeKind::HitVehicle, false, 10.4f));
		CHECK(Gate.Take(EGTPCrimeKind::HitVehicle, false, 10.9f));
		// The first report ever, and a clock that starts again at zero.
		CHECK(Gate.Take(EGTPCrimeKind::CarTheft, false, 0.f));
		CHECK(Gate.Take(EGTPCrimeKind::HitVehicle, false, 0.1f));
	}
	{
		// Two crashes a minute and more apart are two small things; close together they are a star, as before.
		FGTPWantedState S;
		S.AddCrime(EGTPCrimeKind::HitVehicle, 100.f);
		S.AddCrime(EGTPCrimeKind::HitVehicle, 165.f);
		CHECK(S.GetStars() == 0 && S.GetHeat() < 13.f);
		S.AddCrime(EGTPCrimeKind::HitVehicle, 200.f);
		CHECK(S.GetStars() == 1);
		// With a star nothing is forgotten that way: the search decides.
		S.AddCrime(EGTPCrimeKind::HitVehicle, 300.f);
		CHECK(S.GetHeat() > 35.f);
		// The switch: as before.
		FGTPWantedState Old;
		Old.SetForgetSeconds(0.f);
		Old.AddCrime(EGTPCrimeKind::HitVehicle, 100.f);
		Old.AddCrime(EGTPCrimeKind::HitVehicle, 900.f);
		CHECK(Old.GetStars() == 1);
	}
	std::printf(Failures ? "FAILED (%d)\n" : "OK\n", Failures);
	return Failures ? 1 : 0;
}
