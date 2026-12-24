#pragma once

// Does a bullet's line go through a standing person, and where (checked by tools/combat/bullet_body_test.cpp)?
//
// People have no collision for the traces of the game: a character's capsule ignores them (the camera and the sight
// of the police go through it) and a passer-by has none at all. So until 24 December no bullet ever hit anybody on
// his feet: neither the player nor, from his gun, the officers and the passers-by. A person is taken here for three
// upright drums on his axis, feet to top of the head: legs, trunk with the arms, head. No engine types.

#include <algorithm>
#include <cmath>

namespace GTPBulletBody
{
struct FVec
{
	double X = 0.0;
	double Y = 0.0;
	double Z = 0.0;
};

enum class EPart : int
{
	None = 0,
	Legs = 1,
	Trunk = 2,
	Head = 3
};

struct FShape
{
	/** Shares of the height: the legs end, the head begins. */
	double LegsTo = 0.47;
	double HeadFrom = 0.86;
	/** Half-widths (cm). */
	double LegsRadius = 18.0;
	double TrunkRadius = 24.0;
	double HeadRadius = 12.0;
};

struct FHit
{
	EPart Part = EPart::None;
	/** Along the line, where it is nearest to the axis (cm), and that point. */
	double Along = 0.0;
	FVec Point;
};

/** Dir is a unit vector. Bottom and TopZ: the axis of the person. Only between MinCm and MaxCm along the line. */
inline FHit Find(const FVec& From, const FVec& Dir, const FVec& Bottom, double TopZ, double MinCm, double MaxCm, const FShape& S = FShape())
{
	FHit Hit;
	const double Flat = Dir.X * Dir.X + Dir.Y * Dir.Y;
	const double Height = TopZ - Bottom.Z;
	if (Flat < 1e-4 || Height < 1.0)
	{
		return Hit; // straight up or down: nobody shoots so
	}
	// Nearest to the axis, seen from above, and not beyond the ends: a gun held against the chest still hits it.
	const double Nearest = ((Bottom.X - From.X) * Dir.X + (Bottom.Y - From.Y) * Dir.Y) / Flat;
	if (Nearest < MinCm - S.TrunkRadius || Nearest > MaxCm + S.TrunkRadius)
	{
		return Hit;
	}
	const double Along = std::clamp(Nearest, MinCm, std::max(MinCm, MaxCm));
	const FVec P{From.X + Dir.X * Along, From.Y + Dir.Y * Along, From.Z + Dir.Z * Along};
	const double Share = (P.Z - Bottom.Z) / Height;
	if (Share < 0.0 || Share > 1.0)
	{
		return Hit;
	}
	const EPart Part = Share < S.LegsTo ? EPart::Legs : Share < S.HeadFrom ? EPart::Trunk : EPart::Head;
	const double Radius = Part == EPart::Legs ? S.LegsRadius : Part == EPart::Trunk ? S.TrunkRadius : S.HeadRadius;
	const double Dx = P.X - Bottom.X;
	const double Dy = P.Y - Bottom.Y;
	if (Dx * Dx + Dy * Dy > Radius * Radius)
	{
		return Hit;
	}
	Hit.Part = Part;
	Hit.Along = Along;
	Hit.Point = P;
	return Hit;
}

/** The bone that stands for a part (GTPDamage::ZoneFromBone, GTPHit::ZoneFromBone). */
inline const char* BoneOf(EPart Part)
{
	return Part == EPart::Head ? "head" : Part == EPart::Legs ? "thigh_r" : "spine_03";
}

/** A bullet of the police through the door or the glass of the player's car: what is left of it, and what it leaves him. */
constexpr float ThroughCarShare = 0.35f;
constexpr float KeptAtTheWheel = 10.f;
inline float DamageAtTheWheel(float Damage, float Health)
{
	return std::max(0.f, std::min(Damage * ThroughCarShare, Health - KeptAtTheWheel));
}
} // namespace GTPBulletBody
