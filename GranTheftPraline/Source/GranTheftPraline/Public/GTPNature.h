#pragma once

#include "GTPThreatLogic.h"
#include "GTPWalkLogic.h"

#include <algorithm>
#include <cmath>

/**
 * People do not all do the same thing at the same moment (docs/gameplay/pedestrians-mass.md): each has a nature, which
 * says what he does when a shot is fired, a car crashes, somebody is run over or thrown out of his car, or the player
 * walks into him, and how long he takes to do it. Engine-free, tested by tools/pedestrians/nature_test.cpp.
 * Centimetres, seconds.
 */
namespace GTPNature
{
enum class ENature : int
{
	Timid = 0,  // runs first, and far
	Quiet = 1,  // wants no trouble
	Frozen = 2, // does not know what to do
	Bold = 3,   // answers back
	Curious = 4 // stays and films
};
constexpr int Natures = 5;

/** What happens near him. */
enum class EEvent : int
{
	Shot = 0,
	Crash = 1,
	RunOver = 2,
	Theft = 3, // a driver pulled out of his car
	Fight = 4,
	Killing = 5,
	Bump = 6,     // the player walks into him
	HardBump = 7, // or runs into him
	Panic = 8,    // somebody runs past in fear
	Threat = 9,   // his own body's fear is up (GTPThreatLogic.h)
	Struck = 10,  // the player hits him with his fists, and he is still up
	Gun = 11      // the player has a gun in his hand, held on nobody in particular
};
constexpr int Events = 12;

enum class EDo : int
{
	None = 0,
	Run = 1,
	Hurry = 2, // gets away, a few steps
	Look = 3,
	Film = 4,
	Call = 5,    // calls for help
	Protest = 6, // turns to who did it and tells him so
	Easy = 7,    // hands before him: calm down
	Cower = 8,
	Fight = 9 // hits back
};
constexpr int Doings = 10;

/** Own: the number between 0 and 1 that is the person's. The same person has the same nature all day. */
inline ENature NatureOf(float Own)
{
	const float Mixed = Own * 97.31f + 0.137f;
	const float Part = Mixed - std::floor(Mixed);
	return Part < 0.34f ? ENature::Timid : (Part < 0.60f ? ENature::Quiet : (Part < 0.70f ? ENature::Frozen : (Part < 0.83f ? ENature::Bold : ENature::Curious)));
}

/** The number nearest to Own, a hundredth away at most, of somebody with this nature: for a test, he stays who he looks. */
inline float OwnWith(ENature Nature, float Own)
{
	for (int Step = 0; Step <= 110; ++Step)
	{
		for (const float Side : {1.f, -1.f})
		{
			const float Try = Own + Side * 0.0001f * static_cast<float>(Step);
			if (Try >= 0.f && Try < 1.f && NatureOf(Try) == Nature)
			{
				return Try;
			}
		}
	}
	return Own;
}

/** And how he takes a gun held on him (GTPThreatLogic.h). */
inline GTPThreat::ETemperament TemperamentOf(ENature Nature)
{
	switch (Nature)
	{
	case ENature::Timid: return GTPThreat::ETemperament::Fleeing;
	case ENature::Frozen: return GTPThreat::ETemperament::Frozen;
	case ENature::Bold: return GTPThreat::ETemperament::Brave;
	default: return GTPThreat::ETemperament::Compliant;
	}
}

struct FReaction
{
	EDo Do = EDo::None;
	/** So long after it happened, and for so long. */
	float After = 0.f;
	float For = 0.f;
	/** Then he runs: he looked first. */
	bool bThenRuns = false;
};

/** Deaf to small things for so long after the last one. */
constexpr float Rest = 6.f;

/** How soon he moves: the timid at once, the curious last. */
inline float SlownessOf(ENature Nature)
{
	switch (Nature)
	{
	case ENature::Timid: return 0.15f;
	case ENature::Quiet: return 0.35f;
	case ENature::Bold: return 0.3f;
	case ENature::Frozen: return 0.5f;
	default: return 0.6f;
	}
}

/**
 * What somebody of this nature does about Event, Away from him. Draw and Other: two numbers between 0 and 1 of the
 * moment. bAgain: it happens to him again while he still does something about the last one.
 */
inline FReaction ReactionTo(EEvent Event, ENature Nature, float Away, float Draw, float Other, bool bAgain = false)
{
	FReaction R;
	R.After = SlownessOf(Nature) * (0.6f + 0.9f * Other);
	const auto Does = [&R, Draw](EDo Do, float Least, float Most)
	{
		R.Do = Do;
		R.For = Least + (Most - Least) * Draw;
	};
	switch (Event)
	{
	case EEvent::Shot:
	case EEvent::Killing:
		// It is heard later further away.
		R.After += Away / 34000.f;
		if (Nature == ENature::Frozen)
		{
			Does(EDo::Cower, 5.f, 9.f);
			R.bThenRuns = true;
		}
		else if (!bAgain && Away > 1200.f && (Nature == ENature::Curious || Nature == ENature::Bold || (Nature == ENature::Quiet && Other < 0.5f)))
		{
			// What was that? He looks, understands, and runs.
			Does(EDo::Look, 0.7f, 2.f);
			R.bThenRuns = true;
		}
		else
		{
			Does(EDo::Run, 9.f, 16.f);
		}
		break;
	case EEvent::Crash:
		if (Away < 450.f)
		{
			Does(EDo::Hurry, 1.5f, 2.5f);
		}
		else if (Nature == ENature::Curious)
		{
			Does(EDo::Film, 5.f, 10.f);
		}
		else if (Nature == ENature::Timid)
		{
			Does(Away < 900.f ? EDo::Hurry : EDo::Look, 1.5f, 2.5f);
		}
		else if (Other < 0.65f)
		{
			Does(EDo::Look, 2.5f, 6.f);
		}
		break;
	case EEvent::RunOver:
		if (Nature == ENature::Timid && Away < 1200.f)
		{
			Does(EDo::Run, 5.f, 8.f);
		}
		else if (Nature == ENature::Curious)
		{
			Does(EDo::Film, 7.f, 14.f);
		}
		else if (Nature == ENature::Bold)
		{
			Does(Away < 1500.f ? EDo::Protest : EDo::Look, 4.f, 7.f);
		}
		else if (Nature == ENature::Quiet && Other < 0.45f)
		{
			Does(EDo::Call, 9.f, 16.f);
		}
		else
		{
			Does(EDo::Look, 4.f, 9.f);
		}
		break;
	case EEvent::Theft:
		if (Nature == ENature::Timid)
		{
			Does(Away < 800.f ? EDo::Run : EDo::Look, 3.f, 5.f);
		}
		else if (Nature == ENature::Curious)
		{
			Does(EDo::Film, 6.f, 11.f);
		}
		else if (Nature == ENature::Bold)
		{
			Does(Away < 1300.f ? EDo::Protest : EDo::Look, 3.f, 5.f);
		}
		else if (Nature == ENature::Quiet && Other < 0.4f)
		{
			Does(EDo::Call, 8.f, 14.f);
		}
		else
		{
			Does(EDo::Look, 3.f, 6.f);
		}
		break;
	case EEvent::Fight:
		if (Nature == ENature::Timid || (Nature == ENature::Quiet && Away < 400.f))
		{
			Does(Away < 900.f ? EDo::Run : EDo::Hurry, 3.f, 5.f);
		}
		else if (Nature == ENature::Curious)
		{
			Does(EDo::Film, 5.f, 10.f);
		}
		else if (Nature == ENature::Bold)
		{
			Does(EDo::Protest, 3.f, 6.f);
		}
		else
		{
			Does(EDo::Look, 2.f, 5.f);
		}
		break;
	case EEvent::Bump:
		if (Nature == ENature::Bold || (Nature == ENature::Curious && bAgain))
		{
			Does(EDo::Protest, 2.f, 3.5f);
		}
		else if (bAgain)
		{
			Does(EDo::Hurry, 1.2f, 2.f);
		}
		else if (Nature == ENature::Frozen || (Nature == ENature::Quiet && Other < 0.4f))
		{
			Does(EDo::Look, 1.f, 2.f);
		}
		break;
	case EEvent::HardBump:
		if (Nature == ENature::Bold || (Nature == ENature::Curious && !bAgain) || (Nature == ENature::Quiet && !bAgain && Other < 0.4f))
		{
			Does(EDo::Protest, 2.5f, 5.f);
		}
		else if (Nature == ENature::Timid || bAgain)
		{
			Does(EDo::Hurry, 1.5f, 3.f);
		}
		else
		{
			Does(EDo::Look, 1.5f, 3.f);
		}
		break;
	case EEvent::Panic:
		if (Nature != ENature::Timid)
		{
			Does(EDo::Look, 1.5f, 3.5f);
		}
		break;
	case EEvent::Threat:
		Does(EDo::Look, 2.f, 3.f);
		break;
	case EEvent::Gun:
		if (Nature == ENature::Timid)
		{
			Does(EDo::Run, 4.f, 7.f);
		}
		else if (Nature == ENature::Bold)
		{
			Does(Away < 600.f ? EDo::Easy : EDo::Look, 2.f, 4.f);
			R.bThenRuns = bAgain;
		}
		else if (Nature == ENature::Curious && Away > 450.f)
		{
			Does(EDo::Film, 3.f, 6.f);
		}
		else if (Nature == ENature::Frozen || Nature == ENature::Curious)
		{
			// He stares at it, then is gone.
			Does(EDo::Look, 1.2f, 2.5f);
			R.bThenRuns = true;
		}
		else
		{
			Does(EDo::Hurry, 2.f, 4.f);
		}
		break;
	case EEvent::Struck:
		R.After *= 0.6f;
		if (Nature == ENature::Bold)
		{
			Does(EDo::Fight, 8.f, 14.f);
		}
		else if (Nature == ENature::Frozen && !bAgain)
		{
			Does(EDo::Cower, 3.f, 6.f);
			R.bThenRuns = true;
		}
		else if (!bAgain && (Nature == ENature::Curious || (Nature == ENature::Quiet && Other < 0.4f)))
		{
			// What is the matter with you? And he does not wait for the answer.
			Does(Nature == ENature::Curious ? EDo::Protest : EDo::Easy, 1.2f, 2.2f);
			R.bThenRuns = true;
		}
		else
		{
			Does(EDo::Run, 7.f, 12.f);
		}
		break;
	}
	return R;
}

/** Somebody runs past in fear: does he run too? The others look where it comes from. */
inline bool CatchesPanic(ENature Nature, float Draw)
{
	switch (Nature)
	{
	case ENature::Timid: return true;
	case ENature::Quiet: return Draw < 0.8f;
	case ENature::Frozen: return Draw < 0.3f;
	default: return Draw < 0.35f;
	}
}

/** A gun is seen from here to there (cm), by who has it before him (degrees off the way he faces), one look at a time. */
constexpr float GunSeen = 900.f;
constexpr float GunSide = 75.f;
constexpr float GunLook = 0.25f;
/** Does he see it at this look? Nearer, sooner. */
inline bool SeesGun(float Away, float Side, float Draw)
{
	return Away < GunSeen && std::fabs(Side) < GunSide && Draw < 0.75f - 0.55f * Away / GunSeen;
}

/** What counts more: a small thing does not take somebody from a great one. */
inline int WeightOf(EEvent Event)
{
	switch (Event)
	{
	case EEvent::Shot:
	case EEvent::Struck:
	case EEvent::Killing: return 3;
	case EEvent::RunOver:
	case EEvent::Fight:
	case EEvent::Theft: return 2;
	default: return 1;
	}
}

/** The blows of somebody who hits back. Seconds and centimetres. */
struct FBlows
{
	/** His fist goes out over Out and comes back over Back; then he waits this long at least, and this much more at most. */
	float Out = 0.2f;
	float Back = 0.35f;
	float RestLeast = 0.5f;
	float RestMore = 0.9f;
	/** He turns round and puts his fists up first. */
	float First = 0.8f;
	/** He begins a blow from this near, and it hits from this near. */
	float From = 120.f;
	float Reach = 145.f;
	/** And no further to the side of where he faces (degrees). */
	float Side = 50.f;
	/** He comes as near as this, once the other is further than From, along his walkway and across it only. */
	float Near = 95.f;
	/** Who comes nearer than this to him makes him step back: a fist needs its room. */
	float Room = 80.f;
	float Speed = 190.f;
	float Damage = 6.f;
	/** So many blows taken, and he has had enough. */
	int Enough = 4;
};

/** Does the fist of somebody seen at From and turned to Yaw (degrees) meet whoever stands at Other? */
inline bool Meets(const GTPWalk::FPoint& From, float Yaw, const GTPWalk::FPoint& Other, const FBlows& B, float* OutAway = nullptr, float* OutSide = nullptr)
{
	const float Away = GTPWalk::Distance(From, Other);
	const float Side = std::remainder(std::atan2(Other.Y - From.Y, Other.X - From.X) * 57.29578f - Yaw, 360.f);
	if (OutAway)
	{
		*OutAway = Away;
	}
	if (OutSide)
	{
		*OutSide = Side;
	}
	return Away <= B.Reach && std::fabs(Side) < B.Side;
}

/** What he does about it now, on his walker. */
struct FAct
{
	EDo Do = EDo::None;
	EEvent About = EEvent::Shot;
	/** Negative once he does it. */
	float After = -1.f;
	float For = 0.f;
	bool bThenRuns = false;
	/** Towards this place, or away from it; the place of the player as long as bAtPlayer. */
	GTPWalk::FPoint At;
	bool bAtPlayer = false;
	float RestLeft = 0.f;
	/** He hits back: since when his fist is on its way (negative: it is not), when the next one goes, which one. */
	float Blow = -1.f;
	float NextBlow = 0.f;
	bool bLeft = false;
	int Taken = 0;
	/** He goes after the other, at this speed over the ground (cm/s). */
	bool bComes = false;
	float Comes = 0.f;

	/** 0..1: how far his fist is out. */
	float FistOut(const FBlows& B = FBlows()) const
	{
		if (Do != EDo::Fight || Blow < 0.f)
		{
			return 0.f;
		}
		const float Part = std::max(0.f, Blow < B.Out ? Blow / B.Out : 1.f - (Blow - B.Out) / B.Back);
		return Part * Part * (3.f - 2.f * Part);
	}

	bool IsOn() const { return Do != EDo::None; }
	bool IsWaiting() const { return IsOn() && After >= 0.f; }
	/** He stands for it. */
	bool Stands() const { return IsOn() && After < 0.f && Do != EDo::Run && Do != EDo::Hurry; }
};

/** Does he take notice of Event? */
inline bool Heeds(const FAct& Act, const GTPWalk::FWalker& W, EEvent Event)
{
	if (W.Edge < 0 || W.Down > 0.f || (W.Pause > 0.f && W.PauseKind == GTPWalk::EPause::HandsUp))
	{
		return false;
	}
	const bool bBump = Event == EEvent::Bump || Event == EEvent::HardBump;
	if (W.FleeTimeLeft > 0.f || W.DodgeTimeLeft > 0.f)
	{
		return false;
	}
	if (Event == EEvent::Struck && Act.IsOn() && Act.About == EEvent::Struck)
	{
		return !Act.IsWaiting(); // hit once more
	}
	if (Act.IsOn())
	{
		// Bumped into again while he complains of it, a second shot: more of it.
		return WeightOf(Event) > WeightOf(Act.About) || (bBump && !Act.IsWaiting() && WeightOf(Act.About) == 1)
			|| (WeightOf(Event) == 3 && Act.Do == EDo::Look);
	}
	return Act.RestLeft <= 0.f || WeightOf(Event) > 1;
}

/** It happens At: he will do something about it, or not. */
inline bool Tell(FAct& Act, GTPWalk::FWalker& W, EEvent Event, ENature Nature, const GTPWalk::FPoint& At, float Away, bool bOnRoad, float Draw, float Other)
{
	if (W.FleeTimeLeft > 0.f && WeightOf(Event) == 3)
	{
		// He runs already: further.
		W.FleeTimeLeft = std::max(W.FleeTimeLeft, 9.f);
		W.Threat = At;
		return false;
	}
	if (!Heeds(Act, W, Event))
	{
		return false;
	}
	if (Event == EEvent::Struck)
	{
		// The blow stops him short: the step he was at would take him through whoever hits him.
		W.Pace = 0.f;
	}
	if (Event == EEvent::Struck && Act.Do == EDo::Fight)
	{
		// His own blow is lost, and the fight goes on; or he has had enough.
		const FBlows B;
		Act.Blow = Act.Blow >= 0.f && Act.Blow < B.Out ? B.Out + (1.f - Act.Blow / B.Out) * B.Back : Act.Blow;
		Act.NextBlow = std::max(Act.NextBlow, 0.4f);
		Act.For = std::max(Act.For, 6.f);
		if (++Act.Taken >= B.Enough)
		{
			Act.Do = EDo::Run;
			Act.After = 0.1f;
			Act.For = 7.f + 5.f * Draw;
		}
		return true;
	}
	FReaction R = ReactionTo(Event, Nature, Away, Draw, Other, Act.IsOn() && Act.About == Event);
	if (Event == EEvent::Struck && bOnRoad)
	{
		R.Do = EDo::Run;
		R.For = std::max(R.For, 5.f);
	}
	// Nobody stands and looks in the middle of the road.
	if (R.Do == EDo::None || (bOnRoad && R.Do != EDo::Run && R.Do != EDo::Hurry))
	{
		return false;
	}
	const float Kept = Act.RestLeft;
	Act = FAct();
	Act.Do = R.Do;
	Act.About = Event;
	Act.After = R.After;
	Act.For = R.For;
	Act.bThenRuns = R.bThenRuns;
	Act.At = At;
	Act.bAtPlayer = Event == EEvent::Bump || Event == EEvent::HardBump || Event == EEvent::Struck || Event == EEvent::Gun;
	Act.NextBlow = FBlows().First;
	Act.RestLeft = Kept;
	return true;
}

/** What Go has done this frame. */
enum class EWent : int
{
	Nothing = 0,
	Began = 1,
	RanOff = 2,
	Over = 3,
	Hits = 4 // his fist is where the other stands, or was
};

/** Who hits back comes at the other, no further than his walkway goes: he does not leave it, nor cross its kerb. */
inline void ComeAt(const GTPWalk::FGraph& G, FAct& Act, GTPWalk::FWalker& W, const GTPWalk::FPoint& Where, float Dt, const FBlows& B)
{
	Act.Comes = 0.f;
	const float Away = GTPWalk::Distance(Where, Act.At);
	Act.bComes = Away > (Act.bComes ? B.Near : B.From) && Act.Blow < 0.f;
	if (!Act.bComes || Dt <= 0.f)
	{
		return;
	}
	const GTPWalk::FEdge& E = G.Edges[W.Edge];
	GTPWalk::FPoint Before, Way, Now, Same;
	GTPWalk::Locate(G, W, Before, Way);
	const GTPWalk::FPoint Left = GTPWalk::LeftOf(E, W.bForward ? W.S : E.Length - W.S);
	const float Side = W.bForward ? 1.f : -1.f;
	const float X = (Act.At.X - Where.X) / Away;
	const float Y = (Act.At.Y - Where.Y) / Away;
	const float Step = std::min(B.Speed * Dt, Away - 0.9f * B.Near);
	const float Last = E.Length - G.KerbBefore(W.Edge, W.bForward) - 20.f;
	const float First = G.KerbBefore(W.Edge, !W.bForward) + 20.f;
	const float To = W.S + (X * Way.X + Y * Way.Y) * Step;
	// Where he stands beyond them already he may come back, not go further.
	W.S = std::max(std::min(W.S, First), std::min(std::max(W.S, Last), To));
	if (GTPWalk::EdgeFade(E, W.S) > 0.3f)
	{
		const float Half = std::max(E.Width * 0.5f, std::fabs(W.Lateral));
		W.Lateral = std::max(-Half, std::min(Half, W.Lateral + (X * Left.X + Y * Left.Y) * Side * Step));
		W.LateralTarget = W.Lateral;
	}
	GTPWalk::Locate(G, W, Now, Same);
	Act.Comes = GTPWalk::Distance(Before, Now) / Dt;
}

/** One frame of his blows. true: this one arrives now. */
inline bool StepBlows(FAct& Act, float Away, float Dt, const FBlows& B)
{
	if (Act.Blow >= 0.f)
	{
		const float Was = Act.Blow;
		Act.Blow += Dt;
		if (Act.Blow >= B.Out + B.Back)
		{
			Act.Blow = -1.f;
			// Never the same wait twice, without a draw: the place he fights at has no pattern.
			const float Mixed = 0.6180340f * static_cast<float>(Act.bLeft ? 1 : 2) + 0.013f * Away + 0.37f * Act.For;
			Act.NextBlow = B.RestLeast + B.RestMore * (Mixed - std::floor(Mixed));
		}
		return Was < B.Out && Act.Blow >= B.Out;
	}
	Act.NextBlow = std::max(0.f, Act.NextBlow - Dt);
	if (Act.NextBlow <= 0.f && Away <= B.From)
	{
		Act.Blow = 0.f;
		Act.bLeft = !Act.bLeft;
	}
	return false;
}

/** One frame of it on his walker. Player: where the player stands. */
inline EWent Go(const GTPWalk::FGraph& G, FAct& Act, GTPWalk::FWalker& W, const GTPWalk::FPoint& Where, const GTPWalk::FPoint& Player, float Dt, const GTPWalk::FSettings& S)
{
	if (!Act.IsOn())
	{
		Act.RestLeft = std::max(0.f, Act.RestLeft - Dt);
		return EWent::Nothing;
	}
	const auto Ends = [&Act]()
	{
		Act = FAct();
		Act.RestLeft = Rest;
	};
	const auto Runs = [&G, &W, &S, &Act](float Seconds)
	{
		GTPWalk::Flee(G, W, Act.At, S);
		W.FleeTimeLeft = W.FleeTimeLeft > 0.f ? Seconds : 0.f; // cornered, he stands
	};
	// Knocked down, held up, put elsewhere: that comes first.
	if (W.Edge < 0 || W.Down > 0.f || (W.Pause > 0.f && W.PauseKind == GTPWalk::EPause::HandsUp))
	{
		Ends();
		return EWent::Over;
	}
	if (Act.bAtPlayer)
	{
		Act.At = Player;
	}
	if (Act.IsWaiting())
	{
		Act.After -= Dt;
		if (Act.After >= 0.f)
		{
			return EWent::Nothing;
		}
		Act.After = -1.f;
		if (Act.Do == EDo::Run || Act.Do == EDo::Hurry)
		{
			const bool bFar = Act.Do == EDo::Run;
			Runs(Act.For);
			Ends();
			return bFar ? EWent::RanOff : EWent::Began;
		}
		GTPWalk::Freeze(W, Act.At, Act.For, GTPWalk::EPause::Gawk);
		return EWent::Began;
	}
	if (W.FleeTimeLeft > 0.f || W.DodgeTimeLeft > 0.f)
	{
		Ends(); // a car, the panic of the others
		return EWent::Over;
	}
	Act.For -= Dt;
	if (Act.bAtPlayer && GTPWalk::Distance(Where, Player) > 600.f)
	{
		Act.For = std::min(Act.For, 0.8f); // he is gone
	}
	if (Act.For <= 0.f)
	{
		const bool bRuns = Act.bThenRuns;
		if (bRuns)
		{
			Runs(10.f);
		}
		else
		{
			W.Pause = 0.f;
			W.PauseKind = GTPWalk::EPause::None;
		}
		Ends();
		return bRuns ? EWent::RanOff : EWent::Over;
	}
	// Still at it: the pause is his to end, and he turns with who he looks at.
	W.Pause = std::max(Act.For, 0.05f);
	W.PauseKind = GTPWalk::EPause::Gawk;
	W.Threat = Act.At;
	if (Act.Do == EDo::Fight)
	{
		const FBlows B;
		ComeAt(G, Act, W, Where, Dt, B);
		return StepBlows(Act, GTPWalk::Distance(Where, Act.At), Dt, B) ? EWent::Hits : EWent::Nothing;
	}
	return EWent::Nothing;
}
} // namespace GTPNature
