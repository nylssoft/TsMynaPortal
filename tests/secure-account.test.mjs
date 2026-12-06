import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createServer as createHttpServer } from "node:http";
import { createServer } from "vite";

let server, AuthenticationClient, SecureAccountSection, LoginUsernamePasswordPage;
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
