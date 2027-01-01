import { Controls } from "../utils/Controls";
import { PageContext, Page } from "../PageContext";
import { PageType } from "../TypeDefinitions";
import { SettingsTabRenderer } from "../tabs/SettingsTabRenderer";
import { ViewSettingsTab } from "../tabs/ViewSettingsTab";
import { AccountSettingsTab } from "../tabs/AccountSettingsTab";
import { AccountInformationTab } from "../tabs/AccountInformationTab";
import { AccountDataTab } from "../tabs/AccountDataTab";

export class SettingsPage implements Page {

    pageType: PageType = "SETTINGS";

    private tabRenderer: SettingsTabRenderer = this.createTabRenderer();

    private createTabRenderer(): SettingsTabRenderer {
        const renderer = new SettingsTabRenderer();
        renderer.registerTab(new ViewSettingsTab());
        renderer.registerTab(new AccountSettingsTab());
        renderer.registerTab(new AccountInformationTab());
        renderer.registerTab(new AccountDataTab("ACCOUNT_EXPORT"));
        renderer.registerTab(new AccountDataTab("ACCOUNT_IMPORT"));
        return renderer;
    }

    resetSession(): void {
        this.tabRenderer.resetSession();
        this.tabRenderer = this.createTabRenderer();
    }

    async renderAsync(parent: HTMLElement, pageContext: PageContext): Promise<void> {
        const alertDiv: HTMLDivElement = Controls.createDiv(parent);
        alertDiv.id = "alertdiv-id";
        try {
            await this.tabRenderer.renderTabsAsync(pageContext, parent, alertDiv);
        }
        catch (error: Error | unknown) {
            Controls.createAlert(alertDiv, pageContext.locale.translateError(error));
        }
    }
}
