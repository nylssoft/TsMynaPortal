import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createServer as createHttpServer } from "node:http";
import { createServer } from "vite";

let server, AccountInformationTab, AuthenticationClient, Locale;
let root, requests, fetchAudit, token, locale;
class Element {
    children = []; listeners = {}; attributes = {}; style = {}; isConnected = true; hidden = false; disabled = false;
    constructor(tag) { this.tag = tag; }
    appendChild(child) { this.children.push(child); return child; }
    removeChild(child) { this.children.splice(this.children.indexOf(child), 1); }
    get lastChild() { return this.children.at(-1) ?? null; }
    classList = { toggle() {} };
    setAttribute(key, value) { this.attributes[key] = value; }
    removeAttribute(key) { delete this.attributes[key]; }
    hasAttribute(key) { return key in this.attributes; }
    addEventListener(type, handler) { this.listeners[type] = handler; }
}
const all = (node, predicate) => [...(predicate(node) ? [node] : []), ...node.children.flatMap(child => all(child, predicate))];
const tick = () => new Promise(resolve => setImmediate(resolve));
const record = (date, action = "AUDIT_LOGOUT") => ({ performedUtc: date, action });
const date = n => new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString();

before(async () => {
    server = await createServer({ configFile: false, server: { middlewareMode: true, hmr: { server: createHttpServer() } }, appType: "custom", optimizeDeps: { noDiscovery: true } });
    ({ AccountInformationTab } = await server.ssrLoadModule("/src/ts/tabs/AccountInformationTab.ts"));
    ({ AuthenticationClient } = await server.ssrLoadModule("/src/ts/AuthenticationClient.ts"));
    ({ Locale } = await server.ssrLoadModule("/src/ts/utils/Locale.ts"));
});
after(async () => { await server.close(); });
beforeEach(async () => {
    root = new Element("root"); requests = []; token = "token";
    globalThis.document = { createElement: tag => new Element(tag), documentElement: {} };
    globalThis.window = {
        navigator: { language: "en" },
        sessionStorage: { setItem() {} },
        fetch: async (url, init) => { requests.push({ url, init }); return fetchAudit(url, init); }
    };
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async url => new Response(JSON.stringify(url.startsWith("/api/") ? "/locale" : {}));
    try {
        locale = new Locale({ set() {} });
        await locale.setLanguageAsync("en");
    } finally { globalThis.fetch = originalFetch; }
});

async function setup() {
    const auth = {
        isLoggedIn: () => token !== null, getToken: () => token,
        resetUserInfo() {}, getUserInfoAsync: async () => ({ usedStorage: 0, storageQuota: 100 }),
        getLastLoginDateAsync: async () => null,
        getAuditAsync: AuthenticationClient.prototype.getAuditAsync
    };
    await new AccountInformationTab().renderAsync({ locale, authenticationClient: auth }, root, new Element("div"));
    const disclosure = all(root, node => node.tag === "details")[0];
    const more = all(disclosure, node => node.tag === "button")[0];
    return { disclosure, more };
}
function open(disclosure) { disclosure.setAttribute("open", ""); disclosure.listeners.toggle(); }
function close(disclosure) { disclosure.removeAttribute("open"); disclosure.listeners.toggle(); }
function reply(data, status = 200) { return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } }); }

test("loads translated activity on demand and pages using an encoded timestamp", async () => {
    const records = Array.from({ length: 22 }, (_, i) => record(date(30 - i)));
    records[0] = record(date(30), "AUDIT_LOGIN_PASSKEY_1:2001\\;db8\\;\\;1");
    fetchAudit = async url => {
        const params = new URL(url, "https://example.test").searchParams;
        const before = params.get("before");
        return reply(records.filter(item => !before || item.performedUtc < before).slice(0, Number(params.get("max"))));
    };
    const { disclosure, more } = await setup();
    assert.equal(requests.length, 0);
    open(disclosure); await tick();
    assert.equal(requests[0].init.headers.token, "token");
    assert.ok(all(disclosure, node => node.textContent === "Logged in with a passkey for IP address 2001:db8::1.").length);
    assert.equal(all(disclosure, node => node.tag === "time").length, 20);
    assert.equal(more.hidden, false);
    more.listeners.click(); await tick();
    assert.equal(new URL(requests[1].url, "https://example.test").searchParams.get("before"), records[19].performedUtc);
    assert.match(requests[1].url, /%3A/);
    assert.equal(all(disclosure, node => node.tag === "time").length, 22);
    assert.equal(more.hidden, true);
});

test("translates security and administrator events in both languages", async () => {
    assert.equal(locale.translate("AUDIT_PASSWORD_RESET"), "Password reset; sessions revoked.");
    assert.equal(locale.translate("AUDIT_2FA_DISABLED"), "Two-factor authentication disabled.");
    assert.equal(locale.translate("AUDIT_ADMIN_ROLE_ADDED_1_2:family:42"), "Role family assigned by administrator ID 42.");
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async url => new Response(JSON.stringify(url.startsWith("/api/") ? "/locale" : {}));
    try { await locale.setLanguageAsync("de"); } finally { globalThis.fetch = originalFetch; }
    assert.equal(locale.translate("AUDIT_PASSWORD_RESET"), "Passwort zurückgesetzt; Sitzungen widerrufen.");
    assert.equal(locale.translate("AUDIT_2FA_DISABLED"), "Zwei-Faktor-Authentifizierung deaktiviert.");
    assert.equal(locale.translate("AUDIT_ADMIN_ROLE_ADDED_1_2:family:42"), "Rolle family durch Administrator-ID 42 zugewiesen.");
});

test("keeps all entries sharing the page boundary timestamp", async () => {
    const records = [...Array.from({ length: 19 }, (_, i) => record(date(40 - i))),
        ...Array.from({ length: 4 }, () => record(date(20))), record(date(19))];
    fetchAudit = async url => {
        const params = new URL(url, "https://example.test").searchParams;
        const before = params.get("before");
        return reply(records.filter(item => !before || item.performedUtc < before).slice(0, Number(params.get("max"))));
    };
    const { disclosure, more } = await setup();
    open(disclosure); await tick();
    assert.deepEqual(requests.map(request => Number(new URL(request.url, "https://example.test").searchParams.get("max"))), [21, 42]);
    assert.equal(all(disclosure, node => node.tag === "time").length, 23);
    more.listeners.click(); await tick();
    assert.equal(all(disclosure, node => node.tag === "time").length, 24);
});

test("shows errors and permits retry, then displays an empty state", async () => {
    let attempt = 0;
    fetchAudit = async () => reply(++attempt === 1 ? [{ action: "AUDIT_LOGOUT", performedUtc: "bad" }] : []);
    const { disclosure, more } = await setup();
    open(disclosure); await tick();
    assert.ok(all(disclosure, node => node.textContent === "The account activity response is invalid.").length);
    assert.equal(more.textContent, "Try again");
    more.listeners.click(); await tick();
    assert.ok(all(disclosure, node => node.textContent === "No account activity found.").length);
    assert.equal(more.hidden, true);
});

test("keeps loaded entries and retries a failed older page", async () => {
    let fail = true;
    const records = Array.from({ length: 22 }, (_, i) => record(date(30 - i)));
    fetchAudit = async url => {
        const params = new URL(url, "https://example.test").searchParams;
        const before = params.get("before");
        if (before && fail) { fail = false; return reply({}, 503); }
        return reply(records.filter(item => !before || item.performedUtc < before).slice(0, Number(params.get("max"))));
    };
    const { disclosure, more } = await setup();
    open(disclosure); await tick();
    more.listeners.click(); await tick();
    assert.equal(all(disclosure, node => node.tag === "time").length, 20);
    assert.equal(more.textContent, "Try again");
    more.listeners.click(); await tick();
    assert.equal(all(disclosure, node => node.tag === "time").length, 22);
    assert.equal(more.hidden, true);
});

test("reports the server limit instead of skipping a timestamp group", async () => {
    fetchAudit = async url => {
        const limit = Number(new URL(url, "https://example.test").searchParams.get("max"));
        return reply(Array.from({ length: limit }, () => record(date(1))));
    };
    const { disclosure } = await setup();
    open(disclosure);
    for (let i = 0; i < 10 && !all(disclosure, node => node.textContent === "Too many activities have the same timestamp. Older entries cannot be loaded completely.").length; i++) await tick();
    assert.ok(all(disclosure, node => node.textContent === "Too many activities have the same timestamp. Older entries cannot be loaded completely.").length);
    assert.equal(all(disclosure, node => node.tag === "time").length, 0);
});

test("ignores stale requests after closing or changing sessions", async () => {
    let resolve;
    fetchAudit = () => new Promise(done => { resolve = done; });
    const { disclosure } = await setup();
    open(disclosure); close(disclosure);
    resolve(reply([record(date(1))])); await tick();
    assert.equal(all(disclosure, node => node.tag === "time").length, 0);
    open(disclosure); token = "other-token";
    resolve(reply([record(date(1))])); await tick();
    assert.equal(all(disclosure, node => node.tag === "time").length, 0);
});
