#pragma once

// Which data files a city map reads. No engine type here: tools/city/tests/city_map_test.cpp tests the rule.
//
// The street that is played is a copy of the generated map with the real fronts on it, and the generated map stays as it
// is (it is not in Git): L_City_RueDeLaRepublique_Facades is a copy of L_City_RueDeLaRepublique. The lanes, the
// parking slots, the walkways, the mini-map, the night lights, the flight circuit and the sound grids are made from the
// same streets for both, under the name of the generated map. A copy reads those, never files of its own: a second set
// of files would go stale the day the first is made again.

#include <string_view>

namespace GTPCityMap
{
/** "L_City_RueDeLaRepublique" for "L_City_RueDeLaRepublique_Facades": what follows the name of the street is the name of
 *  the copy. Any other name comes back whole. */
template <typename CharType>
constexpr std::basic_string_view<CharType> DataName(std::basic_string_view<CharType> Map)
{
	constexpr char Prefix[] = "L_City_";
	constexpr std::size_t PrefixLength = sizeof(Prefix) - 1;
	if (Map.size() <= PrefixLength)
	{
		return Map;
	}
	for (std::size_t Index = 0; Index < PrefixLength; ++Index)
	{
		if (Map[Index] != static_cast<CharType>(Prefix[Index]))
		{
			return Map;
		}
	}
	const std::size_t Copy = Map.find(static_cast<CharType>('_'), PrefixLength);
	return Copy == std::basic_string_view<CharType>::npos || Copy == PrefixLength ? Map : Map.substr(0, Copy);
}
}

#ifdef TEXT
/** The same on the engine's strings. */
inline FString GTPCityDataName(const FString& MapName)
{
	const std::basic_string_view<TCHAR> Name = GTPCityMap::DataName(std::basic_string_view<TCHAR>(*MapName, static_cast<std::size_t>(MapName.Len())));
	return MapName.Left(static_cast<int32>(Name.size()));
}
#endif
