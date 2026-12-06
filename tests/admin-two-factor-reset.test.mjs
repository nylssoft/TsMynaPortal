import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createServer as createHttpServer } from "node:http";
import { createServer } from "vite";

let server, UserAdministrationService, ManagedUserDetailPage, requests, respond, root;
class Element {
    children = []; listeners = {}; attributes = {}; style = {}; value = ""; checked = false; disabled = false;
    constructor(tag) { this.tag = tag; }
    appendChild(child) { this.children.push(child); return child; }
    removeChild(child) { this.children.splice(this.children.indexOf(child), 1); }
    get lastChild() { return this.children.at(-1) ?? null; }
    setAttribute(key, value) { this.attributes[key] = value; }
    removeAttribute(key) { delete this.attributes[key]; }
    hasAttribute(key) { return key in this.attributes; }
    addEventListener(type, handler) { this.listeners[type] = handler; }
}
const all = (node, predicate) => [...(predicate(node) ? [node] : []), ...node.children.flatMap(child => all(child, predicate))];
const byId = id => all(root, node => node.id === id)[0];
const text = value => all(root, node => node.textContent === value)[0];
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const user = { id: 2, name: "User", email: "user@example.com", lastLoginUtc: null, registeredUtc: null, roles: [], accountLocked: false, photo: null, storageQuota: 10485760, loginEnabled: true };
const tick = () => new Promise(resolve => setImmediate(resolve));
const locale = { translate: key => key, translateError: error => error.message, translateWithArgs: (key, args) => `${key}:${args.join(",")}`, getLanguage: () => "en" };
function context(adminId = 1) {
    return { locale, managedUserId: 2, authenticationClient: { isLoggedIn: () => true, getToken: () => "admin-token", getUserInfoAsync: async () => ({ id: adminId, roles: ["usermanager"] }), resetUserInfo() {} }, renderAsync: async () => {} };
}
before(async () => {
    server = await createServer({ configFile: false, server: { middlewareMode: true, hmr: { server: createHttpServer() } }, appType: "custom", optimizeDeps: { noDiscovery: true } });
    ({ UserAdministrationService } = await server.ssrLoadModule("/src/ts/services/UserAdministrationService.ts"));
    ({ ManagedUserDetailPage } = await server.ssrLoadModule("/src/ts/pages/ManagedUserDetailPage.ts"));
});
after(async () => { await server.close(); });
beforeEach(() => {
    requests = []; root = new Element("root");
    respond = async url => url === "/api/pwdman/users" ? json([user]) : url.endsWith("/storage") ? json(100) : json(true);
    globalThis.window = { fetch: async (url, init) => { requests.push({ url, init }); return respond(url, init); } };
    globalThis.document = { createElement: tag => new Element(tag) };
});

test("reset API request uses the administrator token and validates results", async () => {
    assert.equal(await UserAdministrationService.resetTwoFactorAsync("admin-token", 2, "de-DE"), true);
    assert.equal(requests[0].url, "/api/pwdman/user/2/reset-2fa?locale=de-DE");
    assert.equal(requests[0].init.method, "POST");
    assert.equal(requests[0].init.headers.token, "admin-token");
    respond = async () => json({});
    await assert.rejects(UserAdministrationService.resetTwoFactorAsync("admin-token", 2, "en"), { message: "ERROR_ADMIN_USER_RESPONSE" });
    respond = async () => json({ title: "ERROR_ACCESS_DENIED" }, 403);
    await assert.rejects(UserAdministrationService.resetTwoFactorAsync("admin-token", 2, "en"), { message: "ERROR_ACCESS_DENIED" });
});

test("confirmation is required, blocks duplicates and displays success", async () => {
    let release;
    await new ManagedUserDetailPage().renderAsync(root, context());
    assert.ok(text("ADMIN_RESET_2FA_WARNING"));
    const confirm = byId("admin-reset-2fa-confirm-id");
    assert.equal(confirm.required, true);
    const form = all(root, node => node.tag === "form")[0];
    const event = { preventDefault() {} };
    await form.listeners.submit(event);
    assert.equal(requests.length, 2);
    respond = () => new Promise(resolve => { release = resolve; });
    confirm.checked = true;
    form.listeners.submit(event);
    assert.equal(requests.length, 3);
    form.listeners.submit(event);
    assert.equal(requests.length, 3);
    release(json(true)); await tick();
    assert.ok(text("ADMIN_RESET_2FA_SUCCESS"));
    assert.equal(confirm.checked, false);
});

test("failed or unconfirmed reset is visible and self-reset is not offered", async () => {
    await new ManagedUserDetailPage().renderAsync(root, context());
    respond = async () => { throw new Error("network"); };
    byId("admin-reset-2fa-confirm-id").checked = true;
    all(root, node => node.tag === "form")[0].listeners.submit({ preventDefault() {} });
    await tick();
    assert.ok(text("network ADMIN_RESET_2FA_UNCERTAIN"));
    respond = async () => json(false);
    byId("admin-reset-2fa-confirm-id").checked = true;
    all(root, node => node.tag === "form")[0].listeners.submit({ preventDefault() {} });
    await tick();
    assert.ok(text("ADMIN_RESET_2FA_NOT_CONFIGURED"));
    assert.equal(text("network ADMIN_RESET_2FA_UNCERTAIN"), undefined);
    root = new Element("root");
    respond = async url => url === "/api/pwdman/users" ? json([user]) : json(100);
    await new ManagedUserDetailPage().renderAsync(root, context(2));
    assert.equal(byId("admin-reset-2fa-confirm-id"), undefined);
});
