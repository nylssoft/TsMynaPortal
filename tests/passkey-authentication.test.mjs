import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createServer as createHttpServer } from "node:http";
import { createServer } from "vite";

let server, PasskeyAuthentication, AuthenticationClient, LoginUsernamePasswordPage, LoginPinPage, LoginPass2Page, DataProtectionPage, Security;
let requests, getCredential, fetchResponse;

class Storage {
    values = new Map();
    getItem(key) { return this.values.get(key) ?? null; }
    setItem(key, value) { this.values.set(key, String(value)); }
    removeItem(key) { this.values.delete(key); }
    clear() { this.values.clear(); }
}
class MockAssertionResponse {
    authenticatorData = Uint8Array.of(1, 2).buffer;
    clientDataJSON = Uint8Array.of(3, 4).buffer;
    signature = Uint8Array.of(251, 255).buffer;
    userHandle = Uint8Array.of(5, 6).buffer;
}
class MockCredential {
    id = "-_8";
    rawId = Uint8Array.of(251, 255).buffer;
    type = "public-key";
    response = new MockAssertionResponse();
    getClientExtensionResults() { return { example: Uint8Array.of(7, 8) }; }
}
const options = { authenticationId: "challenge-id", publicKey: {
    challenge: "-_8", rpId: "localhost", userVerification: "required",
    allowCredentials: [{ type: "public-key", id: "AQI" }]
} };
const authResult = { token: "token", username: "Alice", requiresPass2: false, requiresPin: false, longLivedToken: "long-token" };

before(async () => {
    server = await createServer({ configFile: false, server: { middlewareMode: true, hmr: { server: createHttpServer() } }, appType: "custom", optimizeDeps: { noDiscovery: true } });
    ({ PasskeyAuthentication } = await server.ssrLoadModule("/src/ts/utils/PasskeyAuthentication.ts"));
    ({ AuthenticationClient } = await server.ssrLoadModule("/src/ts/AuthenticationClient.ts"));
    ({ LoginUsernamePasswordPage } = await server.ssrLoadModule("/src/ts/pages/LoginUsernamePasswordPage.ts"));
    ({ LoginPinPage } = await server.ssrLoadModule("/src/ts/pages/LoginPinPage.ts"));
    ({ LoginPass2Page } = await server.ssrLoadModule("/src/ts/pages/LoginPass2Page.ts"));
    ({ DataProtectionPage } = await server.ssrLoadModule("/src/ts/pages/DataProtectionPage.ts"));
    ({ Security } = await server.ssrLoadModule("/src/ts/utils/Security.ts"));
    globalThis.PublicKeyCredential = MockCredential;
    globalThis.AuthenticatorAssertionResponse = MockAssertionResponse;
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { userAgent: "browser", credentials: { get: (...args) => getCredential(...args) } } });
    globalThis.window = { isSecureContext: true, PublicKeyCredential: MockCredential, navigator: globalThis.navigator,
        crypto: { randomUUID: () => "uuid" }, sessionStorage: new Storage(), localStorage: new Storage(),
        location: { search: "", replace() {} },
        fetch: async (url, init) => { requests.push({ url, init }); return fetchResponse(url, init); } };
});
after(async () => { await server.close(); });
beforeEach(() => {
    requests = [];
    window.isSecureContext = true;
    window.sessionStorage.clear();
    window.localStorage.clear();
    window.location.search = "";
    getCredential = async () => new MockCredential();
    fetchResponse = async url => new Response(JSON.stringify(url.endsWith("/options") ? options : authResult), { headers: { "content-type": "application/json" } });
});

test("sign-in converts assertion options and sends the exact credential and bounded client metadata", async () => {
    let creation;
    getCredential = async value => { creation = value.publicKey; return new MockCredential(); };
    const result = await PasskeyAuthentication.authenticateAsync({ uuid: "uuid", name: "x".repeat(130) }, "en", () => true);
    assert.deepEqual(result, authResult);
    assert.deepEqual([...new Uint8Array(creation.challenge)], [251, 255]);
    assert.deepEqual([...new Uint8Array(creation.allowCredentials[0].id)], [1, 2]);
    assert.equal(creation.userVerification, "required");
    assert.equal(requests[0].url, "/api/pwdman/auth/passkey/options");
    assert.equal(requests[0].init.headers["Content-Type"], "application/json");
    assert.equal(requests[0].init.body, undefined);
    assert.equal(requests[1].url, "/api/pwdman/auth/passkey?locale=en");
    assert.deepEqual(JSON.parse(requests[1].init.body), { authenticationId: "challenge-id", clientUUID: "uuid", clientName: "x".repeat(100),
        credential: { id: "-_8", rawId: "-_8", type: "public-key", response: {
            authenticatorData: "AQI", clientDataJSON: "AwQ", signature: "-_8", userHandle: "BQY"
        }, clientExtensionResults: { example: "Bwg" } } });
});

test("client stores full session and honors stay-signed-in choice", async () => {
    window.localStorage.setItem("pwdman-lltoken", "old-token");
    const client = new AuthenticationClient();
    client.setUseLongLivedToken(false);
    await client.loginWithPasskeyAsync("en", () => true);
    assert.equal(client.isLoggedIn(), true);
    assert.equal(client.isRequiresPass2(), false);
    assert.equal(client.getToken(), "token");
    assert.equal(client.getLongLivedToken(), null);
    assert.equal(window.localStorage.getItem("pwdman-lltoken"), null);
    assert.deepEqual(JSON.parse(window.sessionStorage.getItem("pwdman-state")), { token: "token", userName: "Alice", requiresPass2: false });
    assert.deepEqual(JSON.parse(window.sessionStorage.getItem("authresult")), authResult);
    window.sessionStorage.clear();
    const other = new AuthenticationClient();
    other.setUseLongLivedToken(true);
    await other.loginWithPasskeyAsync("en", () => true);
    assert.equal(window.localStorage.getItem("pwdman-lltoken"), "long-token");
});

test("temporary network failure preserves the long-lived token for retry", async () => {
    window.localStorage.setItem("pwdman-lltoken", "long-token");
    const client = new AuthenticationClient();
    fetchResponse = async () => { throw new TypeError("Failed to fetch"); };

    await assert.rejects(client.loginWithLongLivedTokenAsync(), { name: "TypeError" });
    assert.equal(window.localStorage.getItem("pwdman-lltoken"), "long-token");
    assert.equal(client.isLoggedIn(), false);

    fetchResponse = async () => new Response(JSON.stringify(authResult), { headers: { "content-type": "application/json" } });
    await client.loginWithLongLivedTokenAsync();
    assert.equal(client.isLoggedIn(), true);
});

test("cancelled, unsupported, invalid response, and server failures do not store a session", async () => {
    const client = new AuthenticationClient();
    window.isSecureContext = false;
    await assert.rejects(client.loginWithPasskeyAsync("en", () => true), { message: "ERROR_PASSKEY_BROWSER_UNSUPPORTED" });
    assert.equal(requests.length, 0);
    window.isSecureContext = true;
    getCredential = async () => { throw new DOMException("cancelled", "NotAllowedError"); };
    await assert.rejects(client.loginWithPasskeyAsync("en", () => true), { name: "NotAllowedError" });
    assert.equal(requests.length, 1);
    getCredential = async () => new MockCredential();
    fetchResponse = async url => new Response(JSON.stringify(url.endsWith("/options") ? options : { ...authResult, requiresPass2: true }));
    await assert.rejects(client.loginWithPasskeyAsync("en", () => true), { message: "ERROR_PASSKEY_RESPONSE" });
    fetchResponse = async () => new Response(JSON.stringify({ title: "ERROR_PASSKEY_AUTHENTICATION_UNAVAILABLE" }), { status: 503, headers: { "content-type": "application/problem+json" } });
    await assert.rejects(client.loginWithPasskeyAsync("en", () => true), { message: "ERROR_PASSKEY_AUTHENTICATION_UNAVAILABLE" });
    assert.equal(client.isLoggedIn(), false);
    assert.equal(window.sessionStorage.getItem("authresult"), null);
});

test("leaving the login page stops the assertion from being sent or saved", async () => {
    let checks = 0;
    const client = new AuthenticationClient();
    await assert.rejects(client.loginWithPasskeyAsync("en", () => ++checks === 1), { message: "ERROR_PASSKEY_SESSION_CHANGED" });
    assert.equal(requests.length, 1);
    assert.equal(window.sessionStorage.getItem("authresult"), null);
});

test("last-login calculation includes passkey audit events", async () => {
    window.sessionStorage.setItem("authresult", JSON.stringify(authResult));
    fetchResponse = async () => new Response(JSON.stringify([
        { action: "AUDIT_LOGIN_PASSKEY_1:current", performedUtc: "2026-12-05T10:00:00Z" },
        { action: "AUDIT_LOGIN_BASIC_1:previous", performedUtc: "2026-12-04T10:00:00Z" }
    ]));
    const client = new AuthenticationClient();
    assert.equal((await client.getLastLoginDateAsync()).toISOString(), "2026-12-04T10:00:00.000Z");
});

class Element {
    children = []; listeners = {}; attributes = {}; style = {}; classList = { add() {}, remove() {} };
    isConnected = true; disabled = false; checked = false; value = "";
    constructor(tag) { this.tag = tag; }
    appendChild(child) { this.children.push(child); return child; }
    setAttribute(key, value) { this.attributes[key] = value; }
    addEventListener(type, handler) { this.listeners[type] = handler; }
    focus() {}
    get firstChild() { return this.children[0] ?? null; }
    removeChild(child) { this.children.splice(this.children.indexOf(child), 1); }
}
const find = (element, text) => element.textContent === text ? element : element.children.map(child => find(child, text)).find(Boolean);
const findTag = (element, tag) => element.tag === tag ? element : element.children.map(child => findTag(child, tag)).find(Boolean);

test("application username hints prefill an editable field and submit the edited name", async () => {
    globalThis.document = { createElement: tag => new Element(tag) };
    const username = "Alice +&?#%<name>";
    let submitted;
    const context = {
        pageType: "LOGIN_USERNAME_PASSWORD",
        locale: { translate: key => key, translateError: e => e.message, getLanguage: () => "en" },
        authenticationClient: {
            setUseLongLivedToken() {},
            async loginAsync(name) { submitted = name; },
            isRequiresPass2: () => true,
        },
        async renderAsync() {},
    };
    for (const application of ["skat", "backgammon", "chess"]) {
        window.location.search = `?return=${application}&username=${encodeURIComponent(username)}`;
        const root = new Element("root");
        await new LoginUsernamePasswordPage().renderAsync(root, context);
        const input = findTag(root, "input");
        assert.equal(input.value, username);
        assert.equal(input.disabled, false);
        assert.equal(input.attributes.readonly, undefined);
        input.value = "AnotherName";
        await findTag(root, "form").listeners.submit({ preventDefault() {} });
        assert.equal(submitted, "AnotherName");
    }

    for (const search of ["", "?return=skat", "?return=unknown&username=Alice"]) {
        window.location.search = search;
        const root = new Element("root");
        await new LoginUsernamePasswordPage().renderAsync(root, context);
        assert.equal(findTag(root, "input").value, "");
    }
});

test("passkey sign-in routes to key entry without generating or saving a key", async () => {
    globalThis.document = { createElement: tag => new Element(tag) };
    const originalGet = Security.getEncryptionKeyAsync;
    const originalSet = Security.setEncryptionKeyAsync;
    let saved = false;
    Security.getEncryptionKeyAsync = async () => null;
    Security.setEncryptionKeyAsync = async () => { saved = true; };
    try {
        const root = new Element("root");
        let rendered = 0;
        const context = { pageType: "LOGIN_USERNAME_PASSWORD", locale: { translate: key => key, translateError: e => e.message, getLanguage: () => "en" },
            authenticationClient: { setUseLongLivedToken() {}, async loginWithPasskeyAsync() {}, async getUserInfoAsync() { return { id: 1 }; }, isLoggedIn() { return true; } },
            async renderAsync() { rendered++; } };
        await new LoginUsernamePasswordPage().renderAsync(root, context);
        const button = find(root, "PASSKEY_SIGN_IN");
        assert.equal(button.attributes.type, "button");
        await button.listeners.click();
        assert.equal(context.pageType, "DATA_PROTECTION");
        assert.equal(rendered, 1);
        assert.equal(saved, false);
    } finally { Security.getEncryptionKeyAsync = originalGet; Security.setEncryptionKeyAsync = originalSet; }
});

test("password, PIN and TOTP login do not replace a missing key", async () => {
    globalThis.document = { createElement: tag => new Element(tag) };
    const originalGet = Security.getEncryptionKeyAsync;
    const originalSet = Security.setEncryptionKeyAsync;
    let saved = false;
    Security.getEncryptionKeyAsync = async () => null;
    Security.setEncryptionKeyAsync = async () => { saved = true; };
    try {
        for (const [page, eventType] of [[new LoginUsernamePasswordPage(), "submit"], [new LoginPinPage(), "click"], [new LoginPass2Page(), "click"]]) {
            const root = new Element("root");
            const context = { pageType: page.pageType, locale: { translate: key => key, translateError: e => e.message, getLanguage: () => "en" },
                authenticationClient: { setUseLongLivedToken() {}, async loginAsync() {}, async loginWithPinAsync() {}, async loginWithPass2Async() {},
                    getLongLivedToken: () => "long-token", getToken: () => "token", isRequiresPass2: () => false, isLoggedIn: () => true,
                    async getUserInfoAsync() { return { id: 1 }; } }, async renderAsync() {} };
            await page.renderAsync(root, context);
            const target = eventType === "submit" ? findTag(root, "form") : find(root, "BUTTON_LOGIN");
            await target.listeners[eventType]({ preventDefault() {} });
            assert.equal(context.pageType, "DATA_PROTECTION", page.pageType);
            assert.equal(saved, false, page.pageType);
        }
    } finally { Security.getEncryptionKeyAsync = originalGet; Security.setEncryptionKeyAsync = originalSet; }
});

for (const application of ["skat", "backgammon", "chess"]) {
test(`${application} return waits for completed authentication and works with every sign-in method`, async () => {
    globalThis.document = { createElement: tag => new Element(tag) };
    window.location.search = `?return=${application}`;
    const destinations = [];
    window.location.replace = value => destinations.push(value);
    for (const [page, eventType, targetText] of [
        [new LoginUsernamePasswordPage(), "submit"],
        [new LoginUsernamePasswordPage(), "click", "PASSKEY_SIGN_IN"],
        [new LoginPinPage(), "click", "BUTTON_LOGIN"],
        [new LoginPass2Page(), "click", "BUTTON_LOGIN"],
    ]) {
        const root = new Element("root");
        const context = { pageType: page.pageType, locale: { translate: key => key, translateError: e => e.message, getLanguage: () => "en" },
            authenticationClient: { setUseLongLivedToken() {}, async loginAsync() {}, async loginWithPasskeyAsync() {},
                async loginWithPinAsync() {}, async loginWithPass2Async() {}, getLongLivedToken: () => "long-token",
                getToken: () => "token", isRequiresPass2: () => false, isLoggedIn: () => true,
                async getUserInfoAsync() { throw new Error("Should return before loading portal data"); } },
            async renderAsync() { throw new Error("Should return before rendering"); } };
        await page.renderAsync(root, context);
        const target = targetText ? find(root, targetText) : findTag(root, "form");
        await target.listeners[eventType]({ preventDefault() {} });
        assert.equal(destinations.pop(), `/${application}/?portal-login=1`, page.pageType);
    }

    const root = new Element("root");
    const context = { pageType: "LOGIN_USERNAME_PASSWORD", locale: { translate: key => key, translateError: e => e.message, getLanguage: () => "en" },
        authenticationClient: { setUseLongLivedToken() {}, async loginAsync() {}, isRequiresPass2: () => true },
        async renderAsync() {} };
    await new LoginUsernamePasswordPage().renderAsync(root, context);
    await findTag(root, "form").listeners.submit({ preventDefault() {} });
    assert.equal(context.pageType, "LOGIN_PASS2");
    assert.deepEqual(destinations, []);
});
}

test("application return rejects unregistered destinations and incomplete sessions", async () => {
    const { returnToApplicationIfRequested } = await server.ssrLoadModule("/src/ts/utils/AuthenticationReturn.ts");
    const destinations = [];
    window.location.replace = value => destinations.push(value);
    for (const value of ["", "https://example.com", "//example.com", "/chess/", "../chess", "unknown", "__proto__", "constructor"]) {
        window.location.search = `?return=${encodeURIComponent(value)}`;
        assert.equal(returnToApplicationIfRequested({ isLoggedIn: () => true }), false, value);
    }
    window.location.search = "?return=skat&return=chess";
    assert.equal(returnToApplicationIfRequested({ isLoggedIn: () => true }), false);
    for (const application of ["skat", "backgammon", "chess"]) {
        window.location.search = `?return=${application}`;
        assert.equal(returnToApplicationIfRequested({ isLoggedIn: () => false }), false);
    }
    assert.deepEqual(destinations, []);
});

test("new keys are generated only on request and not saved until the user saves", async () => {
    globalThis.document = { createElement: tag => new Element(tag) };
    const originalGet = Security.getEncryptionKeyAsync;
    const originalSet = Security.setEncryptionKeyAsync;
    const originalGenerate = Security.generateEncryptionKey;
    let saved = false;
    Security.getEncryptionKeyAsync = async () => null;
    Security.setEncryptionKeyAsync = async () => { saved = true; };
    Security.generateEncryptionKey = () => "new-key";
    try {
        const root = new Element("root");
        const context = { locale: { translate: key => key, translateError: e => e.message }, authenticationClient: { async getUserInfoAsync() { return { id: 1 }; } } };
        await new DataProtectionPage().renderAsync(root, context);
        assert.ok(find(root, "KEY_GENERATE_WARNING"));
        const input = findTag(root, "input");
        assert.equal(input.value, "");
        find(root, "KEY_GENERATE").listeners.click();
        assert.equal(input.value, "new-key");
        assert.equal(saved, false);
        input.value = "existing-key";
        input.listeners.input();
        const generate = find(root, "KEY_GENERATE");
        assert.equal(generate.disabled, true);
        generate.listeners.click();
        assert.equal(input.value, "existing-key");
    } finally { Security.getEncryptionKeyAsync = originalGet; Security.setEncryptionKeyAsync = originalSet; Security.generateEncryptionKey = originalGenerate; }
});

test("passkey sign-in with a stored key opens the desktop", async () => {
    globalThis.document = { createElement: tag => new Element(tag) };
    const originalGet = Security.getEncryptionKeyAsync;
    Security.getEncryptionKeyAsync = async () => "existing-key";
    try {
        const root = new Element("root");
        const context = { pageType: "LOGIN_USERNAME_PASSWORD", locale: { translate: key => key, translateError: e => e.message, getLanguage: () => "en" },
            authenticationClient: { setUseLongLivedToken() {}, async loginWithPasskeyAsync() {}, async getUserInfoAsync() { return { id:  1 }; }, isLoggedIn() { return true; } }, async renderAsync() {} };
        await new LoginUsernamePasswordPage().renderAsync(root, context);
        await find(root, "PASSKEY_SIGN_IN").listeners.click();
        assert.equal(context.pageType, "DESKTOP");
    } finally { Security.getEncryptionKeyAsync = originalGet; }
});

test("pending PIN and TOTP pages can return to the sign-in chooser", async () => {
    globalThis.document = { createElement: tag => new Element(tag) };
    for (const page of [new LoginPinPage(), new LoginPass2Page()]) {
        const root = new Element("root");
        let loggedOut = false;
        let rendered = false;
        const context = { pageType: page.pageType, locale: { translate: key => key },
            authenticationClient: { async logoutAsync() { loggedOut = true; } }, async renderAsync() { rendered = true; } };
        await page.renderAsync(root, context);
        const login = find(root, "BUTTON_LOGIN");
        const row = findTag(root, "form").children[0];
        const column = row.children.find(child => child.children.includes(login));
        assert.equal(column.attributes.class, "col-12");
        assert.equal(login.attributes.class, "btn btn-primary w-100");
        await find(root, "OTHER_SIGN_IN").listeners.click();
        assert.equal(loggedOut, true);
        assert.equal(rendered, true);
        assert.equal(context.pageType, "LOGIN_USERNAME_PASSWORD");
    }
});
