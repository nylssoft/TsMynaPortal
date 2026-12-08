import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createServer as createHttpServer } from "node:http";
import { createServer } from "vite";

let server, AuthenticationClient, SecureAccountSection, DeleteAccountSection, DeleteDataSection, PasswordManagerService, ContactService, LoginUsernamePasswordPage;
let requests, respond;
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

class Storage {
    values = new Map();
    getItem(key) { return this.values.get(key) ?? null; }
    setItem(key, value) { this.values.set(key, String(value)); }
    removeItem(key) { this.values.delete(key); }
    clear() { this.values.clear(); }
}
class Element {
    children = []; listeners = {}; attributes = {}; style = {}; isConnected = true; disabled = false; checked = false; value = "";
    constructor(tag) { this.tag = tag; }
    appendChild(child) { this.children.push(child); return child; }
    removeChild(child) { this.children.splice(this.children.indexOf(child), 1); }
    get lastChild() { return this.children.at(-1) ?? null; }
    setAttribute(key, value) { this.attributes[key] = value; }
    hasAttribute(key) { return key in this.attributes; }
    addEventListener(type, handler) { this.listeners[type] = handler; }
}
const all = (node, predicate) => [...(predicate(node) ? [node] : []), ...node.children.flatMap(child => all(child, predicate))];
const byId = (node, id) => all(node, element => element.id === id)[0];
const findText = (node, text) => all(node, element => element.textContent === text)[0];
const locale = { translate: key => key, translateError: error => error.message, getLanguage: () => "en" };

before(async () => {
    server = await createServer({ configFile: false, server: { middlewareMode: true, hmr: { server: createHttpServer() } }, appType: "custom", optimizeDeps: { noDiscovery: true } });
    ({ AuthenticationClient } = await server.ssrLoadModule("/src/ts/AuthenticationClient.ts"));
    ({ SecureAccountSection } = await server.ssrLoadModule("/src/ts/tabs/SecureAccountSection.ts"));
    ({ DeleteAccountSection } = await server.ssrLoadModule("/src/ts/tabs/DeleteAccountSection.ts"));
    ({ DeleteDataSection } = await server.ssrLoadModule("/src/ts/tabs/DeleteDataSection.ts"));
    ({ PasswordManagerService } = await server.ssrLoadModule("/src/ts/services/PasswordManagerService.ts"));
    ({ ContactService } = await server.ssrLoadModule("/src/ts/services/ContactService.ts"));
    ({ LoginUsernamePasswordPage } = await server.ssrLoadModule("/src/ts/pages/LoginUsernamePasswordPage.ts"));
});
after(async () => { await server.close(); });
beforeEach(() => {
    requests = [];
    respond = async () => json(true);
    globalThis.window = {
        sessionStorage: new Storage(), localStorage: new Storage(),
        crypto: { randomUUID: () => "client-uuid" }, navigator: { userAgent: "test" },
        fetch: async (url, init) => { requests.push({ url, init }); return respond(url, init); }
    };
    globalThis.document = { createElement: tag => new Element(tag) };
    window.sessionStorage.setItem("authresult", JSON.stringify({ token: "token", requiresPin: false, requiresPass2: false }));
    window.sessionStorage.setItem("pwdman-state", "old-state");
    window.sessionStorage.setItem("encryptkey-123", "session-key");
    window.localStorage.setItem("pwdman-lltoken", "long-token");
    window.localStorage.setItem("encryptkey-123-secure", "protected-value");
});

function assertCleared(client) {
    assert.equal(client.isLoggedIn(), false);
    assert.equal(client.getToken(), null);
    assert.equal(client.getLongLivedToken(), null);
    assert.equal(window.sessionStorage.getItem("authresult"), null);
    assert.equal(window.sessionStorage.getItem("pwdman-state"), null);
    assert.equal(window.localStorage.getItem("pwdman-lltoken"), null);
    assert.equal(window.sessionStorage.getItem("encryptkey-123"), "session-key");
    assert.equal(window.localStorage.getItem("encryptkey-123-secure"), "protected-value");
    assert.equal(requests.some(request => request.url === "/api/pwdman/logout"), false);
}

test("successful security request has correct shape and clears authentication without deleting keys", async () => {
    const client = new AuthenticationClient();
    assert.equal(await client.secureAccountAsync("secret", "en-US"), "secured");
    assert.equal(requests.length, 1);
    assert.equal(requests[0].url, "/api/pwdman/user/secure?locale=en-US");
    assert.equal(requests[0].init.method, "POST");
    assert.equal(requests[0].init.headers.token, "token");
    assert.equal(requests[0].init.headers["Content-Type"], "application/json");
    assert.deepEqual(JSON.parse(requests[0].init.body), { password: "secret" });
    assertCleared(client);
});

test("category deletion sends confirmed requests to each route and invalidates cached user data", async () => {
    const client = new AuthenticationClient();
    const paths = { notes: "/api/pwdman/notes", diary: "/api/pwdman/diary", documents: "/api/pwdman/documents", passwords: "/api/pwdman/file", contacts: "/api/contacts" };
    for (const [category, path] of Object.entries(paths)) {
        client.userInfo = { hasContacts: true };
        assert.equal(await client.deleteDataCategoryAsync(category, "secret"), "deleted");
        const request = requests.at(-1);
        assert.equal(request.url, path);
        assert.equal(request.init.method, "DELETE");
        assert.equal(request.init.headers.token, "token");
        assert.deepEqual(JSON.parse(request.init.body), { password: "secret" });
        assert.equal(client.userInfo, null);
    }
    respond = async () => json(false);
    assert.equal(await client.deleteDataCategoryAsync("notes", "secret"), "empty");
    respond = async () => json({ title: "ERROR_INVALID_OLD_PWD" }, 400);
    await assert.rejects(client.deleteDataCategoryAsync("notes", "wrong"), { message: "ERROR_INVALID_OLD_PWD" });
    assert.equal(client.getToken(), "token");
    client.userInfo = { hasNotes: true };
    respond = async () => { throw new Error("network"); };
    assert.equal(await client.deleteDataCategoryAsync("notes", "secret"), "uncertain");
    assert.equal(client.userInfo, null);
    assert.equal(client.getToken(), "token");
});

test("a late category result does not invalidate a replacement session", async () => {
    let release;
    respond = () => new Promise(resolve => { release = resolve; });
    const client = new AuthenticationClient();
    const pending = client.deleteDataCategoryAsync("documents", "secret");
    client.authResult = { token: "replacement", requiresPin: false, requiresPass2: false };
    client.userInfo = { hasDocuments: true };
    release(json(true));
    assert.equal(await pending, "session-changed");
    assert.equal(client.getToken(), "replacement");
    assert.deepEqual(client.userInfo, { hasDocuments: true });
});

test("category deletion form requires confirmation and prevents concurrent submissions", async () => {
    const root = new Element("root");
    let release, calls = 0, busy = false;
    const context = { locale, authenticationClient: { deleteDataCategoryAsync: (category, password) => {
        assert.equal(category, "notes"); assert.equal(password, "secret"); calls++;
        return new Promise(resolve => { release = resolve; });
    } } };
    DeleteDataSection.render(root, context, value => { busy = value; });
    const form = all(root, e => e.tag === "form")[0];
    const password = byId(root, "delete-data-notes-password"), confirm = byId(root, "delete-data-notes-confirm");
    password.value = "secret";
    await form.listeners.submit({ preventDefault() {} });
    assert.equal(calls, 0);
    password.value = "secret"; confirm.checked = true;
    const pending = form.listeners.submit({ preventDefault() {} });
    assert.equal(busy, true); assert.equal(password.value, "");
    await form.listeners.submit({ preventDefault() {} });
    assert.equal(calls, 1);
    release("deleted"); await pending;
    assert.equal(busy, false);
    assert.ok(findText(root, "DELETE_DATA_SUCCESS"));
    assert.equal(confirm.checked, false);
});

test("deleting the final password or contact saves an empty collection instead of using bulk delete", async () => {
    const original = [PasswordManagerService.getPasswordFileAsync, PasswordManagerService.savePasswordFileAsync, ContactService.getContactsAsync, ContactService.saveContactsAsync];
    const saved = [];
    try {
        PasswordManagerService.getPasswordFileAsync = async () => ({ nextId: 2, items: [{ id: 1 }] });
        PasswordManagerService.savePasswordFileAsync = async (_token, _user, items) => saved.push(items);
        ContactService.getContactsAsync = async () => ({ nextId: 2, version: 1, items: [{ id: 1 }] });
        ContactService.saveContactsAsync = async (_token, _user, contacts) => saved.push(contacts.items);
        const user = { hasPasswordManagerFile: true, hasContacts: true };
        await PasswordManagerService.deletePasswordItemAsync("token", user, 1);
        await ContactService.deleteContactAsync("token", user, 1);
        assert.deepEqual(saved, [[], []]);
        assert.equal(user.hasPasswordManagerFile, true);
        assert.equal(user.hasContacts, true);
        assert.equal(requests.length, 0);
    } finally {
        [PasswordManagerService.getPasswordFileAsync, PasswordManagerService.savePasswordFileAsync, ContactService.getContactsAsync, ContactService.saveContactsAsync] = original;
    }
});

test("self-deletion sends a password and distinguishes rejection, success and uncertain responses", async () => {
    const client = new AuthenticationClient();
    client.getUserInfoAsync = async () => ({ id: 123 });
    respond = async () => json({ title: "ERROR_USERMANAGER_REQUIRED" }, 400);
    await assert.rejects(client.deleteAccountAsync("secret"), { message: "ERROR_USERMANAGER_REQUIRED" });
    respond = async () => json({ title: "ERROR_INVALID_OLD_PWD" }, 400);
    await assert.rejects(client.deleteAccountAsync("wrong"), { message: "ERROR_INVALID_OLD_PWD" });
    assert.equal(client.getToken(), "token");
    assert.equal(requests[0].url, "/api/pwdman/user/self");
    assert.equal(requests[0].init.method, "DELETE");
    assert.equal(requests[0].init.headers.token, "token");
    assert.deepEqual(JSON.parse(requests[0].init.body), { password: "secret" });
    respond = async () => json(true);
    assert.equal(await client.deleteAccountAsync("secret"), "deleted");
    assert.equal(client.getToken(), null);
    assert.equal(window.sessionStorage.getItem("encryptkey-123"), null);
    window.sessionStorage.setItem("authresult", JSON.stringify({ token: "token", requiresPin: false, requiresPass2: false }));
    window.sessionStorage.setItem("encryptkey-123", "session-key");
    const uncertain = new AuthenticationClient();
    uncertain.getUserInfoAsync = async () => ({ id: 123 });
    respond = async () => { throw new Error("network"); };
    assert.equal(await uncertain.deleteAccountAsync("secret"), "uncertain");
    assert.equal(uncertain.getToken(), null);
    assert.equal(window.sessionStorage.getItem("encryptkey-123"), "session-key");
});

test("self-deletion does not clear a replacement session after a late response", async () => {
    let release;
    respond = () => new Promise(resolve => { release = resolve; });
    const client = new AuthenticationClient();
    client.getUserInfoAsync = async () => ({ id: 123 });
    const pending = client.deleteAccountAsync("secret");
    await Promise.resolve();
    client.authResult = { token: "replacement", requiresPin: false, requiresPass2: false };
    window.sessionStorage.setItem("authresult", JSON.stringify(client.authResult));
    release(json(true));
    assert.equal(await pending, "session-changed");
    assert.equal(client.getToken(), "replacement");
    assert.equal(window.sessionStorage.getItem("encryptkey-123"), "session-key");
});

test("self-deletion requires confirmation and blocks duplicate requests", async () => {
    const root = new Element("root");
    let release, calls = 0;
    const context = { locale, pageType: "SECURE_ACCOUNT", authenticationClient: { deleteAccountAsync: () => { calls++; return new Promise(resolve => { release = resolve; }); } }, renderAsync: async () => {} };
    let busy = false;
    DeleteAccountSection.render(root, context, value => { busy = value; });
    const form = all(root, e => e.tag === "form")[0];
    const password = byId(root, "delete-account-password-id");
    const confirm = byId(root, "delete-account-confirm-id");
    password.value = "secret";
    await form.listeners.submit({ preventDefault() {} });
    assert.equal(calls, 0);
    password.value = "secret"; confirm.checked = true;
    const pending = form.listeners.submit({ preventDefault() {} });
    assert.equal(password.value, "");
    assert.equal(busy, true);
    await form.listeners.submit({ preventDefault() {} });
    assert.equal(calls, 1);
    release("deleted"); await pending;
    assert.equal(context.deleteAccountNotice, "deleted");
    assert.equal(context.pageType, "LOGIN_USERNAME_PASSWORD");
    assert.equal(busy, false);
});

test("definite server rejections retain the original session", async () => {
    for (const [status, title] of [[400, "ERROR_INVALID_OLD_PWD"], [409, "ERROR_ACCOUNT_SECURITY_CONFLICT"], [401, "ERROR_INVALID_TOKEN"], [401, "ERROR_ACCOUNT_LOCKED_1:5"], [404, "ERROR_REQUIRES_2FA"]]) {
        respond = async () => json({ title }, status);
        const client = new AuthenticationClient();
        await assert.rejects(client.secureAccountAsync("bad", "en"), { message: title });
        assert.equal(client.getToken(), "token");
        assert.equal(window.localStorage.getItem("pwdman-lltoken"), "long-token");
    }
});

test("network errors, server failures and unexpected payloads are uncertain and clear authentication", async () => {
    const responses = [() => { throw new Error("network"); }, () => json({ title: "ERROR_INVALID_OLD_PWD" }, 500), () => json({ title: "ERROR_INVALID_OLD_PWD" }, 409), () => json(false), () => json(true, 202), () => json({ title: "unexpected" }, 400), () => new Response("not json")];
    for (const response of responses) {
        window.sessionStorage.setItem("authresult", JSON.stringify({ token: "token", requiresPin: false, requiresPass2: false }));
        window.sessionStorage.setItem("pwdman-state", "old-state");
        window.localStorage.setItem("pwdman-lltoken", "long-token");
        respond = response;
        const client = new AuthenticationClient();
        assert.equal(await client.secureAccountAsync("secret", "en"), "uncertain");
        assertCleared(client);
    }
});

test("a token stored by another tab during the request is preserved", async () => {
    let release;
    respond = () => new Promise(resolve => { release = resolve; });
    const client = new AuthenticationClient();
    const pending = client.secureAccountAsync("secret", "en");
    window.localStorage.setItem("pwdman-lltoken", "new-long-token");
    release(json(true));
    assert.equal(await pending, "secured");
    assert.equal(client.getToken(), null);
    assert.equal(window.localStorage.getItem("pwdman-lltoken"), "new-long-token");
});

test("late success or rejection does not affect a replacement session", async () => {
    for (const result of [json(true), json({ title: "ERROR_INVALID_OLD_PWD" }, 400)]) {
        let release;
        respond = () => new Promise(resolve => { release = resolve; });
        const client = new AuthenticationClient();
        const pending = client.secureAccountAsync("secret", "en");
        client.authResult = { token: "new-token", requiresPin: false, requiresPass2: false };
        window.sessionStorage.setItem("authresult", JSON.stringify(client.authResult));
        release(result);
        assert.equal(await pending, "session-changed");
        assert.equal(client.getToken(), "new-token");
        assert.equal(window.localStorage.getItem("pwdman-lltoken"), "long-token");
        window.sessionStorage.setItem("authresult", JSON.stringify({ token: "token", requiresPin: false, requiresPass2: false }));
    }
});

function setupSection(secureAccountAsync) {
    const root = new Element("root");
    const context = { locale, authenticationClient: { secureAccountAsync }, pageType: "ACCOUNT", secureAccountNotice: null, renderAsync: async () => {} };
    SecureAccountSection.render(root, context);
    return { root, context, form: all(root, e => e.tag === "form")[0], password: byId(root, "secure-account-password-id"), confirm: byId(root, "secure-account-confirm-id") };
}
const submit = form => form.listeners.submit({ preventDefault() {} });

test("warnings, confirmation, cancellation and duplicate submission", async () => {
    let release, calls = 0;
    const { root, context, form, password, confirm } = setupSection(() => { calls++; return new Promise(resolve => { release = resolve; }); });
    assert.ok(findText(root, "SECURE_ACCOUNT_WARNING"));
    assert.ok(findText(root, "SECURE_ACCOUNT_UNCHANGED"));
    assert.ok(findText(root, "SECURE_ACCOUNT_ADVICE"));
    assert.equal(password.required, true);
    assert.equal(confirm.required, true);
    password.value = "secret";
    confirm.checked = true;
    all(root, e => e.tag === "details")[0].listeners.toggle();
    assert.equal(password.value, "");
    assert.equal(confirm.checked, false);
    await submit(form);
    assert.equal(calls, 0);
    password.value = "secret";
    confirm.checked = true;
    const pending = submit(form);
    assert.equal(password.value, "");
    assert.equal(confirm.disabled, true);
    await submit(form);
    assert.equal(calls, 1);
    release("secured");
    await pending;
    assert.equal(context.pageType, "LOGIN_USERNAME_PASSWORD");
    assert.equal(context.secureAccountNotice, "secured");
});

test("uncertain and confirmed results appear on sign-in; rejection and changed sessions do not redirect", async () => {
    for (const outcome of ["secured", "uncertain"]) {
        const { context, form, password, confirm } = setupSection(async () => outcome);
        password.value = "secret"; confirm.checked = true;
        await submit(form);
        const loginRoot = new Element("root");
        await new LoginUsernamePasswordPage().renderAsync(loginRoot, context);
        assert.ok(findText(loginRoot, outcome === "secured" ? "SECURE_ACCOUNT_SUCCESS" : "SECURE_ACCOUNT_UNCERTAIN"));
        assert.equal(context.secureAccountNotice, null);
    }
    for (const outcome of ["session-changed", "rejected"]) {
        const { root, context, form, password, confirm } = setupSection(async () => { if (outcome === "rejected") throw new Error("ERROR_INVALID_OLD_PWD"); return outcome; });
        password.value = "secret"; confirm.checked = true;
        await submit(form);
        assert.equal(context.pageType, "ACCOUNT");
        assert.ok(findText(root, outcome === "rejected" ? "ERROR_INVALID_OLD_PWD" : "SECURE_ACCOUNT_SESSION_CHANGED"));
        assert.equal(confirm.disabled, false);
        assert.equal(confirm.checked, false);
    }
});
