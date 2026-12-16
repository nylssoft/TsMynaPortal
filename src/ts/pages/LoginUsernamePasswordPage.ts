import { Controls } from "../utils/Controls";
import { PageContext, Page } from "../PageContext";
import { Security } from "../utils/Security";
import { PasskeyAuthentication } from "../utils/PasskeyAuthentication";
import { PageType, UserInfoResult } from "../TypeDefinitions";
import { getAuthenticationReturnTarget, returnToApplicationIfRequested } from "../utils/AuthenticationReturn";

/**
 * Page implementation for the Login with Username and Password page.
 */
export class LoginUsernamePasswordPage implements Page {

    pageType: PageType = "LOGIN_USERNAME_PASSWORD";

    async renderAsync(parent: HTMLElement, pageContext: PageContext): Promise<void> {
        parent = Controls.createDiv(parent, "card p-4 shadow-sm");
        parent.style.maxWidth = "400px";
        const alertDiv: HTMLDivElement = Controls.createDiv(parent, undefined, undefined, "alertdiv-id");
        const formElement: HTMLFormElement = Controls.createForm(parent, "align-items-center");
        const divRows: HTMLDivElement = Controls.createDiv(formElement, "row g-3 align-items-center");
        const divUsername: HTMLDivElement = Controls.createDiv(divRows, "mb-3");
        Controls.createLabel(divUsername, "username-id", "form-label", pageContext.locale.translate("LABEL_NAME"));
        const inputUsername: HTMLInputElement = Controls.createInput(divUsername, "text", "username-id", "form-control");
        if (getAuthenticationReturnTarget()) {
            inputUsername.value = new URLSearchParams(window.location.search).get("username") ?? "";
        }
        inputUsername.setAttribute("aria-describedby", "usernamehelp-id");
        inputUsername.setAttribute("autocomplete", "off");
        inputUsername.setAttribute("spellcheck", "false");
        const usernameHelpDiv: HTMLDivElement = Controls.createDiv(divUsername, "form-text", pageContext.locale.translate("INFO_ENTER_USERNAME"));
        usernameHelpDiv.id = "usernamehelp-id";
        const divPassword: HTMLDivElement = Controls.createDiv(divRows, "mb-3");
        Controls.createLabel(divPassword, "password-id", "form-label", pageContext.locale.translate("LABEL_PWD"));
        const inputPassword: HTMLInputElement = Controls.createInput(divPassword, "password", "password-id", "form-control");
        inputPassword.setAttribute("aria-describedby", "passwordhelp-id");
        inputPassword.setAttribute("autocomplete", "off");
        inputPassword.setAttribute("spellcheck", "false");
        const passwordHelpDiv: HTMLDivElement = Controls.createDiv(divPassword, "form-text", pageContext.locale.translate("INFO_ENTER_PASSWORD"));
        passwordHelpDiv.id = "passwordhelp-id";
        const divSaySignedIn: HTMLDivElement = Controls.createDiv(divRows, "mb-3 form-check");
        const inputStaySignedIn: HTMLInputElement = Controls.createInput(divSaySignedIn, "checkbox", "staysignedin-id", "form-check-input");
        inputStaySignedIn.checked = true;
        Controls.createLabel(divSaySignedIn, "staysignedin-id", "form-check-label", pageContext.locale.translate("STAY_SIGNED_IN"));
        const buttonLogin: HTMLButtonElement = Controls.createButton(divRows, "submit", pageContext.locale.translate("BUTTON_LOGIN"), "btn btn-primary");
        const buttonPasskey = Controls.createButton(divRows, "button", pageContext.locale.translate("PASSKEY_SIGN_IN"), "btn btn-outline-primary");
        buttonPasskey.disabled = !PasskeyAuthentication.isSupported();
        if (buttonPasskey.disabled) Controls.createParagraph(divRows, "form-text", pageContext.locale.translate("ERROR_PASSKEY_BROWSER_UNSUPPORTED"));
        formElement.addEventListener("submit", async e => {
            e.preventDefault();
            if (buttonLogin.disabled) return;
            buttonLogin.disabled = true;
            buttonPasskey.disabled = true;
            try {
                await this.onClickLoginWithUsernameAndPasswordAsync(e, pageContext, inputUsername, inputPassword, inputStaySignedIn, alertDiv);
            } finally {
                buttonLogin.disabled = false;
                buttonPasskey.disabled = !PasskeyAuthentication.isSupported();
            }
        });
        buttonPasskey.addEventListener("click", async () => {
            buttonLogin.disabled = true;
            buttonPasskey.disabled = true;
            Controls.removeAllChildren(alertDiv);
            try {
                pageContext.authenticationClient.setUseLongLivedToken(inputStaySignedIn.checked);
                await pageContext.authenticationClient.loginWithPasskeyAsync(pageContext.locale.getLanguage(), () => parent.isConnected && pageContext.pageType === "LOGIN_USERNAME_PASSWORD");
                if (!parent.isConnected || pageContext.pageType !== "LOGIN_USERNAME_PASSWORD") return;
                if (returnToApplicationIfRequested(pageContext.authenticationClient)) return;
                const user = await pageContext.authenticationClient.getUserInfoAsync();
                const key = await Security.getEncryptionKeyAsync(user);
                if (!parent.isConnected || pageContext.pageType !== "LOGIN_USERNAME_PASSWORD") return;
                pageContext.pageType = key == null ? "DATA_PROTECTION" : "DESKTOP";
                await pageContext.renderAsync();
            } catch (error: unknown) {
                const key = error instanceof DOMException && error.name === "NotAllowedError" ? "ERROR_PASSKEY_SIGN_IN_CANCELLED" :
                    error instanceof DOMException && error.name === "SecurityError" ? "ERROR_PASSKEY_SIGN_IN_SECURITY" : null;
                const message = key ? pageContext.locale.translate(key) : pageContext.locale.translateError(error);
                Controls.createAlert(alertDiv, pageContext.authenticationClient.isLoggedIn() ?
                    `${message} ${pageContext.locale.translate("ERROR_PASSKEY_POST_LOGIN")}` : message);
            } finally {
                buttonLogin.disabled = pageContext.authenticationClient.isLoggedIn();
                buttonPasskey.disabled = pageContext.authenticationClient.isLoggedIn() || !PasskeyAuthentication.isSupported();
            }
        });
        const aRequestResetPassword: HTMLAnchorElement = Controls.createAnchor(parent, "/resetpassword", pageContext.locale.translate("INFO_PWD_LOST"), "mt-3 d-block");
        aRequestResetPassword.addEventListener("click", async (e: MouseEvent) => {
            e.preventDefault();
            pageContext.pageType = "REQUEST_RESET_PASSWORD";
            pageContext.dataChanged = false;
            pageContext.dataEmail = "";
            await pageContext.renderAsync();
        });
        if (pageContext.secureAccountNotice) {
            const secured = pageContext.secureAccountNotice === "secured";
            Controls.createAlert(alertDiv, pageContext.locale.translate(secured ? "SECURE_ACCOUNT_SUCCESS" : "SECURE_ACCOUNT_UNCERTAIN"), secured ? "alert-success" : "alert-warning");
            pageContext.secureAccountNotice = null;
        }
        if (pageContext.deleteAccountNotice) {
            const deleted = pageContext.deleteAccountNotice === "deleted";
            Controls.createAlert(alertDiv, pageContext.locale.translate(deleted ? "INFO_ACCOUNT_DELETED" : "DELETE_ACCOUNT_UNCERTAIN"), deleted ? "alert-success" : "alert-warning");
            pageContext.deleteAccountNotice = null;
        }
    }

    private async onClickLoginWithUsernameAndPasswordAsync(e: Event, pageContext: PageContext, inputUsername: HTMLInputElement, inputPassword: HTMLInputElement, staySignedIn: HTMLInputElement, alertDiv: HTMLDivElement) {
        e.preventDefault();
        try {
            pageContext.authenticationClient.setUseLongLivedToken(staySignedIn.checked);
            await pageContext.authenticationClient.loginAsync(inputUsername.value, inputPassword.value, pageContext.locale.getLanguage());
            if (pageContext.authenticationClient.isRequiresPass2()) {
                pageContext.pageType = "LOGIN_PASS2";
            } else {
                if (returnToApplicationIfRequested(pageContext.authenticationClient)) return;
                const user: UserInfoResult = await pageContext.authenticationClient.getUserInfoAsync();
                const encryptionKey: string | null = await Security.getEncryptionKeyAsync(user);
                pageContext.pageType = encryptionKey == null ? "DATA_PROTECTION" : "DESKTOP";
            }
            await pageContext.renderAsync();
        }
        catch (error: Error | unknown) {
            Controls.createAlert(alertDiv, pageContext.locale.translateError(error));
        }
    }
}