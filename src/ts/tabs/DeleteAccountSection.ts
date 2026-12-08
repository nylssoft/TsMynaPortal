import { PageContext } from "../PageContext";
import { Controls } from "../utils/Controls";

export class DeleteAccountSection {
    static render(parent: HTMLElement, context: PageContext, onBusyChange: (busy: boolean) => void): void {
        const locale = context.locale;
        const section = Controls.createElement(parent, "section", "card p-4 shadow-sm mt-3 border-danger");
        section.style.maxWidth = "600px";
        Controls.createHeading(section, 5, "h5", locale.translate("BUTTON_DELETE_ACCOUNT"));
        Controls.createParagraph(section, "", locale.translate("DELETE_ACCOUNT_WARNING"));
        const alerts = Controls.createDiv(section);
        const details = Controls.createElement(section, "details");
        Controls.createElement(details, "summary", "text-danger", locale.translate("BUTTON_DELETE_ACCOUNT"));
        const form = Controls.createForm(details, "mt-3");
        Controls.createLabel(form, "delete-account-password-id", "form-label", locale.translate("PASSKEY_PASSWORD"));
        const password = Controls.createInput(form, "password", "delete-account-password-id", "form-control");
        password.required = true;
        password.autocomplete = "current-password";
        const confirmation = Controls.createDiv(form, "form-check mt-3");
        const confirm = Controls.createInput(confirmation, "checkbox", "delete-account-confirm-id", "form-check-input");
        confirm.required = true;
        Controls.createLabel(confirmation, confirm.id, "form-check-label", locale.translate("DELETE_ACCOUNT_CONFIRM"));
        const submit = Controls.createButton(form, "submit", locale.translate("BUTTON_DELETE_ACCOUNT"), "btn btn-danger mt-3");
        details.addEventListener("toggle", () => { if (!details.hasAttribute("open")) { password.value = ""; confirm.checked = false; } });
        let pending = false;
        form.addEventListener("submit", async event => {
            event.preventDefault();
            if (pending) return;
            const value = password.value;
            password.value = "";
            if (!value || !confirm.checked) {
                Controls.createAlert(alerts, locale.translate("DELETE_ACCOUNT_REQUIRED"));
                return;
            }
            pending = true;
            submit.disabled = confirm.disabled = password.disabled = true;
            onBusyChange(true);
            Controls.removeAllChildren(alerts);
            try {
                const outcome = await context.authenticationClient.deleteAccountAsync(value);
                if (outcome === "session-changed") {
                    Controls.createAlert(alerts, locale.translate("SECURE_ACCOUNT_SESSION_CHANGED"));
                } else {
                    context.deleteAccountNotice = outcome;
                    context.pageType = "LOGIN_USERNAME_PASSWORD";
                    await context.renderAsync();
                }
            } catch (error: unknown) {
                Controls.createAlert(alerts, locale.translateError(error));
            } finally {
                pending = false;
                submit.disabled = confirm.disabled = password.disabled = false;
                confirm.checked = false;
                onBusyChange(false);
            }
        });
    }
}
