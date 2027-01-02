#pragma once

/**
 * How much of the graphics card's memory the textures may take, from one moment to the next. No engine type here
 * (tools/performance/card_room_test, docs/performance/card-memory.md).
 *
 * When the card is full, Windows moves what the game draws out of it and back: a picture takes 30 to 150 ms instead of
 * 10. Measured on a walk of ten minutes: nothing is lost with 500 MB free or more, one picture in twenty is over 33 ms
 * between 300 and 400 MB, half of them are under 300 MB. Meanwhile the textures kept in case they serve again take about
 * 1000 MB. So the textures are allowed less while there is still room, and more again, slowly, once there is plenty.
 */
namespace GTPCardRoom
{
struct FRules
{
	/** What is kept free of what Windows allows the game (MB). Under it, the textures are allowed less. */
	float KeepFree = 600.f;
	/** A cut aims this much further, so that the next one is not for the next second. */
	float Further = 50.f;
	/** Pictures are about to take longer: no waiting, and textures in use may lose their finest level. */
	float Hurry = 400.f;
	/** Changes go by multiples of this, this much at most for one cut. */
	float Step = 50.f;
	float MostAtOnce = 300.f;
	/** The textures are never allowed less. */
	float Least = 900.f;
	/** Above what the pictures ask for, always left to the textures; in a hurry, this part of what they ask for. */
	float Spare = 100.f;
	float HurryPart = 0.85f;
	/** What a cut gives back comes within this time (s): the next one waits for it, less in a hurry. */
	float Settle = 4.f;
	float SettleHurry = 1.f;
	/** Room from which the textures are allowed more, for how long it lasted (s), and how much more each time. */
	float EaseFrom = 900.f;
	float EaseAfter = 60.f;
	float EaseStep = 100.f;
	/** The same while the pictures ask for more than the textures are allowed: sooner. */
	float AskedFrom = 750.f;
	float AskedAfter = 20.f;
	/** For this long after a cut (s), they stay under what they had when the room ran short: a street goes back and forth
	 *  between plenty and short within a minute, and what they had then would only be taken back again. */
	float Hold = 300.f;
};

enum class EWhy
{
	Nothing,
	/** Less: the room is short. */
	Less,
	/** Less, in a hurry. */
	Hurry,
	/** More: there has been plenty of room for a while. */
	More,
	/** The room is short, and the textures have nothing left to give. */
	NothingLeft
};

struct FState
{
	/** What the textures are allowed now, and at most (MB). */
	float Pool = 0.f;
	float Whole = 0.f;
	float SinceCut = 1000.f;
	/** What they had when the last cut was made. */
	float Short = 0.f;
	float Eased = 0.f;
};

/** The textures allowed less: at least this much (MB), from what the pictures ask for. */
inline float Floor(const FRules& Rules, const FState& State, float Asked, bool bHurry)
{
	const float Needs = bHurry ? Asked * Rules.HurryPart : Asked + Rules.Spare;
	const float Low = Needs > Rules.Least ? Needs : Rules.Least;
	return Low < State.Whole ? Low : State.Whole;
}

/** These rules for another room kept free (-CardRoom=MB). */
inline FRules Keeping(float FreeMB)
{
	FRules Rules;
	const float Other = FreeMB - Rules.KeepFree;
	Rules.KeepFree += Other;
	Rules.Hurry = Rules.Hurry + Other > 0.f ? Rules.Hurry + Other : 0.f;
	Rules.EaseFrom += Other;
	Rules.AskedFrom += Other;
	return Rules;
}

/** Seconds since the last call; what Windows allows the game and what it uses of it; what the pictures ask for (MB). */
inline EWhy Step(const FRules& Rules, FState& State, float Seconds, float Allowed, float Used, float Asked)
{
	State.SinceCut += Seconds;
	if (Allowed <= 0.f || Used <= 0.f)
	{
		State.Eased = 0.f;
		return EWhy::Nothing;
	}
	const float Room = Allowed - Used;
	if (Room < Rules.KeepFree)
	{
		State.Eased = 0.f;
		const bool bHurry = Room < Rules.Hurry;
		if (State.SinceCut < (bHurry ? Rules.SettleHurry : Rules.Settle))
		{
			return EWhy::Nothing;
		}
		const float Low = Floor(Rules, State, Asked, bHurry);
		if (State.Pool - Low < 1.f)
		{
			return EWhy::NothingLeft;
		}
		// Up to the next step: 10 MB short gives 100 back, not 60.
		const int Steps = static_cast<int>((Rules.KeepFree + Rules.Further - Room) / Rules.Step) + 1;
		float Cut = static_cast<float>(Steps) * Rules.Step;
		Cut = Cut < Rules.MostAtOnce ? Cut : Rules.MostAtOnce;
		State.Short = State.Pool;
		State.Pool = State.Pool - Cut > Low ? State.Pool - Cut : Low;
		State.SinceCut = 0.f;
		return bHurry ? EWhy::Hurry : EWhy::Less;
	}
	const float More = State.Pool + Rules.EaseStep < State.Whole ? State.Pool + Rules.EaseStep : State.Whole;
	const bool bHeld = State.SinceCut < Rules.Hold && More >= State.Short;
	const bool bAsked = Asked > State.Pool;
	if (bHeld || Room < (bAsked ? Rules.AskedFrom : Rules.EaseFrom) || State.Whole - State.Pool < 1.f)
	{
		State.Eased = 0.f;
		return EWhy::Nothing;
	}
	State.Eased += Seconds;
	if (State.Eased < (bAsked ? Rules.AskedAfter : Rules.EaseAfter))
	{
		return EWhy::Nothing;
	}
	State.Eased = 0.f;
	State.Pool = More;
	return EWhy::More;
}
}
