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
 * Everybody also had the same body of the pack, which has a strong and a thin one of each sex: a quarter of the people are
 * strong, a fifth thin, the same near the player (a body of that build) as from afar (the far mesh, wider or narrower).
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

enum class EBuild : std::uint8_t
{
	Normal,
	Strong,
	Thin
};
constexpr int NumBuilds = 3;
constexpr float StrongShare = 0.25f;
constexpr float ThinShare = 0.20f;
/** The three builds as the pack spells them in its names, and its folders. */
constexpr const char* Tags[NumBuilds] = {"nrw", "ovw", "unw"};
constexpr const char* Folders[NumBuilds] = {"NormalWeight", "OverWeight", "UnderWeight"};

/** The build of person number Who, always the same; Normal where the project has no body of the one drawn. */
inline EBuild BuildOf(std::uint32_t Who, bool bStrongThere, bool bThinThere)
{
	std::uint32_t State = Who * 15485863u + 29u;
	const float Drawn = GTPWinterClothes::Next(State);
	if (Drawn < StrongShare)
	{
		return bStrongThere ? EBuild::Strong : EBuild::Normal;
	}
	return Drawn < StrongShare + ThinShare && bThinThere ? EBuild::Thin : EBuild::Normal;
}

/** The build of the body number Slot of a sex among those kept ready: the shares above from the first few bodies on. */
inline EBuild BuildOfBody(int Slot, bool bStrongThere, bool bThinThere)
{
	constexpr EBuild N = EBuild::Normal, S = EBuild::Strong, T = EBuild::Thin;
	constexpr EBuild Order[20] = {N, S, N, T, N, S, N, N, T, S, N, N, S, T, N, N, S, N, T, N};
	const EBuild Is = Order[(Slot < 0 ? 0 : Slot) % 20];
	return (Is == S && !bStrongThere) || (Is == T && !bThinThere) ? N : Is;
}

/** How badly a body of build Has suits somebody of build Wants: 0 it is his, 1 the next one, 2 strong for thin. */
inline int Misfit(EBuild Wants, EBuild Has)
{
	return Wants == Has ? 0 : (Wants == EBuild::Normal || Has == EBuild::Normal ? 1 : 2);
}

/** The far mesh has one build: how much wider it is drawn, and how much deeper (little, the steps are drawn with it). */
inline FSize FarSizeOf(const FSize& Size, EBuild Build)
{
	const float Side = Build == EBuild::Strong ? 1.12f : (Build == EBuild::Thin ? 0.93f : 1.f);
	const float Front = Build == EBuild::Strong ? 1.04f : (Build == EBuild::Thin ? 0.98f : 1.f);
	return {Size.Side * Side, Size.Front * Front, Size.Up};
}

/** His size on the body he was given near the player: one of another build is drawn as the far mesh was, he does not change. */
inline FSize NearSizeOf(const FSize& Size, EBuild Wants, EBuild Has)
{
	const FSize His = FarSizeOf(Size, Wants);
	const FSize Its = FarSizeOf(FSize(), Has);
	return {His.Side / Its.Side, His.Front / Its.Front, His.Up};
}

/** A walk City Sample recorded for one sex and one build. */
struct FWalk
{
	bool bWoman = false;
	EBuild Build = EBuild::Normal;
	/** Under the pack's Anims/Loco. */
	const char* Clip = "";
	/** What it goes when it is played as it is (cm/s), as probe_bodies.py read it. */
	float Speed = 0.f;
};
/**
 * Two are not what their name says. The strong men's own VarE slips 5 cm a step, the normal men's 1.7 on the same body: they
 * borrow it. The strong women's VarA stays on the spot, the same steps as the two others otherwise: the crowd moves the
 * bodies itself, so it is given the speed of those.
 */
constexpr int NumWalks = 19;
constexpr FWalk Walks[NumWalks] = {
	{false, EBuild::Normal, "MTN_N_Walk_F", 140.f},
	{false, EBuild::Normal, "MTN_Set/MTN_N_Walk_F_VarB", 137.f},
	{false, EBuild::Normal, "MTN_Set/MTN_N_Walk_F_VarE", 147.f},
	{false, EBuild::Normal, "MTN_Set/MTN_N_Walk_F_VarF", 140.f},
	{false, EBuild::Strong, "MTO_Set/MTO_N_Walk_F_VarB", 137.f},
	{false, EBuild::Strong, "MTN_Set/MTN_N_Walk_F_VarE", 147.f},
	{false, EBuild::Strong, "MTO_Set/MTO_N_Walk_F_VarF", 140.f},
	{false, EBuild::Thin, "MTU_Set/MTU_N_Walk_F_VarB", 137.f},
	{false, EBuild::Thin, "MTU_Set/MTU_N_Walk_F_VarE", 147.f},
	{false, EBuild::Thin, "MTU_Set/MTU_N_Walk_F_VarF", 140.f},
	{true, EBuild::Normal, "FTN_Set/FTN_N_Walk_F", 140.f},
	{true, EBuild::Normal, "FTN_Set/FTN_N_Walk_F_VarA", 140.f},
	{true, EBuild::Normal, "FTN_Set/FTN_N_Walk_F_VarB", 141.f},
	{true, EBuild::Strong, "FTO_Set/FTO_N_Walk_F", 140.f},
	{true, EBuild::Strong, "FTO_Set/FTO_N_Walk_F_VarA", 140.f},
	{true, EBuild::Strong, "FTO_Set/FTO_N_Walk_F_VarB", 141.f},
	{true, EBuild::Thin, "FTU_Set/FTU_N_Walk_F", 140.f},
	{true, EBuild::Thin, "FTU_Set/FTU_N_Walk_F_VarA", 140.f},
	{true, EBuild::Thin, "FTU_Set/FTU_N_Walk_F_VarB", 141.f},
};

/**
 * The walk of the body number Nth of its sex and build, among those There (a flag for each of Walks); -1: none of his own,
 * he walks as everybody did until now.
 */
inline int WalkOfBody(int Nth, bool bWoman, EBuild Build, const bool (&There)[NumWalks])
{
	int Count = 0;
	for (int I = 0; I < NumWalks; ++I)
	{
		Count += There[I] && Walks[I].bWoman == bWoman && Walks[I].Build == Build ? 1 : 0;
	}
	int Left = Count > 0 && Nth >= 0 ? Nth % Count : -1;
	for (int I = 0; I < NumWalks && Left >= 0; ++I)
	{
		if (There[I] && Walks[I].bWoman == bWoman && Walks[I].Build == Build && Left-- == 0)
		{
			return I;
		}
	}
	return -1;
}

/** A way to stand of the pack, recorded for a sex and a build: seven to forty seconds in which he shifts his weight and looks about. */
struct FStand
{
	bool bWoman = false;
	EBuild Build = EBuild::Normal;
	/** Under the pack's Anims/Loco. */
	const char* Clip = "";
};

/** tools/pedestrians/more_stands_files.txt copies them. As many for each sex and build, together. */
constexpr int StandsEach = 4;
constexpr int NumStands = 2 * NumBuilds * StandsEach;
constexpr FStand Stands[NumStands] = {
	{false, EBuild::Normal, "MTN_Set/MTN_N_Idle"},
	{false, EBuild::Normal, "MTN_Set/MTN_N_Idle_B"},
	{false, EBuild::Normal, "MTN_Set/MTN_N_Idle_C"},
	{false, EBuild::Normal, "MTN_Set/MTN_N_Idle_D"},
	{false, EBuild::Strong, "MTO_Set/MTO_N_Idle"},
	{false, EBuild::Strong, "MTO_Set/MTO_N_Idle_B"},
	{false, EBuild::Strong, "MTO_Set/MTO_N_Idle_C"},
	{false, EBuild::Strong, "MTO_Set/MTO_N_Idle_D"},
	{false, EBuild::Thin, "MTU_Set/MTU_N_Idle"},
	{false, EBuild::Thin, "MTU_Set/MTU_N_Idle_B"},
	{false, EBuild::Thin, "MTU_Set/MTU_N_Idle_C"},
	{false, EBuild::Thin, "MTU_Set/MTU_N_Idle_D"},
	{true, EBuild::Normal, "FTN_Set/FTN_N_Idle_Base"},
	{true, EBuild::Normal, "FTN_Set/FTN_N_Idle_VarA"},
	{true, EBuild::Normal, "FTN_Set/FTN_N_Idle_VarB"},
	{true, EBuild::Normal, "FTN_Set/FTN_N_Idle_VarC"},
	{true, EBuild::Strong, "FTO_Set/FTO_N_Idle_Base"},
	{true, EBuild::Strong, "FTO_Set/FTO_N_Idle_VarA"},
	{true, EBuild::Strong, "FTO_Set/FTO_N_Idle_VarB"},
	{true, EBuild::Strong, "FTO_Set/FTO_N_Idle_VarC"},
	{true, EBuild::Thin, "FTU_Set/FTU_N_Idle_Base"},
	{true, EBuild::Thin, "FTU_Set/FTU_N_Idle_VarA"},
	{true, EBuild::Thin, "FTU_Set/FTU_N_Idle_VarB"},
	{true, EBuild::Thin, "FTU_Set/FTU_N_Idle_VarC"},
};

/**
 * How he stands this time: the Nth of those of his sex and build that are There, another one the next time he stops;
 * -1 when the project has none. Avoid: the one his neighbour has, left out as long as there is another.
 */
inline int StandOf(int Nth, bool bWoman, EBuild Build, const bool (&There)[NumStands], int Avoid = -1)
{
	int Can[StandsEach] = {};
	int Count = 0;
	bool bAvoided = false;
	for (int I = 0; I < NumStands; ++I)
	{
		const bool bHis = There[I] && Stands[I].bWoman == bWoman && Stands[I].Build == Build;
		bAvoided |= bHis && I == Avoid;
		if (bHis && I != Avoid && Count < StandsEach)
		{
			Can[Count++] = I;
		}
	}
	return Count > 0 && Nth >= 0 ? Can[Nth % Count] : (bAvoided ? Avoid : -1);
}
} // namespace GTPBodyKinds
