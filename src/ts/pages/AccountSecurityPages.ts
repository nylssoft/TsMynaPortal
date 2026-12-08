import { Page, PageContext } from "../PageContext";
import { PageType } from "../TypeDefinitions";
import { PasskeyManagementSection } from "../tabs/PasskeyManagementSection";
import { PasskeyRegistrationSection } from "../tabs/PasskeyRegistrationSection";
import { SecureAccountSection } from "../tabs/SecureAccountSection";
import { DeleteAccountSection } from "../tabs/DeleteAccountSection";
import { DeleteDataSection } from "../tabs/DeleteDataSection";
import { Controls } from "../utils/Controls";

function renderHeader(parent: HTMLElement, context: PageContext, title: string): HTMLButtonElement {
    const heading = Controls.createHeading(parent, 4, "my-2");
    const back = Controls.createButton(heading, "button", "", "btn p-0 border-0 align-baseline", "backbutton-id");
    back.style.fontSize = "inherit";
    back.style.lineHeight = "inherit";
    back.setAttribute("aria-label", context.locale.translate("ACCOUNT_SETTINGS_BACK"));
    back.title = context.locale.translate("ACCOUNT_SETTINGS_BACK");
    Controls.createElement(back, "i", "bi bi-arrow-left");
    Controls.createSpan(heading, "ms-4", context.locale.translate(title));
    back.addEventListener("click", async () => {
        if (back.disabled) return;
        context.settings.setLastUsedTabType("ACCOUNT_SETTINGS");
        context.pageType = "SETTINGS";
        await context.renderAsync();
    });
    return back;
}

export class PasskeyManagementPage implements Page {
    readonly hideNavBar = true;
    readonly pageType: PageType = "PASSKEY_MANAGEMENT";

    async renderAsync(parent: HTMLElement, context: PageContext): Promise<void> {
        const back = renderHeader(parent, context, "PASSKEY_MANAGE");
        const refreshPasskeys = PasskeyManagementSection.render(parent, context);
        PasskeyRegistrationSection.render(parent, context, refreshPasskeys, busy => { back.disabled = busy; });
    }
}

export class SecureAccountPage implements Page {
    readonly hideNavBar = true;
    readonly pageType: PageType = "SECURE_ACCOUNT";

    async renderAsync(parent: HTMLElement, context: PageContext): Promise<void> {
        const back = renderHeader(parent, context, "ACCOUNT_MANAGEMENT_TITLE");
        const secure = Controls.createElement(parent, "fieldset") as HTMLFieldSetElement;
        const data = Controls.createElement(parent, "fieldset") as HTMLFieldSetElement;
        const deletion = Controls.createElement(parent, "fieldset") as HTMLFieldSetElement;
        SecureAccountSection.render(secure, context, busy => { back.disabled = busy; data.disabled = busy; deletion.disabled = busy; });
        DeleteDataSection.render(data, context, busy => { back.disabled = busy; secure.disabled = busy; deletion.disabled = busy; });
        DeleteAccountSection.render(deletion, context, busy => { back.disabled = busy; secure.disabled = busy; data.disabled = busy; });
    }
}
