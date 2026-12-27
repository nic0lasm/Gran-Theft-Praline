#pragma once

// Whether a surface is the ground people walk on or a thing standing on it, and whether a drop is a hole in that ground.
// Written without engine types so it can be tested outside Unreal (tools/pedestrians/firm_ground_test.cpp). Centimetres.
//
// In the town a second surface lies under the pavements, some tens of centimetres down. One look straight down through a
// joint between two meshes, or in the pit of a tree, put a person on it; the pavement was then higher than a step, so it
// was taken for a thing standing on the ground, and he went on to his calves in it.

#include <cmath>
#include <cstddef>
#include <iterator>

namespace GTPFirmGround
{
struct FSettings
{
	/** The ground is looked for this far around, eight ways. */
	float Around = 200.f;
	/** A surface is looked for between so far above and below the height asked about. */
	float Window = 60.f;
	/** Within this of that height it goes on as it is; on a slope, the middle of two opposite places within Middle. */
	float Flat = 25.f;
	float Middle = 15.f;
	/** Higher than this above a person nothing is the ground he sank from: a shelter, an awning. */
	float Highest = 150.f;
};

/**
 * Does a surface at Height go on around (X, Y) as ground does? Look(X, Y, Top, Bottom, OutHeight): the first surface met
 * from Top down to Bottom. A bench, a planter, a car or a kiosk ends before Around; beside a wall the open half is enough;
 * past the edge of a quay or of stairs it is not there.
 */
template <typename FLook>
bool GoesOn(float X, float Y, float Height, const FLook& Look, const FSettings& S = FSettings())
{
	constexpr int Ways = 8;
	float Off[Ways];
	bool bMet[Ways];
	for (int Way = 0; Way < Ways; ++Way)
	{
		bMet[Way] = false;
		Off[Way] = 0.f;
		// A joint between two meshes goes on from under him to one of these places and the opposite one: then a little beside.
		for (int Try = 0; Try < 2 && (!bMet[Way] || std::fabs(Off[Way]) > S.Flat); ++Try)
		{
			const float Turn = 0.7853982f * static_cast<float>(Way) + 0.15f * static_cast<float>(Try);
			float Found = 0.f;
			if (Look(X + S.Around * std::cos(Turn), Y + S.Around * std::sin(Turn), Height + S.Window, Height - S.Window, Found) && (!bMet[Way] || std::fabs(Found - Height) < std::fabs(Off[Way])))
			{
				bMet[Way] = true;
				Off[Way] = Found - Height;
			}
		}
	}
	int Across = 0;
	for (int Way = 0; Way < Ways / 2; ++Way)
	{
		Across += bMet[Way] && bMet[Way + Ways / 2] && std::fabs(Off[Way] + Off[Way + Ways / 2]) * 0.5f <= S.Middle ? 1 : 0;
	}
	if (Across >= 3)
	{
		return true;
	}
	int Row = 0;
	for (int Way = 0; Way < Ways + 4; ++Way)
	{
		Row = bMet[Way % Ways] && std::fabs(Off[Way % Ways]) <= S.Flat ? Row + 1 : 0;
		if (Row >= 5)
		{
			return true;
		}
	}
	return false;
}

enum class EFound
{
	/** What was picked is his ground. */
	Picked,
	/** One of the surfaces above him, left aside as a thing, is the ground: he had sunk. OutHeight. */
	Above,
	/** He was looked at over a hole: he stays at the height he had. OutHeight. */
	Hole
};

/**
 * Heights: the surfaces met under a person from above, Pick the one taken for his ground (GTPWalk::PickGround), Reference
 * the ground he stood on, StepUp what he climbs in one step.
 */
template <typename FLook>
EFound Settle(float X, float Y, const float* Heights, int Pick, float Reference, float StepUp, const FLook& Look, float& OutHeight, const FSettings& S = FSettings())
{
	OutHeight = Heights[Pick];
	if (OutHeight < Reference - StepUp && GoesOn(X, Y, Reference, Look, S))
	{
		OutHeight = Reference;
		return EFound::Hole;
	}
	// The lowest first: a bench on the pavement is higher than the pavement.
	for (int Above = Pick - 1; Above >= 0; --Above)
	{
		if (Heights[Above] > Reference + S.Highest)
		{
			break;
		}
		if (Heights[Above] > OutHeight + StepUp && GoesOn(X, Y, Heights[Above], Look, S))
		{
			OutHeight = Heights[Above];
			return EFound::Above;
		}
	}
	return EFound::Picked;
}

/**
 * The height of the street under the player from that of what he moves: on foot the middle of his capsule, 90 cm over it; at
 * the wheel the car's own origin, which is on the road. Taken 90 cm lower there, everything about him was higher than a step,
 * and who was placed while he drove was put on the next surface down: under the pavement, or 6 m lower on the far landscape.
 */
inline float StreetUnder(float PlayerZ, bool bAtWheel)
{
	return bAtWheel ? PlayerZ : PlayerZ - 90.f;
}

/** Is a height found for somebody the street's, the player being on it at Reference? The town is flat about him. */
inline bool IsStreet(float Height, float Reference, float Most = 150.f)
{
	return std::fabs(Height - Reference) <= Most;
}

/** Somebody's place and the height of the ground he stands on. */
struct FStander
{
	float X = 0.f;
	float Y = 0.f;
	float Z = 0.f;
};

/**
 * For the log: how many stand lower than most of those within Near of them, by more than Low and what a slope of one in
 * eight gives; OutLowest: the one who does by most (-1: nobody), OutBy: by how much.
 */
template <typename FPeople>
int CountLower(const FPeople& People, float Near, float Low, int& OutLowest, float& OutBy)
{
	int Count = 0;
	OutLowest = -1;
	OutBy = 0.f;
	const std::size_t Total = std::size(People);
	for (std::size_t One = 0; One < Total; ++One)
	{
		int Others = 0, Higher = 0;
		float Least = 1.e9f;
		for (std::size_t Other = 0; Other < Total; ++Other)
		{
			const float Far = std::hypot(People[Other].X - People[One].X, People[Other].Y - People[One].Y);
			if (Other == One || Far > Near)
			{
				continue;
			}
			++Others;
			const float By = People[Other].Z - People[One].Z;
			if (By > Low + 0.12f * Far)
			{
				++Higher;
				Least = By < Least ? By : Least;
			}
		}
		if (Higher * 2 > Others)
		{
			++Count;
			if (Least > OutBy)
			{
				OutBy = Least;
				OutLowest = static_cast<int>(One);
			}
		}
	}
	return Count;
}
} // namespace GTPFirmGround
