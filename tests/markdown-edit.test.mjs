import { before, after, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { createServer as createHttpServer } from "node:http";
import { createServer } from "vite";

let server, DocumentService, Security, MarkdownEditPage, root, requests, fetchImpl, windowListeners;
const user = { id: 1, roles: [], passwordManagerSalt: "salt" };
const privateItem = { id: 42, name: "notes.md", type: "Document", accessRole: null };
const sharedItem = { ...privateItem, accessRole: "family" };
const all = (node, predicate) => [...(predicate(node) ? [node] : []), ...node.children.flatMap(child => all(child, predicate))];
class Element {
    children = []; listeners = {}; attributes = {}; value = ""; disabled = false; isConnected = true;
    style = {};
    classList = {
        add: (...names) => { const classes = new Set((this.attributes.class ?? "").split(/\s+/).filter(Boolean)); names.forEach(name => classes.add(name)); this.attributes.class = [...classes].join(" "); },
        remove: (...names) => { this.attributes.class = (this.attributes.class ?? "").split(/\s+/).filter(name => name && !names.includes(name)).join(" "); },
        contains: name => (this.attributes.class ?? "").split(/\s+/).includes(name),
        toggle: (name, force = !this.classList.contains(name)) => { if (force) this.classList.add(name); else this.classList.remove(name); return force; }
    };
    constructor(tag) { this.tag = tag; }
    appendChild(child) { this.children.push(child); return child; }
    removeChild(child) { this.children.splice(this.children.indexOf(child), 1); }
    get lastChild() { return this.children.at(-1) ?? null; }
    setAttribute(key, value) { this.attributes[key] = value; }
    removeAttribute(key) { delete this.attributes[key]; }
    addEventListener(type, handler) { this.listeners[type] = handler; }
    click() { this.listeners.click?.({ target: this }); }
    focus() { this.focused = true; }
    querySelector(selector) { return all(this, child => child.id === selector.slice(1))[0] ?? null; }
}
before(async () => {
    server = await createServer({ configFile: false, server: { middlewareMode: true, hmr: { server: createHttpServer() } }, appType: "custom", optimizeDeps: { noDiscovery: true } });
    ({ DocumentService } = await server.ssrLoadModule("/src/ts/services/DocumentService.ts"));
    ({ Security } = await server.ssrLoadModule("/src/ts/utils/Security.ts"));
    ({ MarkdownEditPage } = await server.ssrLoadModule("/src/ts/pages/MarkdownEditPage.ts"));
});
after(async () => { await server.close(); });
beforeEach(() => {
    root = new Element("root"); requests = [];
    fetchImpl = async () => new Response("true", { headers: { "content-type": "application/json" } });
    globalThis.document = { createElement: tag => new Element(tag) };
    windowListeners = new Set();
    globalThis.window = { crypto: webcrypto, fetch: async (url, init) => { requests.push({ url, init }); return fetchImpl(url, init); }, addEventListener(type, fn) { if (type === "beforeunload") windowListeners.add(fn); }, removeEventListener(type, fn) { if (type === "beforeunload") windowListeners.delete(fn); } };
});

test("markdown preview rejects a null sanitizer result instead of showing an empty preview", async () => {
    const { default: DOMPurify } = await server.ssrLoadModule("dompurify");
    const { MarkdownPreview } = await server.ssrLoadModule("/src/ts/services/MarkdownPreview.ts");
    const original = DOMPurify.sanitize;
    try {
        DOMPurify.sanitize = () => null;
        assert.throws(() => MarkdownPreview.render("# Notes", "Image"), /ERROR_DOCUMENT_PREVIEW_FAILED/);
        const fragment = { querySelectorAll: () => [] };
        DOMPurify.sanitize = () => fragment;
        assert.equal(MarkdownPreview.render("# Notes", "Image"), fragment);
    } finally { DOMPurify.sanitize = original; }
});

test("private markdown saves ciphertext by item ID and decrypts on download", async () => {
    const original = Security.getEncryptionKeyAsync;
    Security.getEncryptionKeyAsync = async () => "secret";
    try {
        const markdown = "# Private\nGrüße 🔒";
        await DocumentService.updateMarkdownAsync("token", user, privateItem, markdown);
        assert.equal(requests[0].url, "/api/document/updatemarkdown-encrypted/42");
        assert.equal(requests[0].init.method, "PUT");
        assert.equal(requests[0].init.headers.token, "token");
        const encrypted = requests[0].init.body.get("document-file");
        assert.ok(encrypted.size > new TextEncoder().encode(markdown).length);
        assert.notEqual(await encrypted.text(), markdown);
        fetchImpl = async () => new Response(encrypted);
        assert.equal(await (await DocumentService.downloadBlobAsync("token", user, privateItem)).text(), markdown);
    } finally { Security.getEncryptionKeyAsync = original; }
});

test("shared markdown uses plaintext route without encryption", async () => {
    await DocumentService.updateMarkdownAsync("token", user, sharedItem, "hello 🌍");
    assert.equal(requests[0].url, "/api/document/updatemarkdown/42");
    assert.equal(requests[0].init.headers["Content-Type"], "application/json");
    assert.equal(JSON.parse(requests[0].init.body), "hello 🌍");
    fetchImpl = async () => new Response("hello 🌍");
    assert.equal(await (await DocumentService.downloadBlobAsync("token", user, sharedItem)).text(), "hello 🌍");
});

test("missing key, server quota/authorization errors and false response do not report success", async () => {
    const original = Security.getEncryptionKeyAsync;
    Security.getEncryptionKeyAsync = async () => null;
    try {
        await assert.rejects(DocumentService.updateMarkdownAsync("token", user, privateItem, "x"), /ERROR_WRONG_DATA_PROTECTION_KEY/);
        assert.equal(requests.length, 0);
        fetchImpl = async () => new Response(JSON.stringify({ title: "ERROR_STORAGE_QUOTA_EXCEEDED" }), { status: 400, headers: { "content-type": "application/problem+json" } });
        await assert.rejects(DocumentService.updateMarkdownAsync("token", user, sharedItem, "x"), /ERROR_STORAGE_QUOTA_EXCEEDED/);
        fetchImpl = async () => new Response(JSON.stringify({ title: "ERROR_ACCESS_DENIED" }), { status: 403, headers: { "content-type": "application/problem+json" } });
        await assert.rejects(DocumentService.updateMarkdownAsync("token", user, sharedItem, "x"), /ERROR_ACCESS_DENIED/);
        fetchImpl = async () => new Response("false");
        await assert.rejects(DocumentService.updateMarkdownAsync("token", user, sharedItem, "x"), /ERROR_DOCUMENT_UPDATE/);
    } finally { Security.getEncryptionKeyAsync = original; }
});

test("regular user edits private markdown and failed save keeps edits dirty", async () => {
    const download = DocumentService.downloadBlobAsync, update = DocumentService.updateMarkdownAsync;
    let saved;
    DocumentService.downloadBlobAsync = async () => new Blob(["original"]);
    DocumentService.updateMarkdownAsync = async (...args) => { saved = args; throw new Error("quota"); };
    try {
        const context = { locale: { translate: x => x, translateError: e => e.message }, authenticationClient: { isLoggedIn: () => true, getToken: () => "token", getUserInfoAsync: async () => user, resetUserInfo() {} }, documentItem: { edit: privateItem }, updateActivity() {}, renderAsync: async () => {} };
        await new MarkdownEditPage().renderAsync(root, context);
        const editor = all(root, e => e.id === "markdown-content-id")[0];
        assert.equal(editor.value, "original");
        editor.value = "changed"; editor.listeners.input();
        const save = all(root, e => e.textContent === "BUTTON_SAVE")[0];
        await save.listeners.click();
        assert.deepEqual(saved, ["token", user, privateItem, "changed"]);
        assert.equal(save.disabled, false);
        assert.ok(all(root, e => e.textContent === "quota").length);
    } finally { DocumentService.downloadBlobAsync = download; DocumentService.updateMarkdownAsync = update; }
});

test("regular user gets markdown action while sharing remains administrator-only", async () => {
    const { DocumentTab } = await server.ssrLoadModule("/src/ts/tabs/DocumentTab.ts");
    const original = DocumentService.getDocumentItemsAsync;
    const volume = { id: 1, parentId: null, type: "Volume", name: "Documents", accessRole: null };
    const documentItem = { ...privateItem, parentId: 1, size: 1 };
    DocumentService.getDocumentItemsAsync = async () => [volume, documentItem];
    try {
        globalThis.document.getElementById = id => all(root, e => e.id === id)[0] ?? null;
        const context = { locale: { translate: x => x, translateWithArgs: x => x, translateError: e => { throw e; } }, authenticationClient: { getToken: () => "token", getUserInfoAsync: async () => user }, documentItem: { containerId: 1, all: [], filtered: [], filter: "", selectionEnabled: false }, renderAsync: async function () { this.rendered = true; } };
        const tab = new DocumentTab();
        tab.getSelected = () => [privateItem];
        await tab.renderAsync(context, root, new Element("div"));
        const toolbar = all(root, e => e.id === "document-actions-id")[0];
        const heading = all(root, e => e.tag === "h4")[0];
        assert.ok(toolbar); assert.ok(root.children.indexOf(heading) < root.children.indexOf(toolbar));
        assert.equal(heading.children.length, 0);
        for (const name of ["d-flex", "flex-wrap", "gap-2"]) assert.ok(toolbar.classList.contains(name));
        const ids = ["action-search-id", "action-selection-id", "action-add-file-id", "action-add-folder-id", "action-new-markdown-id", "action-delete-id", "action-edit-id", "action-move-id", "action-download-id", "action-markdown-id"];
        for (const id of ids) {
            const action = toolbar.children.find(e => e.id === id);
            assert.ok(action, id); assert.equal(action.tag, "button"); assert.equal(action.attributes.type, "button");
            assert.ok(action.attributes["aria-label"]); assert.equal(action.style.minWidth, "44px"); assert.equal(action.style.minHeight, "44px");
            assert.equal(action.children[0].attributes["aria-hidden"], "true");
        }
        const deletion = toolbar.children.find(e => e.id === "action-delete-id");
        assert.equal(deletion.attributes["data-bs-target"], "#confirmationdialog-id"); assert.equal(deletion.attributes["data-bs-toggle"], "modal");
        assert.equal(all(root, e => e.id === "action-sharing-id").length, 0);
        const searchForm = all(root, e => e.id === "search-form-id")[0];
        const searchInput = all(root, e => e.id === "search-id")[0];
        assert.ok(searchForm.classList.contains("d-none"));
        toolbar.children.find(e => e.id === "action-search-id").click();
        assert.equal(searchForm.classList.contains("d-none"), false); assert.equal(searchInput.focused, true);
        searchInput.value = "  NOTES  "; searchForm.listeners.submit({ preventDefault() {} });
        assert.equal(context.documentItem.filter, "notes"); assert.deepEqual(context.documentItem.filtered, [documentItem]);
        toolbar.children.find(e => e.id === "action-search-id").click(); assert.ok(searchForm.classList.contains("d-none"));
        const selection = toolbar.children.find(e => e.id === "action-selection-id");
        assert.equal(selection.attributes["aria-pressed"], "false");
        selection.click(); assert.equal(context.documentItem.selectionEnabled, true); assert.equal(selection.attributes["aria-pressed"], "true");
        selection.click(); assert.equal(context.documentItem.selectionEnabled, false); assert.equal(selection.attributes["aria-pressed"], "false");
        for (const selected of [[privateItem], [privateItem, sharedItem], []]) {
            tab.getSelected = () => selected;
            tab.updateActions(context);
            for (const id of ["action-new-markdown-id", "action-add-file-id", "action-add-folder-id"]) {
                assert.equal(all(root, e => e.id === id)[0].classList.contains("d-none"), selected.length > 0);
            }
        }
        tab.getSelected = () => [privateItem];
        await toolbar.children.find(e => e.id === "action-markdown-id").listeners.click();
        assert.equal(context.pageType, "MARKDOWN_EDIT"); assert.equal(context.documentItem.edit, privateItem); assert.equal(context.rendered, true);
        root = new Element("root");
        context.authenticationClient.getUserInfoAsync = async () => ({ ...user, roles: ["usermanager"] });
        await tab.renderAsync(context, root, new Element("div"));
        const sharing = all(root, e => e.id === "action-sharing-id")[0];
        assert.equal(sharing.tag, "button"); assert.equal(sharing.attributes["aria-label"], "DOCUMENTS_VISIBILITY");
        assert.ok(all(root, e => e.id === "document-actions-id")[0].children.includes(sharing));
    } finally { DocumentService.getDocumentItemsAsync = original; }
});

const folder = { id: 8, parentId: 1, type: "Folder", name: "folder", accessRole: null };
function newContext(parent = folder) {
    return { locale: { translate: x => x, translateError: e => e.message }, authenticationClient: { isLoggedIn: () => true, getToken: () => "token", getUserInfoAsync: async () => user, resetUserInfo() {} }, documentItem: { edit: null, markdownNew: true, containerId: parent.id, all: [parent] }, updateActivity() {}, renderAsync: async function () { this.rendered = true; } };
}
const find = (root, id) => all(root, e => e.id === id)[0];
const button = (root, text) => all(root, e => e.textContent === text)[0];

test("new action opens an empty editor without creating anything on cancel", async () => {
    const { DocumentTab } = await server.ssrLoadModule("/src/ts/tabs/DocumentTab.ts");
    const original = DocumentService.getDocumentItemsAsync;
    DocumentService.getDocumentItemsAsync = async () => [{ id: 1, parentId: null, type: "Volume", name: "Documents", accessRole: null }, folder];
    try {
        globalThis.document.getElementById = id => find(root, id) ?? null;
        const context = newContext(); Object.assign(context.documentItem, { markdownNew: false, filtered: [], filter: "", selectionEnabled: false });
        const tab = new DocumentTab(); tab.getSelected = () => [];
        await tab.renderAsync(context, root, new Element("div"));
        await find(root, "action-new-markdown-id").listeners.click();
        assert.equal(context.pageType, "MARKDOWN_EDIT"); assert.equal(context.documentItem.markdownNew, true);
        root = new Element("root"); await new MarkdownEditPage().renderAsync(root, context);
        assert.equal(find(root, "markdown-filename-id").value, ""); assert.equal(find(root, "markdown-content-id").value, "");
        await button(root, "BUTTON_BACK").listeners.click();
        assert.equal(context.pageType, "DESKTOP"); assert.equal(requests.length, 0);
    } finally { DocumentService.getDocumentItemsAsync = original; }
});

test("first save creates once and subsequent saves update returned ID", async () => {
    const upload = DocumentService.uploadFileAsync, update = DocumentService.updateMarkdownAsync;
    const created = { ...privateItem, id: 77, parentId: folder.id, name: "Notes.md" }, calls = [];
    DocumentService.uploadFileAsync = async (...args) => { calls.push(args); return created; };
    DocumentService.updateMarkdownAsync = async (...args) => { calls.push(args); };
    try {
        const context = newContext(); await new MarkdownEditPage().renderAsync(root, context);
        const name = find(root, "markdown-filename-id"), editor = find(root, "markdown-content-id"), save = button(root, "BUTTON_SAVE");
        name.value = "  Notes.MD  "; name.listeners.input();
        assert.equal(windowListeners.size, 1); assert.equal(button(root, "BUTTON_BACK").attributes["data-bs-toggle"], "modal");
        editor.value = "first"; editor.listeners.input(); await save.listeners.click();
        assert.equal(calls.length, 1); assert.equal(calls[0][2], folder); assert.equal(calls[0][3], "Notes.md");
        assert.equal(new TextDecoder().decode(calls[0][4]), "first"); assert.equal(calls[0][5], true);
        assert.equal(context.documentItem.edit, created); assert.equal(context.documentItem.markdownNew, false);
        assert.equal(windowListeners.size, 0); assert.equal(save.disabled, true);
        editor.value = "second"; editor.listeners.input(); await save.listeners.click();
        assert.deepEqual(calls[1], ["token", user, created, "second"]);
    } finally { DocumentService.uploadFileAsync = upload; DocumentService.updateMarkdownAsync = update; }
});

test("invalid names and duplicate or quota failures retain draft and warning", async () => {
    const upload = DocumentService.uploadFileAsync; let calls = 0;
    DocumentService.uploadFileAsync = async () => { calls++; throw new Error(calls === 1 ? "ERROR_DOCUMENT_NAME_EXISTS" : "ERROR_STORAGE_QUOTA_EXCEEDED"); };
    try {
        const context = newContext(); await new MarkdownEditPage().renderAsync(root, context);
        const name = find(root, "markdown-filename-id"), editor = find(root, "markdown-content-id"), save = button(root, "BUTTON_SAVE");
        editor.value = "draft"; editor.listeners.input();
        for (const invalid of ["", ".md", "a/b", "a\\b", "x".repeat(298)]) {
            name.value = invalid; name.listeners.input(); await save.listeners.click();
            assert.ok(all(root, e => e.textContent === "ERROR_DOCUMENT_NAME_INVALID").length);
        }
        assert.equal(calls, 0); name.value = "note"; name.listeners.input();
        for (const error of ["ERROR_DOCUMENT_NAME_EXISTS", "ERROR_STORAGE_QUOTA_EXCEEDED"]) {
            await save.listeners.click(); assert.ok(all(root, e => e.textContent === error).length);
            assert.equal(editor.value, "draft"); assert.equal(name.value, "note"); assert.equal(save.disabled, false);
            assert.equal(windowListeners.size, 1); assert.equal(context.documentItem.edit, null);
        }
        find(root, "confirmationyesbutton-id_markdown").listeners.click(); assert.equal(windowListeners.size, 0);
    } finally { DocumentService.uploadFileAsync = upload; }
});

test("new private and shared uploads use correct bytes, flags, and support empty content", async () => {
    const original = Security.getEncryptionKeyAsync; Security.getEncryptionKeyAsync = async () => "secret";
    try {
        const shared = { ...folder, accessRole: "family" };
        fetchImpl = async () => new Response(JSON.stringify({ ...privateItem, parentId: 8, name: "empty.md", accessRole: "family" }));
        await DocumentService.uploadFileAsync("token", user, shared, "empty.md", new Uint8Array().buffer, true);
        let form = requests[0].init.body;
        assert.equal(form.get("overwrite"), "false"); assert.equal(requests[0].url, "/api/document/create-markdown/8");
        assert.equal(form.get("markdown-encrypted"), "false"); assert.equal(form.get("markdown-access-role"), "family"); assert.equal(form.get("document-file").size, 0);
        fetchImpl = async () => new Response(JSON.stringify({ ...privateItem, parentId: 8, name: "note.md" }));
        await DocumentService.uploadFileAsync("token", user, folder, "note.md", new TextEncoder().encode("secret text").buffer, true);
        form = requests[1].init.body; assert.equal(form.get("markdown-encrypted"), "true"); assert.equal(form.get("markdown-access-role"), "");
        assert.notEqual(await form.get("document-file").text(), "secret text");
        const key = await Security.createCryptoKeyAsync("secret", user.passwordManagerSalt);
        assert.equal(await (await Security.decodeBlobAsync(key, form.get("document-file"), "text/plain")).text(), "secret text");
        fetchImpl = async () => new Response(JSON.stringify({ title: "ERROR_DOCUMENT_NAME_EXISTS" }), { status: 409, headers: { "content-type": "application/problem+json" } });
        await assert.rejects(DocumentService.uploadFileAsync("token", user, shared, "empty.md", new Uint8Array().buffer, true), /ERROR_DOCUMENT_NAME_EXISTS/);
    } finally { Security.getEncryptionKeyAsync = original; }
});

test("a named empty draft can be created with the .md suffix", async () => {
    const upload = DocumentService.uploadFileAsync; let received;
    DocumentService.uploadFileAsync = async (...args) => { received = args; return { ...privateItem, id: 80, parentId: folder.id, name: args[3] }; };
    try {
        await new MarkdownEditPage().renderAsync(root, newContext());
        const name = find(root, "markdown-filename-id"); name.value = "empty"; name.listeners.input();
        await button(root, "BUTTON_SAVE").listeners.click();
        assert.equal(received[3], "empty.md"); assert.equal(received[4].byteLength, 0);
    } finally { DocumentService.uploadFileAsync = upload; }
});
