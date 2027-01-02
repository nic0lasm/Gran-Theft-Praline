#pragma once

// Walking decisions of the pedestrians: a graph of walkway edges and the rules a
// walker follows on it. No Unreal types, so tools/pedestrians/walk_sim checks it
// on the real walkways outside the editor (same approach as GTPDriveLogic.h).
// Units: centimetres and seconds, x east and y south as in Unreal.

#include <algorithm>
#include <cmath>
#include <cstdint>
#include <functional>
#include <queue>
#include <utility>
#include <vector>

namespace GTPWalk
{
struct FPoint
{
	float X = 0.f;
	float Y = 0.f;
};

inline float Distance(const FPoint& A, const FPoint& B)
{
	return std::sqrt((A.X - B.X) * (A.X - B.X) + (A.Y - B.Y) * (A.Y - B.Y));
}

/** Small deterministic generator, so a run can be repeated exactly. */
struct FRng
{
	uint32_t State = 2463534242u;

	explicit FRng(uint32_t Seed = 1u) : State(Seed ? Seed : 1u) {}

	uint32_t NextU32()
	{
		State ^= State << 13;
		State ^= State >> 17;
		State ^= State << 5;
		return State;
	}

	/** [0, 1) */
	float Next() { return (NextU32() >> 8) * (1.0f / 16777216.0f); }

	float Range(float Min, float Max) { return Min + (Max - Min) * Next(); }
};

enum class EKind : int
{
	Sidewalk = 0,
	Pedestrian = 1,
	Crossing = 2,
	Join = 3
};

struct FEdge
{
	int NodeA = -1;
	int NodeB = -1;
	EKind Kind = EKind::Sidewalk;
	/** Width the walker may spread over (cm). */
	float Width = 200.f;
	/** +1: the facade is on the left of the walking direction A to B, -1 on the right, 0 none. */
	int FacadeSide = 0;
	std::vector<FPoint> Points;
	std::vector<float> Cumulative; // distance from Points[0] to each point
	float Length = 0.f;
};

struct FGraph
{
	std::vector<FEdge> Edges;
	std::vector<std::vector<int>> NodeEdges;
	/** By edge and end (2 * edge, + 1 for the B end), once FindKerbs has run: how far before that end the kerb is (cm). */
	std::vector<float> KerbBack;
	/** By node, once GTPRoadSide::MoveKerbs has run: it is in the middle of a road. */
	std::vector<char> MidRoad;
	/** By end of a walkway, as KerbBack: 1 where it lies in the road all along, so that nobody waits at it for a next crossing without a light. */
	std::vector<char> NoKerb;
	/** Places people walk to (nodes), once FindGoals has run, and for each of them the way left from every node (cm). */
	std::vector<int> Goals;
	std::vector<float> ToGoal;

	float WayLeft(int Goal, int Node) const { return ToGoal[static_cast<size_t>(Goal) * NodeEdges.size() + static_cast<size_t>(Node)]; }

	/** How far before the end he walks to the road begins; 0 when that end is a kerb, or not looked for. */
	float KerbBefore(int Edge, bool bForward) const
	{
		const size_t End = static_cast<size_t>(Edge) * 2 + (bForward ? 1 : 0);
		return End < KerbBack.size() ? KerbBack[End] : 0.f;
	}

	/** Is there a kerb at the end he walks to, or does this walkway lie in the road all along? */
	bool HasKerb(int Edge, bool bForward) const
	{
		const size_t End = static_cast<size_t>(Edge) * 2 + (bForward ? 1 : 0);
		return End >= NoKerb.size() || NoKerb[End] == 0;
	}

	/** Computes lengths and the edges of each node; call once after filling Edges. */
	void Finalize()
	{
		int Nodes = 0;
		for (FEdge& E : Edges)
		{
			E.Cumulative.assign(E.Points.size(), 0.f);
			for (size_t i = 1; i < E.Points.size(); ++i)
			{
				E.Cumulative[i] = E.Cumulative[i - 1] + Distance(E.Points[i - 1], E.Points[i]);
			}
			E.Length = E.Cumulative.empty() ? 0.f : E.Cumulative.back();
			Nodes = std::max(Nodes, std::max(E.NodeA, E.NodeB) + 1);
		}
		NodeEdges.assign(Nodes, {});
		for (size_t i = 0; i < Edges.size(); ++i)
		{
			if (Edges[i].NodeA == Edges[i].NodeB && Edges[i].Points.size() > 1 && Edges[i].Length <= 0.f)
			{
				continue; // taken out (GTPRoadway::TakeOffLanes): it keeps its number and leads nowhere
			}
			NodeEdges[Edges[i].NodeA].push_back(static_cast<int>(i));
			if (Edges[i].NodeB != Edges[i].NodeA)
			{
				NodeEdges[Edges[i].NodeB].push_back(static_cast<int>(i));
			}
		}
	}

	bool IsValidEdge(int Edge) const { return Edge >= 0 && Edge < static_cast<int>(Edges.size()) && Edges[Edge].Length > 1.f; }
};

/** Do AB and CD cross? OutT: where along AB, 0 to 1. */
inline bool SegmentsCross(const FPoint& A, const FPoint& B, const FPoint& C, const FPoint& D, float& OutT)
{
	const float Rx = B.X - A.X, Ry = B.Y - A.Y, Sx = D.X - C.X, Sy = D.Y - C.Y;
	const float Den = Rx * Sy - Ry * Sx;
	if (std::fabs(Den) < 1e-3f)
	{
		return false;
	}
	const float T = ((C.X - A.X) * Sy - (C.Y - A.Y) * Sx) / Den;
	const float U = ((C.X - A.X) * Ry - (C.Y - A.Y) * Rx) / Den;
	OutT = T;
	return T >= 0.f && T <= 1.f && U >= 0.f && U <= 1.f;
}

/**
 * Many walkways do not end at the kerb of the street they meet but in the middle of its roadway (a pedestrian street
 * ends on the axis of the next one). The kerb is then where they cross the pavement of that street, within Reach of
 * their end: written in KerbBack for each end that a crossing leaves from. Call once, after Finalize.
 */
inline void FindKerbs(FGraph& G, float Reach = 1200.f)
{
	G.KerbBack.assign(G.Edges.size() * 2, 0.f);
	for (size_t Id = 0; Id < G.Edges.size(); ++Id)
	{
		const FEdge& E = G.Edges[Id];
		if (E.Kind == EKind::Crossing || E.Points.size() < 2 || E.Length <= 1.f)
		{
			continue;
		}
		for (int End = 0; End < 2; ++End)
		{
			const int Node = End ? E.NodeB : E.NodeA;
			bool bCrossing = false;
			for (const int Other : G.NodeEdges[Node])
			{
				bCrossing |= G.Edges[Other].Kind == EKind::Crossing;
			}
			if (!bCrossing)
			{
				continue;
			}
			const FPoint& Tip = End ? E.Points.back() : E.Points.front();
			float Back = 0.f;
			for (const FEdge& Pavement : G.Edges)
			{
				if (&Pavement == &E || Pavement.Kind != EKind::Sidewalk || Pavement.Points.size() < 2)
				{
					continue;
				}
				for (size_t j = 1; j < Pavement.Points.size(); ++j)
				{
					const FPoint& C = Pavement.Points[j - 1];
					const FPoint& D = Pavement.Points[j];
					const float Far = Reach + Distance(C, D);
					if (std::fabs(C.X - Tip.X) > Far || std::fabs(C.Y - Tip.Y) > Far)
					{
						continue;
					}
					for (size_t i = 1; i < E.Points.size(); ++i)
					{
						float T = 0.f;
						if (SegmentsCross(E.Points[i - 1], E.Points[i], C, D, T))
						{
							const float At = E.Cumulative[i - 1] + T * (E.Cumulative[i] - E.Cumulative[i - 1]);
							const float FromTip = End ? E.Length - At : At;
							if (FromTip <= std::min(Reach, E.Length * 0.5f))
							{
								Back = std::max(Back, FromTip);
							}
						}
					}
				}
			}
			G.KerbBack[Id * 2 + End] = Back;
		}
	}
}

/** Where a node is. Only for a node some edge ends at. */
inline FPoint NodePlace(const FGraph& G, int Node)
{
	for (const int Id : G.NodeEdges[Node])
	{
		const FEdge& E = G.Edges[Id];
		if (!E.Points.empty())
		{
			return E.NodeA == Node ? E.Points.front() : E.Points.back();
		}
	}
	return FPoint();
}

/** What an edge counts for on somebody's way (cm): a road is crossed when the way asks for it, not for a change. */
inline float WayCost(const FEdge& E)
{
	return E.Kind == EKind::Crossing ? E.Length * 2.f + 1500.f : E.Length;
}

/** No way from there. */
constexpr float NoWay = 1e9f;

/**
 * Picks up to Count places of the walkways, far from one another, and works out the way to each of them from
 * everywhere: people walk to one of these, then to another, instead of drawing a direction at every corner (they
 * crossed the street and came back, 27 turns back an hour each). Call once, after Finalize.
 */
inline void FindGoals(FGraph& G, int Count = 48)
{
	G.Goals.clear();
	G.ToGoal.clear();
	const size_t Nodes = G.NodeEdges.size();
	std::vector<FPoint> Places(Nodes);
	std::vector<float> Nearest(Nodes, -1.f);
	int Next = -1;
	// Never the end of a way that leads nowhere else: who goes there has to turn round. Those ends are taken off one
	// after the other until each corner left has two ways at least.
	std::vector<int> Ways(Nodes, 0);
	std::vector<int> Ends;
	for (size_t Node = 0; Node < Nodes; ++Node)
	{
		for (const int Id : G.NodeEdges[Node])
		{
			Ways[Node] += G.IsValidEdge(Id) && G.Edges[Id].NodeA != G.Edges[Id].NodeB ? 1 : 0;
		}
		if (Ways[Node] == 1)
		{
			Ends.push_back(static_cast<int>(Node));
		}
	}
	while (!Ends.empty())
	{
		const int End = Ends.back();
		Ends.pop_back();
		Ways[End] = 0;
		for (const int Id : G.NodeEdges[End])
		{
			const int Other = G.Edges[Id].NodeA == End ? G.Edges[Id].NodeB : G.Edges[Id].NodeA;
			if (G.IsValidEdge(Id) && Ways[Other] > 0 && --Ways[Other] == 1)
			{
				Ends.push_back(Other);
			}
		}
	}
	for (size_t Node = 0; Node < Nodes; ++Node)
	{
		for (const int Id : G.NodeEdges[Node])
		{
			const EKind Kind = G.Edges[Id].Kind;
			if (Ways[Node] > 1 && G.IsValidEdge(Id) && (Kind == EKind::Sidewalk || Kind == EKind::Pedestrian))
			{
				Places[Node] = NodePlace(G, static_cast<int>(Node));
				Nearest[Node] = NoWay;
				Next = Next < 0 ? static_cast<int>(Node) : Next;
				break;
			}
		}
	}
	using FReached = std::pair<float, int>;
	while (Next >= 0 && static_cast<int>(G.Goals.size()) < Count)
	{
		const int Goal = Next;
		const size_t Row = G.Goals.size() * Nodes;
		G.Goals.push_back(Goal);
		G.ToGoal.resize(Row + Nodes, NoWay);
		G.ToGoal[Row + static_cast<size_t>(Goal)] = 0.f;
		std::priority_queue<FReached, std::vector<FReached>, std::greater<FReached>> Open;
		Open.push({0.f, Goal});
		while (!Open.empty())
		{
			const FReached At = Open.top();
			Open.pop();
			if (At.first > G.ToGoal[Row + static_cast<size_t>(At.second)])
			{
				continue;
			}
			for (const int Id : G.NodeEdges[At.second])
			{
				const FEdge& E = G.Edges[Id];
				const int Other = E.NodeA == At.second ? E.NodeB : E.NodeA;
				const float Way = At.first + WayCost(E);
				if (G.IsValidEdge(Id) && Way < G.ToGoal[Row + static_cast<size_t>(Other)])
				{
					G.ToGoal[Row + static_cast<size_t>(Other)] = Way;
					Open.push({Way, Other});
				}
			}
		}
		// The next one: the place furthest from those picked so far.
		Next = -1;
		float Furthest = 1500.f;
		for (size_t Node = 0; Node < Nodes; ++Node)
		{
			if (Nearest[Node] < 0.f)
			{
				continue;
			}
			Nearest[Node] = std::min(Nearest[Node], Distance(Places[Node], Places[static_cast<size_t>(Goal)]));
			if (Nearest[Node] > Furthest)
			{
				Furthest = Nearest[Node];
				Next = static_cast<int>(Node);
			}
		}
	}
}

/** Position and heading at distance S along an edge from its A end. */
inline void SampleEdge(const FEdge& E, float S, FPoint& OutPos, FPoint& OutDir)
{
	S = std::max(0.f, std::min(S, E.Length));
	size_t i = 1;
	while (i + 1 < E.Points.size() && E.Cumulative[i] < S)
	{
		++i;
	}
	const FPoint& A = E.Points[i - 1];
	const FPoint& B = E.Points[i];
	const float Seg = std::max(1e-3f, E.Cumulative[i] - E.Cumulative[i - 1]);
	const float T = std::max(0.f, std::min(1.f, (S - E.Cumulative[i - 1]) / Seg));
	OutPos = {A.X + (B.X - A.X) * T, A.Y + (B.Y - A.Y) * T};
	OutDir = {(B.X - A.X) / Seg, (B.Y - A.Y) / Seg};
}

struct FSettings
{
	float WalkSpeed = 140.f;        // cm/s, a relaxed walk
	float WalkSpeedSpread = 0.2f;   // +/- fraction between people
	float FleeSpeedScale = 2.3f;    // a run
	float FleeSeconds = 4.f;
	// Who runs looks FleeLook ahead along the streets, both ways, takes the one that keeps him furthest from what he
	// runs from, looks again twice a second, and stands and watches it when every way goes through it (FleeHow).
	// false: away from it at the first step only, whatever the street does after it.
	bool bFleeWise = false;
	float FleeLook = 1800.f;
	float FleeThrough = 250.f;      // a way that comes this near it goes through it
	float PauseChancePerSecond = 0.012f; // stops to look at a window, on walkways only
	float PauseMin = 2.f;
	float PauseMax = 6.f;
	float PhoneShare = 0.3f;        // part of the pauses spent on the phone, the rest looking at a window
	// People who know where they go (FGraph::Goals, by FindGoals): they walk there and on to another place, keep to
	// their side of the walkway from one street to the next, walk up to a window before they stop at it, and start and
	// speed up over a step or two. false: a direction drawn at every corner, a new side each time, as before.
	bool bPurpose = false;
	float GoalMin = 8000.f;         // a new place to go to is this far at least by the way, and this far at most (cm)
	float GoalMax = 60000.f;
	float KeepRightShare = 0.8f;    // part of the people who keep to the right of a walkway
	float PaceUpSeconds = 0.6f;     // from standing to walking
	// And he stops over a step, he is not stopped: slower as he comes to his place at a kerb, and one more step when
	// something makes him stand. false: from his pace to nothing in one frame.
	bool bBrake = false;
	float BrakeSeconds = 0.6f;      // from walking to standing (45 to 50 cm, as in the recorded stops)
	float CrossingWaitMax = 7.f;    // after that they cross anyway: cars give way to people
	// People cross a road with cars on it in groups, as at a pedestrian light: they step onto a crossing during the
	// first CrossingWalkSeconds of every CrossingCycleSeconds, and wait at the kerb for the rest (each crossing has
	// its own clock). 0 = no such phases. One by one, a steady flow of people never lets a waiting car go.
	float CrossingCycleSeconds = 0.f;
	float CrossingWalkSeconds = 8.f;
	// Those who wait stand apart on the pavement they come by (FWaitRoom): WaitRows rows, the first WaitFirstRow before
	// the kerb, the others WaitRowGap behind one another, as many side by side as fit WaitSideGap apart. When these
	// places are taken people go another way. The caller gives Step the room, or they all stand on the end of it.
	int WaitRows = 3;
	float WaitFirstRow = 80.f;
	float WaitRowGap = 85.f;
	float WaitSideGap = 80.f;
	// What a car is to a crossing (LookAtCar): one whose way goes over it and whose front is within CrossingCarNear
	// of it is "near", stopped or not; one that will be on it within CrossingCarSeconds at its speed, or that rolls
	// over it, is "dangerous". Slower than CrossingCarFastSpeed it is seen as one that can still stop.
	float CrossingCarNear = 1200.f;
	float CrossingCarSeconds = 3.f;
	float CrossingCarFastSpeed = 150.f;
	float CrossingCarSide = 150.f;  // the car's way may miss the ends of the crossing by this much and still count (cm)
	float LateralSpeed = 60.f;      // cm/s sideways drift to the chosen line
	// A car standing in the way (AvoidBox): seen CarLookAhead in front, passed CarMargin clear of its body; with no
	// room on either side the walker waits CarWaitSeconds and turns back.
	float CarLookAhead = 350.f;
	float CarMargin = 45.f;
	float CarWaitSeconds = 4.f;
	bool bLeaveCar = true;         // against a car, whoever does not walk into it walks on
	// The driver of a car waits for whoever is in front of it, who stands there because the car is in his way: once he has
	// stood CarOutSeconds he steps out of its way (StepOutOfWay) and lets it go. 0: he stays.
	float CarOutSeconds = 2.5f;
	float CarOutAhead = 800.f;      // in front of a car: this near its nose (cm)
	float CarOutSide = 65.f;        // where he stands then, this far from its flank
	float CarOutWay = 170.f;        // and from the middle of the car: a driver waits for whoever is under 150 (GTPPersonAhead), however narrow his car
	float CarOutLeast = 40.f;       // from its flank, where another car leaves no more
	float CarOutClear = 2.f;        // he comes back once no car has stood behind him for so long
	float CarOutMost = 40.f;        // or after that
	float CarOutStill = 0.f;        // beside a car that waits for something else, he goes round it after that long (GTPRoundCar, the caller's); 0: he waits with it
	float CarComesAhead = 250.f;    // nobody walks this near the nose of a car that comes on (FCarBox::bComes), and who is there steps out at once
	float CarComesKerb = 600.f;     // and nobody steps off the kerb before it, this near its nose (LookAtCarThatComes); 0: they do
	float CarTouch = 20.f;          // no step, sideways or to a place at the kerb, takes a walker this near its body (HoldOutOfCar)
	// A car coming fast at somebody (InTheWay, Dodge): he gets out of its way. Seen DodgeSeconds before its front
	// reaches him and never further than DodgeReach; "out of its way" is DodgeClear from its flank. Each person takes
	// between DodgeReactMin and DodgeReactMax to move, then leaps sideways at DodgeSideSpeed or runs along his walkway,
	// whichever is sooner out. DodgeCarSpeed: from this speed on the player's car is one (under it, it knocks nobody
	// down); DodgeTrafficSpeed: the same for the other cars, which pass people on the pavement all day long.
	float DodgeCarSpeed = 400.f;
	float DodgeTrafficSpeed = 1100.f;
	float DodgeSeconds = 1.5f;
	float DodgeReach = 3500.f;
	float DodgeClear = 70.f;
	float DodgeSideSpeed = 300.f;
	float DodgeBeyond = 60.f;       // a leap may end this far off the walkway (cm), as those who wait at a kerb stand
	float DodgeReactMin = 0.1f;
	float DodgeReactMax = 0.45f;
	// One in eight looks elsewhere and sees it late: with a car driven straight at a crowd a few are still run over.
	float DodgeSlowShare = 0.125f;
	float DodgeSlowMin = 0.7f;
	float DodgeSlowMax = 1.2f;
	float CrossingWeight = 0.4f;    // relative chance to take a crossing at a junction
	float GroupChance = 0.25f;      // chance that a new person is half of a pair walking together
	float GroupGap = 70.f;          // the follower walks this far behind its partner (cm)
	float GroupSide = 80.f;         // ...and this far beside (cm)
	float SeparationDistance = 90.f; // people closer than this step sideways round each other (cm)
	float SeparationNudge = 70.f;   // how far sideways (cm)
	// Panic spreads from person to person (herd), a few steps only.
	float PanicRadius = 700.f;
	float PanicChance = 0.65f;
	int PanicMaxGeneration = 2;
	// Far from a shot or a crash people stop and look.
	float GawkChance = 0.6f;
	float GawkMin = 4.f;
	float GawkMax = 9.f;
};

enum class EPause : int
{
	None = 0,
	Window = 1, // faces the facade
	Phone = 2,  // stands where it is
	Gawk = 3,   // stands and looks at an event (a crash, a fight, a shot far away)
	HandsUp = 4 // stands, hands up, facing an armed threat (until released)
};

struct FWalker
{
	int Edge = -1;
	bool bForward = true; // true: from NodeA to NodeB
	float S = 0.f;        // distance walked on the edge in the walking direction
	float SpeedScale = 1.f;
	float Lateral = 0.f;  // sideways offset from the walkway line (cm, + = left of the direction)
	float LateralTarget = 0.f;
	float Pause = 0.f;
	EPause PauseKind = EPause::None;
	float CrossingWait = 0.f;
	/** The way he has chosen beyond the node AheadNode, before he is there (LookAhead); -1: not yet. */
	int Ahead = -1;
	int AheadNode = -1;
	/** His place among those who wait for a crossing (FWaitRoom) and the end of the walkway it is at; -1: none. */
	int WaitSlot = -1;
	int WaitEnd = -1;
	/** 0..1: how much of his sideways offset he keeps by the kerb he waits at, as Unfade. */
	float WaitHold = 0.f;
	/** He left the kerb already: the crossing he comes to is not one to wait at. */
	bool bOnRoad = false;
	float FleeTimeLeft = 0.f;
	FPoint Threat;
	/** 0 = frightened by the event itself, n = caught the panic from somebody of generation n - 1. */
	int Generation = 0;
	/** Seconds spent standing in front of a car with no way round it (AvoidBox). */
	float BlockedTime = 0.f;
	/** Seconds spent held back from a car's body (HoldOutOfCar). */
	float HeldTime = 0.f;
	/** Seconds spent standing on the road because of a car (AvoidBox, HoldOutOfCar), forgotten slowly as he walks. */
	float AtCarTime = 0.f;
	/** Stepping out of the way of the car that waits for him, then standing there (StepOutOfWay). */
	bool bOut = false;
	/** So far from his place on the walkway (cm), and where he goes; he walks back to it afterwards (Step). */
	FPoint Out;
	FPoint OutTo;
	float OutTime = 0.f;
	float OutClear = 0.f;
	/** Leaping out of a car's way, then standing aside until it has passed (Dodge): seconds left. */
	float DodgeTimeLeft = 0.f;
	/** Seconds before he reacts to the car coming at him; 0 once he has, negative while no car comes at him. */
	float DodgeReact = -1.f;
	/** 0..1: how much of his sideways offset he keeps at the ends of his edge, where it otherwise fades (EdgeFade). */
	float Unfade = 0.f;
	/** Lying on the ground, run over: seconds left (the caller keeps it up while the body lies). No leap. */
	float Down = 0.f;
	/** With FSettings::bPurpose. Where he goes (FGraph::Goals), -1: not chosen yet. */
	int Goal = -1;
	/** His line on every walkway, -1 (its right edge) to 1 (its left edge). */
	float Lane = 0.f;
	/** 0..1 of his speed: he starts from standing over FSettings::PaceUpSeconds. */
	float Pace = 1.f;
	/** 0..1 of his speed: he lets somebody pass (GTPWalkFlow.h), and for how long he has. */
	float Yield = 1.f;
	float Given = 0.f;
	/** 0..1 of his speed, for who has a body near the player: his place waits for the body held up by others (GTPBodySpace.h). */
	float Among = 1.f;
	/** On his way to the side of the walkway to stop there: how he will stand, and how long. */
	EPause PauseAhead = EPause::None;
	float PauseAheadSeconds = 0.f;
	/**
	 * Round a corner he keeps his line: at the end he came from and at the end he walks to, the way his sideways offset
	 * points there (the middle between the lefts of the two walkways) and how much of it he keeps (0: he is on the node).
	 */
	FPoint InSide;
	FPoint OutSide;
	float InKeep = 0.f;
	float OutKeep = 0.f;
	/** On the outside of a bend his own way is this much longer than the walkway's line: he goes along it slower by as much. */
	float Stretch = 1.f;
};

/**
 * The sideways offset of a walker fades out over the last metres of an edge, so that walkers meet at the nodes
 * whatever the angle between two edges (no jump at a corner). 1 = whole offset, 0 = on the line.
 */
inline float EdgeFade(const FEdge& E, float S)
{
	const float Ramp = 300.f;
	return std::max(0.f, std::min(1.f, std::min(S, E.Length - S) / Ramp));
}

inline int NodeAhead(const FGraph& G, const FWalker& W)
{
	const FEdge& E = G.Edges[W.Edge];
	return W.bForward ? E.NodeB : E.NodeA;
}

inline void PickLateral(const FGraph& G, FWalker& W, FRng& Rng)
{
	const float Half = G.Edges[W.Edge].Width * 0.5f;
	W.LateralTarget = Rng.Range(-Half, Half);
}

/** Draws the line he keeps on every walkway, and puts him on it. */
inline void PickLane(const FGraph& G, FWalker& W, FRng& Rng, const FSettings& S)
{
	W.Lane = Rng.Next() < S.KeepRightShare ? -Rng.Range(0.1f, 0.9f) : Rng.Range(-0.1f, 0.8f);
	W.Lateral = W.LateralTarget = W.Lane * G.Edges[W.Edge].Width * 0.5f;
}

/** Turns him round where he stands: left and right swap with the direction, so that he keeps the same spot. */
inline void Reverse(const FGraph& G, FWalker& W)
{
	W.S = G.Edges[W.Edge].Length - W.S;
	W.bForward = !W.bForward;
	W.Lateral = -W.Lateral;
	W.LateralTarget = -W.LateralTarget;
	std::swap(W.InKeep, W.OutKeep);
	std::swap(W.InSide, W.OutSide);
	W.InSide = {-W.InSide.X, -W.InSide.Y};
	W.OutSide = {-W.OutSide.X, -W.OutSide.Y};
}

/** Edge to take at Node after arriving by FromEdge (turning back only at a dead end). */
inline int ChooseNext(const FGraph& G, int Node, int FromEdge, FRng& Rng, const FSettings& S,
	bool bFleeing = false, const FPoint& Threat = FPoint())
{
	const std::vector<int>& Options = G.NodeEdges[Node];
	float Total = 0.f;
	std::vector<float> Weights(Options.size(), 0.f);
	int Best = -1;
	float BestDistance = -1.f;
	for (size_t i = 0; i < Options.size(); ++i)
	{
		const int Id = Options[i];
		if (Id == FromEdge || !G.IsValidEdge(Id))
		{
			continue;
		}
		const FEdge& E = G.Edges[Id];
		const FPoint FarPoint = E.NodeA == Node ? E.Points.back() : E.Points.front();
		if (bFleeing)
		{
			const float D = Distance(FarPoint, Threat);
			if (D > BestDistance)
			{
				BestDistance = D;
				Best = Id;
			}
			continue;
		}
		Weights[i] = E.Kind == EKind::Crossing ? S.CrossingWeight : 1.f;
		Total += Weights[i];
	}
	if (bFleeing && Best >= 0)
	{
		return Best;
	}
	if (Total <= 0.f)
	{
		return G.IsValidEdge(FromEdge) ? FromEdge : -1;
	}
	float Pick = Rng.Next() * Total;
	for (size_t i = 0; i < Options.size(); ++i)
	{
		Pick -= Weights[i];
		if (Weights[i] > 0.f && Pick <= 0.f)
		{
			return Options[i];
		}
	}
	for (size_t i = Options.size(); i-- > 0;)
	{
		if (Weights[i] > 0.f)
		{
			return Options[i];
		}
	}
	return -1;
}

/** The way an edge leaves Node (unit), over its first metres. */
inline FPoint LeavingWay(const FEdge& E, int Node, float Over = 150.f)
{
	const bool bForward = E.NodeA == Node;
	FPoint From, To, Unused;
	SampleEdge(E, bForward ? 0.f : E.Length, From, Unused);
	SampleEdge(E, bForward ? std::min(Over, E.Length) : std::max(0.f, E.Length - Over), To, Unused);
	const float Long = std::max(1e-3f, Distance(From, To));
	return {(To.X - From.X) / Long, (To.Y - From.Y) / Long};
}

/**
 * Makes one corner of the ends of walkways that lie within Reach (cm) of each other: the file has several for one
 * corner, some a hand apart with a tiny walkway between them and some not joined at all. The ends move to that corner
 * and the tiny walkways are left out (they keep their number, with no length). Call right after Finalize, before
 * JoinNear. Returns how many corners were taken into another.
 */
inline int MergeNear(FGraph& G, float Reach = 100.f)
{
	const size_t Nodes = G.NodeEdges.size();
	std::vector<int> Into(Nodes, -1);
	std::vector<FPoint> Places(Nodes);
	std::vector<int> Order;
	for (size_t Node = 0; Node < Nodes; ++Node)
	{
		if (!G.NodeEdges[Node].empty())
		{
			Places[Node] = NodePlace(G, static_cast<int>(Node));
			Order.push_back(static_cast<int>(Node));
		}
	}
	std::sort(Order.begin(), Order.end(), [&Places](int A, int B) { return Places[static_cast<size_t>(A)].X < Places[static_cast<size_t>(B)].X; });
	int Merged = 0;
	for (size_t i = 0; i < Order.size(); ++i)
	{
		const size_t Node = static_cast<size_t>(Order[i]);
		if (Into[Node] >= 0)
		{
			continue;
		}
		Into[Node] = Order[i];
		for (size_t j = i + 1; j < Order.size() && Places[static_cast<size_t>(Order[j])].X - Places[Node].X < Reach; ++j)
		{
			const size_t Other = static_cast<size_t>(Order[j]);
			if (Into[Other] < 0 && Distance(Places[Node], Places[Other]) < Reach)
			{
				Into[Other] = Order[i];
				++Merged;
			}
		}
	}
	for (FEdge& E : G.Edges)
	{
		if (E.Points.size() < 2)
		{
			continue;
		}
		const float Before = E.Length;
		E.NodeA = Into[static_cast<size_t>(E.NodeA)];
		E.NodeB = Into[static_cast<size_t>(E.NodeB)];
		E.Points.front() = Places[static_cast<size_t>(E.NodeA)];
		E.Points.back() = Places[static_cast<size_t>(E.NodeB)];
		if (E.NodeA == E.NodeB && Before < 4.f * Reach)
		{
			E.Points = {E.Points.front(), E.Points.back()};
		}
	}
	G.Finalize();
	// Many crossings are there twice, one on the other: who took the first over the street took the second back.
	for (const std::vector<int>& Around : G.NodeEdges)
	{
		for (size_t i = 0; i < Around.size(); ++i)
		{
			for (size_t j = i + 1; j < Around.size(); ++j)
			{
				const FEdge& Kept = G.Edges[static_cast<size_t>(Around[i])];
				FEdge& Twin = G.Edges[static_cast<size_t>(Around[j])];
				const bool bSameEnds = (Kept.NodeA == Twin.NodeA && Kept.NodeB == Twin.NodeB) || (Kept.NodeA == Twin.NodeB && Kept.NodeB == Twin.NodeA);
				if (Around[i] != Around[j] && bSameEnds && Kept.Kind == Twin.Kind && Kept.Length > 1.f && std::fabs(Kept.Length - Twin.Length) < Reach)
				{
					Twin.Points = {Twin.Points.front(), Twin.Points.front()};
					Twin.Length = 0.f;
				}
			}
		}
	}
	G.Finalize();
	return Merged;
}

/**
 * Makes a corner of the place where a walkway goes past the end of another within Reach (cm) without being joined to
 * it: people went on to the end of the street and came back to turn there. Call after MergeNear, before JoinNear.
 * Returns how many such corners were made.
 */
inline int SplitNear(FGraph& G, float Reach = 100.f)
{
	int Made = 0;
	const int Nodes = static_cast<int>(G.NodeEdges.size());
	for (int Node = 0; Node < Nodes; ++Node)
	{
		if (std::none_of(G.NodeEdges[static_cast<size_t>(Node)].begin(), G.NodeEdges[static_cast<size_t>(Node)].end(), [&G](int Id) { return G.IsValidEdge(Id); }))
		{
			continue;
		}
		const FPoint At = NodePlace(G, Node);
		// The pieces added on the way are looked at too, each for the nodes that come after.
		for (size_t Id = 0; Id < G.Edges.size(); ++Id)
		{
			const FEdge& E = G.Edges[Id];
			if (E.Length < 4.f * Reach || (E.Kind != EKind::Sidewalk && E.Kind != EKind::Pedestrian) || E.NodeA == Node || E.NodeB == Node)
			{
				continue;
			}
			float Along = 0.f, Nearest = Reach;
			size_t After = 0;
			for (size_t P = 1; P < E.Points.size(); ++P)
			{
				const FPoint& A = E.Points[P - 1];
				const FPoint& B = E.Points[P];
				if (std::min(A.X, B.X) > At.X + Reach || std::max(A.X, B.X) < At.X - Reach || std::min(A.Y, B.Y) > At.Y + Reach || std::max(A.Y, B.Y) < At.Y - Reach)
				{
					continue;
				}
				const float Long = Distance(A, B);
				if (Long < 1.f)
				{
					continue;
				}
				const float T = std::min(std::max(((At.X - A.X) * (B.X - A.X) + (At.Y - A.Y) * (B.Y - A.Y)) / (Long * Long), 0.f), 1.f);
				const float Away = Distance(At, FPoint{A.X + (B.X - A.X) * T, A.Y + (B.Y - A.Y) * T});
				if (Away < Nearest)
				{
					Nearest = Away;
					Along = E.Cumulative[P - 1] + Long * T;
					After = P;
				}
			}
			if (After == 0 || Along < 1.5f * Reach || Along > E.Length - 1.5f * Reach)
			{
				continue;
			}
			FEdge First = E, Second = E;
			First.NodeB = Node;
			First.Points.assign(E.Points.begin(), E.Points.begin() + static_cast<std::ptrdiff_t>(After));
			Second.NodeA = Node;
			Second.Points.assign(E.Points.begin() + static_cast<std::ptrdiff_t>(After), E.Points.end());
			// The line leads to the corner over a few steps: a point just before it would make an elbow of the last one.
			while (First.Points.size() > 1 && Distance(First.Points.back(), At) < 4.f * Reach)
			{
				First.Points.pop_back();
			}
			while (Second.Points.size() > 1 && Distance(Second.Points.front(), At) < 4.f * Reach)
			{
				Second.Points.erase(Second.Points.begin());
			}
			First.Points.push_back(At);
			Second.Points.insert(Second.Points.begin(), At);
			for (FEdge* Piece : {&First, &Second})
			{
				Piece->Cumulative.assign(Piece->Points.size(), 0.f);
				for (size_t P = 1; P < Piece->Points.size(); ++P)
				{
					Piece->Cumulative[P] = Piece->Cumulative[P - 1] + Distance(Piece->Points[P - 1], Piece->Points[P]);
				}
				Piece->Length = Piece->Cumulative.back();
			}
			G.Edges[Id] = First;
			G.Edges.push_back(Second);
			++Made;
		}
	}
	G.Finalize();
	return Made;
}

/**
 * Joins the walkways that end a step or two from each other without meeting (Gap, cm) where the way round is longer
 * than Round: left apart, people cross the street and come straight back to go on on the same pavement. Call before
 * FindKerbs and FindGoals. Returns how many were joined.
 */
inline int JoinNear(FGraph& G, float Gap = 300.f, float Round = 1000.f)
{
	const int Nodes = static_cast<int>(G.NodeEdges.size());
	std::vector<FPoint> Places(static_cast<size_t>(Nodes));
	std::vector<int> Order;
	for (int Node = 0; Node < Nodes; ++Node)
	{
		if (!G.NodeEdges[static_cast<size_t>(Node)].empty())
		{
			Places[static_cast<size_t>(Node)] = NodePlace(G, Node);
			Order.push_back(Node);
		}
	}
	std::sort(Order.begin(), Order.end(), [&Places](int A, int B) { return Places[static_cast<size_t>(A)].X < Places[static_cast<size_t>(B)].X; });
	// Is B within Round of A along the walkways?
	auto IsNear = [&G, Round](int A, int B)
	{
		std::vector<std::pair<int, float>> Reached{{A, 0.f}};
		for (size_t i = 0; i < Reached.size() && Reached.size() < 400; ++i)
		{
			const std::pair<int, float> At = Reached[i];
			for (const int Id : G.NodeEdges[static_cast<size_t>(At.first)])
			{
				const FEdge& E = G.Edges[static_cast<size_t>(Id)];
				const int Other = E.NodeA == At.first ? E.NodeB : E.NodeA;
				const float Way = At.second + E.Length;
				const auto Seen = std::find_if(Reached.begin(), Reached.end(), [&](const std::pair<int, float>& R) { return R.first == Other && R.second <= Way; });
				if (Way < Round && Seen == Reached.end())
				{
					if (Other == B)
					{
						return true;
					}
					Reached.push_back({Other, Way});
				}
			}
		}
		return false;
	};
	int Joined = 0;
	for (size_t i = 0; i < Order.size(); ++i)
	{
		for (size_t j = i + 1; j < Order.size() && Places[static_cast<size_t>(Order[j])].X - Places[static_cast<size_t>(Order[i])].X < Gap; ++j)
		{
			const int A = Order[i];
			const int B = Order[j];
			const float Apart = Distance(Places[static_cast<size_t>(A)], Places[static_cast<size_t>(B)]);
			if (Apart <= 1.5f || Apart >= Gap || IsNear(A, B))
			{
				continue;
			}
			FEdge E;
			E.Kind = EKind::Join;
			E.NodeA = A;
			E.NodeB = B;
			E.Width = 200.f;
			E.Points = {Places[static_cast<size_t>(A)], Places[static_cast<size_t>(B)]};
			E.Cumulative = {0.f, Apart};
			E.Length = Apart;
			const int Id = static_cast<int>(G.Edges.size());
			G.Edges.push_back(E);
			G.NodeEdges[static_cast<size_t>(A)].push_back(Id);
			G.NodeEdges[static_cast<size_t>(B)].push_back(Id);
			++Joined;
		}
	}
	return Joined;
}

/** The next edge of the shortest way from Node to a goal, never back by From (-1: any); -1 without one. */
inline int NextOnWay(const FGraph& G, int Goal, int Node, int From, float& OutLeft)
{
	int Best = -1;
	OutLeft = NoWay;
	for (const int Id : G.NodeEdges[Node])
	{
		const FEdge& E = G.Edges[Id];
		const int Other = E.NodeA == Node ? E.NodeB : E.NodeA;
		if (Id != From && Other != Node && G.IsValidEdge(Id) && WayCost(E) + G.WayLeft(Goal, Other) < OutLeft)
		{
			OutLeft = WayCost(E) + G.WayLeft(Goal, Other);
			Best = Id;
		}
	}
	return Best;
}

/** Does the way to a goal, by First from Node, come back within its first 25 m where he comes from (Back, unit)? */
inline bool ComesBack(const FGraph& G, int Goal, int Node, int First, const FPoint& Back)
{
	const FPoint Here = NodePlace(G, Node);
	FPoint At = Here;
	float Walked = 0.f;
	int Edge = First;
	int From = Node;
	for (int Step = 0; Step < 12 && Edge >= 0 && Walked < 2500.f; ++Step)
	{
		const FEdge& E = G.Edges[Edge];
		const bool bForward = E.NodeA == From;
		const float Most = std::min(E.Length, 2500.f - Walked);
		FPoint Unused;
		SampleEdge(E, bForward ? Most : E.Length - Most, At, Unused);
		Walked += Most;
		From = bForward ? E.NodeB : E.NodeA;
		float Left = 0.f;
		Edge = From == G.Goals[static_cast<size_t>(Goal)] ? -1 : NextOnWay(G, Goal, From, Edge, Left);
	}
	return (At.X - Here.X) * Back.X + (At.Y - Here.Y) * Back.Y > 0.35f * Distance(Here, At);
}

/**
 * The edge to take at Node after arriving by W.Edge for somebody who knows where he goes: the shortest way to his goal.
 * Once there, or when the shortest way would turn him round, he goes somewhere else, ahead of him if he can.
 * -1 when there is no such place (the caller draws a direction).
 */
inline int ChooseWay(const FGraph& G, FWalker& W, int Node, FRng& Rng, const FSettings& S)
{
	if (G.Goals.empty())
	{
		return -1;
	}
	const FPoint Back = LeavingWay(G.Edges[W.Edge], Node, 400.f);
	const FPoint Here = NodePlace(G, Node);
	for (int Try = 0; Try < 24; ++Try)
	{
		const bool bNew = W.Goal < 0;
		if (bNew)
		{
			W.Goal = std::min(static_cast<int>(G.Goals.size()) - 1, static_cast<int>(Rng.Next() * static_cast<float>(G.Goals.size())));
		}
		const float Left = G.WayLeft(W.Goal, Node);
		bool bGood = G.Goals[static_cast<size_t>(W.Goal)] != Node && Left < NoWay && (!bNew || (Left >= S.GoalMin && Left <= S.GoalMax));
		if (bGood && bNew && Try < 16)
		{
			const FPoint There = NodePlace(G, G.Goals[static_cast<size_t>(W.Goal)]);
			bGood = (There.X - Here.X) * Back.X + (There.Y - Here.Y) * Back.Y < 0.2f * Distance(Here, There);
		}
		float Shortest = NoWay;
		const int Best = bGood ? NextOnWay(G, W.Goal, Node, W.Edge, Shortest) : -1;
		if (Best >= 0)
		{
			const FEdge& From = G.Edges[W.Edge];
			const bool bRoundabout = Shortest > WayCost(From) + G.WayLeft(W.Goal, From.NodeA == Node ? From.NodeB : From.NodeA) + 1.f;
			if (!bRoundabout && (Try >= 20 || !ComesBack(G, W.Goal, Node, Best, Back)))
			{
				return Best;
			}
		}
		W.Goal = -1;
	}
	return -1;
}

/** Puts a walker at a random place on a walkway (not a crossing). False if the graph has none. */
inline bool Place(const FGraph& G, FWalker& W, FRng& Rng, const FSettings& S)
{
	std::vector<int> Candidates;
	for (size_t i = 0; i < G.Edges.size(); ++i)
	{
		const EKind K = G.Edges[i].Kind;
		if (G.IsValidEdge(static_cast<int>(i)) && (K == EKind::Sidewalk || K == EKind::Pedestrian))
		{
			Candidates.push_back(static_cast<int>(i));
		}
	}
	if (Candidates.empty())
	{
		return false;
	}
	W = FWalker();
	W.Edge = Candidates[std::min<size_t>(Candidates.size() - 1, static_cast<size_t>(Rng.Next() * Candidates.size()))];
	W.bForward = Rng.Next() < 0.5f;
	W.S = Rng.Range(0.f, G.Edges[W.Edge].Length);
	W.SpeedScale = 1.f + Rng.Range(-S.WalkSpeedSpread, S.WalkSpeedSpread);
	PickLateral(G, W, Rng);
	W.Lateral = W.LateralTarget;
	if (S.bPurpose)
	{
		PickLane(G, W, Rng, S);
	}
	return true;
}

/**
 * The left of an edge (walked from its A end) at distance S: that of the stretch he is on, turned towards the next one's
 * over the last steps before a bend and the first ones after it. Taken stretch by stretch it swung at every bend of a
 * walkway, and somebody 3 m off its line was somewhere else from one frame to the next (1.3 m away at worst).
 */
inline FPoint LeftOf(const FEdge& E, float S)
{
	auto Left = [&E](size_t Stretch) -> FPoint
	{
		const FPoint& A = E.Points[Stretch - 1];
		const FPoint& B = E.Points[Stretch];
		const float Long = std::max(1e-3f, Distance(A, B));
		return {(B.Y - A.Y) / Long, -(B.X - A.X) / Long};
	};
	size_t i = 1;
	while (i + 1 < E.Points.size() && E.Cumulative[i] < S)
	{
		++i;
	}
	const FPoint Own = Left(i);
	const float Reach = std::min(200.f, (E.Cumulative[i] - E.Cumulative[i - 1]) * 0.5f);
	const float ToNext = E.Cumulative[i] - S;
	const float FromLast = S - E.Cumulative[i - 1];
	const bool bNext = i + 1 < E.Points.size() && ToNext < Reach;
	if (!bNext && !(i > 1 && FromLast < Reach))
	{
		return Own;
	}
	const FPoint Other = Left(bNext ? i + 1 : i - 1);
	const float Part = std::max(0.f, std::min(1.f, 1.f - (bNext ? ToNext : FromLast) / std::max(Reach, 1.f)));
	const FPoint Sum = {Own.X + Other.X, Own.Y + Other.Y};
	const float Long = std::sqrt(Sum.X * Sum.X + Sum.Y * Sum.Y);
	const FPoint Bend = Long > 0.2f ? FPoint{Sum.X / Long, Sum.Y / Long} : FPoint();
	return {Own.X + (Bend.X - Own.X) * Part, Own.Y + (Bend.Y - Own.Y) * Part};
}

/** Position of a walker in the world, sideways drift included; Dir is the walking direction. */
inline void Locate(const FGraph& G, const FWalker& W, FPoint& OutPos, FPoint& OutDir)
{
	const FEdge& E = G.Edges[W.Edge];
	FPoint P, D;
	SampleEdge(E, W.bForward ? W.S : E.Length - W.S, P, D);
	if (!W.bForward)
	{
		D = {-D.X, -D.Y};
	}
	// Somebody who leapt out of a car's way keeps his offset wherever he is on the edge (Unfade).
	const float Held = std::max(EdgeFade(E, W.S), std::max(W.Unfade, W.WaitHold));
	const float Side = W.Lateral * Held;
	// Unreal: x forward (east), y right (south). The left of (dx, dy) is (dy, -dx).
	const FPoint Left = LeftOf(E, W.bForward ? W.S : E.Length - W.S);
	const float Way = W.bForward ? Side : -Side;
	OutPos = {P.X + Left.X * Way, P.Y + Left.Y * Way};
	// At an end where he keeps his line round the corner, what fades on this walkway's left goes to the corner's.
	const float Along = std::max(0.f, std::min(1.f, W.S / std::max(E.Length, 1.f)));
	const float In = W.Lateral * (1.f - Held) * W.InKeep * (1.f - Along);
	const float Out = W.Lateral * (1.f - Held) * W.OutKeep * Along;
	OutPos.X += W.InSide.X * In + W.OutSide.X * Out;
	OutPos.Y += W.InSide.Y * In + W.OutSide.Y * Out;
	OutPos.X += W.Out.X;
	OutPos.Y += W.Out.Y;
	OutDir = D;
}

/**
 * The way somebody who walks turns his body: where he really goes, not where his walkway points. On the short pieces
 * round a corner, and where he changes sides, he goes across the line as much as along it: turned along it he went
 * sideways with his back to where he was going (film of 24/12). Before and Now: his places Dt apart; Along: the
 * walkway's way. OutSpeed: how fast he goes over the ground (cm/s), for his steps; left as it is where he hardly
 * moves or was moved at once.
 */
inline FPoint WayGone(const FPoint& Before, const FPoint& Now, const FPoint& Along, float Dt, float& OutSpeed)
{
	const float Dx = Now.X - Before.X;
	const float Dy = Now.Y - Before.Y;
	const float Gone = std::sqrt(Dx * Dx + Dy * Dy);
	if (Dt <= 0.f || Gone < 30.f * Dt || Gone > 900.f * Dt)
	{
		return Along;
	}
	OutSpeed = Gone / Dt;
	return {Dx / Gone, Dy / Gone};
}

/** Direction the walker faces: the facade while looking at a window, else the walking direction. */
inline FPoint Facing(const FGraph& G, const FWalker& W, const FPoint& Beside = FPoint())
{
	FPoint Pos, Dir;
	Locate(G, W, Pos, Dir);
	if (W.PauseKind == EPause::Window && W.Pause > 0.f)
	{
		const int Side = G.Edges[W.Edge].FacadeSide * (W.bForward ? 1 : -1);
		return {Dir.Y * Side, -Dir.X * Side}; // left of (dx, dy) is (dy, -dx)
	}
	if ((W.PauseKind == EPause::Gawk || W.PauseKind == EPause::HandsUp) && W.Pause > 0.f)
	{
		const float Dx = W.Threat.X - Pos.X - Beside.X;
		const float Dy = W.Threat.Y - Pos.Y - Beside.Y;
		const float Len = std::sqrt(Dx * Dx + Dy * Dy);
		if (Len > 1.f)
		{
			return {Dx / Len, Dy / Len};
		}
	}
	return Dir;
}

/** How far from Threat a way keeps somebody who runs: the nearest he comes to it, and all in all. */
struct FWayOff
{
	float Nearest = 0.f;
	float Score = -1.f;
};

/** The best way of all that go on for Left (cm) from the place From of an edge. Steps: how many edges it may still look at. */
inline void LookForWayOff(const FGraph& G, int Edge, bool bForward, float From, float Left, const FPoint& Threat, float Nearest, int Depth, int& Steps, FWayOff& Best)
{
	const FEdge& E = G.Edges[static_cast<size_t>(Edge)];
	const float To = std::min(E.Length, From + Left);
	float Last = 0.f;
	for (float At = From;; At = std::min(At + 150.f, To))
	{
		FPoint Spot, Way;
		SampleEdge(E, bForward ? At : E.Length - At, Spot, Way);
		Last = Distance(Spot, Threat);
		Nearest = std::min(Nearest, Last);
		if (At >= To)
		{
			break;
		}
	}
	Left -= To - From;
	if (Left > 1.f && Depth < 12)
	{
		bool bGoesOn = false;
		for (const int Other : G.NodeEdges[static_cast<size_t>(bForward ? E.NodeB : E.NodeA)])
		{
			if (Other != Edge && G.IsValidEdge(Other) && Steps > 0)
			{
				--Steps;
				bGoesOn = true;
				LookForWayOff(G, Other, G.Edges[static_cast<size_t>(Other)].NodeA == (bForward ? E.NodeB : E.NodeA), 0.f, Left, Threat, Nearest, Depth + 1, Steps, Best);
			}
		}
		if (bGoesOn)
		{
			return;
		}
	}
	const float Score = Nearest + 0.5f * Last;
	if (Score > Best.Score)
	{
		Best = {Nearest, Score};
	}
}

/** The best that can be had from there on, by that edge. */
inline FWayOff WayOff(const FGraph& G, int Edge, bool bForward, float From, const FPoint& Threat, const FSettings& S)
{
	FWayOff Best;
	int Steps = 60;
	LookForWayOff(G, Edge, bForward, From, S.FleeLook, Threat, 1e9f, 0, Steps, Best);
	return Best;
}

/** Every way goes through what he runs from, and he is not beside it yet. */
inline bool IsCornered(const FWayOff& Best, float Away, const FSettings& S)
{
	return Best.Nearest < S.FleeThrough && Away > S.FleeThrough + 150.f;
}

enum class EFlee : int
{
	OnAhead,
	TurnRound,
	Stand
};

/** Which way to run from where he is. Already bRunning, he turns round only for a way that is clearly better. */
inline EFlee FleeHow(const FGraph& G, const FWalker& W, const FPoint& Threat, bool bRunning, const FSettings& S)
{
	FPoint Pos, Dir;
	Locate(G, W, Pos, Dir);
	const float Length = G.Edges[static_cast<size_t>(W.Edge)].Length;
	const FWayOff On = WayOff(G, W.Edge, W.bForward, W.S, Threat, S);
	const FWayOff Back = WayOff(G, W.Edge, !W.bForward, Length - W.S, Threat, S);
	const bool bTurn = Back.Score > On.Score + (bRunning ? 300.f : 0.f);
	return IsCornered(bTurn ? Back : On, Distance(Pos, Threat), S) ? EFlee::Stand : (bTurn ? EFlee::TurnRound : EFlee::OnAhead);
}

/** The way to take at Node for somebody who runs, turning back included; -1: none, he stands and watches. */
inline int ChooseWayOff(const FGraph& G, int Node, int FromEdge, const FPoint& Threat, const FSettings& S)
{
	int Best = -1;
	FWayOff BestWay;
	for (const int Id : G.NodeEdges[static_cast<size_t>(Node)])
	{
		if (!G.IsValidEdge(Id))
		{
			continue;
		}
		FWayOff Way = WayOff(G, Id, G.Edges[static_cast<size_t>(Id)].NodeA == Node, 0.f, Threat, S);
		Way.Score -= Id == FromEdge ? 300.f : 0.f;
		if (Best < 0 || Way.Score > BestWay.Score)
		{
			Best = Id;
			BestWay = Way;
		}
	}
	return Best < 0 || IsCornered(BestWay, Distance(NodePlace(G, Node), Threat), S) ? -1 : Best;
}

inline void Freeze(FWalker& W, const FPoint& Point, float Seconds, EPause Kind);

/** Makes the walker run away from Threat along its edge (turns round if it walks towards it). */
inline void Flee(const FGraph& G, FWalker& W, const FPoint& Threat, const FSettings& S)
{
	if (S.bFleeWise && G.IsValidEdge(W.Edge))
	{
		const EFlee How = FleeHow(G, W, Threat, W.FleeTimeLeft > 0.f, S);
		if (How == EFlee::TurnRound)
		{
			Reverse(G, W);
		}
		W.PauseAhead = EPause::None;
		W.Generation = 0;
		if (How == EFlee::Stand)
		{
			Freeze(W, Threat, 2.f, EPause::Gawk);
			return;
		}
		W.FleeTimeLeft = S.FleeSeconds;
		W.Threat = Threat;
		W.Pause = 0.f;
		return;
	}
	FPoint Pos, Dir;
	Locate(G, W, Pos, Dir);
	const float Away = (Pos.X - Threat.X) * Dir.X + (Pos.Y - Threat.Y) * Dir.Y;
	if (Away < 0.f)
	{
		Reverse(G, W);
	}
	W.FleeTimeLeft = S.FleeSeconds;
	W.Threat = Threat;
	W.Pause = 0.f;
	W.PauseAhead = EPause::None;
	W.Generation = 0;
}

/**
 * Somebody near flees: this walker may catch the panic (fresh sources of generation Generation, at
 * SourcePos). Not when already running, when the chain is long enough, or by chance. Returns true when caught.
 */
inline bool CatchPanic(const FGraph& G, FWalker& W, int SourceGeneration, const FPoint& SourcePos, const FSettings& S, FRng& Rng, const FPoint* Threat = nullptr)
{
	if (W.FleeTimeLeft > 0.f || SourceGeneration + 1 > S.PanicMaxGeneration || Rng.Next() >= S.PanicChance)
	{
		return false;
	}
	// From what the other runs from, when it is known: away from him, those between the two ran at it.
	Flee(G, W, S.bFleeWise && Threat ? *Threat : SourcePos, S);
	W.Generation = SourceGeneration + 1;
	return true;
}

/** Stops and looks at Point (a crash, a fight, a distant shot) for a few seconds; not while running. */
inline bool Gawk(FWalker& W, const FPoint& Point, FRng& Rng, const FSettings& S)
{
	if (W.FleeTimeLeft > 0.f || Rng.Next() >= S.GawkChance)
	{
		return false;
	}
	W.Pause = Rng.Range(S.GawkMin, S.GawkMax);
	W.PauseKind = EPause::Gawk;
	W.Threat = Point;
	W.LateralTarget = W.Lateral;
	return true;
}

/** Stands still facing Point for Seconds, even if it was running (held up, ordered to stop). */
inline void Freeze(FWalker& W, const FPoint& Point, float Seconds, EPause Kind)
{
	W.FleeTimeLeft = 0.f;
	W.Pause = Seconds;
	W.PauseKind = Kind;
	W.Threat = Point;
	W.LateralTarget = W.Lateral; // no sliding sideways while standing
}

/** Puts Follower beside and a little behind Leader on the same edge (a pair walking together). */
inline void Follow(const FGraph& G, FWalker& Follower, const FWalker& Leader, const FSettings& S)
{
	Follower.Edge = Leader.Edge;
	Follower.bForward = Leader.bForward;
	Follower.S = std::max(0.f, Leader.S - S.GroupGap);
	Follower.SpeedScale = Leader.SpeedScale;
	const float Half = G.Edges[Leader.Edge].Width * 0.5f;
	Follower.Lateral = Follower.LateralTarget = std::max(-Half, std::min(Half, Leader.Lateral + (Leader.Lateral < 0.f ? S.GroupSide : -S.GroupSide)));
	Follower.Pause = Leader.Pause;
	Follower.PauseKind = Leader.PauseKind;
	Follower.FleeTimeLeft = Leader.FleeTimeLeft;
	Follower.Threat = Leader.Threat;
}

/**
 * Two people too close to each other: A steps sideways, away from B, on its own line
 * (its left is (dy, -dx) for the walking direction DirA). Call it for both ways round.
 */
inline void Separate(const FGraph& G, FWalker& A, const FPoint& PosA, const FPoint& DirA, const FPoint& PosB, const FSettings& S, float Distance = -1.f)
{
	const float Limit = Distance > 0.f ? Distance : S.SeparationDistance;
	const float Dx = PosA.X - PosB.X;
	const float Dy = PosA.Y - PosB.Y;
	const float Dist = std::sqrt(Dx * Dx + Dy * Dy);
	if (Dist >= Limit || !G.IsValidEdge(A.Edge))
	{
		return;
	}
	// Exactly on top of each other: pick a side from the position, so the two do not pick the same.
	const float Side = Dist < 1.f ? ((static_cast<int>(PosA.X) & 1) ? 1.f : -1.f) : ((Dx * DirA.Y - Dy * DirA.X) >= 0.f ? 1.f : -1.f);
	const float Half = G.Edges[A.Edge].Width * 0.5f;
	A.LateralTarget = std::max(-Half, std::min(Half, A.Lateral + Side * S.SeparationNudge));
}

/**
 * Which of the surfaces found under a person is the ground he walks on. Heights: the surfaces met from above (cm),
 * Reference: the ground he stood on (or the player's for somebody just placed), StepUp: what a walking person
 * climbs in one step. The highest surface he can step onto is his ground: the top of a tree, a parasol, a signal
 * pole, a bench or a car above it is not. When every surface is higher than a step (stairs or a ramp taken fast),
 * the least high. Returns the index, -1 without any surface.
 */
inline int PickGround(const float* Heights, int Count, float Reference, float StepUp)
{
	int Best = -1;
	for (int I = 0; I < Count; ++I)
	{
		if (Heights[I] <= Reference + StepUp && (Best < 0 || Heights[I] > Heights[Best]))
		{
			Best = I;
		}
	}
	if (Best >= 0)
	{
		return Best;
	}
	for (int I = 0; I < Count; ++I)
	{
		if (Best < 0 || Heights[I] < Heights[Best])
		{
			Best = I;
		}
	}
	return Best;
}

/** The body of a standing car seen from above: centre, heading (unit), half its length and half its width (cm). */
struct FCarBox
{
	FPoint Center;
	FPoint Forward{1.f, 0.f};
	float HalfLength = 230.f;
	float HalfWidth = 95.f;
	/** Its driver has waited for people long enough and comes on at a walk (GTPPersonAhead::Wait): he is let through. */
	bool bComes = false;
};

/** How far from the middle of this car somebody stands who is out of its way (cm). */
inline float BesideCar(const FCarBox& Box, const FSettings& S)
{
	return std::max(Box.HalfWidth + S.CarOutSide, S.CarOutWay);
}

inline bool InCarBox(const FCarBox& Box, const FPoint& P, float Margin)
{
	const float Dx = P.X - Box.Center.X;
	const float Dy = P.Y - Box.Center.Y;
	const float Along = Dx * Box.Forward.X + Dy * Box.Forward.Y;
	const float Side = Dy * Box.Forward.X - Dx * Box.Forward.Y;
	return std::fabs(Along) <= Box.HalfLength + Margin && std::fabs(Side) <= Box.HalfWidth + Margin;
}

/** Walks the same edge the other way from where the walker stands. */
inline void TurnBack(const FGraph& G, FWalker& W)
{
	if (!G.IsValidEdge(W.Edge))
	{
		return;
	}
	Reverse(G, W);
	// The way he was going is closed: he goes somewhere else.
	W.Goal = -1;
	W.PauseAhead = EPause::None;
}

/** How deep within the body of a car, made Margin wider all round, this place is (cm); 0 outside. */
inline float DepthInCar(const FCarBox& Box, const FPoint& P, float Margin)
{
	const float Dx = P.X - Box.Center.X;
	const float Dy = P.Y - Box.Center.Y;
	const float Along = std::fabs(Dx * Box.Forward.X + Dy * Box.Forward.Y);
	const float Side = std::fabs(Dy * Box.Forward.X - Dx * Box.Forward.Y);
	return std::max(0.f, std::min(Box.HalfLength + Margin - Along, Box.HalfWidth + Margin - Side));
}

enum class EAround : int
{
	Clear = 0,  // the car is not in the way
	Around = 1, // in the way further on: walk on, a line to its side is chosen
	Wait = 2,   // right in front: stand (the caller does not Step), still moving sideways to the chosen line
	Inside = 3  // already within its body (it stopped on him): walk on out
};

/**
 * A car standing in a walker's way: he walks round it on his walkway, never through it nor over it. Call it before
 * Step for each standing car near; on Wait do not Step. With no room on either side (a narrow walkway, the end of an
 * edge where everybody is on the line) he waits, and after CarWaitSeconds turns back.
 */
inline EAround AvoidBox(const FGraph& G, FWalker& W, const FCarBox& Box, const FSettings& S, float Dt)
{
	if (!G.IsValidEdge(W.Edge))
	{
		return EAround::Clear;
	}
	FPoint Pos, Dir;
	Locate(G, W, Pos, Dir);
	if (Box.bComes)
	{
		// The room before its nose is the car's too, for whoever is not in it yet, as wide as its driver waits for.
		FCarBox Longer = Box;
		Longer.bComes = false;
		Longer.Center = {Box.Center.X + Box.Forward.X * S.CarComesAhead * 0.5f, Box.Center.Y + Box.Forward.Y * S.CarComesAhead * 0.5f};
		Longer.HalfLength = Box.HalfLength + S.CarComesAhead * 0.5f;
		Longer.HalfWidth = std::max(Box.HalfWidth, BesideCar(Box, S) - S.CarMargin);
		if (!InCarBox(Longer, Pos, S.CarMargin))
		{
			return AvoidBox(G, W, Longer, S, Dt);
		}
	}
	if (InCarBox(Box, Pos, 0.f))
	{
		return EAround::Inside;
	}
	// Already against it (the car stopped there, or he comes out of it): the way that does not take him nearer is open.
	// Both ways are within the margin there: he stood 4 s, turned back, stood again, and the driver waited for him while
	// he waited for the car (film of 24/12 at a crossing near Bellecour).
	const float Against = DepthInCar(Box, Pos, S.CarMargin);
	if (S.bLeaveCar && Against > 0.f && DepthInCar(Box, {Pos.X + Dir.X * 35.f, Pos.Y + Dir.Y * 35.f}, S.CarMargin) <= Against + 4.f)
	{
		W.BlockedTime = 0.f;
		return EAround::Around;
	}
	bool bAhead = false, bClose = false;
	for (float Ahead = 35.f; Ahead <= S.CarLookAhead; Ahead += 35.f)
	{
		if (InCarBox(Box, {Pos.X + Dir.X * Ahead, Pos.Y + Dir.Y * Ahead}, S.CarMargin))
		{
			bAhead = true;
			bClose = Ahead <= 70.f;
			break;
		}
	}
	if (!bAhead)
	{
		return EAround::Clear;
	}
	// The car's body with its margin, on the walker's sideways axis (his left is (dy, -dx)), from where he is.
	float MostLeft = -1e9f, MostRight = 1e9f;
	for (int Corner = 0; Corner < 4; ++Corner)
	{
		const float A = (Corner & 1 ? 1.f : -1.f) * (Box.HalfLength + S.CarMargin);
		const float B = (Corner & 2 ? 1.f : -1.f) * (Box.HalfWidth + S.CarMargin);
		const float Cx = Box.Center.X + Box.Forward.X * A - Box.Forward.Y * B - Pos.X;
		const float Cy = Box.Center.Y + Box.Forward.Y * A + Box.Forward.X * B - Pos.Y;
		const float Left = Cx * Dir.Y - Cy * Dir.X;
		MostLeft = std::max(MostLeft, Left);
		MostRight = std::min(MostRight, Left);
	}
	const float Half = G.Edges[W.Edge].Width * 0.5f;
	const float PassLeft = W.Lateral + MostLeft + 10.f;
	const float PassRight = W.Lateral + MostRight - 10.f;
	const bool bLeft = PassLeft <= Half;
	const bool bRight = PassRight >= -Half;
	if (bLeft || bRight)
	{
		W.LateralTarget = bLeft && (!bRight || PassLeft - W.Lateral <= W.Lateral - PassRight) ? PassLeft : PassRight;
	}
	if (!bClose && (bLeft || bRight))
	{
		W.BlockedTime = 0.f;
		return EAround::Around;
	}
	// Right in front of it: stands, steps sideways if there is a way, and does not wait for ever.
	W.Lateral += std::max(-S.LateralSpeed * 2.f * Dt, std::min(S.LateralSpeed * 2.f * Dt, W.LateralTarget - W.Lateral));
	W.BlockedTime += Dt;
	W.AtCarTime += Dt;
	if (W.BlockedTime >= S.CarWaitSeconds)
	{
		W.BlockedTime = 0.f;
		TurnBack(G, W);
	}
	return EAround::Wait;
}

/**
 * AvoidBox looks along the walk; a walker also drifts sideways to his line, comes back to it at the end of his walkway
 * and goes to a place at a kerb. After Step, with Before what he was before it: whatever took him into the body of this
 * car, or deeper in it, is undone, and after CarWaitSeconds of it he goes the other way. True when he was held back.
 */
inline bool HoldOutOfCar(const FGraph& G, FWalker& W, const FWalker& Before, const FCarBox& Box, const FSettings& S, float Dt = 0.f)
{
	if (!G.IsValidEdge(W.Edge) || !G.IsValidEdge(Before.Edge))
	{
		return false;
	}
	FPoint Was, Is, Dir;
	Locate(G, Before, Was, Dir);
	Locate(G, W, Is, Dir);
	const float Depth = DepthInCar(Box, Is, S.CarTouch);
	if (Depth <= 0.f || Depth <= DepthInCar(Box, Was, S.CarTouch) + 0.01f)
	{
		return false;
	}
	const float AtCar = Before.AtCarTime + Dt;
	if (W.Edge == Before.Edge && W.bForward == Before.bForward)
	{
		W.S = Before.S;
		W.Lateral = Before.Lateral;
		W.Unfade = Before.Unfade;
		W.WaitHold = Before.WaitHold;
		W.Out = Before.Out;
		W.AtCarTime = AtCar;
		return true;
	}
	FWalker Back = Before;
	Back.AtCarTime = AtCar;
	Back.FleeTimeLeft = W.FleeTimeLeft;
	Back.Pause = W.Pause;
	Back.PauseKind = W.PauseKind;
	Back.HeldTime = W.HeldTime;
	W = Back;
	return true;
}

/** In front of this car, where its driver waits for him: how far its nose is from him (cm); negative: he is not. */
inline float InFrontOf(const FCarBox& Box, const FPoint& P, const FSettings& S)
{
	const float Dx = P.X - Box.Center.X;
	const float Dy = P.Y - Box.Center.Y;
	const float Nose = Dx * Box.Forward.X + Dy * Box.Forward.Y - Box.HalfLength;
	const float Side = std::fabs(Dy * Box.Forward.X - Dx * Box.Forward.Y);
	return Nose > -30.f && Nose < S.CarOutAhead && Side < BesideCar(Box, S) - 5.f ? std::max(Nose, 0.f) : -1.f;
}

/** As it comes on, this car goes by who stands here, beside its way or on it. */
inline bool PassesBy(const FCarBox& Box, const FPoint& P, const FSettings& S)
{
	const float Dx = P.X - Box.Center.X;
	const float Dy = P.Y - Box.Center.Y;
	const float Along = Dx * Box.Forward.X + Dy * Box.Forward.Y;
	return Along > -Box.HalfLength && Along < Box.HalfLength + 2.f * S.CarComesAhead && std::fabs(Dy * Box.Forward.X - Dx * Box.Forward.Y) < BesideCar(Box, S) + 30.f;
}

/** Beside this car, across its nose: the nearer flank first, unless another car stands there. Sets FWalker::OutTo. */
inline bool FindWayOut(const FPoint& Pos, const FCarBox& Holds, const FCarBox* Cars, int NumCars, const FSettings& S, FWalker& W)
{
	const float Dx = Pos.X - Holds.Center.X;
	const float Dy = Pos.Y - Holds.Center.Y;
	const float Ahead = std::max(Dx * Holds.Forward.X + Dy * Holds.Forward.Y, Holds.HalfLength + S.CarTouch + 10.f);
	const float Side = Dy * Holds.Forward.X - Dx * Holds.Forward.Y;
	const float Near = Side >= 0.f ? 1.f : -1.f;
	const float Wide = BesideCar(Holds, S), Least = std::min(Wide, Holds.HalfWidth + S.CarOutLeast);
	for (const float To : {Near * Wide, Near * Least, -Near * Wide, -Near * Least})
	{
		FPoint At;
		bool bFree = true;
		for (float Part = 0.25f; Part <= 1.f && bFree; Part += 0.25f)
		{
			const float Across = Side + (To - Side) * Part;
			At = {Holds.Center.X + Holds.Forward.X * Ahead - Holds.Forward.Y * Across, Holds.Center.Y + Holds.Forward.Y * Ahead + Holds.Forward.X * Across};
			for (int Car = 0; Car < NumCars && bFree; ++Car)
			{
				bFree = DepthInCar(Cars[Car], At, S.CarTouch) <= 0.f;
			}
		}
		if (bFree)
		{
			W.OutTo = {W.Out.X + At.X - Pos.X, W.Out.Y + At.Y - Pos.Y};
			return true;
		}
	}
	return false;
}

/** He is on a crossing, or past the kerb of a walkway that ends in the middle of a road (FindKerbs). */
inline bool IsOnRoad(const FGraph& G, const FWalker& W)
{
	return G.IsValidEdge(W.Edge) && (G.Edges[W.Edge].Kind == EKind::Crossing || W.S > G.Edges[W.Edge].Length - G.KerbBefore(W.Edge, W.bForward) || W.S < G.KerbBefore(W.Edge, !W.bForward));
}

/**
 * Who stands on the road in front of a car because the car is in his way, both of his ways going past its nose, waits for
 * a driver who waits for him: he turned round every four seconds and neither of them ever left. He steps out of the
 * car's way across its nose, beside its flank, stands there until it has gone and walks back to his walkway. Call it
 * before AvoidBox with all the cars that stand near. True: he steps aside or stands there, neither AvoidBox nor Step.
 * Aside: how far he walks beside his line, round a thing or somebody (GTPStreetThings::FAside); it becomes part of his
 * way out. Until 26 December it was left out: he stood beside the car by his line and in front of it on the road, the
 * driver waited for him and he for the driver, over six minutes on quai Jean Moulin.
 */
inline bool StepOutOfWay(const FGraph& G, FWalker& W, const FCarBox* Cars, int NumCars, const FSettings& S, float Dt, FPoint* Aside = nullptr)
{
	if (S.CarOutSeconds <= 0.f || !G.IsValidEdge(W.Edge) || W.FleeTimeLeft > 0.f || W.Down > 0.f || W.DodgeTimeLeft > 0.f || W.Pause > 0.f)
	{
		W.bOut = false;
		return false;
	}
	const FPoint Beside = Aside ? *Aside : FPoint{0.f, 0.f};
	const auto TakeAside = [&W, &Beside, Aside](float Sign)
	{
		W.Out = {W.Out.X + Beside.X * Sign, W.Out.Y + Beside.Y * Sign};
		W.OutTo = {W.OutTo.X + Beside.X * Sign, W.OutTo.Y + Beside.Y * Sign};
		if (Aside)
		{
			*Aside = Sign > 0.f ? FPoint{0.f, 0.f} : Beside;
		}
	};
	FPoint Pos, Dir;
	Locate(G, W, Pos, Dir);
	Pos = {Pos.X + Beside.X, Pos.Y + Beside.Y};
	// Away from the crossings, only for a driver who comes on: he waits for whoever is on his way, wherever the map has him walk.
	bool bAsked = W.bOut || (W.AtCarTime >= S.CarOutSeconds && G.Edges[W.Edge].Kind == EKind::Crossing);
	for (int Car = 0; Car < NumCars && !bAsked; ++Car)
	{
		const float Nose = Cars[Car].bComes ? InFrontOf(Cars[Car], Pos, S) : -1.f;
		bAsked = Nose >= 0.f && Nose < S.CarComesAhead + S.CarMargin;
	}
	if (!bAsked)
	{
		return false;
	}
	TakeAside(1.f);
	// Standing beside a car that turns as it leaves, he may be in front of it again: a few steps more.
	const bool bThere = W.bOut && std::fabs(W.OutTo.X - W.Out.X) + std::fabs(W.OutTo.Y - W.Out.Y) < 1.f;
	if (!W.bOut || bThere)
	{
		const FCarBox* Holds = nullptr;
		float Nearest = 1e9f;
		for (int Car = 0; Car < NumCars; ++Car)
		{
			const float Nose = InFrontOf(Cars[Car], Pos, S);
			if (Nose >= 0.f && Nose < Nearest)
			{
				Holds = &Cars[Car];
				Nearest = Nose;
			}
		}
		if (Holds && FindWayOut(Pos, *Holds, Cars, NumCars, S, W))
		{
			W.OutTime = W.bOut ? W.OutTime : 0.f;
			W.OutClear = 0.f;
			W.bOut = true;
		}
		else if (!W.bOut)
		{
			W.AtCarTime = Holds ? 0.f : W.AtCarTime; // a car on each side: he looks again later
			TakeAside(-1.f);
			return false;
		}
	}
	// Its flank comes at him as it turns: further off, away from it.
	for (int Car = 0; Car < NumCars && S.CarComesKerb > 0.f; ++Car)
	{
		const FCarBox& Box = Cars[Car];
		if (DepthInCar(Box, Pos, S.CarOutLeast - 5.f) > 0.f)
		{
			const float Side = (Pos.Y - Box.Center.Y) * Box.Forward.X - (Pos.X - Box.Center.X) * Box.Forward.Y;
			const float More = Box.HalfWidth + S.CarOutLeast - std::fabs(Side);
			const float Way = Side >= 0.f ? More : -More;
			W.OutTo = {W.Out.X - Box.Forward.Y * Way, W.Out.Y + Box.Forward.X * Way};
			break;
		}
	}
	const float Dx = W.OutTo.X - W.Out.X;
	const float Dy = W.OutTo.Y - W.Out.Y;
	const float Left = std::sqrt(Dx * Dx + Dy * Dy);
	const float Goes = std::min(Left, S.WalkSpeed * W.SpeedScale * Dt);
	if (Left > 0.01f)
	{
		W.Out.X += Dx / Left * Goes;
		W.Out.Y += Dy / Left * Goes;
	}
	// His place on the walkway: a car that still stands before it or on it would only stop him again.
	const FPoint OnWay{Pos.X - W.Out.X + Dx / std::max(Left, 0.01f) * Goes, Pos.Y - W.Out.Y + Dy / std::max(Left, 0.01f) * Goes};
	bool bCar = false;
	for (int Car = 0; Car < NumCars && !bCar; ++Car)
	{
		bCar = InFrontOf(Cars[Car], OnWay, S) >= 0.f || InCarBox(Cars[Car], OnWay, S.CarMargin);
	}
	W.OutClear = bCar ? 0.f : W.OutClear + Dt;
	W.OutTime += Dt;
	// Between two rows of cars he is sent from one flank to the other and back: that is long enough too.
	if (S.CarOutStill > 0.f && Aside && W.OutTime >= S.CarOutStill * (Left <= 1.f ? 1.f : 4.f)
		&& std::none_of(Cars, Cars + NumCars, [&Pos, &S](const FCarBox& Car) { return Car.bComes && PassesBy(Car, Pos, S); }))
	{
		// He made way and it does not come: its turn at the junction may be a minute away, and he stood between two lanes for it.
		*Aside = {W.Out.X + Aside->X, W.Out.Y + Aside->Y};
		W.Out = W.OutTo = FPoint{0.f, 0.f};
		W.bOut = false;
		W.AtCarTime = W.HeldTime = 0.f;
		W.BlockedTime = std::max(W.BlockedTime, 1.f);
		return false;
	}
	if (Left <= 1.f && (W.OutClear >= S.CarOutClear || W.OutTime >= S.CarOutMost))
	{
		W.bOut = false;
		W.AtCarTime = W.BlockedTime = W.HeldTime = 0.f;
		return false;
	}
	return true;
}

/** A car that comes fast: the centre of its body, the way it moves (unit), its speed (cm/s) and half its size (cm). */
struct FFastCar
{
	FPoint Location;
	FPoint Forward{1.f, 0.f};
	float Speed = 0.f;
	float HalfLength = 240.f;
	float HalfWidth = 100.f;
};

/**
 * Is somebody standing at Pos in the way of this car? Its way is taken straight, as wide as its body plus DodgeClear
 * on each side, from its back to where its front will be in DodgeSeconds (DodgeReach at most). OutSide: where he is
 * across that way (cm from its middle, positive on the car's left); OutSeconds: before its front is on him.
 */
inline bool InTheWay(const FFastCar& Car, const FPoint& Pos, const FSettings& S, float& OutSide, float& OutSeconds)
{
	if (Car.Speed <= 1.f)
	{
		return false;
	}
	const float Dx = Pos.X - Car.Location.X;
	const float Dy = Pos.Y - Car.Location.Y;
	const float Gap = Dx * Car.Forward.X + Dy * Car.Forward.Y - Car.HalfLength;
	if (Gap < -2.f * Car.HalfLength || Gap > std::min(S.DodgeReach, Car.Speed * S.DodgeSeconds))
	{
		return false;
	}
	// The left of (dx, dy) is (dy, -dx).
	const float Side = Dx * Car.Forward.Y - Dy * Car.Forward.X;
	if (std::fabs(Side) >= Car.HalfWidth + S.DodgeClear)
	{
		return false;
	}
	OutSide = Side;
	OutSeconds = std::max(0.f, Gap) / Car.Speed;
	return true;
}

/**
 * Does this car come at this walker? It does when he is in its way where he stands, and also when his walk takes him
 * into its way within the next DodgeSeconds: nobody walks into the way of a car he sees coming (at the end of an
 * edge everybody comes back to the line of the walkway, which a car driving along a street closed to cars is on).
 * OutSide: where he is now across the car's way (cm, positive on its left, further than its way is wide in the
 * second case); OutSeconds: before its front is on him, or on where he is going.
 */
inline bool ComesAt(const FGraph& G, const FWalker& W, const FFastCar& Car, const FSettings& S, float& OutSide, float& OutSeconds)
{
	if (!G.IsValidEdge(W.Edge))
	{
		return false;
	}
	FPoint Pos, Dir;
	Locate(G, W, Pos, Dir);
	if (InTheWay(Car, Pos, S, OutSide, OutSeconds))
	{
		return true;
	}
	const FEdge& E = G.Edges[W.Edge];
	if (W.Pause > 0.f || W.DodgeTimeLeft > 0.f || (E.Kind == EKind::Crossing && W.S < 30.f))
	{
		return false; // he stands where he is, or at the kerb of a crossing, where a car about to pass keeps him (Step)
	}
	FWalker Ahead = W;
	const float Speed = S.WalkSpeed * W.SpeedScale * (W.FleeTimeLeft > 0.f ? S.FleeSpeedScale : 1.f);
	Ahead.S = std::min(E.Length, W.S + Speed * S.DodgeSeconds);
	FPoint There;
	Locate(G, Ahead, There, Dir);
	float Unused = 0.f;
	if (!InTheWay(Car, There, S, Unused, OutSeconds))
	{
		return false;
	}
	OutSide = (Pos.X - Car.Location.X) * Car.Forward.Y - (Pos.Y - Car.Location.Y) * Car.Forward.X;
	return true;
}

enum class EDodge : int
{
	None = 0,     // nothing to do (lying on the ground, hands up at gunpoint)
	Sees = 1,     // has seen the car, has not moved yet
	Sideways = 2, // leaps aside on his walkway and stands there until the car has passed
	Along = 3     // runs along his walkway, out of the car's way (somebody on a crossing)
};

struct FDodgeResult
{
	EDodge What = EDodge::None;
	/** True on the one call where he starts to move. */
	bool bStarted = false;
};

/**
 * A car comes fast at a walker (ComesAt said so, with Side and Seconds): he gets out of its way. Call it every frame
 * while a car threatens him, with the one that will be on him first, before Step; with no such car set DodgeReact
 * to -1. He takes his time to react, then goes the way that is sooner out: a leap sideways on his walkway (a street
 * the car drives along) or a run along it (a crossing the car drives over). A leap that has no room on the near side
 * goes to the far side when the walkway has room there, and as far as it can otherwise.
 */
inline FDodgeResult Dodge(const FGraph& G, FWalker& W, const FFastCar& Car, float Side, float Seconds, const FSettings& S, FRng& Rng, float Dt)
{
	FDodgeResult Result;
	if (!G.IsValidEdge(W.Edge) || W.Down > 0.f || (W.PauseKind == EPause::HandsUp && W.Pause > 0.f))
	{
		return Result;
	}
	if (W.DodgeReact < 0.f)
	{
		W.DodgeReact = Rng.Next() < S.DodgeSlowShare ? Rng.Range(S.DodgeSlowMin, S.DodgeSlowMax) : Rng.Range(S.DodgeReactMin, S.DodgeReactMax);
	}
	if (W.DodgeReact > 0.f)
	{
		W.DodgeReact = std::max(0.f, W.DodgeReact - Dt);
		if (W.DodgeReact > 0.f)
		{
			Result.What = EDodge::Sees;
			return Result;
		}
		Result.bStarted = true;
	}
	const FEdge& E = G.Edges[W.Edge];
	FPoint Pos, Dir;
	Locate(G, W, Pos, Dir);
	// How much a step to his left, and a step along his way, take him to the car's left.
	const float SideGain = Dir.X * Car.Forward.X + Dir.Y * Car.Forward.Y;
	const float AlongGain = Dir.X * Car.Forward.Y - Dir.Y * Car.Forward.X;
	const float Clear = Car.HalfWidth + S.DodgeClear + 15.f;
	const float Out = Side >= 0.f ? 1.f : -1.f;
	const float Half = E.Width * 0.5f + S.DodgeBeyond;
	const float Kept = W.Lateral * std::max(EdgeFade(E, W.S), W.Unfade);
	// Sideways: to the near side of the car's way, else to the far side.
	bool bSideways = false;
	float SideTarget = 0.f, SideTime = 1e9f;
	if (std::fabs(SideGain) > 0.3f)
	{
		for (int Way = 0; Way < 2 && !bSideways; ++Way)
		{
			// Already clear of it (it is his walk that would take him into its way): he stays on the side he is on.
			const float Wanted = Way == 0 ? Out * std::max(Clear, std::fabs(Side)) : -Out * Clear;
			const float Target = Kept + (Wanted - Side) / SideGain;
			if (std::fabs(Target) <= Half)
			{
				bSideways = true;
				SideTarget = Target;
				SideTime = std::fabs(Wanted - Side) / (std::fabs(SideGain) * S.DodgeSideSpeed);
			}
		}
	}
	const float Run = S.WalkSpeed * W.SpeedScale * S.FleeSpeedScale;
	const float AlongTime = std::fabs(AlongGain) > 0.3f ? std::max(0.f, Clear - std::fabs(Side)) / (std::fabs(AlongGain) * Run) : 1e9f;
	const bool bLeaping = W.DodgeTimeLeft > 0.f;
	if (bSideways && (bLeaping || SideTime <= AlongTime))
	{
		W.LateralTarget = SideTarget;
	}
	else if (AlongTime < 1e8f && !bLeaping)
	{
		// Along his walkway, the way that leaves the car's: on if that takes him further to the side he is on.
		if (Out * AlongGain < 0.f)
		{
			Reverse(G, W);
		}
		W.FleeTimeLeft = std::max(W.FleeTimeLeft, AlongTime + 1.f);
		W.Threat = Car.Location;
		W.Generation = 0;
		W.Pause = 0.f;
		W.PauseKind = EPause::None;
		W.CrossingWait = 0.f;
		Result.What = EDodge::Along;
		return Result;
	}
	else
	{
		// No room on either side and a walkway that runs along the car's way: as far aside as it goes.
		const float Far = (SideGain >= 0.f ? Out : -Out) * Half;
		W.LateralTarget = Far;
	}
	W.DodgeTimeLeft = std::max(W.DodgeTimeLeft, Seconds + 2.f * Car.HalfLength / Car.Speed + 0.4f);
	W.Pause = 0.f;
	W.PauseKind = EPause::None;
	W.BlockedTime = 0.f;
	Result.What = EDodge::Sideways;
	return Result;
}

struct FStepResult
{
	bool bMoving = false;
	bool bFleeing = false;
	bool bWaitingToCross = false;
	/** Stands aside, out of a car's way, or steps back to his line afterwards: he does not walk on. */
	bool bStandsAside = false;
	/** Walking speed after this step (cm/s). */
	float Speed = 0.f;
};

/** Round the corner to the walkway he has chosen, he keeps his line instead of coming to the node (FWalker::OutKeep). */
inline void KeepLineRound(const FGraph& G, FWalker& W, float Dt, const FSettings& S)
{
	const FEdge& E = G.Edges[W.Edge];
	const int Node = NodeAhead(G, W);
	FPoint Side;
	float Keep = 0.f;
	if (W.FleeTimeLeft <= 0.f && W.AheadNode == Node && W.Ahead != W.Edge && G.IsValidEdge(W.Ahead) && !G.Edges[W.Edge].Points.empty())
	{
		FPoint Unused, Way;
		SampleEdge(E, W.bForward ? E.Length : 0.f, Unused, Way);
		Way = W.bForward ? Way : FPoint{-Way.X, -Way.Y};
		const FPoint On = LeavingWay(G.Edges[W.Ahead], Node, 50.f);
		// The left of the one plus the left of the other.
		Side = {Way.Y + On.Y, -Way.X - On.X};
		const float Long = std::sqrt(Side.X * Side.X + Side.Y * Side.Y);
		if (Long > 0.5f)
		{
			Side = {Side.X / Long, Side.Y / Long};
			const float Turn = Way.X * On.X + Way.Y * On.Y;
			const float Room = G.Edges[W.Ahead].Width * 0.5f / std::max(1.f, std::fabs(W.Lateral));
			Keep = std::max(0.f, std::min(1.f, (Turn + 0.3f) / 0.3f)) * std::min(1.f, Room);
		}
	}
	if (Keep > 0.f && W.OutKeep <= 0.01f)
	{
		W.OutSide = Side;
	}
	else if (Side.X * W.OutSide.X + Side.Y * W.OutSide.Y < 0.99f)
	{
		Keep = 0.f; // another corner than the one he was rounding: back to the line first
	}
	const float Most = 0.6f * S.WalkSpeed * Dt / std::max(50.f, std::fabs(W.Lateral));
	W.OutKeep += std::max(-Most, std::min(Most, Keep - W.OutKeep));
}

/** Coming back to the line from his place at the kerb: this far sideways for each cm on (GTPWalk::Step). */
constexpr float WaitLineBack = 1.5f;

/** Is this crossing in its "walk" phase at Time (s)? Always when there are no phases. */
inline bool CrossingWalkPhase(int Edge, double Time, const FSettings& S)
{
	if (S.CrossingCycleSeconds <= 0.f)
	{
		return true;
	}
	const double Cycle = S.CrossingCycleSeconds;
	// Each crossing its own offset, so that the whole town does not cross at once.
	const double Offset = static_cast<double>((static_cast<unsigned>(Edge) * 2654435761u) % 1000u) / 1000.0 * Cycle;
	return std::fmod(Time + Offset, Cycle) < S.CrossingWalkSeconds;
}

/**
 * Must a walker stay at the kerb of this crossing now? bCarNear: a car is at the crossing or coming to it, stopped
 * or not; bCarDangerous: one comes fast and is about to pass. An empty road is crossed at once; with cars about,
 * people go together on the walk phase and wait for the rest, which is when the cars pass.
 */
inline bool CrossingUnsafe(int Edge, double Time, bool bCarNear, bool bCarDangerous, const FSettings& S)
{
	return bCarDangerous || (bCarNear && !CrossingWalkPhase(Edge, Time, S));
}

/**
 * What one car means for one crossing: sets bNear and bDangerous when it does (never clears them, so that a caller
 * can pass every car in turn). The car is at CarLocation, heads along CarForward (unit) at CarSpeed (cm/s) and is
 * CarRadius long on each side of its centre. Its way is taken straight: only a car whose line goes over the crossing
 * counts, not one that drives along it or passes in the next street.
 */
inline void LookAtCar(const FEdge& Crossing, const FPoint& CarLocation, const FPoint& CarForward, float CarSpeed, float CarRadius,
	const FSettings& S, bool& bNear, bool& bDangerous)
{
	if (Crossing.Points.size() < 2 || Crossing.Length <= 1.f)
	{
		return;
	}
	const FPoint& A = Crossing.Points.front();
	const FPoint& B = Crossing.Points.back();
	const float Dx = B.X - A.X, Dy = B.Y - A.Y;
	const float Chord = std::sqrt(Dx * Dx + Dy * Dy);
	if (Chord <= 1.f)
	{
		return;
	}
	// Where the car's line meets the crossing's: Car + Along * Forward = A + Across * (B - A).
	const float Denominator = CarForward.X * Dy - CarForward.Y * Dx;
	if (std::fabs(Denominator) < 0.3f * Chord)
	{
		return; // drives along the crossing (less than about 17 degrees from it): it does not go over it
	}
	const float Ax = A.X - CarLocation.X, Ay = A.Y - CarLocation.Y;
	const float Along = (Ax * Dy - Ay * Dx) / Denominator;
	const float Across = (Ax * CarForward.Y - Ay * CarForward.X) / Denominator;
	const float Side = S.CrossingCarSide / Chord;
	if (Across < -Side || Across > 1.f + Side)
	{
		return;
	}
	// From the car's front to the crossing; negative while the car is on it, and past it once its back has left.
	const float Gap = Along - CarRadius;
	if (Gap < -2.f * CarRadius - 100.f)
	{
		return;
	}
	const bool bRollsOver = Gap < 0.f && CarSpeed > 20.f;
	const bool bComesFast = CarSpeed > S.CrossingCarFastSpeed && Gap <= CarSpeed * S.CrossingCarSeconds;
	if (bRollsOver || bComesFast)
	{
		bNear = true;
		bDangerous = true;
	}
	else if (Gap <= S.CrossingCarNear)
	{
		bNear = true;
	}
}

/**
 * The same for a car whose driver has waited long enough and comes on at a walk among people (FCarBox::bComes): who is not
 * on the road yet stays at the kerb until it has passed, who is on it goes on. One by one they stepped in front of it, and
 * it stood for ninety of them (quai Jean Moulin, 27 December).
 */
inline void LookAtCarThatComes(const FEdge& Crossing, const FPoint& CarLocation, const FPoint& CarForward, float CarRadius, const FSettings& S, bool& bNear, bool& bDangerous)
{
	if (S.CarComesKerb <= 0.f)
	{
		return;
	}
	if (Crossing.Points.size() < 2)
	{
		return;
	}
	// Not straight on, as for a car that drives: it turns, and where to is not known here. All that is near its nose.
	const float Ahead = CarRadius + S.CarComesKerb * 0.5f;
	const FPoint Before{CarLocation.X + CarForward.X * Ahead, CarLocation.Y + CarForward.Y * Ahead};
	const FPoint& A = Crossing.Points.front();
	const float Dx = Crossing.Points.back().X - A.X, Dy = Crossing.Points.back().Y - A.Y;
	const float At = std::max(0.f, std::min(1.f, ((Before.X - A.X) * Dx + (Before.Y - A.Y) * Dy) / std::max(1.f, Dx * Dx + Dy * Dy)));
	if (Distance(Before, {A.X + Dx * At, A.Y + Dy * At}) < S.CarComesKerb)
	{
		bNear = true;
		bDangerous = true;
	}
}

/**
 * The places people wait at for a crossing, one set at each end of each walkway: a bit is a place, taken as of the
 * last step and of this one. NewStep once a step for everybody. The caller keeps it.
 */
struct FWaitRoom
{
	std::vector<uint16_t> Last;
	std::vector<uint16_t> Now;
	/** Sent another way because the places were taken, since the start. */
	int SentAway = 0;

	void NewStep(const FGraph& G)
	{
		Last.swap(Now);
		Now.assign(G.Edges.size() * 2, 0);
		Last.resize(G.Edges.size() * 2, 0);
	}
};

inline int WaitColumns(const FEdge& E, const FSettings& S)
{
	return std::max(1, std::min(4, 1 + static_cast<int>(std::max(0.f, E.Width - 60.f) / S.WaitSideGap)));
}

inline float WaitRowBack(int Slot, int Columns, const FSettings& S)
{
	return S.WaitFirstRow + S.WaitRowGap * static_cast<float>(Slot / Columns);
}

inline float WaitSide(int Column, int Columns, const FSettings& S)
{
	return (static_cast<float>(Column) - 0.5f * static_cast<float>(Columns - 1)) * S.WaitSideGap;
}

inline bool CanWaitAt(const FGraph& G, int Edge)
{
	return Edge >= 0 && G.Edges[Edge].Kind == EKind::Crossing && G.Edges[Edge].Length > 50.f;
}

/**
 * The crossing a walker is coming to on his walkway, chosen before he is at the kerb so that he can wait on the
 * pavement; -1 when he comes to none. The caller looks at the cars for that crossing, then calls Step with the room.
 */
inline int LookAhead(const FGraph& G, FWalker& W, FRng& Rng, const FSettings& S)
{
	const bool bOnCrossing = G.IsValidEdge(W.Edge) && G.Edges[W.Edge].Kind == EKind::Crossing;
	if (!G.IsValidEdge(W.Edge) || (bOnCrossing && !S.bPurpose) || W.FleeTimeLeft > 0.f)
	{
		W.Ahead = -1;
		return -1;
	}
	const float Left = G.Edges[W.Edge].Length - W.S - (bOnCrossing ? 0.f : G.KerbBefore(W.Edge, W.bForward));
	const int Node = NodeAhead(G, W);
	if (W.Ahead < 0 || W.AheadNode != Node)
	{
		W.Ahead = -1;
		if (Left > S.WaitFirstRow + S.WaitRowGap * static_cast<float>(S.WaitRows) + 50.f)
		{
			return -1;
		}
		W.Ahead = S.bPurpose ? ChooseWay(G, W, Node, Rng, S) : -1;
		W.Ahead = W.Ahead >= 0 ? W.Ahead : ChooseNext(G, Node, W.Edge, Rng, S);
		W.AheadNode = Node;
	}
	return !bOnCrossing && CanWaitAt(G, W.Ahead) ? W.Ahead : -1;
}

/**
 * Waiting for the crossing ahead, on the pavement. True: he stands. He takes the free place nearest to the kerb that is
 * still in front of him, walks up to it and stands; with none free he goes another way, or back.
 */
inline bool WaitOnPavement(const FGraph& G, FWalker& W, float Dt, FRng& Rng, const FSettings& S, FWaitRoom& Room, bool bUnsafe, bool bDangerous)
{
	const FEdge& E = G.Edges[W.Edge];
	const float Left = E.Length - W.S - G.KerbBefore(W.Edge, W.bForward);
	const int End = W.Edge * 2 + (W.bForward ? 1 : 0);
	if (!CanWaitAt(G, W.Ahead) || Left < 0.f || W.CrossingWait >= S.CrossingWaitMax || !(bUnsafe || bDangerous) || End >= static_cast<int>(Room.Now.size()))
	{
		W.WaitSlot = -1;
		return false;
	}
	const int Columns = WaitColumns(E, S);
	if (W.WaitSlot < 0)
	{
		if (Left < S.WaitFirstRow)
		{
			// One step from the kerb: on he goes, unless a car is about to pass.
			W.CrossingWait += bDangerous ? Dt : 0.f;
			return bDangerous;
		}
		const unsigned Taken = static_cast<unsigned>(Room.Last[End]) | static_cast<unsigned>(Room.Now[End]);
		// The first row with a free place, and in it the place nearest to the line he walks on.
		for (int Row = 0; Row < S.WaitRows && W.WaitSlot < 0; ++Row)
		{
			float Nearest = 1e9f;
			for (int Column = 0; Column < Columns; ++Column)
			{
				const int Slot = Row * Columns + Column;
				const float Aside = std::fabs(WaitSide(Column, Columns, S) - W.Lateral);
				if (!(Taken & (1u << Slot)) && WaitRowBack(Slot, Columns, S) <= Left && Aside < Nearest)
				{
					Nearest = Aside;
					W.WaitSlot = Slot;
				}
			}
		}
		if (W.WaitSlot < 0)
		{
			++Room.SentAway;
			W.Goal = -1;
			std::vector<int> Others;
			for (const int Other : G.NodeEdges[W.AheadNode])
			{
				if (Other != W.Edge && G.IsValidEdge(Other) && G.Edges[Other].Kind != EKind::Crossing)
				{
					Others.push_back(Other);
				}
			}
			if (Others.empty())
			{
				TurnBack(G, W);
				W.Ahead = -1;
			}
			else
			{
				W.Ahead = Others[std::min(Others.size() - 1, static_cast<size_t>(Rng.Next() * static_cast<float>(Others.size())))];
			}
			return false;
		}
		W.WaitEnd = End;
		W.LateralTarget = WaitSide(W.WaitSlot % Columns, Columns, S);
	}
	Room.Now[End] = static_cast<uint16_t>(Room.Now[End] | (1u << W.WaitSlot));
	if (Left > WaitRowBack(W.WaitSlot, Columns, S))
	{
		return false;
	}
	W.CrossingWait += Dt;
	return true;
}

/**
 * One decision. bCrossingUnsafe: a car is coming at the crossing the walker is
 * about to use (the caller looks, the graph does not know about cars). bCrossingDangerous: that car comes fast and
 * is about to pass; then even somebody who runs from something stays at the kerb (he used to run under it).
 */
inline FStepResult Step(const FGraph& G, FWalker& W, float Dt, FRng& Rng, const FSettings& S, bool bCrossingUnsafe, bool bCrossingDangerous = false, FWaitRoom* Room = nullptr)
{
	FStepResult Result;
	if (!G.IsValidEdge(W.Edge))
	{
		return Result;
	}
	if (W.WaitSlot >= 0)
	{
		if (!Room || W.WaitEnd != W.Edge * 2 + (W.bForward ? 1 : 0) || W.WaitEnd >= static_cast<int>(Room->Now.size()))
		{
			W.WaitSlot = -1; // turned round, or put elsewhere
		}
		else
		{
			Room->Now[W.WaitEnd] = static_cast<uint16_t>(Room->Now[W.WaitEnd] | (1u << W.WaitSlot));
		}
	}
	// By the kerb he keeps his place in the row, and comes back to the line on his way to the end of the walkway.
	const float ToEnd = G.Edges[W.Edge].Length - W.S;
	const float Off = std::max(std::fabs(W.Lateral), 1.f);
	const bool bHolds = Room && G.Edges[W.Edge].Kind != EKind::Crossing && (W.WaitSlot >= 0 || W.WaitHold > 0.f) && ToEnd < 300.f;
	const float HoldTo = bHolds ? std::min(1.f, WaitLineBack * ToEnd / Off) : 0.f;
	const float HoldStep = 2.f * S.WalkSpeed * Dt / std::max(Off, 50.f);
	W.WaitHold = HoldTo >= W.WaitHold ? std::min(HoldTo, std::max(W.WaitHold, bHolds ? EdgeFade(G.Edges[W.Edge], W.S) : 0.f) + HoldStep) : std::max(HoldTo, W.WaitHold - HoldStep);
	W.Down = std::max(0.f, W.Down - Dt);
	W.DodgeTimeLeft = std::max(0.f, W.DodgeTimeLeft - Dt);
	const bool bDodging = W.DodgeTimeLeft > 0.f;
	const float SideSpeed = bDodging ? S.DodgeSideSpeed : S.LateralSpeed;
	if (S.bPurpose)
	{
		KeepLineRound(G, W, Dt, S);
	}
	// Whatever makes him stand below, he sets off again from standing.
	const float PaceBefore = W.Pace;
	W.Pace = S.bPurpose ? 0.f : 1.f;
	W.Lateral += std::max(-SideSpeed * Dt, std::min(SideSpeed * Dt, W.LateralTarget - W.Lateral));
	// The offset kept at the end of an edge comes and goes no faster than a leap, and than a walk back to the line.
	const float UnfadeRate = (bDodging ? S.DodgeSideSpeed : S.WalkSpeed) / std::max(std::fabs(W.Lateral), 50.f);
	const float Faded = EdgeFade(G.Edges[W.Edge], W.S);
	W.Unfade = bDodging ? std::min(1.f, std::max(W.Unfade, Faded) + UnfadeRate * Dt) : std::max(0.f, W.Unfade - UnfadeRate * Dt);
	if (bDodging || W.Unfade > Faded)
	{
		// Aside until the car has passed, then back to where the walkway has him at this place before he walks on.
		Result.bStandsAside = true;
		return Result;
	}
	if (W.FleeTimeLeft > 0.f && S.bFleeWise && std::floor(W.FleeTimeLeft * 2.f) != std::floor((W.FleeTimeLeft - Dt) * 2.f))
	{
		// Does the way he runs still lead away from it?
		const EFlee How = FleeHow(G, W, W.Threat, true, S);
		if (How == EFlee::TurnRound)
		{
			Reverse(G, W);
		}
		else if (How == EFlee::Stand)
		{
			Freeze(W, W.Threat, 2.f, EPause::Gawk);
			return Result;
		}
	}
	if (W.FleeTimeLeft > 0.f)
	{
		W.FleeTimeLeft -= Dt;
		Result.bFleeing = true;
	}
	else if (W.Pause > 0.f)
	{
		W.Pause -= Dt;
		if (S.bBrake && S.bPurpose && PaceBefore > 0.f && W.PauseKind != EPause::HandsUp && W.Down <= 0.f)
		{
			// The step he was at. Not over a kerb, nor onto the next walkway.
			const FEdge& On = G.Edges[W.Edge];
			W.Pace = std::max(0.f, PaceBefore - Dt / std::max(S.BrakeSeconds, 0.05f));
			const float Speed = S.WalkSpeed * W.SpeedScale * W.Pace;
			const float Last = On.Length - (On.Kind == EKind::Crossing ? 0.f : G.KerbBefore(W.Edge, W.bForward)) - 5.f;
			const float Goes = std::min(Speed * Dt, std::max(0.f, Last - W.S));
			W.S += Goes;
			Result.bMoving = Goes > 0.01f;
			Result.Speed = Result.bMoving ? Speed : 0.f;
			W.Pace = Result.bMoving ? W.Pace : 0.f;
		}
		if (W.Pause <= 0.f)
		{
			W.PauseKind = EPause::None;
			W.LateralTarget = S.bPurpose ? W.Lane * G.Edges[W.Edge].Width * 0.5f : W.LateralTarget;
		}
		return Result;
	}

	const FEdge& Current = G.Edges[W.Edge];
	const bool bFleeing = W.FleeTimeLeft > 0.f;
	if (Room && !bFleeing && W.Ahead >= 0 && Current.Kind != EKind::Crossing && WaitOnPavement(G, W, Dt, Rng, S, *Room, bCrossingUnsafe, bCrossingDangerous))
	{
		Result.bWaitingToCross = true;
		return Result;
	}
	if (Current.Kind == EKind::Crossing && W.S < 30.f && !W.bOnRoad && (!bFleeing || bCrossingDangerous))
	{
		if ((bCrossingUnsafe || bCrossingDangerous) && W.CrossingWait < S.CrossingWaitMax)
		{
			if (W.CrossingWait <= 0.f)
			{
				// Those who wait stand side by side along the kerb, not all on the line of the crossing.
				W.LateralTarget = Rng.Range(-1.f, 1.f) * (Current.Width * 0.5f + 60.f);
			}
			W.CrossingWait += Dt;
			Result.bWaitingToCross = true;
			return Result;
		}
	}
	else if (!bFleeing && Current.Kind != EKind::Crossing && W.WaitHold <= 0.f && Rng.Next() < S.PauseChancePerSecond * Dt)
	{
		W.Pause = Rng.Range(S.PauseMin, S.PauseMax);
		const bool bWindow = Current.FacadeSide != 0 && Rng.Next() >= S.PhoneShare;
		if (S.bPurpose)
		{
			// He walks on towards the side he will stand at, and stops there: standing first, he slid to it upright.
			if (W.PauseAhead == EPause::None && W.Ahead < 0)
			{
				W.PauseAhead = bWindow ? EPause::Window : EPause::Phone;
				W.PauseAheadSeconds = W.Pause;
				const float Facade = static_cast<float>(Current.FacadeSide) * (W.bForward ? 1.f : -1.f);
				W.LateralTarget = (bWindow ? Facade : (W.Lateral < 0.f ? -1.f : 1.f)) * Current.Width * 0.45f;
			}
			W.Pause = 0.f;
			W.Pace = PaceBefore;
			return Result;
		}
		W.PauseKind = bWindow ? EPause::Window : EPause::Phone;
		if (bWindow)
		{
			// Walk over to the facade: left is positive, and on a reversed walk the sides swap.
			const float Side = static_cast<float>(Current.FacadeSide) * (W.bForward ? 1.f : -1.f);
			W.LateralTarget = Side * Current.Width * 0.45f;
		}
		return Result;
	}

	if (W.PauseAhead != EPause::None)
	{
		if (bFleeing || W.Ahead >= 0)
		{
			// Too near the end of the walkway, or something else to do: not this time.
			W.PauseAhead = EPause::None;
			W.LateralTarget = W.Lane * Current.Width * 0.5f;
		}
		else if (std::fabs(W.LateralTarget - W.Lateral) < 3.f)
		{
			W.Pause = W.PauseAheadSeconds;
			W.PauseKind = W.PauseAhead;
			W.PauseAhead = EPause::None;
			return Result;
		}
	}
	W.Pace = S.bPurpose ? std::min(1.f, PaceBefore + Dt / (bFleeing ? S.PaceUpSeconds * 0.5f : S.PaceUpSeconds)) : 1.f;
	float Slows = 1.f;
	if (S.bBrake && !bFleeing && W.WaitSlot >= 0 && Current.Kind != EKind::Crossing)
	{
		// The last step to his place at the kerb.
		const float Left = Current.Length - W.S - G.KerbBefore(W.Edge, W.bForward) - WaitRowBack(W.WaitSlot, WaitColumns(Current, S), S);
		Slows = std::min(1.f, 0.3f + std::max(0.f, Left) / 70.f);
	}
	const float Speed = S.WalkSpeed * W.SpeedScale * (bFleeing ? S.FleeSpeedScale : std::min(W.Yield, W.Among)) * W.Pace * Slows;
	W.Among = std::min(1.f, W.Among + Dt);
	// Slanting back to the line he goes no faster than straight on.
	const bool bSlants = W.WaitSlot < 0 && W.WaitHold > 0.f && WaitLineBack * ToEnd < std::fabs(W.Lateral);
	const float Along = Speed * Dt * (bSlants ? 1.f / std::sqrt(1.f + WaitLineBack * WaitLineBack) : 1.f) / (S.bPurpose ? W.Stretch : 1.f);
	FPoint Before, Way;
	if (S.bPurpose)
	{
		Locate(G, W, Before, Way);
	}
	W.S += Along;
	Result.bMoving = true;
	Result.Speed = Speed;
	while (W.Edge >= 0 && W.S >= G.Edges[W.Edge].Length)
	{
		const float Over = W.S - G.Edges[W.Edge].Length;
		const int Node = NodeAhead(G, W);
		const bool bChosen = Room && !bFleeing && W.Ahead >= 0 && W.AheadNode == Node && G.IsValidEdge(W.Ahead);
		// Somebody on the road goes on over it: he does not stop in the middle for the next crossing. The end of a
		// walkway that has its kerb further back is on the road too.
		const bool bFromCrossing = G.Edges[W.Edge].Kind == EKind::Crossing;
		bool bOnRoad = static_cast<size_t>(Node) < G.MidRoad.size() && G.MidRoad[static_cast<size_t>(Node)] != 0;
		if (Room)
		{
			for (const int Other : G.NodeEdges[Node])
			{
				bOnRoad |= G.Edges[Other].Kind != EKind::Crossing && G.KerbBefore(Other, G.Edges[Other].NodeB == Node) > 0.f;
			}
		}
		int Next = bChosen ? W.Ahead : -1;
		if (Next < 0 && S.bPurpose && !bFleeing)
		{
			Next = ChooseWay(G, W, Node, Rng, S);
		}
		if (bFleeing && S.bFleeWise)
		{
			Next = ChooseWayOff(G, Node, W.Edge, W.Threat, S);
			if (Next < 0)
			{
				W.S = G.Edges[W.Edge].Length;
				Freeze(W, W.Threat, 2.f, EPause::Gawk);
				Result.bMoving = false;
				Result.bFleeing = false;
				Result.Speed = 0.f;
				return Result;
			}
		}
		Next = Next >= 0 ? Next : ChooseNext(G, Node, W.Edge, Rng, S, bFleeing, W.Threat);
		if (Room && !bFleeing && (!S.bPurpose || W.Goal < 0) && bFromCrossing && !bOnRoad && CanWaitAt(G, Next))
		{
			// On the pavement at last: he walks along it, he does not turn round on the kerb for another crossing.
			for (const int Other : G.NodeEdges[Node])
			{
				if (Other != W.Edge && G.IsValidEdge(Other) && G.Edges[Other].Kind != EKind::Crossing)
				{
					Next = Other;
					break;
				}
			}
		}
		if (Next < 0)
		{
			W.S = G.Edges[W.Edge].Length;
			break;
		}
		const bool bTurningBack = Next == W.Edge;
		// Beside the node by what he keeps of his line, whichever way he takes from there.
		W.InSide = W.OutSide;
		W.InKeep = W.OutKeep;
		// Over a link of a few steps he has no time to come to its line and leave it: he goes along beside it.
		W.OutKeep = G.Edges[Next].Length < 600.f ? W.OutKeep : 0.f;
		W.bForward = bTurningBack ? !W.bForward : (G.Edges[Next].NodeA == Node);
		W.Edge = Next;
		W.S = std::min(Over, G.Edges[Next].Length);
		W.CrossingWait = 0.f;
		W.Ahead = -1;
		W.WaitSlot = -1;
		W.WaitHold = 0.f;
		W.bOnRoad = bOnRoad || (bChosen && !bFromCrossing);
		if (S.bPurpose)
		{
			// The same side as on the last one; turned round at a dead end, he is on the line and his right has changed.
			W.LateralTarget = W.Lane * G.Edges[Next].Width * 0.5f;
			if (bTurningBack)
			{
				W.Lateral = -W.Lateral;
				W.InSide = {-W.InSide.X, -W.InSide.Y};
				W.OutSide = W.InSide;
			}
			W.PauseAhead = EPause::None;
		}
		else
		{
			PickLateral(G, W, Rng);
		}
		if (!S.bPurpose && G.Edges[Next].Kind == EKind::Crossing)
		{
			W.LateralTarget = 0.f;
		}
	}
	if (S.bPurpose && Along > 0.01f)
	{
		FPoint After;
		Locate(G, W, After, Way);
		W.Stretch = std::min(std::max(Distance(Before, After) / Along, 1.f), 3.f);
	}
	W.AtCarTime = std::max(0.f, W.AtCarTime - 0.25f * Dt);
	if (W.Out.X != 0.f || W.Out.Y != 0.f)
	{
		// Back to his walkway as he goes, after he let a car pass (StepOutOfWay).
		const float Off2 = std::sqrt(W.Out.X * W.Out.X + W.Out.Y * W.Out.Y);
		const float Keep = std::max(0.f, 1.f - 0.6f * Speed * Dt / Off2);
		W.Out = {W.Out.X * Keep, W.Out.Y * Keep};
	}
	return Result;
}
} // namespace GTPWalk
