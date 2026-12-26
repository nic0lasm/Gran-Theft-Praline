#pragma once

#include <cstddef>
#include <cstdint>
#include <utility>
#include <vector>

#include "GTPWinterClothes.h"

/**
 * Who gets which head (docs/gameplay/pedestrians-mass.md). Everybody near the player had one of three heads of his sex,
 * drawn at random: the same face twice in view on most films, when the pack has six. The heads are dealt like cards
 * instead: all of them go round before one comes back, and never the same twice running.
 * Engine-free, tested by tools/pedestrians/body_kinds_test.cpp.
 */
namespace GTPBodyKinds
{
/** Heads of each sex in the pack: m_001 to m_006, f_001 to f_006. */
constexpr int MostHeads = 6;
/** What the crowd drew from until now. */
constexpr int HeadsBefore = 3;

/** The card of a turn: a shuffled pack, then another, whoever ends one never opening the next. */
inline int DealtAt(int Turn, int Cards)
{
	if (Cards <= 1 || Turn < 0)
	{
		return 0;
	}
	if (Cards == 2)
	{
		return Turn % 2;
	}
	const auto Shuffled = [Cards](int Pack)
	{
		std::vector<int> Order(static_cast<std::size_t>(Cards));
		for (int I = 0; I < Cards; ++I)
		{
			Order[static_cast<std::size_t>(I)] = I;
		}
		std::uint32_t State = static_cast<std::uint32_t>(Pack) * 0x9E3779B1u + 0x51u;
		for (int I = Cards - 1; I > 0; --I)
		{
			const int Drawn = static_cast<int>(GTPWinterClothes::Next(State) * static_cast<float>(I + 1));
			std::swap(Order[static_cast<std::size_t>(I)], Order[static_cast<std::size_t>(Drawn > I ? I : Drawn)]);
		}
		return Order;
	};
	const int Pack = Turn / Cards;
	std::vector<int> Order = Shuffled(Pack);
	// The last card of a pack of three or more is never moved by this, so the pack before is known as it was shuffled.
	if (Pack > 0 && Order.front() == Shuffled(Pack - 1).back())
	{
		std::swap(Order[0], Order[1]);
	}
	return Order[static_cast<std::size_t>(Turn % Cards)];
}

/** A person's own size, as scales of a body: across the shoulders, from back to front, and in height. */
struct FSize
{
	float Side = 1.f;
	float Front = 1.f;
	float Up = 1.f;
};

/** How much broader or narrower than his height asks somebody is at most. */
constexpr float SlimSpread = 0.04f;

/**
 * The size of person number Who, Tall times the height of the body. Broader or narrower across only: from back to front
 * a step would be longer than the way he goes, and his feet would slide.
 */
inline FSize SizeOf(std::uint32_t Who, float Tall)
{
	std::uint32_t State = Who * 104729u + 11u;
	return {Tall * (1.f - SlimSpread + 2.f * SlimSpread * GTPWinterClothes::Next(State)), Tall, Tall};
}
} // namespace GTPBodyKinds
