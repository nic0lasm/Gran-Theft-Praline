// The files a city map and its copies read (GTPCityMap.h), outside Unreal:
//   g++ -O2 -std=c++17 -Wall -Wextra -Werror -I GranTheftPraline/Source/GranTheftPraline/Public tools/city/tests/city_map_test.cpp -o /tmp/city_map_test && /tmp/city_map_test

#include "GTPCityMap.h"

#include <cstdio>

namespace
{
int Failed = 0;

template <typename CharType>
void Expect(std::basic_string_view<CharType> Map, std::basic_string_view<CharType> Wanted, const char* What)
{
	const bool bOk = GTPCityMap::DataName(Map) == Wanted;
	Failed += bOk ? 0 : 1;
	std::printf("%s %s\n", bOk ? "ok  " : "FAIL", What);
}
}

int main()
{
	using V = std::string_view;
	Expect(V("L_City_RueDeLaRepublique"), V("L_City_RueDeLaRepublique"), "the generated map reads its own files");
	Expect(V("L_City_RueDeLaRepublique_Facades"), V("L_City_RueDeLaRepublique"), "its copy reads the same");
	Expect(V("L_City_RueDeLaRepublique_Facades_2"), V("L_City_RueDeLaRepublique"), "a copy of the copy too");
	Expect(V("L_City_CellP0000M0250"), V("L_City_CellP0000M0250"), "a cell is left alone");
	Expect(V("L_RueRepublique"), V("L_RueRepublique"), "a map of another kind is left alone");
	Expect(V("L_Interior_fast_food"), V("L_Interior_fast_food"), "an interior is left alone");
	Expect(V("L_City_"), V("L_City_"), "a prefix alone");
	Expect(V("L_City__X"), V("L_City__X"), "no street between the two");
	Expect(V(""), V(""), "nothing");
	Expect(std::u16string_view(u"L_City_Quarter_Test"), std::u16string_view(u"L_City_Quarter"), "wide characters, as in the engine on Windows");
	std::printf("%s\n", Failed == 0 ? "all good" : "FAILED");
	return Failed == 0 ? 0 : 1;
}
