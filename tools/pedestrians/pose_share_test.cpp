// The poses of the passers-by (GTPPoseShare.h): who is posed at every image, how many that makes, and whether it changes hands.

#include "GTPPoseShare.h"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <random>
#include <utility>
#include <vector>

namespace
{
int Failures = 0;

void Check(bool bGood, const char* What)
{
	std::printf("%s: %s\n", bGood ? "ok" : "FAIL", What);
	Failures += bGood ? 0 : 1;
}

struct FWalks
{
	float X, Y, Vx, Vy;
};

/** People around a player who runs, for half a minute at 60 images a second: poses an image, counted one by one. */
struct FRun
{
	double Mean = 0.0;
	/** In all images but one in a hundred. */
	int Most = 0;
	/** Times a second somebody in the picture goes from one rate to another. */
	double Changes = 0.0;
	/** The longest any of the eight nearest in the picture was left without a new pose (s). */
	float NearestLeft = 0.f;
};

FRun Runs(int Count, float Within, float HeroSpeed, float Care, int Whole)
{
	std::mt19937 Rng(7);
	std::uniform_real_distribution<float> U(0.f, 1.f);
	std::vector<FWalks> Who(static_cast<std::size_t>(Count));
	for (FWalks& W : Who)
	{
		const float A = 6.2832f * U(Rng), R = Within * std::sqrt(U(Rng)), Way = 6.2832f * U(Rng), Speed = U(Rng) < 0.6f ? 480.f : 140.f;
		W = {R * std::cos(A), R * std::sin(A), Speed * std::cos(Way), Speed * std::sin(Way)};
	}
	GTPPoseShare::FSettings S;
	S.Whole = Whole;
	GTPPoseShare::FShare Share;
	std::vector<GTPPoseShare::FPerson> People(Who.size());
	std::vector<float> Since(Who.size(), 0.f);
	const float Dt = 1.f / 60.f;
	FRun Out;
	const int Images = 1800;
	std::vector<int> Counts;
	long Total = 0, Changed = 0;
	for (int Image = 0; Image < Images; ++Image)
	{
		for (std::size_t I = 0; I < Who.size(); ++I)
		{
			FWalks& W = Who[I];
			W.X += (W.Vx - HeroSpeed) * Dt;
			W.Y += W.Vy * Dt;
			// Out of the circle: in again on the other side.
			if (std::hypot(W.X, W.Y) > Within)
			{
				W.X *= -0.98f;
				W.Y *= -0.98f;
			}
			People[I].Distance = std::hypot(W.X, W.Y);
			People[I].bInPicture = W.X > 0.55f * People[I].Distance || People[I].Distance < 300.f;
		}
		std::vector<float> Had;
		for (const GTPPoseShare::FPerson& P : People)
		{
			Had.push_back(P.Every);
		}
		Share.Give(S, People, Care);
		std::vector<std::pair<float, std::size_t>> Near;
		int Posed = 0;
		for (std::size_t I = 0; I < People.size(); ++I)
		{
			Since[I] += Dt;
			Changed += People[I].bInPicture && Had[I] != People[I].Every ? 1 : 0;
			if (Since[I] + 1e-4f >= People[I].Every)
			{
				++Posed;
				Since[I] = 0.f;
			}
			if (People[I].bInPicture)
			{
				Near.push_back({People[I].Distance, I});
			}
		}
		std::sort(Near.begin(), Near.end());
		for (std::size_t R = 0; R < std::min<std::size_t>(8, Near.size()); ++R)
		{
			Out.NearestLeft = std::max(Out.NearestLeft, Near[R].first < 1000.f ? Since[Near[R].second] : 0.f);
		}
		Total += Posed;
		if (Image > 120) // the first two seconds: all begin together
		{
			Counts.push_back(Posed);
		}
	}
	std::sort(Counts.begin(), Counts.end());
	Out.Most = Counts[Counts.size() * 99 / 100];
	Out.Mean = double(Total) / Images;
	Out.Changes = double(Changed) / (Images * Dt);
	return Out;
}
} // namespace

int main()
{
	using namespace GTPPoseShare;
	const FSettings S;
	FShare Share;

	std::vector<FPerson> Few(5);
	for (std::size_t I = 0; I < Few.size(); ++I)
	{
		Few[I].Distance = 300.f + 700.f * float(I);
	}
	Share.Give(S, Few, 1.f);
	Check(Few[0].Every == 0.f && Few[1].Every == 0.f && Few[2].Every >= S.Slow && Few[2].Every < 1.3f * S.Slow && Few[4].Every >= S.Slower && Few[4].Every < 1.3f * S.Slower, "a few people: by distance, as before");

	std::vector<FPerson> Many(40);
	for (std::size_t I = 0; I < Many.size(); ++I)
	{
		Many[I].Distance = 200.f + 30.f * float(I);
		Many[I].Every = S.Slower;
	}
	Share.Give(S, Many, 1.f);
	int Whole = 0, Half = 0;
	for (const FPerson& P : Many)
	{
		Whole += P.Every == 0.f ? 1 : 0;
		Half += P.Every == S.HalfEvery ? 1 : 0;
	}
	Check(Whole == S.Whole && Half == S.Half && Many[0].Every == 0.f && Many[7].Every == 0.f && Many[8].Every == S.HalfEvery && Many[16].Every >= S.Slow && Many[16].Every < 1.3f * S.Slow, "forty people within 14 m: the 8 nearest at every image, 8 at every second one, the others at every third");

	Many[8].Distance = Many[7].Distance - 20.f;
	Share.Give(S, Many, 1.f);
	Check(Many[7].Every == 0.f && Many[8].Every == S.HalfEvery, "a little nearer than one of the eight: he waits");
	Many[8].Distance = Many[7].Distance - S.Keep - 10.f;
	Share.Give(S, Many, 1.f);
	Check(Many[7].Every == S.HalfEvery && Many[8].Every == 0.f, "much nearer: he takes his place");

	Many[0].bInPicture = false;
	Share.Give(S, Many, 1.f);
	Check(Many[0].Every == S.Slow, "behind the camera, his shadow at the player's feet: every third image");
	Many[0].Distance = 700.f;
	Share.Give(S, Many, 1.f);
	Check(Many[0].Every == S.Slower, "behind the camera, further: rarely, whoever he is");

	FSettings Off;
	Off.Whole = 0;
	Many[0].bInPicture = false;
	Share.Give(Off, Many, 1.f);
	bool bSame = true;
	for (const FPerson& P : Many)
	{
		bSame = bSame && P.Every == ByDistance(Off, P.Distance, 1.f);
	}
	Check(bSame, "-CrowdPoses=0: by distance alone");

	struct FCase
	{
		const char* Name;
		int Count;
		float Within, Speed;
	};
	for (const FCase& C : {FCase{"a quiet street, 15 people within 30 m", 15, 3000.f, 300.f}, FCase{"people run past, 45 within 30 m", 45, 3000.f, 450.f}, FCase{"a crowd around him, 45 within 15 m", 45, 1500.f, 0.f}})
	{
		const FRun Before = Runs(C.Count, C.Within, C.Speed, 1.f, 0), After = Runs(C.Count, C.Within, C.Speed, 1.f, S.Whole);
		std::printf("     %s: %.1f poses an image by distance alone (99 images in 100: %d at most), %.1f now (%d); %.1f changes of rate a second (%.1f before)\n", C.Name, Before.Mean, Before.Most, After.Mean, After.Most, After.Changes, Before.Changes);
		Check(After.Mean <= Before.Mean + 0.01 && After.Mean < 20.0, "never more than before, and under 20 an image");
		Check(After.Most <= 26, "and they do not all fall in the same image");
		Check(After.NearestLeft <= 0.034f, "within 10 m, none of the eight nearest waits more than one image");
	}
	std::printf("pose_share_test: %d failures\n", Failures);
	return Failures == 0 ? 0 : 1;
}
