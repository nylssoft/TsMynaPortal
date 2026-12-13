import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { transformWithEsbuild } from "vite";

const sources = await Promise.all([
    "utils/HttpResponseError.ts", "utils/FetchHelper.ts", "index.ts"
].map(path => readFile(new URL(`../src/ts/${path}`, import.meta.url), "utf8")));
const stripImports = source => source.replace(/^import .*\r?\n/gm, "").replace(/^export class /gm, "class ");
const { code } = await transformWithEsbuild([
    stripImports(sources[0]),
    stripImports(sources[1]),
    'const App = { getInstance: () => ({ runAsync: () => FetchHelper.fetchAsync("/api/pwdman/user?details=true") }) };',
    stripImports(sources[2])
].join("\n"), "startup.ts", { loader: "ts", target: "esnext" });

async function start(fetch) {
    const redirects = [];
    const errors = [];
    await runInNewContext(`(async () => { ${code} })()`, {
        URL, TypeError,
        Pwa: { registerAsync: async () => {} },
        document: { baseURI: "https://example.test/desktop/" },
        window: { fetch, location: { replace: url => redirects.push(url) } },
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
