import { PageContext } from "../PageContext";
import { Controls } from "../utils/Controls";

export function renderOtherSignIn(parent: HTMLElement, context: PageContext): void {
    const button = Controls.createButton(parent, "button", context.locale.translate("OTHER_SIGN_IN"), "btn btn-outline-secondary mt-3");
    Controls.createParagraph(parent, "form-text", context.locale.translate("OTHER_SIGN_IN_INFO"));
    button.addEventListener("click", async () => {
        button.disabled = true;
        await context.authenticationClient.logoutAsync();
        context.pageType = "LOGIN_USERNAME_PASSWORD";
        await context.renderAsync();
    });
}
