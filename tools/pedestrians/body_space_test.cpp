// People near the player keep clear of one another, of him and of the walls (GTPBodySpace.h).
// g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/pedestrians/body_space_test.cpp

#include "GTPBodySpace.h"

#include <cstdio>
#include <initializer_list>

using namespace GTPBodySpace;

static int Failures = 0;
/** The same for who walks, whether he steps aside at the last moment or in time (GTPSidestep.h; more in sidestep_test.cpp). */
static FSettings S;

static void Check(bool bOk, const char* What, float Value)
{
	std::printf("%s %s (%.1f)\n", bOk ? "ok  " : "FAIL", What, static_cast<double>(Value));
	Failures += bOk ? 0 : 1;
}

static FBody At(float X, float Y, float VX = 0.f, float VY = 0.f)
{
	FBody B;
	B.X = X;
	B.Y = Y;
	B.VX = VX;
	B.VY = VY;
	return B;
}

static float Nearest(const std::vector<FBody>& Bodies)
{
	float Least = 1.e9f;
	for (std::size_t I = 0; I < Bodies.size(); ++I)
	{
		for (std::size_t J = I + 1; J < Bodies.size(); ++J)
		{
			Least = std::min(Least, Distance(Bodies[I], Bodies[J]));
		}
	}
	return Least;
}

/** Runs Seconds; returns the nearest any two came to each other after the first Skip seconds, and the longest move of a frame. */
static float Run(std::vector<FBody>& Bodies, FPlayer& Player, float PVX, float Seconds, float Skip, float Fps, float& OutJump)
{
	const float Dt = 1.f / Fps;
	float Least = 1.e9f;
	OutJump = 0.f;
	for (float T = 0.f; T < Seconds; T += Dt)
	{
		const std::vector<FBody> Before = Bodies;
		for (FBody& B : Bodies)
		{
			B.X += B.VX * Dt;
			B.Y += B.VY * Dt;
		}
		Player.X += PVX * Dt;
		Step(Bodies, Player, Dt, S);
		for (std::size_t I = 0; I < Bodies.size(); ++I)
		{
			OutJump = std::max(OutJump, std::hypot(Bodies[I].PushX - Before[I].PushX, Bodies[I].PushY - Before[I].PushY) * Fps);
		}
		if (T >= Skip)
		{
			Least = std::min(Least, Nearest(Bodies));
		}
	}
	return Least;
}

int main()
{
	FPlayer Nobody;
	float Jump = 0.f;

	for (const float Rate : {20.f, 60.f, 144.f, -20.f, -60.f, -144.f})
	{
		const float Fps = std::fabs(Rate);
		S.bInTime = Rate < 0.f;
		std::printf("-- %.0f frames a second%s\n", static_cast<double>(Fps), S.bInTime ? ", aside in time" : "");
		{
			std::vector<FBody> B{At(0.f, 0.f), At(5.f, 3.f), At(12.f, -4.f)};
			const float Least = Run(B, Nobody, 0.f, 4.f, 1.5f, Fps, Jump);
			Check(Least > 50.f, "three people held up on one spot stand apart after 1.5 s", Least);
			const std::vector<FBody> Then = B;
			Run(B, Nobody, 0.f, 3.f, 0.f, Fps, Jump);
			Check(Jump < 3.f, "and do not tremble once apart (cm/s)", Jump);
		}
		{
			std::vector<FBody> B(12);
			for (std::size_t I = 0; I < B.size(); ++I)
			{
				B[I] = At(static_cast<float>(I % 4) * 20.f, static_cast<float>(I / 4) * 20.f);
			}
			Run(B, Nobody, 0.f, 6.f, 4.f, Fps, Jump);
			Check(PairsNearer(B, 45.f, true) > 20 && PairsNearer(B, 40.f, false) == 0, "twelve in 60 x 40 cm: none in another", Nearest(B));
			float Far = 0.f;
			for (const FBody& One : B)
			{
				Far = std::max(Far, std::hypot(One.PushX, One.PushY));
			}
			Check(Far <= S.MaxPush + 0.1f, "nobody further than the bound from his place", Far);
		}
		{
			std::vector<FBody> B{At(-300.f, 0.f, 140.f, 0.f), At(300.f, 0.f, -140.f, 0.f)};
			const float Least = Run(B, Nobody, 0.f, 4.5f, 0.f, Fps, Jump);
			Check(Least > 45.f, "two who walk at each other pass side by side", Least);
			Run(B, Nobody, 0.f, 3.f, 0.f, Fps, Jump);
			Check(std::hypot(B[0].PushX, B[0].PushY) < 1.f, "and come back to their line", std::hypot(B[0].PushX, B[0].PushY));
		}
		{
			std::vector<FBody> B{At(0.f, 0.f, 320.f, 0.f), At(20.f, 10.f, 320.f, 0.f), At(-15.f, -8.f, 320.f, 0.f)};
			const float Least = Run(B, Nobody, 0.f, 4.f, 1.5f, Fps, Jump);
			Check(Least > 45.f, "three who run as one run side by side after 1.5 s", Least);
		}
		{
			std::vector<FBody> B{At(-400.f, 0.f, 140.f, 0.f), At(0.f, 6.f)};
			const float Least = Run(B, Nobody, 0.f, 6.f, 0.f, Fps, Jump);
			Check(Least > 45.f, "somebody who stands is walked round", Least);
		}
		{
			// The player runs through somebody who stands.
			FPlayer P;
			P.bHere = true;
			P.X = -300.f;
			std::vector<FBody> B{At(0.f, 8.f)};
			float Least = 1.e9f;
			const float Dt = 1.f / Fps;
			for (float T = 0.f; T < 1.2f; T += Dt)
			{
				P.X += 300.f * Dt;
				Step(B, P, Dt, S);
				Least = std::min(Least, std::hypot(B[0].X + B[0].PushX - P.X, B[0].Y + B[0].PushY - P.Y));
			}
			Check(Least > 34.f, "the player does not go through somebody", Least);
			// He stops against somebody else's place and stays there.
			P.X = 5.f;
			P.Y = 0.f;
			std::vector<FBody> C{At(0.f, 0.f)};
			Run(C, P, 0.f, 2.f, 0.f, Fps, Jump);
			const float D = std::hypot(C[0].X + C[0].PushX - P.X, C[0].Y + C[0].PushY - P.Y);
			Check(D > 58.f, "nor stands in somebody", D);
		}
		{
			// He aims a gun, half a metre from one, a metre from another and over a third one's own place: they step back.
			FPlayer P;
			P.bHere = true;
			P.Room = 120.f;
			std::vector<FBody> B{At(50.f, 0.f), At(-20.f, 100.f), At(-3.f, -4.f), At(0.f, -300.f)};
			Run(B, P, 0.f, 0.5f, 0.f, Fps, Jump);
			Run(B, P, 0.f, 2.f, 0.f, Fps, Jump);
			Check(Jump < S.RoomSpeed + 1.f, "before a gun they step back at a walk (cm/s once nobody touches him)", Jump);
			float Least = 1.e9f;
			for (const FBody& Body : B)
			{
				Least = std::min(Least, std::hypot(Body.X + Body.PushX, Body.Y + Body.PushY));
			}
			Check(Least > 118.f, "to over a metre and nearly twenty", Least);
			Check(std::hypot(B[3].PushX, B[3].PushY) < 0.1f, "not who stands three metres away", B[3].PushY);
			Run(B, P, 0.f, 2.f, 0.f, Fps, Jump);
			Check(Jump < 1.f, "and they do not tremble there", Jump);
			// He walks up to one of them, slowly: that one gives way before him.
			std::vector<FBody> One{At(160.f, 0.f)};
			Run(One, P, 80.f, 1.5f, 0.f, Fps, Jump);
			Check(One[0].X + One[0].PushX - P.X > 85.f, "he walks up to one of them: that one goes backwards before him", One[0].X + One[0].PushX - P.X);
			Check(Jump < S.RoomSpeed + 1.f, "at a walk", Jump);
			// Somebody who walks by goes round him; who crouches is left where he is; and the gun lowered they come back.
			P.X = 0.f;
			std::vector<FBody> By{At(-400.f, 10.f, 140.f)};
			float Near = 1.e9f;
			for (float T = 0.f; T < 5.f; T += 1.f / Fps)
			{
				By[0].X += 140.f / Fps;
				Step(By, P, 1.f / Fps, S);
				Near = std::min(Near, std::hypot(By[0].X + By[0].PushX, By[0].Y + By[0].PushY));
			}
			Check(Near > 100.f, "who walks by leaves him his room", Near);
			std::vector<FBody> Low{At(80.f, 0.f)};
			Low[0].bStays = true;
			Run(Low, P, 0.f, 1.f, 0.f, Fps, Jump);
			Check(std::hypot(Low[0].PushX, Low[0].PushY) < 0.1f, "who crouches stays", Low[0].PushX);
			// A wall behind him: against it, not in it.
			std::vector<FBody> Wall{At(70.f, 0.f)};
			Wall[0].bWall = true;
			Wall[0].WallX = 120.f;
			Wall[0].OutX = -1.f;
			Run(Wall, P, 0.f, 2.f, 0.f, Fps, Jump);
			Run(Wall, P, 0.f, 1.f, 0.f, Fps, Jump);
			Check(Wall[0].X + Wall[0].PushX < 120.f - S.WallGap + 1.f && Jump < 1.f, "a wall behind him: against it, not in it, still", Wall[0].X + Wall[0].PushX);
			P.Room = 0.f;
			Run(B, P, 0.f, 4.f, 0.f, Fps, Jump);
			Check(std::hypot(B[1].PushX, B[1].PushY) < 0.1f && Jump < S.PlayerPushSpeed, "the gun down: back to their place", B[1].PushY);
		}
		{
			// The player runs at 4.4 m/s along the pavement: whoever is before him has stepped aside when he gets there.
			// He behind whose back it happens is only pushed when touched.
			for (const float Aside : {0.f, 25.f, -40.f})
			{
				FPlayer P;
				P.bHere = true;
				P.X = -900.f;
				P.VX = 440.f;
				std::vector<FBody> B{At(0.f, Aside), At(500.f, -Aside, -130.f, 0.f), At(300.f, 400.f)};
				float Least = 1.e9f;
				float First = 1.e9f;
				float Fast = 0.f;
				const float Dt = 1.f / Fps;
				for (float T = 0.f; T < 5.f; T += Dt)
				{
					P.X += P.VX * Dt;
					const std::vector<FBody> Before = B;
					for (FBody& One : B)
					{
						One.X += One.VX * Dt;
					}
					Step(B, P, Dt, S);
					for (std::size_t I = 0; I < 2; ++I)
					{
						Least = std::min(Least, std::hypot(B[I].X + B[I].PushX - P.X, B[I].Y + B[I].PushY - P.Y));
						Fast = std::max(Fast, std::hypot(B[I].PushX - Before[I].PushX, B[I].PushY - Before[I].PushY) * Fps);
					}
					First = std::fabs(B[0].PushY) > 5.f ? std::min(First, T) : First;
				}
				Check(Least > 80.f, "people step out of the way of the player who runs", Least);
				Check(First < (900.f - 200.f) / 440.f, "before he is there (s)", First);
				Check(Fast < 200.f, "at a step, not in a leap", Fast);
				Check(std::hypot(B[2].PushX, B[2].PushY) < 0.1f, "not who is four metres off his line", B[2].PushY);
				Check(std::fabs(B[0].PushY) < 5.f, "and go back to their place", B[0].PushY);
			}
			FPlayer P;
			P.bHere = true;
			P.X = -200.f;
			P.VX = 440.f;
			std::vector<FBody> B{At(0.f, 20.f, 130.f, 0.f)};
			Step(B, P, 1.f / Fps, S);
			Check(std::fabs(B[0].PushY) < 0.01f, "nobody sees who comes behind his back", B[0].PushY);
		}
		{
			// A wall along y = 0, the street at y > 0; he is 40 cm in it.
			FBody In = At(0.f, -40.f, 140.f, 0.f);
			In.bWall = true;
			In.OutY = 1.f;
			std::vector<FBody> B{In};
			Step(B, Nobody, 1.f / Fps, S);
			Check(B[0].Y + B[0].PushY > S.WallGap - 1.f, "out of the wall in the first frame he is shown", B[0].Y + B[0].PushY);
			Run(B, Nobody, 0.f, 3.f, 0.f, Fps, Jump);
			Check(B[0].Y + B[0].PushY > S.WallGap - 1.f && Jump < 1.f, "stays out of it and does not tremble", Jump);
			B[0].bWall = false;
			Run(B, Nobody, 0.f, 3.f, 0.f, Fps, Jump);
			Check(std::fabs(B[0].PushY) < 1.f, "back to his line once the wall is past", B[0].PushY);
			FBody Deep = At(0.f, -200.f);
			Deep.bWall = true;
			Deep.OutY = 1.f;
			std::vector<FBody> D{Deep};
			Run(D, Nobody, 0.f, 1.f, 0.f, Fps, Jump);
			Check(std::fabs(D[0].PushY) < 0.1f, "two metres in it nobody sees him: left there", D[0].PushY);
		}
		{
			// Pushed by the player towards the wall: the wall wins.
			FBody Near = At(0.f, 40.f);
			Near.bWall = true;
			Near.OutY = 1.f;
			FPlayer P;
			P.bHere = true;
			P.Y = 60.f;
			std::vector<FBody> B{Near};
			Run(B, P, 0.f, 2.f, 0.f, Fps, Jump);
			Check(B[0].Y + B[0].PushY > S.WallGap - 1.f, "not pushed into a wall by the player", B[0].Y + B[0].PushY);
		}
		{
			// The player gets out of a car beside somebody who stands by its door, and walks at her: the picture of 24/12.
			for (const bool bKept : {false, true})
			{
				const std::vector<FCar> Cars(bKept ? 1 : 0);
				const std::vector<FCar> Seen(1);
				std::vector<FBody> B{At(20.f, 130.f), At(-60.f, 150.f)};
				FPlayer P;
				P.bHere = true;
				P.X = 15.f;
				P.Y = 190.f;
				int Within = 0;
				float Fastest = 0.f;
				const float Dt = 1.f / Fps;
				for (float T = 0.f; T < 3.f; T += Dt)
				{
					P.Y = std::max(125.f, P.Y - 60.f * Dt);
					const std::vector<FBody> Before = B;
					Step(B, P, Dt, S, Cars);
					Within += WithinCars(B, Seen);
					for (std::size_t I = 0; I < B.size(); ++I)
					{
						Fastest = std::max(Fastest, std::hypot(B[I].PushX - Before[I].PushX, B[I].PushY - Before[I].PushY) / Dt);
					}
				}
				Check(bKept ? Within == 0 : Within > 0, bKept ? "by a car: not pushed into it by the player" : "by a car nobody knows of: pushed into it", static_cast<float>(Within));
				if (bKept)
				{
					const float D = std::hypot(B[0].X + B[0].PushX - P.X, B[0].Y + B[0].PushY - P.Y);
					Check(D > 45.f, "and not left standing in him", D);
					Check(Fastest < 1000.f, "without a jump", Fastest);
				}
			}
		}
		{
			// His place is in the car (it stopped on him): out of it, still, and back once it has gone.
			std::vector<FCar> Cars(1);
			std::vector<FBody> B{At(150.f, 10.f)};
			for (int I = 0; I < static_cast<int>(2.f * Fps); ++I)
			{
				Step(B, Nobody, 1.f / Fps, S, Cars);
			}
			const FBody Settled = B[0];
			float WX = 0.f;
			float WY = 0.f;
			const float In = InCar(Cars[0], Settled.X + Settled.PushX, Settled.Y + Settled.PushY, S.CarGap - 1.f, WX, WY);
			Step(B, Nobody, 1.f / Fps, S, Cars);
			Check(In <= 0.f, "a car stopped on him: he stands beside it", In);
			Check(std::hypot(B[0].PushX - Settled.PushX, B[0].PushY - Settled.PushY) < 0.5f, "and does not tremble", B[0].PushX - Settled.PushX);
			Run(B, Nobody, 0.f, 4.f, 0.f, Fps, Jump);
			Check(std::hypot(B[0].PushX, B[0].PushY) < 1.f, "back to his place once it has gone", std::hypot(B[0].PushX, B[0].PushY));
		}
		{
			// The player's car rolls at 8 km/h through three people who stand: they go to its sides.
			std::vector<FCar> Cars(1);
			Cars[0].X = -600.f;
			Cars[0].bRolls = true;
			std::vector<FBody> B{At(0.f, 5.f), At(0.f, -60.f), At(200.f, 70.f)};
			const float Dt = 1.f / Fps;
			int Within = 0;
			int Frames = 0;
			for (float T = 0.f; T < 6.f; T += Dt)
			{
				Cars[0].X += 222.f * Dt;
				Step(B, Nobody, Dt, S, Cars);
				Within += WithinCars(B, Cars);
				++Frames;
			}
			Check(static_cast<float>(Within) * Dt < 0.8f, "a car rolling among people: they are soon at its sides (seconds within, all three)", static_cast<float>(Within) * Dt);
		}
	}
	if (Failures)
	{
		std::printf("body space: %d FAILED\n", Failures);
	}
	else
	{
		std::printf("body space: all checks passed\n");
	}
	return Failures ? 1 : 0;
}
