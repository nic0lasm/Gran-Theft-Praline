// Checks how a police car and an officer on foot get round what stands in their way (GTPUnitAvoid.h).
//   g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/vehicles/wanted_sim/unit_avoid_test.cpp -o /tmp/unit_avoid_test && /tmp/unit_avoid_test
#include "GTPDriveLogic.h"
#include "GTPUnitAvoid.h"
#include "GTPUnitRecovery.h"

#include <cmath>
#include <cstdio>
#include <vector>

static int Failures = 0;
#define CHECK(Cond) do { if (!(Cond)) { std::printf("FAIL line %d: %s\n", __LINE__, #Cond); ++Failures; } } while (0)

struct FPost
{
	float X, Y, Radius;
};

// What the game's sweep gives: a ball of BallRadius pushed from (X, Y) along (Dx, Dy) for Length metres.
// Returns the metres pushed before it meets a post (negative: none), and where that post is, right (+) of the line.
static float Sweep(const std::vector<FPost>& Posts, float X, float Y, float Dx, float Dy, float Length, float BallRadius, float& OutLateral)
{
	float Best = -1.f;
	OutLateral = 0.f;
	for (const FPost& Post : Posts)
	{
		const float Rx = Post.X - X;
		const float Ry = Post.Y - Y;
		const float Along = Rx * Dx + Ry * Dy;
		const float Aside = -Rx * Dy + Ry * Dx; // to the right (the game's Y is to the right of its X)
		const float Reach = Post.Radius + BallRadius;
		if (std::fabs(Aside) >= Reach)
		{
			continue;
		}
		const float Hit = Along - std::sqrt(Reach * Reach - Aside * Aside);
		if (Hit > Length || Along < 0.f)
		{
			continue;
		}
		const float Metres = Hit > 0.f ? Hit : 0.f;
		if (Best < 0.f || Metres < Best)
		{
			Best = Metres;
			OutLateral = Aside;
		}
	}
	return Best;
}

struct FRun
{
	bool bTouched = false;
	float FarthestAside = 0.f;
	float EndX = 0.f;
	float EndY = 0.f;
	float EndSpeed = 0.f;
	float Seconds = 0.f;
	FGTPUnitAvoid Avoid;
};

// The car of the game on a straight lane along X, the driving of a chase, the pedals tamed as the director does.
static FRun Drive(const std::vector<FPost>& Posts, bool bAvoid, float UntilX, float MaxSeconds)
{
	const float HalfWidth = 1.075f, Nose = 2.3f, Tail = 2.3f, Dt = 1.f / 60.f;
	FGTPDriveSettings Driving;
	GTPDrive::SetChaseDriving(Driving);
	const FGTPUnitRecoverySettings Recovery;
	const FGTPUnitAvoidSettings S;
	const std::vector<FGTPDrivePoint> Path = {{0.f, 0.f}, {400.f, 0.f}};
	float X = 0.f, Y = 0.f, Yaw = 0.f, Speed = 0.f;
	int Closest = 0;
	FRun Run;
	while (X < UntilX && Run.Seconds < MaxSeconds)
	{
		const FGTPDriveCommand Command = GTPDrive::Decide(Path, X, Y, Yaw, Speed, 60.f / 3.6f, -1.f, Driving, Closest);
		float Throttle = Command.Throttle, Brake = Command.Brake, Steering = Command.Steering;
		if (bAvoid)
		{
			const float Look = FGTPUnitAvoid::LookMetres(Speed, S);
			const float Lean = Yaw + Steering * S.LeanRadians;
			// As in the game: the ball starts 1 m ahead of the car's middle, the bumper is taken 1.3 m further.
			const float StartX = X + std::cos(Yaw), StartY = Y + std::sin(Yaw);
			float Lateral = 0.f, Unused = 0.f;
			const float Raw = Sweep(Posts, StartX, StartY, std::cos(Lean), std::sin(Lean), Look + 1.3f, Run.Avoid.LookRadius(S), Lateral);
			const float Ahead = Raw < 0.f ? -1.f : std::max(0.f, Raw - 1.3f);
			float Left = -1.f, Right = -1.f;
			if (Ahead >= 0.f)
			{
				const float RawLeft = Sweep(Posts, StartX, StartY, std::cos(Lean - S.SideRadians), std::sin(Lean - S.SideRadians), Look + 1.3f, S.LookRadiusM, Unused);
				const float RawRight = Sweep(Posts, StartX, StartY, std::cos(Lean + S.SideRadians), std::sin(Lean + S.SideRadians), Look + 1.3f, S.LookRadiusM, Unused);
				Left = RawLeft < 0.f ? -1.f : std::max(0.f, RawLeft - 1.3f);
				Right = RawRight < 0.f ? -1.f : std::max(0.f, RawRight - 1.3f);
			}
			Run.Avoid.Step(Dt, Speed, Look, Ahead, Lateral, Left, Right, S, Throttle, Brake, Steering);
		}
		GTPUnitRecovery::Tame(Throttle, Brake, Steering, Speed, Driving.MaxLateralAccel, Recovery);
		// A plain car: 3 m/s2 on the throttle, 8 on the brake, the wheels at 45 degrees at full lock.
		Speed = std::max(0.f, Speed + (Throttle * 3.f - Brake * 8.f) * Dt);
		Yaw += Speed / 2.97f * std::tan(Steering * 0.785f) * Dt;
		X += Speed * std::cos(Yaw) * Dt;
		Y += Speed * std::sin(Yaw) * Dt;
		Run.Seconds += Dt;
		Run.FarthestAside = std::max(Run.FarthestAside, std::fabs(Y));
		for (const FPost& Post : Posts)
		{
			// The post in the car's own frame, against the car's rectangle.
			const float Rx = Post.X - X, Ry = Post.Y - Y;
			const float Along = Rx * std::cos(Yaw) + Ry * std::sin(Yaw);
			const float Aside = -Rx * std::sin(Yaw) + Ry * std::cos(Yaw);
			const float Dx = std::max(std::max(-Tail - Along, Along - Nose), 0.f);
			const float Dy = std::max(std::fabs(Aside) - HalfWidth, 0.f);
			if (std::hypot(Dx, Dy) < Post.Radius)
			{
				Run.bTouched = true;
			}
		}
	}
	Run.EndX = X;
	Run.EndY = Y;
	Run.EndSpeed = Speed;
	return Run;
}

// The same car with the look every unit has for cars and people (UGTPAIDriverComponent::ProbeAhead): a ball of 1 m
// pushed 40 m along its heading from its nose, the car stopping 3 m short of what it meets. Cars: the posts a
// standing car is made of. bRound: a standing car is looked at as scenery too, and no longer braked for while a way
// round it is taken (FGTPUnitAvoid::TakesWayRound). Walls: scenery, never met by the probe.
static FRun DriveToCar(const std::vector<FPost>& Cars, const std::vector<FPost>& Walls, bool bRound, float UntilX, float MaxSeconds)
{
	const float HalfWidth = 1.075f, Nose = 2.3f, Tail = 2.3f, Dt = 1.f / 60.f;
	FGTPDriveSettings Driving;
	GTPDrive::SetChaseDriving(Driving);
	Driving.SafeGap = 3.f;
	const FGTPUnitRecoverySettings Recovery;
	const FGTPUnitAvoidSettings S;
	const std::vector<FGTPDrivePoint> Path = {{0.f, 0.f}, {400.f, 0.f}};
	std::vector<FPost> Scenery = Walls;
	if (bRound)
	{
		Scenery.insert(Scenery.end(), Cars.begin(), Cars.end());
	}
	std::vector<FPost> All = Walls;
	All.insert(All.end(), Cars.begin(), Cars.end());
	float X = 0.f, Y = 0.f, Yaw = 0.f, Speed = 0.f;
	int Closest = 0;
	FRun Run;
	while (X < UntilX && Run.Seconds < MaxSeconds)
	{
		float Unused = 0.f;
		const float Met = Sweep(Cars, X + Nose * std::cos(Yaw), Y + Nose * std::sin(Yaw), std::cos(Yaw), std::sin(Yaw), 40.f, 1.f, Unused);
		const float Obstacle = bRound && Run.Avoid.TakesWayRound() ? -1.f : Met;
		const FGTPDriveCommand Command = GTPDrive::Decide(Path, X, Y, Yaw, Speed, 60.f / 3.6f, Obstacle, Driving, Closest);
		float Throttle = Command.Throttle, Brake = Command.Brake, Steering = Command.Steering;
		const float Look = FGTPUnitAvoid::LookMetres(Speed, S);
		const float Lean = Yaw + Steering * S.LeanRadians;
		const float StartX = X + std::cos(Yaw), StartY = Y + std::sin(Yaw);
		float Lateral = 0.f;
		const float Raw = Sweep(Scenery, StartX, StartY, std::cos(Lean), std::sin(Lean), Look + 1.3f, Run.Avoid.LookRadius(S), Lateral);
		const float Ahead = Raw < 0.f ? -1.f : std::max(0.f, Raw - 1.3f);
		float Left = -1.f, Right = -1.f;
		if (Ahead >= 0.f)
		{
			const float RawLeft = Sweep(Scenery, StartX, StartY, std::cos(Lean - S.SideRadians), std::sin(Lean - S.SideRadians), Look + 1.3f, S.LookRadiusM, Unused);
			const float RawRight = Sweep(Scenery, StartX, StartY, std::cos(Lean + S.SideRadians), std::sin(Lean + S.SideRadians), Look + 1.3f, S.LookRadiusM, Unused);
			Left = RawLeft < 0.f ? -1.f : std::max(0.f, RawLeft - 1.3f);
			Right = RawRight < 0.f ? -1.f : std::max(0.f, RawRight - 1.3f);
		}
		Run.Avoid.Step(Dt, Speed, Look, Ahead, Lateral, Left, Right, S, Throttle, Brake, Steering);
		GTPUnitRecovery::Tame(Throttle, Brake, Steering, Speed, Driving.MaxLateralAccel, Recovery);
		Speed = std::max(0.f, Speed + (Throttle * 3.f - Brake * 8.f) * Dt);
		Yaw += Speed / 2.97f * std::tan(Steering * 0.785f) * Dt;
		X += Speed * std::cos(Yaw) * Dt;
		Y += Speed * std::sin(Yaw) * Dt;
		Run.Seconds += Dt;
		Run.FarthestAside = std::max(Run.FarthestAside, std::fabs(Y));
		for (const FPost& Post : All)
		{
			const float Rx = Post.X - X, Ry = Post.Y - Y;
			const float Along = Rx * std::cos(Yaw) + Ry * std::sin(Yaw);
			const float Aside = -Rx * std::sin(Yaw) + Ry * std::cos(Yaw);
			const float Dx = std::max(std::max(-Tail - Along, Along - Nose), 0.f);
			const float Dy = std::max(std::fabs(Aside) - HalfWidth, 0.f);
			if (std::hypot(Dx, Dy) < Post.Radius)
			{
				Run.bTouched = true;
			}
		}
	}
	Run.EndX = X;
	Run.EndY = Y;
	Run.EndSpeed = Speed;
	return Run;
}

// A right-angled bend to the right between buildings, a car standing just after it, taken by a unit from 60 m before.
// What it runs into stops it dead, and its recovery backs it off (GTPUnitRecovery.h). Returns how long it takes to 45 m
// past the bend.
struct FBend
{
	float Seconds = 0.f;
	int Hits = 0;
	int BackOffs = 0;
	int Changes = 0;
	bool bGivenUp = false;
};

static FBend DriveBend(float CarX, float CarY, float StartAside, const FGTPUnitAvoidSettings& S, const FGTPUnitRecoverySettings& Recovery, bool bTouch, float GapM = 6.f)
{
	const float HalfWidth = 1.075f, Nose = 2.3f, Tail = 2.3f, Dt = 1.f / 60.f;
	FGTPDriveSettings Driving;
	GTPDrive::SetChaseDriving(Driving);
	// The lane: along X to 52 m, round a bend of 8 m, then along Y at X = 60.
	std::vector<FGTPDrivePoint> Path;
	for (float X = 0.f; X < 52.f; X += 4.f)
	{
		Path.push_back({X, 0.f});
	}
	for (float Angle = 0.f; Angle < 1.571f; Angle += 0.196f)
	{
		Path.push_back({52.f + 8.f * std::sin(Angle), 8.f - 8.f * std::cos(Angle)});
	}
	for (float Y = 10.f; Y < 160.f; Y += 4.f)
	{
		Path.push_back({60.f, Y});
	}
	std::vector<FPost> Posts;
	for (float Along = 0.f; Along < 120.f; Along += 0.5f)
	{
		// The building inside the bend, its two faces GapM from the lane, and those across the street.
		if (Along <= 60.f - GapM)
		{
			Posts.push_back({Along, GapM + 0.5f, 0.5f});
		}
		Posts.push_back({59.5f - GapM, GapM + 0.5f + Along, 0.5f});
		Posts.push_back({Along < 68.f ? Along : 68.f, -6.5f, 0.5f});
		Posts.push_back({67.5f, -6.5f + Along, 0.5f});
	}
	for (float Along = -1.2f; Along < 1.3f; Along += 0.8f)
	{
		Posts.push_back({CarX, CarY + Along, 0.9f});
	}
	const auto Touches = [&](float X, float Y, float Yaw)
	{
		for (const FPost& Post : Posts)
		{
			const float Rx = Post.X - X, Ry = Post.Y - Y;
			const float Along = Rx * std::cos(Yaw) + Ry * std::sin(Yaw);
			const float Aside = -Rx * std::sin(Yaw) + Ry * std::cos(Yaw);
			const float Dx = std::max(std::max(-Tail - Along, Along - Nose), 0.f);
			const float Dy = std::max(std::fabs(Aside) - HalfWidth, 0.f);
			if (std::hypot(Dx, Dy) < Post.Radius)
			{
				return true;
			}
		}
		return false;
	};
	float X = 0.f, Y = StartAside, Yaw = 0.f, Speed = 14.f;
	int Closest = 0;
	bool bAgainst = false;
	FGTPUnitAvoid Avoid;
	FGTPUnitRecovery Back;
	FBend Bend;
	float AskedThrottle = 0.f, AskedSteer = 0.f;
	while (Y < 53.f && Bend.Seconds < 40.f && !Back.IsGivenUp())
	{
		Bend.Seconds += Dt;
		float Throttle = 0.f, Brake = 0.f, Steering = 0.f, Accel = 0.f;
		if (Back.Step(Dt, Speed * 3.6f, AskedThrottle, AskedSteer, 4, 1.f, X, Y, Recovery, bTouch ? Avoid.LastAheadM : -1.f) == FGTPUnitRecovery::EState::BackingOff)
		{
			AskedThrottle = 0.f;
			Steering = Back.BackSteer;
			Accel = Speed > -5.f ? -3.f * Recovery.BackPedal : 0.f;
		}
		else
		{
			const FGTPDriveCommand Command = GTPDrive::Decide(Path, X, Y, Yaw, Speed, 80.f / 3.6f, -1.f, Driving, Closest);
			Throttle = AskedThrottle = Command.Throttle;
			Brake = Command.Brake;
			Steering = Command.Steering;
			const float Look = FGTPUnitAvoid::LookMetres(Speed, S);
			const float Lean = Yaw + Steering * S.LeanRadians;
			const float StartX = X + std::cos(Yaw), StartY = Y + std::sin(Yaw);
			float Lateral = 0.f, Unused = 0.f;
			const float Raw = Speed > -0.5f ? Sweep(Posts, StartX, StartY, std::cos(Lean), std::sin(Lean), Look + 1.3f, Avoid.LookRadius(S), Lateral) : -1.f;
			const float Ahead = Raw < 0.f ? -1.f : std::max(0.f, Raw - 1.3f);
			float Left = -1.f, Right = -1.f;
			if (Ahead >= 0.f)
			{
				const float RawLeft = Sweep(Posts, StartX, StartY, std::cos(Lean - S.SideRadians), std::sin(Lean - S.SideRadians), Look + 1.3f, S.LookRadiusM, Unused);
				const float RawRight = Sweep(Posts, StartX, StartY, std::cos(Lean + S.SideRadians), std::sin(Lean + S.SideRadians), Look + 1.3f, S.LookRadiusM, Unused);
				Left = RawLeft < 0.f ? -1.f : std::max(0.f, RawLeft - 1.3f);
				Right = RawRight < 0.f ? -1.f : std::max(0.f, RawRight - 1.3f);
			}
			Avoid.Step(Dt, Speed, Look, Ahead, Lateral, Left, Right, S, Throttle, Brake, Steering);
			AskedSteer = Steering;
			GTPUnitRecovery::Tame(Throttle, Brake, Steering, Speed, Driving.MaxLateralAccel, Recovery);
			Accel = Throttle * 3.f - (Speed > 0.f ? Brake * 8.f : 0.f);
			Accel = Speed < 0.f ? 8.f : Accel;
		}
		Speed += Accel * Dt;
		const float NewYaw = Yaw + Speed / 2.97f * std::tan(Steering * 0.785f) * Dt;
		const float NewX = X + Speed * std::cos(NewYaw) * Dt, NewY = Y + Speed * std::sin(NewYaw) * Dt;
		if (Touches(NewX, NewY, NewYaw))
		{
			Bend.Hits += bAgainst ? 0 : 1;
			bAgainst = true;
			Speed = 0.f;
			continue;
		}
		bAgainst = false;
		X = NewX;
		Y = NewY;
		Yaw = NewYaw;
	}
	Bend.BackOffs = Back.BackOffs;
	Bend.Changes = Avoid.Changes;
	Bend.bGivenUp = Back.IsGivenUp();
	return Bend;
}

// A car 4.2 m long and 1.8 m wide that stands along X, its middle at (X, Y): four posts.
static std::vector<FPost> StandingCar(float X, float Y)
{
	return {{X - 1.2f, Y, 0.9f}, {X - 0.4f, Y, 0.9f}, {X + 0.4f, Y, 0.9f}, {X + 1.2f, Y, 0.9f}};
}

// An officer walking at 4.3 m/s from (X, Y) to the goal, boxes in his way. Returns the seconds taken (negative: not there in MaxSeconds).
struct FBox
{
	float MinX, MinY, MaxX, MaxY;
};

static bool InBox(const FBox& B, float X, float Y, float Grow)
{
	return X > B.MinX - Grow && X < B.MaxX + Grow && Y > B.MinY - Grow && Y < B.MaxY + Grow;
}

// A step of 1.5 m looked along (Dx, Dy): true when a box is met, with the face met turned (Nx, Ny).
static bool Look(const std::vector<FBox>& Boxes, float X, float Y, float Dx, float Dy, float& Nx, float& Ny)
{
	const float Body = 0.3f;
	for (float Along = 0.05f; Along <= 1.5f; Along += 0.05f)
	{
		const float Px = X + Dx * Along, Py = Y + Dy * Along;
		for (const FBox& B : Boxes)
		{
			if (!InBox(B, Px, Py, Body))
			{
				continue;
			}
			// The face nearest the point before it went in.
			const float Qx = Px - Dx * 0.05f, Qy = Py - Dy * 0.05f;
			const float Left = B.MinX - Body - Qx, Right = Qx - (B.MaxX + Body), Down = B.MinY - Body - Qy, Up = Qy - (B.MaxY + Body);
			const float Most = std::max(std::max(Left, Right), std::max(Down, Up));
			Nx = Most == Left ? -1.f : (Most == Right ? 1.f : 0.f);
			Ny = Nx != 0.f ? 0.f : (Most == Down ? -1.f : 1.f);
			return true;
		}
	}
	return false;
}

static float Walk(const std::vector<FBox>& Boxes, float X, float Y, float GoalX, float GoalY, bool bDetour, float MaxSeconds, FGTPFootDetour& Detour)
{
	const float Dt = 1.f / 30.f, Speed = 4.3f;
	float Seconds = 0.f;
	while (Seconds < MaxSeconds)
	{
		const float ToGoal = std::hypot(GoalX - X, GoalY - Y);
		if (ToGoal < 2.f)
		{
			return Seconds;
		}
		const float WantX = (GoalX - X) / ToGoal, WantY = (GoalY - Y) / ToGoal;
		float DirX = WantX, DirY = WantY;
		if (bDetour)
		{
			float Nx = 0.f, Ny = 0.f, N2x = 0.f, N2y = 0.f;
			const bool bBlocked = Look(Boxes, X, Y, WantX, WantY, Nx, Ny);
			bool bAlongBlocked = false;
			if (bBlocked)
			{
				float Ax = 0.f, Ay = 0.f;
				Detour.Along(WantX, WantY, Nx, Ny, Ax, Ay);
				bAlongBlocked = Look(Boxes, X, Y, Ax, Ay, N2x, N2y);
			}
			Detour.Step(Dt, X, Y, WantX, WantY, bBlocked, Nx, Ny, bAlongBlocked, N2x, N2y, DirX, DirY);
		}
		// He slides along what he walks into, as a character does: the part of the step that goes in is lost.
		float Nx = X + DirX * Speed * Dt, Ny = Y + DirY * Speed * Dt;
		for (const FBox& B : Boxes)
		{
			if (InBox(B, Nx, Ny, 0.3f))
			{
				if (!InBox(B, Nx, Y, 0.3f))
				{
					Ny = Y;
				}
				else if (!InBox(B, X, Ny, 0.3f))
				{
					Nx = X;
				}
				else
				{
					Nx = X;
					Ny = Y;
				}
			}
		}
		X = Nx;
		Y = Ny;
		Seconds += Dt;
	}
	return -1.f;
}

int main()
{
	const FGTPUnitAvoidSettings S;
	{
		// Nothing ahead: the driving is left alone.
		FGTPUnitAvoid A;
		float Throttle = 0.8f, Brake = 0.f, Steering = 0.3f;
		A.Step(0.016f, 12.f, FGTPUnitAvoid::LookMetres(12.f, S), -1.f, 0.f, -1.f, -1.f, S, Throttle, Brake, Steering);
		CHECK(Throttle == 0.8f && Brake == 0.f && Steering == 0.3f && A.Side == 0 && A.Rounds == 0);
	}
	{
		// A lamp post 8 m ahead at 43 km/h, a little to the right of the line, both ways round free: round it by the
		// left, and slower (from 43 km/h the car cannot be sure to turn in 8 m).
		FGTPUnitAvoid A;
		float Throttle = 1.f, Brake = 0.f, Steering = 0.f;
		A.Step(0.016f, 12.f, 10.8f, 8.f, 0.3f, -1.f, -1.f, S, Throttle, Brake, Steering);
		CHECK(A.Side == -1 && Steering <= -S.MinSteer && Throttle == 0.f && Brake > 0.f && A.Rounds == 1);
		// The side is kept while the hold lasts, even when the other one looks better for a frame.
		Steering = 0.2f;
		A.Step(0.016f, 11.f, 9.9f, 6.f, 0.3f, 2.f, -1.f, S, Throttle, Brake, Steering);
		CHECK(A.Side == -1 && Steering < 0.f && A.Rounds == 1);
		// Past it: for the rest of the hold the wheel does not turn back to the right.
		Steering = 0.5f;
		Throttle = 1.f;
		Brake = 0.f;
		A.Step(0.016f, 9.f, 8.1f, -1.f, 0.f, -1.f, -1.f, S, Throttle, Brake, Steering);
		CHECK(Steering == 0.f && Throttle == 1.f && Brake == 0.f);
		// The hold over: the driving has the wheel again.
		Steering = 0.5f;
		A.Step(2.f, 9.f, 8.1f, -1.f, 0.f, -1.f, -1.f, S, Throttle, Brake, Steering);
		CHECK(Steering == 0.5f && A.Side == 0);
	}
	{
		// A wall to the left of what is ahead: round it by the right.
		FGTPUnitAvoid A;
		float Throttle = 1.f, Brake = 0.f, Steering = -0.1f;
		A.Step(0.016f, 6.f, 5.4f, 4.f, -0.2f, 3.f, -1.f, S, Throttle, Brake, Steering);
		CHECK(A.Side == 1 && Steering >= S.MinSteer);
	}
	{
		// A wall across the way, 1 m from the bumper, no better either side: the car stands, counted once.
		FGTPUnitAvoid A;
		float Throttle = 1.f, Brake = 0.f, Steering = 0.f;
		A.Step(0.016f, 0.2f, 5.f, 1.f, 0.f, 1.2f, 0.8f, S, Throttle, Brake, Steering);
		CHECK(A.Side == 0 && Throttle == 0.f && Brake == 1.f && A.Blocked == 1);
		Throttle = 1.f;
		Brake = 0.f;
		A.Step(0.016f, 0.f, 5.f, 1.f, 0.f, 1.2f, 0.8f, S, Throttle, Brake, Steering);
		CHECK(Throttle == 0.f && Brake == 1.f && A.Blocked == 1);
	}
	{
		// The whole thing driven: a post on the lane, 30 cm right of its middle, 60 m from the start. Without the
		// look the car runs into it; with it the car goes round, does not touch it, and is back on its lane.
		const std::vector<FPost> Posts = {{60.f, 0.3f, 0.2f}};
		const FRun Blind = Drive(Posts, false, 120.f, 60.f);
		CHECK(Blind.bTouched);
		const FRun Seeing = Drive(Posts, true, 120.f, 60.f);
		std::printf("post on the lane: touched %d, %.1f m aside at most, %.1f s to 120 m (%.1f s blind), %d way(s) round, ends %.2f m from the lane at %.0f km/h\n",
			Seeing.bTouched ? 1 : 0, Seeing.FarthestAside, Seeing.Seconds, Blind.Seconds, Seeing.Avoid.Rounds, Seeing.EndY, Seeing.EndSpeed * 3.6f);
		CHECK(!Seeing.bTouched && Seeing.EndX >= 120.f && std::fabs(Seeing.EndY) < 1.f && Seeing.FarthestAside < 4.f);
		CHECK(Seeing.Seconds < Blind.Seconds + 4.f && Seeing.Avoid.Rounds >= 1 && Seeing.Avoid.Blocked == 0);
	}
	{
		// Gate 103: a traffic car stands on the lane, 84 m from a player who has stopped. The units stop behind it, push,
		// back off and come again, three of them in a queue, and the level is lost 40 s later. Seen only as a car, the
		// unit stands behind it for good; seen as scenery too, it goes round and drives on.
		CHECK(FGTPUnitAvoid::IsStandingCar(0.f, false, S) && FGTPUnitAvoid::IsStandingCar(-1.f, false, S));
		// One that drives is followed or braked for, and the car of the man they are after is never gone round.
		CHECK(!FGTPUnitAvoid::IsStandingCar(2.f, false, S) && !FGTPUnitAvoid::IsStandingCar(0.f, true, S));
		const std::vector<FPost> Clio = StandingCar(60.f, 0.f);
		const FRun Behind = DriveToCar(Clio, {}, false, 120.f, 30.f);
		const FRun Round = DriveToCar(Clio, {}, true, 120.f, 30.f);
		std::printf("a car that stands on the lane: as until gate 103 the unit ends %.1f m short of 120 m after %.0f s; going round it: touched %d, %.1f m aside at most, %.1f s to 120 m, %d way(s) round, ends %.2f m from the lane\n",
			120.f - Behind.EndX, Behind.Seconds, Round.bTouched ? 1 : 0, Round.FarthestAside, Round.Seconds, Round.Avoid.Rounds, Round.EndY);
		CHECK(!Behind.bTouched && Behind.EndX < 57.f && Behind.EndSpeed < 0.1f);
		CHECK(!Round.bTouched && Round.EndX >= 120.f && Round.FarthestAside < 4.5f && std::fabs(Round.EndY) < 1.f && Round.Seconds < 20.f);
		// The car stands a little to one side of the lane: round it by the other.
		const FRun RoundLeft = DriveToCar(StandingCar(60.f, 0.5f), {}, true, 120.f, 30.f);
		const FRun RoundRight = DriveToCar(StandingCar(60.f, -0.5f), {}, true, 120.f, 30.f);
		CHECK(!RoundLeft.bTouched && RoundLeft.EndX >= 120.f && !RoundRight.bTouched && RoundRight.EndX >= 120.f);
		// Two cars one behind the other (the queue of gate 103): round both.
		std::vector<FPost> Queue = StandingCar(60.f, 0.f);
		const std::vector<FPost> Second = StandingCar(66.f, 0.2f);
		Queue.insert(Queue.end(), Second.begin(), Second.end());
		const FRun RoundQueue = DriveToCar(Queue, {}, true, 120.f, 30.f);
		std::printf("two cars that stand one behind the other: touched %d, %.1f m aside at most, %.1f s to 120 m\n", RoundQueue.bTouched ? 1 : 0, RoundQueue.FarthestAside, RoundQueue.Seconds);
		CHECK(!RoundQueue.bTouched && RoundQueue.EndX >= 120.f);
		// A street no wider than the car that stands in it, walls 1.6 m from the lane's middle: no way round, the unit
		// stands short of it and touches nothing.
		std::vector<FPost> Walls;
		for (float X = 0.f; X <= 120.f; X += 0.5f)
		{
			Walls.push_back({X, 2.1f, 0.5f});
			Walls.push_back({X, -2.1f, 0.5f});
		}
		const FRun Narrow = DriveToCar(Clio, Walls, true, 120.f, 30.f);
		std::printf("the same in a street with no room: touched %d, ends %.1f m short of the car\n", Narrow.bTouched ? 1 : 0, 57.9f - Narrow.EndX - 2.3f);
		CHECK(!Narrow.bTouched && Narrow.EndX < 57.f);
	}
	{
		// Flights of 23/12: the bend of the quay, with a car standing at its end. Every place of that car, the unit a little
		// to the left or to the right of its lane: with the rules of that evening, and with those of now.
		FGTPUnitAvoidSettings HeldSide = S;
		HeldSide.ChangeSeconds = 100.f;
		HeldSide.LeanRadians = 0.35f;
		HeldSide.SideRadians = 0.6f;
		HeldSide.RoundRadiusM = 1.35f;
		FGTPUnitRecoverySettings Slow;
		Slow.BackSeconds = 1.8f;
		Slow.BackPedal = 0.7f;
		Slow.MaxBackOffs = 3;
		Slow.MaxDeadBackOffs = 2;
		FBend Sum[2];
		float Worst[2] = {0.f, 0.f};
		int Lost[2] = {0, 0}, Runs = 0;
		for (float CarY = 10.f; CarY <= 26.f; CarY += 2.f)
		{
			for (float CarX = 57.f; CarX <= 63.f; CarX += 1.f)
			{
				for (float Aside = -1.f; Aside <= 1.f; Aside += 1.f)
				{
					// Streets of three widths, one after the other.
					const float GapM = 4.5f + 1.5f * static_cast<float>(Runs % 3);
					const FBend Bends[2] = {DriveBend(CarX, CarY, Aside, HeldSide, Slow, false, GapM), DriveBend(CarX, CarY, Aside, S, FGTPUnitRecoverySettings(), true, GapM)};
					for (int Now = 0; Now < 2; ++Now)
					{
						Sum[Now].Seconds += Bends[Now].Seconds;
						Sum[Now].Hits += Bends[Now].Hits;
						Sum[Now].BackOffs += Bends[Now].BackOffs;
						Sum[Now].Changes += Bends[Now].Changes;
						Lost[Now] += Bends[Now].bGivenUp || Bends[Now].Seconds >= 40.f ? 1 : 0;
						Worst[Now] = std::max(Worst[Now], Bends[Now].Seconds);
					}
					++Runs;
				}
			}
		}
		for (int Now = 0; Now < 2; ++Now)
		{
			std::printf("a bend with a car standing after it, %s, %d runs: %.1f s on average, %.1f s at worst, %d shock(s), %d back-off(s), %d change(s) of side, %d unit(s) lost\n",
				Now ? "now" : "before", Runs, Sum[Now].Seconds / static_cast<float>(Runs), Worst[Now], Sum[Now].Hits, Sum[Now].BackOffs, Sum[Now].Changes, Lost[Now]);
		}
		CHECK(Sum[0].Hits > 10 && Sum[1].Hits * 5 <= Sum[0].Hits && Lost[1] == 0);
		CHECK(Sum[1].Seconds + static_cast<float>(Runs) < Sum[0].Seconds);
		// The bend with nothing in it: nothing touched, no time lost.
		const FBend Empty = DriveBend(200.f, 200.f, 0.f, S, FGTPUnitRecoverySettings(), true);
		CHECK(Empty.Hits == 0 && Empty.BackOffs == 0 && Empty.Seconds < 9.5f);
	}
	{
		// The same post dead on the middle of the lane.
		const std::vector<FPost> Posts = {{60.f, 0.f, 0.2f}};
		const FRun Seeing = Drive(Posts, true, 120.f, 60.f);
		std::printf("post dead ahead: touched %d, %.1f m aside at most, %.1f s to 120 m\n", Seeing.bTouched ? 1 : 0, Seeing.FarthestAside, Seeing.Seconds);
		CHECK(!Seeing.bTouched && Seeing.EndX >= 120.f && std::fabs(Seeing.EndY) < 1.f);
	}
	{
		// Parked cars along the right of the lane, their sides 1.4 m from its middle (the car's own side is 1.08 m
		// from it): nothing is in the way, the unit must not be slowed.
		std::vector<FPost> Posts;
		for (float X = 20.f; X <= 110.f; X += 1.f)
		{
			Posts.push_back({X, 2.3f, 0.9f});
		}
		const FRun Free = Drive({}, true, 120.f, 60.f);
		const FRun Seeing = Drive(Posts, true, 120.f, 60.f);
		std::printf("parked cars beside the lane: touched %d, %.1f s to 120 m (%.1f s with nothing there), %d way(s) round\n", Seeing.bTouched ? 1 : 0,
			Seeing.Seconds, Free.Seconds, Seeing.Avoid.Rounds);
		CHECK(!Seeing.bTouched && Seeing.Seconds < Free.Seconds + 0.5f && Seeing.Avoid.Rounds == 0);
	}
	{
		// A wall across the road 60 m away, 30 m to each side, as at the end of a street: the car turns along it and
		// goes round its end, without touching it.
		std::vector<FPost> Posts;
		for (float Y = -30.f; Y <= 30.f; Y += 0.5f)
		{
			Posts.push_back({60.f, Y, 0.5f});
		}
		const FRun Seeing = Drive(Posts, true, 59.f, 12.f);
		std::printf("wall across: touched %d, at %.1f m and %.1f m aside after %.0f s, %.0f km/h, %d way(s) round\n", Seeing.bTouched ? 1 : 0, Seeing.EndX, Seeing.EndY,
			Seeing.Seconds, Seeing.EndSpeed * 3.6f, Seeing.Avoid.Rounds);
		CHECK(!Seeing.bTouched && Seeing.Avoid.Rounds >= 1 && Seeing.FarthestAside > 30.f);
	}
	{
		// A dead end: the same wall and one each side of the road, 4 m from its middle. The car stops short and stands.
		std::vector<FPost> Posts;
		for (float Y = -4.f; Y <= 4.f; Y += 0.5f)
		{
			Posts.push_back({60.f, Y, 0.5f});
		}
		for (float X = 20.f; X <= 60.f; X += 0.5f)
		{
			Posts.push_back({X, -4.f, 0.5f});
			Posts.push_back({X, 4.f, 0.5f});
		}
		const FRun Seeing = Drive(Posts, true, 120.f, 20.f);
		std::printf("dead end: touched %d, stands at %.1f m, %.0f km/h, stood %d time(s)\n", Seeing.bTouched ? 1 : 0, Seeing.EndX, Seeing.EndSpeed * 3.6f,
			Seeing.Avoid.Blocked);
		CHECK(!Seeing.bTouched && Seeing.EndSpeed < 1.f && Seeing.EndX < 60.f && Seeing.Avoid.Blocked >= 1);
	}
	{
		// The officer of gate 75: a building between him and the player, 36 m away. Walking straight he never gets
		// there; following the wall he does, in about the time the way round takes at his pace.
		const std::vector<FBox> Boxes = {{10.f, -12.f, 22.f, 9.f}};
		FGTPFootDetour None, Detour;
		CHECK(Walk(Boxes, 0.f, 0.f, 36.f, 0.f, false, 60.f, None) < 0.f);
		const float Seconds = Walk(Boxes, 0.f, 0.f, 36.f, 0.f, true, 60.f, Detour);
		std::printf("officer round a building: %.1f s, %d detour(s), %d change(s) of hand\n", Seconds, Detour.Detours, Detour.Flips);
		CHECK(Seconds > 0.f && Seconds < 20.f && Detour.Detours >= 1);
	}
	{
		// A corner he walks into (two walls, an L open towards him): he gets out of it and round.
		const std::vector<FBox> Boxes = {{10.f, -6.f, 12.f, 6.f}, {4.f, 6.f, 12.f, 8.f}};
		FGTPFootDetour Detour;
		const float Seconds = Walk(Boxes, 0.f, 3.f, 30.f, 3.f, true, 60.f, Detour);
		std::printf("officer out of a corner: %.1f s, %d detour(s), %d change(s) of hand\n", Seconds, Detour.Detours, Detour.Flips);
		CHECK(Seconds > 0.f && Seconds < 25.f);
	}
	{
		// Nothing in the way: straight there.
		FGTPFootDetour Detour;
		const float Seconds = Walk({}, 0.f, 0.f, 36.f, 0.f, true, 60.f, Detour);
		CHECK(Seconds > 7.f && Seconds < 9.f && Detour.Detours == 0);
	}
	std::printf(Failures == 0 ? "unit avoid: all checks passed\n" : "unit avoid: %d check(s) failed\n", Failures);
	return Failures == 0 ? 0 : 1;
}
