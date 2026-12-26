#pragma once

#include "CoreMinimal.h"
#include "Misc/CommandLine.h"
#include "Misc/ConfigCacheIni.h"
#include "Misc/Parse.h"

/**
 * A setting of the crowd that touches the picture or the speed: read in DefaultGame.ini, section [GTPCrowdSwitches],
 * under the name it has on the command line, then on the command line (-Name=N), which wins. Neither: Value as it is.
 */
namespace GTPCrowdSwitch
{
	inline void Read(const TCHAR* Name, int32& Value)
	{
		if (GConfig)
		{
			GConfig->GetInt(TEXT("GTPCrowdSwitches"), Name, Value, GGameIni);
		}
		FParse::Value(FCommandLine::Get(), *(FString(Name) + TEXT("=")), Value);
	}
}
