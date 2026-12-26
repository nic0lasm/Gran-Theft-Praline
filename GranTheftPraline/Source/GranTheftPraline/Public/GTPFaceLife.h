#pragma once

#include <algorithm>
#include <cmath>
#include <cstdint>

#include "GTPWinterClothes.h"

/**
 * What a passer-by's face does (docs/gameplay/pedestrians-mass.md). It did nothing at all: it followed the head, eyes wide
 * open and fixed, the mouth shut on somebody who talks. He blinks now, his eyes go before his head and jump from one thing
 * to the next, his mouth opens on syllables when he speaks, and fear or anger shows. These are the controls of a face rig,
 * between 0 and 1; UGTPFaceAnim gives them to City Sample's. Engine-free, tested by tools/pedestrians/face_life_test.cpp.
 */
namespace GTPFaceLife
{
enum class EMood : std::uint8_t
{
	Calm,
	Afraid,
	Angry
};

/** The controls, 0 to 1, but the eyes: -1 to 1, to his right and up. */
struct FFace
{
	float Blink = 0.f;
	float Jaw = 0.f;
	/** Lips pushed forward (ou), drawn wide (i), and the smile. */
	float Round = 0.f;
	float Wide = 0.f;
	float Smile = 0.f;
	float BrowsUp = 0.f;
	float BrowsDown = 0.f;
	/** The inner end of the brows only: worry. */
	float Worry = 0.f;
	float EyesWide = 0.f;
	float EyesRight = 0.f;
	float EyesUp = 0.f;
};

struct FAsked
{
	bool bSpeaks = false;
	EMood Mood = EMood::Calm;
	/** How far his head still has to turn to be where he looks (degrees, to his right): the eyes are there first. */
	float ToTurn = 0.f;
};

/** Lids: shut in, held, open again in (s). */
constexpr float Shuts = 0.06f;
constexpr float Holds = 0.04f;
constexpr float Opens = 0.13f;
constexpr float BlinkSeconds = Shuts + Holds + Opens;
/** A blink comes this long after the last (s), a little sooner for who speaks. */
constexpr float SoonestBlink = 2.f;
constexpr float LatestBlink = 6.f;
/** How far eyes turn at their control's 1 (degrees). */
constexpr float EyeTurn = 32.f;

class FLife
{
public:
	/** A person's own: nobody blinks with his neighbour. */
	void Begin(std::uint32_t Who)
	{
		*this = FLife();
		State = Who * 48271u + 7u;
		NextBlink = Between(0.3f, LatestBlink);
		NextJump = Between(0.2f, 1.5f);
	}

	const FFace& Get() const { return Face; }

	void Advance(float Dt, const FAsked& Asked)
	{
		if (Dt <= 0.f)
		{
			return;
		}
		Lids(Dt, Asked);
		Eyes(Dt, Asked);
		Mouth(Dt, Asked.bSpeaks);
		const bool bAfraid = Asked.Mood == EMood::Afraid, bAngry = Asked.Mood == EMood::Angry;
		Near(Face.Worry, bAfraid ? 0.85f : 0.f, 5.f, Dt);
		Near(Face.EyesWide, bAfraid ? 0.7f : (bAngry ? 0.2f : 0.f), 7.f, Dt);
		Near(Face.BrowsDown, bAngry ? 0.9f : 0.f, 6.f, Dt);
		Near(Face.BrowsUp, bAfraid ? 0.45f : (bPhrase ? Lift : 0.f), 6.f, Dt);
		Near(Face.Smile, Asked.Mood != EMood::Calm ? 0.f : (Asked.bSpeaks ? 0.28f : 0.06f), 2.f, Dt);
		Near(Face.Wide, bAfraid ? 0.35f : Stretch, 14.f, Dt);
		Near(Face.Round, Purse, 14.f, Dt);
		// Who is afraid has his mouth open even when he says nothing.
		Near(Face.Jaw, std::max(Open, bAfraid ? 0.22f : 0.f), 22.f, Dt);
	}

private:
	float Between(float Least, float Most) { return Least + (Most - Least) * GTPWinterClothes::Next(State); }

	static void Near(float& Value, float To, float Gain, float Dt) { Value += (To - Value) * (1.f - std::exp(-Gain * Dt)); }

	void Lids(float Dt, const FAsked& Asked)
	{
		NextBlink -= Dt;
		// The lids fall when the eyes go far, as anybody's do.
		const bool bFar = std::fabs(Asked.ToTurn) > 25.f;
		if (bFar && !bWasFar && Shut < 0.f)
		{
			NextBlink = std::min(NextBlink, 0.05f);
		}
		bWasFar = bFar;
		if (Shut < 0.f && NextBlink <= 0.f)
		{
			Shut = 0.f;
			// One in eight is followed by another at once.
			NextBlink = BlinkSeconds + (GTPWinterClothes::Next(State) < 0.125f ? 0.08f : Between(SoonestBlink, Asked.bSpeaks ? 0.75f * LatestBlink : LatestBlink));
		}
		else if (Shut >= 0.f)
		{
			Shut += Dt;
		}
		if (Shut >= BlinkSeconds)
		{
			Shut = -1.f;
		}
		Face.Blink = Shut < 0.f ? 0.f : (Shut < Shuts ? Shut / Shuts : (Shut < Shuts + Holds ? 1.f : 1.f - (Shut - Shuts - Holds) / Opens));
	}

	void Eyes(float Dt, const FAsked& Asked)
	{
		NextJump -= Dt;
		if (NextJump <= 0.f)
		{
			NextJump = Between(0.5f, 2.6f);
			// Mostly small: around what he looks at.
			JumpRight = Between(-1.f, 1.f) * 0.22f;
			JumpUp = Between(-0.16f, 0.08f);
		}
		const float Right = std::min(std::max(Asked.ToTurn / EyeTurn, -0.9f), 0.9f) + JumpRight;
		Near(Face.EyesRight, std::min(std::max(Right, -1.f), 1.f), 45.f, Dt);
		Near(Face.EyesUp, JumpUp, 45.f, Dt);
	}

	/** Phrases of a second or more, made of syllables, with a breath between them. */
	void Mouth(float Dt, bool bSpeaks)
	{
		if (!bSpeaks)
		{
			bPhrase = false;
			PhraseLeft = SyllableLeft = 0.f;
			Open = Stretch = Purse = 0.f;
			return;
		}
		PhraseLeft -= Dt;
		if (PhraseLeft <= 0.f)
		{
			bPhrase = !bPhrase;
			PhraseLeft = bPhrase ? Between(1.2f, 3.8f) : Between(0.25f, 0.8f);
			Lift = Between(0.f, 0.5f);
			SyllableLeft = 0.f;
		}
		if (!bPhrase)
		{
			Open = Stretch = Purse = 0.f;
			return;
		}
		SyllableLeft -= Dt;
		if (SyllableLeft <= 0.f)
		{
			// A syllable: the vowel, then the consonant that shuts it.
			bVowel = !bVowel;
			SyllableLeft = bVowel ? Between(0.09f, 0.17f) : Between(0.05f, 0.09f);
			Open = bVowel ? Between(0.12f, 0.42f) : 0.03f;
			const float Lips = GTPWinterClothes::Next(State);
			Purse = bVowel && Lips < 0.3f ? 0.5f : 0.f;
			Stretch = bVowel && Lips > 0.65f ? 0.35f : 0.05f;
		}
	}

	FFace Face;
	std::uint32_t State = 1u;
	float NextBlink = 1.f;
	/** Since the lids began to fall; below zero, open. */
	float Shut = -1.f;
	bool bWasFar = false;
	float NextJump = 0.f;
	float JumpRight = 0.f;
	float JumpUp = 0.f;
	bool bPhrase = false;
	bool bVowel = false;
	float PhraseLeft = 0.f;
	float SyllableLeft = 0.f;
	float Open = 0.f;
	float Stretch = 0.f;
	float Purse = 0.f;
	float Lift = 0.f;
};

/**
 * Whose faces live: the nearest to the camera, Most of them, within Within (cm) and until a little further for who has one
 * already, so that it does not come and go. Away: how far each is, below zero when his face cannot be (nobody, not in the
 * picture). Alive: what is, then what shall be.
 */
struct FRules
{
	int Most = 6;
	float Within = 600.f;
	float Keeps = 1.25f;
};

template <typename TAway, typename TAlive>
inline int Choose(const FRules& Rules, const TAway& Away, TAlive& Alive, int Count)
{
	const auto Far = [&](int I) { return Away[I] * (Alive[I] ? 1.f / Rules.Keeps : 1.f); };
	const auto May = [&](int I) { return Away[I] >= 0.f && Far(I) <= Rules.Within; };
	int Chosen = 0;
	// Few people, and fewer chosen: each looks how many are nearer.
	constexpr int Longest = 128;
	bool bIs[Longest] = {};
	const int Looked = std::min(Count, Longest);
	for (int I = 0; I < Looked; ++I)
	{
		if (!May(I))
		{
			continue;
		}
		int Nearer = 0;
		for (int J = 0; J < Looked; ++J)
		{
			Nearer += J != I && May(J) && (Far(J) < Far(I) || (Far(J) <= Far(I) && J < I)) ? 1 : 0;
		}
		bIs[I] = Nearer < Rules.Most;
		Chosen += bIs[I] ? 1 : 0;
	}
	for (int I = 0; I < Count; ++I)
	{
		Alive[I] = I < Looked && bIs[I];
	}
	return Chosen;
}

/**
 * One face wakes at a time, and the next one Between later (s): each costs a while, and three people who come near together
 * cost it in the same frame. Alive: what is, for who had one (Had), and what Choose gave; the nearest of the new ones is let
 * through, the others stay as they were until their turn. Those who go back to sleep do not wait. What lives after it.
 */
class FTurns
{
public:
	float Between = 0.5f;

	template <typename TAway, typename THad, typename TAlive>
	int Let(float Dt, const TAway& Away, const THad& Had, TAlive& Alive, int Count)
	{
		Since = std::min(Since + Dt, 60.f);
		int First = -1, Living = 0;
		for (int I = 0; I < Count; ++I)
		{
			First = Alive[I] && !Had[I] && (First < 0 || Away[I] < Away[First]) ? I : First;
		}
		const bool bNow = First >= 0 && Since >= Between;
		for (int I = 0; I < Count; ++I)
		{
			if (Alive[I] && !Had[I] && !(bNow && I == First))
			{
				Alive[I] = false;
			}
			Living += Alive[I] ? 1 : 0;
		}
		Since = bNow ? 0.f : Since;
		return Living;
	}

private:
	float Since = 60.f;
};
} // namespace GTPFaceLife
