import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { transformWithEsbuild } from "vite";

const sources = await Promise.all([
    "utils/HttpResponseError.ts", "utils/FetchHelper.ts", "index.ts", "utils/Locale.ts"
].map(path => readFile(new URL(`../src/ts/${path}`, import.meta.url), "utf8")));
const stripImports = source => source.replace(/^import .*\r?\n/gm, "").replace(/^export class /gm, "class ");
const { code } = await transformWithEsbuild([
    stripImports(sources[0]),
    stripImports(sources[1]),
    stripImports(sources[3]),
    'const App = { getInstance: () => ({ runAsync: () => loadLocale ? new Locale({ set() {} }).setLanguageAsync("de") : FetchHelper.fetchAsync("/api/pwdman/user?details=true") }) };',
    stripImports(sources[2])
].join("\n"), "startup.ts", { loader: "ts", target: "esnext" });

async function start(fetch, loadLocale = false) {
    const redirects = [];
    const errors = [];
    await runInNewContext(`(async () => { ${code} })()`, {
        URL, TypeError, loadLocale,
        getBrowserLanguage: () => "de",
        getContentLanguage: language => language,
        Pwa: { registerAsync: async () => {} },
        document: { baseURI: "https://example.test/desktop/", documentElement: {} },
        window: { fetch, sessionStorage: { setItem() {} }, location: { replace: url => redirects.push(url) } },
        console: { error: (...args) => errors.push(args) }
    });
    return { redirects, errors };
}

for (const status of [502, 503, 504]) {
    for (const format of ["html", "problem"]) {
        test(`startup redirects HTTP ${status} (${format}) to the offline page`, async () => {
            const result = await start(async () => new Response(
                format === "html" ? "Bad gateway" : JSON.stringify({ title: "API unavailable" }),
                { status, headers: { "content-type": format === "html" ? "text/html" : "application/problem+json" } }
            ));
            assert.deepEqual(result.redirects, ["https://example.test/desktop/offline.html"]);
            assert.equal(result.errors.length, 1);
            assert.equal(result.errors[0][1].status, status);
            assert.equal(result.errors[0][1].message, format === "html" ? `HTTP_ERROR_${status}` : "API unavailable");
        });
    }
}

test("startup redirects a network failure and succeeds when the API returns", async () => {
    const offline = await start(async () => { throw new TypeError("Failed to fetch"); });
    assert.deepEqual(offline.redirects, ["https://example.test/desktop/offline.html"]);
    const online = await start(async () => new Response(JSON.stringify({ id: 1 })));
    assert.deepEqual(online.redirects, []);
    assert.deepEqual(online.errors, []);
});

for (const status of [400, 401, 403, 404, 500]) {
    test(`startup does not disguise HTTP ${status} as an offline failure`, async () => {
        await assert.rejects(start(async () => new Response(JSON.stringify({ title: "API error" }), {
            status, headers: { "content-type": "application/problem+json" }
        })), error => error.status === status && error.message === "API error");
    });
}

for (const status of [502, 503, 504]) {
    for (const failingUrl of ["/api/pwdman/locale/url/de", "/translations"]) {
        test(`locale startup redirects HTTP ${status} at ${failingUrl}`, async () => {
            const requests = [];
            const result = await start(async url => {
                requests.push(url);
                return url === failingUrl
                    ? new Response("<html>Bad gateway</html>", { status, headers: { "content-type": "text/html" } })
                    : new Response(JSON.stringify("/translations"));
            }, true);
            assert.deepEqual(result.redirects, ["https://example.test/desktop/offline.html"]);
            assert.equal(result.errors[0][1].status, status);
            assert.deepEqual(requests, failingUrl === "/translations"
                ? ["/api/pwdman/locale/url/de", "/translations"] : ["/api/pwdman/locale/url/de"]);
        });
    }
}

test("locale startup succeeds after the API returns", async () => {
    const result = await start(async url => new Response(JSON.stringify(
        url === "/api/pwdman/locale/url/de" ? "/translations" : { HELLO: "Hallo" }
    )), true);
    assert.deepEqual(result.redirects, []);
    assert.deepEqual(result.errors, []);
});
