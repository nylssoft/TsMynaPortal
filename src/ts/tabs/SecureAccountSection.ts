import { PageContext } from "../PageContext";
import { Controls } from "../utils/Controls";

export class SecureAccountSection {
    static render(parent: HTMLElement, context: PageContext, onBusyChange?: (busy: boolean) => void): void {
        const locale = context.locale;
        const section = Controls.createElement(parent, "section", "card p-4 shadow-sm mt-3 border-danger");
        section.style.maxWidth = "600px";
        Controls.createHeading(section, 5, "h5", locale.translate("SECURE_ACCOUNT_TITLE"));
        Controls.createParagraph(section, "", locale.translate("SECURE_ACCOUNT_WARNING"));
        Controls.createParagraph(section, "", locale.translate("SECURE_ACCOUNT_UNCHANGED"));
        Controls.createParagraph(section, "", locale.translate("SECURE_ACCOUNT_ADVICE"));
        const alerts = Controls.createDiv(section);
        const details = Controls.createElement(section, "details");
        Controls.createElement(details, "summary", "text-danger", locale.translate("SECURE_ACCOUNT_OPEN"));
        const form = Controls.createForm(details, "mt-3");
        Controls.createLabel(form, "secure-account-password-id", "form-label", locale.translate("PASSKEY_PASSWORD"));
        const password = Controls.createInput(form, "password", "secure-account-password-id", "form-control");
        password.required = true;
        password.autocomplete = "current-password";
        const confirmation = Controls.createDiv(form, "form-check mt-3");
        const confirm = Controls.createInput(confirmation, "checkbox", "secure-account-confirm-id", "form-check-input");
        confirm.required = true;
        Controls.createLabel(confirmation, "secure-account-confirm-id", "form-check-label", locale.translate("SECURE_ACCOUNT_CONFIRM"));
        const submit = Controls.createButton(form, "submit", locale.translate("SECURE_ACCOUNT_ACTION"), "btn btn-danger mt-3");
        details.addEventListener("toggle", () => { if (!details.hasAttribute("open")) { password.value = ""; confirm.checked = false; } });
        let pending = false;
        form.addEventListener("submit", async event => {
            event.preventDefault();
            if (pending) return;
            const value = password.value;
            password.value = "";
            if (!value || !confirm.checked) {
                Controls.createAlert(alerts, locale.translate("SECURE_ACCOUNT_REQUIRED"));
                return;
            }
            pending = true;
            submit.disabled = true;
            confirm.disabled = true;
            password.disabled = true;
            onBusyChange?.(true);
            Controls.removeAllChildren(alerts);
            let outcome: "secured" | "uncertain" | "session-changed";
            try {
                outcome = await context.authenticationClient.secureAccountAsync(value, locale.getLanguage());
            } catch (error: unknown) {
                const message = locale.translateError(error);
                const requiresSignIn = error instanceof Error && ["ERROR_INVALID_TOKEN", "ERROR_REQUIRES_2FA"].includes(error.message);
                Controls.createAlert(alerts, requiresSignIn ? `${message} ${locale.translate("SECURE_ACCOUNT_SIGN_IN_AGAIN")}` : message);
                pending = false;
                submit.disabled = false;
                confirm.disabled = false;
                password.disabled = false;
                confirm.checked = false;
                onBusyChange?.(false);
                return;
            }
            if (outcome === "session-changed") {
                if (section.isConnected) Controls.createAlert(alerts, locale.translate("SECURE_ACCOUNT_SESSION_CHANGED"));
                else console.warn("Account security request finished after the session changed.");
                pending = false;
                submit.disabled = false;
                confirm.disabled = false;
                password.disabled = false;
                confirm.checked = false;
                onBusyChange?.(false);
                return;
            }
            context.secureAccountNotice = outcome;
            context.pageType = "LOGIN_USERNAME_PASSWORD";
            await context.renderAsync();
        });
    }
}
