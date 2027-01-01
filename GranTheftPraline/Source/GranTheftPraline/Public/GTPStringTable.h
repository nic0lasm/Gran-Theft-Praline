#pragma once

// Text tables of the game, French and English side by side. No Unreal types in
// this header, so tools/ui/tests/cpp compiles and checks it with a plain C++
// compiler (same keys in both languages, same {n} placeholders, no duplicates).
//
// Adding a string: add one row to GTPUI::Entries with a dotted key, both
// translations, and read it in game with GTPLoc(TEXT("key")) or
// GTPLocFormat(TEXT("key"), Args) (GTPLocalization.h). Texts are UTF-8.
//
// Conventions: keys are "area.name"; {0}, {1} are placeholders filled by
// FText::Format; the French text is the reference, the English one is
// checked against it by the test (same placeholders).

#include <cstddef>
#include <cstring>

namespace GTPUI
{
enum class ELanguage
{
	French = 0,
	English = 1,
};

struct FStringEntry
{
	const char* Key;
	const char* French;
	const char* English;
};

inline constexpr FStringEntry Entries[] = {
	// Title screen and menus
	{"menu.title.heading", "GRAN THEFT PRALINE", "GRAN THEFT PRALINE"},
	{"menu.title.subtitle", "Lyon, Presqu'île · version {0}", "Lyon, Presqu'île · version {0}"},
	{"menu.title.subtitle_no_version", "Lyon, Presqu'île", "Lyon, Presqu'île"},
	{"menu.play", "Jouer", "Play"},
	{"menu.quit", "Quitter", "Quit"},
	{"menu.settings", "Réglages", "Settings"},
	{"menu.controls", "Commandes", "Controls"},
	{"menu.credits", "Crédits", "Credits"},
	{"menu.back", "Retour", "Back"},
	{"menu.pause.heading", "Pause", "Paused"},
	{"menu.pause.resume", "Reprendre", "Resume"},
	{"menu.pause.quit", "Quitter le jeu", "Quit game"},

	// Settings screen (each line is "label : value", the value is chosen by clicking)
	{"settings.heading", "Réglages", "Settings"},
	{"settings.language", "Langue : {0}", "Language: {0}"},
	{"settings.graphics", "Graphismes : {0}", "Graphics: {0}"},
	{"settings.volume", "Volume : {0} %", "Volume: {0}%"},
	{"settings.sensitivity", "Sensibilité de la vue : {0} %", "Look sensitivity: {0}%"},
	{"settings.invert_y", "Vue verticale inversée : {0}", "Invert vertical look: {0}"},
	{"settings.keyboard", "Clavier : {0}", "Keyboard: {0}"},
	{"settings.minimap", "Mini-carte : {0}", "Minimap: {0}"},
	{"settings.minimap_zoom", "Zoom de la mini-carte : {0}", "Minimap zoom: {0}"},
	{"settings.hint", "Cliquer sur une ligne change sa valeur. Les réglages sont enregistrés.",
		"Click a line to change its value. Settings are saved."},

	// Values
	{"value.on", "Oui", "On"},
	{"value.off", "Non", "Off"},
	{"value.lang.fr", "Français", "Français"},
	{"value.lang.en", "English", "English"},
	{"value.gfx.m1", "Fluide (M1)", "Smooth (M1)"},
	{"value.gfx.fidelity", "Fidélité", "Fidelity"},
	{"value.gfx.ultra", "Ultra", "Ultra"},
	{"value.kb.auto", "Automatique", "Automatic"},
	{"value.kb.azerty", "AZERTY", "AZERTY"},
	{"value.kb.qwerty", "QWERTY", "QWERTY"},
	{"value.zoom.near", "Proche", "Near"},
	{"value.zoom.medium", "Moyen", "Medium"},
	{"value.zoom.far", "Loin", "Far"},

	// HUD, shared with the other HUD elements
	{"prompt.enter_vehicle", "Monter", "Get in"},
	{"prompt.exit_vehicle", "Descendre", "Get out"},
	{"message.no_room_to_exit", "Pas la place de descendre ici. Avancez un peu.", "No room to get out here. Drive on a little."},
	{"message.lose_police", "La police vous poursuit. Sortez de sa vue et restez caché jusqu'à ce que les étoiles s'éteignent.",
		"The police are after you. Get out of their sight and stay hidden until the stars go out."},
	{"hud.died", "Vous êtes mort", "You died"},
	{"hud.back_street", "Vous repartez de : {0}", "You start again from: {0}"},
	{"hud.back_start", "Vous repartez du point de départ", "You start again from the starting point"},
	{"hud.reloading", "Rechargement…", "Reloading…"},
	{"Weapon.Pistol9", "Pistolet 9 mm", "9 mm pistol"},
	{"Weapon.Carbine", "Carabine", "Carbine"},
	{"Weapon.Fist", "Poings", "Fists"},
	// Missions (converted from Content/Data/Missions/strings.tsv)
	{"mission.start.prompt", "Commencer : {0}", "Start: {0}"},
	{"mission.holdup.title", "Braquer la boutique", "Rob the shop"},
	{"mission.holdup.brief", "Entrez dans le fast-food, faites vider la caisse, puis semez la police.", "Walk into the fast-food restaurant, have the till emptied, then lose the police."},
	{"mission.order.title", "Voler une voiture sur commande", "Steal a car to order"},
	{"mission.order.brief", "Un client veut la voiture garée près de la place Bellecour. Volez-la et livrez-la sans trop l'abîmer.", "A client wants the car parked near place Bellecour. Steal it and deliver it without wrecking it."},
	{"mission.flee.title", "Semer la police", "Lose the police"},
	{"mission.flee.brief", "Les policiers vous ont repéré. Échappez-leur en moins de 5 minutes.", "The police have spotted you. Get away from them in under 5 minutes."},
	{"objective.holdup.enter", "Entrez dans le restaurant", "Go into the restaurant"},
	{"objective.holdup.take_cash", "Faites vider la caisse", "Get the till emptied"},
	{"objective.holdup.escape", "Semez la police", "Lose the police"},
	{"objective.order.steal", "Volez la voiture marquée sur la carte", "Steal the car marked on the map"},
	{"objective.order.deliver", "Livrez la voiture rue Jean-de-Tournes", "Deliver the car in rue Jean-de-Tournes"},
	{"objective.flee.lose", "Échappez aux policiers", "Get away from the police"},
	{"mission.result.success", "Mission accomplie : +{0} €", "Mission complete: +{0} €"},
	{"mission.result.failed", "Mission échouée", "Mission failed"},
	{"mission.fail.player.arrested", "Vous avez été arrêté", "You were arrested"},
	{"mission.fail.player.died", "Vous êtes mort", "You died"},
	{"mission.fail.vehicle.destroyed", "La voiture est détruite", "The car is destroyed"},
	{"mission.fail.vehicle_abandoned", "Vous avez abandonné la voiture", "You abandoned the car"},
	{"mission.fail.time", "Temps écoulé", "Time is up"},
	{"mission.retry", "Réessayer", "Retry"},
	{"mission.abandon", "Abandonner", "Give up"},
	{"mission.keys.start", "E / croix droite : commencer", "E / D-pad right: start"},
	{"mission.keys.retry", "Entrée / A : réessayer · Retour arrière / B : abandonner", "Enter / A: retry · Backspace / B: give up"},
	{"mission.keys.close", "Entrée / A : continuer", "Enter / A: continue"},
	{"mission.trial.title", "Contre-la-montre", "Time trial"},
	{"mission.trial.brief", "Une voiture attend au bord de la place. Deux minutes et demie, une fois au volant, pour atteindre la rue Stella.", "A car is waiting by the square. Two and a half minutes, once at the wheel, to reach rue Stella."},
	{"mission.courier.title", "Livrer les pralines volées", "Deliver the stolen pralines"},
	{"mission.courier.brief", "Un sac de pralines de chez Pralus attend rue des Archers. L'acheteur est au pied de Louis XIV.", "A bag of pralines from Pralus is waiting in rue des Archers. The buyer is by the statue of Louis XIV."},
	{"objective.trial.cp", "Point de contrôle suivant", "Next checkpoint"},
	{"objective.trial.last", "Dernier point de contrôle : rue Stella", "Last checkpoint: rue Stella"},
	{"objective.trial.enter", "Montez dans une voiture : le chrono part au volant", "Get into a car: the clock starts at the wheel"},
	{"objective.courier.pick", "Prenez le sac de pralines, rue des Archers", "Take the bag of pralines, rue des Archers"},
	{"objective.courier.herriot", "Filez jusqu'à la rue Édouard-Herriot", "Slip away to rue Edouard-Herriot"},
	{"objective.courier.down", "Descendez vers la place Bellecour", "Go down to place Bellecour"},
	{"objective.courier.sell", "Vendez les pralines au pied de Louis XIV", "Sell the pralines by the statue of Louis XIV"},
	{"mission.fail.vehicle_damaged", "La voiture est trop abîmée pour le client", "The car is too damaged for the client"},
	{"mission.fail.vehicle.missing", "La voiture n'est pas là. Revenez plus tard.", "The car is not there. Come back later."},
	{"mission.keys.abandon", "Retour arrière / croix gauche : abandonner", "Backspace / D-pad left: give up"},
	{"mission.keys.abandon_again", "Appuyez encore une fois pour abandonner", "Press again to give up"},
	{"mission.van.title", "La tournée Pralus", "The Pralus round"},
	{"mission.van.brief", "Lulu a un travail pour vous : une camionnette pleine de pralines, en pleine tournée.", "Lulu has a job for you: a van full of pralines, out on its round."},
	{"mission.invite.story_pralus_van", "Rejoignez Lulu au pied de Louis XIV : suivez le repère rose", "Join Lulu at the foot of Louis XIV: follow the pink mark"},
	{"objective.van.talk", "Parlez à Lulu", "Talk to Lulu"},
	{"objective.van.go", "Allez rue Édouard-Herriot, où la camionnette livre", "Go to rue Edouard-Herriot, where the van is delivering"},
	{"objective.van.steal", "Volez la camionnette de pralines", "Steal the van of pralines"},
	{"objective.van.shake", "Foncez chez Nono, rue Grolée, et arrêtez la camionnette devant lui : la police vous perdra", "Race to Nono's, rue Grolee, and stop the van in front of him: the police will lose you"},
	{"objective.van.plates", "Arrêtez la camionnette chez Nono, rue Grolée : il change les plaques", "Stop the van at Nono's, rue Grolee: he swaps the plates"},
	{"mission.van.curtain", "Nono baisse son rideau de fer et change les plaques. Un quart d'heure plus tard, la camionnette ressort rue Childebert.", "Nono pulls down his shutter and swaps the plates. A quarter of an hour later, the van comes out in rue Childebert."},
	{"objective.van.shake_first", "Semez d'abord la police : cachez-vous hors de leur vue", "Lose the police first: hide out of their sight"},
	{"objective.van.deliver", "Livrez la camionnette à Lulu, rue de la Barre", "Deliver the van to Lulu, rue de la Barre"},
	{"objective.van.paid", "Descendez et parlez à Lulu", "Get out and talk to Lulu"},
	{"objective.order.back", "Remontez dans la voiture du client", "Get back into the client's car"},
	{"objective.van.back", "Remontez dans la camionnette", "Get back into the van"},
	{"objective.van.run", "Courez chez Nono : ses gars iront chercher la camionnette", "Run to Nono's: his men will fetch the van"},
	{"speaker.lulu", "Lulu", "Lulu"},
	{"speaker.lulu_phone", "Lulu (au téléphone)", "Lulu (on the phone)"},
	{"speaker.hero", "Nicolito", "Nicolito"},
	{"speaker.driver", "Le livreur", "The delivery man"},
	{"speaker.nono", "Nono", "Nono"},
	{"dlg.van.call.0", "Nicolito ? C'est Lulu. On me dit que tu es sorti. Viens me voir.", "Nicolito? It's Lulu. I hear you are out. Come and see me."},
	{"dlg.van.call.1", "Place Bellecour, au pied de Louis XIV. J'ai un coup pour toi, et il n'attendra pas.", "Place Bellecour, at the foot of Louis XIV. I have a job for you, and it won't wait."},
	{"dlg.van.job.0", "Te voilà. Corbas ne t'a pas trop abîmé.", "There you are. Prison didn't do you too much harm."},
	{"dlg.van.job.1", "J'ai besoin d'argent, Lulu. Pas d'un discours.", "I need money, Lulu. Not a speech."},
	{"dlg.van.job.2", "Alors écoute. En décembre, tout Lyon s'arrache les pralines de chez Pralus. Une caisse, ça part en une heure.", "Then listen. In December, all of Lyon fights over the pralines from Pralus. A crate is gone in an hour."},
	{"dlg.van.job.3", "Leur camionnette livre rue Édouard-Herriot. Rien d'écrit dessus : ils se méfient.", "Their van is delivering in rue Edouard-Herriot. Nothing written on it: they are careful."},
	{"dlg.van.job.4", "Et le livreur ?", "And the delivery man?"},
	{"dlg.van.job.5", "Lui, tu ne le touches pas. Tu prends le volant et tu files chez Nono, rue Grolée. Il change les plaques.", "Him, you don't touch. You take the wheel and head for Nono's, rue Grolee. He swaps the plates."},
	{"dlg.van.job.6", "Après, tu m'amènes tout rue de la Barre. Mille deux cents euros, en liquide.", "Then you bring me the lot, rue de la Barre. Twelve hundred euros, in cash."},
	{"dlg.van.phone.0", "Oui, chef. Encore deux cartons et j'ai fini la rue.", "Yes, boss. Two more boxes and I'm done with this street."},
	{"dlg.van.phone.1", "Non, non, je surveille la camionnette. Qui volerait des pralines ?", "No, no, I'm watching the van. Who would steal pralines?"},
	{"dlg.van.theft.0", "Hé ! Ma camionnette ! Au voleur !", "Hey! My van! Stop, thief!"},
	{"dlg.van.theft.1", "La police a déjà ta plaque. File chez Nono, rue Grolée, et ne t'arrête pas avant !", "The police already have your plate. Get to Nono's, rue Grolee, and don't stop before that!"},
	{"dlg.van.plates.0", "Voilà, plaques changées. Je t'ai fait sortir par la cour, rue Childebert.", "There, new plates. I let you out through the yard, rue Childebert."},
	{"dlg.van.plates.1", "Ils cherchent une autre camionnette, maintenant. Roule doucement.", "They're looking for another van now. Drive gently."},
	{"dlg.van.fetched.0", "Mes gars ont sorti la camionnette de la file sous le nez des flics. Plaques changées, te voilà rue Childebert.", "My guys pulled the van out of the queue under the cops' noses. New plates, and here you are in rue Childebert."},
	{"dlg.van.alone.0", "Plus personne derrière toi ? Bien joué. Passe quand même chez Nono, rue Grolée : ils ont ta plaque.", "Nobody behind you any more? Well done. Go to Nono's all the same, rue Grolee: they have your plate."},
	{"dlg.van.near.0", "Je te vois d'ici. Laisse-la dans la file, un gars à moi s'en occupe. Viens à pied.", "I can see you from here. Leave it in the queue, a man of mine will see to it. Come on foot."},
	{"dlg.van.pay.0", "Douze caisses, et pas une d'écrasée. Tu n'as pas perdu la main.", "Twelve crates, and not one crushed. You haven't lost your touch."},
	{"dlg.van.pay.1", "Mon argent.", "My money."},
	{"dlg.van.pay.2", "Mille deux cents. Tiens, goûte aussi celle-là. Elle vient d'un type des quais, vendue sous le nom de Pralus.", "Twelve hundred. Here, taste this one too. It comes from a fellow on the quays, sold under the Pralus name."},
	{"dlg.van.pay.3", "C'est du sucre et du colorant.", "That's sugar and food dye."},
	{"dlg.van.pay.4", "C'est le Baron. Antoine Castagne. Il inonde la ville de fausses pralines et il casse mes prix.", "That's the Baron. Antoine Castagne. He's flooding the city with fake pralines and wrecking my prices."},
	{"dlg.van.pay.5", "On va s'occuper de lui. Garde ton téléphone allumé.", "We're going to deal with him. Keep your phone on."},
	{"mission.keys.skip", "Entrée / A : passer", "Enter / A: skip"},
	{"mission.keys.skip_driving", "Entrée : passer", "Enter: skip"},
	{"credits.heading", "Crédits", "Credits"},
	{"credits.project", "Gran Theft Praline : jeu libre (licence MIT), non commercial, fan project sur Lyon.", "Gran Theft Praline: open source (MIT licence), non-commercial fan project set in Lyon."},
	{"credits.engine", "Moteur : Unreal Engine 5, Epic Games.", "Engine: Unreal Engine 5, Epic Games."},
	{"credits.data_ign", "Plan de la ville : IGN BD TOPO et LiDAR HD, Métropole de Lyon (Licence Ouverte Etalab 2.0).", "City layout: IGN BD TOPO and LiDAR HD, Metropole de Lyon (Licence Ouverte Etalab 2.0)."},
	{"credits.data_osm", "Données OpenStreetMap : les contributeurs d'OpenStreetMap (ODbL 1.0).", "OpenStreetMap data: OpenStreetMap contributors (ODbL 1.0)."},
	{"credits.photos", "Façades, photos Panoramax : Métropole de Lyon, IGN, ecartip (Licence Ouverte 2.0) ; nuxper_np (CC BY-SA 4.0), recadrées et assemblées.", "House fronts, Panoramax photos: Metropole de Lyon, IGN, ecartip (Licence Ouverte 2.0); nuxper_np (CC BY-SA 4.0), cropped and joined."},
	{"credits.content_epic", "Animations et contenus : Game Animation Sample, Megascans et Fab (Epic Games).", "Animation and content: Game Animation Sample, Megascans and Fab (Epic Games)."},
	{"credits.content_cc0", "Objets et textures libres : Poly Haven (CC0).", "Free objects and textures: Poly Haven (CC0)."},
	{"credits.tools", "Outils : Tripo, Blender, GPT Image.", "Tools: Tripo, Blender, GPT Image."},
	{"credits.thanks", "Les marques et enseignes de Lyon appartiennent à leurs propriétaires.", "Brands and shop signs of Lyon belong to their owners."},
	{"minimap.north", "N", "N"},
	{"controls.heading", "Commandes", "Controls"},
	{"controls.group_foot", "À pied", "On foot"},
	{"controls.group_drive", "Au volant", "At the wheel"},
	{"controls.group_all", "Partout", "Everywhere"},
	{"controls.move", "Se déplacer", "Move"},
	{"controls.run", "Sprinter (maintenir)", "Sprint (hold)"},
	{"controls.jump", "Sauter, grimper ; en visant : esquiver", "Jump, climb; while aiming: dodge"},
	{"controls.crouch", "S'accroupir", "Crouch"},
	{"controls.aim", "Viser", "Aim"},
	{"controls.aim_guard", "Viser ; à mains nues : se protéger", "Aim; bare hands: guard"},
	{"controls.fire", "Tirer ; à mains nues : frapper", "Fire; bare hands: punch"},
	{"controls.fire_gun", "Tirer", "Fire"},
	{"controls.weapon", "Arme (maintenir : choisir)", "Weapon (hold: choose)"},
	{"controls.reload", "Recharger (arme en main)", "Reload (weapon in hand)"},
	{"controls.interact", "Interagir", "Interact"},
	{"controls.enter_exit", "Monter / descendre", "Get in / out"},
	{"controls.camera", "Changer de vue", "Change view"},
	{"controls.recenter", "Recentrer la caméra", "Recentre the camera"},
	{"controls.throttle", "Accélérer", "Accelerate"},
	{"controls.brake", "Freiner / marche arrière", "Brake / reverse"},
	{"controls.steer", "Tourner", "Steer"},
	{"controls.handbrake", "Frein à main", "Handbrake"},
	{"controls.look_behind", "Regarder derrière", "Look behind"},
	{"controls.horn", "Klaxonner", "Horn"},
	{"controls.map", "Carte", "Map"},
	{"controls.pause", "Pause", "Pause"},
	{"controls.keyboard_header", "Clavier ({0})", "Keyboard ({0})"},
	{"controls.gamepad_header", "Manette", "Gamepad"},
	{"fullmap.title", "Carte de Lyon", "Map of Lyon"},
	{"fullmap.hint",
		"Flèches / stick : déplacer · Entrée / A : destination · Suppr / X : effacer · M / B : fermer",
		"Arrows / stick: move · Enter / A: destination · Del / X: clear · M / B: close"},
};

inline constexpr std::size_t EntryCount = sizeof(Entries) / sizeof(Entries[0]);

inline const FStringEntry* FindEntry(const char* Key)
{
	for (const FStringEntry& Entry : Entries)
	{
		if (std::strcmp(Entry.Key, Key) == 0)
		{
			return &Entry;
		}
	}
	return nullptr;
}

/** Text of a key in a language; the key itself when it is unknown, so a typo is visible on screen. */
inline const char* Find(const char* Key, ELanguage Language)
{
	const FStringEntry* Entry = FindEntry(Key);
	if (!Entry)
	{
		return Key;
	}
	const char* Text = Language == ELanguage::English ? Entry->English : Entry->French;
	if (Text && Text[0] != '\0')
	{
		return Text;
	}
	// Missing translation: fall back to the other language.
	const char* Other = Language == ELanguage::English ? Entry->French : Entry->English;
	return (Other && Other[0] != '\0') ? Other : Key;
}

/** Language from a code like "fr", "fr-FR", "en", "en_GB"; French when unknown. */
inline ELanguage LanguageFromCode(const char* Code)
{
	if (Code && (Code[0] == 'e' || Code[0] == 'E') && (Code[1] == 'n' || Code[1] == 'N'))
	{
		return ELanguage::English;
	}
	return ELanguage::French;
}

inline const char* LanguageCode(ELanguage Language)
{
	return Language == ELanguage::English ? "en" : "fr";
}
} // namespace GTPUI
