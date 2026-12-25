// People do not all do the same thing at the same moment (GTPNature.h).
//   g++ -std=c++17 -O2 -Wall -Wextra -IGranTheftPraline/Source/GranTheftPraline/Public tools/pedestrians/nature_test.cpp -o /tmp/nature_test

#include "GTPBodySpace.h"
#include "GTPGait.h"
#include "GTPNature.h"

#include <algorithm>
#include <cstdio>
#include <set>
#include <vector>

namespace
{
int Failures = 0;

void Check(bool bGood, const char* What, double Value)
{
	std::printf("%s %s (%.3f)\n", bGood ? "ok  " : "FAIL", What, Value);
	Failures += bGood ? 0 : 1;
}

struct FPerson
{
	GTPWalk::FWalker Walker;
	GTPNature::FAct Act;
	GTPNature::ENature Nature = GTPNature::ENature::Quiet;
	GTPNature::EDo Did = GTPNature::EDo::None;
	float Moved = -1.f;
	GTPWalk::FPoint Start;
};
} // namespace

int main()
{
	using namespace GTPNature;
	// One long walkway, people every 60 cm, all walking the same way.
	GTPWalk::FGraph Street;
	GTPWalk::FEdge Edge;
	Edge.NodeA = 0;
	Edge.NodeB = 1;
	Edge.Width = 400.f;
	Edge.Points = {{0.f, 0.f}, {60000.f, 0.f}};
	Street.Edges.push_back(Edge);
	Street.Finalize();
	GTPWalk::FSettings Settings;
	Settings.PauseChancePerSecond = 0.f; // as in the crowd

	int Shares[Natures] = {0, 0, 0, 0, 0};
	for (int Index = 0; Index < 1000; ++Index)
	{
		// As the crowd gives them out.
		const float Own = 0.31f + 0.6180340f * static_cast<float>(Index);
		++Shares[static_cast<int>(NatureOf(Own - std::floor(Own)))];
	}
	const float Wanted[Natures] = {0.34f, 0.26f, 0.10f, 0.13f, 0.17f};
	double Off = 0.0;
	for (int Index = 0; Index < Natures; ++Index)
	{
		Off = std::max(Off, std::fabs(Shares[Index] / 1000.0 - Wanted[Index]));
	}
	Check(Off < 0.03, "the natures are given out as they should be (share off at most)", Off);

	GTPWalk::FRng Rng(9u);
	const auto Happens = [&](EEvent Event, float Within, float Seconds, bool bTwice = false)
	{
		std::vector<FPerson> People(100);
		const GTPWalk::FPoint Where{30000.f, 0.f};
		for (std::size_t Index = 0; Index < People.size(); ++Index)
		{
			FPerson& P = People[Index];
			const float Own = 0.31f + 0.6180340f * static_cast<float>(Index);
			P.Nature = NatureOf(Own - std::floor(Own));
			P.Walker.Edge = 0;
			P.Walker.S = Where.X - Within + 2.f * Within * (static_cast<float>(Index) + 0.5f) / 100.f;
			GTPWalk::FPoint Way;
			GTPWalk::Locate(Street, P.Walker, P.Start, Way);
		}
		const float Dt = 1.f / 60.f;
		for (int Frame = 0; Frame < static_cast<int>(Seconds * 60.f); ++Frame)
		{
			for (FPerson& P : People)
			{
				GTPWalk::FPoint At, Way;
				GTPWalk::Locate(Street, P.Walker, At, Way);
				if (Frame == 0 || (bTwice && Frame == 40))
				{
					Tell(P.Act, P.Walker, Event, P.Nature, Where, GTPWalk::Distance(At, Where), false, Rng.Next(), Rng.Next());
				}
				const EDo Was = P.Act.Do;
				const EWent Went = Go(Street, P.Act, P.Walker, At, Where, Dt, Settings);
				if (P.Moved < 0.f && (Went == EWent::Began || Went == EWent::RanOff))
				{
					P.Moved = static_cast<float>(Frame) * Dt;
					P.Did = Was;
				}
				GTPWalk::Step(Street, P.Walker, Dt, Rng, Settings, false, false, nullptr);
			}
		}
		return People;
	};
	const auto Count = [](const std::vector<FPerson>& People, EDo Do)
	{
		return static_cast<int>(std::count_if(People.begin(), People.end(), [Do](const FPerson& P) { return P.Did == Do; }));
	};
	const auto Kinds = [](const std::vector<FPerson>& People)
	{
		std::set<int> Seen;
		for (const FPerson& P : People)
		{
			Seen.insert(static_cast<int>(P.Did));
		}
		return static_cast<int>(Seen.size());
	};
	const auto Spread = [](const std::vector<FPerson>& People)
	{
		// The most who begin within the same tenth of a second.
		int Most = 0;
		for (const FPerson& P : People)
		{
			Most = std::max(Most, P.Moved < 0.f ? 0 : static_cast<int>(std::count_if(People.begin(), People.end(),
				[&P](const FPerson& O) { return O.Moved >= P.Moved && O.Moved < P.Moved + 0.1f; })));
		}
		return Most;
	};

	// A shot: everybody but the frozen is gone in the end, and not all in one frame.
	{
		const std::vector<FPerson> People = Happens(EEvent::Shot, 3000.f, 6.f);
		int Near = 0, Stayed = 0, Frozen = 0;
		for (const FPerson& P : People)
		{
			GTPWalk::FPoint At, Way;
			GTPWalk::Locate(Street, P.Walker, At, Way);
			Frozen += P.Nature == ENature::Frozen ? 1 : 0;
			const bool bAway = std::fabs(At.X - 30000.f) > std::fabs(P.Start.X - 30000.f) + 300.f;
			Stayed += P.Nature != ENature::Frozen && !bAway ? 1 : 0;
			Near += std::fabs(At.X - 30000.f) < 600.f && P.Nature != ENature::Frozen ? 1 : 0;
		}
		Check(Stayed == 0, "a shot: six seconds later all but the frozen have run further off (who has not)", Stayed);
		Check(Near == 0, "...and nobody but them is within 6 m of it", Near);
		Check(Count(People, EDo::Cower) == Frozen && Frozen > 5, "...they crouch", Frozen);
		Check(Count(People, EDo::Look) >= 10, "...some looked first", Count(People, EDo::Look));
		Check(Spread(People) <= 40, "...the most who start within the same tenth of a second, of 100", Spread(People));
	}
	// Two shots: nobody goes on looking.
	{
		const std::vector<FPerson> People = Happens(EEvent::Shot, 3000.f, 2.2f, true);
		int Looks = 0;
		for (const FPerson& P : People)
		{
			Looks += P.Walker.FleeTimeLeft <= 0.f && P.Nature != ENature::Frozen ? 1 : 0;
		}
		Check(Looks == 0, "two shots: nobody goes on looking (who does)", Looks);
	}
	struct FCase
	{
		EEvent Event;
		float Within;
		const char* What;
	};
	for (const FCase& Case : {FCase{EEvent::Crash, 2000.f, "a crash"}, FCase{EEvent::RunOver, 2500.f, "somebody run over"}, FCase{EEvent::Theft, 2000.f, "a car taken from its driver"},
			 FCase{EEvent::Fight, 1800.f, "a fight"}, FCase{EEvent::HardBump, 60.f, "the player runs into him"},
			 FCase{EEvent::Struck, 60.f, "the player hits him"}, FCase{EEvent::Gun, 900.f, "a gun in his hand"}})
	{
		const std::vector<FPerson> People = Happens(Case.Event, Case.Within, 20.f);
		std::printf("     %s: run %d, hurry %d, look %d, film %d, call %d, protest %d, crouch %d, walk on %d\n", Case.What, Count(People, EDo::Run), Count(People, EDo::Hurry),
			Count(People, EDo::Look), Count(People, EDo::Film), Count(People, EDo::Call), Count(People, EDo::Protest), Count(People, EDo::Cower), Count(People, EDo::None));
		Check(Kinds(People) >= 3, "...at least three things are seen", Kinds(People));
		int Stuck = 0;
		for (const FPerson& P : People)
		{
			Stuck += P.Act.IsOn() || P.Walker.Pause > 0.f ? 1 : 0;
		}
		Check(Stuck == 0 || Case.Event == EEvent::RunOver, "...and twenty seconds later all have gone on (who has not)", Stuck);
	}
	// A gun in his hand: seen soon from near, later from afar, never behind one's back.
	{
		const auto After = [&Rng](float Away, float Side)
		{
			double Sum = 0.0;
			for (int Each = 0; Each < 400; ++Each)
			{
				int Look = 1;
				for (; Look < 80 && !SeesGun(Away, Side, Rng.Next()); ++Look)
				{
				}
				Sum += Look * static_cast<double>(GunLook) / 400.0;
			}
			return Sum;
		};
		Check(After(150.f, 20.f) < 0.6, "a gun 1.5 m before him is seen (seconds)", After(150.f, 20.f));
		Check(After(850.f, 20.f) > 0.6 && After(850.f, 20.f) < 2.0, "...8.5 m away later", After(850.f, 20.f));
		Check(After(150.f, 120.f) > 19.0 && After(950.f, 0.f) > 19.0, "...behind his back or further, never", After(150.f, 120.f));
	}
	// What comes first.
	{
		FPerson P;
		P.Walker.Edge = 0;
		P.Walker.S = 30000.f;
		Check(Tell(P.Act, P.Walker, EEvent::Bump, ENature::Bold, {30050.f, 0.f}, 50.f, false, 0.5f, 0.5f), "bumped into, the bold complains", 0.0);
		Check(P.Act.Do == EDo::Protest && P.Act.bAtPlayer, "...to the player", 0.0);
		Check(!Tell(P.Act, P.Walker, EEvent::Panic, ENature::Bold, {0.f, 0.f}, 500.f, false, 0.5f, 0.5f), "...and somebody who runs past does not stop him", 0.0);
		Check(Tell(P.Act, P.Walker, EEvent::Shot, ENature::Bold, {30500.f, 0.f}, 500.f, false, 0.5f, 0.5f) && P.Act.Do == EDo::Run, "...a shot does", 0.0);
		P.Act = FAct();
		P.Walker.Pause = 60.f;
		P.Walker.PauseKind = GTPWalk::EPause::HandsUp;
		Check(!Tell(P.Act, P.Walker, EEvent::Shot, ENature::Timid, {30500.f, 0.f}, 500.f, false, 0.5f, 0.5f), "held up, he does not move for a shot of somebody else", 0.0);
		P.Walker.Pause = 0.f;
		P.Walker.PauseKind = GTPWalk::EPause::None;
		Check(!Tell(P.Act, P.Walker, EEvent::RunOver, ENature::Curious, {30500.f, 0.f}, 500.f, true, 0.5f, 0.5f), "nobody stops to film in the middle of the road", 0.0);
	}
	// The bold hits back. The player stays, steps back three metres, or runs off; 4 m of pavement, fists for 20 s.
	for (int Case = 0; Case < 3; ++Case)
	{
		FPerson P;
		P.Walker.Edge = 0;
		P.Walker.S = 30000.f;
		P.Walker.bForward = Case != 1;
		GTPWalk::FPoint Way, At, Was;
		GTPWalk::Locate(Street, P.Walker, Was, Way);
		GTPWalk::FPoint Player{30080.f, 40.f};
		Tell(P.Act, P.Walker, EEvent::Struck, ENature::Bold, Player, 90.f, false, 0.5f, 0.5f);
		int Hits = 0, Reached = 0, Lefts = 0, HitsAfter = 0;
		float Fastest = 0.f, Widest = 0.f, FistStep = 0.f, Fist = 0.f, Nearest = 1000.f;
		const float Dt = 1.f / 60.f;
		for (int Frame = 0; Frame < 1200; ++Frame)
		{
			if (Frame == 240 && Case > 0)
			{
				Player = Case == 1 ? GTPWalk::FPoint{30380.f, 130.f} : GTPWalk::FPoint{31500.f, 0.f};
			}
			const EWent Went = Go(Street, P.Act, P.Walker, Was, Player, Dt, Settings);
			GTPWalk::Step(Street, P.Walker, Dt, Rng, Settings, false, false, nullptr);
			GTPWalk::Locate(Street, P.Walker, At, Way);
			if (Went == EWent::Hits)
			{
				++Hits;
				HitsAfter += Frame >= 240 ? 1 : 0;
				Lefts += P.Act.bLeft ? 1 : 0;
				Reached += GTPWalk::Distance(At, Player) <= FBlows().Reach ? 1 : 0;
			}
			if (P.Act.Do == EDo::Fight)
			{
				Fastest = std::max(Fastest, GTPWalk::Distance(At, Was) / Dt);
				Nearest = std::min(Nearest, GTPWalk::Distance(At, Player));
				Widest = std::max(Widest, std::fabs(At.Y));
				FistStep = std::max(FistStep, std::fabs(P.Act.FistOut() - Fist));
			}
			Fist = P.Act.FistOut();
			Was = At;
		}
		std::printf("     the player %s: %d blows, %d of them on him, %d with the left\n", Case == 0 ? "stays" : Case == 1 ? "steps back" : "runs off", Hits, Reached, Lefts);
		Check(Hits >= (Case == 2 ? 1 : 5) && Reached == Hits && Lefts > 0 && Lefts < Hits, "the bold hits back, with both hands, when he is near enough", Hits);
		Check(Case == 0 || (Case == 1) == (HitsAfter > 0), "...he comes after who steps back, not after who runs", HitsAfter);
		Check(Fastest < 260.f && Widest <= 200.f && Nearest > 60.f, "...at a walk, on his pavement, not into him (cm/s)", Fastest);
		Check(FistStep < 0.14f, "...his fist does not jump", FistStep);
		Check(!P.Act.IsOn() && P.Walker.Pause <= 0.f, "...and he goes on in the end", 0.0);
	}
	{
		FPerson P;
		P.Walker.Edge = 0;
		P.Walker.S = 30000.f;
		const GTPWalk::FPoint Player{30080.f, 0.f};
		int Blows = 0;
		float FistStep = 0.f, Fist = 0.f;
		for (int Frame = 0; Frame < 600 && P.Walker.FleeTimeLeft <= 0.f; ++Frame)
		{
			Blows += Frame % 67 == 0 && Tell(P.Act, P.Walker, EEvent::Struck, ENature::Bold, Player, 80.f, false, 0.5f, 0.5f) ? 1 : 0;
			Go(Street, P.Act, P.Walker, {30000.f, 0.f}, Player, 1.f / 60.f, Settings);
			FistStep = std::max(FistStep, P.Act.Do == EDo::Fight ? std::fabs(P.Act.FistOut() - Fist) : 0.f);
			Fist = P.Act.FistOut();
		}
		Check(Blows == FBlows().Enough + 1 && P.Walker.FleeTimeLeft > 0.f, "hit five times, he has had enough and runs", Blows);
		Check(FistStep < 0.14f, "...a blow taken while his own goes out does not make it jump", FistStep);
		P = FPerson();
		P.Walker.Edge = 0;
		P.Walker.S = 30000.f;
		Check(Tell(P.Act, P.Walker, EEvent::Struck, ENature::Bold, Player, 80.f, true, 0.5f, 0.5f) && P.Act.Do == EDo::Run, "hit on a crossing, even the bold runs", 0.0);
	}
	// Hit while he walked up to the player: seen in game on 25 December, nine blows back out of nine beside him, for he
	// finished his step into the player, was drawn pushed aside of him, and turned to him from where he was not.
	for (const bool bAsBefore : {true, false})
	{
		int Hits = 0, Met = 0;
		float Nearest = 1000.f, MostSide = 0.f;
		for (int Way = 0; Way < 12; ++Way)
		{
			FPerson P;
			P.Walker.Edge = 0;
			P.Walker.S = 30000.f;
			P.Walker.Pace = 1.f;
			P.Walker.SpeedScale = 1.3f; // the quicker ones
			// The player before him, a little to one side, and as near as the step of his punch leaves him.
			const GTPWalk::FPoint Player{30045.f + 7.f * static_cast<float>(Way % 6), Way < 6 ? 6.f : -14.f};
			GTPBodySpace::FSettings Room;
			std::vector<GTPBodySpace::FBody> Bodies(1);
			GTPBodySpace::FPlayer Hero;
			Hero.bHere = true;
			Hero.X = Player.X;
			Hero.Y = Player.Y;
			GTPWalk::FSettings Eased = Settings;
			Eased.bPurpose = Eased.bBrake = true;
			GTPWalk::FRng Rng(static_cast<unsigned>(Way + 1));
			Tell(P.Act, P.Walker, EEvent::Struck, ENature::Bold, Player, 85.f, false, 0.5f, 0.5f);
			P.Walker.Pace = bAsBefore ? 1.f : P.Walker.Pace;
			GTPWalk::Freeze(P.Walker, Player, 5.f, GTPWalk::EPause::Gawk);
			float Yaw = 0.f;
			const float Dt = 1.f / 60.f;
			for (int Frame = 0; Frame < 420; ++Frame)
			{
				GTPBodySpace::FBody& Body = Bodies[0];
				GTPWalk::FPoint At, Along;
				GTPWalk::Locate(Street, P.Walker, At, Along);
				const GTPWalk::FPoint Beside{Body.PushX, Body.PushY};
				const GTPWalk::FPoint Seen{At.X + Beside.X, At.Y + Beside.Y};
				if (Go(Street, P.Act, P.Walker, bAsBefore ? At : Seen, Player, Dt, Eased) == EWent::Hits)
				{
					float Side = 0.f;
					++Hits;
					Met += Meets(Seen, Yaw, Player, FBlows(), nullptr, &Side) ? 1 : 0;
					MostSide = std::max(MostSide, std::fabs(Side));
				}
				GTPWalk::Step(Street, P.Walker, Dt, Rng, Eased, false);
				GTPWalk::Locate(Street, P.Walker, At, Along);
				const GTPWalk::FPoint To = GTPWalk::Facing(Street, P.Walker, bAsBefore ? GTPWalk::FPoint() : Beside);
				Yaw = GTPGait::TurnTo(Yaw, std::atan2(To.Y, To.X) * 57.29578f, Dt, 4.f, 170.f);
				Body.X = At.X;
				Body.Y = At.Y;
				Body.PlayerGap = !bAsBefore && P.Act.Do == EDo::Fight && !P.Act.IsWaiting() ? FBlows().Room : 0.f;
				GTPBodySpace::Step(Bodies, Hero, Dt, Room);
				if (Frame > 60)
				{
					Nearest = std::min(Nearest, std::hypot(At.X + Body.PushX - Player.X, At.Y + Body.PushY - Player.Y));
				}
			}
		}
		std::printf("     hit on his way to the player, %s: %d blows back, %d meet him, %.0f degrees off at most, %.0f cm from him at the nearest\n", bAsBefore ? "as before" : "now", Hits, Met, MostSide, Nearest);
		Check(bAsBefore ? Met < Hits : (Hits > 40 && Met == Hits && MostSide < 25.f && Nearest > FBlows().Room - 4.f), "...his blows meet the player, at arm's length", Met);
	}
	{
		int Wrong = 0;
		float Furthest = 0.f;
		for (int Index = 0; Index < 1000; ++Index)
		{
			const float Own = static_cast<float>(Index) / 1000.f;
			for (const ENature Nature : {ENature::Timid, ENature::Quiet, ENature::Frozen, ENature::Bold, ENature::Curious})
			{
				const float Other = OwnWith(Nature, Own);
				Wrong += NatureOf(Other) != Nature ? 1 : 0;
				Furthest = std::max(Furthest, std::fabs(Other - Own));
			}
		}
		Check(Wrong == 0 && Furthest < 0.0111f, "anybody can be given any nature, and stays nearly who he is", Furthest);
	}
	std::printf(Failures == 0 ? "nature_test: all good\n" : "nature_test: %d FAILED\n", Failures);
	return Failures == 0 ? 0 : 1;
}
