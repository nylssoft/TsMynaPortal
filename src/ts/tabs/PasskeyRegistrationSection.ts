import { PageContext } from "../PageContext";
import { Controls } from "../utils/Controls";
import { PasskeyCompletionError, PasskeyRegistration } from "../utils/PasskeyRegistration";

export class PasskeyRegistrationSection {
    static render(parent: HTMLElement, context: PageContext, onRegistered: () => Promise<void>): void {
        const locale = context.locale;
        const section = Controls.createElement(parent, "section", "card p-4 shadow-sm mt-3");
        section.style.maxWidth = "400px";
        Controls.createHeading(section, 4, "mb-3", locale.translate("PASSKEY_REGISTRATION_TITLE"));
        Controls.createParagraph(section, "form-text", locale.translate("PASSKEY_REGISTRATION_INFO"));
        const alerts = Controls.createDiv(section);
        const form = Controls.createForm(section);
        const nameGroup = Controls.createDiv(form, "mb-3");
        Controls.createLabel(nameGroup, "passkey-name-id", "form-label", locale.translate("PASSKEY_NAME"));
        const name = Controls.createInput(nameGroup, "text", "passkey-name-id", "form-control");
        name.maxLength = 100;
        const passwordGroup = Controls.createDiv(form, "mb-3");
        Controls.createLabel(passwordGroup, "passkey-password-id", "form-label", locale.translate("PASSKEY_PASSWORD"));
        const password = Controls.createInput(passwordGroup, "password", "passkey-password-id", "form-control");
        password.required = true;
        password.autocomplete = "current-password";
        const button = Controls.createButton(form, "submit", locale.translate("PASSKEY_REGISTER"), "btn btn-primary");
        if (!PasskeyRegistration.isSupported()) {
            button.disabled = true;
            Controls.createAlert(alerts, locale.translate("ERROR_PASSKEY_BROWSER_UNSUPPORTED"));
        }
        form.addEventListener("submit", async event => {
            event.preventDefault();
            const token = context.authenticationClient.getToken();
            const passwordValue = password.value;
            password.value = "";
            if (!token || !context.authenticationClient.isLoggedIn()) {
                Controls.createAlert(alerts, locale.translate("ERROR_PASSKEY_SESSION_CHANGED"));
                return;
            }
            button.disabled = true;
            name.disabled = true;
            password.disabled = true;
            Controls.removeAllChildren(alerts);
            try {
                await PasskeyRegistration.registerAsync(token, passwordValue, name.value,
                    () => context.authenticationClient.isLoggedIn() && context.authenticationClient.getToken() === token);
                name.value = "";
                Controls.createAlert(alerts, locale.translate("PASSKEY_REGISTRATION_SUCCESS"), "alert-success");
                await onRegistered();
            } catch (error: unknown) {
                const key = error instanceof DOMException && error.name === "NotAllowedError" ? "ERROR_PASSKEY_CANCELLED" :
                    error instanceof DOMException && error.name === "InvalidStateError" ? "ERROR_PASSKEY_ALREADY_REGISTERED" :
                    error instanceof DOMException && error.name === "SecurityError" ? "ERROR_PASSKEY_SECURITY" : null;
                const message = error instanceof PasskeyCompletionError ?
                    `${locale.translateError(error.originalError)} ${locale.translate(error.message)}` :
                    key ? locale.translate(key) : locale.translateError(error);
                Controls.createAlert(alerts, message);
            } finally {
                button.disabled = false;
                name.disabled = false;
                password.disabled = false;
            }
        });
    }
}
