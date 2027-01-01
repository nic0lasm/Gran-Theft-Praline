#include "GTPGameInstance.h"

#include "GTPCardMemory.h"
#include "GTPPace.h"
#include "GeneralProjectSettings.h"
#include "Misc/CommandLine.h"
#include "Misc/Parse.h"

void UGTPGameInstance::Init()
{
	Super::Init();

	if (FParse::Param(FCommandLine::Get(), TEXT("SkipTitle")))
	{
		bTitleDismissed = true;
	}
	GTPPace::Start();
	GTPCardMemory::Start();
}

void UGTPGameInstance::Shutdown()
{
	GTPCardMemory::Stop();
	GTPPace::Stop();
	Super::Shutdown();
}

FString UGTPGameInstance::GetDisplayVersion() const
{
	const UGeneralProjectSettings* Settings = GetDefault<UGeneralProjectSettings>();
	return Settings ? Settings->ProjectVersion : FString();
}
