export function getPortalLanguage(): string {
    return window.sessionStorage.getItem("portal-display-locale") || getBrowserLanguage();
}

export function getBrowserLanguage(): string {
    return window.navigator.language.split("-")[0];
}

export function getContentLanguage(language: string): "de" | "en" {
    return language === "de" ? "de" : "en";
}
