import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createServer as createHttpServer } from "node:http";
import { createServer } from "vite";

let server;
let PasskeyRegistration;
let PasskeyCompletionError;
let requests;
let createCredential;
let fetchResponse;

class MockAttestationResponse {
    attestationObject = Uint8Array.of(251, 255).buffer;
    clientDataJSON = Uint8Array.of(1, 2, 3).buffer;
    getTransports() { return ["internal"]; }
}

class MockCredential {
    id = "-_8";
    rawId = Uint8Array.of(251, 255).buffer;
    type = "public-key";
    response = new MockAttestationResponse();
    getClientExtensionResults() { return { credProps: { rk: true } }; }
}

const options = {
    registrationId: "registration-id",
    publicKey: {
        challenge: "-_8",
        rp: { id: "localhost", name: "Myna" },
        user: { id: "AQID", name: "user", displayName: "User" },
        pubKeyCredParams: [{ type: "public-key", alg: -7 }],
        excludeCredentials: [{ type: "public-key", id: "BAU" }],
        authenticatorSelection: { residentKey: "required", userVerification: "required" }
    }
};

before(async () => {
    server = await createServer({ configFile: false, server: { middlewareMode: true, hmr: { server: createHttpServer() } }, appType: "custom", optimizeDeps: { noDiscovery: true } });
    ({ PasskeyRegistration, PasskeyCompletionError } = await server.ssrLoadModule("/src/ts/utils/PasskeyRegistration.ts"));
    globalThis.PublicKeyCredential = MockCredential;
    globalThis.AuthenticatorAttestationResponse = MockAttestationResponse;
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: { credentials: { create: (...args) => createCredential(...args) } } });
    globalThis.window = {
        isSecureContext: true,
        PublicKeyCredential: MockCredential,
        fetch: async (url, init) => {
            requests.push({ url, init });
            return fetchResponse(url, init);
        }
    };
});

after(async () => { await server.close(); });

beforeEach(() => {
    requests = [];
    window.isSecureContext = true;
    createCredential = async () => new MockCredential();
    fetchResponse = async url => new Response(JSON.stringify(url.endsWith("/options") ? options : { id: 1 }), {
        status: 200, headers: { "content-type": "application/json" }
    });
});

test("registration converts WebAuthn data and sends both requests with the same token", async () => {
    let creationOptions;
    createCredential = async ({ publicKey }) => { creationOptions = publicKey; return new MockCredential(); };
    await PasskeyRegistration.registerAsync("session-token", "password", " Laptop ", () => true);
    assert.deepEqual([...new Uint8Array(creationOptions.challenge)], [251, 255]);
    assert.deepEqual([...new Uint8Array(creationOptions.user.id)], [1, 2, 3]);
    assert.deepEqual([...new Uint8Array(creationOptions.excludeCredentials[0].id)], [4, 5]);
    assert.equal(creationOptions.authenticatorSelection.userVerification, "required");
    assert.equal(requests.length, 2);
    assert.equal(requests[0].url, "/api/pwdman/user/passkeys/registration/options");
    assert.equal(requests[1].url, "/api/pwdman/user/passkeys/registration");
    assert.equal(requests[0].init.headers.token, "session-token");
    assert.equal(requests[1].init.headers.token, "session-token");
    assert.deepEqual(JSON.parse(requests[0].init.body), { password: "password" });
    assert.deepEqual(JSON.parse(requests[1].init.body), {
        registrationId: "registration-id", name: "Laptop", credential: {
            id: "-_8", rawId: "-_8", type: "public-key",
            response: { attestationObject: "-_8", clientDataJSON: "AQID", transports: ["internal"] },
            clientExtensionResults: { credProps: { rk: true } }
        }
    });
});

test("an empty optional name is sent as null and missing transports are supported", async () => {
    createCredential = async () => {
        const credential = new MockCredential();
        credential.response.getTransports = undefined;
        return credential;
    };
    await PasskeyRegistration.registerAsync("token", "password", "  ", () => true);
    const result = JSON.parse(requests[1].init.body);
    assert.equal(result.name, null);
    assert.deepEqual(result.credential.response.transports, []);
});

test("unsupported contexts fail before requesting options", async () => {
    window.isSecureContext = false;
    await assert.rejects(PasskeyRegistration.registerAsync("token", "password", "", () => true), { message: "ERROR_PASSKEY_BROWSER_UNSUPPORTED" });
    assert.equal(requests.length, 0);
});

test("browser cancellation and invalid credentials do not complete registration", async () => {
    createCredential = async () => { throw new DOMException("cancelled", "NotAllowedError"); };
    await assert.rejects(PasskeyRegistration.registerAsync("token", "password", "", () => true), { name: "NotAllowedError" });
    assert.equal(requests.length, 1);
    requests = [];
    createCredential = async () => null;
    await assert.rejects(PasskeyRegistration.registerAsync("token", "password", "", () => true), { message: "ERROR_PASSKEY_NO_CREDENTIAL" });
    assert.equal(requests.length, 1);
});

test("a changed session stops registration both before and after the browser ceremony", async () => {
    await assert.rejects(PasskeyRegistration.registerAsync("token", "password", "", () => false), { message: "ERROR_PASSKEY_SESSION_CHANGED" });
    assert.equal(requests.length, 1);
    requests = [];
    let checks = 0;
    await assert.rejects(PasskeyRegistration.registerAsync("token", "password", "", () => ++checks === 1), { message: "ERROR_PASSKEY_SESSION_CHANGED" });
    assert.equal(requests.length, 1);
});

test("server and network errors are surfaced and completion failure is marked unconfirmed", async () => {
    fetchResponse = async () => new Response(JSON.stringify({ title: "ERROR_INVALID_PASSWORD" }), {
        status: 400, headers: { "content-type": "application/problem+json" }
    });
    await assert.rejects(PasskeyRegistration.registerAsync("token", "password", "", () => true), { message: "ERROR_INVALID_PASSWORD" });
    assert.equal(requests.length, 1);
    requests = [];
    fetchResponse = async url => {
        if (url.endsWith("/options")) return new Response(JSON.stringify(options));
        throw new TypeError("network failure");
    };
    await assert.rejects(PasskeyRegistration.registerAsync("token", "password", "", () => true), error => {
        assert.ok(error instanceof PasskeyCompletionError);
        assert.equal(error.originalError.message, "network failure");
        return true;
    });
    assert.equal(requests.length, 2);
});

test("an invalid completion response is not reported as success", async () => {
    fetchResponse = async url => new Response(JSON.stringify(url.endsWith("/options") ? options : {}));
    await assert.rejects(PasskeyRegistration.registerAsync("token", "password", "", () => true), error => {
        assert.ok(error instanceof PasskeyCompletionError);
        assert.equal(error.originalError.message, "ERROR_PASSKEY_RESPONSE");
        return true;
    });
});
