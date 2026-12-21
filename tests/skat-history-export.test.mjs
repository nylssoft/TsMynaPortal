import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createServer as createHttpServer } from "node:http";
import { createServer } from "vite";

let server, GamesPage, root, requests, downloads, revoked, response;
class Element {
    children = []; listeners = {}; attributes = {}; style = {}; disabled = false;
    constructor(tag) { this.tag = tag; }
    appendChild(child) { this.children.push(child); return child; }
    removeChild(child) { this.children.splice(this.children.indexOf(child), 1); }
    get lastChild() { return this.children.at(-1) ?? null; }
    setAttribute(key, value) { this.attributes[key] = value; }
    addEventListener(type, handler) { this.listeners[type] = handler; }
    click() { if (this.tag === "a") downloads.push({ href: this.href, filename: this.download }); return this.listeners.click?.(); }
}
const all = (node, predicate) => [...(predicate(node) ? [node] : []), ...node.children.flatMap(child => all(child, predicate))];
const byId = id => all(root, element => element.id === id)[0];
const text = value => all(root, element => element.textContent === value)[0];
function context(roles = ["skatadmin"]) {
    return {
        locale: { translate: key => key, translateError: error => error.message },
        authenticationClient: {
            loggedIn: true, token: "token", roles,
            isLoggedIn() { return this.loggedIn; }, getToken() { return this.token; },
            resetUserInfo() {}, async getUserInfoAsync() { return { id: 1, roles: this.roles }; }
        }
    };
}
before(async () => {
    server = await createServer({ configFile: false, server: { middlewareMode: true, hmr: { server: createHttpServer() } }, appType: "custom", optimizeDeps: { noDiscovery: true } });
    ({ GamesPage } = await server.ssrLoadModule("/src/ts/pages/GamesPage.ts"));
});
after(async () => { await server.close(); });
beforeEach(() => {
    root = new Element("root"); requests = []; downloads = []; revoked = [];
    response = () => new Response('[{"played":[]}]', { headers: { "content-type": "application/json; charset=utf-8" } });
    globalThis.document = { body: new Element("body"), createElement: tag => new Element(tag) };
    globalThis.window = { fetch: async (url, init) => { requests.push({ url, init }); return response(); }, setTimeout: fn => fn() };
    URL.createObjectURL = blob => { assert.equal(blob.type, "application/json;charset=utf-8"); return "blob:export"; };
    URL.revokeObjectURL = url => revoked.push(url);
});

test("only signed-in Skat administrators see the download", async () => {
    const guest = context(); guest.authenticationClient.loggedIn = false;
    await new GamesPage().renderAsync(root, guest);
    assert.equal(byId("skat-export-id"), undefined);
    root = new Element("root");
    await new GamesPage().renderAsync(root, context(["usermanager"]));
    assert.equal(byId("skat-export-id"), undefined);
    root = new Element("root");
    await new GamesPage().renderAsync(root, context());
    assert.ok(byId("skat-export-id"));
    assert.ok(text("SKAT_EXPORT_WARNING"));
    assert.equal(requests.length, 0);
});

test("download uses the token header and saves JSON without exposing the token in the URL", async () => {
    await new GamesPage().renderAsync(root, context());
    await byId("skat-export-id").listeners.click();
    assert.deepEqual(requests, [{ url: "/api/skat/gamehistories/export", init: { headers: { token: "token" } } }]);
    assert.deepEqual(downloads, [{ href: "blob:export", filename: "skat-game-histories.json" }]);
    assert.deepEqual(revoked, ["blob:export"]);
    assert.ok(text("SKAT_EXPORT_STARTED"));
    assert.equal(byId("skat-export-id").disabled, false);
});

test("API errors and invalid responses are shown without downloading", async () => {
    await new GamesPage().renderAsync(root, context());
    response = () => new Response(JSON.stringify({ title: "ERROR_ACCESS_DENIED" }), { status: 403, headers: { "content-type": "application/json" } });
    await byId("skat-export-id").listeners.click();
    assert.ok(text("ERROR_ACCESS_DENIED"));
    response = () => new Response("<html>login</html>", { headers: { "content-type": "text/html" } });
    await byId("skat-export-id").listeners.click();
    assert.ok(text("ERROR_EXPORT_RESPONSE"));
    response = () => new Response('{"error":"not an array"}', { headers: { "content-type": "application/json" } });
    await byId("skat-export-id").listeners.click();
    assert.ok(text("ERROR_EXPORT_RESPONSE"));
    response = () => new Response("[invalid", { headers: { "content-type": "application/json" } });
    await byId("skat-export-id").listeners.click();
    assert.ok(text("ERROR_EXPORT_RESPONSE"));
    assert.deepEqual(downloads, []);
    assert.equal(byId("skat-export-id").disabled, false);
});

test("session changes and concurrent clicks do not download data", async () => {
    const ctx = context(); let release;
    response = () => new Promise(resolve => { release = resolve; });
    await new GamesPage().renderAsync(root, ctx);
    const button = byId("skat-export-id");
    const pending = button.listeners.click();
    assert.equal(button.disabled, true);
    await button.listeners.click();
    assert.equal(requests.length, 1);
    ctx.authenticationClient.token = "another-token";
    release(new Response("[]", { headers: { "content-type": "application/json" } }));
    await pending;
    assert.ok(text("ERROR_INVALID_TOKEN"));
    assert.deepEqual(downloads, []);
});

test("role lookup failure is visible and leaves game cards available", async () => {
    const ctx = context();
    ctx.authenticationClient.getUserInfoAsync = async () => { throw new Error("lookup failed"); };
    await new GamesPage().renderAsync(root, ctx);
    assert.ok(text("lookup failed"));
    assert.equal(all(root, element => element.tag === "img").length, 6);
    assert.equal(byId("skat-export-id"), undefined);
});
