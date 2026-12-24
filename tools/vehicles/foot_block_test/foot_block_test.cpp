// Somebody on foot with the key held against a bench, a wall, a post (GTPFootBlock.h), outside Unreal.
//   g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/vehicles/foot_block_test/foot_block_test.cpp -o /tmp/foot_block_test && /tmp/foot_block_test
// A disc pushed by the engine's walking rules (acceleration, friction, sliding along what it meets) among boxes. "On the
// spot": seconds where the legs are asked for more than four times what the body does.
#include "GTPFootBlock.h"

#include <cstdio>
#include <vector>

using namespace GTPFootBlock;

static int Failures = 0;
#define CHECK(Cond) do { if (!(Cond)) { std::printf("FAIL line %d: %s\n", __LINE__, #Cond); ++Failures; } } while (0)

namespace
{
constexpr float Dt = 1.f / 60.f;
constexpr float Radius = 30.f;

struct FBox
{
	float X0, Y0, X1, Y1;
	bool bLow;
	/** Not found by the look, as something under the knee would be. */
	bool bHidden = false;
};

/** From the box to P: how far outside the disc's rim, and which way. */
float Clearance(const FBox& B, const FFlat& P, FFlat& Facing)
{
	const FFlat Near{std::clamp(P.X, B.X0, B.X1), std::clamp(P.Y, B.Y0, B.Y1)};
	const FFlat Way = P + Near * -1.f;
	const float D = Length(Way);
	if (D > 1e-3f)
	{
		Facing = Way * (1.f / D);
	}
	return D - Radius;
}

/** Cast of the disc along Way (unit): room before the first box, or Far. */
float Cast(const std::vector<FBox>& Boxes, const FFlat& From, const FFlat& Way, float Far, FFlat& Facing, bool& bLow)
{
	for (float D = 0.f; D <= Far; D += 1.f)
	{
		const FFlat P = From + Way * D;
		for (const FBox& B : Boxes)
		{
			FFlat F;
			if (!B.bHidden && Clearance(B, P, F) < 0.5f && Dot(F, Way) < -0.05f)
			{
				Facing = F;
				bLow = B.bLow;
				return D;
			}
		}
	}
	return Far;
}

struct FRun
{
	float OnTheSpot = 0.f;
	float Longest = 0.f;
	int Turns = 0;
	FFlat End;
	float EndSpeed = 0.f;
	EDoes Last = EDoes::Free;
	float HitSpeed = 0.f;
};

FRun Run(const std::vector<FBox>& Boxes, const FFlat& Start, float WishDeg, bool bNew, float Seconds = 5.f, float Strength = 1.f, float MaxSpeed = 500.f, bool bRound = true, float TurnTo = 0.f)
{
	const FSettings S;
	FState State;
	FRun R;
	FFlat P = Start;
	FFlat V;
	FFlat LastAsked;
	float Spot = 0.f;
	for (float T = 0.f; T < Seconds; T += Dt)
	{
		// TurnTo: from the second second on, the view turns by so much in two seconds, the key still held.
		const float Deg = WishDeg + TurnTo * std::clamp((T - 2.f) * 0.5f, 0.f, 1.f);
		const FFlat Wish = FFlat{std::cos(Deg / 57.29578f), std::sin(Deg / 57.29578f)} * Strength;
		FFlat Asked = Wish;
		if (bNew)
		{
			Watch(State, Wish, Length(V), Dt, S);
			const FFlat Way = Unit(Wish);
			FSeen Seen;
			const float Look = LookCm(Length(V), S);
			Seen.GapCm = Cast(Boxes, P, Way, Look, Seen.Facing, Seen.bLow);
			Seen.bHit = Seen.GapCm < Look;
			if (Seen.bHit)
			{
				const FFlat Right{Seen.Facing.Y, -Seen.Facing.X};
				const FFlat Near = P + Way * std::max(0.f, Seen.GapCm - 2.f);
				for (const float Side : {-1.f, 1.f})
				{
					// The same places as UGTPFootResponseComponent::LookAhead.
					for (const float Off : {25.f, 50.f, 80.f, 120.f, 160.f})
					{
						FFlat F;
						bool bLow = false;
						const FFlat Aside = Right * Side;
						if (Cast(Boxes, Near, Aside, Off, F, bLow) < Off)
						{
							break;
						}
						if (Cast(Boxes, Near + Aside * Off, Way, 100.f, F, bLow) >= 100.f)
						{
							(Side < 0.f ? Seen.LeftCm : Seen.RightCm) = Off;
							break;
						}
					}
				}
			}
			Asked = Answer(State, Wish, Seen, MaxSpeed, bRound, S, R.Last);
		}
		if (Length(Asked) > 0.05f && Length(LastAsked) > 0.05f && Dot(Unit(Asked), Unit(LastAsked)) < 0.7f)
		{
			++R.Turns;
		}
		LastAsked = Length(Asked) > 0.05f ? Asked : LastAsked;
		// The engine's walking: friction turns the speed to the way asked for, over the top speed it brakes.
		const float Top = MaxSpeed * std::min(1.f, Length(Asked));
		if (Length(Asked) > 1e-3f)
		{
			const FFlat Dir = Unit(Asked);
			const float Speed = Length(V);
			V = V + (V + Dir * -Speed) * -std::min(8.f * Dt, 1.f);
			V = V + Dir * (1900.f * std::min(1.f, Length(Asked)) * Dt);
			const float Now = Length(V);
			if (Now > Top)
			{
				V = V * (std::max(Top, Now - 2000.f * Dt) / Now);
			}
		}
		else
		{
			const float Now = Length(V);
			V = Now > 0.f ? V * (std::max(0.f, Now - (2000.f + 8.f * Now) * Dt) / Now) : V;
		}
		const FFlat Before = P;
		P = P + V * Dt;
		for (int Pass = 0; Pass < 3; ++Pass)
		{
			for (const FBox& B : Boxes)
			{
				FFlat F;
				const float C = Clearance(B, P, F);
				if (C < 0.f)
				{
					R.HitSpeed = std::max(R.HitSpeed, -Dot(V, F));
					P = P + F * -C;
				}
			}
		}
		V = (P + Before * -1.f) * (1.f / Dt);
		const bool bSpot = Length(Asked) > 0.15f && Length(V) < 0.25f * MaxSpeed * Length(Asked) && T > 0.2f;
		R.OnTheSpot += bSpot ? Dt : 0.f;
		Spot = bSpot ? Spot + Dt : 0.f;
		R.Longest = std::max(R.Longest, Spot);
	}
	R.End = P;
	R.EndSpeed = Length(V);
	return R;
}

void Tell(const char* What, const FRun& Old, const FRun& New)
{
	std::printf("%-34s on the spot %4.1f s then %4.2f s (longest %4.2f), ends %5.0f %5.0f at %3.0f cm/s, hits at %3.0f cm/s, %d turn(s)\n", What, Old.OnTheSpot,
		New.OnTheSpot, New.Longest, New.End.X, New.End.Y, New.EndSpeed, New.HitSpeed, New.Turns);
}
}

int main()
{
	const FBox Bench{300, -90, 350, 90, true};
	// The bench of the film, met one degree off straight, at every place of its length.
	for (float Y = -110.f; Y <= 110.f; Y += 20.f)
	{
		const FRun Old = Run({Bench}, {0, Y}, 1.1f, false);
		const FRun New = Run({Bench}, {0, Y}, 1.1f, true);
		char Name[64];
		std::snprintf(Name, sizeof(Name), "bench, %4.0f cm from its middle", static_cast<double>(Y));
		Tell(Name, Old, New);
		CHECK(New.Longest < 0.2f && New.End.X > 1000.f && New.Turns <= 3);
	}
	const FBox Wall{300, -3000, 330, 3000, false};
	for (const float Deg : {0.f, 5.f, 10.f, 15.f, 25.f, 45.f, 70.f})
	{
		const FRun Old = Run({Wall}, {0, 0}, Deg, false);
		const FRun New = Run({Wall}, {0, 0}, Deg, true);
		char Name[64];
		std::snprintf(Name, sizeof(Name), "wall, %2.0f degrees off straight", static_cast<double>(Deg));
		Tell(Name, Old, New);
		CHECK(New.Longest < 0.2f && New.Turns <= 1);
		CHECK(Deg > 11.f ? New.EndSpeed > 100.f : New.EndSpeed < 5.f);
		CHECK(New.End.X < 271.f && New.End.X > 255.f);
	}
	// A sprint, a stick half pushed, somebody who aims at the bench.
	const FRun Sprint = Run({Wall}, {0, 0}, 0.f, true, 5.f, 1.f, 650.f);
	Tell("wall, sprinting", Run({Wall}, {0, 0}, 0.f, false, 5.f, 1.f, 650.f), Sprint);
	CHECK(Sprint.HitSpeed < 0.6f * 650.f);
	CHECK(Run({Wall}, {0, 0}, 0.f, true, 6.f, 0.4f).Longest < 0.2f);
	CHECK(Run({Bench}, {0, 0}, 1.f, true, 6.f, 0.4f).End.X > 500.f);
	const FRun Aims = Run({Bench}, {0, 0}, 1.f, true, 5.f, 1.f, 300.f, false);
	CHECK(Aims.Longest < 0.2f && Aims.End.X < 271.f);
	// Stopped against a wall, then the view turns slowly: he leaves along it as soon as the way is free enough.
	const FRun Turned = Run({Wall}, {0, 0}, 0.f, true, 6.f, 1.f, 500.f, true, 45.f);
	Tell("wall, then the view turns", Run({Wall}, {0, 0}, 0.f, false, 6.f, 1.f, 500.f, true, 45.f), Turned);
	CHECK(Turned.EndSpeed > 300.f && Turned.End.Y > 700.f && Turned.Longest < 0.2f);
	// A post, a corner of two walls, a passage 90 cm wide met a little beside its middle.
	const FRun Post = Run({{300, -10, 320, 10, false}}, {0, 3}, 0.f, true);
	Tell("post", Run({{300, -10, 320, 10, false}}, {0, 3}, 0.f, false), Post);
	CHECK(Post.End.X > 1200.f && Post.Longest < 0.2f);
	const std::vector<FBox> Corner{{300, -600, 330, 200, false}, {-600, 200, 330, 230, false}};
	const FRun InCorner = Run(Corner, {0, 0}, 45.f, true, 6.f);
	Tell("corner of two walls", Run(Corner, {0, 0}, 45.f, false, 6.f), InCorner);
	CHECK(InCorner.Longest < 0.35f);
	const std::vector<FBox> Passage{{300, -900, 330, -45, false}, {300, 45, 330, 900, false}};
	const FRun Through = Run(Passage, {0, 35}, 0.f, true);
	Tell("passage 90 cm wide", Run(Passage, {0, 35}, 0.f, false), Through);
	CHECK(Through.End.X > 1000.f);
	// Held by something no look finds: he goes on pushing, at a slow pace, and leaves at once when it is gone.
	FBox Low = Wall;
	Low.bHidden = true;
	const FRun Unseen = Run({Low}, {0, 0}, 0.f, true);
	Tell("something unseen", Run({Low}, {0, 0}, 0.f, false), Unseen);
	CHECK(Unseen.Last == EDoes::Unseen && Unseen.OnTheSpot < 1.6f);
	// Nothing ahead: nothing changed.
	const FRun Open = Run({}, {0, 0}, 30.f, true);
	CHECK(std::fabs(Open.EndSpeed - 500.f) < 1.f && Open.Last == EDoes::Free);
	std::printf(Failures == 0 ? "PASS\n" : "%d failure(s)\n", Failures);
	return Failures == 0 ? 0 : 1;
}
