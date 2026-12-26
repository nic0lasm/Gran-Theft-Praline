// Hair hung from the head bone (GTPBoneHang.h), checked without the engine:
//   g++ -std=c++17 -I GranTheftPraline/Source/GranTheftPraline/Public tools/pedestrians/bone_hang_test.cpp -o /tmp/bone_hang && /tmp/bone_hang
#include <algorithm>
#include <cmath>
#include <cstdio>

#include "GTPBoneHang.h"

namespace
{
using namespace GTPBoneHang;

int Failures = 0;

void Check(bool bOk, const char* What)
{
	std::printf("%s %s\n", bOk ? "ok  " : "FAIL", What);
	Failures += bOk ? 0 : 1;
}

FTurn Times(const FTurn& A, const FTurn& B)
{
	return {A.W * B.X + A.X * B.W + A.Y * B.Z - A.Z * B.Y, A.W * B.Y - A.X * B.Z + A.Y * B.W + A.Z * B.X, A.W * B.Z + A.X * B.Y - A.Y * B.X + A.Z * B.W,
		A.W * B.W - A.X * B.X - A.Y * B.Y - A.Z * B.Z};
}

FTurn About(const FVec& Axis, double Degrees)
{
	const double Half = Degrees * 3.14159265358979 / 360.0;
	return {Axis.X * std::sin(Half), Axis.Y * std::sin(Half), Axis.Z * std::sin(Half), std::cos(Half)};
}

FVec Mul(const FVec& A, const FVec& B) { return {A.X * B.X, A.Y * B.Y, A.Z * B.Z}; }
FVec Add(const FVec& A, const FVec& B) { return {A.X + B.X, A.Y + B.Y, A.Z + B.Z}; }
double Apart(const FVec& A, const FVec& B) { return std::sqrt((A.X - B.X) * (A.X - B.X) + (A.Y - B.Y) * (A.Y - B.Y) + (A.Z - B.Z) * (A.Z - B.Z)); }

/** A place in the world as the engine works it out: scale, turn, move, and scales multiplied axis by axis. */
struct FPlace
{
	FTurn Turn;
	FVec Where;
	FVec Scale{1.0, 1.0, 1.0};
};

FVec Of(const FPlace& P, const FVec& V) { return Add(Rotate(P.Turn, Mul(V, P.Scale)), P.Where); }
FPlace On(const FPlace& Child, const FPlace& Parent) { return {Times(Parent.Turn, Child.Turn), Of(Parent, Child.Where), Mul(Child.Scale, Parent.Scale)}; }
} // namespace

int main()
{
	// The head bone of the pack's men: its first axis points up, a little forward.
	const FTurn Head = Times(About({1.0, 0.0, 0.0}, 84.0), Times(About({0.0, 0.0, 1.0}, 90.0), About({1.0, 0.0, 0.0}, 90.0)));
	const FVec HeadAt{0.0, -1.5, 162.6};
	const FVec Crown{1.0, 2.0, 182.0}, Brow{0.0, 11.0, 172.0};
	const FPlace Actor{About({0.0, 0.0, 1.0}, 37.0), {5000.0, -900.0, 170.0}};
	double WorstNew = 0.0, WorstPosed = 0.0, NarrowUp = 0.0, BroadUp = 0.0, WorstSaid = 0.0;
	for (const double Tall : {0.93, 1.0, 1.07})
	{
		for (const double Wide : {0.92, 0.96, 1.0, 1.04, 1.12})
		{
			const FVec Scale{Tall * Wide, Tall, Tall};
			FPlace Body = Actor;
			Body.Scale = Scale;
			for (const double Nod : {0.0, 20.0, -15.0})
			{
				// The bone of the body as it stands, then with the head bent: the skull turns with the bone.
				const FPlace Bone = On({Times(About({1.0, 0.0, 0.0}, Nod), Head), HeadAt}, Body);
				const FPlace New = On({Inverse(Head), Along(Head, HeadAt, Scale)}, Bone);
				const FPlace Old = On({Inverse(Head), Rotate(Inverse(Head), {-HeadAt.X, -HeadAt.Y, -HeadAt.Z})}, Bone);
				for (const FVec& Point : {Crown, Brow})
				{
					const FVec From{Point.X - HeadAt.X, Point.Y - HeadAt.Y, Point.Z - HeadAt.Z};
					const FVec Skull = Of(Body, Add(HeadAt, Rotate(About({1.0, 0.0, 0.0}, Nod), From)));
					(Nod == 0.0 ? WorstNew : WorstPosed) = std::max(Nod == 0.0 ? WorstNew : WorstPosed, Apart(Of(New, Point), Skull));
					if (Nod == 0.0)
					{
						WorstSaid = std::max(WorstSaid, std::fabs(Apart(Of(Old, Point), Skull) - WasOff(Head, HeadAt, Scale)));
						NarrowUp = Tall == 1.0 && Wide == 0.92 ? Of(Old, Point).Z - Skull.Z : NarrowUp;
						BroadUp = Tall == 1.0 && Wide == 1.04 ? Of(Old, Point).Z - Skull.Z : BroadUp;
					}
				}
			}
		}
	}
	std::printf("     before: %+.1f cm on somebody 8 %% narrower, %+.1f cm on somebody 4 %% broader; now %.4f cm at most, %.2f cm with the head bent\n", NarrowUp, BroadUp, WorstNew, WorstPosed);
	Check(NarrowUp > 10.0 && BroadUp < -5.0, "with the plain inverse the hair floats over the narrow and falls over the eyes of the broad (film of 26 December)");
	Check(WorstNew < 0.001, "hung this way it is on the skull at every size");
	Check(WorstPosed < 0.5, "and stays there when the head bends");
	Check(WorstSaid < 0.001, "the log says how far it was");
	const FVec Same = Along(Head, HeadAt, {1.05, 1.05, 1.05});
	Check(Apart(Same, Rotate(Inverse(Head), {-HeadAt.X, -HeadAt.Y, -HeadAt.Z})) < 1e-9, "a body as broad as tall keeps the plain inverse");
	const FVec None = Along(Head, HeadAt, {0.0, 0.0, 0.0});
	Check(std::isfinite(None.X) && std::isfinite(None.Y) && std::isfinite(None.Z), "a body without size gives a number all the same");
	return Failures == 0 ? 0 : 1;
}
