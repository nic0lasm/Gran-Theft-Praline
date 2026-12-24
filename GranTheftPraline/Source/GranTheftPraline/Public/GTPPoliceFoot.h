#pragma once

// The police on foot where no road leads: when a car stops to let its officers out further away than usual, and the way
// they walk. One walkable place in five of the map is more than 35 m from the nearest lane (rue de la Republique,
// pedestrian: 51 m); the cars then went round the block, for good, and nobody ever came (run of 24/12: four cars, 100 s,
// never nearer than 52 m). No Unreal types: tools/vehicles/wanted_sim/police_foot_test.cpp checks it outside the engine.

#include "GTPWalkRoute.h"

#include <vector>

namespace GTPPoliceFoot
{
	struct FSettings
	{
		/** A car this near to him (straight, m) may let its officers out for the walk; nearer than NearM they get out as always. */
		float ReachM = 120.f;
		float NearM = 35.f;
		/** So long with cars within reach and none coming nearer (s). */
		float WaitS = 15.f;
		/** The longest walk (m): the other bank of the river is within reach in a straight line, not on foot. */
		float LongestWalkM = 260.f;
		/** Without the walkways of the map: straight, and only from here (m). */
		float StraightM = 60.f;
		/** The car stops for this long at most (s); they get out once it is slower than this (km/h). */
		float StopS = 9.f;
		float StopKmh = 8.f;
		/** An officer left further than this from him (m) for so long (s) is out of the hunt: he keeps nobody else from getting out. */
		float LeftM = 160.f;
		float LeftS = 10.f;
		/** Nearer than this to where he goes (m) he walks straight there. */
		float StraightWalkM = 12.f;
	};

	/** Counts the time cars spend within reach of a player on foot without one coming near him. */
	struct FWatch
	{
		float Seconds = 0.f;

		/**
		 * One frame; true when a car should stop and let its officers out. bAfoot: on foot, or sitting in a car that
		 * stands. bPlaceKnown: the police know where he is; hidden, nothing is counted and nobody gets out, so that a
		 * hiding place stays one. NearestCarM, NearestOfficerM: negative when there is none.
		 */
		bool Step(const FSettings& S, float DeltaSeconds, int Stars, bool bAfoot, bool bPlaceKnown, float NearestCarM, float NearestOfficerM)
		{
			const bool bCarThere = NearestCarM >= 0.f && NearestCarM <= S.NearM;
			const bool bOfficerComes = NearestOfficerM >= 0.f && NearestOfficerM <= S.LeftM;
			if (Stars <= 0 || !bAfoot || bCarThere || bOfficerComes)
			{
				Seconds = 0.f;
				return false;
			}
			const bool bWithinReach = NearestCarM >= 0.f && NearestCarM <= S.ReachM;
			if (!bPlaceKnown || !bWithinReach)
			{
				return false; // kept: the cars that go round the block come back
			}
			Seconds += DeltaSeconds;
			return Seconds >= S.WaitS;
		}
	};

	/** The length of a way that starts at From (m). */
	inline float Metres(const GTPWalk::FPoint& From, const std::vector<GTPWalk::FPoint>& Way)
	{
		float Cm = 0.f;
		GTPWalk::FPoint At = From;
		for (const GTPWalk::FPoint& Point : Way)
		{
			Cm += GTPWalk::Distance(At, Point);
			At = Point;
		}
		return Cm * 0.01f;
	}

	/** How far an officer walks from From to To (m); negative: not on foot, or too far (LongestWalkM). */
	inline float WalkMetres(const FSettings& S, const GTPWalk::FGraph& Walkways, const GTPWalk::FPoint& From, const GTPWalk::FPoint& To)
	{
		const float StraightM = GTPWalk::Distance(From, To) * 0.01f;
		if (Walkways.Edges.empty())
		{
			return StraightM <= S.StraightM ? StraightM : -1.f;
		}
		const std::vector<GTPWalk::FPoint> Way = GTPWalkRoute::Way(Walkways, From, To);
		// One point only: he is nearer than the walkways are, or no walkway leads there.
		const float WayM = Metres(From, Way);
		const bool bNoWay = Way.size() < 2 && StraightM > S.StraightM;
		return bNoWay || WayM > S.LongestWalkM ? -1.f : WayM;
	}

	/** The way an officer follows: its points one after the other, looked for again when he goes elsewhere. */
	struct FWalk
	{
		std::vector<GTPWalk::FPoint> Points;
		std::size_t Next = 0;
		GTPWalk::FPoint Goal;
		/** The least that was left to walk to the next point (cm), and the time since it got less (s). */
		float LeastCm = 0.f;
		float HeldS = 0.f;
		int Skipped = 0;

		void Clear()
		{
			Points.clear();
			Next = 0;
		}

		/** The point to walk to from At, on the way to InGoal. */
		GTPWalk::FPoint Step(const FSettings& S, const GTPWalk::FGraph& Walkways, const GTPWalk::FPoint& At, const GTPWalk::FPoint& InGoal, float DeltaSeconds)
		{
			if (Walkways.Edges.empty() || GTPWalk::Distance(At, InGoal) <= S.StraightWalkM * 100.f)
			{
				Clear();
				return InGoal;
			}
			if (Next >= Points.size() || GTPWalk::Distance(Goal, InGoal) > 600.f)
			{
				Points = GTPWalkRoute::Way(Walkways, At, InGoal);
				Goal = InGoal;
				Start(0);
			}
			while (Next + 1 < Points.size() && GTPWalk::Distance(At, Points[Next]) < 250.f)
			{
				Start(Next + 1);
			}
			const float LeftCm = GTPWalk::Distance(At, Points[Next]);
			if (LeftCm < LeastCm - 30.f)
			{
				LeastCm = LeftCm;
				HeldS = 0.f;
			}
			else
			{
				HeldS += DeltaSeconds;
			}
			// That point stands in something he cannot get round: on to the next one.
			if (HeldS > 5.f && Next + 1 < Points.size())
			{
				++Skipped;
				Start(Next + 1);
			}
			return Points[Next];
		}

	private:
		void Start(std::size_t Point)
		{
			Next = Point;
			LeastCm = 1.e9f;
			HeldS = 0.f;
		}
	};
}
