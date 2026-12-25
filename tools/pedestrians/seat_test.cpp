// Sitting on the benches (GTPSeat.h): the seat, its height and its front are read right, the legs always reach the feet,
// nothing jumps, nobody sits in another nor through the back of a bench, and the benches of a street are used.
//
//   g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public
//       tools/pedestrians/seat_test.cpp -o /tmp/seat_test && /tmp/seat_test

#include "GTPErrand.h"

#include <cmath>
#include <cstdio>
#include <vector>

using namespace GTPSeat;

namespace
{
int Failures = 0;

void Check(bool bOk, const char* What, double Value)
{
	std::printf("%s  %-82s %.2f\n", bOk ? "ok  " : "FAIL", What, Value);
	Failures += bOk ? 0 : 1;
}

/** Heights of a bench as the game reads them. Back: 0 none, 1 on the + side, -1 on the - side. */
std::array<float, Across> Profile(float Half, float Seat, int Back, float BackDeep = 10.f)
{
	std::array<float, Across> H{};
	for (int I = 0; I < Across; ++I)
	{
		const float At = -Half + 2.f * Half * static_cast<float>(I) / (Across - 1);
		H[static_cast<std::size_t>(I)] = Back != 0 && At * static_cast<float>(Back) > Half - BackDeep ? 84.f : Seat + 1.5f * std::cos(At * 0.2f);
	}
	return H;
}

FBench Make(float X, float Y, float FX, float FY, float HalfX, float HalfY, int Back, const GTPWalk::FGraph* G = nullptr)
{
	FBench B;
	B.Thing.X = X;
	B.Thing.Y = Y;
	B.Thing.FX = FX;
	B.Thing.FY = FY;
	B.Thing.HalfLength = HalfX;
	B.Thing.HalfWidth = HalfY;
	B.Shape = Read(Profile(B.HalfDeep(), 45.f, Back), B.HalfDeep());
	B.Edge = G ? WalkwayBy(*G, {X, Y}, 220.f) : 0;
	return B;
}

GTPWalk::FGraph Street(float Length, float Width)
{
	GTPWalk::FGraph G;
	for (int I = 0; I < 2; ++I)
	{
		GTPWalk::FEdge E;
		E.NodeA = I;
		E.NodeB = I + 1;
		E.Width = Width;
		E.Length = Length;
		E.Points = {{Length * static_cast<float>(I), 0.f}, {Length * static_cast<float>(I + 1), 0.f}};
		E.Cumulative = {0.f, Length};
		G.Edges.push_back(E);
	}
	G.NodeEdges = {{0}, {0, 1}, {1}};
	return G;
}
} // namespace

int main()
{
	// What is read across a bench.
	const FShape Wood = Read(Profile(32.f, 45.f, 1), 32.f);
	Check(Wood.bSeat && Wood.bOpen[0] && !Wood.bOpen[1], "a bench with a back: one sits with his back to it", Wood.Height);
	Check(std::fabs(Wood.Height - 45.f) < 2.f, "the height of its seat (cm)", Wood.Height);
	const FShape Other = Read(Profile(32.f, 45.f, -1), 32.f);
	Check(Other.bSeat && !Other.bOpen[0] && Other.bOpen[1], "the same turned round", Other.Height);
	const FShape Stone = Read(Profile(25.f, 42.f, 0), 25.f);
	Check(Stone.bSeat && Stone.bOpen[0] && Stone.bOpen[1], "a block of stone: from both sides", Stone.Height);
	std::array<float, Across> Hull{};
	for (int I = 0; I < Across; ++I)
	{
		Hull[static_cast<std::size_t>(I)] = I < 7 ? 45.f + static_cast<float>(I) : 52.f + 6.f * static_cast<float>(I - 6);
	}
	const FShape Rough = Read(Hull, 32.f);
	Check(Rough.bSeat && Rough.bOpen[0] && !Rough.bOpen[1], "a bench known by its hull only: the low side is the front", Rough.Height);
	Check(!Read(Profile(32.f, 90.f, 0), 32.f).bSeat && !Read(Profile(32.f, 20.f, 0), 32.f).bSeat && !Read(Profile(9.f, 45.f, 0), 9.f).bSeat, "not on a wall, a kerb or a rail", 0.0);
	// The benches of the town, as they were read on their triangles, and turned round.
	const float Halves[4] = {48.f, 40.f, 44.f, 33.f};
	const float Seats[4] = {59.f, 54.f, 54.f, 36.f};
	for (std::size_t I = 0; I < KnownBenches().size(); ++I)
	{
		std::array<float, Across> Met = KnownBenches()[I].Heights;
		for (int Turned = 0; Turned < 2; ++Turned)
		{
			const FShape Each = Read(Met, Halves[I]);
			Check(Each.bSeat && Each.bOpen[1] == (Turned == 0) && Each.bOpen[0] == (Turned == 1) && std::fabs(Each.Height - Seats[I]) < 3.f, KnownBenches()[I].Mesh, Each.Height);
			// Known by one hull only: a slope from the front to the top of the back.
			std::array<float, Across> Slope{};
			for (int Place = 0; Place < Across; ++Place)
			{
				Slope[static_cast<std::size_t>(Turned ? Across - 1 - Place : Place)] = Place < 3 ? 122.f : 122.f - 6.f * static_cast<float>(Place - 2);
			}
			bool bTold = false;
			const FShape By = Read(AsItStands(KnownBenches()[I], 1.f, Slope, bTold), Halves[I]);
			Check(bTold && !Read(Slope, Halves[I]).bSeat && By.bSeat && By.bOpen[0] == Each.bOpen[0] && By.bOpen[1] == Each.bOpen[1], "...and from its hull and what is known of it", By.Height);
			FBench B;
			B.Thing.FX = 1.f;
			B.Thing.FY = 0.f;
			B.Thing.HalfLength = 92.f;
			B.Thing.HalfWidth = Halves[I];
			B.Shape = Each;
			const int Side = Turned ? 0 : 1;
			const FPlace P = PlaceOn(B, Side, 0);
			const float Front = (Side ? 1.f : -1.f) * Each.Edge[Side];
			const float Hips = Halves[I] + Before - P.Back;
			Check(P.Back <= MostBackAt(Each.Height) + 0.01f && Front - Hips > 9.f, "...his legs reach the ground with his hips on the seat (cm from its edge)", Front - Hips);
			std::reverse(Met.begin(), Met.end());
		}
	}
	{
		std::array<float, Across> Flat{};
		Flat.fill(90.f);
		bool bTold = true;
		AsItStands(KnownBenches()[0], 1.f, Flat, bTold);
		Check(!bTold, "a hull that does not say where the back is: nobody sits", 0.0);
	}
	std::array<float, Across> Nothing{};
	Nothing.fill(-1.f);
	Check(!Read(Nothing, 32.f).bSeat, "nothing met: no seat", 0.0);

	// Where one sits on it, whichever of its axes is the long one.
	float Deepest = 0.f, Shallow = 100.f, OffSeat = 0.f, InBack = 0.f, Near = 1.e6f, InBench = 0.f, Astray = 0.f;
	for (const float Half : {24.f, 28.f, 32.f, 38.f})
	{
		for (int Turned = 0; Turned < 2; ++Turned)
		{
			for (const int Back : {-1, 1, 0})
			{
				const float Angle = 0.7f + static_cast<float>(Turned);
				const FBench B = Make(100.f, 50.f, std::cos(Angle), std::sin(Angle), Turned ? Half : 92.f, Turned ? 92.f : Half, Back);
				for (int Side = 0; Side < 2; ++Side)
				{
					if (!B.Shape.bOpen[Side])
					{
						continue;
					}
					for (int Index = 0; Index < B.Places(); ++Index)
					{
						const FPlace P = PlaceOn(B, Side, Index);
						const float Long = GTPWalk::Distance(P.Spot, P.Faces);
						const GTPWalk::FPoint Way{(P.Faces.X - P.Spot.X) / Long, (P.Faces.Y - P.Spot.Y) / Long};
						const GTPWalk::FPoint Hips{P.Spot.X - Way.X * P.Back, P.Spot.Y - Way.Y * P.Back};
						const GTPWalk::FPoint Deep = B.Deep();
						const float Hand = Side == 0 ? -1.f : 1.f;
						const float At = Hand * ((Hips.X - B.Thing.X) * Deep.X + (Hips.Y - B.Thing.Y) * Deep.Y);
						const float ToFront = Hand * B.Shape.Edge[Side] - At;
						const float ToRear = At - Hand * B.Shape.Edge[1 - Side];
						Deepest = std::max(Deepest, P.Back);
						Shallow = std::min(Shallow, P.Back);
						OffSeat += ToFront < 9.f ? 1.f : 0.f;
						InBack += Back != 0 && ToRear < 10.f ? 1.f : 0.f;
						InBench += GTPStreetThings::Within(B.Thing, P.Spot.X, P.Spot.Y, 28.f) ? 1.f : 0.f;
						Astray = std::max(Astray, std::fabs((Hips.X - B.Thing.X) * B.Long().X + (Hips.Y - B.Thing.Y) * B.Long().Y));
						for (int Next = 0; Next < Index; ++Next)
						{
							Near = std::min(Near, GTPWalk::Distance(P.Spot, PlaceOn(B, Side, Next).Spot));
						}
					}
				}
			}
		}
	}
	Check(OffSeat == 0.f, "his hips are on the seat (places where they are not)", OffSeat);
	Check(InBack == 0.f, "and not in its back", InBack);
	Check(InBench == 0.f, "he stands clear of the bench before he sits (as far as bodies are kept from things)", InBench);
	Check(Near > 58.f, "two who sit side by side keep the room of two bodies (cm)", Near);
	Check(Astray < 85.f, "nobody sits on the end of it (cm from its middle)", Astray);
	Check(Shallow > 38.f && Deepest <= MostBack, "how far back the hips go (cm)", Deepest);

	// The way down and up, for legs of a body of the pack: the feet stay, the legs reach, the knees are before him.
	float Missed = 0.f, Jump = 0.f, KneeBehind = 0.f, UnderSeat = 0.f, KneeUp = 0.f;
	for (float Back = 38.f; Back <= MostBack; Back += 6.f)
	{
		for (float Height = 38.f; Height <= 63.f; Height += 5.f)
		{
			for (float Tall = 0.93f; Tall < 1.08f; Tall += 0.07f)
			{
				if (Back > MostBackAt(Height))
				{
					continue;
				}
				FSitting Sitting;
				Sitting.Ask(false, 0.f, 0.f, false);
				float Before[2] = {0.f, 95.f};
				for (int Frame = 0; Frame < 400; ++Frame)
				{
					Sitting.Ask(Frame < 200, Back, Height, Frame > 200 && Height > 50.f);
					Sitting.Advance(1.f / 60.f);
					const FHips H = HipsAt(Sitting.GetPart());
					// In the space of the body, whose size is Tall.
					const float Seat = Height / Tall + Flesh;
					const float Hip[2] = {-H.Back * Back / Tall, 93.f + (Seat - 95.f) * H.Down};
					const GTPArms::FVec Joint{Hip[0], 9.f, Hip[1]};
					const GTPArms::FVec Ankle{0.f, 11.f, 8.f};
					const GTPArms::FBent Leg = GTPArms::Reach(Joint, Ankle, 43.f, 41.5f, {1.f, 0.f, 0.f});
					Missed = std::max(Missed, GTPArms::Length(Leg.Wrist - Ankle));
					const float Middle = Hip[0] + (Ankle.A - Hip[0]) * 0.5f;
					KneeBehind += Leg.Elbow.A < Middle - 1.f ? 1.f : 0.f;
					if (Sitting.GetPart() >= 1.f)
					{
						// Knees: beyond the edge of the seat, about as high as the hips.
						UnderSeat += Leg.Elbow.A * Tall < -Back + 20.f ? 1.f : 0.f;
						// On a high seat the legs hang: the knees go lower, never up.
						KneeUp = std::max(KneeUp, std::fabs(Leg.Elbow.U - Hip[1]) - std::max(0.f, Height - 50.f) * (Leg.Elbow.U < Hip[1] ? 1.f : 0.f));
					}
					Jump = Frame > 0 && Frame < 200 ? std::max(Jump, std::hypot(Hip[0] - Before[0], Hip[1] - Before[1])) : Jump;
					Before[0] = Hip[0];
					Before[1] = Hip[1];
				}
				Failures += Sitting.IsAnything() ? 1 : 0;
			}
		}
	}
	Check(Missed < 2.f, "the legs reach the feet all the way down (cm off at most)", Missed);
	Check(KneeBehind == 0.f, "no knee bends backwards (frames)", KneeBehind);
	Check(UnderSeat == 0.f, "the knees are out over the edge of the seat", UnderSeat);
	Check(KneeUp < 22.f, "and near the height of the hips (cm)", KneeUp);
	Check(Jump < 1.8f, "he sits down without a jump: the most in a frame (cm)", Jump);
	FSitting Given;
	Given.Ask(true, 50.f, 45.f, false);
	Check(Given.GetPart() == 1.f, "a body given to somebody who sits sits at once", Given.GetPart());

	// His hands: on his knees, and from there to his phone without a jump.
	GTPArms::FGestures Hands;
	Hands.Ask(GTPArms::EGesture::None, false, false, 0.4f, false);
	float Was[2] = {0.f, 0.f}, Step = 0.f, OnLap = 0.f;
	for (int Frame = 0; Frame < 900; ++Frame)
	{
		const bool bSits = Frame > 100 && Frame < 600;
		Hands.Ask(Frame > 400 && Frame < 500 ? GTPArms::EGesture::Call : Frame > 700 ? GTPArms::EGesture::Pockets : GTPArms::EGesture::None, false, false, 0.4f, bSits);
		Hands.Advance(1.f / 60.f);
		float Arms[2], Head = 0.f;
		const GTPArms::FPose Pose = Hands.Get(Arms, Head);
		Step = std::max(Step, std::max(std::fabs(Arms[0] - Was[0]), std::fabs(Arms[1] - Was[1])));
		OnLap += Frame == 300 && Arms[0] > 0.99f && Arms[1] > 0.99f && Pose.Arms[0].Wrist.R < -10.f && Pose.Arms[1].Wrist.R > 10.f ? 1.f : 0.f;
		Was[0] = Arms[0];
		Was[1] = Arms[1];
	}
	Check(OnLap == 1.f, "who sits has his hands on his knees", OnLap);
	Check(Step < 0.08f, "and takes them off without a jump: the most in a frame", Step);
	for (int Side = 0; Side < 2; ++Side)
	{
		const GTPArms::FVec Shoulder{-4.f, Side ? 17.f : -17.f, 47.f};
		const GTPArms::FArm Arm = GTPArms::LapArm(Side, 0.9f);
		const GTPArms::FBent Bent = GTPArms::Reach(Shoulder, Arm.Wrist, 27.f, 25.f, Arm.Elbow);
		Check(GTPArms::Length(Bent.Wrist - Arm.Wrist) < 1.f && Bent.Elbow.U < Shoulder.U, "an arm goes that far", GTPArms::Length(Arm.Wrist - Shoulder));
	}

	// Sitting there: ten minutes for forty people. They change, no two together, nothing jumps, feet and hands reach.
	{
		constexpr int Sitters = 40;
		std::vector<FSitting> All(Sitters);
		std::vector<FRest> Last(Sitters);
		std::vector<int> Changes(Sitters, 0);
		std::vector<int> LastWay(Sitters, -1);
		int Seen[Ways] = {0, 0, 0, 0, 0};
		int AtOnce = 0, MostTogether = 0;
		float LeapLean = 0.f, LeapFoot = 0.f, LeapLook = 0.f, FootOff = 0.f, HandOff = 0.f, InLap = 0.f, Slides = 0.f, MostLook = 0.f, Folded = 0.f;
		for (int Frame = 0; Frame < 60 * 600; ++Frame)
		{
			AtOnce = 0;
			for (int I = 0; I < Sitters; ++I)
			{
				FSitting& One = All[static_cast<std::size_t>(I)];
				const float Own = std::fmod(0.31f + 0.618034f * static_cast<float>(I), 1.f);
				const float High = 38.f + 6.f * static_cast<float>(I % 5);
				const float Back = std::min(50.f, MostBackAt(High));
				One.Ask(true, Back, High, false, Own);
				One.Advance(1.f / 60.f);
				const FRest R = One.GetRest();
				FRest& Then = Last[static_cast<std::size_t>(I)];
				if (Frame > 0)
				{
					LeapLean = std::max(LeapLean, std::fabs(R.Lean - Then.Lean));
					LeapLook = std::max(LeapLook, std::fabs(R.Look - Then.Look));
				}
				MostLook = std::max(MostLook, std::fabs(R.Look));
				for (int Side = 0; Side < 2; ++Side)
				{
					const float Hand = Side == 0 ? -1.f : 1.f;
					const float Out = Hand * (11.f + R.Out[Side]);
					const GTPArms::FVec Hip{-Back, 9.f * Hand, High + Flesh};
					const float Wanted = 3.f * Hand + R.Ahead[Side];
					const float On = R.Ahead[Side] > 0.f ? std::max(3.f * Hand, AnkleAhead(Wanted, Hip.A, Hip.U - 8.f, Out - Hip.R, 84.5f)) : Wanted;
					const GTPArms::FVec Ankle{On, Out, 8.f + R.Lift[Side]};
					const GTPArms::FBent Leg = GTPArms::Reach(Hip, Ankle, 43.f, 41.5f, {1.f, 0.12f * Hand, 0.f});
					FootOff = std::max(FootOff, GTPArms::Length(Leg.Wrist - Ankle));
					Folded += Leg.Elbow.A < Hip.A + 20.f ? 1.f : 0.f;
					const float Moved = std::hypot(R.Ahead[Side] - Then.Ahead[Side], R.Out[Side] - Then.Out[Side]);
					LeapFoot = Frame > 0 ? std::max(LeapFoot, Moved) : LeapFoot;
					Slides = Frame > 0 && Moved > 0.12f && R.Lift[Side] < 0.3f ? std::max(Slides, Moved) : Slides;
					// His shoulders, bent forward about the hips; his hands on his thighs or before his knees.
					const float Bent = R.Lean * 0.0174533f;
					const GTPArms::FVec Shoulder{47.f * std::sin(Bent) - 4.f * std::cos(Bent), 17.f * Hand, 47.f * std::cos(Bent) + 4.f * std::sin(Bent)};
					const GTPArms::FArm Arm = GTPArms::LapArm(Side, Own, R.Forearms);
					const GTPArms::FBent Reached = GTPArms::Reach(Shoulder, Arm.Wrist, 27.f, 25.f, Arm.Elbow);
					HandOff = std::max(HandOff, GTPArms::Length(Reached.Wrist - Arm.Wrist));
					// The thigh is 7 cm thick on each side of the line from the hip to the knee.
					if (R.Forearms > 0.99f)
					{
						const GTPArms::FVec Knee = Leg.Elbow - Hip;
						const float Along = std::min(1.f, std::max(0.f, Reached.Elbow.A / Knee.A));
						InLap = std::max(InLap, Knee.U * Along + 6.f - Reached.Elbow.U);
					}
				}
				const int Way = One.GetWay();
				++Seen[Way];
				if (Way != LastWay[static_cast<std::size_t>(I)] && Frame > 0)
				{
					++Changes[static_cast<std::size_t>(I)];
					++AtOnce;
				}
				LastWay[static_cast<std::size_t>(I)] = Way;
				Then = R;
			}
			MostTogether = std::max(MostTogether, AtOnce);
		}
		const int Fewest = *std::min_element(Changes.begin(), Changes.end());
		const int Most = *std::max_element(Changes.begin(), Changes.end());
		const int Rarest = *std::min_element(Seen, Seen + Ways);
		Check(Fewest > 35 && Most < 65, "who sits there sits another way every 9 to 16 s (times in ten minutes, the fewest)", Fewest);
		Check(static_cast<double>(Rarest) / (60.0 * 600.0 * Sitters) > 0.12, "all the ways to sit are seen (part of the time, the rarest)", static_cast<double>(Rarest) / (60.0 * 600.0 * Sitters));
		Check(MostTogether <= 3, "not all together (people who change in one frame)", MostTogether);
		Check(LeapLean < 0.75f && LeapLook < 2.f, "he bends without a jump: the most in a frame (degrees)", LeapLean);
		Check(LeapFoot < 0.6f, "his feet too (cm)", LeapFoot);
		Check(Slides < 0.35f, "and they leave the ground to move (cm in a frame on the ground)", Slides);
		Check(FootOff < 1.f, "his legs reach his feet however he sits (cm off at most)", FootOff);
		Check(Folded == 0.f, "his knees are before him", Folded);
		Check(HandOff < 2.f, "his arms reach his knees however he leans (cm off at most)", HandOff);
		Check(InLap < 3.f, "his elbows are on his thighs, not in them (cm in at most)", InLap);
		Check(MostLook < 45.f, "he does not twist his neck (degrees)", MostLook);
		FSitting Still;
		Still.Ask(true, 50.f, 45.f, false);
		Still.Advance(5.f);
		Check(Still.GetRest().Lean == 0.f && Still.GetRest().Look == 0.f, "without a number of his own he sits still", Still.GetRest().Lean);
		// He gets up from any pose: his feet are back where they were before he lifts his hips off the seat.
		float Stays = 0.f;
		for (FSitting& One : All)
		{
			while (One.GetPart() > 0.6f)
			{
				One.Ask(false, 0.f, 0.f, false, 0.5f);
				One.Advance(1.f / 60.f);
			}
			Stays = std::max(Stays, std::fabs(One.GetRest().Ahead[0]) + std::fabs(One.GetRest().Lean));
		}
		Check(Stays < 0.01f, "he leaves his pose before he gets up", Stays);
	}

	// A street with benches, five minutes: they are used, by who can walk to them.
	const GTPWalk::FGraph G = Street(9000.f, 600.f);
	Check(WalkwayBy(G, {500.f, 480.f}, 220.f) == 0 && WalkwayBy(G, {500.f, 560.f}, 220.f) == -1 && WalkwayBy(G, {12000.f, 0.f}, 220.f) == 1, "a bench belongs to the walkway beside it", 0.0);
	std::vector<FBench> Benches;
	for (int I = 0; I < 8; ++I)
	{
		// Backs to the side of the street, half of them turned the other way.
		Benches.push_back(Make(1500.f + 2000.f * static_cast<float>(I), 260.f, I % 2 ? -1.f : 1.f, 0.f, 92.f, 31.f, I % 2 ? -1 : 1, &G));
	}
	GTPWalk::FSettings Walking;
	Walking.PauseChancePerSecond = 0.f;
	GTPErrand::FSettings S;
	GTPWalk::FRng Rng(11u);
	struct FPerson
	{
		GTPWalk::FWalker Walker;
		GTPErrand::FErrand Errand;
		GTPStreetThings::FAside Aside;
		GTPWalk::FPoint At;
		bool bNew = true;
	};
	std::vector<FPerson> People(60);
	for (FPerson& P : People)
	{
		GTPWalk::Place(G, P.Walker, Rng, Walking);
		GTPWalk::FPoint Way;
		GTPWalk::Locate(G, P.Walker, P.At, Way);
	}
	GTPStreetThings::FStore Store;
	for (const FBench& B : Benches)
	{
		Store.Put(GTPStreetThings::FStore::IndexOf(B.Thing.X), GTPStreetThings::FStore::IndexOf(B.Thing.Y), {B.Thing}, 0.0);
	}
	std::vector<GTPStreetThings::FThing> Scratch;
	std::vector<GTPErrand::FGroup> Groups;
	GTPErrand::FTally Tally;
	double Sat = 0.0, Most = 0.0, First = 0.0, Through = 0.0, Looks = 0.0;
	float Together = 1.e6f, Leap = 0.f;
	int WithBag = 0;
	for (int Frame = 0; Frame < 60 * 300; ++Frame)
	{
		if (Frame % 12 == 0)
		{
			std::vector<GTPErrand::FSomebody> Crowd;
			std::vector<GTPStreetThings::FThing> Things;
			for (const FBench& B : Benches)
			{
				Things.push_back(B.Thing);
			}
			for (std::size_t I = 0; I < People.size(); ++I)
			{
				FPerson& P = People[I];
				Crowd.push_back({&P.Walker, &P.Errand, &P.Aside, P.At, P.bNew, P.bNew, false, I % 4 == 0});
				P.bNew = false;
				if (P.Errand.IsOn())
				{
					Things.push_back(GTPErrand::AsThing(P.Errand.Spot));
				}
			}
			GTPErrand::Decide(G, Crowd, Groups, Things, Frame / 60.0, 0.2f, Rng, S, [](const GTPWalk::FPoint&, const GTPWalk::FPoint&, float, GTPWalk::FPoint&, GTPWalk::FPoint&) { return false; }, Tally, &Benches);
			for (std::size_t I = 0; I < People.size(); ++I)
			{
				People[I].At = Crowd[I].At;
			}
		}
		double Now = 0.0;
		std::vector<GTPWalk::FPoint> Seated;
		for (std::size_t I = 0; I < People.size(); ++I)
		{
			FPerson& P = People[I];
			const GTPWalk::FPoint Before = P.At;
			GTPErrand::FMoved Moved;
			const bool bBusy = GTPErrand::Walk(G, P.Walker, P.Errand, P.Aside, 140.f, 1.f / 60.f, S, Moved);
			if (!bBusy)
			{
				const GTPWalk::FStepResult R = GTPWalk::Step(G, P.Walker, 1.f / 60.f, Rng, Walking, false);
				GTPWalk::FPoint On, Ahead;
				GTPWalk::Locate(G, P.Walker, On, Ahead);
				// The street is straight, along x: to the left of the way is -y when he goes to +x.
				GTPStreetThings::Step(Store, P.Aside, On, Ahead, R.Speed, -On.Y * Ahead.X, 300.f, 1.f / 60.f, GTPStreetThings::FSettings(), Scratch);
			}
			GTPWalk::FPoint Place, Way;
			GTPWalk::Locate(G, P.Walker, Place, Way);
			P.At = {Place.X + P.Aside.X, Place.Y + P.Aside.Y};
			if (P.Errand.Kind == GTPErrand::EKind::Bench)
			{
				WithBag += I % 4 == 0 ? 1 : 0;
				Leap = std::max(Leap, GTPWalk::Distance(Before, P.At));
				for (const FBench& B : Benches)
				{
					Through += GTPStreetThings::Within(B.Thing, P.At.X, P.At.Y, 15.f) ? 1.0 : 0.0;
				}
				if (GTPErrand::Sits(P.Errand))
				{
					Now += 1.0;
					Failures += P.Errand.SeatBack < 30.f || P.Errand.SeatHeight < 32.f ? 1 : 0;
					for (const GTPWalk::FPoint& Other : Seated)
					{
						Together = std::min(Together, GTPWalk::Distance(Other, P.At));
					}
					Seated.push_back(P.At);
				}
			}
		}
		First = Frame == 0 ? Now : First;
		Most = std::max(Most, Now);
		Sat += Now;
		Looks += 1.0;
	}
	std::printf("%d sat down in five minutes, %.1f of 60 people on 8 benches at a time, %.0f at most, %.0f as the street is filled\n", Tally.Bench, Sat / Looks, Most, First);
	Check(Sat / Looks > 3.0 && Sat / Looks < 18.0, "the benches are used, not full of everybody", Sat / Looks);
	Check(First > 0.0, "and from the first frame", First);
	Check(Together > 58.f, "nobody sits in another (cm)", Together);
	Check(Through == 0.0, "nobody goes through the bench to sit on it (frames)", Through);
	Check(Leap < 7.f, "nobody jumps to his place (cm in a frame)", Leap);
	Check(WithBag == 0, "nobody sits down with his shopping bag", WithBag);
	std::printf(Failures ? "%d FAILED\n" : "all good\n", Failures);
	return Failures ? 1 : 0;
}
