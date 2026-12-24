import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { SearchIcon, thingPage } from "@earendil-works/pi-roam/v1/web";
import { SkillSearch } from "./contract.ts";
import { messages } from "./messages.ts";
import { Make, SETTINGS_READ, Settings } from "./src/settings.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	thingPage(self, SkillSearch, {
		title: messages.message("kindTitle"),
		icon: SearchIcon,
		views: [],
		configuration: true,
		make: { component: Make },
		settings: { component: Settings, read: SETTINGS_READ },
		hiddenLine: messages.message("hiddenLine"),
	});
});
