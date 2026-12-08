import { DataCategory } from "../AuthenticationClient";
import { PageContext } from "../PageContext";
import { Controls } from "../utils/Controls";

const categories: DataCategory[] = ["notes", "diary", "documents", "passwords", "contacts"];

export class DeleteDataSection {
    static render(parent: HTMLElement, context: PageContext, onBusyChange: (busy: boolean) => void): void {
        const locale = context.locale;
        const section = Controls.createElement(parent, "section", "card p-4 shadow-sm mt-3 border-danger");
        section.style.maxWidth = "600px";
        Controls.createHeading(section, 5, "h5", locale.translate("DELETE_DATA_TITLE"));
        Controls.createParagraph(section, "", locale.translate("DELETE_DATA_WARNING"));
        Controls.createParagraph(section, "", locale.translate("DELETE_DATA_SCOPE"));
        const fields: HTMLFieldSetElement[] = [];
        for (const category of categories) {
            const field = Controls.createElement(section, "fieldset") as HTMLFieldSetElement;
            fields.push(field);
            const details = Controls.createElement(field, "details", "mt-2");
            Controls.createElement(details, "summary", "text-danger", locale.translate(`DELETE_DATA_${category.toUpperCase()}`));
            const alerts = Controls.createDiv(details);
            const form = Controls.createForm(details, "mt-3");
            const passwordId = `delete-data-${category}-password`;
            Controls.createLabel(form, passwordId, "form-label", locale.translate("PASSKEY_PASSWORD"));
            const password = Controls.createInput(form, "password", passwordId, "form-control");
            password.required = true;
            password.autocomplete = "current-password";
            const confirmation = Controls.createDiv(form, "form-check mt-3");
            const confirm = Controls.createInput(confirmation, "checkbox", `delete-data-${category}-confirm`, "form-check-input");
            confirm.required = true;
            Controls.createLabel(confirmation, confirm.id, "form-check-label", locale.translate("DELETE_DATA_CONFIRM"));
            const submit = Controls.createButton(form, "submit", locale.translate("DELETE_DATA_ACTION"), "btn btn-danger mt-3");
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
                submit.disabled = password.disabled = confirm.disabled = true;
                fields.forEach(other => { if (other !== field) other.disabled = true; });
                onBusyChange(true);
                Controls.removeAllChildren(alerts);
                try {
                    const outcome = await context.authenticationClient.deleteDataCategoryAsync(category, value);
                    const key = outcome === "deleted" ? "DELETE_DATA_SUCCESS" : outcome === "empty" ? "DELETE_DATA_EMPTY" : outcome === "session-changed" ? "SECURE_ACCOUNT_SESSION_CHANGED" : "DELETE_DATA_UNCERTAIN";
                    if (section.isConnected) Controls.createAlert(alerts, locale.translate(key), outcome === "deleted" || outcome === "empty" ? "alert-success" : "alert-warning");
                } catch (error: unknown) {
                    if (section.isConnected) Controls.createAlert(alerts, locale.translateError(error));
                } finally {
                    pending = false;
                    submit.disabled = password.disabled = confirm.disabled = false;
                    confirm.checked = false;
                    fields.forEach(other => { other.disabled = false; });
                    onBusyChange(false);
                }
            });
        }
    }
}
