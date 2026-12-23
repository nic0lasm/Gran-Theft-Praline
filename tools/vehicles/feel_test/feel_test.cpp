// Checks of GTPDriveFeel.h outside Unreal: g++ -std=c++17 -I <Public> feel_test.cpp
// A car as simple as can be told apart from a bad one: two axles, tyres that push as much as they slip up to their
// grip, a body that leans on its springs and lifts its inner wheels. It is not Chaos: it says whether a held key keeps
// a car on its wheels and on its line, and compares the car of candidate 115 with this one.
#include "GTPDriveFeel.h"
#include "GTPFootFeel.h"
#include "GTPSteeringCurve.h"

#include <cstdio>
#include <initializer_list>

static int Failures = 0;

static void Check(bool bOk, const char* What)
{
	std::printf("%s %s\n", bOk ? "ok  " : "FAIL", What);
	Failures += bOk ? 0 : 1;
}

namespace
{
constexpr float Dt = 1.f / 60.f;
constexpr float G = 9.81f;
constexpr float Base = 2.48f;
constexpr float MaxSteer = 45.f;

struct FCar
{
	// What changes between the two versions.
	float Centre = 0.71f;      // height of the centre of mass (m)
	float GripF = 2.1f;        // tyre grip (g), front and rear
	float GripR = 2.31f;
	bool bHands = false;       // the steering of GTPDriveFeel.h, else the raw key
	bool bRollHelp = false;

	float V = 0.f;             // m/s along the car
	float Side = 0.f;          // m/s to its right
	float Yaw = 0.f;           // rad/s to the right
	float Heading = 0.f;
	float Lean = 0.f;          // degrees, body to the outside
	float LeanRate = 0.f;
	float Hand = 0.f;
	float Raw = 0.f;           // the vehicle's own rate limit on a raw key
	float MostLean = 0.f;
	float MostG = 0.f;
	bool bOver = false;

	GTPDriveFeel::FSettings S;

	// Of the rear axle, as AGTPVehicle gives it.
	float SlipDeg() const { return V > 3.f ? std::atan2(Side - Yaw * Base * 0.5f, V) * GTPDriveFeel::DegPerRad : 0.f; }

	void Step(float Key)
	{
		const float Kmh = V * 3.6f;
		float WheelDeg = 0.f;
		if (bHands)
		{
			Hand = GTPDriveFeel::StepHand(Hand, Key, false, Kmh, Dt, S);
			WheelDeg = GTPDriveFeel::WheelDeg(Hand, Kmh, SlipDeg(), false, Base, MaxSteer, S);
		}
		else
		{
			Raw += GTPDriveFeel::Clamp(Key - Raw, -5.f * Dt, 2.5f * Dt);
			WheelDeg = Raw * GTPSteeringCurve::ShareAtKmh(Kmh) * MaxSteer;
		}
		const float Steer = WheelDeg / GTPDriveFeel::DegPerRad;
		const int Sub = 32;
		const float H = Dt / static_cast<float>(Sub);
		for (int Index = 0; Index < Sub; ++Index)
		{
			const float Speed = std::fmax(V, 3.f);
			const float SlipF = Steer - std::atan2(Side + Yaw * Base * 0.5f, Speed);
			const float SlipR = -std::atan2(Side - Yaw * Base * 0.5f, Speed);
			// As the engine's wheels do: CorneringStiffness (1000 front, 1100 rear) is 100 and 110 kN per radian of slip
			// and per wheel, on 1 150 kg, up to the grip. The whole grip comes at 2.5 degrees.
			const float AccF = GTPDriveFeel::Clamp(SlipF * 174.f, -0.5f * G * GripF, 0.5f * G * GripF);
			const float AccR = GTPDriveFeel::Clamp(SlipR * 191.f, -0.5f * G * GripR, 0.5f * G * GripR);
			const float Lateral = AccF + AccR;
			Side += (Lateral - Yaw * V) * H;
			Yaw += (AccF - AccR) * (Base * 0.5f) / 1.5f * H;
			Heading += Yaw * H;
			// Lean (inertia about the line of the outer wheels, half track 0.76 m): springs up to 5 degrees, then the
			// inner wheels are off the ground and only the weight brings it back.
			const float Lift = Lateral * Centre;
			const float Inertia = 0.45f + Centre * Centre + 0.76f * 0.76f;
			const float Signed = Lean;
			float Back = 0.f;
			if (std::fabs(Signed) < 5.f)
			{
				Back = Signed / 5.f * G * 0.76f;
			}
			else
			{
				const float Rad = Signed / GTPDriveFeel::DegPerRad;
				Back = GTPDriveFeel::Sign(Signed) * G * (0.76f * std::cos(Rad) - Centre * std::fabs(std::sin(Rad)));
			}
			float Acc = (Lift - Back) / Inertia * GTPDriveFeel::DegPerRad - LeanRate * 3.f;
			if (bRollHelp)
			{
				Acc += GTPDriveFeel::RollHelp(-Lean, LeanRate, S);
			}
			LeanRate += Acc * H;
			Lean += LeanRate * H;
			MostG = std::fmax(MostG, std::fabs(Lateral) / G);
			MostLean = std::fmax(MostLean, std::fabs(Lean));
			bOver |= std::fabs(Lean) > 60.f;
		}
	}
};

FCar Old(float Kmh)
{
	FCar Car;
	Car.V = Kmh / 3.6f;
	return Car;
}

FCar New(float Kmh)
{
	FCar Car;
	Car.V = Kmh / 3.6f;
	Car.Centre = 0.46f;
	Car.GripF = 0.7f * Car.S.FrontGrip;
	Car.GripR = 0.7f * Car.S.RearGrip;
	Car.bHands = true;
	Car.bRollHelp = true;
	return Car;
}

/**
 * The same car seen from above, thrown as far sideways as it goes: each axle pushes as the engine's wheels do, drive or
 * brake and side force together inside one circle of grip. For slides and handbrake turns, where the model above, made
 * for small angles, says nothing.
 */
struct FSlide
{
	float Along = 0.f;         // m/s along the nose and to its right
	float Side = 0.f;
	float Yaw = 0.f;           // rad/s
	float Heading = 0.f;
	float Hand = 0.f;
	GTPDriveFeel::FSettings S;

	float Kmh() const { return std::hypot(Along, Side) * 3.6f; }
	float BodySlip() const { return Kmh() > 5.f ? std::atan2(Side, Along) * GTPDriveFeel::DegPerRad : 0.f; }

	/** Side force of an axle that moves at U along itself and W to its right (m/s2 of the car), with the push along it. */
	static float Axle(float U, float W, float Stiffness, float Grip, float& Push, float H)
	{
		const float Slip = std::atan2(std::fabs(W), std::fabs(U) + 0.01f);
		float Force = -GTPDriveFeel::Sign(W) * std::fmin(Slip * Stiffness, 0.2f * std::fabs(W) / H);
		const float Both = std::hypot(Force, Push);
		if (Both > Grip)
		{
			Force *= Grip / Both;
			Push *= Grip / Both;
		}
		return Force;
	}

	void Step(float Key, bool bHandbrake, bool bThrottle)
	{
		constexpr float Front = 1.18f;
		constexpr float Rear = 1.30f;
		const float Ground = Kmh();
		const float SlipDeg = Ground > 11.f ? std::atan2(Side - Yaw * 1.25f, Along) * GTPDriveFeel::DegPerRad : 0.f;
		const float Speed = std::fabs(SlipDeg) < 90.f ? Ground : Along * 3.6f;
		const float Help = GTPDriveFeel::YawHelp(bHandbrake, Ground, Hand, SlipDeg, Yaw * GTPDriveFeel::DegPerRad, S);
		Hand = GTPDriveFeel::StepHand(Hand, Key, false, Speed, Dt, S);
		const float Steer = GTPDriveFeel::WheelDeg(Hand, Speed, SlipDeg, bHandbrake, 2.55f, MaxSteer, S) / GTPDriveFeel::DegPerRad;
		const float GripF = 0.7f * S.FrontGrip * G * Rear / Base;
		// 0.55: DriftRearGrip, the share of the rear grip left by the handbrake.
		const float GripR = 0.7f * S.RearGrip * G * Front / Base * (bHandbrake && Ground >= S.DriftFromKmh ? 0.55f : 1.f);
		constexpr int Sub = 32;
		constexpr float H = Dt / static_cast<float>(Sub);
		for (int Index = 0; Index < Sub; ++Index)
		{
			const float Cos = std::cos(Steer);
			const float Sin = std::sin(Steer);
			const float NoseSide = Side + Yaw * Front;
			float Drive = bThrottle ? std::fmin(4.5f * std::fmin(1.f, 29.f / std::fmax(Ground, 1.f)), 0.98f * GripF) : 0.f;
			const float SideF = Axle(Along * Cos + NoseSide * Sin, NoseSide * Cos - Along * Sin, 174.f, GripF, Drive, H);
			float Brake = bHandbrake ? -GTPDriveFeel::Sign(Along) * std::fmin(0.98f * GripR, 0.2f * std::fabs(Along) / H) : 0.f;
			const float SideR = Axle(Along, Side - Yaw * Rear, 191.f, GripR, Brake, H);
			const float NosePush = Drive * Sin + SideF * Cos;
			const float Forward = Drive * Cos - SideF * Sin + Brake + Yaw * Side;
			Side += (NosePush + SideR - Yaw * Along) * H;
			Along += Forward * H;
			Yaw += ((NosePush * Front - SideR * Rear) / 1.6f + Help / GTPDriveFeel::DegPerRad) * H;
			Heading += Yaw * H;
		}
	}
};

FSlide Thrown(float Kmh)
{
	FSlide Car;
	Car.Along = Kmh / 3.6f;
	return Car;
}

/** Key held for Seconds: over or not, the most lean and lateral g, and when 90 % of the final turn rate was reached. */
void Hold(FCar& Car, float Seconds, const char* Name, float& OutRise)
{
	float Rates[600] = {};
	const int Steps = static_cast<int>(Seconds / Dt);
	for (int Index = 0; Index < Steps && Index < 600; ++Index)
	{
		Car.Step(1.f);
		Rates[Index] = Car.Yaw * GTPDriveFeel::DegPerRad;
	}
	const float Last = Rates[Steps - 1];
	OutRise = Seconds;
	for (int Index = 0; Index < Steps; ++Index)
	{
		if (Rates[Index] >= 0.9f * Last)
		{
			OutRise = static_cast<float>(Index) * Dt;
			break;
		}
	}
	std::printf("     %-14s %3.0f km/h: %s lean %5.1f deg, %.2f g, %3.0f deg/s, 90 %% after %.2f s, slip %.1f deg\n", Name, static_cast<double>(Car.V * 3.6f),
		Car.bOver ? "OVER" : "ok  ", static_cast<double>(Car.MostLean), static_cast<double>(Car.MostG), static_cast<double>(Last), static_cast<double>(OutRise), static_cast<double>(Car.SlipDeg()));
}
}

int main()
{
	const GTPDriveFeel::FSettings S;
	{
		bool bFalls = true;
		float Before = 1000.f;
		for (int Kmh = 0; Kmh <= 200; Kmh += 5)
		{
			const float Lock = GTPDriveFeel::LockDeg(static_cast<float>(Kmh), Base, MaxSteer, S);
			bFalls &= Lock <= Before + 0.001f;
			Before = Lock;
		}
		Check(bFalls, "the lock never opens as the car gets faster");
		Check(GTPDriveFeel::LockDeg(10.f, Base, MaxSteer, S) >= 44.f, "the whole lock for a U-turn");
		Check(GTPDriveFeel::LockDeg(-80.f, Base, MaxSteer, S) < 8.f, "the same lock backwards");
	}
	{
		float Hand = 0.f;
		int Up = 0;
		while (Hand < 0.99f && Up < 200) { Hand = GTPDriveFeel::StepHand(Hand, 1.f, false, 50.f, Dt, S); ++Up; }
		int Down = 0;
		while (Hand > 0.01f && Down < 200) { Hand = GTPDriveFeel::StepHand(Hand, 0.f, false, 50.f, Dt, S); ++Down; }
		Check(Up * Dt < 0.45f && Down * Dt < 0.25f && Down < Up, "a key is at the lock in 0.4 s and back sooner");
		Hand = GTPDriveFeel::StepHand(0.f, 0.5f, true, 50.f, 1.f, S);
		Check(Hand > 0.3f && Hand < 0.36f, "half a stick is a third of the lock");
	}
	{
		Check(GTPDriveFeel::WheelDeg(0.f, 80.f, 20.f, false, Base, MaxSteer, S) > 5.f, "hands off in a slide: the wheels turn to where the car goes");
		Check(std::fabs(GTPDriveFeel::WheelDeg(0.f, 80.f, 3.f, false, Base, MaxSteer, S)) < 0.001f, "and not in a plain corner");
		Check(GTPDriveFeel::WheelDeg(1.f, 80.f, 20.f, false, Base, MaxSteer, S) > GTPDriveFeel::WheelDeg(1.f, 80.f, 0.f, false, Base, MaxSteer, S) + 10.f, "a counter-steer has more lock");
		Check(GTPDriveFeel::WheelDeg(1.f, 50.f, 0.f, true, Base, MaxSteer, S) > GTPDriveFeel::WheelDeg(1.f, 50.f, 0.f, false, Base, MaxSteer, S), "a handbrake turn has more lock");
	}
	{
		Check(GTPDriveFeel::RollHelp(4.f, 0.f, S) == 0.f && GTPDriveFeel::RollHelp(80.f, 0.f, S) == 0.f, "no roll help for a plain lean nor for a car on its side");
		Check(GTPDriveFeel::RollHelp(20.f, 0.f, S) > 0.f && GTPDriveFeel::RollHelp(-20.f, 0.f, S) < 0.f, "it turns the car upright from both sides");
	}
	float Rise = 0.f;
	{
		FCar Car = Old(99.f);
		Hold(Car, 2.f, "candidate 115", Rise);
		Check(Car.bOver, "the model turns candidate 115 over at 99 km/h, as in the game of 22/12");
	}
	const float Speeds[] = {30.f, 50.f, 80.f, 100.f, 130.f};
	for (const float Kmh : Speeds)
	{
		FCar Car = New(Kmh);
		Hold(Car, 2.f, "now, held", Rise);
		Check(!Car.bOver && Car.MostLean < 9.f && std::fabs(Car.SlipDeg()) < 12.f, "a held key keeps it on its wheels and on its line");
		Check(Rise < (Kmh < 40.f ? 0.6f : 0.5f), "and it turns within half a second (0.6 s in a parking manoeuvre)");
		FCar Swerve = New(Kmh);
		for (int Index = 0; Index < 300; ++Index)
		{
			Swerve.Step((Index / 30) % 2 == 0 ? 1.f : -1.f);
		}
		Check(!Swerve.bOver && Swerve.MostLean < 12.f, "left and right every half second: still on its wheels");
		for (int Index = 0; Index < 60; ++Index)
		{
			Swerve.Step(0.f);
		}
		Check(std::fabs(Swerve.Yaw) * GTPDriveFeel::DegPerRad < 3.f, "keys let go: straight again within a second");
	}
	for (const float Kmh : Speeds)
	{
		for (int Throttle = 0; Throttle < 2; ++Throttle)
		{
			FSlide Car = Thrown(Kmh);
			float Most = 0.f;
			for (int Index = 0; Index < 72; ++Index)
			{
				Car.Step(1.f, false, Throttle != 0);
				Most = std::fmax(Most, std::fabs(Car.BodySlip()));
			}
			std::printf("     corner from above %3.0f km/h%s: slip up to %4.1f deg, turned %3.0f deg\n", static_cast<double>(Kmh), Throttle ? ", throttle held" : "",
				static_cast<double>(Most), static_cast<double>(Car.Heading * GTPDriveFeel::DegPerRad));
			Check(Most < 15.f, "a key held 1.2 s: no slide, throttle or not");
		}
	}
	for (const float Kmh : {35.f, 50.f, 65.f, 80.f, 100.f})
	{
		for (const float Held : {0.4f, 0.9f, 1.4f})
		{
			FSlide Car = Thrown(Kmh);
			const int Steps = static_cast<int>(Held / Dt);
			for (int Index = 0; Index < Steps; ++Index)
			{
				Car.Step(1.f, true, false);
			}
			const float AtRelease = Car.Heading * GTPDriveFeel::DegPerRad;
			float Sideways = 0.f;
			for (int Index = 0; Index < 150; ++Index)
			{
				Car.Step(0.f, false, true);
				Sideways = std::fabs(Car.BodySlip()) > 10.f ? static_cast<float>(Index + 1) * Dt : Sideways;
			}
			const float Total = Car.Heading * GTPDriveFeel::DegPerRad;
			std::printf("     handbrake at %3.0f km/h for %.1f s: %3.0f deg, %3.0f in all, sideways for %.2f s after, then %3.0f km/h\n", static_cast<double>(Kmh), static_cast<double>(Held),
				static_cast<double>(AtRelease), static_cast<double>(Total), static_cast<double>(Sideways), static_cast<double>(Car.Along * 3.6f));
			Check(Total < 130.f && Sideways <= 1.5f && Car.Along > 5.f, "let go, it goes off where it points: no spin, not backwards");
			Check(Held < 0.8f || AtRelease >= 60.f, "and the turn is there: 60 degrees in 0.9 s");
		}
	}
	{
		// On foot: from a standstill to a run (500 cm/s) and to a sprint (700 cm/s).
		const GTPFootFeel::FSettings Foot;
		float Speed = 0.f;
		float Run = 0.f;
		float Sprint = 0.f;
		for (int Index = 0; Index < 120; ++Index)
		{
			Speed += GTPFootFeel::Acceleration(Speed, Foot) * Dt;
			const float Now = static_cast<float>(Index + 1) * Dt;
			Run = Run <= 0.f && Speed >= 450.f ? Now : Run;
			Sprint = Sprint <= 0.f && Speed >= 630.f ? Now : Sprint;
		}
		std::printf("     on foot: 90 %% of a run after %.2f s, of a sprint after %.2f s\n", static_cast<double>(Run), static_cast<double>(Sprint));
		Check(Run > 0.15f && Run <= 0.3f && Sprint <= 0.55f, "on foot: a run in 0.3 s, a sprint in 0.55 s");
		Check(!GTPFootFeel::FacesView(false, false, false, -1.f) && !GTPFootFeel::FacesView(false, false, false, 1.5f), "on foot: the body turns to where it goes");
		Check(GTPFootFeel::FacesView(true, false, false, -1.f) && GTPFootFeel::FacesView(false, true, false, -1.f) && GTPFootFeel::FacesView(false, false, true, -1.f)
				&& GTPFootFeel::FacesView(false, false, false, 0.2f), "and faces the view in first person, aiming, fighting and just after a shot");
	}
	std::printf(Failures == 0 ? "all good\n" : "%d failure(s)\n", Failures);
	return Failures == 0 ? 0 : 1;
}
