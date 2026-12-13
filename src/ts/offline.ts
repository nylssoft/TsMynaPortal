import { getPortalLanguage } from "./utils/LanguagePreference";

let preferredLanguage = navigator.language;
try {
    preferredLanguage = getPortalLanguage();
} catch (error) {
    console.warn("Unable to read portal display preferences:", error);
}

const language = preferredLanguage.toLowerCase().split("-")[0] === "de" ? "de" : "en";
document.documentElement.lang = language;
document.title = language === "de" ? "Verbindung erforderlich - stockfleth.eu" : "Connection required - stockfleth.eu";
for (const section of document.querySelectorAll<HTMLElement>("[data-language]")) {
    section.hidden = section.dataset.language !== language;
}
