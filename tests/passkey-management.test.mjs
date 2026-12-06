import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createServer as createHttpServer } from "node:http";
import { createServer } from "vite";

let server, PasskeyManagement, PasskeyManagementSection, PasskeyRegistrationSection, PasskeyRegistration;
let requests, respond;
const item = { id: 21, name: "Laptop", relyingPartyId: "stockfleth.eu", createdUtc: "2026-12-01T10:00:00Z", lastUsedUtc: null, backupEligible: true, backupState: false };
const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

before(async () => {
    server = await createServer({ configFile: false, server: { middlewareMode: true, hmr: { server: createHttpServer() } }, appType: "custom", optimizeDeps: { noDiscovery: true } });
    ({ PasskeyManagement } = await server.ssrLoadModule("/src/ts/utils/PasskeyManagement.ts"));
    ({ PasskeyManagementSection } = await server.ssrLoadModule("/src/ts/tabs/PasskeyManagementSection.ts"));
    ({ PasskeyRegistrationSection } = await server.ssrLoadModule("/src/ts/tabs/PasskeyRegistrationSection.ts"));
    ({ PasskeyRegistration } = await server.ssrLoadModule("/src/ts/utils/PasskeyRegistration.ts"));
    globalThis.window = { fetch: async (url, init) => { requests.push({ url, init }); return respond(url, init); } };
});
after(async () => { await server.close(); });
beforeEach(() => { requests = []; respond = async (_url, init) => json(init.method ? true : [item]); });

test("list, rename and removal use the documented authenticated requests", async () => {
    assert.deepEqual(await PasskeyManagement.listAsync("token"), [item]);
    await PasskeyManagement.renameAsync("token", 21, " New name ");
    await PasskeyManagement.renameAsync("token", 21, " ");
    await PasskeyManagement.removeAsync("token", 21, "secret");
    assert.equal(requests[0].url, "/api/pwdman/user/passkeys");
    assert.equal(requests[0].init.headers.token, "token");
    assert.deepEqual(requests.slice(1).map(request => [request.url, request.init.method, request.init.headers.token, JSON.parse(request.init.body)]), [
        ["/api/pwdman/user/passkeys/21", "PUT", "token", { name: "New name" }],
        ["/api/pwdman/user/passkeys/21", "PUT", "token", { name: null }],
        ["/api/pwdman/user/passkeys/21", "DELETE", "token", { password: "secret" }]
    ]);
});

test("malformed lists and false mutation results are not treated as success", async () => {
    for (const payload of [{}, [{ ...item, id: 0 }], [{ ...item, relyingPartyId: undefined }], [{ ...item, createdUtc: "invalid" }], [{ ...item, lastUsedUtc: undefined }]]) {
        respond = async () => json(payload);
        await assert.rejects(PasskeyManagement.listAsync("token"), { message: "ERROR_PASSKEY_RESPONSE" });
    }
    respond = async () => json([{ ...item, relyingPartyId: null }]);
    assert.deepEqual(await PasskeyManagement.listAsync("token"), [{ ...item, relyingPartyId: null }]);
    respond = async () => json(false);
    await assert.rejects(PasskeyManagement.removeAsync("token", 21, "secret"), { message: "ERROR_PASSKEY_RESPONSE" });
    await assert.rejects(PasskeyManagement.renameAsync("token", 0, "x"), { message: "ERROR_INVALID_PARAMETERS" });
});

test("server problem details are surfaced", async () => {
    respond = async () => json({ title: "ERROR_PASSKEY_NOT_FOUND" }, 404);
    await assert.rejects(PasskeyManagement.removeAsync("token", 21, "secret"), { message: "ERROR_PASSKEY_NOT_FOUND" });
});

class Element {
    children = []; listeners = {}; attributes = {}; style = {}; isConnected = true; disabled = false; value = "";
    constructor(tag) { this.tag = tag; }
    appendChild(child) { this.children.push(child); return child; }
    removeChild(child) { this.children.splice(this.children.indexOf(child), 1); }
    get firstChild() { return this.children[0] ?? null; }
    get lastChild() { return this.children.at(-1) ?? null; }
    setAttribute(key, value) { this.attributes[key] = value; }
    removeAttribute(key) { delete this.attributes[key]; }
    hasAttribute(key) { return key in this.attributes; }
    addEventListener(type, handler) { this.listeners[type] = handler; }
    querySelectorAll(tag) { return all(this, node => node.tag === tag); }
}
const all = (node, predicate) => [...(predicate(node) ? [node] : []), ...node.children.flatMap(child => all(child, predicate))];
const findText = (node, text) => all(node, element => element.textContent === text)[0];
const byId = (node, id) => all(node, element => element.id === id)[0];
const tick = () => new Promise(resolve => setImmediate(resolve));
function context() {
    return { locale: { translate: key => key, translateError: error => error.message, translateWithArgs: (key, args) => `${key}:${args.join(",")}`, getLanguage: () => "en" },
        authenticationClient: { isLoggedIn: () => true, getToken: () => "token" } };
}
function render() {
    globalThis.document = { createElement: tag => new Element(tag) };
    const root = new Element("root");
    const refresh = PasskeyManagementSection.render(root, context());
    const disclosure = all(root, e => e.tag === "details")[0];
    return { root, refresh, disclosure };
}
function open(disclosure) {
    disclosure.setAttribute("open", "");
    disclosure.listeners.toggle();
}
function close(disclosure) {
    disclosure.removeAttribute("open");
    disclosure.listeners.toggle();
}

test("shows list details, empty state and removal warning", async () => {
    const { root, refresh, disclosure } = render();
    assert.equal(requests.length, 0);
    assert.equal(disclosure.hasAttribute("open"), false);
    open(disclosure);
    await tick();
    assert.equal(requests.length, 1);
    assert.equal(findText(root, "PASSKEY_REFRESH"), undefined);
    assert.ok(findText(root, "Laptop"));
    assert.ok(findText(root, "PASSKEY_RELYING_PARTY_1:stockfleth.eu"));
    assert.ok(findText(root, "PASSKEY_LAST_USED_1:PASSKEY_NEVER_USED"));
    assert.ok(findText(root, "PASSKEY_REMOVE_INFO"));
    assert.ok(findText(root, "PASSKEY_REMOVE_CONFIRM"));
    assert.equal(byId(root, "passkey-rename-21").maxLength, 100);
    assert.equal(byId(root, "passkey-remove-password-21").required, true);
    respond = async () => json([]);
    await refresh();
    assert.ok(findText(root, "PASSKEY_EMPTY"));
    assert.equal(findText(root, "Laptop"), undefined);
});

test("rename and password-confirmed removal refresh the list and clear the password", async () => {
    let records = [item];
    respond = async (_url, init) => {
        if (init.method === "PUT") { records = [{ ...item, name: JSON.parse(init.body).name }]; return json(true); }
        if (init.method === "DELETE") { records = []; return json(true); }
        return json(records);
    };
    const { root, disclosure } = render();
    open(disclosure);
    await tick();
    byId(root, "passkey-rename-21").value = "Phone";
    await all(root, e => e.tag === "form")[0].listeners.submit({ preventDefault() {} });
    assert.ok(findText(root, "PASSKEY_RENAMED"));
    assert.ok(findText(root, "Phone"));
    const password = byId(root, "passkey-remove-password-21");
    password.value = "secret";
    await all(root, e => e.tag === "form")[1].listeners.submit({ preventDefault() {} });
    assert.equal(password.value, "");
    assert.ok(findText(root, "PASSKEY_REMOVED"));
    assert.ok(findText(root, "PASSKEY_EMPTY"));
    assert.equal(JSON.parse(requests.find(r => r.init.method === "DELETE").init.body).password, "secret");
});

test("failed removal displays the error and refreshes concurrently deleted credentials", async () => {
    let exists = true;
    respond = async (_url, init) => {
        if (init.method === "DELETE") { exists = false; return json({ title: "ERROR_PASSKEY_NOT_FOUND" }, 404); }
        return json(exists ? [item] : []);
    };
    const { root, disclosure } = render();
    open(disclosure);
    await tick();
    const password = byId(root, "passkey-remove-password-21");
    password.value = "secret";
    await all(root, e => e.tag === "form")[1].listeners.submit({ preventDefault() {} });
    assert.equal(password.value, "");
    assert.ok(findText(root, "ERROR_PASSKEY_NOT_FOUND PASSKEY_UPDATE_CHECK"));
    assert.ok(findText(root, "PASSKEY_EMPTY"));
});

test("a stale list response cannot overwrite a newer refresh", async () => {
    let release;
    respond = () => new Promise(resolve => { release = resolve; });
    const { root, refresh, disclosure } = render();
    open(disclosure);
    respond = async () => json([]);
    await refresh();
    release(json([item]));
    await tick();
    assert.ok(findText(root, "PASSKEY_EMPTY"));
    assert.equal(findText(root, "Laptop"), undefined);
});

test("successful registration refreshes the management list", async () => {
    let records = [];
    respond = async () => json(records);
    const { root, refresh, disclosure } = render();
    open(disclosure);
    await tick();
    assert.ok(findText(root, "PASSKEY_EMPTY"));
    const originalSupported = PasskeyRegistration.isSupported;
    const originalRegister = PasskeyRegistration.registerAsync;
    PasskeyRegistration.isSupported = () => true;
    PasskeyRegistration.registerAsync = async () => { records = [item]; };
    try {
        PasskeyRegistrationSection.render(root, context(), refresh);
        byId(root, "passkey-password-id").value = "secret";
        await all(root, e => e.tag === "form")[0].listeners.submit({ preventDefault() {} });
        assert.ok(findText(root, "PASSKEY_REGISTRATION_SUCCESS"));
        assert.ok(findText(root, "Laptop"));
        assert.equal(byId(root, "passkey-password-id").value, "");
    } finally { PasskeyRegistration.isSupported = originalSupported; PasskeyRegistration.registerAsync = originalRegister; }
});

test("closing and reopening the list retries failures and discards password input", async () => {
    respond = async () => json({ title: "ERROR_INVALID_TOKEN" }, 401);
    const { root, disclosure, refresh } = render();
    open(disclosure);
    await tick();
    assert.ok(findText(root, "ERROR_INVALID_TOKEN PASSKEY_LIST_RETRY"));
    close(disclosure);
    const count = requests.length;
    await refresh();
    assert.equal(requests.length, count);
    respond = async () => json([item]);
    open(disclosure);
    await tick();
    assert.ok(findText(root, "Laptop"));
    assert.equal(findText(root, "ERROR_INVALID_TOKEN PASSKEY_LIST_RETRY"), undefined);
    const password = byId(root, "passkey-remove-password-21");
    password.value = "secret";
    close(disclosure);
    assert.equal(byId(root, "passkey-remove-password-21"), undefined);
    open(disclosure);
    await tick();
    assert.equal(byId(root, "passkey-remove-password-21").value, "");
});

test("a response arriving after closing cannot repopulate the list", async () => {
    let release;
    respond = () => new Promise(resolve => { release = resolve; });
    const { root, disclosure } = render();
    open(disclosure);
    close(disclosure);
    release(json([item]));
    await tick();
    assert.equal(findText(root, "Laptop"), undefined);
});
