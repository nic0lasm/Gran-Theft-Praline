// The gestures of a passer-by (GTPArms.h): the arm keeps its lengths, the hand goes where the gesture has it, nothing
// jumps from one frame to the next, and no hand goes through the body.
// g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/pedestrians/arms_test.cpp

#include "GTPArms.h"

#include <cstdio>
#include <initializer_list>

using namespace GTPArms;

static int Failures = 0;

static void Check(bool bOk, const char* What, double Value)
{
	std::printf("%s %s (%.3f)\n", bOk ? "ok  " : "FAIL", What, Value);
	Failures += bOk ? 0 : 1;
}

int main()
{
	constexpr float Upper = 27.f, Fore = 25.f;
	const FVec Head{3.f, 0.f, 160.f}, Hips{0.f, 0.f, 95.f};
	float Bend = 0.f, LengthOff = 0.f, Missed = 0.f, Jump = 0.f, InBody = 0.f, Backwards = 0.f;
	int Same = 0;
	for (const EGesture Gesture : {EGesture::ReadPhone, EGesture::Call, EGesture::Pocket, EGesture::Pockets, EGesture::Talk, EGesture::Film, EGesture::Protest, EGesture::Easy, EGesture::Fists, EGesture::HandsUp, EGesture::Crossed, EGesture::Clasped, EGesture::Behind, EGesture::Strap, EGesture::Speak, EGesture::SpeakWalking, EGesture::Hurt, EGesture::Balance, EGesture::None})
	{
		for (const bool bSpeaks : {false, true})
		{
			for (float Own = 0.f; Own < 1.f; Own += 0.13f)
			{
				FVec Was[2];
				for (int Frame = 0; Frame < 1200; ++Frame)
				{
					FPose Pose = PoseOf(Gesture, static_cast<float>(Frame) / 60.f, Own, bSpeaks);
					if (Gesture == EGesture::None)
					{
						Pose.Arms[0] = BagArm();
					}
					for (int Side = 0; Side < 2; ++Side)
					{
						const FArm& Arm = Pose.Arms[Side];
						if (!Arm.bUsed)
						{
							continue;
						}
						const FVec Shoulder{0.f, Side == 0 ? -17.f : 17.f, 142.f};
						const FVec From = Arm.From == EFrom::Head ? Head : Arm.From == EFrom::Hips ? Hips : Shoulder;
						const FBent Bent = Reach(Shoulder, From + Arm.Wrist, Upper, Fore, Arm.Elbow);
						LengthOff = std::max(LengthOff, std::fabs(Length(Bent.Elbow - Shoulder) - Upper));
						LengthOff = std::max(LengthOff, std::fabs(Length(Bent.Wrist - Bent.Elbow) - Fore));
						Missed = std::max(Missed, Length(Bent.Wrist - (From + Arm.Wrist)));
						Jump = Frame > 0 ? std::max(Jump, Length(Bent.Wrist - Was[Side])) : Jump;
						const float Straight = Dot(Unit(Bent.Wrist - Bent.Elbow), Unit(Arm.Fingers));
						Bend = std::max(Bend, std::acos(std::min(1.f, std::max(-1.f, Straight))) * 57.3f);
						// The chest: 11 cm to the front, 15 to each side, from the hips to the shoulders.
						const bool bChest = Bent.Wrist.A < 11.f && std::fabs(Bent.Wrist.R) < 15.f && Bent.Wrist.U > 100.f && Bent.Wrist.U < 145.f;
						InBody += bChest ? 1.f : 0.f;
						// An elbow bent the wrong way is before the line from the shoulder to the wrist, above it.
						Backwards += Gesture != EGesture::HandsUp && Bent.Elbow.U > Shoulder.U ? 1.f : 0.f;
						Was[Side] = Bent.Wrist;
					}
				}
			}
		}
	}
	Check(LengthOff < 0.01f, "the arm keeps its lengths (cm off)", LengthOff);
	Check(Missed < 4.f, "the hand is where the gesture has it (cm off at most)", Missed);
	Check(Jump < 2.5f, "no hand jumps: the most in a frame (cm)", Jump);
	Check(Bend < 65.f, "no wrist bent further than one goes (degrees)", Bend);
	Check(InBody == 0.f, "no wrist in the chest (frames)", InBody);
	Check(Backwards == 0.f, "no elbow over its shoulder (frames)", Backwards);

	// Held at gunpoint: both hands higher than the head for whoever looks (-GTARun reads it), the upper arms never up along
	// the neck, nor so low that he looks as if he shrugged, and the forearms upright.
	{
		float Lowest = 1.e9f, Highest = 0.f, Lean = 0.f, Before = 1.e9f, Apart = 1.e9f, Shake = 0.f;
		for (float Own = 0.f; Own < 1.f; Own += 0.07f)
		{
			FVec Last;
			for (int Frame = 0; Frame < 600; ++Frame)
			{
				const FPose Pose = PoseOf(EGesture::HandsUp, static_cast<float>(Frame) / 60.f, Own);
				for (int Side = 0; Side < 2; ++Side)
				{
					const FVec Shoulder{0.f, Side == 0 ? -17.f : 17.f, 142.f};
					const FBent Bent = Reach(Shoulder, Shoulder + Pose.Arms[Side].Wrist, Upper, Fore, Pose.Arms[Side].Elbow);
					const float Over = std::asin(Unit(Bent.Elbow - Shoulder).U) * 57.3f;
					Lowest = std::min(Lowest, Over);
					Highest = std::max(Highest, Over);
					Lean = std::max(Lean, std::acos(Unit(Bent.Wrist - Bent.Elbow).U) * 57.3f);
					Before = std::min(Before, Bent.Wrist.U - Head.U);
					Apart = std::min(Apart, std::fabs(Bent.Wrist.R));
					Shake = Side == 1 && Frame > 0 ? std::max(Shake, Length(Bent.Wrist - Last) * 60.f) : Shake;
					Last = Side == 1 ? Bent.Wrist : Last;
				}
			}
		}
		Check(Lowest > -15.f && Highest < 25.f, "hands up: the elbows stay about as high as the shoulders (degrees over them)", Highest);
		Check(Lean < 25.f, "...the forearms upright (degrees off)", Lean);
		Check(Before > 5.f, "...the wrists higher than the bone of the head (cm)", Before);
		Check(Apart > 25.f, "...and clear of the ears (cm from the middle)", Apart);
		Check(Shake > 1.f && Shake < 12.f, "...they tremble, they do not wave (cm/s)", Shake);
	}

	// A fist that goes out: further than the other, near the middle, level with the shoulders, and it does not jump.
	{
		float Least = 100.f, Off = 0.f, Turned = 0.f, Most = 0.f;
		for (int Side = 0; Side < 2; ++Side)
		{
			const FVec Shoulder{0.f, Side == 0 ? -17.f : 17.f, 142.f};
			FVec Before;
			for (int Frame = 0; Frame <= 12; ++Frame)
			{
				const float Part = static_cast<float>(Frame) / 12.f;
				const float Out = Smooth(Part);
				const FPose Pose = PoseOf(EGesture::Fists, 1.f + static_cast<float>(Frame) / 60.f, 0.4f, false, Side == 0 ? -Out : Out);
				const FBent Bent = Reach(Shoulder, Shoulder + Pose.Arms[Side].Wrist, Upper, Fore, Pose.Arms[Side].Elbow);
				Turned = std::max(Turned, std::acos(std::min(1.f, Dot(Unit(Bent.Wrist - Bent.Elbow), Unit(Pose.Arms[Side].Fingers)))) * 57.3f);
				Most = Frame > 0 ? std::max(Most, Length(Bent.Wrist - Before)) : Most;
				Before = Bent.Wrist;
				if (Frame == 12)
				{
					Least = std::min(Least, Bent.Wrist.A - PoseOf(EGesture::Fists, 1.2f, 0.4f).Arms[1 - Side].Wrist.A);
					Off = std::max(Off, std::fabs(Bent.Wrist.R));
				}
			}
		}
		Check(Least > 15.f, "a fist out is before the other (cm)", Least);
		Check(Off < 10.f, "...before his chest (cm off the middle)", Off);
		Check(Turned < 65.f, "...its wrist no further bent than one goes (degrees)", Turned);
		Check(Most < 5.f, "...quick, without a jump (cm in a frame)", Most);
	}

	// Hands in the pockets, not on the hips: seen from before, the elbows stay near the line from the shoulder to the hand.
	{
		const FArm Arm = PoseOf(EGesture::Pocket, 0.f, 0.5f).Arms[1];
		const FVec Shoulder{0.f, 17.f, 142.f};
		const FBent Bent = Reach(Shoulder, Hips + Arm.Wrist, Upper, Fore, Arm.Elbow);
		const float Out = Bent.Elbow.R - std::max(Shoulder.R, Bent.Wrist.R);
		Check(Out < 5.f, "hands in the pockets: the elbow stands out by (cm)", Out);
	}

	// The phone at the ear, from the bone of the head: its top by the ear, its foot towards the mouth, beside the head and not
	// in it, and seen before the fingers.
	{
		const FArm Arm = PoseOf(EGesture::Call, 0.f, 0.f).Arms[1];
		const FHeld Held = PhoneIn(true);
		const FVec X = Unit(Arm.Fingers);
		const FVec Z = Unit(Arm.Palm - X * Dot(Arm.Palm, X));
		// To the thumb: Z x X, as the engine does it (ahead, right, up).
		const FVec Y = {Z.R * X.U - Z.U * X.R, Z.U * X.A - Z.A * X.U, Z.A * X.R - Z.R * X.A};
		const float Turn = Held.Turn / 57.29578f;
		const FVec Long = X * std::cos(Turn) + Y * std::sin(Turn);
		const FVec Middle = Arm.Wrist + X * Held.Along + Y * Held.Aside + Z * Held.Out;
		const FVec Top = Middle + Long * 7.4f;
		const FVec Foot = Middle - Long * 7.4f;
		const FVec Ear{1.f, 8.f, 5.f};
		const FVec Upper3 = Middle + Long * 4.5f;
		Check(Length(Upper3 - Ear) < 3.f, "the top of the phone is at the ear (cm)", Length(Upper3 - Ear));
		Check(Foot.A > 4.f && Foot.U < -2.f && Foot.U > -8.f, "...its foot towards the mouth (cm before the bone of the head)", Foot.A);
		Check(Top.R > 7.f && Foot.R > 7.f, "...beside the head, not in it (cm)", std::min(Top.R, Foot.R));
		Check(-Held.Aside + 3.6f > 4.f + 2.5f, "...seen before the fingers (cm)", -Held.Aside + 3.6f - 4.f);
		const FVec Shoulder{0.f, 17.f, 142.f};
		const float Under = Shoulder.U - Reach(Shoulder, Head + Arm.Wrist, Upper, Fore, Arm.Elbow).Elbow.U;
		Check(Under > 10.f, "...the elbow hangs under the shoulder by (cm)", Under);
		const FVec Tips = Arm.Wrist + X * 17.f;
		Check(Tips.A < 2.f && Tips.U < 10.f, "...no finger on the eye (cm before the bone of the head)", Tips.A);
	}

	// The ways to stand of who waits: sleeves (some 4 cm round the bone) and hands do not go through each other nor into the
	// chest (13 cm to the front, 18 to each side), and crossed, a hand does lie on the other arm.
	{
		const auto Between = [](const FVec& A, const FVec& B, const FVec& C, const FVec& D) {
			float Least = 1.e9f;
			for (int I = 0; I <= 40; ++I)
			{
				for (int J = 0; J <= 40; ++J)
				{
					Least = std::min(Least, Length(A + (B - A) * (static_cast<float>(I) / 40.f) - C - (D - C) * (static_cast<float>(J) / 40.f)));
				}
			}
			return Least;
		};
		float Sleeves = 1.e9f, Hands = 1.e9f, Chest = 1.e9f, Rests = 0.f, Together = 0.f;
		for (const EGesture Gesture : {EGesture::Crossed, EGesture::Clasped, EGesture::Behind})
		{
			for (const float Own : {0.1f, 0.8f})
			{
				const FPose Pose = PoseOf(Gesture, 1.f, Own);
				FBent Bent[2];
				FVec Tip[2], From[2];
				for (int Side = 0; Side < 2; ++Side)
				{
					const FArm& Arm = Pose.Arms[Side];
					From[Side] = {0.f, Side == 0 ? -17.f : 17.f, 142.f};
					Bent[Side] = Reach(From[Side], (Arm.From == EFrom::Hips ? Hips : From[Side]) + Arm.Wrist, Upper, Fore, Arm.Elbow);
					Tip[Side] = Bent[Side].Wrist + Unit(Arm.Fingers) * 17.f;
					for (int I = 0; I <= 20; ++I)
					{
						const FVec At = Bent[Side].Wrist + (Tip[Side] - Bent[Side].Wrist) * (static_cast<float>(I) / 20.f);
						Chest = std::min(Chest, std::sqrt(At.A * At.A / 169.f + At.R * At.R / 324.f));
					}
				}
				Sleeves = std::min(Sleeves, Between(Bent[0].Elbow, Bent[0].Wrist, Bent[1].Elbow, Bent[1].Wrist));
				if (Gesture == EGesture::Crossed)
				{
					Hands = std::min(Hands, std::min(Between(Bent[0].Wrist, Tip[0], Bent[1].Elbow, Bent[1].Wrist), Between(Bent[1].Wrist, Tip[1], Bent[0].Elbow, Bent[0].Wrist)));
					Rests = std::max(Rests, std::min(Between(Bent[0].Wrist, Tip[0], From[1], Bent[1].Elbow), Between(Bent[1].Wrist, Tip[1], From[0], Bent[0].Elbow)));
				}
				else
				{
					Together = std::max(Together, Between(Bent[0].Wrist, Tip[0], Bent[1].Wrist, Tip[1]));
				}
			}
		}
		Check(Sleeves > 8.f, "arms crossed or hands clasped: the forearms are apart by (cm)", Sleeves);
		Check(Hands > 7.f, "...no hand in the other forearm (cm)", Hands);
		Check(Chest > 1.f, "...none in the chest (1: at its skin)", Chest);
		Check(Rests < 8.f, "...crossed, a hand lies on the other arm (cm from its bone)", Rests);
		Check(Together > 3.f && Together < 6.f, "...clasped, one hand is in the other (cm)", Together);
	}

	for (float T = 0.f; T < 10.f; T += 0.1f)
	{
		Same += Length(PoseOf(EGesture::Talk, T, 0.2f, true).Arms[1].Wrist - PoseOf(EGesture::Talk, T, 0.7f, true).Arms[1].Wrist) < 0.5f ? 1 : 0;
	}
	Check(Same < 10, "two who talk do not wave in step (of 100)", Same);

	// Reaching for somewhere no arm goes, for the shoulder itself, and with the elbow asked along the arm.
	const FBent Far = Reach({}, {300.f, 0.f, 0.f}, Upper, Fore, {0.f, 0.f, -1.f});
	Check(std::fabs(Length(Far.Wrist) - 0.985f * (Upper + Fore)) < 0.01f, "too far: as far as the arm goes", Length(Far.Wrist));
	const FBent None = Reach({}, {}, Upper, Fore, {0.f, 0.f, -1.f});
	Check(std::fabs(Length(None.Elbow) - Upper) < 0.01f, "nowhere: still an arm", Length(None.Elbow));
	const FBent Straight = Reach({}, {0.f, 0.f, -40.f}, Upper, Fore, {0.f, 0.f, -1.f});
	Check(std::fabs(Length(Straight.Elbow) - Upper) < 0.01f, "elbow asked along the arm: still an arm", Length(Straight.Elbow));

	float Part = 0.f, Most = 0.f;
	for (int Frame = 0; Frame < 60; ++Frame)
	{
		const float Before = Smooth(Part);
		Part = Fade(Part, true, 1.f / 60.f);
		Most = std::max(Most, Smooth(Part) - Before);
	}
	Check(Part == 1.f && Most < 0.06f, "a gesture comes in under half a second, without a jump", Most);

	// One gesture after another, as the crowd asks for them.
	FGestures Shown;
	const EGesture Asks[7] = {EGesture::ReadPhone, EGesture::None, EGesture::Talk, EGesture::Talk, EGesture::Call, EGesture::Pocket, EGesture::ReadPhone};
	Shown.Ask(Asks[0], false, false, 0.3f);
	Check(Shown.HoldsPhone(), "a body given to somebody on his phone has it at once", 1.0);
	float Was[2] = {1.f, 1.f}, Step = 0.f;
	int Phones = 0;
	EGesture Last = EGesture::ReadPhone;
	for (int Frame = 0; Frame < 7 * 120; ++Frame)
	{
		Last = Asks[Frame / 120];
		Shown.Ask(Last, Frame / 120 == 3, false, 0.3f);
		Shown.Advance(1.f / 60.f);
		float Arms[2], HeadPart = 0.f;
		Shown.Get(Arms, HeadPart);
		Step = std::max(Step, std::fabs(Arms[1] - Was[1]));
		Was[0] = Arms[0];
		Was[1] = Arms[1];
		Phones += Shown.HoldsPhone() ? 1 : 0;
	}
	Check(Step < 0.08f, "from one gesture to the next: the most in a frame", Step);
	Check(Phones > 250 && Phones < 360 && Shown.HoldsPhone(), "the phone is there with its gestures only (frames)", Phones);
	Shown.Ask(EGesture::Pockets, false, true, 0.3f);
	for (int Frame = 0; Frame < 120; ++Frame)
	{
		Shown.Advance(1.f / 60.f);
	}
	float Arms[2], HeadPart = 0.f;
	const FPose WithBag = Shown.Get(Arms, HeadPart);
	Check(WithBag.Arms[0].Wrist.U < -45.f && Arms[0] == 1.f && Arms[1] == 1.f, "a bag in the left hand, the right one in the pocket", WithBag.Arms[0].Wrist.U);
	std::printf(Failures ? "%d FAILED\n" : "all good\n", Failures);
	return Failures ? 1 : 0;
}
