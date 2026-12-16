import { PageContext } from "./PageContext";
import { AboutPage } from "./pages/AboutPage";
import { AppointmentDetailPage } from "./pages/AppointmentDetailPage";
import { AppointmentVotePage } from "./pages/AppointmentVotePage";
import { ContactDetailPage } from "./pages/ContactDetailPage";
import { DataProtectionPage } from "./pages/DataProtectionPage";
import { DesktopPage } from "./pages/DesktopPage";
import { DiaryDetailPage } from "./pages/DiaryDetailPage";
import { DocumentEditPage } from "./pages/DocumentEditPage";
import { DocumentMovePage } from "./pages/DocumentMovePage";
import { LoginPass2Page } from "./pages/LoginPass2Page";
import { LoginPinPage } from "./pages/LoginPinPage";
import { LoginUsernamePasswordPage } from "./pages/LoginUsernamePasswordPage";
import { NavigationBarPage } from "./pages/NavigationBarPage";
import { NoteDetailPage } from "./pages/NoteDetailPage";
import { PasswordChangePage } from "./pages/PasswordChangePage";
import { PasswordItemDetailPage } from "./pages/PasswordItemDetailPage";
import { PasskeyManagementPage, SecureAccountPage } from "./pages/AccountSecurityPages";
import { RequestResetPasswordPage } from "./pages/RequestResetPasswordPage";
import { PinEditPage } from "./pages/PinEditPage";
import { SettingsPage } from "./pages/SettingsPage";
import { TwoFactorEditPage } from "./pages/TwoFactorEditPage";
import { ResetPasswordPage } from "./pages/ResetPasswordPage";
import { RequestRegisterPage } from "./pages/RequestRegisterPage";
import { RegisterPage } from "./pages/RegisterPage";
import { ViewMarkdownPage } from "./pages/ViewMarkdownPage";
import { GamesPage } from "./pages/GamesPage";
import { AdministrationPage } from "./pages/AdministrationPage";
import { FolderAccessPage } from "./pages/FolderAccessPage";
import { MarkdownEditPage } from "./pages/MarkdownEditPage";
import { ManagedUserDetailPage } from "./pages/ManagedUserDetailPage";
import { WelcomePage } from "./pages/WelcomePage";
import { Security } from "./utils/Security";
import { getAuthenticationReturnTarget, returnToApplicationIfRequested } from "./utils/AuthenticationReturn";

/**
 * Main application class that initializes the application, handles authentication, and renders the UI.
 */
export class App {
    private static instance: App;

    private constructor() {
    }

    /**
     * Retrieves the singleton instance of the App class.
     * 
     * @returns the singleton instance of the App class
     */
    static getInstance(): App {
        if (!App.instance) {
            App.instance = new App();
        }
        return App.instance;
    }

    /**
     * Runs the application asynchronously.
     */
    async runAsync(): Promise<void> {
        const pageContext: PageContext = new PageContext();
        pageContext.registerPage(new NavigationBarPage());
        pageContext.registerPage(new AboutPage());
        pageContext.registerPage(new DesktopPage());
        pageContext.registerPage(new WelcomePage());
        pageContext.registerPage(new LoginUsernamePasswordPage());
        pageContext.registerPage(new LoginPinPage());
        pageContext.registerPage(new LoginPass2Page());
        pageContext.registerPage(new DataProtectionPage());
        pageContext.registerPage(new ContactDetailPage());
        pageContext.registerPage(new NoteDetailPage());
        pageContext.registerPage(new PasswordItemDetailPage());
        pageContext.registerPage(new DiaryDetailPage());
        pageContext.registerPage(new DocumentEditPage());
        pageContext.registerPage(new DocumentMovePage());
        pageContext.registerPage(new AppointmentDetailPage());
        pageContext.registerPage(new AppointmentVotePage());
        pageContext.registerPage(new SettingsPage());
        pageContext.registerPage(new PinEditPage());
        pageContext.registerPage(new PasswordChangePage());
        pageContext.registerPage(new PasskeyManagementPage());
        pageContext.registerPage(new SecureAccountPage());
        pageContext.registerPage(new TwoFactorEditPage());
        pageContext.registerPage(new RequestResetPasswordPage());
        pageContext.registerPage(new ResetPasswordPage());
        pageContext.registerPage(new RequestRegisterPage());
        pageContext.registerPage(new RegisterPage());
        pageContext.registerPage(new ViewMarkdownPage());
        pageContext.registerPage(new GamesPage());
        pageContext.registerPage(new AdministrationPage());
        pageContext.registerPage(new FolderAccessPage());
        pageContext.registerPage(new MarkdownEditPage());
        pageContext.registerPage(new ManagedUserDetailPage());
        const params: URLSearchParams = new URLSearchParams(window.location.search);
        if (params.has("vid")) {
            pageContext.vote.vid = params.get("vid");
            pageContext.pageType = "APPOINTMENT_VOTE";
        } else if (params.has("page")) {
            pageContext.pageType = "VIEW_MARKDOWN";
            pageContext.markdownPages = [params.get("page")!];
        } else if (params.has("tab")) {
            await pageContext.authenticationClient.loginWithLongLivedTokenAsync();
            await pageContext.syncPreferencesAsync();
            const tabType: string | null = params.get("tab");
            if (pageContext.desktop.isValidTabType(tabType)) {
                pageContext.desktop.setLastUsedTabType(tabType);
            } else if (pageContext.settings.isValidTabType(tabType)) {
                pageContext.settings.setLastUsedTabType(tabType);
            }
            location.replace(window.location.pathname);
            return;
        } else {
            await pageContext.authenticationClient.loginWithLongLivedTokenAsync();
            if (returnToApplicationIfRequested(pageContext.authenticationClient)) {
                return;
            } else if (pageContext.authenticationClient.isLoggedIn()) {
                const user = await pageContext.authenticationClient.getUserInfoAsync();
                pageContext.pageType = await Security.getEncryptionKeyAsync(user) == null ? "DATA_PROTECTION" : "DESKTOP";
            } else if (pageContext.authenticationClient.isRequiresPin()) {
                pageContext.pageType = "LOGIN_PIN";
            } else if (pageContext.authenticationClient.isRequiresPass2()) {
                pageContext.pageType = "LOGIN_PASS2";
            } else if (getAuthenticationReturnTarget()) {
                pageContext.pageType = "LOGIN_USERNAME_PASSWORD";
            } else {
                pageContext.pageType = "WELCOME";
            }
        }
        await pageContext.renderAsync();
    }
}