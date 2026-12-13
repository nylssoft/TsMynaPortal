import { Page, PageContext } from "../PageContext";
import { PageType } from "../TypeDefinitions";
import { DocumentService } from "../services/DocumentService";
import { Controls } from "../utils/Controls";

export class MarkdownEditPage implements Page {
    hideNavBar = true;
    pageType: PageType = "MARKDOWN_EDIT";

    async renderAsync(parent: HTMLElement, context: PageContext): Promise<void> {
        const locale = context.locale;
        const alerts = Controls.createDiv(parent);
        const actions = Controls.createDiv(parent, "d-flex gap-2 my-3");
        const back = Controls.createButton(actions, "button", locale.translate("BUTTON_BACK"), "btn btn-outline-secondary");
        let dirty = false;
        let saving = false;
        const beforeUnload = (event: BeforeUnloadEvent): void => {
            event.preventDefault();
            event.returnValue = "";
        };
        const leave = async (): Promise<void> => {
            window.removeEventListener("beforeunload", beforeUnload);
            context.documentItem.edit = null;
            context.documentItem.markdownNew = false;
            context.pageType = "DESKTOP";
            await context.renderAsync();
        };
        back.addEventListener("click", async () => { if (!saving && !dirty) await leave(); });
        try {
            const token = context.authenticationClient.getToken();
            if (!context.authenticationClient.isLoggedIn() || !token) throw new Error("ERROR_ADMINISTRATION_ACCESS");
            const user = await context.authenticationClient.getUserInfoAsync();
            let item = context.documentItem.edit;
            const creating = context.documentItem.markdownNew;
            const folder = creating ? DocumentService.getItem(context.documentItem.containerId!, context.documentItem.all) : null;
            if (creating ? (!folder || (folder.type !== "Folder" && folder.type !== "Volume")) :
                (!item || item.type !== "Document" || !item.name.endsWith(".md"))) {
                throw new Error("ERROR_INVALID_PARAMETERS");
            }
            let original = item ? await (await DocumentService.downloadBlobAsync(token, user, item)).text() : "";
            const title = Controls.createHeading(parent, 4, "mb-3", item?.name ?? locale.translate("DOCUMENTS_NEW_MARKDOWN"));
            const nameView = Controls.createDiv(parent, "mb-3");
            nameView.hidden = !creating;
            Controls.createLabel(nameView, "markdown-filename-id", "form-label", locale.translate("DOCUMENTS_MARKDOWN_FILENAME"));
            const filename = Controls.createInput(nameView, "text", "markdown-filename-id", "form-control");
            filename.maxLength = 300;
            filename.setAttribute("autocomplete", "off");
            const save = Controls.createButton(actions, "button", locale.translate("BUTTON_SAVE"), "btn btn-primary");
            save.disabled = true;
            const modes = Controls.createDiv(parent, "btn-group btn-group-sm mb-3");
            modes.setAttribute("role", "group");
            modes.setAttribute("aria-label", locale.translate("DOCUMENTS_MARKDOWN_VIEW"));
            const editButton = Controls.createButton(modes, "button", locale.translate("DOCUMENTS_MARKDOWN_EDIT"), "btn btn-outline-primary");
            const previewButton = Controls.createButton(modes, "button", locale.translate("DOCUMENTS_MARKDOWN_RENDERED"), "btn btn-outline-primary");
            const editView = Controls.createDiv(parent);
            Controls.createLabel(editView, "markdown-content-id", "form-label", locale.translate("DOCUMENTS_EDIT_CONTENT"));
            const editor = Controls.createElement(editView, "textarea", "form-control font-monospace", undefined, "markdown-content-id") as HTMLTextAreaElement;
            editor.rows = 22;
            editor.maxLength = 1024 * 1024;
            editor.spellcheck = false;
            editor.value = original;
            original = editor.value;
            const preview = Controls.createDiv(parent, "border rounded p-3 text-break");
            const selectMode = (editing: boolean): void => {
                editView.hidden = !editing;
                preview.hidden = editing;
                editButton.classList.toggle("active", editing);
                previewButton.classList.toggle("active", !editing);
                editButton.setAttribute("aria-pressed", String(editing));
                previewButton.setAttribute("aria-pressed", String(!editing));
            };
            let previewRequest = 0;
            editButton.addEventListener("click", () => {
                previewRequest++;
                selectMode(true);
            });
            previewButton.addEventListener("click", async () => {
                const request = ++previewRequest;
                previewButton.disabled = true;
                try {
                    const { MarkdownPreview } = await import("../services/MarkdownPreview");
                    if (request !== previewRequest || !parent.isConnected) return;
                    const rendered = MarkdownPreview.render(editor.value, locale.translate("DOCUMENTS_MARKDOWN_IMAGE"));
                    preview.replaceChildren(rendered);
                    selectMode(false);
                } catch (error: unknown) {
                    if (request === previewRequest && parent.isConnected) Controls.createAlert(alerts, locale.translateError(error));
                } finally {
                    previewButton.disabled = false;
                }
            });
            selectMode(true);
            const dialog = Controls.createConfirmationDialog(parent, item?.name ?? locale.translate("DOCUMENTS_NEW_MARKDOWN"), locale.translate("CONFIRMATION_SAVE"),
                locale.translate("BUTTON_YES"), locale.translate("BUTTON_NO"), "_markdown");
            dialog.querySelector<HTMLButtonElement>("#confirmationyesbutton-id_markdown")!.addEventListener("click", () => { void leave(); });
            const updateDirty = (): void => {
                context.updateActivity();
                dirty = editor.value !== original || (!item && filename.value !== "");
                save.disabled = !dirty;
                if (dirty) {
                    back.setAttribute("data-bs-toggle", "modal");
                    back.setAttribute("data-bs-target", "#confirmationdialog-id_markdown");
                    window.addEventListener("beforeunload", beforeUnload);
                } else {
                    back.removeAttribute("data-bs-toggle");
                    back.removeAttribute("data-bs-target");
                    window.removeEventListener("beforeunload", beforeUnload);
                }
            };
            editor.addEventListener("input", updateDirty);
            filename.addEventListener("input", updateDirty);
            save.addEventListener("click", async () => {
                if (saving || !dirty) return;
                saving = true;
                save.disabled = true;
                back.disabled = true;
                editor.disabled = true;
                filename.disabled = true;
                Controls.removeAllChildren(alerts);
                try {
                    if (editor.value.length > 1024 * 1024) throw new Error("ERROR_FILE_TOO_LARGE");
                    if (item) {
                        await DocumentService.updateMarkdownAsync(token, user, item, editor.value);
                    } else {
                        let name = filename.value.trim();
                        if (/\.md$/i.test(name)) name = name.slice(0, -3) + ".md";
                        else name += ".md";
                        if (name.length <= 3 || name.length > 300 || /[\/\\\x00-\x1f\x7f]/.test(name) || !name.slice(0, -3).trim()) {
                            throw new Error("ERROR_DOCUMENT_NAME_INVALID");
                        }
                        item = await DocumentService.uploadFileAsync(token, user, folder!, name, new TextEncoder().encode(editor.value).buffer, true);
                        context.documentItem.edit = item;
                        context.documentItem.markdownNew = false;
                        title.textContent = item.name;
                        nameView.hidden = true;
                    }
                    original = editor.value;
                    dirty = false;
                    back.removeAttribute("data-bs-toggle");
                    back.removeAttribute("data-bs-target");
                    window.removeEventListener("beforeunload", beforeUnload);
                    context.authenticationClient.resetUserInfo();
                    Controls.createAlert(alerts, locale.translate("DOCUMENTS_CONTENT_SAVED"), "alert-success");
                } catch (error: unknown) {
                    Controls.createAlert(alerts, locale.translateError(error));
                } finally {
                    saving = false;
                    save.disabled = !dirty;
                    back.disabled = false;
                    editor.disabled = false;
                    filename.disabled = false;
                }
            });
        } catch (error: unknown) {
            Controls.createAlert(alerts, locale.translateError(error));
        }
    }
}
