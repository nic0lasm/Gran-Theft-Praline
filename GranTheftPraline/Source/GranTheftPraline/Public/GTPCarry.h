#pragma once

#include "GTPBodyKinds.h"

#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>
#include <vector>

/**
 * What people carry (docs/gameplay/pedestrians-mass.md): a backpack, a handbag, a briefcase, a paper bag of the shops.
 * City Sample has the first three, as plain meshes; the paper bag is made here. Which of them is whose, where a backpack
 * sits on each of the six bodies, and the shape of the paper bag. Engine-free, tested by tools/pedestrians/carry_test.cpp.
 * Centimetres.
 */
namespace GTPCarry
{
enum class EHand : int
{
	None = 0,
	Paper = 1,
	Purse = 2,
	Tote = 3,
	Briefcase = 4
};
constexpr int NumHands = 5;

/** What is held in the hand is made like this: from its grip, where it hangs, X across (before and behind him), Y its thin side, Z up. */
struct FHandThing
{
	/** Under the pack's Character/Accessories; none for the paper bag. */
	const char* Mesh = "";
	float HalfWide = 0.f;
	float HalfThick = 0.f;
	/** From the grip down to its foot. */
	float Hangs = 0.f;
};

/** Read in the meshes themselves. */
constexpr FHandThing HandThings[NumHands] = {
	{"", 0.f, 0.f, 0.f},
	{"", 14.f, 5.9f, 41.f},
	{"purseA", 17.6f, 7.6f, 37.4f},
	{"purseC", 18.4f, 4.4f, 47.1f},
	{"briefcaseA", 21.7f, 4.1f, 36.6f},
};

/** Where the grip is in the hand whose fingers close on it: along the fingers and out of the palm. */
constexpr float GripAlong = 10.3f;
constexpr float GripOut = 3.2f;

struct FLoad
{
	EHand Hand = EHand::None;
	bool bPack = false;
	/** Between 0 and 1: which colour. */
	float Colour = 0.f;
};

/** Out of a hundred, so many have something in the hand and so many more a backpack: more than one in three. */
constexpr float InHand = 24.f;
constexpr float OnBack = 13.f;

inline float Part(float Own, float By) { return Own * By - std::floor(Own * By); }

inline FLoad LoadOf(float Own, bool bWoman)
{
	FLoad Load;
	const float P = Own * 100.f;
	Load.Colour = Part(Own, 331.f);
	if (P < InHand)
	{
		const float Q = Part(Own, 97.f);
		Load.Hand = bWoman ? (Q < 0.4f ? EHand::Purse : Q < 0.65f ? EHand::Tote : EHand::Paper) : (Q < 0.35f ? EHand::Briefcase : EHand::Paper);
	}
	else if (P < InHand + OnBack)
	{
		Load.bPack = true;
	}
	return Load;
}

struct FColour
{
	float R = 0.f;
	float G = 0.f;
	float B = 0.f;
};

/** Leather: black, two browns, a dark red, navy, grey, cream. */
inline FColour LeatherOf(float Colour)
{
	constexpr FColour Kinds[7] = {{0.03f, 0.028f, 0.027f}, {0.17f, 0.085f, 0.04f}, {0.07f, 0.036f, 0.02f}, {0.11f, 0.022f, 0.022f}, {0.026f, 0.034f, 0.06f}, {0.13f, 0.125f, 0.12f}, {0.42f, 0.37f, 0.29f}};
	return Kinds[static_cast<std::size_t>(std::min(6.f, std::max(0.f, Colour * 7.f)))];
}

/** Cloth of a backpack: black, charcoal, navy, khaki, dark red, bottle green, sand, slate blue. */
inline FColour ClothOf(float Colour)
{
	constexpr FColour Kinds[8] = {{0.022f, 0.022f, 0.024f}, {0.06f, 0.062f, 0.066f}, {0.022f, 0.032f, 0.075f}, {0.1f, 0.095f, 0.05f}, {0.14f, 0.022f, 0.028f}, {0.022f, 0.06f, 0.042f}, {0.3f, 0.235f, 0.15f}, {0.07f, 0.11f, 0.165f}};
	return Kinds[static_cast<std::size_t>(std::min(7.f, std::max(0.f, Colour * 8.f)))];
}

/** Paper of the shops, no name on it: brown, white, black, bottle green, dark red. */
inline FColour PaperOf(float Colour)
{
	constexpr FColour Kinds[5] = {{0.42f, 0.28f, 0.15f}, {0.72f, 0.7f, 0.66f}, {0.035f, 0.035f, 0.038f}, {0.05f, 0.12f, 0.09f}, {0.3f, 0.03f, 0.04f}};
	return Kinds[static_cast<std::size_t>(std::min(4.f, std::max(0.f, Colour * 5.f)))];
}

/**
 * Where a backpack of the pack goes in the space of a body in its reference pose (it looks along Y): Back behind its
 * middle, Up from its feet, turned half round, for it was made the other way. Its straps then lie on the shoulders and its
 * back on his: read by laying each mesh over the bodies and a sweater of the pack.
 */
struct FPackPlace
{
	float Back = 20.5f;
	float Up = 0.f;
};

inline FPackPlace PackPlace(bool bWoman, GTPBodyKinds::EBuild Build)
{
	return {20.5f, (bWoman ? 87.f : 97.f) + (Build == GTPBodyKinds::EBuild::Strong ? 1.2f : 0.f)};
}

/** The mesh under Character/Accessories, without its sex: m_nrw_backpackB. The thin man's has a name of its own. */
inline const char* PackBuild(bool bWoman, GTPBodyKinds::EBuild Build)
{
	return Build == GTPBodyKinds::EBuild::Strong ? "ovw" : Build == GTPBodyKinds::EBuild::Thin ? (bWoman ? "unw" : "uvw") : "nrw";
}

struct FPoint
{
	float X = 0.f;
	float Y = 0.f;
	float Z = 0.f;
};

inline FPoint operator+(const FPoint& A, const FPoint& B) { return {A.X + B.X, A.Y + B.Y, A.Z + B.Z}; }
inline FPoint operator-(const FPoint& A, const FPoint& B) { return {A.X - B.X, A.Y - B.Y, A.Z - B.Z}; }
inline FPoint operator*(const FPoint& A, float K) { return {A.X * K, A.Y * K, A.Z * K}; }
inline float Dot(const FPoint& A, const FPoint& B) { return A.X * B.X + A.Y * B.Y + A.Z * B.Z; }
inline FPoint Cross(const FPoint& A, const FPoint& B) { return {A.Y * B.Z - A.Z * B.Y, A.Z * B.X - A.X * B.Z, A.X * B.Y - A.Y * B.X}; }
inline FPoint Unit(const FPoint& A)
{
	const float Long = std::sqrt(Dot(A, A));
	return Long > 1.e-6f ? A * (1.f / Long) : FPoint{0.f, 0.f, 1.f};
}

/** A flat triangle of its own, seen from the side Normal points to. */
struct FTriangle
{
	std::array<FPoint, 3> At;
	FPoint Normal;
	/** 0: the paper; 1: the cords. */
	int Slot = 0;
};

/**
 * A paper bag with its gussets folded in, open at the top, and two twisted cords: some 300 triangles. From the grip, as
 * FHandThing. Out: which way Normal looks; the caller orders the corners as its renderer wants them.
 */
inline std::vector<FTriangle> PaperBag()
{
	std::vector<FTriangle> Out;
	const auto Triangle = [&Out](const FPoint& A, const FPoint& B, const FPoint& C, const FPoint& Side, int Slot) {
		FPoint N = Unit(Cross(B - A, C - A));
		const bool bTurned = Dot(N, Side) < 0.f;
		Out.push_back({bTurned ? std::array<FPoint, 3>{A, C, B} : std::array<FPoint, 3>{A, B, C}, bTurned ? N * -1.f : N, Slot});
	};
	const auto Quad = [&Triangle](const FPoint& A, const FPoint& B, const FPoint& C, const FPoint& D, const FPoint& Side, int Slot) {
		Triangle(A, B, C, Side, Slot);
		Triangle(A, C, D, Side, Slot);
	};
	constexpr float Rim = -10.f, Foot = -41.f, Wide = 14.f;
	constexpr int Rows = 4;
	// From the rim (0) to the foot (1): how thick it is, how far the gusset is folded in, how far the big sides belly.
	const auto Thick = [](float Down) { return 3.4f + 2.1f * std::sqrt(Down); };
	const auto Fold = [](float Down) { return 3.2f * (1.f - Down) * (1.f - Down); };
	const auto Belly = [](float Down) { return 0.9f * Down * (1.f - Down) * 4.f; };
	const auto High = [](float Down) { return Rim + (Foot - Rim) * Down; };
	for (int Row = 0; Row < Rows; ++Row)
	{
		const float Here = static_cast<float>(Row) / static_cast<float>(Rows);
		const float Next = static_cast<float>(Row + 1) / static_cast<float>(Rows);
		for (const float Side : {-1.f, 1.f})
		{
			// The two big sides, bellied in the middle; the two gussets, folded along theirs.
			const auto Big = [&](float X, float Down) { return FPoint{X, Side * (Thick(Down) + (X == 0.f ? Belly(Down) : 0.f)), High(Down)}; };
			const auto Small = [&](float Y, float Down) { return FPoint{Side * (Wide - (Y == 0.f ? Fold(Down) : 0.f)), Y * Thick(Down), High(Down)}; };
			for (const float Half : {-1.f, 1.f})
			{
				Quad(Big(Half * Wide, Here), Big(0.f, Here), Big(0.f, Next), Big(Half * Wide, Next), {0.f, Side, 0.f}, 0);
				Quad(Small(Half, Here), Small(0.f, Here), Small(0.f, Next), Small(Half, Next), {Side, 0.f, 0.f}, 0);
				// Seen into from above: the same two sides from within, down to what lies in it.
				if (Row == 0)
				{
					Quad(Big(Half * Wide, Here), Big(0.f, Here), Big(0.f, Next), Big(Half * Wide, Next), {0.f, -Side, 0.f}, 0);
					Quad(Small(Half, Here), Small(0.f, Here), Small(0.f, Next), Small(Half, Next), {-Side, 0.f, 0.f}, 0);
					Quad({0.f, 0.f, High(Next) + 1.5f}, Big(0.f, Next), Big(Half * Wide, Next), {Half * (Wide - Fold(Next)), 0.f, High(Next)}, {0.f, 0.f, 1.f}, 0);
				}
			}
		}
	}
	Quad({-Wide, -Thick(1.f), Foot}, {Wide, -Thick(1.f), Foot}, {Wide, Thick(1.f), Foot}, {-Wide, Thick(1.f), Foot}, {0.f, 0.f, -1.f}, 0);
	// The cords: from within the big sides up to the grip, where both are together.
	constexpr int Steps = 10, Round = 5;
	constexpr float Cord = 0.32f;
	for (const float Side : {-1.f, 1.f})
	{
		const auto Middle = [&](int Step) {
			const float T = static_cast<float>(Step) / static_cast<float>(Steps) * 2.f - 1.f;
			const float Up = std::sqrt(std::max(0.f, 1.f - T * T * T * T));
			const float Down = Rim - 3.f;
			return FPoint{T * 5.f, Side * (0.4f + (Thick(0.05f) - 0.9f) * (1.f - Up)), Down * (1.f - Up)};
		};
		const auto Ring = [&](int Step, int Turn) {
			const FPoint Way = Unit(Middle(std::min(Steps, Step + 1)) - Middle(std::max(0, Step - 1)));
			const FPoint Across = Unit(Cross(Way, {0.f, 1.f, 0.f}));
			const FPoint Third = Cross(Way, Across);
			const float A = 6.2831853f * static_cast<float>(Turn) / static_cast<float>(Round);
			return Middle(Step) + (Across * std::cos(A) + Third * std::sin(A)) * Cord;
		};
		for (int Step = 0; Step < Steps; ++Step)
		{
			for (int Turn = 0; Turn < Round; ++Turn)
			{
				const FPoint A = Ring(Step, Turn), B = Ring(Step, Turn + 1), C = Ring(Step + 1, Turn + 1), D = Ring(Step + 1, Turn);
				Quad(A, B, C, D, (A + C) * 0.5f - (Middle(Step) + Middle(Step + 1)) * 0.5f, 1);
			}
		}
	}
	return Out;
}
} // namespace GTPCarry
