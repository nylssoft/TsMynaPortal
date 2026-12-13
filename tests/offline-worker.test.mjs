import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

async function worker() {
    const listeners = new Map();
    const entries = new Map();
    const network = new Map();
    const cache = {
        async addAll(requests) {
            for (const request of requests) entries.set(request.url, `cached:${request.url}`);
        }
    };
    const caches = {
        async open() { return cache; },
        async match(request, options) {
            const url = typeof request === "string" ? request : request.url;
            if (url.includes("/assets/") && !options.ignoreVary) return undefined;
            return entries.get(url);
        }
    };
    const source = (await readFile(new URL("../src/service-worker.js", import.meta.url), "utf8"))
        .replace("__PWA_BUILD_ID__", "test")
        .replace("__READER_ASSETS__", JSON.stringify(["assets/reader.js", "assets/reader.css"]))
        .replace("__OFFLINE_ASSETS__", JSON.stringify(["assets/offline.js", "assets/offline.css"]));
    runInNewContext(source, {
        URL, Request, caches,
        self: { registration: { scope: "https://example.test/portal/" }, addEventListener: (type, fn) => listeners.set(type, fn) },
        fetch: async request => {
            if (network.has(request.url)) return network.get(request.url);
            throw new Error("offline");
        }
    });
    const install = () => {
        let result;
        listeners.get("install")({ waitUntil: promise => { result = promise; } });
        return result;
    };
    const request = (path, mode = "navigate", method = "GET") => {
        let result;
        listeners.get("fetch")({
            request: { url: new URL(path, "https://example.test").href, mode, method },
            respondWith: promise => { result = promise; }
        });
        return result;
    };
    return { entries, network, install, request };
}

test("offline portal and reader use their separately cached files", async () => {
    const w = await worker();
    await w.install();
    const root = "https://example.test/portal/";
    assert.equal(await w.request("/portal/"), `cached:${root}offline.html`);
    assert.equal(await w.request("/portal/index.html"), `cached:${root}offline.html`);
    assert.equal(await w.request("/portal/offline.html"), `cached:${root}offline.html`);
    assert.equal(await w.request("/portal/password-backup.html?from=offline"), `cached:${root}password-backup.html`);
    assert.equal(await w.request("/portal/assets/offline.css", "no-cors"), `cached:${root}assets/offline.css`);
    assert.equal(await w.request("/portal/assets/reader.js", "cors"), `cached:${root}assets/reader.js`);
    assert.equal(await w.request("/portal/assets/reader.css", "cors"), `cached:${root}assets/reader.css`);
    assert.equal(await w.request("/portal/assets/offline.js", "cors"), `cached:${root}assets/offline.js`);
    w.network.set(`${root}password-backup.html`, "online reader");
    assert.equal(await w.request("/portal/password-backup.html"), "online reader");
});

test("worker does not intercept APIs, unrelated pages or other origins", async () => {
    const w = await worker();
    await w.install();
    assert.equal(w.request("/portal/api/passwords", "cors"), undefined);
    assert.equal(w.request("/portal/manual.html"), undefined);
    assert.equal(w.request("/portal/password-backup.html", "navigate", "POST"), undefined);
    assert.equal(w.request("https://other.test/portal/assets/reader.js", "cors"), undefined);
    w.entries.delete("https://example.test/portal/password-backup.html");
    await assert.rejects(w.request("/portal/password-backup.html"), /offline/);
});
