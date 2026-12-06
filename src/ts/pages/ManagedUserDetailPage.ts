import { Page, PageContext } from "../PageContext";
import { PageType } from "../TypeDefinitions";
import { DocumentService } from "../services/DocumentService";
import { ManagedUser, UserAdministrationService } from "../services/UserAdministrationService";
import { Controls } from "../utils/Controls";

const MB = 1024 * 1024;
const roles = ["usermanager", "family", "skatadmin"] as const;

export class ManagedUserDetailPage implements Page {
    hideNavBar = true;
    pageType: PageType = "MANAGED_USER_DETAIL";

    async renderAsync(parent: HTMLElement, context: PageContext): Promise<void> {
        const locale = context.locale;
        const heading = Controls.createHeading(parent, 4, "my-2 d-flex align-items-center gap-3");
        const back = Controls.createButton(heading, "button", "", "btn btn-link p-0 fs-4");
        back.setAttribute("aria-label", locale.translate("BUTTON_BACK"));
        back.title = locale.translate("BUTTON_BACK");
        Controls.createSpan(back, "bi bi-arrow-left");
        Controls.createSpan(heading, "", locale.translate("ADMIN_USERS"));
        back.addEventListener("click", async () => {
            context.managedUserId = null;
            context.administrationTab = "USERS";
            context.pageType = "ADMINISTRATION";
            await context.renderAsync();
        });
        const alerts = Controls.createDiv(parent);
        try {
            const token = context.authenticationClient.getToken();
            if (!context.authenticationClient.isLoggedIn() || !token) throw new Error("ERROR_ADMINISTRATION_ACCESS");
            const administrator = await context.authenticationClient.getUserInfoAsync();
            if (!administrator.roles.includes("usermanager")) throw new Error("ERROR_ADMINISTRATION_ACCESS");
            if (context.managedUserId === null) throw new Error("ERROR_INVALID_PARAMETERS");
            const users = await UserAdministrationService.getUsersAsync(token);
            const user = users.find(item => item.id === context.managedUserId);
            if (!user) throw new Error("ERROR_INVALID_PARAMETERS");
            const used = await UserAdministrationService.getStorageAsync(token, user.id);
            const card = Controls.createDiv(parent, "card p-3 shadow-sm");
            this.renderDetails(card, context, token, user, used, alerts, back, administrator.id !== user.id);
        } catch (error: unknown) {
            Controls.createAlert(alerts, locale.translateError(error));
        }
    }

    private renderDetails(parent: HTMLElement, context: PageContext, token: string, user: ManagedUser, used: number,
        alerts: HTMLDivElement, back: HTMLButtonElement, allowTwoFactorReset: boolean): void {
        const locale = context.locale;
        const fieldset = Controls.createElement(parent, "fieldset") as HTMLFieldSetElement;
        if (user.photo) {
            const photo = Controls.createElement(fieldset, "img", "rounded mb-3") as HTMLImageElement;
            photo.src = user.photo;
            photo.alt = "";
            photo.width = 64;
            photo.height = 64;
        }
        Controls.createHeading(fieldset, 5, "mb-3", user.name);
        Controls.createParagraph(fieldset, "mb-1", locale.translateWithArgs("ADMIN_USER_EMAIL_1", [user.email]));
        const formatDate = (date: string | null): string => date === null ? locale.translate("ADMIN_REGISTRATION_DATE_UNKNOWN") : new Date(date).toLocaleString(locale.getLanguage(), { dateStyle: "medium", timeStyle: "short" });
        Controls.createParagraph(fieldset, "mb-1", locale.translateWithArgs("ADMIN_USER_REGISTERED_1", [formatDate(user.registeredUtc)]));
        Controls.createParagraph(fieldset, "mb-1", locale.translateWithArgs("ADMIN_USER_LAST_LOGIN_1", [formatDate(user.lastLoginUtc)]));
        Controls.createParagraph(fieldset, "mb-2", locale.translateWithArgs("ADMIN_USER_STORAGE_USED_1", [DocumentService.formatSize(used)]));
        const locked = Controls.createParagraph(fieldset, "text-warning", locale.translate("ADMIN_USER_LOCKED"));
        locked.hidden = !user.accountLocked;
        const quotaDiv = Controls.createDiv(fieldset, "mb-3");
        Controls.createLabel(quotaDiv, "admin-quota-id", "form-label", locale.translate("ADMIN_USER_QUOTA"));
        const quota = Controls.createInput(quotaDiv, "number", "admin-quota-id", "form-control");
        quota.min = "2"; quota.max = "1000"; quota.step = "1";
        quota.value = String(user.storageQuota / MB);
        const update = async (operation: () => Promise<boolean>, onSuccess: () => void, onFailure: () => void, uncertainMessage?: string, onUnchanged?: () => void): Promise<void> => {
            if (fieldset.disabled) return;
            fieldset.disabled = true;
            back.disabled = true;
            Controls.removeAllChildren(alerts);
            try {
                if (!await operation()) {
                    if (onUnchanged) { onUnchanged(); return; }
                    throw new Error("ERROR_ADMIN_USER_UNCHANGED");
                }
                onSuccess();
                context.authenticationClient.resetUserInfo();
            } catch (error: unknown) {
                onFailure();
                const message = uncertainMessage ? `${locale.translateError(error)} ${locale.translate(uncertainMessage)}` :
                    locale.translateWithArgs("ADMIN_USER_UPDATE_FAILED_1", [locale.translateError(error)]);
                Controls.createAlert(alerts, message);
            } finally {
                fieldset.disabled = false;
                back.disabled = false;
            }
        };
        quota.addEventListener("change", () => {
            if (fieldset.disabled) return;
            const amount = Number(quota.value);
            if (amount * MB === user.storageQuota && quota.value.trim() !== "") return;
            if (quota.value.trim() === "" || !Number.isInteger(amount) || amount < 2 || amount > 1000 || amount * MB <= used) {
                Controls.createAlert(alerts, locale.translate("ERROR_ADMIN_USER_QUOTA"));
                return;
            }
            void update(() => UserAdministrationService.updateQuotaAsync(token, user.id, amount * MB), () => { user.storageQuota = amount * MB; }, () => { quota.value = String(user.storageQuota / MB); });
        });
        const loginDiv = Controls.createDiv(fieldset, "form-check mb-3");
        const login = Controls.createInput(loginDiv, "checkbox", "admin-login-enabled-id", "form-check-input");
        login.checked = user.loginEnabled;
        Controls.createLabel(loginDiv, login.id, "form-check-label", locale.translate("ADMIN_USER_LOGIN_ENABLED"));
        login.addEventListener("change", () => {
            const enabled = login.checked;
            void update(() => UserAdministrationService.updateLoginAsync(token, user.id, enabled), () => { user.loginEnabled = enabled; }, () => { login.checked = user.loginEnabled; });
        });
        Controls.createDiv(fieldset, "mb-2", locale.translate("ADMIN_USER_ROLES"));
        roles.forEach(role => {
            const row = Controls.createDiv(fieldset, "form-check");
            const checkbox = Controls.createInput(row, "checkbox", `admin-role-${role}`, "form-check-input");
            checkbox.checked = user.roles.includes(role);
            Controls.createLabel(row, checkbox.id, "form-check-label", locale.translate(`ADMIN_ROLE_${role.toUpperCase()}`));
            checkbox.addEventListener("change", () => {
                const assigned = checkbox.checked;
                void update(() => UserAdministrationService.updateRoleAsync(token, user.name, role, assigned), () => {
                    user.roles = assigned ? [...user.roles, role] : user.roles.filter(value => value !== role);
                }, () => { checkbox.checked = user.roles.includes(role); });
            });
        });
        if (user.accountLocked) {
            const unlock = Controls.createButton(fieldset, "button", locale.translate("ADMIN_USER_UNLOCK"), "btn btn-outline-primary mt-3");
            unlock.addEventListener("click", () => { void update(() => UserAdministrationService.unlockAsync(token, user.name), () => { user.accountLocked = false; locked.hidden = true; unlock.hidden = true; }, () => {}); });
        }
        if (allowTwoFactorReset) {
            const details = Controls.createElement(fieldset, "details", "mt-3");
            Controls.createElement(details, "summary", "text-danger", locale.translate("ADMIN_RESET_2FA"));
            Controls.createParagraph(details, "mt-2", locale.translate("ADMIN_RESET_2FA_WARNING"));
            const form = Controls.createForm(details);
            const confirmation = Controls.createDiv(form, "form-check");
            const confirm = Controls.createInput(confirmation, "checkbox", "admin-reset-2fa-confirm-id", "form-check-input");
            confirm.required = true;
            Controls.createLabel(confirmation, confirm.id, "form-check-label", locale.translate("ADMIN_RESET_2FA_CONFIRM"));
            Controls.createButton(form, "submit", locale.translate("ADMIN_RESET_2FA"), "btn btn-danger mt-2");
            details.addEventListener("toggle", () => { if (!details.hasAttribute("open")) confirm.checked = false; });
            form.addEventListener("submit", event => {
                event.preventDefault();
                if (!confirm.checked || fieldset.disabled) return;
                confirm.checked = false;
                void update(() => UserAdministrationService.resetTwoFactorAsync(token, user.id, locale.getLanguage()),
                    () => { details.removeAttribute("open"); Controls.createAlert(alerts, locale.translate("ADMIN_RESET_2FA_SUCCESS"), "alert-success"); },
                    () => {}, "ADMIN_RESET_2FA_UNCERTAIN",
                    () => { Controls.createAlert(alerts, locale.translate("ADMIN_RESET_2FA_NOT_CONFIGURED")); });
            });
        }
    }
}
