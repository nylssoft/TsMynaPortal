import { DesktopTabType } from "../TypeDefinitions";
import { UserPreferences } from "../utils/UserPreferences";

export class Desktop {
    constructor(private readonly preferences: UserPreferences) {}

    // selected tab type in desktop page
    tabType: DesktopTabType | null = null;

    getLastUsedTabType() {
        if (this.tabType == null) {
            const currentTabType: string | null = this.preferences.get("desktop-tab");
            if (this.isValidTabType(currentTabType)) {
                this.tabType = currentTabType;
            } else {
                this.tabType = "BIRTHDAYS";
            }
        }
        return this.tabType;
    }

    setLastUsedTabType(tabType: DesktopTabType) {
        this.tabType = tabType;
        this.preferences.set("desktop-tab", tabType);
    }

    reset(): void {
        this.tabType = null;
    }

    isValidTabType(tabType: string | null): tabType is DesktopTabType {
        if (tabType != null) {
            return ["BIRTHDAYS", "CONTACTS", "NOTES", "PASSWORD_MANAGER", "DIARY", "DOCUMENTS", "APPOINTMENTS", "WEATHER"].includes(tabType);
        }
        return false;
    }
}