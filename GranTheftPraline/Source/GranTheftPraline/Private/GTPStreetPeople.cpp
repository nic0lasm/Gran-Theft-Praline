#include "GTPStreetPeople.h"

#include "Engine/World.h"

namespace GTPStreetPeopleLocal
{
	struct FTold
	{
		TWeakObjectPtr<const UWorld> World;
		std::vector<GTPPersonAhead::FPerson> OnRoad;
	};

	static FTold& Told()
	{
		static FTold Stored;
		return Stored;
	}
}

void GTPStreetPeople::Tell(const UWorld* World, std::vector<GTPPersonAhead::FPerson>&& People)
{
	GTPStreetPeopleLocal::FTold& Told = GTPStreetPeopleLocal::Told();
	Told.World = World;
	Told.OnRoad = MoveTemp(People);
}

const std::vector<GTPPersonAhead::FPerson>& GTPStreetPeople::OnRoad(const UWorld* World)
{
	static const std::vector<GTPPersonAhead::FPerson> Nobody;
	const GTPStreetPeopleLocal::FTold& Told = GTPStreetPeopleLocal::Told();
	return World && Told.World.Get() == World ? Told.OnRoad : Nobody;
}
