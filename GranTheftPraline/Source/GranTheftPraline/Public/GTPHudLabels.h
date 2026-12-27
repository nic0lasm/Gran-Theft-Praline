#pragma once

// Names of places on the screen that do not cover one another (GTPHudMissions). Plain C++ (no engine), checked by
// tools/missions/mission_test.
#include <algorithm>
#include <vector>

namespace GTPHudLabels
{
	/** On the screen, from its upper left corner (pixels). */
	struct FBox
	{
		float Left = 0.f;
		float Top = 0.f;
		float Width = 0.f;
		float Height = 0.f;

		bool Meets(const FBox& Other, float Gap) const
		{
			return Left < Other.Left + Other.Width + Gap && Other.Left < Left + Width + Gap && Top < Other.Top + Other.Height + Gap && Other.Top < Top + Height + Gap;
		}
	};

	/**
	 * Puts Label where it is, or as little further down as leaves it clear of all of Taken by Gap, and adds it to them: who
	 * is put first keeps his place. False, and nothing is added, when it would go past Bottom.
	 */
	inline bool Put(FBox& Label, std::vector<FBox>& Taken, float Gap, float Bottom)
	{
		// Each step goes under one that is not met again, so there are no more steps than boxes.
		for (std::size_t Step = 0; Step <= Taken.size(); ++Step)
		{
			const auto Met = std::find_if(Taken.begin(), Taken.end(), [&Label, Gap](const FBox& Other) { return Label.Meets(Other, Gap); });
			if (Met == Taken.end())
			{
				if (Label.Top + Label.Height > Bottom)
				{
					return false;
				}
				Taken.push_back(Label);
				return true;
			}
			Label.Top = std::max(Label.Top, Met->Top + Met->Height + Gap);
		}
		return false;
	}
}
