#pragma once

// The street the player looks at is not left empty (docs/gameplay/pedestrians-mass.md). The people around him are spread
// over all the walkways within 135 m, most of them behind walls: a side street showed nobody half of the time. When too few
// are seen near him, somebody nobody sees is put, out of sight still, on a way that leads by the place he looks at, and
// given somewhere to go beyond it. There are never more people than before. No Unreal types: tools/pedestrians/pass_by_test.cpp.
// Units: centimetres, seconds.

#include "GTPWalkLogic.h"
#include "GTPWalkRing.h"

#include <algorithm>
#include <cmath>
#include <cstddef>
#include <functional>
#include <limits>
#include <queue>
#include <utility>
#include <vector>

namespace GTPPassBy
{
struct FSettings
{
	/** So many people seen within Within of the player, or on their way there, are enough. */
	int Wanted = 14;
	float Within = 5000.f;
	/** Who is sent for walks this far at most before he is there; within so many seconds he counts as on his way. */
	float Longest = 7000.f;
	float OnHisWay = 50.f;
	/** One at a time, and not in a row: the street fills, it is not switched on. */
	float Every = 0.4f;
	/** Draws for one of them, the nearest way first; no more than Asked are looked at, two lines of sight each at most. */
	int Tries = 16;
	int Asked = 8;
	/** Places looked at to find one he sees, each time he looks elsewhere. */
	int Looks = 8;
	/** When he has just come (a mission, a hospital, the start), they are put in the street itself, no nearer than this. */
	float AtOnceFrom = 800.f;
	/** Taken from there: not seen for so long, and no nearer to the player than this. */
	float Unseen = 4.f;
	float TakenFrom = 4000.f;
	/** The place looked at is so far before him, further when he moves: where he will be then. */
	float Ahead = 3500.f;
	float AheadSeconds = 10.f;
	/** Faster than this he drives: the street changes sooner than anybody walks into it. */
	float TooFast = 700.f;
	/**
	 * Who runs goes through those Within metres in ten seconds, and past people faster than they were sent: at this speed so
	 * many more are wanted for each metre a second, sent more often and put nearer to the place. False: whatever his speed,
	 * as when he stands.
	 */
	bool bRunAhead = true;
	float Runs = 450.f;
	float MoreEach = 1.5f;
	float EveryRunning = 0.25f;
	float LongestRunning = 5000.f;
	/**
	 * Whole bodies close by cost the picture its pace. From so many seen within Close of him on (or FullNear within Within),
	 * nobody more is sent, and of those nobody sees, nearer than ComingFrom, one at a time goes elsewhere, FurtherOff from him
	 * at least. Nobody in view is touched. Full 0: no such limit.
	 */
	int Full = 14;
	int FullNear = 22;
	float Close = 3000.f;
	float ComingFrom = 6000.f;
	float FurtherOff = 7000.f;
};

/** The same at this speed (cm/s): little changes for who walks, all of it for who runs. */
inline FSettings AtSpeed(const FSettings& S, float Speed)
{
	FSettings Out = S;
	if (S.bRunAhead)
	{
		const float Part = std::min(1.f, std::max(0.f, Speed) / S.Runs);
		Out.Wanted = S.Wanted + static_cast<int>(S.MoreEach * std::min(std::max(0.f, Speed), S.TooFast) / 100.f);
		Out.Every = S.Every + (S.EveryRunning - S.Every) * Part;
		Out.Longest = S.Longest + (S.LongestRunning - S.Longest) * Part;
	}
	return Out;
}

/** Where to look for a walkway: before the player, further when he moves. */
inline GTPWalk::FPoint PlaceLookedAt(const GTPWalk::FPoint& Player, const GTPWalk::FPoint& Look, float Speed, const FSettings& S)
{
	const float Far = S.Ahead + S.AheadSeconds * Speed;
	return {Player.X + Look.X * Far, Player.Y + Look.Y * Far};
}

inline bool IsWalkway(const GTPWalk::FGraph& G, int Id)
{
	const GTPWalk::EKind Kind = G.Edges[static_cast<std::size_t>(Id)].Kind;
	return G.IsValidEdge(Id) && (Kind == GTPWalk::EKind::Sidewalk || Kind == GTPWalk::EKind::Pedestrian);
}

/**
 * The place of a walkway the player sees which is nearest to Place: straight before him there may be a house, and people
 * sent behind it are lost. Sight: the picture, as far as it counts. Looks at Asked places at most (bIsSeen), 4 m from one
 * another at least; when he sees none of them, Place itself.
 */
inline GTPWalk::FPoint PlaceSeen(const GTPWalk::FGraph& G, const GTPWalk::FSight& Sight, const GTPWalk::FPoint& Place, float Least, int Asked,
	const std::function<bool(const GTPWalk::FPoint&)>& bIsSeen)
{
	std::vector<std::pair<float, GTPWalk::FPoint>> Places;
	for (std::size_t E = 0; E < G.Edges.size(); ++E)
	{
		const GTPWalk::FEdge& Each = G.Edges[E];
		if (!IsWalkway(G, static_cast<int>(E)) || GTPWalk::Distance(Each.Points.front(), Sight.Eye) > Each.Length + Sight.Far)
		{
			continue;
		}
		for (float S = std::min(200.f, Each.Length * 0.5f); S < Each.Length; S += 400.f)
		{
			GTPWalk::FPoint At, Way;
			GTPWalk::SampleEdge(Each, S, At, Way);
			if (GTPWalk::IsLookedAt(Sight, At) && GTPWalk::Distance(At, Sight.Eye) >= Least)
			{
				Places.emplace_back(GTPWalk::Distance(At, Place), At);
			}
		}
	}
	std::sort(Places.begin(), Places.end(), [](const auto& A, const auto& B) { return A.first < B.first; });
	std::vector<GTPWalk::FPoint> Hidden;
	for (const auto& Each : Places)
	{
		if (static_cast<int>(Hidden.size()) >= Asked)
		{
			break;
		}
		if (std::any_of(Hidden.begin(), Hidden.end(), [&Each](const GTPWalk::FPoint& P) { return GTPWalk::Distance(P, Each.second) < 400.f; }))
		{
			continue;
		}
		if (bIsSeen(Each.second))
		{
			return Each.second;
		}
		Hidden.push_back(Each.second);
	}
	return Place;
}

/** The ways to one place of a walkway, from all around it. */
class FWays
{
public:
	/** Finds the walkway nearest to Place, 40 m off at most, and the way to there from everywhere within Longest. */
	void Look(const GTPWalk::FGraph& G, const GTPWalk::FPoint& Place, float Longest)
	{
		Where = Place;
		Edge = -1;
		Edges.clear();
		Weights.clear();
		Left.assign(G.NodeEdges.size(), GTPWalk::NoWay);
		float Near = 4000.f;
		for (std::size_t E = 0; E < G.Edges.size(); ++E)
		{
			const GTPWalk::FEdge& Each = G.Edges[E];
			if (!IsWalkway(G, static_cast<int>(E)) || GTPWalk::Distance(Each.Points.front(), Place) > Each.Length + Near)
			{
				continue;
			}
			for (std::size_t P = 1; P < Each.Points.size(); ++P)
			{
				const GTPWalk::FPoint& A = Each.Points[P - 1];
				const float DX = Each.Points[P].X - A.X;
				const float DY = Each.Points[P].Y - A.Y;
				const float T = std::min(1.f, std::max(0.f, ((Place.X - A.X) * DX + (Place.Y - A.Y) * DY) / std::max(1.f, DX * DX + DY * DY)));
				const float Off = GTPWalk::Distance({A.X + DX * T, A.Y + DY * T}, Place);
				if (Off < Near)
				{
					Near = Off;
					Edge = static_cast<int>(E);
					Along = Each.Cumulative[P - 1] + T * (Each.Cumulative[P] - Each.Cumulative[P - 1]);
				}
			}
		}
		if (Edge < 0)
		{
			return;
		}
		using FReached = std::pair<float, int>;
		std::priority_queue<FReached, std::vector<FReached>, std::greater<FReached>> Open;
		const auto Reach = [this, &Open, Longest](int Node, float Way)
		{
			if (Way < Longest && Way < Left[static_cast<std::size_t>(Node)])
			{
				Left[static_cast<std::size_t>(Node)] = Way;
				Open.push({Way, Node});
			}
		};
		const GTPWalk::FEdge& On = G.Edges[static_cast<std::size_t>(Edge)];
		Reach(On.NodeA, Along);
		Reach(On.NodeB, On.Length - Along);
		std::vector<int> Nodes;
		while (!Open.empty())
		{
			const FReached At = Open.top();
			Open.pop();
			if (At.first > Left[static_cast<std::size_t>(At.second)])
			{
				continue;
			}
			Nodes.push_back(At.second);
			for (const int Id : G.NodeEdges[static_cast<std::size_t>(At.second)])
			{
				if (G.IsValidEdge(Id))
				{
					const GTPWalk::FEdge& Each = G.Edges[static_cast<std::size_t>(Id)];
					Reach(Each.NodeA == At.second ? Each.NodeB : Each.NodeA, At.first + GTPWalk::WayCost(Each));
				}
			}
		}
		// Each walkway once, for as much as it is long: people are spread along the ways.
		float Total = 0.f;
		for (const int Node : Nodes)
		{
			for (const int Id : G.NodeEdges[static_cast<std::size_t>(Node)])
			{
				const GTPWalk::FEdge& Each = G.Edges[static_cast<std::size_t>(Id)];
				const int Other = Each.NodeA == Node ? Each.NodeB : Each.NodeA;
				const float There = Left[static_cast<std::size_t>(Other)];
				const float Here = Left[static_cast<std::size_t>(Node)];
				if (Id == Edge || !IsWalkway(G, Id) || There < Here || (There == Here && Other < Node))
				{
					continue;
				}
				Total += Each.Length;
				Edges.push_back(Id);
				Weights.push_back(Total);
			}
		}
	}

	bool Serves(const GTPWalk::FPoint& Place, float Slack) const { return !Left.empty() && GTPWalk::Distance(Place, Where) <= Slack; }
	bool IsEmpty() const { return Edges.empty(); }

	/** The way from somebody to the place looked at, the way he walks now; NoWay further than was looked for. */
	float WayFrom(const GTPWalk::FGraph& G, const GTPWalk::FWalker& W) const
	{
		if (!G.IsValidEdge(W.Edge) || Left.empty())
		{
			return GTPWalk::NoWay;
		}
		return G.Edges[static_cast<std::size_t>(W.Edge)].Length - W.S + Left[static_cast<std::size_t>(GTPWalk::NodeAhead(G, W))];
	}

	/**
	 * Puts a walker, at least Least from the player and where bMayStand says (asked last), on his way to the place, and on
	 * from there to one of the places people go to. False when no draw was good: he is left as he was.
	 */
	bool Put(const GTPWalk::FGraph& G, const GTPWalk::FPoint& Player, float Least, const FSettings& S, GTPWalk::FRng& Rng, const GTPWalk::FSettings& Walk,
		const std::function<bool(const GTPWalk::FPoint&)>& bMayStand, GTPWalk::FWalker& Walker) const
	{
		if (Edges.empty())
		{
			return false;
		}
		std::vector<std::pair<float, GTPWalk::FWalker>> Drawn;
		for (int Try = 0; Try < S.Tries; ++Try)
		{
			const float Share = Rng.Next() * Weights.back();
			const std::size_t At = std::min(static_cast<std::size_t>(std::upper_bound(Weights.begin(), Weights.end(), Share) - Weights.begin()), Edges.size() - 1);
			const GTPWalk::FEdge& E = G.Edges[static_cast<std::size_t>(Edges[At])];
			const float From = Rng.Range(0.f, E.Length);
			const float ByA = From + Left[static_cast<std::size_t>(E.NodeA)];
			const float ByB = E.Length - From + Left[static_cast<std::size_t>(E.NodeB)];
			if (std::min(ByA, ByB) > S.Longest)
			{
				continue;
			}
			GTPWalk::FWalker New;
			New.Edge = Edges[At];
			New.bForward = ByB < ByA;
			New.S = New.bForward ? From : E.Length - From;
			Drawn.emplace_back(std::min(ByA, ByB), New);
		}
		std::sort(Drawn.begin(), Drawn.end(), [](const auto& A, const auto& B) { return A.first < B.first; });
		int Asked = 0;
		for (auto& Each : Drawn)
		{
			GTPWalk::FWalker& New = Each.second;
			New.SpeedScale = 1.f + Rng.Range(-Walk.WalkSpeedSpread, Walk.WalkSpeedSpread);
			GTPWalk::PickLateral(G, New, Rng);
			New.Lateral = New.LateralTarget;
			if (Walk.bPurpose)
			{
				GTPWalk::PickLane(G, New, Rng, Walk);
			}
			GTPWalk::FPoint Stands, Way;
			GTPWalk::Locate(G, New, Stands, Way);
			if (GTPWalk::Distance(Stands, Player) < Least || !GoOn(G, New, Rng, Walk))
			{
				continue;
			}
			if (bMayStand && (Asked++ >= S.Asked || !bMayStand(Stands)))
			{
				continue;
			}
			Walker = New;
			return true;
		}
		return false;
	}

private:
	/** Gives him somewhere to go whose shortest way leads by the place looked at. */
	bool GoOn(const GTPWalk::FGraph& G, GTPWalk::FWalker& W, GTPWalk::FRng& Rng, const GTPWalk::FSettings& Walk) const
	{
		if (!Walk.bPurpose || G.Goals.empty())
		{
			return true; // he draws his ways: only the first one is told
		}
		const int Node = GTPWalk::NodeAhead(G, W);
		const GTPWalk::FEdge& On = G.Edges[static_cast<std::size_t>(Edge)];
		const int Goals = static_cast<int>(G.Goals.size());
		const int First = std::min(Goals - 1, static_cast<int>(Rng.Next() * static_cast<float>(Goals)));
		for (int Each = 0; Each < Goals; ++Each)
		{
			const int Goal = (First + Each) % Goals;
			const float Beyond = std::min(G.WayLeft(Goal, On.NodeA) + Along, G.WayLeft(Goal, On.NodeB) + On.Length - Along);
			const float Whole = G.WayLeft(Goal, Node);
			if (Beyond >= 3000.f && Whole <= Walk.GoalMax && G.Goals[static_cast<std::size_t>(Goal)] != Node && Left[static_cast<std::size_t>(Node)] + Beyond < Whole + 100.f)
			{
				W.Goal = Goal;
				return true;
			}
		}
		return false;
	}

	GTPWalk::FPoint Where;
	int Edge = -1;
	float Along = 0.f;
	/** By node: the way left to the place, NoWay further than was asked for. */
	std::vector<float> Left;
	/** The walkways that lead there, and the running total of their lengths. */
	std::vector<int> Edges;
	std::vector<float> Weights;
};

/**
 * How far the whole care goes (hair in strands, a pose every frame), as a share of the usual distances: with more than Whole
 * people around, only as far as that one of them (Reach: his distance over the usual one), never under Least, and it moves
 * slowly, or hair would come and go as people pass each other. Reach over 1: nobody that far, the usual distances.
 */
inline float CareShare(float Share, float Reach, float DeltaTime, float Least = 0.75f, float PerSecond = 0.1f)
{
	const float Goal = std::min(1.f, std::max(Least, Reach));
	const float Step = PerSecond * std::max(0.f, DeltaTime);
	return Goal > Share ? std::min(Goal, Share + Step) : std::max(Goal, Share - Step);
}

/** Whether each of the crowd is seen, a few looked at in turn, and who is on his way. */
class FWatch
{
public:
	void Resize(std::size_t Count) { People.resize(Count); }
	std::size_t Num() const { return People.size(); }
	/** The next one to look at. */
	std::size_t Next()
	{
		Turn = Turn + 1 < People.size() ? Turn + 1 : 0;
		return Turn;
	}
	void Saw(std::size_t Who, bool bSeen, bool bNear, bool bClose, double Now)
	{
		FOne& One = People[Who];
		One.bNear = bSeen && bNear;
		One.bClose = One.bNear && bClose;
		if (bSeen)
		{
			One.SeenAt = Now;
			One.SentAt = -1000.0;
		}
	}
	void Sent(std::size_t Who, double Now)
	{
		People[Who].SentAt = Now;
		People[Who].bNear = false;
		People[Who].bClose = false;
	}
	/** Put before him at once. */
	void PutNear(std::size_t Who, double Now)
	{
		People[Who].SeenAt = Now;
		People[Who].bNear = true;
	}
	/** The player looks elsewhere now: he is on his way to nowhere that counts. */
	void GiveUp(std::size_t Who) { People[Who].SentAt = -1000.0; }
	/** Put somewhere else by others: what was known of him is not. */
	void Forget(std::size_t Who) { People[Who] = FOne(); }

	bool IsOnHisWay(std::size_t Who, double Now, const FSettings& S) const { return Now - People[Who].SentAt < static_cast<double>(S.OnHisWay); }
	/** bAnybody: he has just come, nothing he saw counts but the street before him. */
	bool MayTake(std::size_t Who, double Now, const FSettings& S, bool bAnybody = false) const
	{
		return bAnybody ? !People[Who].bNear : !IsOnHisWay(Who, Now, S) && !People[Who].bNear && Now - People[Who].SeenAt > static_cast<double>(S.Unseen);
	}
	int CountNear() const
	{
		return static_cast<int>(std::count_if(People.begin(), People.end(), [](const FOne& One) { return One.bNear; }));
	}
	int CountClose() const
	{
		return static_cast<int>(std::count_if(People.begin(), People.end(), [](const FOne& One) { return One.bClose; }));
	}
	/** As many whole bodies before him as the picture can draw at its pace. */
	bool IsFull(const FSettings& S) const { return S.Full > 0 && (CountClose() >= S.Full || CountNear() >= S.FullNear); }
	/** Is there room for one more in the street he looks at? */
	bool IsShort(double Now, const FSettings& S) const { return CountNear() + CountOnTheirWay(Now, S) < S.Wanted && !IsFull(S); }
	/** May he be put elsewhere to leave room: nobody has seen him for a while, sent there or not. */
	bool MayGoElsewhere(std::size_t Who, double Now, const FSettings& S) const
	{
		return !People[Who].bNear && Now - People[Who].SeenAt > static_cast<double>(S.Unseen);
	}
	int CountOnTheirWay(double Now, const FSettings& S) const
	{
		int Count = 0;
		for (std::size_t Who = 0; Who < People.size(); ++Who)
		{
			Count += IsOnHisWay(Who, Now, S) ? 1 : 0;
		}
		return Count;
	}

private:
	struct FOne
	{
		double SeenAt = -1000.0;
		double SentAt = -1000.0;
		bool bNear = false;
		bool bClose = false;
	};
	std::vector<FOne> People;
	std::size_t Turn = 0;
};
} // namespace GTPPassBy
