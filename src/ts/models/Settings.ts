import { SettingsTabType } from "../TypeDefinitions";
import { UserPreferences } from "../utils/UserPreferences";

export class Settings {
    static readonly autoLogoutMinutesOptions: readonly number[] = [5, 10, 15, 30, 60];

    constructor(private readonly preferences: UserPreferences) {}

    getAutoLogoutMinutes(): number {
        const stored = this.preferences.get("auto-logout-minutes");
        if (stored === null) return 10;
        const minutes = Number(stored);
        if (Settings.autoLogoutMinutesOptions.includes(minutes)) return minutes;
        console.warn("Invalid automatic logout preference; using 10 minutes.");
        return 10;
    }

    setAutoLogoutMinutes(minutes: number): void {
        if (!Settings.autoLogoutMinutesOptions.includes(minutes)) {
            throw new Error("ERROR_INVALID_PARAMETERS");
        }
        this.preferences.set("auto-logout-minutes", String(minutes));
    }

    // flag whether PIN setting has changed
    pinChanged: boolean = false;
    // flag whether password has changed
    passwordChanged: boolean = false;
    // flag whether two factor authentication setting has changed
    twoFactorChanged: boolean = false;
    // selected tab type in desktop page
    tabType: SettingsTabType | null = null;
    // applications on desktop
    desktopApplications: string[] | null = null;

    getDesktopApplications(): string[] | null {
        if (this.desktopApplications == null) {
            const apps: string | null = this.preferences.get("desktop-applications");
            if (apps != null) {
                this.desktopApplications = JSON.parse(apps) as string[];
            }
        }
        return this.desktopApplications;
    }

    setDesktopApplications(applications: string[]) {
        this.desktopApplications = applications;
        this.preferences.set("desktop-applications", JSON.stringify(applications));
    }

    getLastUsedTabType() {
        if (this.tabType == null) {
            const currentTabType: string | null = this.preferences.get("settings-tab");
            if (this.isValidTabType(currentTabType)) {
                this.tabType = currentTabType;
            } else {
                this.tabType = "VIEW_SETTINGS";
            }
        }
        return this.tabType;
    }

    setLastUsedTabType(tabType: SettingsTabType) {
        this.tabType = tabType;
        this.preferences.set("settings-tab", tabType);
    }

    reset(): void {
        this.tabType = null;
        this.desktopApplications = null;
    }

    isValidTabType(tabType: string | null): tabType is SettingsTabType {
        if (tabType != null) {
            return ["VIEW_SETTINGS", "ACCOUNT_SETTINGS", "ACCOUNT_INFORMATION", "ACCOUNT_EXPORT", "ACCOUNT_IMPORT"].includes(tabType);
        }
        return false;
    }
}