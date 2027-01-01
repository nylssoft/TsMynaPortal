import { Locale } from "./utils/Locale";
import { Theme } from "./utils/Theme";
import { AuthenticationClient } from "./AuthenticationClient";
import { Controls } from "./utils/Controls";
import { PageType, UserInfoResult } from "./TypeDefinitions";
import { Diary } from "./models/Diary";
import { Contact } from "./models/Contact";
import { Desktop } from "./models/Desktop";
import { Note } from "./models/Note";
import { PasswordItem } from "./models/PasswordItem";
import { DocumentItem } from "./models/DocumentItem";
import { Appointment } from "./models/Appointment";
import { Settings } from "./models/Settings";
import { UserPreferences } from "./utils/UserPreferences";
import { getBrowserLanguage } from "./utils/LanguagePreference";

interface LogoutToast {
    isShown(): boolean;
    show(): void;
    hide(): void;
    dispose(): void;
}

/**
 * Interface for a page that can be rendered in the application.
 */
export interface Page {

    readonly hideNavBar?: boolean;

    readonly pageType: PageType;

    resetSession?(): void;

    /**
     * Renders the page asynchronously.
     * 
     * @param parent HTMLElement to which the page will be appended
     * @param pageContext PageContext containing information about the current page and user authentication
     */
    renderAsync(parent: HTMLElement, pageContext: PageContext): Promise<void>;
}

/**
 * Context for the current page, containing information about the locale, authentication client, and page type.
 */
export class PageContext {
    readonly preferences = new UserPreferences();
    private preferenceUserId: number | null | undefined;
    // translation
    readonly locale: Locale = new Locale(this.preferences);
    // theme
    readonly theme: Theme = new Theme(this.preferences);
    // authentication
    readonly authenticationClient: AuthenticationClient = new AuthenticationClient(() => this.resetSession());
    // models
    desktop: Desktop = new Desktop(this.preferences);
    contact: Contact = new Contact();
    note: Note = new Note(this.preferences);
    passwordItem: PasswordItem = new PasswordItem();
    diary: Diary = new Diary();
    documentItem: DocumentItem = new DocumentItem();
    appointment: Appointment = new Appointment();
    vote: Appointment = new Appointment();
    settings: Settings = new Settings(this.preferences);
    administrationTab: "REGISTRATIONS" | "USERS" = "REGISTRATIONS";
    managedUserId: number | null = null;
    // flag whether a page with a back button has changed data
    dataChanged: boolean = false;
    // email address for password reset request or registration request
    dataEmail: string = "";
    // markdown page
    markdownPages: string[] = [];
    // current page
    pageType: PageType = "WELCOME";
    secureAccountNotice: "secured" | "uncertain" | null = null;
    deleteAccountNotice: "deleted" | "uncertain" | null = null;
    // all page registrations
    private readonly pageRegistrations = new Map<PageType, Page>();
    // auto logout settings
    private autoLogoutInterval: number | undefined;
    private autoLogoutToast: LogoutToast | undefined;
    private autoLogoutTimerElement: HTMLElement | undefined;
    private lastActivityDateTime: number = Date.now();
    private inactivityExpired: boolean = false;
    private readonly activityEvents = ["pointermove", "pointerdown", "keydown", "wheel", "touchmove"] as const;
    private readonly onUserInteraction = (event: Event): void => {
        if (!event.isTrusted || document.visibilityState !== "visible") return;
        if (this.autoLogoutInterval === undefined || this.inactivityExpired) return;
        const frequent = event.type === "pointermove" || event.type === "wheel" || event.type === "touchmove";
        if (frequent && Date.now() - this.lastActivityDateTime < 1000) return;
        this.updateActivity();
    };
    private readonly onVisibilityChange = (): void => {
        if (document.visibilityState === "visible") this.autoLogoutIfInactive();
    };

    get autoLogoutWarningSeconds(): number {
        return this.autoLogoutInactiveSeconds - 60;
    }

    get autoLogoutInactiveSeconds(): number {
        return this.settings.getAutoLogoutMinutes() * 60;
    }

    /**
     * Registers a page implementation.
     * 
     * @param page page implementation that will be rendered
     */
    registerPage(page: Page): void {
        this.pageRegistrations.set(page.pageType, page);
    }

    private resetSession(): void {
        this.stopAutoLogout();
        this.preferences.setUser(null);
        this.preferenceUserId = undefined;
        this.desktop = new Desktop(this.preferences);
        this.contact = new Contact();
        this.note = new Note(this.preferences);
        this.passwordItem = new PasswordItem();
        this.diary = new Diary();
        this.documentItem = new DocumentItem();
        this.appointment = new Appointment();
        this.vote = new Appointment();
        this.settings = new Settings(this.preferences);
        this.administrationTab = "REGISTRATIONS";
        this.managedUserId = null;
        this.dataChanged = false;
        this.dataEmail = "";
        this.markdownPages = [];
        this.secureAccountNotice = null;
        this.deleteAccountNotice = null;
        for (const page of this.pageRegistrations.values()) page.resetSession?.();
    }

    /**
     * Renders the current page asynchronously.
     * This method clears the main element and appends the current page's content to it.
     * It also renders the navigation bar if available.
     */
    async renderAsync(): Promise<void> {
        this.autoLogoutIfInactive();
        if (this.inactivityExpired) return;
        const wasMonitoring = this.autoLogoutInterval !== undefined;
        this.stopAutoLogout();
        await this.syncPreferencesAsync();
        if (!wasMonitoring) this.updateActivity();
        Controls.showElemById("loading-progress-id", true);
        const page: Page | undefined = this.pageRegistrations.get(this.pageType);
        const navBar: Page | undefined = this.pageRegistrations.get("NAVIGATION_BAR");
        if (page && navBar) {
            const main: HTMLElement = document.getElementById("main-id") as HTMLElement;
            Controls.removeAllChildren(main);
            if (!page.hideNavBar) {
                await navBar.renderAsync(main, this);
            }

            const content: HTMLDivElement = Controls.createDiv(main, "container");
            await page.renderAsync(content, this);
            await this.logoutIfInactiveAsync(content);
            Controls.createDiv(main, "mt-4");
        }
        Controls.showElemById("loading-progress-id", false);
    }

    async syncPreferencesAsync(): Promise<void> {
        const userId = this.authenticationClient.isLoggedIn()
            ? (await this.authenticationClient.getUserInfoAsync()).id
            : null;
        if (this.preferenceUserId === userId) return;
        this.preferences.setUser(userId);
        this.theme.reset();
        this.desktop.reset();
        this.settings.reset();
        this.note.resetPreferences();
        await this.locale.setLanguageAsync(this.preferences.get("locale") || getBrowserLanguage());
        this.preferenceUserId = userId;
    }

    updateActivity(): void {
        this.autoLogoutIfInactive();
        if (this.inactivityExpired) return;
        this.lastActivityDateTime = Date.now();
        if (this.autoLogoutToast?.isShown()) this.autoLogoutToast.hide();
    }

    private stopAutoLogout(): void {
        if (this.autoLogoutInterval !== undefined) {
            window.clearInterval(this.autoLogoutInterval);
            this.autoLogoutInterval = undefined;
        }
        document.removeEventListener("visibilitychange", this.onVisibilityChange);
        for (const type of this.activityEvents) {
            document.removeEventListener(type, this.onUserInteraction, true);
        }
        this.autoLogoutToast?.dispose();
        this.autoLogoutToast = undefined;
        this.autoLogoutTimerElement = undefined;
    }

    private async logoutIfInactiveAsync(parent: HTMLElement): Promise<void> {
        if (this.authenticationClient.isLoggedIn()) {
            const userInfo: UserInfoResult = await this.authenticationClient.getUserInfoAsync();
            if (userInfo.usePin || !userInfo.useLongLivedToken) {
                const toastContainer: HTMLDivElement = Controls.createDiv(parent, "toast-container position-fixed top-0 start-50 translate-middle-x");
                const toast: HTMLDivElement = Controls.createDiv(toastContainer, "toast text-bg-primary", undefined, "toast-logout-id");
                toast.setAttribute("role", "alert");
                toast.setAttribute("data-bs-autohide", "false");
                const toastHeader: HTMLDivElement = Controls.createDiv(toast, "toast-header");
                Controls.createElement(toastHeader, "strong", "me-auto", this.locale.translate("ATTENTION"));
                this.autoLogoutTimerElement = Controls.createElement(toastHeader, "small", "", "", "toast-logout-timer-id");
                const closeButton: HTMLButtonElement = Controls.createButton(toastHeader, "button", "", "btn-close");
                closeButton.setAttribute("data-bs-dismiss", "toast");
                Controls.createDiv(toast, "toast-body", this.locale.translate("LOGOUT_IF_NOT_ACTIVE"));
                const bootstrap = (window as Window & {
                    bootstrap?: { Toast: { getOrCreateInstance(element: HTMLElement): LogoutToast } };
                }).bootstrap;
                if (bootstrap) {
                    this.autoLogoutToast = bootstrap.Toast.getOrCreateInstance(toast);
                } else {
                    console.error("Bootstrap is unavailable; automatic logout warning cannot be displayed.");
                }
                this.autoLogoutInterval = window.setInterval(() => this.autoLogoutIfInactive(), 1000);
                document.addEventListener("visibilitychange", this.onVisibilityChange);
                for (const type of this.activityEvents) {
                    document.addEventListener(type, this.onUserInteraction, { capture: true, passive: true });
                }
                this.autoLogoutIfInactive();
            }
        }
    }

    private autoLogoutIfInactive(): void {
        if (this.autoLogoutInterval === undefined) return;
        if (!this.authenticationClient.isLoggedIn()) {
            this.stopAutoLogout();
            return;
        }
        const now: number = Date.now();
        const diff: number = Math.floor((now - this.lastActivityDateTime) / 1000);
        const remain: number = Math.max(0, this.autoLogoutInactiveSeconds - diff);
        if (remain === 0) {
            this.inactivityExpired = true;
            this.stopAutoLogout();
            window.sessionStorage.clear();
            window.location.reload();
            return;
        }
        if (diff >= this.autoLogoutWarningSeconds) {
            if (this.autoLogoutTimerElement) {
                this.autoLogoutTimerElement.textContent = this.locale.translateWithArgs("SECONDS_LEFT_1", [`${remain}`]);
            }
            if (this.autoLogoutToast && !this.autoLogoutToast.isShown()) {
                this.autoLogoutToast.show();
            }
        } else if (this.autoLogoutToast?.isShown()) {
            this.autoLogoutToast.hide();
        }
    }
}
