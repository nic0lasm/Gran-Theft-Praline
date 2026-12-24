#pragma once

#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>
#include <vector>

/**
 * How a passer-by with a full body moves his legs (docs/gameplay/pedestrians-mass.md): which loops are shown together
 * and for how much each counts while he goes from one to another, how long and how quick his steps are at a given
 * speed, and how fast a loop really walks, read on its own feet. Engine-free, tested by tools/pedestrians/gait_test.cpp.
 * Units: centimetres, seconds.
 */
namespace GTPGait
{
/** A loop being shown: which (a number the caller gives), where in it (s), how fast, and for how much it counts. */
struct FLoop
{
	int Clip = -1;
	float Length = 1.f;
	float Time = 0.f;
	float Rate = 1.f;
	float Weight = 0.f;
	float Target = 0.f;
};

/** What a loop is asked to be. */
struct FAsk
{
	int Clip = -1;
	float Length = 1.f;
	float Rate = 1.f;
	/** For how much it counts once the change is over, 0 to 1; the asks of a call add up to 1. */
	float Share = 1.f;
	/** Where it begins when it was not being shown, 0 to 1. */
	float Phase = 0.f;
};

/** The loops of one person. */
class FLoops
{
public:
	static constexpr std::size_t Most = 4;

	/** Shows these and nothing else, coming to it over FadeSeconds (0, or nothing shown yet: at once). */
	void Ask(const FAsk* Asks, std::size_t Count, float FadeSeconds)
	{
		const bool bAtOnce = FadeSeconds <= 0.f || !IsShowing();
		for (FLoop& L : Loops)
		{
			L.Target = 0.f;
		}
		for (std::size_t i = 0; i < Count; ++i)
		{
			const FAsk& A = Asks[i];
			if (A.Clip < 0 || A.Share <= 0.f)
			{
				continue;
			}
			FLoop* Into = nullptr;
			for (FLoop& L : Loops)
			{
				if (L.Clip == A.Clip)
				{
					Into = &L;
					break;
				}
			}
			if (!Into)
			{
				// The one that counts least gives its place, and never one asked for in this very call.
				for (FLoop& L : Loops)
				{
					if (L.Target <= 0.f && (!Into || L.Weight < Into->Weight))
					{
						Into = &L;
					}
				}
				if (!Into)
				{
					continue;
				}
				*Into = FLoop();
				Into->Clip = A.Clip;
				Into->Time = A.Phase * A.Length;
			}
			else if (Into->Weight <= 0.f)
			{
				Into->Time = A.Phase * A.Length;
			}
			Into->Length = std::max(A.Length, 0.01f);
			Into->Rate = A.Rate;
			Into->Target = A.Share;
		}
		Fade = FadeSeconds;
		if (bAtOnce)
		{
			for (FLoop& L : Loops)
			{
				L.Weight = L.Target;
			}
		}
	}

	void Advance(float Dt)
	{
		const float Most1 = Fade > 0.f ? Dt / Fade : 1.f;
		for (FLoop& L : Loops)
		{
			if (L.Clip < 0)
			{
				continue;
			}
			L.Weight += std::min(std::max(L.Target - L.Weight, -Most1), Most1);
			L.Time = std::fmod(L.Time + Dt * L.Rate, L.Length);
			L.Time += L.Time < 0.f ? L.Length : 0.f;
			if (L.Weight <= 0.f && L.Target <= 0.f)
			{
				L = FLoop();
			}
		}
	}

	void Clear() { Loops = {}; }

	bool IsShowing() const
	{
		return std::any_of(Loops.begin(), Loops.end(), [](const FLoop& L) { return L.Weight > 0.f; });
	}

	/** Every loop asked for is there for as much as it was asked to be. */
	bool IsSettled() const
	{
		return std::all_of(Loops.begin(), Loops.end(), [](const FLoop& L) { return std::fabs(L.Weight - L.Target) < 0.01f; });
	}

	const std::array<FLoop, Most>& Get() const { return Loops; }

private:
	std::array<FLoop, Most> Loops;
	float Fade = 0.f;
};

/** How somebody walks at a speed: how quick the loop is played and for how much it counts, the rest being the loop of who stands. */
struct FStride
{
	float Rate = 1.f;
	float Share = 1.f;
};

/**
 * The steps of somebody who goes at Speed when the loop, played as it is, walks at Natural. Shown whole, a loop made
 * for a brisk walk gives a stroller giant strides in slow motion: it is mixed with the standing loop (Full at most),
 * which shortens the steps by as much, and played as quick as his feet need to stay where they land. Slower still
 * the steps get shorter rather than slower than Slowest.
 */
inline FStride StrideFor(float Speed, float Natural, float Full = 0.85f, float Slowest = 0.75f, float Fastest = 1.8f)
{
	FStride Out;
	const float Loop = std::max(Natural, 1.f);
	Out.Share = Full;
	Out.Rate = Speed / (Loop * Full);
	if (Out.Rate < Slowest)
	{
		Out.Rate = Slowest;
		Out.Share = std::min(std::max(Speed / (Loop * Slowest), 0.05f), Full);
	}
	Out.Rate = std::min(Out.Rate, Fastest);
	return Out;
}

/**
 * How much of a run is shown at Speed: a loop made for a sprint, played whole at the pace of somebody who gets away, is a
 * sprint in slow motion. Its strides are shortened instead, and it is played at nearly its own pace.
 */
inline FStride RunFor(float Speed, float Natural)
{
	return StrideFor(Speed, Natural, std::min(1.f, std::max(0.6f, Speed / (0.85f * std::max(Natural, 1.f)))), 0.6f, 1.8f);
}

/**
 * One frame of turning towards a direction (degrees, any of its turns): quick at first and slower as he gets there, never
 * faster than Most (degrees a second). A body that turned round in a tenth of a second looked like a weathercock.
 */
inline float TurnTo(float From, float To, float Dt, float Gain, float Most)
{
	float Left = std::fmod(To - From, 360.f);
	Left += Left > 180.f ? -360.f : Left < -180.f ? 360.f : 0.f;
	const float Eased = Left * std::min(1.f, Gain * Dt);
	return From + std::min(std::max(Eased, -Most * Dt), Most * Dt);
}

/**
 * Who turns where he stands lifts his feet: a little of the walk, on the spot, the more the faster he turns (degrees a
 * second). Share 0: he does not turn enough for it.
 */
inline FStride TurningSteps(float Rate)
{
	FStride Out;
	Out.Rate = 1.1f;
	Out.Share = std::min(0.45f, std::max(0.f, (std::fabs(Rate) - 25.f) / 220.f));
	return Out;
}

/**
 * How fast a loop walks when it is played as it is, read on the feet of those who play it: the foot that is on the
 * ground goes back under the body at that speed. One for each loop; the middle of what was read is kept. It is read on
 * the ankle, which rolls forward over the foot: a loop that goes 206 cm/s was read 149 (film of 24/12). What was
 * measured when the loop was made is better (Set).
 */
class FFootSpeed
{
public:
	static constexpr std::size_t Enough = 240;
	/** A foot this near the lowest it was seen is on the ground (cm). */
	static constexpr float OnGround = 2.5f;

	bool IsKnown() const { return Known > 0.f; }
	/** Known beforehand: nothing is read. */
	void Set(float Speed)
	{
		Known = Speed;
		Read.clear();
	}
	/** Speed of the loop (cm/s), or What while it is not known. */
	float Get(float What) const { return IsKnown() ? Known : What; }
	std::size_t Num() const { return Read.size(); }

	/** On the ground, as far as was seen so far. */
	bool IsDown(float Height) const { return Height <= Lowest + OnGround; }

	/**
	 * A foot at a frame and at the next one, Dt later: how far in front of the body it is (cm) and its height over
	 * the body's own ground, of a loop played at Rate and counting for Share. True when this one made the speed known.
	 */
	bool Add(float AheadBefore, float HeightBefore, float AheadNow, float HeightNow, float Dt, float Rate, float Share)
	{
		if (IsKnown() || Dt <= 0.f || Rate <= 0.f || Share <= 0.f)
		{
			return false;
		}
		Lowest = std::min(Lowest, std::min(HeightBefore, HeightNow));
		if (HeightBefore > Lowest + OnGround || HeightNow > Lowest + OnGround)
		{
			return false;
		}
		const float Back = (AheadBefore - AheadNow) / Dt / Rate / Share;
		if (Back < 20.f || Back > 900.f)
		{
			return false;
		}
		Read.push_back(Back);
		if (Read.size() < Enough)
		{
			return false;
		}
		const auto Middle = Read.begin() + static_cast<std::ptrdiff_t>(Read.size() / 2);
		std::nth_element(Read.begin(), Middle, Read.end());
		Known = *Middle;
		Read.clear();
		return true;
	}

private:
	std::vector<float> Read;
	float Lowest = 1.e6f;
	float Known = 0.f;
};

/**
 * What a body needs on top of that. The speed read is the middle of all who play the loop, and they are not made alike:
 * legs of a man and of a woman, trousers put on other bones, the part of the standing loop in the mix. Each body then
 * walks on ground that goes a little faster or slower than its feet. Here the feet that are down are compared with the
 * ground, and the pace is brought to it, half of what is missing at a time.
 */
class FTrim
{
public:
	/** Foot frames looked at before each correction: about three steps. */
	static constexpr int Enough = 90;

	float Get() const { return Value; }

	/** A foot on the ground went Back under the body in this frame (cm/s) while the body went at Speed. */
	void Add(float Back, float Speed)
	{
		Feet += Back;
		Ground += Speed;
		++Count;
		Correct(Enough);
	}

	/** The same for a whole step: how far the foot went back under the body while it was down, and the body over the ground. */
	void Step(float Back, float Went)
	{
		Feet += Back;
		Ground += Went;
		++Count;
		Correct(EnoughSteps);
	}

private:
	static constexpr int EnoughSteps = 4;

	void Correct(int Needed)
	{
		if (Count < Needed)
		{
			return;
		}
		// Feet that hardly go back are not those of somebody who walks: nothing learnt.
		if (Feet > 0.4f * Ground && Ground > 0.f)
		{
			Value = std::min(std::max(Value * (1.f + 0.5f * (Ground / Feet - 1.f)), 0.75f), 1.35f);
		}
		Feet = 0.f;
		Ground = 0.f;
		Count = 0;
	}

	float Value = 1.f;
	float Feet = 0.f;
	float Ground = 0.f;
	int Count = 0;
};

/**
 * A foot from when it lands to when it leaves, as it is seen in the street: how far the ball of the foot slips on the
 * ground meanwhile. The ankle is no measure of it: it rolls over a foot that does not move, at tens of cm/s.
 */
class FPlanted
{
public:
	/** The ball of the foot this near the lowest it was on this body is on the ground (cm). */
	static constexpr float OnGround = 1.5f;
	/** Shorter than this it was not a step (s). */
	static constexpr float Shortest = 0.15f;

	struct FStep
	{
		/** From where it landed to where it left (cm): along the way he goes (+ = forward, with him) and across it. */
		float Along = 0.f;
		float Across = 0.f;
		float Seconds = 0.f;
	};

	/** Lost from sight, or he does something else: the step under way does not count. */
	void Forget() { bDown = bSeen = false; }

	bool IsDown() const { return bDown; }

	/**
	 * One frame: where the ball of the foot is in the street, how high over the body's ground, the way he goes (length
	 * 1) and his speed. True when a step has just ended: Out is what it was.
	 */
	bool Look(float X, float Y, float Height, float WayX, float WayY, float Speed, float Dt, FStep& Out)
	{
		Lowest = std::min(Lowest, Height);
		// In the air it passes near the ground too, but it goes forward faster than he does; on it, it hardly moves.
		const float Forward = bSeen && Dt > 0.f ? ((X - LastX) * WayX + (Y - LastY) * WayY) / Dt : 1.e6f;
		const bool bWas = bDown;
		bDown = Height <= Lowest + OnGround && std::fabs(Forward) < 0.7f * Speed;
		bool bEnded = false;
		if (bDown && !bWas)
		{
			FromX = LastX;
			FromY = LastY;
			Lasted = Dt;
		}
		else if (bDown)
		{
			Lasted += Dt;
		}
		else if (bWas && Lasted >= Shortest)
		{
			Out.Along = (LastX - FromX) * WayX + (LastY - FromY) * WayY;
			Out.Across = std::fabs(-(LastX - FromX) * WayY + (LastY - FromY) * WayX);
			Out.Seconds = Lasted;
			bEnded = true;
		}
		LastX = X;
		LastY = Y;
		bSeen = true;
		return bEnded;
	}

private:
	float Lowest = 1.e6f;
	float LastX = 0.f;
	float LastY = 0.f;
	float FromX = 0.f;
	float FromY = 0.f;
	float Lasted = 0.f;
	bool bDown = false;
	bool bSeen = false;
};
}
