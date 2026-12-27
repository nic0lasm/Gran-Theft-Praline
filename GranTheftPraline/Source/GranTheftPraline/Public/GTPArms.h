#pragma once

#include <algorithm>
#include <cmath>

/**
 * What a passer-by does with his arms and his head on top of the loop he plays (docs/gameplay/pedestrians-mass.md): he
 * reads his phone, calls, keeps a hand in a pocket, talks with his hands, carries a bag. No animation of these exists
 * in the project, and none is needed: a gesture is a place for the wrist and a way for the hand and the elbow to point,
 * and the arm is bent to reach it. It works standing and walking alike. Engine-free, tested by
 * tools/pedestrians/arms_test.cpp. Centimetres, seconds, degrees.
 */
namespace GTPArms
{
/** In the body's own directions: Ahead of the chest, to his Right, Up. */
struct FVec
{
	float A = 0.f;
	float R = 0.f;
	float U = 0.f;
};

inline FVec operator+(const FVec& X, const FVec& Y) { return {X.A + Y.A, X.R + Y.R, X.U + Y.U}; }
inline FVec operator-(const FVec& X, const FVec& Y) { return {X.A - Y.A, X.R - Y.R, X.U - Y.U}; }
inline FVec operator*(const FVec& X, float K) { return {X.A * K, X.R * K, X.U * K}; }
inline float Dot(const FVec& X, const FVec& Y) { return X.A * Y.A + X.R * Y.R + X.U * Y.U; }
inline float Length(const FVec& X) { return std::sqrt(Dot(X, X)); }
inline FVec Unit(const FVec& X, const FVec& Otherwise = {0.f, 0.f, -1.f})
{
	const float Long = Length(X);
	return Long > 1.e-4f ? X * (1.f / Long) : Otherwise;
}

enum class EGesture : int
{
	None = 0,
	ReadPhone = 1,
	Call = 2,
	Pocket = 3,
	Pockets = 4,
	Talk = 5,
	Film = 6,    // holds his phone up before him
	Protest = 7, // both hands out: what are you doing?
	Easy = 8,    // both hands before him, palms out: calm down
	Fists = 9,   // fists up before his face, and one goes out (Blow)
	HandsUp = 10, // held at gunpoint: elbows at the height of the shoulders, hands open beside the head
	Crossed = 11, // the arms crossed: one hand on the other arm, the other hand under it
	Clasped = 12, // one hand holds the other, low before him
	Behind = 13,  // the same behind his back
	Strap = 14    // the right hand on the strap of his backpack
};

/** Where a wrist is counted from. */
enum class EFrom : int
{
	Shoulder = 0, // of the same arm
	Head = 1, // along with the hand, all of it turns as the head does
	Hips = 2
};

struct FArm
{
	/** Not used: the arm goes on with the loop. */
	bool bUsed = false;
	EFrom From = EFrom::Shoulder;
	FVec Wrist;
	/** Which way the elbow points, the fingers point and the palm looks. */
	FVec Elbow{-0.4f, 0.3f, -1.f};
	FVec Fingers{0.f, 0.f, -1.f};
	FVec Palm{0.f, -1.f, 0.f};
	/** How far the fingers close on something: 0 as the loop has them, 1 round a handle. */
	float Curl = 0.f;
};

struct FPose
{
	/** 0 the left arm, 1 the right one. */
	FArm Arms[2];
	/** The head bent forward and to his right on top of the loop. */
	float HeadDown = 0.f;
	float HeadAside = 0.f;
};

/** The same for the other arm: right and left change places. */
inline FArm Mirror(FArm Arm)
{
	Arm.Wrist.R = -Arm.Wrist.R;
	Arm.Elbow.R = -Arm.Elbow.R;
	Arm.Fingers.R = -Arm.Fingers.R;
	Arm.Palm.R = -Arm.Palm.R;
	return Arm;
}

/**
 * A bag hangs from the left hand, whatever the right one does. The arm is held a little away from him: along his side,
 * the bag went through his leg (tools/pedestrians/carry_test.cpp has the width of the hips).
 */
inline FArm BagArm()
{
	FArm Arm;
	Arm.bUsed = true;
	Arm.Wrist = {1.f, -14.f, -48.5f};
	Arm.Elbow = {-1.f, -0.4f, 0.f};
	Arm.Fingers = {0.05f, -0.03f, -1.f};
	Arm.Palm = {0.f, 1.f, 0.f};
	Arm.Curl = 1.f;
	return Arm;
}

/** Who sits has his hands on his thighs; Forearms: how far he leans on them, his hands together before his knees. */
inline FArm LapArm(int Side, float Own, float Forearms = 0.f)
{
	FArm Arm;
	Arm.bUsed = true;
	Arm.From = EFrom::Hips;
	Arm.Wrist = {23.f + 5.f * Own, 11.f + 3.f * Own, 12.f};
	Arm.Elbow = {-0.7f, 0.6f, -0.5f};
	Arm.Fingers = {0.92f, -0.3f, -0.2f};
	Arm.Palm = {-0.2f, 0.f, -1.f};
	if (Forearms > 0.f)
	{
		const auto Mix = [Forearms](const FVec& In, const FVec& There) { return In * (1.f - Forearms) + There * Forearms; };
		// One hand a little over the other.
		Arm.Wrist = Mix(Arm.Wrist, {49.f - 2.f * Own, 5.f, Side == 0 ? 13.f : 15.f});
		Arm.Elbow = Mix(Arm.Elbow, {-0.2f, 0.5f, -1.f});
		Arm.Fingers = Mix(Arm.Fingers, {0.75f, -0.55f, -0.35f});
		Arm.Palm = Mix(Arm.Palm, {-0.3f, -0.6f, -0.75f});
	}
	return Side == 0 ? Mirror(Arm) : Arm;
}

/** The ways to stand of who waits: he takes them up and leaves them without haste. */
inline bool IsRest(EGesture Gesture) { return Gesture == EGesture::Crossed || Gesture == EGesture::Clasped || Gesture == EGesture::Behind; }

/**
 * A gesture at a time. Own: a number between 0 and 1 that is the person's, so that no two do it in step or quite alike.
 * bSpeaks: of those who talk, the one who has the word; the others listen and nod. Blow: how far a fist is out, from 0 to 1
 * for the right one and to -1 for the left one.
 */
inline FPose PoseOf(EGesture Gesture, float Time, float Own, bool bSpeaks = false, float Blow = 0.f)
{
	FPose Pose;
	const float T = Time + 37.f * Own;
	FArm Right;
	switch (Gesture)
	{
	case EGesture::ReadPhone:
		Right.bUsed = true;
		Right.Wrist = {25.f + 4.f * Own, -9.f, -17.f + 5.f * Own + 0.5f * std::sin(1.1f * T)};
		Right.Elbow = {-0.25f, 0.35f, -1.f};
		Right.Fingers = {0.72f, -0.38f, 0.58f};
		Right.Palm = {-0.62f, -0.05f, 0.78f};
		Pose.HeadDown = 24.f + 6.f * Own + 2.f * std::sin(0.23f * T);
		break;
	case EGesture::Call:
		Right.bUsed = true;
		Right.From = EFrom::Head;
		// Before the corner of the jaw, the hand back along the cheek to the ear (it is 5 cm over the bone of the head, 1
		// before it): with the wrist under the ear the elbow stood out at the height of the shoulder.
		Right.Wrist = {8.7f, 13.5f, -11.3f + 0.4f * std::sin(0.9f * T)};
		Right.Elbow = {0.68f, 0.28f, -1.f};
		Right.Fingers = {-0.56f, -0.12f, 0.82f};
		Right.Palm = {0.05f, -0.86f, -0.51f};
		Pose.HeadAside = 6.f;
		Pose.HeadDown = 4.f + 4.f * std::sin(0.37f * T);
		break;
	case EGesture::Pocket:
	case EGesture::Pockets:
		Right.bUsed = true;
		Right.From = EFrom::Hips;
		// The elbow goes back, hardly out: further out he looked as if he had his hands on his hips.
		Right.Wrist = {3.f, 19.f, 0.f};
		Right.Elbow = {-1.f, 0.3f, -0.3f};
		Right.Fingers = {0.35f, -0.1f, -0.93f};
		Right.Palm = {0.f, -1.f, 0.f};
		break;
	case EGesture::Strap:
		// Before the shoulder, where the strap comes down over the chest.
		Right.bUsed = true;
		Right.Wrist = {13.f, 0.5f, -21.f + 4.f * Own + 0.3f * std::sin(1.5f * T)};
		Right.Elbow = {-0.35f, 0.7f, -1.f};
		Right.Fingers = {0.35f, -0.55f, 0.75f};
		Right.Palm = {-0.85f, -0.5f, 0.f};
		Right.Curl = 0.7f;
		break;
	case EGesture::Crossed:
	case EGesture::Clasped:
	case EGesture::Behind:
	{
		// The arm over the other one, then the other; which is which is his own. Hardly moving: he breathes.
		const float Breath = 0.3f * std::sin(1.5f * T);
		FArm Over, Below;
		Over.bUsed = Below.bUsed = true;
		if (Gesture == EGesture::Crossed)
		{
			Over.Wrist = {22.f + Breath, -28.3f, -17.9f + Breath};
			Over.Elbow = {0.55f, 0.45f, -0.7f};
			Over.Fingers = {-0.37f, -0.92f, 0.15f};
			Over.Palm = {-0.93f, 0.36f, -0.1f};
			Below.Wrist = {14.9f + Breath, -21.7f, -29.7f + Breath};
			Below.Elbow = {0.45f, 0.69f, -0.57f};
			Below.Fingers = {-0.33f, -0.92f, 0.21f};
			Below.Palm = {-0.93f, 0.35f, 0.07f};
			Pose.HeadDown = 2.f;
		}
		else if (Gesture == EGesture::Clasped)
		{
			Over.From = Below.From = EFrom::Hips;
			Over.Wrist = {21.f, 6.f, 3.f + Breath};
			Below.Wrist = {16.5f, 6.f, 1.f + Breath};
			Over.Elbow = Below.Elbow = {-0.7f, 0.7f, 0.f};
			Over.Fingers = Below.Fingers = {0.1f, -0.65f, -0.75f};
			Over.Palm = Below.Palm = {-0.95f, -0.3f, 0.1f};
			Pose.HeadDown = 3.f;
		}
		else
		{
			Over.From = Below.From = EFrom::Hips;
			Over.Wrist = {-19.f, 7.f, 4.f + Breath};
			Below.Wrist = {-15.f, 7.f, 2.f + Breath};
			Over.Elbow = Below.Elbow = {-0.5f, 1.f, 0.f};
			Over.Fingers = Below.Fingers = {-0.1f, -0.7f, -0.7f};
			Over.Palm = Below.Palm = {-0.95f, 0.2f, -0.1f};
			Pose.HeadDown = -1.f;
		}
		const bool bLeftOver = Own < 0.4f;
		Pose.Arms[1] = bLeftOver ? Below : Over;
		Pose.Arms[0] = Mirror(bLeftOver ? Over : Below);
		return Pose;
	}
	case EGesture::Film:
		Right.bUsed = true;
		Right.Wrist = {33.f + 2.f * Own, -9.f, 9.f + 4.f * Own + 0.8f * std::sin(0.8f * T)};
		Right.Elbow = {-0.1f, 0.45f, -1.f};
		Right.Fingers = {0.5f, -0.1f, 0.85f};
		Right.Palm = {-0.85f, -0.1f, 0.5f};
		break;
	case EGesture::Protest:
	{
		// Three beats and a stop, one hand further than the other.
		const float Beat = std::max(0.f, std::sin(1.3f * T)) * std::sin(8.5f * T);
		for (int Side = 0; Side < 2; ++Side)
		{
			const float Part = (Side == (Own < 0.35f ? 0 : 1)) ? 1.f : 0.6f;
			FArm Arm;
			Arm.bUsed = true;
			Arm.Wrist = {29.f + 5.f * Part * Beat, 13.f + 4.f * Part, -25.f + 6.f * Part + 5.f * Part * Beat};
			Arm.Elbow = {-0.35f, 0.4f, -1.f};
			Arm.Fingers = {0.85f, 0.4f, 0.3f};
			Arm.Palm = {-0.25f, -0.15f, 0.95f};
			Pose.Arms[Side] = Side == 0 ? Mirror(Arm) : Arm;
		}
		Pose.HeadDown = -3.f + 3.f * Beat;
		Pose.HeadAside = 4.f * std::sin(1.9f * T);
		return Pose;
	}
	case EGesture::Easy:
		for (int Side = 0; Side < 2; ++Side)
		{
			FArm Arm;
			Arm.bUsed = true;
			Arm.Wrist = {31.f + 1.5f * std::sin(2.1f * T + static_cast<float>(Side)), 4.f, -17.f + 3.f * std::sin(3.3f * T)};
			Arm.Elbow = {-0.3f, 0.6f, -1.f};
			Arm.Fingers = {0.45f, 0.05f, 0.9f};
			Arm.Palm = {0.9f, -0.05f, -0.45f};
			Pose.Arms[Side] = Side == 0 ? Mirror(Arm) : Arm;
		}
		Pose.HeadDown = 3.f;
		return Pose;
	case EGesture::HandsUp:
		// Elbows out and before him, hardly over the shoulders: the clothes are made for arms that hang, and with an upper
		// arm raised straight up the sleeve went through the side of the sweater (black teeth at the armpit).
		for (int Side = 0; Side < 2; ++Side)
		{
			const float Shake = 0.35f * std::sin(17.f * T + 2.f * static_cast<float>(Side)) + 0.8f * std::sin(1.7f * T + static_cast<float>(Side));
			// Nobody holds both at the same height.
			const float Lift = 3.f * Own + (Side == (Own < 0.5f ? 0 : 1) ? 1.5f : 0.f);
			FArm Arm;
			Arm.bUsed = true;
			Arm.Wrist = {16.f + 2.f * Own + 0.4f * Shake, 17.f + 0.5f * Shake, 26.f + Lift + 0.5f * Shake};
			Arm.Elbow = {0.62f, 0.95f, -0.85f};
			Arm.Fingers = {0.12f, 0.08f, 1.f};
			Arm.Palm = {1.f, -0.12f, -0.1f};
			Pose.Arms[Side] = Side == 0 ? Mirror(Arm) : Arm;
		}
		Pose.HeadDown = 5.f;
		return Pose;
	case EGesture::Fists:
		for (int Side = 0; Side < 2; ++Side)
		{
			const float Out = std::min(1.f, std::max(0.f, Side == 0 ? -Blow : Blow));
			const auto Mix = [Out](const FVec& In, const FVec& There) { return In * (1.f - Out) + There * Out; };
			const float Sway = std::sin(4.1f * T + static_cast<float>(Side));
			FArm Arm;
			Arm.bUsed = true;
			// One fist a little before the other; out, it goes to the middle, at the height of the shoulder.
			Arm.Wrist = Mix({21.f + (Side == 0 ? 5.f : 0.f) + Sway, -5.f, -1.f + 1.2f * Sway}, {47.f, -13.f, 3.f});
			Arm.Elbow = Mix({-0.1f, 0.35f, -1.f}, {-0.1f, 0.6f, -0.8f});
			Arm.Fingers = Mix({0.35f, -0.25f, 0.9f}, {1.f, -0.3f, 0.05f});
			Arm.Palm = Mix({-0.6f, -0.75f, 0.05f}, {0.05f, -0.2f, -1.f});
			Pose.Arms[Side] = Side == 0 ? Mirror(Arm) : Arm;
		}
		Pose.HeadDown = 7.f;
		return Pose;
	case EGesture::Talk:
	{
		// A phrase, then the hands come down for a moment: they do not wave all the time.
		const float Phrase = std::sin(0.9f * T) + 0.6f * std::sin(2.3f * T + 1.f);
		const float Lift = bSpeaks ? std::min(1.f, std::max(0.f, 0.55f + 0.6f * Phrase)) : 0.f;
		for (int Side = 0; Side < 2; ++Side)
		{
			const float Off = Side == 0 ? 1.7f : 0.f;
			FArm Arm;
			// One hand does more than the other, and which one is his own.
			const float Part = (Side == (Own < 0.35f ? 0 : 1)) ? 1.f : 0.45f;
			const float Up = Lift * Part;
			Arm.bUsed = true;
			Arm.Wrist = {17.f + 10.f * Up + 3.f * std::sin(3.1f * T + Off), -5.f + 5.f * std::sin(2.2f * T + 2.f * Off), -40.f + 17.f * Up + 3.f * std::sin(4.3f * T + Off)};
			Arm.Elbow = {-0.35f, 0.4f, -1.f};
			Arm.Fingers = {0.9f, -0.35f, 0.05f + 0.35f * Up};
			Arm.Palm = {0.05f, -0.75f, 0.65f};
			Pose.Arms[Side] = Side == 0 ? Mirror(Arm) : Arm;
		}
		Pose.HeadDown = bSpeaks ? 3.f * std::sin(2.6f * T) : 5.f * std::max(0.f, std::sin(0.7f * T)) * std::sin(7.f * T);
		if (!bSpeaks)
		{
			// Who listens has a hand in his pocket, or lets his arms be.
			FPose Listens = Own > 0.4f ? PoseOf(EGesture::Pocket, Time, Own) : FPose();
			Listens.HeadDown = Pose.HeadDown;
			return Listens;
		}
		return Pose;
	}
	default:
		return Pose;
	}
	Pose.Arms[1] = Right;
	if (Gesture == EGesture::Pockets)
	{
		Pose.Arms[0] = Mirror(Right);
	}
	return Pose;
}

/** A thing in the right hand: Along the fingers, Aside to the thumb, Out of the palm; turned to the thumb by Turn degrees. */
struct FHeld
{
	float Along = 0.f;
	float Aside = 0.f;
	float Out = 0.f;
	float Turn = 0.f;
};

/** The phone lies in the hand; at the ear, it stands out before the fingers and goes down to the mouth. */
inline FHeld PhoneIn(bool bAtEar)
{
	return bAtEar ? FHeld{11.9f, -4.5f, 2.2f, 17.f} : FHeld{9.5f, 0.f, 2.4f, 0.f};
}

/** The head does not turn further than this towards the phone at that ear (degrees, to his right). */
constexpr float MostTurnedAtPhone = 20.f;

/** The elbow and the wrist of an arm that reaches for a place. */
struct FBent
{
	FVec Elbow;
	FVec Wrist;
};

/**
 * Bends an arm: from Shoulder with an upper arm and a forearm this long, the wrist goes to To, or as near as the arm
 * goes, and the elbow points towards Hint. The lengths are kept.
 */
inline FBent Reach(const FVec& Shoulder, const FVec& To, float Upper, float Fore, const FVec& Hint)
{
	const FVec Line = To - Shoulder;
	const FVec Way = Unit(Line);
	// Never quite straight: an elbow that locks snaps from one side to the other.
	const float Most = (Upper + Fore) * 0.985f;
	const float Least = std::fabs(Upper - Fore) + 2.f;
	const float Far = std::min(std::max(Length(Line), Least), Most);
	const float Along = (Upper * Upper + Far * Far - Fore * Fore) / (2.f * Far);
	const float Off = std::sqrt(std::max(0.f, Upper * Upper - Along * Along));
	FVec Side = Hint - Way * Dot(Hint, Way);
	if (Length(Side) < 1.e-3f)
	{
		const FVec Any = std::fabs(Way.A) < 0.9f ? FVec{1.f, 0.f, 0.f} : FVec{0.f, 1.f, 0.f};
		Side = Any - Way * Dot(Any, Way);
	}
	return {Shoulder + Way * Along + Unit(Side) * Off, Shoulder + Way * Far};
}

/** How much a gesture counts, coming and going over Seconds. */
inline float Fade(float Now, bool bWanted, float Dt, float Seconds = 0.45f)
{
	const float Most = Dt / Seconds;
	return bWanted ? std::min(1.f, Now + Most) : std::max(0.f, Now - Most);
}

/** The same without a corner at either end. */
inline float Smooth(float Part) { return Part * Part * (3.f - 2.f * Part); }

/** What is shown of the gestures asked for: one goes before the next comes, and nothing jumps. */
class FGestures
{
public:
	void Ask(EGesture Gesture, bool bSpeaks, bool bBag, float Own, bool bSits = false, float InBlow = 0.f)
	{
		Blow = InBlow;
		bAskedLap = bSits;
		Asked = Gesture;
		bAskedSpeaks = bSpeaks && Gesture == EGesture::Talk;
		bAskedBag = bBag;
		Person = Own;
		if (bFresh)
		{
			// The body has just been given to somebody who does this already.
			Now = Asked;
			bNowSpeaks = bAskedSpeaks;
			Part = Now != EGesture::None ? 1.f : 0.f;
			BagPart = bBag ? 1.f : 0.f;
			for (int Side = 0; Side < 2; ++Side)
			{
				LapPart[Side] = bSits && !UsesArm(Side) ? 1.f : 0.f;
			}
			bFresh = false;
		}
	}

	void Advance(float Dt)
	{
		const bool bSame = Now == Asked && bNowSpeaks == bAskedSpeaks;
		Part = Fade(Part, bSame && Now != EGesture::None, Dt, IsRest(Now) ? 0.9f : 0.45f);
		// The hands leave the knees before they do anything else.
		if (!bSame && Part <= 0.f && LapPart[0] <= 0.f && LapPart[1] <= 0.f)
		{
			Now = Asked;
			bNowSpeaks = bAskedSpeaks;
		}
		BagPart = Fade(BagPart, bAskedBag, Dt);
		for (int Side = 0; Side < 2; ++Side)
		{
			LapPart[Side] = Fade(LapPart[Side], bAskedLap && bSame && !UsesArm(Side), Dt, 0.7f);
		}
		Time += Dt;
	}

	/** How far he leans on his thighs when he sits (LapArm). */
	void SetForearms(float Now01) { Forearms = Now01; }

	/** The pose, and how much each arm and the head have of it. */
	FPose Get(float (&OutArms)[2], float& OutHead) const
	{
		FPose Pose = PoseOf(Now, Time, Person, bNowSpeaks, Blow);
		OutHead = Smooth(Part);
		OutArms[0] = Pose.Arms[0].bUsed ? OutHead : 0.f;
		OutArms[1] = Pose.Arms[1].bUsed ? OutHead : 0.f;
		for (int Side = 0; Side < 2; ++Side)
		{
			if (LapPart[Side] > 0.f && !Pose.Arms[Side].bUsed)
			{
				Pose.Arms[Side] = LapArm(Side, Person, Forearms);
				OutArms[Side] = Smooth(LapPart[Side]);
			}
		}
		if (BagPart > 0.f)
		{
			Pose.Arms[0] = BagArm();
			OutArms[0] = Smooth(BagPart);
		}
		return Pose;
	}

	bool HoldsPhone() const { return (Now == EGesture::ReadPhone || Now == EGesture::Call || Now == EGesture::Film) && Part > 0.4f; }
	bool HoldsAtEar() const { return Now == EGesture::Call; }
	bool IsAnything() const { return Part > 0.f || BagPart > 0.f || LapPart[0] > 0.f || LapPart[1] > 0.f; }
	void Forget() { *this = FGestures(); }

private:
	/** Is this arm busy with the gesture that is shown? */
	bool UsesArm(int Side) const { return PoseOf(Now, Time, Person, bNowSpeaks).Arms[Side].bUsed; }

	EGesture Asked = EGesture::None;
	EGesture Now = EGesture::None;
	bool bAskedSpeaks = false;
	bool bNowSpeaks = false;
	bool bAskedBag = false;
	bool bFresh = true;
	float Part = 0.f;
	float BagPart = 0.f;
	bool bAskedLap = false;
	float LapPart[2] = {0.f, 0.f};
	float Person = 0.f;
	float Time = 0.f;
	float Blow = 0.f;
	float Forearms = 0.f;
};
} // namespace GTPArms
