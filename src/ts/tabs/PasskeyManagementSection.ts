import { PageContext } from "../PageContext";
import { Controls } from "../utils/Controls";
import { PasskeyInfo, PasskeyManagement } from "../utils/PasskeyManagement";

export class PasskeyManagementSection {
    static render(parent: HTMLElement, context: PageContext): () => Promise<void> {
        const locale = context.locale;
        const section = Controls.createElement(parent, "section", "card p-4 shadow-sm mt-3");
        section.style.maxWidth = "600px";
        const disclosure = Controls.createElement(section, "details");
        const summary = Controls.createElement(disclosure, "summary", "fw-semibold", locale.translate("PASSKEY_MANAGEMENT_TITLE"));
        Controls.createParagraph(disclosure, "form-text mt-3", locale.translate("PASSKEY_REMOVE_INFO"));
        const alerts = Controls.createDiv(disclosure);
        const listAlerts = Controls.createDiv(disclosure);
        const list = Controls.createDiv(disclosure);
        let sequence = 0;
        let updating = false;

        const getToken = (): string => {
            const token = context.authenticationClient.getToken();
            if (!token || !context.authenticationClient.isLoggedIn()) throw new Error("ERROR_PASSKEY_SESSION_CHANGED");
            return token;
        };
        const current = (token: string): boolean => section.isConnected && context.authenticationClient.isLoggedIn() && context.authenticationClient.getToken() === token;
        const refresh = async (): Promise<void> => {
            if (!disclosure.hasAttribute("open")) return;
            const request = ++sequence;
            Controls.removeAllChildren(listAlerts);
            try {
                const token = getToken();
                const items = await PasskeyManagement.listAsync(token);
                if (request !== sequence || !current(token)) return;
                Controls.removeAllChildren(list);
                if (items.length === 0) Controls.createParagraph(list, "mb-0", locale.translate("PASSKEY_EMPTY"));
                for (const item of items) renderItem(item);
            } catch (error: unknown) {
                if (request !== sequence || !section.isConnected) return;
                Controls.removeAllChildren(list);
                Controls.createAlert(listAlerts, `${locale.translateError(error)} ${locale.translate("PASSKEY_LIST_RETRY")}`);
            }
        };
        const update = async (action: (token: string) => Promise<void>, success: string): Promise<void> => {
            if (updating) return;
            updating = true;
            ++sequence;
            const fieldsets = list.querySelectorAll("fieldset");
            fieldsets.forEach(fieldset => { fieldset.disabled = true; });
            Controls.removeAllChildren(alerts);
            let token: string | null = null;
            try {
                token = getToken();
                await action(token);
                if (!current(token)) return;
                Controls.createAlert(alerts, locale.translate(success), "alert-success");
            } catch (error: unknown) {
                if (!section.isConnected || (token !== null && !current(token))) return;
                Controls.createAlert(alerts, `${locale.translateError(error)} ${locale.translate("PASSKEY_UPDATE_CHECK")}`);
            } finally {
                if (section.isConnected && (token === null || current(token))) await refresh();
                updating = false;
                fieldsets.forEach(fieldset => { fieldset.disabled = false; });
            }
        };
        const renderItem = (item: PasskeyInfo): void => {
            const card = Controls.createElement(list, "section", "border rounded p-3 mb-3");
            const label = item.name || locale.translate("PASSKEY_UNNAMED");
            Controls.createHeading(card, 5, "h6", label);
            const relyingPartyId = item.relyingPartyId ?? locale.translate("PASSKEY_RELYING_PARTY_UNKNOWN");
            Controls.createParagraph(card, "small mb-1", locale.translateWithArgs("PASSKEY_RELYING_PARTY_1", [relyingPartyId]));
            const formatDate = (date: string) => new Date(date).toLocaleString(locale.getLanguage(), { dateStyle: "medium", timeStyle: "short" });
            Controls.createParagraph(card, "small mb-1", locale.translateWithArgs("PASSKEY_CREATED_1", [formatDate(item.createdUtc)]));
            Controls.createParagraph(card, "small", locale.translateWithArgs("PASSKEY_LAST_USED_1", [item.lastUsedUtc ? formatDate(item.lastUsedUtc) : locale.translate("PASSKEY_NEVER_USED")]));
            const fieldset = Controls.createElement(card, "fieldset") as HTMLFieldSetElement;
            const rename = Controls.createForm(fieldset, "mb-3");
            const nameId = `passkey-rename-${item.id}`;
            Controls.createLabel(rename, nameId, "form-label", locale.translate("PASSKEY_NAME"));
            const name = Controls.createInput(rename, "text", nameId, "form-control", item.name || undefined);
            name.maxLength = 100;
            const save = Controls.createButton(rename, "submit", locale.translate("PASSKEY_RENAME"), "btn btn-outline-primary mt-2");
            save.setAttribute("aria-label", locale.translateWithArgs("PASSKEY_RENAME_1", [label]));
            rename.addEventListener("submit", async event => {
                event.preventDefault();
                await update(token => PasskeyManagement.renameAsync(token, item.id, name.value), "PASSKEY_RENAMED");
            });
            const details = Controls.createElement(fieldset, "details");
            Controls.createElement(details, "summary", "text-danger", locale.translateWithArgs("PASSKEY_REMOVE_1", [label]));
            Controls.createParagraph(details, "small mt-2", locale.translate("PASSKEY_REMOVE_CONFIRM"));
            const remove = Controls.createForm(details);
            const passwordId = `passkey-remove-password-${item.id}`;
            Controls.createLabel(remove, passwordId, "form-label", locale.translate("PASSKEY_PASSWORD"));
            const password = Controls.createInput(remove, "password", passwordId, "form-control");
            password.autocomplete = "current-password";
            password.required = true;
            const button = Controls.createButton(remove, "submit", locale.translate("PASSKEY_REMOVE"), "btn btn-danger mt-2");
            button.setAttribute("aria-label", locale.translateWithArgs("PASSKEY_REMOVE_1", [label]));
            details.addEventListener("toggle", () => { if (!details.hasAttribute("open")) password.value = ""; });
            remove.addEventListener("submit", async event => {
                event.preventDefault();
                const value = password.value;
                password.value = "";
                if (!value) {
                    Controls.createAlert(alerts, locale.translate("INFO_ENTER_PASSWORD"));
                    return;
                }
                await update(token => PasskeyManagement.removeAsync(token, item.id, value), "PASSKEY_REMOVED");
            });
        };
        summary.addEventListener("click", event => { if (updating) event.preventDefault(); });
        disclosure.addEventListener("toggle", () => {
            if (disclosure.hasAttribute("open")) {
                void refresh();
            } else {
                ++sequence;
                Controls.removeAllChildren(list);
                Controls.removeAllChildren(listAlerts);
                Controls.removeAllChildren(alerts);
            }
        });
        return refresh;
    }
}
