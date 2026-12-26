#pragma once

// The scene of -FleeTest (GTPFleeTest.h), written without engine types (checked by tools/pedestrians/flee_scene_test.cpp):
// a straight piece of street the hero runs along, the same people put around him at the same places, the others kept
// away, and what is made of the images counted meanwhile. Nothing here is drawn from the time or from where the player
// stood: two launches on the same walkways give the same scene.

#include "GTPWalkLogic.h"

#include <algorithm>
#include <cmath>
#include <cstddef>
#include <cstdint>
#include <vector>

namespace GTPFleeScene
{
struct FSettings
{
	/** The street looked for first (cm): the middle of a wide straight piece of rue de la Republique, 70 m long. */
	GTPWalk::FPoint Place{11322.f, 44606.f};
	/** Other streets are looked for this far from there. */
	float Within = 20000.f;
	/** He starts this far from the end of the walkway (cm) and runs this far at most. */
	float Before = 500.f;
	float Longest = 4500.f;
	/** The walkway goes on this far after his start, or those who run with him turn into other streets. */
	float Room = 6200.f;
	float Narrowest = 280.f;
	/** People are put from Behind him to Ahead of him (cm, along the street), on every walkway side by side with his. */
	int People = 28;
	float Behind = 400.f;
	float Ahead = 3000.f;
	float Beside = 1500.f;
	/** What they run from is this far behind his start: they all run the way he does, and stay around him. */
	float Threat = 1400.f;
	/** The others: no nearer to his way than this, no further from it than that. */
	float OthersFrom = 5500.f;
	float OthersTo = 11000.f;
};

/** A way to run: straight along one walkway. */
struct FRun
{
	int Edge = -1;
	bool bForward = true;
	GTPWalk::FPoint Start;
	/** Unit vector. */
	GTPWalk::FPoint Along;
	float Length = 0.f;
};

inline float Dot(const GTPWalk::FPoint& A, const GTPWalk::FPoint& B)
{
	return A.X * B.X + A.Y * B.Y;
}

/** How far P is along the run, from its start (cm). */
inline float AlongOf(const FRun& Run, const GTPWalk::FPoint& P)
{
	return Dot(GTPWalk::FPoint{P.X - Run.Start.X, P.Y - Run.Start.Y}, Run.Along);
}

/** How far P is beside it, to its left (cm). */
inline float BesideOf(const FRun& Run, const GTPWalk::FPoint& P)
{
	return (P.X - Run.Start.X) * Run.Along.Y - (P.Y - Run.Start.Y) * Run.Along.X;
}

inline GTPWalk::FPoint PlaceOf(const FRun& Run, float Along, float Beside = 0.f)
{
	return GTPWalk::FPoint{Run.Start.X + Run.Along.X * Along + Run.Along.Y * Beside, Run.Start.Y + Run.Along.Y * Along - Run.Along.X * Beside};
}

/** How far P is from the way he runs (cm). */
inline float FromRun(const FSettings& S, const FRun& Run, const GTPWalk::FPoint& P)
{
	return GTPWalk::Distance(P, PlaceOf(Run, std::max(0.f, std::min(S.Longest, AlongOf(Run, P)))));
}

inline bool IsStreet(const GTPWalk::FEdge& E)
{
	return E.Kind == GTPWalk::EKind::Sidewalk || E.Kind == GTPWalk::EKind::Pedestrian;
}

/** The straight walkways long enough for it, one way then the other, the nearest to S.Place first. */
inline std::vector<FRun> Runs(const GTPWalk::FGraph& G, const FSettings& S)
{
	struct FFound
	{
		FRun Run;
		float Away = 0.f;
	};
	std::vector<FFound> Found;
	for (std::size_t Index = 0; Index < G.Edges.size(); ++Index)
	{
		const GTPWalk::FEdge& E = G.Edges[Index];
		if (!IsStreet(E) || E.Width < S.Narrowest || E.Length < S.Before + S.Room)
		{
			continue;
		}
		const GTPWalk::FPoint A = E.Points.front(), B = E.Points.back();
		const float Chord = GTPWalk::Distance(A, B);
		GTPWalk::FPoint Middle, Way;
		GTPWalk::SampleEdge(E, E.Length * 0.5f, Middle, Way);
		const float Away = GTPWalk::Distance(Middle, S.Place);
		if (Away > S.Within || Chord < 1.f)
		{
			continue;
		}
		const GTPWalk::FPoint Dir{(B.X - A.X) / Chord, (B.Y - A.Y) / Chord};
		// Straight: no point of it a metre off the line between its ends.
		const bool bStraight = std::all_of(E.Points.begin(), E.Points.end(), [&A, &Dir](const GTPWalk::FPoint& P)
		{
			return std::fabs((P.X - A.X) * Dir.Y - (P.Y - A.Y) * Dir.X) < 100.f;
		});
		if (!bStraight)
		{
			continue;
		}
		for (const bool bForward : {true, false})
		{
			FFound One;
			One.Away = Away;
			One.Run.Edge = static_cast<int>(Index);
			One.Run.bForward = bForward;
			One.Run.Along = bForward ? Dir : GTPWalk::FPoint{-Dir.X, -Dir.Y};
			const GTPWalk::FPoint From = bForward ? A : B;
			One.Run.Start = GTPWalk::FPoint{From.X + One.Run.Along.X * S.Before, From.Y + One.Run.Along.Y * S.Before};
			One.Run.Length = S.Longest;
			Found.push_back(One);
		}
	}
	std::stable_sort(Found.begin(), Found.end(), [](const FFound& L, const FFound& R) { return L.Away < R.Away; });
	std::vector<FRun> Out;
	for (const FFound& One : Found)
	{
		Out.push_back(One.Run);
	}
	return Out;
}

/** Somebody on that walkway, walking the way of the run, Along from its start; false when the walkway is not there. */
inline bool PutOn(const GTPWalk::FGraph& G, const FRun& Run, int Edge, float Along, GTPWalk::FWalker& Out)
{
	const GTPWalk::FEdge& E = G.Edges[static_cast<std::size_t>(Edge)];
	float Best = 30.f, At = -1.f;
	bool bForward = true;
	for (float Way = 0.f; Way <= E.Length; Way += 20.f)
	{
		GTPWalk::FPoint P, Dir;
		GTPWalk::SampleEdge(E, Way, P, Dir);
		const float Off = std::fabs(AlongOf(Run, P) - Along);
		if (Off < Best && std::fabs(Dot(Dir, Run.Along)) > 0.96f)
		{
			Best = Off;
			At = Way;
			bForward = Dot(Dir, Run.Along) > 0.f;
		}
	}
	if (At < 0.f)
	{
		return false;
	}
	Out = GTPWalk::FWalker();
	Out.Edge = Edge;
	Out.bForward = bForward;
	Out.S = bForward ? At : E.Length - At;
	return true;
}

/** The walkway of the run, then those side by side with it. */
inline std::vector<int> Lanes(const GTPWalk::FGraph& G, const FSettings& S, const FRun& Run)
{
	std::vector<int> Out{Run.Edge};
	for (std::size_t Index = 0; Index < G.Edges.size(); ++Index)
	{
		const GTPWalk::FEdge& E = G.Edges[Index];
		const int Edge = static_cast<int>(Index);
		GTPWalk::FWalker First, Last;
		if (Edge == Run.Edge || !IsStreet(E) || E.Width < S.Narrowest || E.Length < S.Room * 0.8f
			|| !PutOn(G, Run, Edge, 0.f, First) || !PutOn(G, Run, Edge, S.Ahead, Last))
		{
			continue;
		}
		GTPWalk::FPoint A, B, Way;
		GTPWalk::Locate(G, First, A, Way);
		GTPWalk::Locate(G, Last, B, Way);
		if (std::max(std::fabs(BesideOf(Run, A)), std::fabs(BesideOf(Run, B))) < S.Beside)
		{
			Out.push_back(Edge);
		}
	}
	return Out;
}

/** The people of the scene, always the same: along the street from Behind him to Ahead of him, on each walkway in turn. */
inline std::vector<GTPWalk::FWalker> People(const GTPWalk::FGraph& G, const FSettings& S, const FRun& Run)
{
	const std::vector<int> Where = Lanes(G, S, Run);
	std::vector<GTPWalk::FWalker> Out;
	for (int Each = 0; Each < S.People; ++Each)
	{
		const float Part = (static_cast<float>(Each) + 0.5f) / static_cast<float>(S.People);
		const float Along = -S.Behind + (S.Behind + S.Ahead) * Part;
		GTPWalk::FWalker W;
		if (!PutOn(G, Run, Where[static_cast<std::size_t>(Each) % Where.size()], Along, W) && !PutOn(G, Run, Run.Edge, Along, W))
		{
			continue;
		}
		// Left, right, further left, further right: his own way, in the middle, stays free.
		static constexpr float Lines[] = {0.45f, -0.45f, 0.8f, -0.8f};
		W.Lane = Lines[static_cast<std::size_t>(Each) / Where.size() % 4];
		W.Lateral = W.LateralTarget = W.Lane * 0.5f * G.Edges[static_cast<std::size_t>(W.Edge)].Width;
		W.SpeedScale = 0.92f + 0.04f * static_cast<float>(Each * 7 % 6);
		Out.push_back(W);
	}
	return Out;
}

/** The others: spread over the streets around, away from his way. The same draw every time. */
inline std::vector<GTPWalk::FWalker> Others(const GTPWalk::FGraph& G, const FSettings& S, const FRun& Run, int Count)
{
	std::vector<GTPWalk::FWalker> Places;
	for (std::size_t Index = 0; Index < G.Edges.size(); ++Index)
	{
		const GTPWalk::FEdge& E = G.Edges[Index];
		for (float Way = 150.f; IsStreet(E) && Way < E.Length - 150.f; Way += 300.f)
		{
			GTPWalk::FPoint P, Dir;
			GTPWalk::SampleEdge(E, Way, P, Dir);
			const float Away = FromRun(S, Run, P);
			if (Away >= S.OthersFrom && Away <= S.OthersTo)
			{
				GTPWalk::FWalker W;
				W.Edge = static_cast<int>(Index);
				W.S = Way;
				Places.push_back(W);
			}
		}
	}
	std::vector<GTPWalk::FWalker> Out;
	GTPWalk::FRng Rng(5150u);
	for (int Each = 0; Each < Count && !Places.empty(); ++Each)
	{
		GTPWalk::FWalker W = Places[std::min(Places.size() - 1, static_cast<std::size_t>(Rng.Next() * static_cast<float>(Places.size())))];
		if (Rng.Next() < 0.5f)
		{
			W.bForward = false;
			W.S = G.Edges[static_cast<std::size_t>(W.Edge)].Length - W.S;
		}
		W.Lane = Rng.Range(-0.8f, 0.8f);
		W.Lateral = W.LateralTarget = W.Lane * 0.5f * G.Edges[static_cast<std::size_t>(W.Edge)].Width;
		W.SpeedScale = Rng.Range(0.85f, 1.15f);
		Out.push_back(W);
	}
	return Out;
}

/** What one image cost. */
struct FImage
{
	/** From the image before, by the clock (ms). */
	float Ms = 0.f;
	/** Work of the game thread, waits left out (ms). */
	float GameMs = 0.f;
	/** Work of the graphics card (ms), a few images late; 0 when it did not tell. */
	float CardMs = 0.f;
	/** Bodies posed anew. */
	float Poses = 0.f;
	/** People who run, within 30 m of him. */
	int Runners = 0;
};

struct FCount
{
	int Images = 0;
	float Seconds = 0.f;
	float Poses = 0.f;
	float MostPoses = 0.f;
	float Median = 0.f;
	float Worst99 = 0.f;
	/** Images under 58 a second, and their share (%). */
	int Slow = 0;
	float SlowShare = 0.f;
	float GameMedian = 0.f;
	float Game99 = 0.f;
	float CardMedian = 0.f;
	float Card99 = 0.f;
	float Runners = 0.f;
};

/** The value that this share (0 to 1) of them do not go over; 0 without any. From the smallest to the largest. */
inline float Centile(const std::vector<float>& Values, double Share)
{
	if (Values.empty())
	{
		return 0.f;
	}
	const double Rank = std::ceil(Share * static_cast<double>(Values.size()) - 1e-9);
	const std::size_t At = std::min(Values.size() - 1, static_cast<std::size_t>(std::max(1.0, Rank)) - 1);
	return Values[At];
}

/** Of the images from First on, as many as Many (all those left by default). */
inline FCount Count(const std::vector<FImage>& Images, std::size_t First = 0, std::size_t Many = static_cast<std::size_t>(-1))
{
	FCount Out;
	std::vector<float> Took, Game, Card;
	double Sum = 0.0, Poses = 0.0, Runners = 0.0;
	for (std::size_t Index = First; Index < Images.size() && Index - First < Many; ++Index)
	{
		const FImage& I = Images[Index];
		Took.push_back(I.Ms);
		Game.push_back(I.GameMs);
		// Its clock tells nothing now and then, or something absurd.
		if (I.CardMs > 0.f && I.CardMs < 1000.f)
		{
			Card.push_back(I.CardMs);
		}
		Sum += static_cast<double>(I.Ms);
		Poses += static_cast<double>(I.Poses);
		Runners += static_cast<double>(I.Runners);
		Out.MostPoses = std::max(Out.MostPoses, I.Poses);
		Out.Slow += I.Ms > 1000.f / 58.f ? 1 : 0;
	}
	Out.Images = static_cast<int>(Took.size());
	if (Out.Images == 0)
	{
		return Out;
	}
	const double Of = static_cast<double>(Out.Images);
	Out.Seconds = static_cast<float>(Sum / 1000.0);
	Out.Poses = static_cast<float>(Poses / Of);
	Out.Runners = static_cast<float>(Runners / Of);
	Out.SlowShare = static_cast<float>(100.0 * static_cast<double>(Out.Slow) / Of);
	std::sort(Took.begin(), Took.end());
	std::sort(Game.begin(), Game.end());
	std::sort(Card.begin(), Card.end());
	Out.Median = Centile(Took, 0.5);
	Out.Worst99 = Centile(Took, 0.99);
	Out.GameMedian = Centile(Game, 0.5);
	Out.Game99 = Centile(Game, 0.99);
	Out.CardMedian = Centile(Card, 0.5);
	Out.Card99 = Centile(Card, 0.99);
	return Out;
}

/** What the whole machine and the game have worked since they started, all processors added up (seconds). */
struct FWork
{
	double Whole = 0.0;
	double Idle = 0.0;
	double Game = 0.0;
};

/** Over this the other programs weigh on what is measured: one processor of the 24 (%). */
constexpr float OthersMatter = 4.f;

/** The share of the machine that the other programs took from one reading to the next (%). */
inline float OthersShare(const FWork& From, const FWork& To)
{
	const double Whole = To.Whole - From.Whole;
	if (Whole <= 0.0)
	{
		return 0.f;
	}
	const double Others = Whole - (To.Idle - From.Idle) - (To.Game - From.Game);
	return static_cast<float>(100.0 * std::max(0.0, std::min(Others / Whole, 1.0)));
}

/**
 * Always the same work, for its time to tell how fast the processor goes just now: on 26 December the same version ran
 * a third slower for an hour, everywhere at once, and it looked like something the crowd did. From one place of a table of
 * 2 MB to another, each written on the way, as code that follows people does. About a millisecond.
 */
inline std::uint32_t SameWork(std::vector<std::uint32_t>& Table)
{
	constexpr std::uint32_t Size = 1u << 19;
	Table.resize(Size);
	for (std::uint32_t I = 0; I < Size; ++I)
	{
		Table[I] = I * 2654435761u;
	}
	std::uint32_t At = 12345u;
	for (int Step = 0; Step < 100000; ++Step)
	{
		std::uint32_t& Here = Table[At & (Size - 1u)];
		Here += At;
		At = At * 1664525u + (Here >> 7) + 1013904223u;
	}
	return At;
}
} // namespace GTPFleeScene
