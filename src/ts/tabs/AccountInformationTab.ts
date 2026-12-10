import { PageContext } from "../PageContext";
import { DocumentService } from "../services/DocumentService";
import { SettingsTabType } from "../TypeDefinitions";
import { Controls } from "../utils/Controls";
import { SettingsTab } from "./SettingsTab";

export class AccountInformationTab implements SettingsTab {
    tabType: SettingsTabType = "ACCOUNT_INFORMATION";
    bootstrapIcon: string = "bi-info-circle";
    requiresAuthentication: boolean = true;

    async renderAsync(pageContext: PageContext, parent: HTMLElement, alertDiv: HTMLDivElement): Promise<void> {
        if (!pageContext.authenticationClient.isLoggedIn()) return;
        const locale = pageContext.locale;
        Controls.createHeading(parent, 4, "mt-3 mb-3", locale.translate("ACCOUNT_INFORMATION"));
        const card = Controls.createDiv(parent, "card p-4 shadow-sm");
        try {
            pageContext.authenticationClient.resetUserInfo();
            const user = await pageContext.authenticationClient.getUserInfoAsync();
            Controls.createParagraph(card, "mb-0", locale.translateWithArgs("INFO_STORAGE_1_2", [
                DocumentService.formatSize(user.usedStorage), DocumentService.formatSize(user.storageQuota)
            ]));
        } catch (error: unknown) {
            Controls.createAlert(alertDiv, locale.translateError(error));
        }
        try {
            const lastLogin = await pageContext.authenticationClient.getLastLoginDateAsync();
            Controls.createParagraph(card, "mt-3 mb-0", lastLogin === null ? locale.translate("ACCOUNT_LAST_LOGIN_UNAVAILABLE") :
                locale.translateWithArgs("MESSAGE_LAST_LOGIN_1", [lastLogin.toLocaleString(locale.getLanguage(), { dateStyle: "long", timeStyle: "long" })]));
        } catch (error: unknown) {
            Controls.createAlert(Controls.createDiv(card, "mt-3"), locale.translateError(error));
        }

        const disclosure = Controls.createElement(parent, "details", "card p-4 shadow-sm mt-3");
        Controls.createElement(disclosure, "summary", "fw-semibold", locale.translate("AUDIT_TITLE"));
        const alerts = Controls.createDiv(disclosure, "mt-3");
        const list = Controls.createElement(disclosure, "ul", "list-unstyled mb-3");
        const more = Controls.createButton(disclosure, "button", locale.translate("AUDIT_MORE"), "btn btn-outline-primary");
        const showMore = (show: boolean): void => {
            more.hidden = !show;
            more.classList.toggle("d-none", !show);
        };
        showMore(false);
        const pageSize = 20;
        let before: string | undefined;
        let sequence = 0;
        let loading = false;

        const load = async (): Promise<void> => {
            if (loading) return;
            const token = pageContext.authenticationClient.getToken();
            if (!token || !pageContext.authenticationClient.isLoggedIn()) {
                Controls.createAlert(alerts, locale.translate("ERROR_INVALID_PARAMETERS"));
                return;
            }
            const request = ++sequence;
            const current = (): boolean => request === sequence && disclosure.isConnected && disclosure.hasAttribute("open") &&
                pageContext.authenticationClient.isLoggedIn() && pageContext.authenticationClient.getToken() === token;
            loading = true;
            more.disabled = true;
            Controls.removeAllChildren(alerts);
            try {
                let limit = pageSize + 1;
                let items = await pageContext.authenticationClient.getAuditAsync(limit, before);
                if (!current()) return;
                let end = Math.min(pageSize, items.length);
                while (end < items.length && items[end].performedUtc === items[end - 1].performedUtc) {
                    while (end < items.length && items[end].performedUtc === items[end - 1].performedUtc) end++;
                    if (end < items.length || items.length < limit) break;
                    if (limit === 1000) throw new Error("ERROR_AUDIT_TIMESTAMP_LIMIT");
                    limit = Math.min(limit * 2, 1000);
                    items = await pageContext.authenticationClient.getAuditAsync(limit, before);
                    if (!current()) return;
                }
                const page = items.slice(0, end);
                if (!before && page.length === 0) Controls.createElement(list, "li", "text-body-secondary", locale.translate("AUDIT_EMPTY"));
                for (const item of page) {
                    const row = Controls.createElement(list, "li", "mb-2");
                    const date = new Date(item.performedUtc).toLocaleString(locale.getLanguage(), { dateStyle: "medium", timeStyle: "short" });
                    Controls.createElement(row, "time", "d-block text-body-secondary small", date).setAttribute("datetime", item.performedUtc);
                    Controls.createSpan(row, undefined, locale.translate(item.action));
                }
                before = page.length > 0 ? page[page.length - 1].performedUtc : undefined;
                showMore(items.length > end);
                more.textContent = locale.translate("AUDIT_MORE");
            } catch (error: unknown) {
                if (!current()) return;
                Controls.createAlert(alerts, locale.translateError(error));
                showMore(true);
                more.textContent = locale.translate("AUDIT_RETRY");
            } finally {
                if (request === sequence) {
                    loading = false;
                    more.disabled = false;
                }
            }
        };
        more.addEventListener("click", () => { void load(); });
        disclosure.addEventListener("toggle", () => {
            if (disclosure.hasAttribute("open")) {
                more.textContent = locale.translate("AUDIT_MORE");
                void load();
            } else {
                ++sequence;
                loading = false;
                before = undefined;
                showMore(false);
                more.disabled = false;
                Controls.removeAllChildren(list);
                Controls.removeAllChildren(alerts);
            }
        });
    }
}
