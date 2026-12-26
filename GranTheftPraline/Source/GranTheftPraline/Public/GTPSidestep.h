#pragma once

// How somebody who walks among others steps aside in time, written without engine types so it can be tested outside
// Unreal (tools/pedestrians/sidestep_test.cpp). Units: centimetres and seconds; x and y of the ground.
//
// The push of GTPBodySpace.h came when somebody was 1.6 m ahead, half a second before they met, and one push took back
// what the other gave: a man who met two abreast on a crossing went through both (film of 26/12). Here each looks two
// seconds ahead. Of all the ways to go on, everybody he would meet rules out those that end in him; each of the two does
// his half of the way round (optimal reciprocal collision avoidance, van den Berg and others, 2011). He takes the way
// nearest to the one he wants among those that are left, so between two people as well as past one, and the two sides of
// a meeting always agree on the side without a word.

#include <algorithm>
#include <cmath>
#include <cstddef>
#include <vector>

namespace GTPSidestep
{
struct FVec
{
	float X = 0.f;
	float Y = 0.f;
};

inline FVec operator+(const FVec& A, const FVec& B)
{
	return {A.X + B.X, A.Y + B.Y};
}
inline FVec operator-(const FVec& A, const FVec& B)
{
	return {A.X - B.X, A.Y - B.Y};
}
inline FVec operator*(const FVec& A, float By)
{
	return {A.X * By, A.Y * By};
}
inline float Dot(const FVec& A, const FVec& B)
{
	return A.X * B.X + A.Y * B.Y;
}
inline float Cross(const FVec& A, const FVec& B)
{
	return A.X * B.Y - A.Y * B.X;
}
inline float Size(const FVec& A)
{
	return std::hypot(A.X, A.Y);
}

struct FSettings
{
	/** How long ahead he looks, and how soon two who are in each other already are apart. */
	float Seconds = 2.f;
	float Apart = 0.4f;
	/** Nobody further than this counts, and no more than so many. */
	float Reach = 600.f;
	std::size_t Most = 10;
};

/** A limit: he may go at any speed to the left of the line through At along Way (length 1). */
struct FLimit
{
	FVec At;
	FVec Way;
};

/**
 * What somebody else allows: From him to the other, the speed of the one and of the other, how near they may come,
 * and the part of the way round that is his (a half when the other does the same, 1 for who stands).
 */
inline FLimit LimitOf(const FVec& To, const FVec& Mine, const FVec& Yours, float Gap, float Share, const FSettings& S)
{
	const FVec Speed = Mine - Yours;
	const float Far2 = Dot(To, To);
	const float Gap2 = Gap * Gap;
	FVec Change;
	FLimit L;
	if (Far2 > Gap2)
	{
		const FVec W = Speed - To * (1.f / S.Seconds);
		const float W2 = Dot(W, W);
		const float Along = Dot(W, To);
		if (Along < 0.f && Along * Along > Gap2 * W2)
		{
			// Slower is the shortest way out.
			const float Length = std::max(std::sqrt(W2), 0.001f);
			const FVec Unit = W * (1.f / Length);
			L.Way = {Unit.Y, -Unit.X};
			Change = Unit * (Gap / S.Seconds - Length);
		}
		else
		{
			// Past him, on the side his speed points to already.
			const float Leg = std::sqrt(Far2 - Gap2);
			L.Way = Cross(To, W) > 0.f ? FVec{To.X * Leg - To.Y * Gap, To.X * Gap + To.Y * Leg} * (1.f / Far2)
									   : FVec{To.X * Leg + To.Y * Gap, -To.X * Gap + To.Y * Leg} * (-1.f / Far2);
			Change = L.Way * Dot(Speed, L.Way) - Speed;
		}
	}
	else
	{
		const FVec W = Speed - To * (1.f / S.Apart);
		const float Length = std::max(Size(W), 0.001f);
		const FVec Unit = W * (1.f / Length);
		L.Way = {Unit.Y, -Unit.X};
		Change = Unit * (Gap / S.Apart - Length);
	}
	L.At = Mine + Change * Share;
	return L;
}

/** The best speed on the line of limit Index that respects those before it; false when there is none. */
inline bool OnLimit(const std::vector<FLimit>& Limits, std::size_t Index, float Fastest, const FVec& Wanted, bool bFarthest, FVec& Out)
{
	const FLimit& L = Limits[Index];
	const float Mid = Dot(L.At, L.Way);
	const float Inside = Mid * Mid + Fastest * Fastest - Dot(L.At, L.At);
	if (Inside < 0.f)
	{
		return false;
	}
	const float Half = std::sqrt(Inside);
	float Low = -Mid - Half;
	float High = -Mid + Half;
	for (std::size_t I = 0; I < Index; ++I)
	{
		const float Turn = Cross(L.Way, Limits[I].Way);
		const float Off = Cross(Limits[I].Way, L.At - Limits[I].At);
		if (std::fabs(Turn) <= 0.00001f)
		{
			if (Off < 0.f)
			{
				return false;
			}
			continue;
		}
		const float Where = Off / Turn;
		if (Turn >= 0.f)
		{
			High = std::min(High, Where);
		}
		else
		{
			Low = std::max(Low, Where);
		}
		if (Low > High)
		{
			return false;
		}
	}
	const float Where = bFarthest ? (Dot(Wanted, L.Way) > 0.f ? High : Low) : std::max(Low, std::min(High, Dot(L.Way, Wanted - L.At)));
	Out = L.At + L.Way * Where;
	return true;
}

/** Goes through the limits one after the other; returns the first that cannot be respected, their number if all are. */
inline std::size_t Through(const std::vector<FLimit>& Limits, float Fastest, const FVec& Wanted, bool bFarthest, FVec& Out)
{
	const float Far = Size(Wanted);
	Out = bFarthest ? Wanted * Fastest : (Far > Fastest ? Wanted * (Fastest / Far) : Wanted);
	for (std::size_t I = 0; I < Limits.size(); ++I)
	{
		if (Cross(Limits[I].Way, Limits[I].At - Out) > 0.f)
		{
			const FVec Before = Out;
			if (!OnLimit(Limits, I, Fastest, Wanted, bFarthest, Out))
			{
				Out = Before;
				return I;
			}
		}
	}
	return Limits.size();
}

/**
 * The speed nearest to Wanted that respects every limit. When there is none, the one that goes least beyond those of
 * people; the first Firm limits (walls) hold all the same.
 */
inline FVec Choose(const std::vector<FLimit>& Limits, std::size_t Firm, float Fastest, const FVec& Wanted)
{
	FVec Out;
	const std::size_t Failed = Through(Limits, Fastest, Wanted, false, Out);
	float Beyond = 0.f;
	std::vector<FLimit> Own;
	for (std::size_t I = Failed; I < Limits.size(); ++I)
	{
		if (Cross(Limits[I].Way, Limits[I].At - Out) <= Beyond)
		{
			continue;
		}
		Own.assign(Limits.begin(), Limits.begin() + static_cast<std::ptrdiff_t>(std::min(Firm, I)));
		for (std::size_t J = std::min(Firm, I); J < I; ++J)
		{
			FLimit L;
			const float Turn = Cross(Limits[I].Way, Limits[J].Way);
			if (std::fabs(Turn) <= 0.00001f)
			{
				if (Dot(Limits[I].Way, Limits[J].Way) > 0.f)
				{
					continue;
				}
				L.At = (Limits[I].At + Limits[J].At) * 0.5f;
			}
			else
			{
				L.At = Limits[I].At + Limits[I].Way * (Cross(Limits[J].Way, Limits[I].At - Limits[J].At) / Turn);
			}
			const FVec Between = Limits[J].Way - Limits[I].Way;
			const float Length = Size(Between);
			if (Length < 0.00001f)
			{
				continue;
			}
			L.Way = Between * (1.f / Length);
			Own.push_back(L);
		}
		const FVec Before = Out;
		if (Through(Own, Fastest, {-Limits[I].Way.Y, Limits[I].Way.X}, true, Out) < Own.size())
		{
			Out = Before;
		}
		Beyond = Cross(Limits[I].Way, Limits[I].At - Out);
	}
	return Out;
}
} // namespace GTPSidestep
