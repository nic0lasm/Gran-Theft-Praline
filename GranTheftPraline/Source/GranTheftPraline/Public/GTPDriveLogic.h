#pragma once

// Driving decisions of a non-player driver, written without engine types so
// they can be simulated outside Unreal (tools/vehicles/traffic_sim).
// Units: metres, seconds, radians; x east, y north is fine, any right-handed
// or left-handed plane works as long as yaw is measured the same way.
//
// - Steering: pure pursuit towards a point LookAhead metres along the path.
// - Speed: the lane's limit, lowered before bends (lateral acceleration cap)
//   and to stop SafeGap metres behind whatever is ahead. Behind a moving car whose
//   speed is known, the Intelligent Driver Model (Treiber, Hennecke, Helbing 2000,
//   the car-following law also used by CARLA-style traffic managers) sets the speed:
//   a time gap instead of a stop at every car, so queues move off together.
// - Pedals: proportional throttle, brake when too fast; never both.
// - Junctions: one car at a time crosses a junction (FGTPJunctionTable);
//   the others wait at a stop line. Lights and priorities come in 0.9.

#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>
#include <unordered_map>
#include <vector>

struct FGTPDrivePoint
{
	float X = 0.f;
	float Y = 0.f;
};

struct FGTPDriveSettings
{
	float WheelBase = 2.6f;
	float MaxSteerAngle = 0.6f;          // about 35 degrees at full lock
	float LookAheadMin = 5.f;
	float LookAheadPerSpeed = 0.6f;      // extra metres per m/s
	float MaxLateralAccel = 2.2f;        // calm city driving
	float ComfortDecel = 3.5f;
	float SafeGap = 4.f;                 // metres kept to the obstacle ahead, bumper to bumper
	float IdmTimeGap = 1.4f;             // seconds kept behind a moving car (IDM T)
	float IdmMaxAccel = 1.6f;            // m/s2 (IDM a)
	float IdmHorizon = 1.f;              // seconds: the IDM acceleration becomes a target speed
	float ThrottleGain = 0.35f;
	float BrakeGain = 0.4f;
};

namespace GTPDrive
{
	/** A place in a path as a vector wants it: the paths are counted with signed numbers here. */
	inline std::size_t Idx(int I)
	{
		return static_cast<std::size_t>(I);
	}

	/**
	 * Chases and demos (the police units, the car the chase demo drives): a flight, not a drive.
	 *
	 * The car is the game's own (2.97 m between the axles, 45 degrees at full lock), bends are taken at 6 m/s2.
	 * The braking planned (4 m/s2) is well under what the car gives, and the brake answers the whole error:
	 * with 6 or 7 m/s2 planned and a brake at 0.4 of the error, the pedals ran behind the plan and the car
	 * reached a corner worth 19 km/h at 26 to 54 km/h (tools/vehicles/wanted_sim/corner_drive_test.cpp, brakes
	 * of 6 and 9 m/s2). The point aimed at is nearer (3 m + 0.5 s) so a right angle is cut by 1.5 m, not 2.4 m.
	 */
	inline void SetChaseDriving(FGTPDriveSettings& S)
	{
		S.WheelBase = 2.97f;
		S.MaxSteerAngle = 0.785f;
		S.MaxLateralAccel = 6.f;
		S.ComfortDecel = 4.f;
		S.ThrottleGain = 0.8f;
		S.BrakeGain = 1.f;
		S.LookAheadMin = 3.f;
		S.LookAheadPerSpeed = 0.5f;
	}

	/**
	 * The police units: the chase driving, bends at 8 m/s2 and a braking of 6 m/s2 planned.
	 *
	 * Five flights measured (gate 113 four times, gate 115): the units average 33 to 42 km/h after a player at 57, half
	 * of the time with the throttle down, picking up again from a corner taken at 17 km/h where he takes it at 35. The
	 * 6 m/s2 were set for cars whose centre of mass stood 71 cm up and that rolled over before they slid; it is at
	 * 46 cm since the step on the feel of the car (AGTPVehicle::LowerOwnCentreOfMass), and a braked car stops from
	 * 50 km/h in 9.8 m, 9.8 m/s2. The filmed flight's car keeps the chase driving it was tuned with.
	 */
	inline void SetPoliceDriving(FGTPDriveSettings& S)
	{
		SetChaseDriving(S);
		S.MaxLateralAccel = 8.f;
		S.ComfortDecel = 6.f;
	}
}

struct FGTPDriveCommand
{
	float Throttle = 0.f;
	float Brake = 0.f;
	float Steering = 0.f;    // -1 left, +1 right (positive yaw rate)
	float TargetSpeed = 0.f; // m/s, for debugging
	/** What set TargetSpeed (logs of chases): see GTPDrive::ELimit. */
	int Limit = 0;
};

namespace GTPDrive
{
	/** Why the car wants the speed it wants: the posted or given limit, a bend, a car it follows, an obstacle, the end of the known path. */
	enum ELimit { LimitLane = 0, LimitBend = 1, LimitFollow = 2, LimitObstacle = 3, LimitPathEnd = 4, LimitCount = 5 };

	inline float WrapAngle(float A)
	{
		while (A > 3.14159265f) A -= 6.2831853f;
		while (A < -3.14159265f) A += 6.2831853f;
		return A;
	}

	inline float Clamp(float V, float Lo, float Hi) { return V < Lo ? Lo : (V > Hi ? Hi : V); }

	/** What a driver keeps of the lane it leaves, in metres of path (KeptBehind). */
	constexpr float KeepBehindMetres = 12.f;

	/**
	 * The last points of the first Count points of Path that cover Metres of it, the last of them included: what a
	 * driver keeps, at the head of its path, of the lane it leaves.
	 *
	 * A driver's path is the lanes ahead of it, and it dropped a lane whole the moment its closest point was on the
	 * next one. Where lanes meet in a corner, that is in the middle of the corner: the bend is measured with the path
	 * before a vertex (BendSpeedAt), there was none any more, and the corner was no longer one. Gate of candidate 83:
	 * the speed wanted went from 24 to 57 km/h in the corner from the quay to the rue Childebert, and the flight's
	 * car got the whole throttle at full lock.
	 */
	inline std::vector<FGTPDrivePoint> KeptBehind(const std::vector<FGTPDrivePoint>& Path, int Count, float Metres = KeepBehindMetres)
	{
		const int N = Count < static_cast<int>(Path.size()) ? Count : static_cast<int>(Path.size());
		int First = N - 1;
		float Covered = 0.f;
		while (First > 0 && Covered < Metres)
		{
			Covered += std::hypot(Path[Idx(First)].X - Path[Idx(First - 1)].X, Path[Idx(First)].Y - Path[Idx(First - 1)].Y);
			--First;
		}
		return N > 0 ? std::vector<FGTPDrivePoint>(Path.begin() + First, Path.begin() + N) : std::vector<FGTPDrivePoint>();
	}

	/** The point Distance metres along Path ahead of a car at (X, Y); also returns the index of the path point closest to it. */
	inline FGTPDrivePoint PointAhead(const std::vector<FGTPDrivePoint>& Path, float X, float Y, float Distance, int& InOutClosest)
	{
		const int N = static_cast<int>(Path.size());
		if (N == 0)
		{
			return {X, Y};
		}
		// Search forward from the last closest point only: a lane never goes back.
		int Best = InOutClosest < 0 ? 0 : (InOutClosest >= N ? N - 1 : InOutClosest);
		float BestD = 1e30f;
		for (int I = Best; I < N && I < Best + 12; ++I)
		{
			const float D = (Path[Idx(I)].X - X) * (Path[Idx(I)].X - X) + (Path[Idx(I)].Y - Y) * (Path[Idx(I)].Y - Y);
			if (D < BestD)
			{
				BestD = D;
				InOutClosest = I;
			}
		}
		// The distance counts from where the car is along the path, not from its closest point: with lane
		// points 20 m apart that point is up to 10 m behind or ahead of the car, and the point aimed at was
		// then beside the car or behind it (the car swerved, or turned on itself, near the corners of such lanes).
		int Start = InOutClosest;
		FGTPDrivePoint From = Path[Idx(InOutClosest)];
		{
			float BestOff = 1e30f;
			for (int Seg = InOutClosest - 1; Seg <= InOutClosest; ++Seg)
			{
				if (Seg < 0 || Seg + 1 >= N)
				{
					continue;
				}
				const float Dx = Path[Idx(Seg + 1)].X - Path[Idx(Seg)].X, Dy = Path[Idx(Seg + 1)].Y - Path[Idx(Seg)].Y;
				const float L2 = Dx * Dx + Dy * Dy;
				if (L2 < 1e-8f)
				{
					continue;
				}
				const float T = Clamp(((X - Path[Idx(Seg)].X) * Dx + (Y - Path[Idx(Seg)].Y) * Dy) / L2, 0.f, 1.f);
				const FGTPDrivePoint Foot = {Path[Idx(Seg)].X + Dx * T, Path[Idx(Seg)].Y + Dy * T};
				const float Off = (Foot.X - X) * (Foot.X - X) + (Foot.Y - Y) * (Foot.Y - Y);
				// At equal distance (on a corner) the segment ahead is the one the car is turning into.
				if (Off <= BestOff)
				{
					BestOff = Off;
					From = Foot;
					Start = Seg;
				}
			}
		}
		float Left = Distance;
		for (int I = Start + 1; I < N; ++I)
		{
			const float Seg = std::hypot(Path[Idx(I)].X - From.X, Path[Idx(I)].Y - From.Y);
			if (Seg >= Left && Seg > 1e-4f)
			{
				const float T = Left / Seg;
				return {From.X + (Path[Idx(I)].X - From.X) * T, From.Y + (Path[Idx(I)].Y - From.Y) * T};
			}
			Left -= Seg;
			From = Path[Idx(I)];
		}
		return Path[Idx(N - 1)];
	}

	/**
	 * The point Distance metres of path before (bForward false) or after vertex I, between the points when it
	 * falls there; the end of the path when the path is shorter. OutLength: metres of path really covered.
	 */
	inline FGTPDrivePoint PointFromVertex(const std::vector<FGTPDrivePoint>& Path, int I, float Distance, bool bForward, float& OutLength)
	{
		const int N = static_cast<int>(Path.size());
		const int Step = bForward ? 1 : -1;
		FGTPDrivePoint From = Path[Idx(I)];
		OutLength = 0.f;
		for (int K = I + Step; K >= 0 && K < N; K += Step)
		{
			const float Seg = std::hypot(Path[Idx(K)].X - From.X, Path[Idx(K)].Y - From.Y);
			if (OutLength + Seg >= Distance && Seg > 1e-4f)
			{
				const float T = (Distance - OutLength) / Seg;
				OutLength = Distance;
				return {From.X + (Path[Idx(K)].X - From.X) * T, From.Y + (Path[Idx(K)].Y - From.Y) * T};
			}
			OutLength += Seg;
			From = Path[Idx(K)];
		}
		return From;
	}

	/**
	 * Highest speed for the sharpest bend within Horizon metres ahead of a car at (X, Y) whose closest path
	 * point is From (m/s). The bend at a vertex is measured between the points BendBaseline metres of path
	 * before and after it, and the distance to it from the car itself.
	 *
	 * Not between neighbouring points: lane points a metre apart carry a few degrees of noise that, taken as
	 * bends, held the car under 40 km/h on a straight road. And not between whole segments either, nor from the
	 * point behind the car: where two lanes meet at a right angle with their points 10 or 20 m apart, the corner
	 * read as a wide bend one segment further away, 46 to 65 km/h wanted at a corner worth 20. The chase demo's
	 * car and the police units went into the walls of four such corners at 45 to 55 km/h (gate of candidate 49).
	 */
	inline float BendSpeedAt(const std::vector<FGTPDrivePoint>& Path, int From, float X, float Y, float Horizon, const FGTPDriveSettings& S, float LaneSpeed)
	{
		constexpr float BendBaseline = 6.f;
		// A corner this far behind the car no longer holds it (the closest point stays the corner's for half the next segment).
		constexpr float PassedMetres = 3.f;
		const int N = static_cast<int>(Path.size());
		if (N < 3)
		{
			return LaneSpeed;
		}
		const int C = From < 0 ? 0 : (From >= N ? N - 1 : From);
		// Metres of path from the car to its closest point: positive when that point is still ahead.
		float ToClosest = 0.f;
		{
			float Before = 0.f, After = 0.f;
			if (C >= 1)
			{
				const float Dx = Path[Idx(C)].X - Path[Idx(C - 1)].X, Dy = Path[Idx(C)].Y - Path[Idx(C - 1)].Y;
				const float L = std::hypot(Dx, Dy);
				Before = L > 1e-4f ? ((Path[Idx(C)].X - X) * Dx + (Path[Idx(C)].Y - Y) * Dy) / L : 0.f;
			}
			if (C + 1 < N)
			{
				const float Dx = Path[Idx(C + 1)].X - Path[Idx(C)].X, Dy = Path[Idx(C + 1)].Y - Path[Idx(C)].Y;
				const float L = std::hypot(Dx, Dy);
				After = L > 1e-4f ? ((X - Path[Idx(C)].X) * Dx + (Y - Path[Idx(C)].Y) * Dy) / L : 0.f;
			}
			ToClosest = Before > After ? (Before > 0.f ? Before : 0.f) : -(After > 0.f ? After : 0.f);
		}
		float Along = 0.f; // metres of path from the closest point to vertex I
		float Speed = LaneSpeed;
		for (int I = C; I + 1 < N && Along + ToClosest < Horizon; ++I)
		{
			if (I > C)
			{
				Along += std::hypot(Path[Idx(I)].X - Path[Idx(I - 1)].X, Path[Idx(I)].Y - Path[Idx(I - 1)].Y);
			}
			if (I < 1)
			{
				continue;
			}
			const float ToVertex = Along + ToClosest;
			if (ToVertex < -PassedMetres)
			{
				continue;
			}
			float BackLen = 0.f, FwdLen = 0.f;
			const FGTPDrivePoint Back = PointFromVertex(Path, I, BendBaseline, false, BackLen);
			const FGTPDrivePoint Fwd = PointFromVertex(Path, I, BendBaseline, true, FwdLen);
			if (BackLen < 0.6f * BendBaseline || FwdLen < 0.6f * BendBaseline)
			{
				continue; // too close to either end of the known path to tell a bend from noise
			}
			const float Ax = Path[Idx(I)].X - Back.X, Ay = Path[Idx(I)].Y - Back.Y;
			const float Bx = Fwd.X - Path[Idx(I)].X, By = Fwd.Y - Path[Idx(I)].Y;
			const float La = std::hypot(Ax, Ay), Lb = std::hypot(Bx, By);
			if (La < 1e-3f || Lb < 1e-3f)
			{
				continue;
			}
			const float Turn = std::fabs(WrapAngle(std::atan2(By, Bx) - std::atan2(Ay, Ax)));
			if (Turn < 1e-3f)
			{
				continue;
			}
			const float Radius = 0.5f * (La + Lb) / Turn;
			const float VBend = std::sqrt(S.MaxLateralAccel * Radius);
			// Slow down in time: v^2 = vBend^2 + 2 a d.
			const float Distance = ToVertex > 0.f ? ToVertex : 0.f;
			const float VHere = std::sqrt(VBend * VBend + 2.f * S.ComfortDecel * Distance);
			if (VHere < Speed)
			{
				Speed = VHere;
			}
		}
		return Speed;
	}

	/** The same for a car standing on the point before From (the way it was first written; kept for its tests). */
	inline float BendSpeed(const std::vector<FGTPDrivePoint>& Path, int From, float Horizon, const FGTPDriveSettings& S, float LaneSpeed)
	{
		const int N = static_cast<int>(Path.size());
		if (N == 0)
		{
			return LaneSpeed;
		}
		const int C = From < 1 ? 1 : (From >= N ? N - 1 : From);
		const FGTPDrivePoint& At = Path[Idx(C >= 1 && C - 1 < N ? C - 1 : 0)];
		return BendSpeedAt(Path, C, At.X, At.Y, Horizon, S, LaneSpeed);
	}

	/**
	 * Metres of path a driver must know ahead to hold SpeedLimit (m/s): Decide() brakes for the end of the
	 * known path (v^2 = 2 a d), so a path shorter than the braking distance caps the speed. With the calm
	 * settings and the lane follower's 50 m, that cap is 67 km/h whatever the speed asked (police chases).
	 */
	inline float PathNeeded(float SpeedLimit, const FGTPDriveSettings& S)
	{
		const float Decel = S.ComfortDecel > 0.1f ? S.ComfortDecel : 0.1f;
		return SpeedLimit * SpeedLimit / (2.f * Decel) + 20.f;
	}

	/**
	 * Metres of road open after entering Lane before every way ends, searched Depth junctions deep and no further
	 * than Budget (a lane that still leads somewhere at that depth counts as open: Budget). A flight picks its exits
	 * with it: the chase demo of the packaged game stood still from its 8th second in a lane whose way ends on the
	 * quay (door 41). NextOf(Lane): the lanes it leads to; LengthOf(Lane): metres.
	 */
	template <typename FNextOf, typename FLengthOf>
	float OpenRoad(int Lane, int Depth, float Budget, const FNextOf& NextOf, const FLengthOf& LengthOf)
	{
		const float Own = LengthOf(Lane);
		if (Own >= Budget)
		{
			return Budget;
		}
		float Best = 0.f;
		for (const int Next : NextOf(Lane))
		{
			if (Depth <= 0)
			{
				return Budget;
			}
			const float Open = OpenRoad(Next, Depth - 1, Budget - Own, NextOf, LengthOf);
			if (Open > Best)
			{
				Best = Open;
			}
			if (Own + Best >= Budget)
			{
				return Budget;
			}
		}
		return Own + Best;
	}

	/** Metres of path watched for bends at Speed (m/s): the braking distance, never under the 40 m of city speeds. */
	inline float BendHorizon(float Speed, const FGTPDriveSettings& S)
	{
		const float Decel = S.ComfortDecel > 0.1f ? S.ComfortDecel : 0.1f;
		const float Braking = Speed > 0.f ? Speed * Speed / (2.f * Decel) + 10.f : 0.f;
		return Braking > 40.f ? Braking : 40.f;
	}

	/**
	 * One decision. Path: points of the current lane followed by the next one(s).
	 * Yaw: heading of the car. Speed: forward speed (m/s). ObstacleDistance:
	 * free distance ahead along the path (negative = nothing seen).
	 */
	/**
	 * Intelligent Driver Model: speed to aim for behind a leader Gap metres ahead
	 * (bumper to bumper) going LeaderSpeed (m/s), for a car at Speed wanting Desired.
	 */
	inline float IdmSpeed(float Speed, float Desired, float Gap, float LeaderSpeed, const FGTPDriveSettings& S)
	{
		if (Desired < 0.1f)
		{
			return 0.f;
		}
		const float V = Speed > 0.f ? Speed : 0.f;
		const float Approach = V - LeaderSpeed;
		const float Dynamic = V * S.IdmTimeGap + V * Approach / (2.f * std::sqrt(S.IdmMaxAccel * S.ComfortDecel));
		const float Wanted = S.SafeGap + (Dynamic > 0.f ? Dynamic : 0.f);
		const float Free = Gap > 0.1f ? Gap : 0.1f;
		const float Ratio = V / Desired;
		const float Accel = S.IdmMaxAccel * (1.f - Ratio * Ratio * Ratio * Ratio - (Wanted / Free) * (Wanted / Free));
		const float Next = V + Accel * S.IdmHorizon;
		return Clamp(Next, 0.f, Desired);
	}

	inline FGTPDriveCommand Decide(const std::vector<FGTPDrivePoint>& Path, float X, float Y, float Yaw, float Speed,
		float LaneSpeed, float ObstacleDistance, const FGTPDriveSettings& S, int& InOutClosest, float LeaderSpeed = -1.f)
	{
		FGTPDriveCommand Out;
		if (Path.size() < 2)
		{
			Out.Brake = 1.f;
			return Out;
		}
		const float LookAhead = S.LookAheadMin + S.LookAheadPerSpeed * (Speed > 0.f ? Speed : 0.f);
		const FGTPDrivePoint Target = PointAhead(Path, X, Y, LookAhead, InOutClosest);
		const float Alpha = WrapAngle(std::atan2(Target.Y - Y, Target.X - X) - Yaw);
		const float Dist = std::hypot(Target.X - X, Target.Y - Y);
		const float Steer = std::atan2(2.f * S.WheelBase * std::sin(Alpha), Dist > 0.5f ? Dist : 0.5f);
		// Target behind (a hairpin): pure pursuit fades out there, so turn at full lock towards it.
		Out.Steering = std::fabs(Alpha) > 1.5708f ? (Alpha > 0.f ? 1.f : -1.f) : Clamp(Steer / S.MaxSteerAngle, -1.f, 1.f);

		float Want = BendSpeedAt(Path, InOutClosest, X, Y, BendHorizon(Speed, S), S, LaneSpeed);
		Out.Limit = Want < LaneSpeed - 0.3f ? LimitBend : LimitLane;
		if (ObstacleDistance >= 0.f && LeaderSpeed > 0.5f && ObstacleDistance > S.SafeGap * 0.5f)
		{
			// A moving car ahead: follow it at a time gap (IDM).
			const float VFollow = IdmSpeed(Speed, Want, ObstacleDistance, LeaderSpeed, S);
			if (VFollow < Want)
			{
				Want = VFollow;
				Out.Limit = LimitFollow;
			}
		}
		else if (ObstacleDistance >= 0.f)
		{
			const float Free = ObstacleDistance - S.SafeGap;
			const float VStop = Free > 0.f ? std::sqrt(2.f * S.ComfortDecel * Free) : 0.f;
			if (VStop < Want)
			{
				Want = VStop;
				Out.Limit = LimitObstacle;
			}
		}
		// End of the known path: stop there. Counted along the path when that is longer than as the crow flies: where
		// the path comes back beside itself (a quay driven up one side and down the other, a lap), its end lies a few
		// metres from a car that still has 200 m to drive, and the straight distance held that car to 45 km/h.
		const FGTPDrivePoint& Last = Path.back();
		float ToEnd = std::hypot(Last.X - X, Last.Y - Y);
		{
			const int Count = static_cast<int>(Path.size());
			const int From = InOutClosest < 0 ? 0 : (InOutClosest >= Count ? Count - 1 : InOutClosest);
			float AlongPath = 0.f;
			for (int Index = From; Index + 1 < Count; ++Index)
			{
				AlongPath += std::hypot(Path[Idx(Index + 1)].X - Path[Idx(Index)].X, Path[Idx(Index + 1)].Y - Path[Idx(Index)].Y);
			}
			if (From + 1 < Count)
			{
				// Less what the car has driven past its closest point (more when that point is still ahead).
				const float Dx = Path[Idx(From + 1)].X - Path[Idx(From)].X, Dy = Path[Idx(From + 1)].Y - Path[Idx(From)].Y;
				const float Length = std::hypot(Dx, Dy);
				AlongPath -= Length > 1e-4f ? ((X - Path[Idx(From)].X) * Dx + (Y - Path[Idx(From)].Y) * Dy) / Length : 0.f;
			}
			ToEnd = AlongPath > ToEnd ? AlongPath : ToEnd;
		}
		const float VEnd = std::sqrt(2.f * S.ComfortDecel * (ToEnd > 1.f ? ToEnd - 1.f : 0.f));
		if (VEnd < Want)
		{
			Out.Limit = LimitPathEnd;
			Want = VEnd;
		}
		Out.TargetSpeed = Want;

		const float Error = Want - Speed;
		if (Want < 0.3f && Speed < 0.5f)
		{
			Out.Brake = 1.f; // hold still
		}
		else if (Error >= 0.f)
		{
			Out.Throttle = Clamp(Error * S.ThrottleGain + 0.15f, 0.f, 1.f);
		}
		else if (Error < -0.5f)
		{
			Out.Brake = Clamp(-Error * S.BrakeGain, 0.f, 1.f);
		}
		return Out;
	}
}

/**
 * Who is crossing each junction now (shared by all the drivers of a network).
 *
 * Until gate 106 a junction let ONE car through at a time, whatever lane it came from: the car behind it on the same
 * lane found the junction taken, braked to the line, and set off again from a standstill once the first was ten
 * metres past, so no two cars ever crossed a junction in a row (tools/vehicles/traffic_sim/standing_sim.cpp counts
 * what moves around a player who stands still under that rule and under this one).
 * Now the cars of ONE LANE follow each other through: they do not cross each other's way, and the car ahead keeps
 * them apart as it does on the rest of the lane. Cars of another lane still wait for the junction to be empty; once
 * one of them waits, MaxInARow more cars of the holding lane get through, and when the junction empties that lane
 * lets the other one go first.
 */
class FGTPJunctionTable
{
public:
	/** false: one car at a time, as until gate 106. */
	bool bPlatoons = true;
	/** Cars of the lane that holds a junction let in after a car of another lane began to wait for it. */
	int MaxInARow = 3;
	/** Times the lane that just held a junction is refused while it is empty, for the car that waited to take it. */
	int YieldAsks = 12;
	/**
	 * An empty junction goes to the lane that has waited longest for it, not to the first that asks. A car near the player
	 * asks sixty times a second, a far one four times: where three busy streets met, the two near ones shared the junction
	 * and a car of the third stood 73 s before it (25 December).
	 */
	bool bInTurn = true;
	/** Asks a lane lets go by for one that has waited longer, and asks after which a lane that no longer asks is forgotten. */
	int InTurnAsks = 60;
	int ForgottenAsks = 150;
	/**
	 * Two ways through a junction that keep side by side, {lane, exit, other lane, its exit}, sorted and each written
	 * both ways round (GTPTrafficRoom::FindTogether): their cars cross at the same time. Empty: one lane at a time, as
	 * until 25 December, when the two lanes of a street took turns at every junction as if they crossed.
	 */
	std::vector<std::array<int, 4>> Together;

	/**
	 * True when Car, coming from Lane and going to Exit, may cross Junction (free, already its own, held by its lane, or by
	 * a lane beside it that goes the same way). Junction < 0 is always free.
	 */
	bool TryClaim(int Junction, int Car, int Lane = -1, int Exit = -1)
	{
		if (Junction < 0)
		{
			return true;
		}
		FHold& Hold = Holds[Junction];
		++Hold.Asks;
		for (const int Holder : Hold.Cars)
		{
			if (Holder == Car)
			{
				return true;
			}
		}
		const bool bSameLane = Lane >= 0 && Lane == Hold.Lane;
		if (Hold.Cars.empty())
		{
			if (bPlatoons && Hold.bWaited && bSameLane && Hold.Yielded < YieldAsks)
			{
				++Hold.Yielded;
				Waits(Hold, Lane);
				return false;
			}
			if (bPlatoons && bInTurn && Hold.Yielded < InTurnAsks && OlderWaits(Hold, Lane))
			{
				++Hold.Yielded;
				Waits(Hold, Lane);
				return false;
			}
			for (size_t Index = 0; Index < Hold.Waiting.size(); ++Index)
			{
				if (Hold.Waiting[Index].Lane == Lane)
				{
					Hold.Waiting.erase(Hold.Waiting.begin() + static_cast<long>(Index));
					break;
				}
			}
			Hold.Lane = Lane;
			Hold.Cars.push_back(Car);
			Hold.Ways.push_back({Lane, Exit});
			Hold.bWaited = false;
			Hold.InARow = 0;
			Hold.Yielded = 0;
			return true;
		}
		const bool bBeside = Lane >= 0 && !bSameLane && GoesWithAll(Hold, Lane, Exit);
		if (bPlatoons && (bSameLane ? GoesWithAll(Hold, Lane, Exit) : bBeside) && (!Hold.bWaited || Hold.InARow < MaxInARow))
		{
			Hold.InARow += Hold.bWaited ? 1 : 0;
			Hold.Cars.push_back(Car);
			Hold.Ways.push_back({Lane, Exit});
			Followed += bSameLane ? 1 : 0;
			SideBySide += bSameLane ? 0 : 1;
			return true;
		}
		Hold.bWaited = Hold.bWaited || !(bSameLane || bBeside);
		Waits(Hold, Lane);
		return false;
	}

	/** True when Car was crossing Junction. */
	bool Release(int Junction, int Car)
	{
		const auto Found = Holds.find(Junction);
		return Found != Holds.end() && Remove(Found->second, Car);
	}

	/** Release by a car that stands in a queue before the junction (FGTPJunctionClaims::HeldUpSeconds): counted. */
	void GiveBack(int Junction, int Car)
	{
		GivenBack += Release(Junction, Car) ? 1 : 0;
	}

	/** Frees everything Car holds (car taken away, stolen or wrecked). */
	void ReleaseAll(int Car)
	{
		for (auto& Entry : Holds)
		{
			Remove(Entry.second, Car);
		}
	}

	/** Cars crossing Junction now. */
	int NumCrossing(int Junction) const
	{
		const auto Found = Holds.find(Junction);
		return Found == Holds.end() ? 0 : static_cast<int>(Found->second.Cars.size());
	}

	/** One of the cars that hold Junction, not Car itself; 0 when there is none (a car's number is never 0). */
	int HolderOtherThan(int Junction, int Car) const
	{
		const auto Found = Holds.find(Junction);
		if (Found != Holds.end())
		{
			for (const int Holder : Found->second.Cars)
			{
				if (Holder != Car)
				{
					return Holder;
				}
			}
		}
		return 0;
	}

	/** Cars that crossed a junction behind another car of their lane, since the start. */
	int NumFollowed() const { return Followed; }

	/** Cars that crossed a junction beside a car of another lane, since the start. */
	int NumSideBySide() const { return SideBySide; }

	/** Junctions given back by a car that stood in a queue before them, since the start. */
	int NumGivenBack() const { return GivenBack; }

private:
	/** A lane whose first car was refused: since which ask of the junction, and its last one. */
	struct FWaitingLane
	{
		int Lane;
		int Since;
		int Last;
	};

	struct FHold
	{
		int Lane = -1;          // the lane the cars crossing now came from (kept once empty: who had the last turn)
		std::vector<int> Cars;
		std::vector<std::array<int, 2>> Ways; // of each of them: the lane it came from and the one it goes to
		bool bWaited = false;   // a car of another lane asked and was refused
		int InARow = 0;         // cars of the lane let in since then
		int Yielded = 0;
		int Asks = 0;
		std::vector<FWaitingLane> Waiting;
	};

	/** A car from Lane to Exit crosses with every car that holds the junction now: behind one of its lane, or beside it. */
	bool GoesWithAll(const FHold& Hold, int Lane, int Exit) const
	{
		for (const std::array<int, 2>& Way : Hold.Ways)
		{
			if (Way[0] != Lane && !std::binary_search(Together.begin(), Together.end(), std::array<int, 4>{Lane, Exit, Way[0], Way[1]}))
			{
				return false;
			}
		}
		return true;
	}

	void Waits(FHold& Hold, int Lane) const
	{
		if (Lane < 0)
		{
			return;
		}
		for (size_t Index = 0; Index < Hold.Waiting.size(); ++Index)
		{
			FWaitingLane& Each = Hold.Waiting[Index];
			if (Each.Lane == Lane)
			{
				// Silent for a while (a red light, a car gone): it waits from now.
				Each.Since = Hold.Asks - Each.Last > ForgottenAsks ? Hold.Asks : Each.Since;
				Each.Last = Hold.Asks;
				return;
			}
		}
		Hold.Waiting.push_back({Lane, Hold.Asks, Hold.Asks});
	}

	/** Another lane, still asking, has waited longer than Lane. */
	bool OlderWaits(const FHold& Hold, int Lane) const
	{
		int Mine = Hold.Asks;
		for (const FWaitingLane& Each : Hold.Waiting)
		{
			Mine = Each.Lane == Lane && Hold.Asks - Each.Last <= ForgottenAsks ? Each.Since : Mine;
		}
		for (const FWaitingLane& Each : Hold.Waiting)
		{
			if (Each.Lane != Lane && Hold.Asks - Each.Last <= ForgottenAsks && Each.Since < Mine)
			{
				return true;
			}
		}
		return false;
	}

	bool Remove(FHold& Hold, int Car)
	{
		for (size_t Index = 0; Index < Hold.Cars.size(); ++Index)
		{
			if (Hold.Cars[Index] == Car)
			{
				Hold.Cars.erase(Hold.Cars.begin() + static_cast<long>(Index));
				Hold.Ways.erase(Hold.Ways.begin() + static_cast<long>(Index));
				return true;
			}
		}
		return false;
	}

	std::unordered_map<int, FHold> Holds;
	int Followed = 0;
	int SideBySide = 0;
	int GivenBack = 0;
};

/**
 * Junction handling of one car. Each tick: Update() with the junction at the
 * end of the current lane (Lane) and the distance to it; it returns the distance to
 * stop at (stop line) when that junction is taken, else a negative value.
 * Claimed junctions are released once the car is ReleaseDistance past them.
 */
struct FGTPJunctionClaims
{
	struct FClaim
	{
		int Junction;
		FGTPDrivePoint Point;
	};

	float ApproachDistance = 12.f;   // claim this far before the junction (plus braking distance)
	float ReleaseDistance = 10.f;    // release this far past it
	float StopLineBack = 3.f;        // stop this far before the end of the lane
	float GiveUpSeconds = 6.f;       // stopped this long past a junction: let the others go (gridlock)
	/**
	 * Stopped this long BEFORE a junction behind something on its own way (a queue, a car, a thing on the road): the
	 * junction is given back, and not asked for until the car moves again. Until gate 106 the last car of a queue kept
	 * the junction it had asked for on its way in for as long as the queue stood, and no car of any other street
	 * crossed it: one street shut by a standing car shut the junction behind it, then the streets that lead there.
	 */
	float HeldUpSeconds = 2.f;       // negative: never (as until gate 106)
	/**
	 * Not once it is this near the end of its lane: its nose is past the line, in the way of whoever is let in instead. It
	 * stood there for the junction and the other stood in the junction for it (quai Jean Moulin, 27 December). 0: it does.
	 */
	float KeepWithin = 5.f;
	std::vector<FClaim> Claims;

	/** StoppedSeconds: how long the car has been standing still. Lane: the lane it is on. bBehind: what stops it is
	 *  on its own way (not a light, not this junction taken by another). Exit: the lane it takes after the junction. */
	float Update(FGTPJunctionTable& Table, int Car, int NextJunction, const FGTPDrivePoint& LaneEnd,
		float X, float Y, float Speed, float ComfortDecel, float StoppedSeconds = 0.f, int Lane = -1, bool bBehind = false, int Exit = -1)
	{
		const float ToEnd = std::hypot(LaneEnd.X - X, LaneEnd.Y - Y);
		if (NextJunction >= 0 && bBehind && HeldUpSeconds >= 0.f && StoppedSeconds > HeldUpSeconds && ToEnd >= KeepWithin)
		{
			Table.GiveBack(NextJunction, Car);
			Forget(NextJunction);
			NextJunction = -1;
		}
		for (size_t Index = 0; Index < Claims.size();)
		{
			const FClaim& Claim = Claims[Index];
			const bool bAhead = Claim.Junction == NextJunction;
			if (!bAhead && (std::hypot(Claim.Point.X - X, Claim.Point.Y - Y) > ReleaseDistance || StoppedSeconds > GiveUpSeconds))
			{
				Table.Release(Claim.Junction, Car);
				Claims.erase(Claims.begin() + static_cast<long>(Index));
				continue;
			}
			++Index;
		}
		if (NextJunction < 0)
		{
			return -1.f;
		}
		const float Braking = Speed * Speed / (2.f * ComfortDecel);
		if (ToEnd > ApproachDistance + Braking)
		{
			return -1.f;
		}
		if (Table.TryClaim(NextJunction, Car, Lane, Exit))
		{
			bool bKnown = false;
			for (const FClaim& Claim : Claims)
			{
				bKnown = bKnown || Claim.Junction == NextJunction;
			}
			if (!bKnown)
			{
				Claims.push_back({NextJunction, LaneEnd});
			}
			return -1.f;
		}
		const float Stop = ToEnd - StopLineBack;
		return Stop > 0.f ? Stop : 0.f;
	}

	/** Gives back one junction (the car now waits at a red light before it). */
	void Drop(FGTPJunctionTable& Table, int Car, int Junction)
	{
		if (Junction < 0)
		{
			return;
		}
		Table.Release(Junction, Car);
		Forget(Junction);
	}

	void Forget(int Junction)
	{
		for (size_t Index = 0; Index < Claims.size(); ++Index)
		{
			if (Claims[Index].Junction == Junction)
			{
				Claims.erase(Claims.begin() + static_cast<long>(Index));
				break;
			}
		}
	}

	void Clear(FGTPJunctionTable& Table, int Car)
	{
		Table.ReleaseAll(Car);
		Claims.clear();
	}
};

