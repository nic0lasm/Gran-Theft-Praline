#pragma once

#include <algorithm>
#include <cmath>
#include <vector>

/**
 * Somebody on foot on the road in front of a car, or who will be there before the car has passed
 * (docs/gameplay/pedestrians-mass.md). Engine-free, tested by tools/pedestrians/person_ahead_test.cpp.
 * Units: metres, seconds.
 */
namespace GTPPersonAhead
{
struct FPerson
{
	float X = 0.f;
	float Y = 0.f;
	float VX = 0.f;
	float VY = 0.f;
	/** For the log: which one of the crowd, and what he does there (a text that lasts). */
	int Who = -1;
	const char* Does = "walks";
	/** He stands aside for a car (GTPWalk::StepOutOfWay) or is on his pavement: he counts only where the car itself would touch him. */
	bool bAside = false;
};

struct FSettings
{
	/** From the middle of the car to its front bumper, as the driver's sweep has it (GTPTraffic, ProbeAhead). */
	float Front = 2.3f;
	/** Half of the way the car needs, with a little room for the person. */
	float HalfWidth = 1.5f;
	/** The same for who is beside its way and stays there (FPerson::bAside): its body and a hand's breadth or two. */
	float HalfWidthAside = 1.15f;
	/** Looked at this far ahead, and further at speed: SecondsAhead of its way. */
	float Reach = 12.f;
	float SecondsAhead = 2.5f;
	/** Somebody beside the car's way who walks towards it counts when he is on it this long before the car at the latest. */
	float Margin = 0.9f;
	float Longest = 4.f;
};

/** Free distance in front of the bumper (m) to the nearest of them; negative: nobody. Nearest: an index in People. */
inline float Find(float CarX, float CarY, float Yaw, float Speed, const std::vector<FPerson>& People, const FSettings& S = FSettings(), int* OutNearest = nullptr)
{
	const float FX = std::cos(Yaw), FY = std::sin(Yaw);
	const float Going = std::max(Speed, 0.f);
	const float Far = S.Reach + Going * S.SecondsAhead;
	float Nearest = -1.f;
	for (const FPerson& P : People)
	{
		const float DX = P.X - CarX, DY = P.Y - CarY;
		const float Ahead = DX * FX + DY * FY - S.Front;
		if (Ahead < -0.3f || Ahead > Far)
		{
			continue;
		}
		const float Side = DY * FX - DX * FY;
		const float Out = std::fabs(Side) - (P.bAside ? S.HalfWidthAside : S.HalfWidth);
		if (Out > 0.f)
		{
			const float Across = P.VY * FX - P.VX * FY;
			const float Towards = Side > 0.f ? -Across : Across;
			if (Towards < 0.2f)
			{
				continue;
			}
			const float HeIsThere = Out / Towards;
			const float CarIsThere = Ahead / std::max(Going, 1.5f);
			if (HeIsThere > S.Longest || HeIsThere > CarIsThere + S.Margin)
			{
				continue;
			}
		}
		const float Free = std::max(Ahead - 0.3f, 0.f);
		if (Nearest < 0.f || Free < Nearest)
		{
			Nearest = Free;
			if (OutNearest)
			{
				*OutNearest = static_cast<int>(&P - People.data());
			}
		}
	}
	return Nearest;
}

/**
 * A driver does not wait for ever for people who cross one after another before him: after ComesAfter seconds of standing
 * he comes on at a walk and stops nearer to them, and the crowd lets him through (GTPWalk::FCarBox::bComes). The last
 * resort after GoesAfter: he goes on at a slow walk whoever of the crowd is still there.
 */
struct FWaitRules
{
	/** 0: he waits for as long as somebody is there, as until 26 December. */
	float ComesAfter = 3.f;
	float GoesAfter = 15.f;
	/** What he waits for his turn at a junction counts too, and GoesAfter from when he comes on. false: as in 240cc200, only what people alone made him wait. */
	bool bAllWaits = true;
	/** His turn lasts until he has driven this far (m): over the junction, not to the next one who steps before him. */
	float TurnMetres = 25.f;
	/** Kept to them (m) as he drives, and as he comes on. */
	float Keeps = 4.f;
	float KeepsComing = 1.2f;
	/** And his speed then (m/s). */
	float ComesSpeed = 2.5f;
	float GoesSpeed = 0.7f;
	/** Before 27 December: his turn did not count, he crept on, and began again from nothing for each one who came. */
	void AsBefore()
	{
		bAllWaits = false;
		ComesAfter = 5.f;
		ComesSpeed = 1.2f;
		LongestComing = 0.5f;
	}
	/** Nobody within this many metres for so long: he drives as before. */
	float Near = 6.f;
	float ClearSeconds = 1.5f;
	/** As he comes on, who arrives stops short of his way: he counts only this long before he is on it (FSettings::Longest). */
	float LongestComing = 0.8f;
};

/** What else stops him, besides people (Wait). */
struct FOther
{
	/** Metres; negative: nothing. */
	float Stop = -1.f;
	/** It is a red light: people have the green man, his patience does not run. */
	bool bLight = false;
	/** It is a junction another car is in: he waits for his turn, and for people when it comes. */
	bool bTurn = false;
};

struct FWait
{
	float Waited = 0.f;
	/** Of it, since he comes on. */
	float Tried = 0.f;
	/** Driven since he had waited long enough (m). */
	float Gone = 0.f;
	float Clear = 0.f;
	/** The last one he waited for, and how many different ones it has been. */
	int Who = -1;
	int People = 0;
	const char* Does = "";
	/** For the log: how far he was from the middle of the car's way (m). */
	float Side = 0.f;
	/** Something else stops him too (a red light, a junction in use, a car): his patience waits with him, it does not start again. */
	bool bHeld = false;
	/** Somebody has been before him: he drives at a walk, once he comes on. Not for who only waited for his turn. */
	bool bAmong = false;

	/** He has waited long enough, whatever else stops him now. */
	bool Ready(const FWaitRules& R) const { return R.ComesAfter > 0.f && Waited >= R.ComesAfter; }
	bool Comes(const FWaitRules& R) const { return Ready(R) && !bHeld; }
	bool Goes(const FWaitRules& R) const { return Comes(R) && (R.bAllWaits ? Tried >= R.GoesAfter - R.ComesAfter : Waited >= R.GoesAfter); }
};

/**
 * One tick: Free and Him as Find has them (Him null: nobody). The distance the driver has to stop within, for Keeps;
 * negative: none. OtherStop: what else stops him (a red light, a junction in use, a car), metres, negative for nothing:
 * people cross in peace before a car that would not go anyway. What he has waited is kept meanwhile: at a junction taken
 * by turns he forgot it each time another car had it, and stood 219 s without ever coming on (quai Jean Moulin, 26 December).
 * Kept was not enough: people before him gave his turn away, a car in his way or another's turn stopped the count, and it
 * stood at 0 s after 170 (27 December). It runs now for all he waits, but at a red light, and his turn finds him ready.
 */
inline float Wait(FWait& W, float Dt, float Speed, float Free, const FPerson* Him, const FWaitRules& R = FWaitRules(), const FOther& Other = FOther())
{
	const bool bStands = std::fabs(Speed) < 0.3f;
	const bool bSomebody = Free >= 0.f && Free <= R.Near;
	W.bHeld = Other.Stop >= 0.f && Other.Stop < std::max(Free, 0.f) + R.Near;
	if (R.bAllWaits && bStands && !(W.bHeld && Other.bLight) && (bSomebody || (W.bHeld && Other.bTurn)))
	{
		W.Tried += W.Comes(R) ? Dt : 0.f;
		W.Waited += Dt;
	}
	W.Gone += W.Ready(R) ? std::fabs(Speed) * Dt : 0.f;
	if (!bSomebody)
	{
		// Who drives on in a queue has got through as well.
		W.Clear += W.bHeld && (bStands || !R.bAllWaits) ? 0.f : Dt;
		if (W.Clear >= R.ClearSeconds)
		{
			W.bAmong = false;
			if (!R.bAllWaits || !W.Ready(R) || W.Gone >= R.TurnMetres)
			{
				W = FWait();
			}
		}
		return W.Goes(R) ? -1.f : Free;
	}
	W.Clear = 0.f;
	W.bAmong = true;
	if (!R.bAllWaits && bStands && !W.bHeld)
	{
		W.Waited += Dt;
	}
	if (Him && (W.People == 0 || Him->Who != W.Who))
	{
		W.Who = Him->Who;
		++W.People;
	}
	W.Does = Him ? Him->Does : W.Does;
	return W.Goes(R) ? -1.f : Free + (W.Comes(R) ? R.Keeps - R.KeepsComing : 0.f);
}

/** What he looks at meanwhile, for Find. */
inline FSettings LooksAt(const FWait& W, const FWaitRules& R = FWaitRules())
{
	FSettings S;
	S.Longest = W.Comes(R) ? std::min(S.Longest, R.LongestComing) : S.Longest;
	return S;
}

/** The most he drives at meanwhile (m/s), of what he would. */
inline float SpeedThen(const FWait& W, float Speed, const FWaitRules& R = FWaitRules())
{
	return W.Goes(R) ? std::min(Speed, R.GoesSpeed) : (W.Comes(R) && W.bAmong ? std::min(Speed, R.ComesSpeed) : Speed);
}
}
