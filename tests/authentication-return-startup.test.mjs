import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { transformWithEsbuild } from "vite";

const appSource = await readFile(new URL("../src/ts/App.ts", import.meta.url), "utf8");
const returnSource = await readFile(new URL("../src/ts/utils/AuthenticationReturn.ts", import.meta.url), "utf8");
const stripImportsAndExports = source => source.replace(/^import .*\r?\n/gm, "").replace(/^export /gm, "");
const { code } = await transformWithEsbuild(
    `${stripImportsAndExports(returnSource)}\n${stripImportsAndExports(appSource)}\nApp.getInstance().runAsync();`,
    "startup.ts", { loader: "ts", target: "esnext" }
);
const pageClasses = Object.fromEntries([...appSource.matchAll(/new (\w+Page)\(/g)].map(([, name]) => [name, class {}]));

async function start(search, state) {
    const destinations = [];
    const rendered = [];
    await runInNewContext(code, {
        ...pageClasses, URLSearchParams,
        window: { location: { search, replace: target => destinations.push(target) } },
        PageContext: class {
            authenticationClient = {
                async loginWithLongLivedTokenAsync() {},
                isLoggedIn: () => state === "authenticated",
                isRequiresPin: () => state === "pin",
                isRequiresPass2: () => state === "second-factor",
                async getUserInfoAsync() { throw new Error("Should return before loading portal data"); },
            };
            registerPage() {}
            async renderAsync() { rendered.push(this.pageType); }
        },
    });
    return { destinations, rendered };
}

for (const application of ["skat", "backgammon", "chess"]) {
    test(`${application} startup returns an existing session without requiring a data-protection key`, async () => {
        assert.deepEqual(await start(`?return=${application}`, "authenticated"), {
            destinations: [`/${application}/?portal-login=1`], rendered: [],
        });
    });

    test(`${application} startup routes to the required sign-in step without returning early`, async () => {
        for (const [state, page] of [
            ["signed-out", "LOGIN_USERNAME_PASSWORD"], ["pin", "LOGIN_PIN"], ["second-factor", "LOGIN_PASS2"],
        ]) {
            assert.deepEqual(await start(`?return=${application}`, state), {
                destinations: [], rendered: [page],
            });
        }
    });
}

test("normal and unregistered return requests retain the welcome page", async () => {
    for (const search of ["", "?return=unknown", "?return=https://example.com", "?return=skat&return=chess"]) {
        assert.deepEqual(await start(search, "signed-out"), { destinations: [], rendered: ["WELCOME"] });
    }
});
