import { Controls } from "../utils/Controls";
import { PageContext, Page } from "../PageContext";
import { PageType } from "../TypeDefinitions";
import { BirthdayTab } from "../tabs/BirthdayTab";
import { ContactTab } from "../tabs/ContactTab";
import { NoteTab } from "../tabs/NoteTab";
import { PasswordTab } from "../tabs/PasswordTab";
import { DiaryTab } from "../tabs/DiaryTab";
import { DesktopTabRenderer } from "../tabs/DesktopTabRenderer";
import { DocumentTab } from "../tabs/DocumentTab";
import { AppointmentTab } from "../tabs/AppointmentTab";
import { WeatherTab } from "../tabs/WeatherTab";

/**
 * Page implementation for the Desktop page.
 */
export class DesktopPage implements Page {

    pageType: PageType = "DESKTOP";

    private tabRenderer: DesktopTabRenderer = this.createTabRenderer();

    private createTabRenderer(): DesktopTabRenderer {
        const renderer = new DesktopTabRenderer();
        renderer.registerTab(new BirthdayTab());
        renderer.registerTab(new ContactTab());
        renderer.registerTab(new NoteTab());
        renderer.registerTab(new PasswordTab());
        renderer.registerTab(new DiaryTab());
        renderer.registerTab(new DocumentTab());
        renderer.registerTab(new AppointmentTab());
        renderer.registerTab(new WeatherTab());
        return renderer;
    }

    resetSession(): void {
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