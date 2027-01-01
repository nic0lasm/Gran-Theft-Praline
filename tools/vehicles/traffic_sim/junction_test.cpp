// Checks, outside Unreal, of who crosses a junction (GTPDriveLogic.h) and of the lanes the traffic keeps off
// (GTPTrafficHeld.h): g++ -std=c++17 -I <Public> junction_test.cpp
#include "GTPClearWay.h"
#include "GTPDriveLogic.h"
#include "GTPTrafficHeld.h"
#include "GTPTrafficLights.h"
#include "GTPTrafficRoom.h"

#include <cstdio>
#include <vector>

static int Failures = 0;

static void Check(bool bOk, const char* What)
{
	std::printf("%s %s\n", bOk ? "ok  " : "FAIL", What);
	Failures += bOk ? 0 : 1;
}

int main()
{
	// --- The lanes kept clear before a place (GTPClearWay.h) ---
	{
		// 0 -> 1 -> 2 (the place, 20 m in) -> 3 -> 0; 4 -> 1; 5 -> 3; 6 -> 6.
		const std::vector<GTPClearWay::FLane> Lanes = {{80.f, {1}}, {50.f, {2}}, {70.f, {3}}, {30.f, {0}}, {10.f, {1, 9}}, {40.f, {3}}, {5.f, {6}}};
		Check(GTPClearWay::LanesBefore(Lanes, 2, 20.f, 20.f) == std::vector<int>({2}), "over 20 m: the lane of the place");
		Check(GTPClearWay::LanesBefore(Lanes, 2, 20.f, 60.f) == std::vector<int>({1, 2}), "over 60 m: the one before it too");
		Check(GTPClearWay::LanesBefore(Lanes, 2, 20.f, 100.f) == std::vector<int>({0, 1, 2, 4}), "over 100 m: both that lead into that one");
		Check(GTPClearWay::LanesBefore(Lanes, 2, 20.f, 500.f) == std::vector<int>({0, 1, 2, 3, 4, 5}), "a long way goes round the block and ends");
		Check(GTPClearWay::LanesBefore(Lanes, 2, 20.f, 0.f).empty() && GTPClearWay::LanesBefore(Lanes, -1, 0.f, 50.f).empty(), "nothing asked, or no lane there: none");
	}

	// --- A junction: the cars of one lane follow each other through, the others wait ---
	{
		FGTPJunctionTable Table;
		Check(Table.TryClaim(-1, 1, 5), "no junction at the end of a lane: always free");
		Check(Table.TryClaim(7, 1, 10), "the first car takes the junction");
		Check(Table.TryClaim(7, 1, 10), "and keeps it when it asks again");
		Check(Table.TryClaim(7, 2, 10) && Table.NumCrossing(7) == 2 && Table.NumFollowed() == 1, "the car behind it on the same lane follows it through");
		Check(!Table.TryClaim(7, 3, 20), "a car of another lane waits");
		Check(Table.TryClaim(7, 4, 10) && Table.TryClaim(7, 5, 10) && Table.TryClaim(7, 6, 10), "three more cars of the first lane get through once it waits");
		Check(!Table.TryClaim(7, 8, 10), "the fourth does not");
		for (const int Car : {1, 2, 4, 5, 6})
		{
			Table.Release(7, Car);
		}
		Check(Table.NumCrossing(7) == 0, "the junction empties");
		Check(!Table.TryClaim(7, 8, 10), "the lane that just had it lets the other go first");
		Check(Table.TryClaim(7, 3, 20), "the car that waited takes it");
		Check(!Table.TryClaim(7, 8, 10), "and the first lane waits in its turn");
		Table.ReleaseAll(3);
		Check(Table.TryClaim(7, 8, 10), "then goes");
	}
	for (const bool bInTurn : {false, true})
	{
		// Nobody comes to take its turn: the lane is not kept waiting.
		FGTPJunctionTable Table;
		Table.bInTurn = bInTurn;
		Table.TryClaim(7, 1, 10);
		Table.TryClaim(7, 3, 20);
		Table.Release(7, 1);
		int Asks = 0;
		while (!Table.TryClaim(7, 2, 10) && Asks < 1000)
		{
			++Asks;
		}
		Check(Asks == (bInTurn ? Table.InTurnAsks : Table.YieldAsks), "the car that waited has gone: the lane takes the junction again after a moment");
	}
	{
		// Three streets that never empty; the third one's cars are far from the player and decide four times a second.
		// 25 December: a car stood 73 s before a junction "in use".
		auto LongestWait = [](bool bInTurn)
		{
			FGTPJunctionTable Table;
			Table.bInTurn = bInTurn;
			int Car[3] = {1, 2, 3}, Wait[3] = {0, 0, 0}, Cross[3] = {0, 0, 0}, Longest = 0, Next = 4;
			for (int Tick = 0; Tick < 60 * 600; ++Tick)
			{
				for (int Lane = 0; Lane < 3; ++Lane)
				{
					if (Cross[Lane] > 0)
					{
						// Three seconds to cross, then the next car is at the line.
						if (--Cross[Lane] == 0)
						{
							Table.Release(7, Car[Lane]);
							Car[Lane] = Next++;
							Wait[Lane] = 0;
						}
						continue;
					}
					++Wait[Lane];
					Longest = Wait[Lane] > Longest ? Wait[Lane] : Longest;
					if ((Lane < 2 || Tick % 15 == 0) && Table.TryClaim(7, Car[Lane], Lane + 10))
					{
						Cross[Lane] = 180;
					}
				}
			}
			return Longest / 60;
		};
		const int Before = LongestWait(false), After = LongestWait(true);
		std::printf("     three busy streets: longest wait %d s, in turn %d s\n", Before, After);
		Check(Before > 60 && After <= 15, "the street that has waited longest goes first");
	}
	{
		FGTPJunctionTable Table;
		Table.bPlatoons = false;
		Check(Table.TryClaim(7, 1, 10) && !Table.TryClaim(7, 2, 10), "-TrafficJunctionFollow=0: one car at a time, as until gate 106");
		Table.Release(7, 1);
		Check(Table.TryClaim(7, 2, 10), "and the next one as soon as it is free");
	}
	{
		FGTPJunctionTable Table;
		Check(Table.TryClaim(7, 1) && !Table.TryClaim(7, 2), "a caller that names no lane gets one car at a time");
	}

	// --- A car that stands in a queue before a junction gives it back ---
	{
		FGTPJunctionTable Table;
		FGTPJunctionClaims Queued, Crossing;
		const FGTPDrivePoint End{0.f, 0.f};
		// 8 m before the end of its lane, slow: it asks for the junction and gets it.
		Check(Queued.Update(Table, 1, 7, End, -8.f, 0.f, 2.f, 3.5f, 0.f, 10, false) < 0.f && Table.NumCrossing(7) == 1, "a car that comes up to a junction takes it");
		Check(Crossing.Update(Table, 2, 7, {0.f, 0.f}, 0.f, -8.f, 2.f, 3.5f, 0.f, 20, false) >= 0.f, "a car of the other street gets a stop line");
		// It stops behind the queue of its own way: 1 s, it still holds; past HeldUpSeconds, it gives the junction back.
		Check(Queued.Update(Table, 1, 7, End, -6.f, 0.f, 0.f, 3.5f, 1.f, 10, true) < 0.f && Table.NumCrossing(7) == 1, "stopped 1 s behind a queue it keeps it");
		Check(Queued.Update(Table, 1, 7, End, -6.f, 0.f, 0.f, 3.5f, 2.5f, 10, true) < 0.f && Table.NumCrossing(7) == 0 && Table.NumGivenBack() == 1,
			"stopped 2.5 s behind a queue it gives it back");
		Check(Crossing.Update(Table, 2, 7, {0.f, 0.f}, 0.f, -8.f, 0.f, 3.5f, 3.f, 20, false) < 0.f, "and the car of the other street crosses");
		Check(Queued.Update(Table, 1, 7, End, -6.f, 0.f, 0.f, 3.5f, 9.f, 10, true) < 0.f && Table.NumGivenBack() == 1, "it does not ask while it stands (and is counted once)");
		// The queue moves: it asks again, and waits for the car that crosses.
		Check(Queued.Update(Table, 1, 7, End, -6.f, 0.f, 0.5f, 3.5f, 0.f, 10, true) >= 0.f, "it moves again: it asks, and waits for the one that crosses");
		Crossing.Clear(Table, 2);
		Check(Queued.Update(Table, 1, 7, End, -6.f, 0.f, 0.5f, 3.5f, 0.f, 10, false) < 0.f && Table.NumCrossing(7) == 1, "then takes the junction");
	}
	{
		FGTPJunctionTable Table;
		FGTPJunctionClaims Queued;
		Queued.HeldUpSeconds = -1.f;
		Queued.Update(Table, 1, 7, {0.f, 0.f}, -8.f, 0.f, 2.f, 3.5f, 0.f, 10, false);
		Queued.Update(Table, 1, 7, {0.f, 0.f}, -6.f, 0.f, 0.f, 3.5f, 60.f, 10, true);
		Check(Table.NumCrossing(7) == 1, "HeldUpSeconds < 0: a car in a queue keeps its junction, as until gate 106");
	}
	{
		// A car stopped at the line by the junction itself (taken by another) is not behind something: it goes on asking.
		FGTPJunctionTable Table;
		FGTPJunctionClaims First, Second;
		First.Update(Table, 1, 7, {0.f, 0.f}, -8.f, 0.f, 2.f, 3.5f, 0.f, 10, false);
		Check(Second.Update(Table, 2, 7, {0.f, 0.f}, 0.f, -5.f, 0.f, 3.5f, 20.f, 20, false) >= 0.f, "a car that waits for the junction itself goes on asking for it");
	}

	// --- Lanes the traffic keeps off ---
	{
		FGTPHeldLanes Held;
		Held.Reset(6);
		Check(!Held.ShouldReport(29.f, true, false) && Held.ShouldReport(30.f, true, false), "30 s behind a car or a queue: the lane is held (a red light keeps a queue 22 s)");
		Check(!Held.ShouldReport(7.f, true, true) && Held.ShouldReport(8.f, true, true), "8 s behind a thing it cannot go round");
		Check(!Held.ShouldReport(300.f, false, false) && !Held.ShouldReport(300.f, false, true), "never at a red light or a junction in use, however long");
		Check(Held.Report(2, 100.0) && !Held.Report(2, 105.0) && Held.GetNumReports() == 1, "a lane becomes held once while a car goes on saying so");
		Check(Held.IsHeld(2, 124.9) && !Held.IsHeld(2, 125.1), "20 s after the last word it is free again");
		Check(!Held.Report(-1, 100.0) && !Held.Report(6, 100.0) && !Held.IsHeld(6, 100.0), "a lane the file does not have is never held");

		// Lane 0 leads to 1 and 2; 1 leads to 3; 2 leads to 4; 5 leads nowhere.
		const std::vector<std::vector<int>> Next = {{1, 2}, {3}, {4}, {}, {}, {}};
		auto ExitsOf = [&Next](int Lane, const auto& Visit)
		{
			for (const int Exit : Next[static_cast<size_t>(Lane)])
			{
				Visit(Exit);
			}
		};
		Held.Reset(6);
		Held.Report(3, 0.0);
		Check(Held.IsShut(3, ExitsOf, 1.0) && Held.IsShut(1, ExitsOf, 1.0), "a lane that leads nowhere but to a held lane is shut too");
		Check(!Held.IsShut(0, ExitsOf, 1.0) && !Held.IsShut(2, ExitsOf, 1.0) && !Held.IsShut(5, ExitsOf, 1.0), "not the one two junctions back, nor a dead end");
		auto Shut = [&](int Lane) { return Held.IsShut(Lane, ExitsOf, 1.0); };
		auto ExitOf0 = [&Next](int Index) { return Next[0][static_cast<size_t>(Index)]; };
		bool bAlwaysOpen = true;
		for (int Draw = 0; Draw < 8; ++Draw)
		{
			bAlwaysOpen = bAlwaysOpen && FGTPHeldLanes::Pick(2, ExitOf0, Shut, [Draw](int Count) { return Draw % Count; }) == 2;
		}
		Check(bAlwaysOpen, "at the junction before, a car takes the exit that is not shut, whatever is drawn");
		Check(FGTPHeldLanes::ShouldTurnAway(1, 2, ExitOf0, Shut) && !FGTPHeldLanes::ShouldTurnAway(2, 2, ExitOf0, Shut), "a car that meant to take the shut one plans again; the other does not");
		Held.Report(4, 0.0);
		Check(FGTPHeldLanes::Pick(2, ExitOf0, Shut, [](int) { return 0; }) == 1 && FGTPHeldLanes::Pick(2, ExitOf0, Shut, [](int Count) { return Count - 1; }) == 2,
			"every exit shut: any of them, as drawn");
		Check(!FGTPHeldLanes::ShouldTurnAway(1, 2, ExitOf0, Shut), "and no car plans again for nothing");
		Check(FGTPHeldLanes::Pick(0, ExitOf0, Shut, [](int) { return 0; }) == -1, "no exit: none");
		Check(Held.NumHeld(1.0) == 2 && Held.NumHeld(30.0) == 0, "held lanes are counted, and forgotten");
	}

	// --- The lanes of one street cross a junction together (GTPTrafficRoom.h) ---
	{
		// 0 and 1 go east side by side and on into 2 and 3; 4 comes from the south and goes north by 5 or joins 2.
		const std::vector<std::vector<FGTPDrivePoint>> Streets = {
			{{0.f, 0.f}, {50.f, 0.f}}, {{0.f, 3.f}, {50.f, 3.f}}, {{60.f, 0.f}, {110.f, 0.f}}, {{60.f, 3.f}, {110.f, 3.f}}, {{55.f, 50.f}, {55.f, 8.f}}, {{55.f, -8.f}, {55.f, -50.f}}};
		const std::vector<std::vector<int>> Next = {{2, 3}, {3}, {}, {}, {5, 2}, {}};
		std::vector<GTPTrafficRoom::FEnds> Ends;
		for (const std::vector<FGTPDrivePoint>& Street : Streets)
		{
			Ends.push_back(GTPTrafficRoom::EndsOf(Street));
		}
		const auto VisitExits = [&Next](int Lane, const auto& Visit)
		{
			for (const int Exit : Next[static_cast<size_t>(Lane)])
			{
				Visit(Exit);
			}
		};
		const auto JunctionOf = [](int Lane) { return Lane == 0 || Lane == 1 || Lane == 4 ? 7 : -1; };
		const GTPTrafficRoom::FSettings Rules;
		const std::vector<std::array<int, 4>> Together = GTPTrafficRoom::FindTogether(Ends, JunctionOf, VisitExits, Rules);
		Check(Together.size() == 2 && Together[0] == std::array<int, 4>{0, 2, 1, 3} && Together[1] == std::array<int, 4>{1, 3, 0, 2},
			"two lanes side by side keep side by side, and nothing else goes together");

		FGTPJunctionTable Table;
		Table.Together = Together;
		Check(Table.TryClaim(7, 101, 0, 2) && Table.TryClaim(7, 102, 1, 3) && Table.NumCrossing(7) == 2 && Table.NumSideBySide() == 1, "a car of each lane crosses at the same time");
		Check(!Table.TryClaim(7, 103, 4, 5), "not one of the street that crosses");
		Check(Table.TryClaim(7, 104, 0, 2) && Table.TryClaim(7, 105, 1, 3) && Table.TryClaim(7, 106, 1, 3) && !Table.TryClaim(7, 107, 0, 2) && !Table.TryClaim(7, 108, 1, 3),
			"three more of the two lanes once another street waits, then no more");
		for (int Car = 101; Car <= 106; ++Car)
		{
			Table.Release(7, Car);
		}
		Check(!Table.TryClaim(7, 107, 0, 2) && !Table.TryClaim(7, 108, 1, 3) && Table.TryClaim(7, 103, 4, 5) && !Table.TryClaim(7, 107, 0, 2), "the street that waited has its turn");
		Table.Release(7, 103);
		Check(Table.TryClaim(7, 109, 0, 3) && !Table.TryClaim(7, 108, 1, 3), "a car that goes over to the other lane shuts it");
		Table.Release(7, 109);
		Check(Table.TryClaim(7, 108, 1, 3) && Table.TryClaim(7, 107, 0, 2) && Table.Release(7, 108) && Table.TryClaim(7, 110, 0, 2) && Table.TryClaim(7, 111, 1, 3),
			"whichever lane was first, both go on");
		FGTPJunctionTable Alone;
		Check(Alone.TryClaim(7, 101, 0, 2) && !Alone.TryClaim(7, 102, 1, 3), "without the pairs, one lane at a time");
	}

	// --- A short link inside a crossroads: the car that is on it is in the crossroads already ---
	{
		const GTPTrafficRoom::FSettings Rules;
		Check(GTPTrafficRoom::IsInside(20, 20, 5.f, Rules) && GTPTrafficRoom::IsInside(0, 0, 15.f, Rules), "a short lane from a junction to the same one is inside it");
		Check(!GTPTrafficRoom::IsInside(20, 21, 5.f, Rules) && !GTPTrafficRoom::IsInside(-1, -1, 5.f, Rules) && !GTPTrafficRoom::IsInside(20, 20, 80.f, Rules),
			"not one that goes to another, nor a plain join, nor a street that comes round to where it left");

		// Lane 0 goes east into junction 20 and on by the link 1; lane 2 comes from the south.
		const auto LightsWith = [](bool bLinkHasLight)
		{
			FGTPTrafficLights Lights;
			Lights.AddApproach(0, 20, 0.f);
			Lights.AddApproach(2, 20, 1.57f);
			if (bLinkHasLight)
			{
				Lights.AddApproach(1, 20, 0.f);
			}
			Lights.Build(FGTPLightTimings());
			return Lights;
		};
		const FGTPTrafficLights Old = LightsWith(true), New = LightsWith(false);
		int StoppedOld = 0, StoppedNew = 0;
		for (float Time = 0.f; Time < 120.f; Time += 1.f)
		{
			StoppedOld += Old.StopDistance(1, Time, 4.f, 3.f, 2.f) >= 0.f ? 1 : 0;
			StoppedNew += New.StopDistance(1, Time, 4.f, 3.f, 2.f) >= 0.f ? 1 : 0;
		}
		Check(StoppedOld > 20 && StoppedNew == 0, "with a light of its own the link stops cars in the middle, without it never");

		// It keeps the junction on the link however long it stands there, and gives it back once out.
		FGTPJunctionTable Table;
		FGTPJunctionClaims Claims;
		Check(Claims.Update(Table, 101, 20, {0.f, 0.f}, -3.f, 0.f, 5.f, 2.f, 0.f, 0) < 0.f && !Table.TryClaim(20, 102, 2), "a car comes in, the other street waits");
		Claims.Update(Table, 101, 20, {5.f, 0.f}, 2.f, 0.f, 0.f, 2.f, 20.f, 1);
		Check(!Table.TryClaim(20, 102, 2), "stopped 20 s on the link: the other street still waits");
		Claims.Update(Table, 101, -1, {60.f, 0.f}, 12.f, 0.f, 5.f, 2.f, 0.f, 3);
		bool bGoes = false;
		for (int Ask = 0; Ask < 200 && !bGoes; ++Ask)
		{
			bGoes = Table.TryClaim(20, 102, 2);
		}
		Check(bGoes, "out of the crossroads: the other street goes");
	}

	// --- A way that is full ---
	{
		const std::vector<int> CarsOn = {2, 3, 1, 9};
		const auto Count = [&CarsOn](int Lane) { return CarsOn[static_cast<size_t>(Lane)]; };
		const auto Length = [](int) { return 60.f; };
		const auto Onward = [](int Lane) { return Lane < 3 ? Lane + 1 : -1; };
		GTPTrafficRoom::FSettings Rules;
		Check(GTPTrafficRoom::CarsAhead(0, Count, Length, Onward, Rules) == 6 && GTPTrafficRoom::CarsAhead(3, Count, Length, Onward, Rules) == 9, "the cars on the way ahead, 130 m at least or to its end");
		Check(!GTPTrafficRoom::IsFull(6, Rules) && GTPTrafficRoom::IsFull(7, Rules), "seven cars over 130 m: full");
		const auto Round = [](int) { return 0; };
		const auto Short = [](int) { return 1.f; };
		Check(GTPTrafficRoom::CarsAhead(0, Count, Short, Round, Rules) == 24, "a short lane that leads to itself ends the count");
	}

	std::printf(Failures == 0 ? "PASS\n" : "FAIL (%d)\n", Failures);
	return Failures == 0 ? 0 : 1;
}
