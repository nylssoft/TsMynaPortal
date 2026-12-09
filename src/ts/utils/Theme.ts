import { UserPreferences } from "./UserPreferences";

export class Theme {

    private theme: string = "light";

    constructor(private readonly preferences: UserPreferences) {}

    set(theme: string) {
        this.theme = theme == "light" ? theme : "dark";
        this.preferences.set("theme", this.theme);
        window.sessionStorage.setItem("portal-display-theme", this.theme);
        document.documentElement.setAttribute("data-bs-theme", this.theme);
    }

    reset(): void {
        this.set(this.preferences.get("theme") || "light");
    }

    toggle() {
        this.set(this.theme == "light" ? "dark" : "light");
    }

    isLight(): boolean {
        return this.theme == "light";
    }
}