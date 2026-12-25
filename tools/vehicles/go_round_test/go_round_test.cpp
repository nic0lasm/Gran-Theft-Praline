// Cars of the traffic behind the player's car standing in their lane (GTPGoRound.h, GTPTrafficReactLogic.h for the old
// way), each a body with wheels that steer, on a street seen from above.
#include "GTPGoRound.h"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <vector>

using namespace GTPGoRound;
using GTPTrafficJam::FBody;

namespace
{
int Failures = 0;

void Check(bool bOk, const char* What)
{
	std::printf("%s  %s\n", bOk ? "ok  " : "FAIL", What);
	Failures += bOk ? 0 : 1;
}

struct FCar
{
	FBody Body;
	float Yaw = 0.f;
	float Speed = 0.f;
	int Closest = 0;
	FDriver Driver;
	FTrail Trail;
	float BackLeft = 0.f;
	float StandLeft = 0.f;
	float StandAfter = 0.f;
	float BackStopped = 0.f;
	float Stood = 0.f;
	float StoodAside = 0.f;
	float Wheels = 0.f;
	bool bGone = false;
	double PassedAt = -1.0;
};

struct FScene
{
	std::vector<FGTPDrivePoint> Lane;
	std::vector<FBody> Walls;
	/** Oncoming cars: one every this many seconds (0: none), and until when. */
	double OncomingEvery = 0.0;
	double OncomingUntil = 1.e9;
	/** Where he stands, facing. */
	FBody Player;
	bool bRocks = true;
	/** The first car begins this close behind him (0: it drives up to him). */
	float StopShort = 0.f;
	int Cars = 5;
	double Seconds = 90.0;
	/** A car this far behind the player is out of his sight. */
	float UnseenBehind = 1.e9f;
	/** His speed from this many seconds after the first car sets off round him, km/h, one a second, the last one kept. */
	std::vector<float> Drives;
	double DrivesAfter = 0.0;
	/** Cars that stand in the lane in front of him, this far apart, nose to tail. */
	int Queue = 0;
	float QueueGap = 6.f;
	/** The wheels follow the wheel with this delay (s), and turn this much more or less than it says. */
	float SteerLag = 0.f;
	float SteerScale = 1.f;
	FSettings Rules;
};

struct FResult
{
	double Horn = -1.0;
	double FirstPast = -1.0;
	double Empty = -1.0;
	float LongestHead = 0.f;
	int Past = 0;
	int Touches = 0;
	int Left = 0;
	int Rounds = 0;
	int Backs = 0;
	/** Given up in the middle, back in the lane behind him, and the longest a car stood out of its lane. */
	int GivenUp = 0;
	int Rejoined = 0;
	float LongestAside = 0.f;
};

std::vector<FGTPDrivePoint> Straight(float Length)
{
	std::vector<FGTPDrivePoint> Path;
	for (float X = 0.f; X <= Length; X += 6.f)
	{
		Path.push_back({X, 0.f});
	}
	return Path;
}

FResult Play(const FScene& Scene)
{
	constexpr float Dt = 1.f / 30.f;
	const FGTPDriveSettings Drive;
	const FSettings& Rules = Scene.Rules;
	FResult Out;
	float PlayerWent = 0.f, PlayerSpeed = 0.f;
	double FirstRound = -1.0;
	std::vector<FBody> Queue;
	for (int I = 0; I < Scene.Queue; ++I)
	{
		FBody Car;
		Car.X = Scene.Player.X + (Scene.QueueGap + 4.2f) * static_cast<float>(I + 1);
		Queue.push_back(Car);
	}
	std::vector<FCar> Cars(static_cast<std::size_t>(Scene.Cars));
	for (int I = 0; I < Scene.Cars; ++I)
	{
		FCar& Car = Cars[static_cast<std::size_t>(I)];
		Car.Body.X = 80.f - 14.f * static_cast<float>(I);
		Car.Body.Y = 0.f;
		Car.Speed = 7.f;
		if (Scene.StopShort > 0.f)
		{
			const float Half = Scene.Player.HalfLength * std::fabs(Scene.Player.DirX) + Scene.Player.HalfWidth * std::fabs(Scene.Player.DirY) + 0.6f;
			Car.Body.X = Scene.Player.X - Half - Scene.StopShort - 2.1f - 6.2f * static_cast<float>(I);
			Car.Speed = 0.f;
		}
		while (Car.Closest + 1 < static_cast<int>(Scene.Lane.size()) && Scene.Lane[static_cast<std::size_t>(Car.Closest) + 1].X < Car.Body.X)
		{
			++Car.Closest;
		}
	}
	std::vector<FMover> Oncoming;
	double NextOncoming = 1.0, LastRound = -1.e9;
	for (double Now = 0.0; Now < Scene.Seconds; Now += static_cast<double>(Dt))
	{
		FBody Player = Scene.Player;
		if (!Scene.Drives.empty())
		{
			float Goal = 0.f;
			if (FirstRound >= 0.0 && Now >= FirstRound + Scene.DrivesAfter)
			{
				const std::size_t Second = static_cast<std::size_t>(Now - FirstRound - Scene.DrivesAfter);
				Goal = Scene.Drives[std::min(Second, Scene.Drives.size() - 1)] / 3.6f;
			}
			// He does not drive into what is in front of him, and the queue moves on when he does.
			Player.X += PlayerWent;
			for (const FCar& Car : Cars)
			{
				const float Ahead = Car.Body.X - Player.X;
				if (!Car.bGone && Ahead > 0.f && Ahead < 6.f && std::fabs(Car.Body.Y - Player.Y) < 1.9f)
				{
					Goal = 0.f;
				}
			}
			PlayerSpeed = GTPDrive::Clamp(Goal, PlayerSpeed - 6.f * Dt, PlayerSpeed + 3.f * Dt);
			PlayerWent += PlayerSpeed * Dt;
			Player.X = Scene.Player.X + PlayerWent;
		}
		else if (Scene.bRocks)
		{
			// The car of the second drive: forward and back on the spot, up to 0.9 m/s.
			Player.X += 0.6f * static_cast<float>(std::sin(Now * 1.5));
		}
		if (Scene.OncomingEvery > 0.0 && Now >= NextOncoming && Now < Scene.OncomingUntil)
		{
			NextOncoming = Now + Scene.OncomingEvery;
			FMover Other;
			Other.Body.X = 200.f;
			Other.Body.Y = -3.3f;
			Other.Body.DirX = -1.f;
			Other.VX = -8.f;
			Oncoming.push_back(Other);
		}
		for (FMover& Other : Oncoming)
		{
			// They stop for what is in front of them, and go on.
			float Free = 40.f;
			auto See = [&](const FBody& Body) {
				const float Ahead = Other.Body.X - Body.X - 4.4f;
				Free = std::fabs(Body.Y - Other.Body.Y) < 2.f && Ahead > -4.f ? std::fmin(Free, std::fmax(Ahead, 0.f)) : Free;
			};
			for (const FCar& Car : Cars)
			{
				if (!Car.bGone)
				{
					See(Car.Body);
				}
			}
			for (const FMover& Each : Oncoming)
			{
				if (&Each != &Other)
				{
					See(Each.Body);
				}
			}
			const float Want = std::fmin(8.f, std::sqrt(2.f * 3.5f * std::fmax(Free - 2.f, 0.f)));
			Other.VX = -GTPDrive::Clamp(Want, -Other.VX - 6.f * Dt, -Other.VX + 2.f * Dt);
			Other.Body.X += Other.VX * Dt;
		}
		Oncoming.erase(std::remove_if(Oncoming.begin(), Oncoming.end(), [](const FMover& Each) { return Each.Body.X < -40.f; }), Oncoming.end());
		int Waiting = 0;
		for (std::size_t I = 0; I < Cars.size(); ++I)
		{
			FCar& Car = Cars[I];
			if (Car.bGone)
			{
				continue;
			}
			// All it could touch.
			std::vector<FMover> Others = Oncoming;
			Others.push_back({Player, PlayerSpeed, 0.f});
			for (const FBody& Each : Queue)
			{
				FBody Then = Each;
				Then.X += PlayerWent;
				Others.push_back({Then, PlayerSpeed, 0.f});
			}
			for (const FBody& Wall : Scene.Walls)
			{
				Others.push_back({Wall, 0.f, 0.f});
			}
			for (std::size_t J = 0; J < Cars.size(); ++J)
			{
				if (J != I && !Cars[J].bGone)
				{
					Others.push_back({Cars[J].Body, Cars[J].Speed * Cars[J].Body.DirX, Cars[J].Speed * Cars[J].Body.DirY});
				}
			}
			// The look ahead, straight, as wide as a lane.
			auto Look = [&](const FBody& Body, float Sign) {
				const float Dx = Body.X - Car.Body.X, Dy = Body.Y - Car.Body.Y;
				const float Along2 = Sign * (Dx * Car.Body.DirX + Dy * Car.Body.DirY), Aside = std::fabs(-Dx * Car.Body.DirY + Dy * Car.Body.DirX);
				const float Half = Body.HalfLength * std::fabs(Body.DirX * Car.Body.DirX + Body.DirY * Car.Body.DirY) + Body.HalfWidth * std::fabs(Body.DirX * Car.Body.DirY - Body.DirY * Car.Body.DirX);
				const float Wide = Body.HalfWidth * std::fabs(Body.DirX * Car.Body.DirX + Body.DirY * Car.Body.DirY) + Body.HalfLength * std::fabs(Body.DirX * Car.Body.DirY - Body.DirY * Car.Body.DirX);
				return Along2 > 0.f && Aside < Wide + 0.9f ? std::fmax(Along2 - Half - Car.Body.HalfLength, 0.f) : 1.e9f;
			};
			float Gap = Look(Player, 1.f), Behind = 1.e9f;
			long long Who = Gap < 40.f ? 1 : 0;
			float AtX = Player.X, AtY = Player.Y;
			bool bItself = false;
			for (std::size_t J = 0; J < Cars.size(); ++J)
			{
				if (J == I || Cars[J].bGone)
				{
					continue;
				}
				float To = Look(Cars[J].Body, 1.f);
				if (Cars[J].Driver.IsLettingGo() && Cars[J].Body.X > Car.Body.X)
				{
					// On the same lane, ahead: the queue along the lane leaves it room to come back.
					To = std::fmin(To, std::fmax(Cars[J].Body.X - Car.Body.X - 4.2f, 0.f));
				}
				if (To < Gap)
				{
					Gap = To;
					Who = 10 + static_cast<long long>(J);
					AtX = Cars[J].Body.X;
					AtY = Cars[J].Body.Y;
					bItself = true;
				}
				const float From = Look(Cars[J].Body, -1.f);
				Behind = std::fmin(Behind, From);
			}
			for (const FMover& Other : Oncoming)
			{
				Gap = std::fmin(Gap, Look(Other.Body, 1.f));
			}
			const FGTPDriveSettings Near = Driving(Drive);
			FInput In;
			In.Dt = Dt;
			In.Speed = Car.Speed;
			In.Who = Gap < 12.f ? Who : 0;
			In.X = AtX;
			In.Y = AtY;
			In.bDrivesItself = bItself;
			In.bOthersPass = Now - LastRound < 20.0;
			In.bBusy = Car.BackLeft > 0.f;
			if (Car.Driver.bRound)
			{
				(void)GTPDrive::PointAhead(Car.Driver.Plan.Path, Car.Body.X, Car.Body.Y, 3.f, Car.Driver.Closest);
				In.RoundFreeM = FreeAlong(Car.Driver.Plan.Path, Car.Driver.Closest, Car.Body, Others, Near, 10.f, Rules);
				In.PassedSpeed = std::fabs(PlayerSpeed);
				In.PassedByM = Car.Body.X - Player.X;
				if (Car.Driver.IsLettingGo())
				{
					In.LaneFreeM = FreeOnLane(Scene.Lane, Car.Closest, Car.Body, Others, Near, Rules);
					In.LaneOffM = std::fabs(Car.Body.Y);
				}
				In.bRoundDone = Car.Driver.IsAtEnd();
			}
			auto Chain = [&](float Metres, float Stand) {
				std::size_t At = I;
				for (int Step = 0; Step < 10; ++Step)
				{
					Cars[At].BackLeft = Metres;
					Cars[At].StandAfter = Stand;
					std::size_t Next = Cars.size();
					for (std::size_t J = 0; J < Cars.size(); ++J)
					{
						const float Way = Cars[At].Body.X - Cars[J].Body.X;
						Next = !Cars[J].bGone && J != At && Way > 0.f && Way < 13.f && std::fabs(Cars[At].Body.Y - Cars[J].Body.Y) < 2.f ? J : Next;
					}
					if (Next == Cars.size())
					{
						break;
					}
					At = Next;
				}
			};
			const bool bWasRound = Car.Driver.bRound;
			EWant Want = Car.Driver.Step(In, Rules);
			Out.Rejoined += bWasRound && !Car.Driver.bRound && Car.Driver.bRejoined ? 1 : 0;
			if (Want == EWant::Back)
			{
				++Out.Backs;
				++Out.GivenUp;
				Chain(Rules.GiveBackMetres, 1.f);
			}
			if (Want == EWant::Look)
			{
				Want = Car.Driver.Found(Find(Scene.Lane, Car.Closest, Car.Body, Others, Drive, [](const FPlan&) { return true; }, Car.Driver.Cursor, 4, Rules, bWasRound), Rules);
				if (Want == EWant::Round && !bWasRound)
				{
					FirstRound = FirstRound < 0.0 ? Now : FirstRound;
					Car.StandLeft = 0.f;
					++Out.Rounds;
					LastRound = Now;
				}
				else if (Want == EWant::Look)
				{
					++Out.Backs;
					Chain(Car.Driver.Plan.Back + 0.3f, Rules.BackStand);
					Car.StandLeft = 0.f;
				}
				else if (Want == EWant::Leave)
				{
					++Out.Backs;
					Chain(Rules.LeaveMetres, Rules.LeaveStand);
				}
			}
			if (I == 0 && Car.Driver.Blocked >= Rules.HonkSeconds && Out.Horn < 0.0)
			{
				Out.Horn = Now;
			}
			float Steering = 0.f, Goal = 0.f;
			if (Car.BackLeft > 0.f)
			{
				const bool bTrail = Car.Trail.Back(Car.Body.X, Car.Body.Y, Car.Body.DirX, Car.Body.DirY);
				Steering = bTrail ? Car.Trail.Steering(Car.Body.X, Car.Body.Y, Car.Yaw, Drive) : 0.f;
				Goal = Behind > 1.f ? -std::fmin(Rules.LeaveSpeed, std::sqrt(2.f * 2.f * (Behind - 0.8f))) : 0.f;
				if (!bTrail && Car.BackLeft > 6.f && Car.Trail.Points.empty() && Behind < 1.f)
				{
					Car.BackLeft = 0.f;
				}
				Car.BackLeft -= std::fabs(Car.Speed) * Dt;
				Car.BackStopped = std::fabs(Car.Speed) < 0.2f ? Car.BackStopped + Dt : 0.f;
				if (Car.BackStopped > Rules.BackStopped && Behind < 2.f)
				{
					Car.BackLeft = 0.f;
				}
				if (Car.BackLeft <= 0.f)
				{
					Car.StandLeft = Car.StandAfter;
				}
			}
			else if (Car.StandLeft > 0.f)
			{
				Car.StandLeft -= Dt;
			}
			else
			{
				const bool bRound = Car.Driver.bRound;
				const FGTPDriveCommand Command = bRound
					? GTPDrive::Decide(Car.Driver.bReturns ? Scene.Lane : Car.Driver.Plan.Path, Car.Body.X, Car.Body.Y, Car.Yaw, Car.Speed, Rules.Speed,
						  std::fmax((Car.Driver.bReturns ? In.LaneFreeM : (Car.Driver.bLets ? 0.f : In.RoundFreeM)) - 0.4f, 0.f) + Near.SafeGap, Near, Car.Driver.bReturns ? Car.Closest : Car.Driver.Closest)
					: GTPDrive::Decide(Scene.Lane, Car.Body.X, Car.Body.Y, Car.Yaw, Car.Speed, 8.f, Gap < 40.f ? Gap : -1.f, Drive, Car.Closest);
				(void)GTPDrive::PointAhead(Scene.Lane, Car.Body.X, Car.Body.Y, 3.f, Car.Closest);
				Steering = Command.Steering;
				Goal = Command.TargetSpeed;
				Car.Trail.Note(Car.Body.X, Car.Body.Y);
			}
			const float Change = (std::fabs(Goal) < std::fabs(Car.Speed) || Goal * Car.Speed < 0.f ? 6.f : 2.f) * Dt;
			Car.Speed = GTPDrive::Clamp(Goal, Car.Speed - Change, Car.Speed + Change);
			Car.Wheels = Scene.SteerLag > 0.f ? Car.Wheels + (Steering * Scene.SteerScale - Car.Wheels) * std::fmin(Dt / Scene.SteerLag, 1.f) : Steering * Scene.SteerScale;
			Car.Yaw = GTPDrive::WrapAngle(Car.Yaw + Car.Speed * Dt / Drive.WheelBase * std::tan(Car.Wheels * Drive.MaxSteerAngle));
			Car.Body.DirX = std::cos(Car.Yaw);
			Car.Body.DirY = std::sin(Car.Yaw);
			Car.Body.X += Car.Speed * Dt * Car.Body.DirX;
			Car.Body.Y += Car.Speed * Dt * Car.Body.DirY;
			for (const FMover& Other : Others)
			{
				Out.Touches += GTPTrafficJam::Touch(Car.Body, Other.Body, -0.02f) ? 1 : 0;
			}
			Car.Stood = std::fabs(Car.Speed) < 0.3f ? Car.Stood + Dt : 0.f;
			Car.StoodAside = std::fabs(Car.Speed) < 0.3f && std::fabs(Car.Body.Y) > 1.3f && Car.Body.X < 105.f + PlayerWent + 60.f ? Car.StoodAside + Dt : 0.f;
			Out.LongestAside = std::fmax(Out.LongestAside, Car.StoodAside);
			if (!bItself && Gap < 12.f)
			{
				Out.LongestHead = std::fmax(Out.LongestHead, Car.Stood);
			}
			if (Car.PassedAt < 0.0 && std::hypot(Car.Body.X - Player.X, Car.Body.Y - Player.Y) > 6.f && Car.Body.X > Player.X + 2.f)
			{
				Car.PassedAt = Now;
				Out.FirstPast = Out.FirstPast < 0.0 ? Now : Out.FirstPast;
				++Out.Past;
			}
			const bool bOut = Car.Body.X > 140.f || (Car.StandLeft > 0.f && Player.X - Car.Body.X > Scene.UnseenBehind);
			Out.Left += bOut && Car.PassedAt < 0.0 ? 1 : 0;
			Car.bGone = bOut;
			Waiting += !bOut && Car.PassedAt < 0.0 && Player.X - Car.Body.X < 35.f && Player.X - Car.Body.X > 0.f ? 1 : 0;
		}
		Out.Empty = Waiting > 0 ? -1.0 : (Out.Empty < 0.0 ? Now : Out.Empty);
	}
	return Out;
}

void Say(const char* Name, const FResult& R)
{
	std::printf("      %s: horn at %.1f s, first car past at %.1f s, %d past, %d gone back, lane empty at %.1f s, longest stop at the head %.0f s, %d move(s) round, %d back, %d touch(es)\n", Name, R.Horn,
		R.FirstPast, R.Past, R.Left, R.Empty, static_cast<double>(R.LongestHead), R.Rounds, R.Backs, R.Touches);
}
} // namespace

int main()
{
	{
		FStands Watch;
		bool bStands = false;
		for (int I = 0; I < 300; ++I)
		{
			bStands = Watch.Step(1.f / 30.f, 7, 10.f + 0.8f * static_cast<float>(std::sin(I * 0.1)), 0.f);
		}
		Check(bStands && Watch.Seconds > 9.f, "a car that rocks on the spot stands");
		for (int I = 0; I < 300; ++I)
		{
			bStands = Watch.Step(1.f / 30.f, 7, 10.f + static_cast<float>(I) * 0.1f, 0.f);
		}
		Check(!bStands, "a car that drives at 3 m/s does not");
	}
	FScene Base;
	Base.Lane = Straight(240.f);
	Base.Player.X = 110.f;
	{
		const FResult R = Play(Base);
		Say("the other lane is free", R);
		Check(R.Horn > 4.0 && R.Horn < 12.0, "the horn 5 s after it stopped");
		Check(R.FirstPast > 0.0 && R.FirstPast < 22.0, "the first car is past within 20 s, the way there included");
		Check(R.Past == 5 && R.Empty > 0.0 && R.Empty < 60.0, "all five are past within a minute");
		Check(R.Touches == 0, "nobody touches anybody");
		Check(R.LongestHead < 20.f, "nobody stands at the head for long");
	}
	{
		FScene Scene = Base;
		Scene.Player.DirX = std::cos(1.1f);
		Scene.Player.DirY = std::sin(1.1f);
		Scene.Player.Y = 0.6f;
		const FResult R = Play(Scene);
		Say("he stands across the lane", R);
		Check(R.Past == 5 && R.Touches == 0 && R.LongestHead < 45.f, "across the lane: they go round");
	}
	{
		FScene Scene = Base;
		Scene.OncomingEvery = 9.0;
		Scene.Seconds = 150.0;
		const FResult R = Play(Scene);
		Say("a car comes the other way every 9 s", R);
		Check(R.Past >= 4 && R.Touches == 0 && R.LongestHead < 45.f, "oncoming cars: between two of them");
	}
	{
		// A street one car wide.
		FScene Scene = Base;
		for (float X = 0.f; X < 240.f; X += 5.f)
		{
			for (const float Side : {-3.2f, 3.2f})
			{
				FBody Wall;
				Wall.X = X;
				Wall.Y = Side;
				Wall.HalfLength = 2.5f;
				Wall.HalfWidth = 0.9f;
				Scene.Walls.push_back(Wall);
			}
		}
		Scene.UnseenBehind = 25.f;
		const FResult R = Play(Scene);
		Say("walls on both sides", R);
		Check(R.Past == 0 && R.Touches == 0, "walls: nobody goes through");
		Check(R.LongestHead < 45.f && R.Left == 5, "walls: the lane empties, nobody stands 45 s at the head");
	}
	{
		// Any place and heading of his, a straight street or a bend, cars the other way or none, first stops short or far.
		unsigned Seed = 7;
		auto Dice = [&Seed](float Low, float High) {
			Seed = Seed * 1103515245u + 12345u;
			return Low + (High - Low) * static_cast<float>((Seed >> 16) & 0x7fffu) / 32767.f;
		};
		constexpr int Runs = 200;
		int Good = 0, Touching = 0, Long = 0;
		std::vector<float> First;
		for (int Run = 0; Run < Runs; ++Run)
		{
			FScene Scene = Base;
			const float Bend = Run % 3 == 0 ? Dice(-0.9f, 0.9f) : 0.f;
			if (Bend != 0.f)
			{
				// The street turns where he stands.
				for (FGTPDrivePoint& Point : Scene.Lane)
				{
					const float Over = std::fmax(Point.X - 108.f, 0.f);
					Point = {Point.X - Over + Over * std::cos(Bend), Over * std::sin(Bend)};
				}
			}
			Scene.Player.X = Dice(106.f, 114.f);
			Scene.Player.Y = Dice(-0.9f, 0.9f);
			const float Turn = Run % 2 == 0 ? Dice(-0.3f, 0.3f) : Dice(-3.1f, 3.1f);
			Scene.Player.DirX = std::cos(Turn);
			Scene.Player.DirY = std::sin(Turn);
			Scene.OncomingEvery = Bend == 0.f && Run % 4 == 1 ? static_cast<double>(Dice(7.f, 14.f)) : 0.0;
			Scene.StopShort = Run % 5 == 2 ? Dice(0.4f, 3.f) : 0.f;
			Scene.Cars = 1 + Run % 5;
			Scene.Seconds = 120.0;
			const FResult R = Play(Scene);
			Touching += R.Touches > 0 ? 1 : 0;
			Long += R.LongestHead > 45.f ? 1 : 0;
			const bool bGood = R.Past == Scene.Cars && R.Touches == 0 && R.LongestHead <= 45.f;
			Good += bGood ? 1 : 0;
			if (R.FirstPast > 0.0)
			{
				First.push_back(static_cast<float>(R.FirstPast));
			}
		}
		std::sort(First.begin(), First.end());
		std::printf("      %d scenes: all past %d, a touch in %d, over 45 s at the head in %d; first car past after %.0f s in the middle, %.0f s for nine in ten\n", Runs, Good, Touching, Long,
			static_cast<double>(First[First.size() / 2]), static_cast<double>(First[First.size() * 9 / 10]));
		Check(Good >= Runs * 95 / 100 && Long <= Runs / 50, "200 scenes: they get past in 95 of 100");
	}
	{
		// He sets off while they go round him: at walking pace in a queue, for good, or a little further on. Read in the
		// log of 25 December.
		const std::vector<std::vector<float>> Ways = {{5.f, 8.f, 0.f, 5.f, 9.f, 1.f, 7.f, 0.f}, {3.f, 6.f, 12.f, 16.f, 16.f, 6.f, 0.f}, {4.f, 9.f, 10.f}, {3.f, 6.f, 12.f, 17.f, 21.f, 30.f}, {0.f}};
		const char* const Names[] = {"in a queue at walking pace", "20 m further on", "at 10 km/h for good", "for good", "not at all"};
		FResult Sum[2];
		for (int Rule = 0; Rule < 2; ++Rule)
		{
			for (std::size_t Way = 0; Way < Ways.size(); ++Way)
			{
				FResult All;
				unsigned Seed = 11;
				auto Dice = [&Seed](float Low, float High) {
					Seed = Seed * 1103515245u + 12345u;
					return Low + (High - Low) * static_cast<float>((Seed >> 16) & 0x7fffu) / 32767.f;
				};
				constexpr int Runs = 40;
				int Touching = 0, Aside = 0;
				for (int Run = 0; Run < Runs; ++Run)
				{
					FScene Scene = Base;
					Scene.Lane = Straight(600.f);
					Scene.bRocks = false;
					Scene.Rules.bLetsGo = Rule == 1;
					Scene.Drives = Ways[Way];
					Scene.DrivesAfter = static_cast<double>(Dice(0.f, 9.f));
					Scene.Player.Y = Dice(-0.6f, 0.6f);
					Scene.Queue = Run % 3;
					Scene.QueueGap = Dice(2.f, 9.f);
					Scene.OncomingEvery = Run % 4 == 1 ? static_cast<double>(Dice(8.f, 15.f)) : 0.0;
					Scene.SteerLag = Dice(0.1f, 0.35f);
					Scene.SteerScale = Dice(0.9f, 1.1f);
					Scene.Cars = 1 + Run % 4;
					Scene.Seconds = 60.0;
					const FResult R = Play(Scene);
					All.Rounds += R.Rounds;
					All.GivenUp += R.GivenUp;
					All.Rejoined += R.Rejoined;
					All.LongestAside = std::fmax(All.LongestAside, R.LongestAside);
					Aside += R.LongestAside > 6.f ? 1 : 0;
					Touching += R.Touches > 0 ? 1 : 0;
				}
				std::printf("      he drives off %s, %s: %d moves in %d scenes, %d given up beside him, %d back in the lane behind him, longest stop out of the lane %.0f s (over 6 s in %d), a touch in %d\n",
					Names[Way], Rule ? "let go" : "as before", All.Rounds, Runs, All.GivenUp, All.Rejoined, static_cast<double>(All.LongestAside), Aside, Touching);
				Sum[Rule].Rounds += All.Rounds;
				Sum[Rule].GivenUp += All.GivenUp;
				Sum[Rule].Touches += Touching;
			}
		}
		Check(Sum[1].GivenUp * 4 <= Sum[0].GivenUp && Sum[1].GivenUp * 20 <= Sum[1].Rounds, "he drives off: four times fewer moves given up, one in twenty at most");
		Check(Sum[1].Touches <= Sum[0].Touches, "he drives off: no more touches than before");
	}
	std::printf("\n%s (%d failed)\n", Failures ? "FAIL" : "PASS", Failures);
	return Failures ? 1 : 0;
}
