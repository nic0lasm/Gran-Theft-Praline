#pragma once

#include <algorithm>
#include <cmath>

/**
 * People who stand are alive (docs/gameplay/pedestrians-mass.md). On the films of 27/12 those who talk move their forearms
 * and nothing else: hips, feet and shoulders do not stir for a whole minute, and each looks straight before him. Here the
 * weight goes from one leg to the other, the back goes along with what is said, and the eyes go to whoever has the word.
 * What the hands say is in GTPArms.h (EGesture::Speak). Engine-free, tested by tools/pedestrians/talk_life_test.cpp.
 * Units: centimetres, seconds, degrees.
 */
namespace GTPTalkLife
{
/** A number between 0 and 1 that is the same each time for the same two. */
inline float Lot(int Index, float Own)
{
	const float X = std::sin(static_cast<float>(Index % 1009) * 12.9898f + Own * 78.233f) * 437.585f;
	return X - std::floor(X);
}

/** A number Part of the way from one to the other, no corner at either end. */
inline float Ease(float Part)
{
	const float P = std::min(1.f, std::max(0.f, Part));
	return P * P * (3.f - 2.f * P);
}

/** Where the hips and the back are, against what the loop does: + is to his right. */
struct FStance
{
	/** The hips go aside over the leg that carries him, and down a little; that side of them is the higher one (degrees). */
	float Aside = 0.f;
	float Down = 0.f;
	float Roll = 0.f;
	/** The back: forward, round to his right, over to his right (degrees). */
	float Lean = 0.f;
	float Turn = 0.f;
	float Tilt = 0.f;
	/** The head forward (degrees): who listens nods, twice or three times, now and then. */
	float Nod = 0.f;
};

/** The way one person stands, from the moment he stands. */
class FStanding
{
public:
	/** Each leg carries him for this long (s), and it takes so long to change. */
	static constexpr float Shortest = 3.2f;
	static constexpr float Longest = 7.4f;
	static constexpr float Changes = 1.1f;
	/** The hips are this far over the leg that carries him, more or less. */
	static constexpr float Over = 2.9f;

	/** bInListens: another of his group has the word. */
	void Ask(bool bInStands, bool bInSpeaks, bool bInListens, float InOwn)
	{
		bStands = bInStands;
		bSpeaks = bInSpeaks;
		bListens = bInListens;
		if (std::fabs(Own - InOwn) > 1.e-6f)
		{
			// Somebody else: he has stood there for a while already.
			*this = FStanding();
			bStands = bInStands;
			bSpeaks = bInSpeaks;
			bListens = bInListens;
			Own = InOwn;
			To = Lot(0, Own) < 0.5f ? -1.f : 1.f;
			To *= Over * (0.8f + 0.4f * Lot(1, Own));
			From = To;
			Left = Longest * Lot(2, Own);
		}
	}

	void Advance(float Dt)
	{
		const float Step = std::max(0.f, Dt);
		// He sets off as soon as he walks: what is left of it goes in his first step.
		Part = bStands ? std::min(1.f, Part + Step / 0.9f) : std::max(0.f, Part - Step / 0.3f);
		Word = bSpeaks && bStands ? std::min(1.f, Word + Step / 0.6f) : std::max(0.f, Word - Step / 0.6f);
		Hears = bListens && bStands ? std::min(1.f, Hears + Step / 0.5f) : std::max(0.f, Hears - Step / 0.5f);
		Time += Step;
		if (Going < 1.f)
		{
			Going = std::min(1.f, Going + Step / Changes);
			return;
		}
		Left -= Step;
		if (Left <= 0.f && bStands)
		{
			++Times;
			From = To;
			To = (To > 0.f ? -1.f : 1.f) * Over * (0.8f + 0.4f * Lot(3 * Times + 1, Own));
			Going = 0.f;
			Left = Shortest + (Longest - Shortest) * Lot(3 * Times + 2, Own);
		}
	}

	bool IsOn() const { return Part > 0.f; }
	int Changed() const { return Times; }

	FStance Get() const
	{
		FStance S;
		const float P = Ease(Part);
		const float Now = From + (To - From) * Ease(Going);
		// Between the two he stands on both, a little higher.
		const float On = std::min(1.f, std::fabs(Now) / Over);
		S.Aside = P * Now;
		S.Down = P * (0.4f + 0.7f * On);
		S.Roll = P * 1.3f * Now;
		const float T = Time + 31.f * Own;
		// Who has the word leans into what he says and turns with it; who listens hardly.
		const float Says = Ease(Word);
		const float Stress = std::max(0.f, std::sin(1.25f * T)) * (0.6f + 0.4f * std::sin(3.1f * T));
		S.Lean = P * (0.7f * std::sin(0.43f * T) + Says * (1.5f + 4.5f * Stress));
		S.Turn = P * (2.f * std::sin(0.31f * T + 1.f) + Says * (6.f * std::sin(0.83f * T) + 2.5f * std::sin(1.9f * T + 2.f)));
		// The shoulder over that hip is the lower one.
		S.Tilt = P * (0.45f * Now + Says * 1.5f * std::sin(1.1f * T + 0.5f));
		S.Nod = P * Ease(Hears) * 6.f * std::max(0.f, std::sin(1.5f * T)) * std::sin(9.f * T);
		return S;
	}

private:
	bool bStands = false;
	bool bSpeaks = false;
	bool bListens = false;
	float Own = -1.f;
	float Part = 0.f;
	float Word = 0.f;
	float Hears = 0.f;
	float Time = 0.f;
	float From = 0.f;
	float To = 0.f;
	float Going = 1.f;
	float Left = 0.f;
	int Times = 0;
};

/**
 * Who has the word in a group of so many: turns of two to seven seconds, where each had 4.3 exactly. Now: the clock of
 * the crowd. Nobody has two turns in a row; of three, the same two do not always answer each other.
 */
inline int WhoSpeaks(int Joined, int Group, double Now)
{
	if (Joined < 2)
	{
		return -1;
	}
	// Twelve turns, then the same again a seat further on.
	constexpr int Turns = 12;
	constexpr float Long[Turns] = {5.4f, 2.6f, 6.8f, 3.3f, 4.4f, 2.1f, 7.1f, 5.9f, 2.4f, 4.9f, 3.1f, 6.2f};
	constexpr int Steps[Turns] = {1, 1, 2, 1, 2, 2, 1, 1, 2, 1, 2, 1};
	double Whole = 0.0;
	int Around = 0;
	for (int Each = 0; Each < Turns; ++Each)
	{
		Whole += static_cast<double>(Long[Each]);
		Around += Joined == 2 ? 1 : Steps[Each] % Joined;
	}
	const double At = std::max(0.0, Now) + 13.7 * static_cast<double>(std::max(0, Group));
	const double Rounds = std::floor(At / Whole);
	double In = At - Rounds * Whole;
	int Who = static_cast<int>(std::fmod(Rounds, static_cast<double>(Joined))) * (Around % Joined);
	for (int Each = 0; Each < Turns; ++Each)
	{
		Who += Joined == 2 ? 1 : Steps[Each] % Joined;
		if (In < static_cast<double>(Long[Each]))
		{
			break;
		}
		In -= static_cast<double>(Long[Each]);
	}
	return Who % Joined;
}

/**
 * Where one of those who talk looks (degrees, + = to his right of where his body faces). To: where the others are, Count of
 * them (1 or more); Speaker: which of these has the word, -1 when it is he. He looks at the one who speaks, and away for a moment
 * now and then, as anybody does; who speaks looks from one to the other, and aside while he looks for his words.
 */
inline float Looks(double Now, float Own, const float* To, int Count, int Speaker)
{
	if (Count < 1)
	{
		return 0.f;
	}
	const bool bSpeaks = Speaker < 0 || Speaker >= Count;
	const float Beat = bSpeaks ? 1.9f : 1.3f;
	const double T = std::max(0.0, Now) + 97.0 * static_cast<double>(Own);
	const int Index = static_cast<int>(std::fmod(std::floor(T / static_cast<double>(Beat)), 1000000.0));
	const float Draw = Lot(Index, Own);
	// Never twice in a row: one beat in three, or in four of who listens, may be one of these.
	const bool bAway = (bSpeaks ? Index % 3 == 2 : Index % 4 == 3) && Draw < 0.7f;
	const int Who = bSpeaks ? std::min(Count - 1, static_cast<int>(Lot(Index + 401, Own) * static_cast<float>(Count))) : Speaker;
	const float At = To[Who];
	if (!bAway)
	{
		return At;
	}
	const float Hand = Lot(Index + 211, Own) < 0.5f ? -1.f : 1.f;
	return At + Hand * (bSpeaks ? 16.f + 12.f * Lot(Index + 97, Own) : 24.f + 18.f * Lot(Index + 97, Own));
}
} // namespace GTPTalkLife
