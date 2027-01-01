import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createServer as createHttpServer } from "node:http";
import { createServer } from "vite";

class Storage {
    values = new Map();
    getItem(key) { return this.values.get(key) ?? null; }
    setItem(key, value) { this.values.set(key, String(value)); }
    removeItem(key) { this.values.delete(key); }
    clear() { this.values.clear(); }
}

class Element {
    children = []; listeners = {}; attributes = {}; style = {}; value = "";
    classList = { add() {}, remove() {}, toggle() {} };
    constructor(tag) { this.tag = tag; }
    appendChild(child) { this.children.push(child); return child; }
    removeChild(child) { this.children.splice(this.children.indexOf(child), 1); }
    get lastChild() { return this.children.at(-1) ?? null; }
    setAttribute(key, value) { this.attributes[key] = value; }
    removeAttribute(key) { delete this.attributes[key]; }
    addEventListener(type, listener) { this.listeners[type] = listener; }
    click() { return this.listeners.click?.({ preventDefault() {} }); }
}

const find = (node, predicate) => {
    if (predicate(node)) return node;
    for (const child of node.children) {
        const found = find(child, predicate);
        if (found) return found;
    }
};
const json = value => new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });
const auth = token => ({ token, username: "test", requiresPin: false, requiresPass2: false, longLivedToken: null });
let server, PageContext, SettingsPage, DocumentTab, DocumentService, NotesExportService, root;

before(async () => {
    server = await createServer({ configFile: false, server: { middlewareMode: true, hmr: { server: createHttpServer() } }, appType: "custom", optimizeDeps: { noDiscovery: true } });
    ({ PageContext } = await server.ssrLoadModule("/src/ts/PageContext.ts"));
    ({ SettingsPage } = await server.ssrLoadModule("/src/ts/pages/SettingsPage.ts"));
    ({ DocumentTab } = await server.ssrLoadModule("/src/ts/tabs/DocumentTab.ts"));
    ({ DocumentService } = await server.ssrLoadModule("/src/ts/services/DocumentService.ts"));
    ({ NotesExportService } = await server.ssrLoadModule("/src/ts/services/NotesExportService.ts"));
});
after(async () => { await server.close(); });

beforeEach(() => {
    root = new Element("root");
    globalThis.document = {
        documentElement: { setAttribute() {} },
        createElement: tag => new Element(tag),
        getElementById: id => find(root, element => element.id === id),
        removeEventListener() {}
    };
    globalThis.window = {
        localStorage: new Storage(), sessionStorage: new Storage(),
        navigator: { language: "en", userAgent: "test" }, crypto: { randomUUID: () => "uuid" },
        fetch: async url => {
            if (url === "/api/pwdman/user?details=true") return json({ id: 1 });
            if (url === "/api/pwdman/auth?locale=en") return json(auth("new-token"));
            if (url === "/api/pwdman/locale/url/en") return json("/translations");
            if (url === "/translations") return json({});
            return json(true);
        }
    };
    window.sessionStorage.setItem("authresult", JSON.stringify(auth("old-token")));
    window.sessionStorage.setItem("pwdman-state", "state");
    window.sessionStorage.setItem("encryptkey-1", "key");
    window.localStorage.setItem("pwdman-lltoken", "remembered");
});

test("logout clears user models and starts the next documents session at the root", async t => {
    const context = new PageContext();
    await context.syncPreferencesAsync();
    context.desktop.setLastUsedTabType("DOCUMENTS");
    context.documentItem.containerId = 42;
    context.documentItem.filter = "private";
    context.documentItem.all = [{ id: 42, name: "private" }];
    context.documentItem.moved = [{ id: 42 }];
    context.note.result = { title: "private note", content: "private" };
    context.contact.result = { name: "private contact" };
    context.passwordItem.result = { Name: "private account" };
    context.appointment.result = { uuid: "private appointment" };
    context.dataEmail = "private";
    window.localStorage.setItem("encryptkey-1-secure", "protected");

    await context.authenticationClient.logoutAsync();
    assert.equal(context.authenticationClient.getToken(), null);
    assert.equal(window.sessionStorage.getItem("encryptkey-1"), null);
    assert.equal(window.localStorage.getItem("pwdman-lltoken"), null);
    assert.equal(window.localStorage.getItem("encryptkey-1-secure"), "protected");
    assert.equal(window.localStorage.getItem("desktop-tab-1"), "DOCUMENTS");
    assert.equal(context.documentItem.containerId, null);
    assert.equal(context.documentItem.filter, "");
    assert.deepEqual(context.documentItem.all, []);
    assert.deepEqual(context.documentItem.moved, []);
    assert.equal(context.note.result, null);
    assert.equal(context.contact.result, null);
    assert.equal(context.passwordItem.result, null);
    assert.equal(context.appointment.result, null);
    assert.equal(context.dataEmail, "");

    await context.authenticationClient.loginAsync("test", "password", "en");
    await context.syncPreferencesAsync();
    assert.equal(context.desktop.getLastUsedTabType(), "DOCUMENTS");
    const tab = new DocumentTab();
    let requested;
    t.mock.method(DocumentService, "getDocumentItemsAsync", async (token, user, id) => {
        requested = { token, id };
        throw new Error("stop after request");
    });
    tab.handleError = () => {};
    await tab.renderAsync(context, root, new Element("div"));
    assert.deepEqual(requested, { token: "new-token", id: null });
});

for (const end of ["logout-failure", "secure", "delete"]) {
    test(`${end} also resets in-memory state`, async t => {
        const context = new PageContext();
        context.documentItem.containerId = 42;
        if (end === "logout-failure") {
            t.mock.method(console, "error", () => {});
            window.fetch = async () => { throw new Error("offline"); };
            await context.authenticationClient.logoutAsync();
        } else if (end === "secure") {
            assert.equal(await context.authenticationClient.secureAccountAsync("password", "en"), "secured");
        } else {
            assert.equal(await context.authenticationClient.deleteAccountAsync("password"), "deleted");
        }
        assert.equal(context.documentItem.containerId, null);
    });
}

test("a late user-info response cannot repopulate the cleared session", async () => {
    const context = new PageContext();
    let release, count = 0;
    const fetch = window.fetch;
    window.fetch = async (url, options) => {
        if (url === "/api/pwdman/user?details=true" && ++count === 1) {
            return await new Promise(resolve => { release = resolve; });
        }
        return fetch(url, options);
    };
    const pending = context.authenticationClient.getUserInfoAsync();
    await context.authenticationClient.logoutAsync();
    window.fetch = async (url, options) => url === "/api/pwdman/auth?locale=en" ? json(auth("old-token")) : fetch(url, options);
    await context.authenticationClient.loginAsync("test", "password", "en");
    release(json({ id: 1, name: "old user" }));
    await assert.rejects(pending, { message: "ERROR_INVALID_TOKEN" });
    assert.deepEqual(await context.authenticationClient.getUserInfoAsync(), { id: 1 });
});

test("a documents response after logout cannot restore the old folder", async t => {
    const context = new PageContext();
    context.documentItem.containerId = 42;
    let release, started;
    const loading = new Promise(resolve => { started = resolve; });
    t.mock.method(DocumentService, "getDocumentItemsAsync", () => {
        started();
        return new Promise(resolve => { release = resolve; });
    });
    const createVolume = t.mock.method(DocumentService, "createVolumeAsync", async () => ({ id: 5 }));
    const pending = new DocumentTab().renderAsync(context, root, new Element("div"));
    await loading;
    await context.authenticationClient.logoutAsync();
    await context.authenticationClient.loginAsync("test", "password", "en");
    release([]);
    await pending;
    assert.equal(context.documentItem.containerId, null);
    assert.deepEqual(context.documentItem.all, []);
    assert.equal(createVolume.mock.callCount(), 0);
    assert.equal(root.children.length, 0);
});

async function startExport(context, page) {
    await context.syncPreferencesAsync();
    context.settings.setLastUsedTabType("ACCOUNT_EXPORT");
    await page.renderAsync(root, context);
    const button = find(root, element => element.tag === "button" && element.textContent === context.locale.translate("ACCOUNT_EXPORT_START"));
    assert.ok(button);
    return button.click();
}

test("logout revokes a completed account export immediately", async t => {
    const context = new PageContext();
    const page = new SettingsPage();
    context.registerPage(page);
    t.mock.method(NotesExportService, "exportAsync", async () => new Blob(["private"]));
    t.mock.method(URL, "createObjectURL", () => "blob:private");
    const revoked = [];
    t.mock.method(URL, "revokeObjectURL", url => revoked.push(url));
    await startExport(context, page);
    await context.authenticationClient.logoutAsync();
    assert.deepEqual(revoked, ["blob:private"]);
});

test("an export completing after logout cannot create a download", async t => {
    const context = new PageContext();
    const page = new SettingsPage();
    context.registerPage(page);
    let release, started;
    const exporting = new Promise(resolve => { started = resolve; });
    t.mock.method(NotesExportService, "exportAsync", () => {
        started();
        return new Promise(resolve => { release = resolve; });
    });
    const createUrl = t.mock.method(URL, "createObjectURL", () => "blob:private");
    const pending = startExport(context, page);
    await exporting;
    await context.authenticationClient.logoutAsync();
    const fetch = window.fetch;
    window.fetch = async (url, options) => url === "/api/pwdman/auth?locale=en" ? json(auth("old-token")) : fetch(url, options);
    await context.authenticationClient.loginAsync("test", "password", "en");
    release(new Blob(["private"]));
    await pending;
    assert.equal(createUrl.mock.callCount(), 0);
});
