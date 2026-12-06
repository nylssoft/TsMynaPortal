import { AuthResult, ClientInfo } from "../TypeDefinitions";
import { FetchHelper } from "./FetchHelper";
import { decodeBase64Url, encodeBase64Url, webAuthnJsonReplacer } from "./WebAuthn";

type RequestOptionsJSON = Omit<PublicKeyCredentialRequestOptions, "challenge" | "allowCredentials"> & {
    challenge: string;
    allowCredentials?: (Omit<PublicKeyCredentialDescriptor, "id"> & { id: string })[];
};

type AuthenticationOptions = { authenticationId: string; publicKey: RequestOptionsJSON };

export class PasskeyAuthentication {
    static isSupported(): boolean {
        return window.isSecureContext && typeof window.PublicKeyCredential !== "undefined" &&
            typeof navigator.credentials?.get === "function";
    }

    static async authenticateAsync(client: ClientInfo, language: string, isCurrentPage: () => boolean): Promise<AuthResult> {
        if (!this.isSupported()) throw new Error("ERROR_PASSKEY_BROWSER_UNSUPPORTED");
        if (!client.uuid || client.uuid.length > 128) throw new Error("ERROR_INVALID_PARAMETERS");
        const headers = { "Content-Type": "application/json" };
        const optionsResponse = await FetchHelper.fetchAsync("/api/pwdman/auth/passkey/options", { method: "POST", headers });
        const options = await optionsResponse.json() as AuthenticationOptions;
        if (!isCurrentPage()) throw new Error("ERROR_PASSKEY_SESSION_CHANGED");
        const publicKey: PublicKeyCredentialRequestOptions = {
            ...options.publicKey,
            challenge: decodeBase64Url(options.publicKey.challenge),
            allowCredentials: options.publicKey.allowCredentials?.map(item => ({ ...item, id: decodeBase64Url(item.id) }))
        };
        const credential = await navigator.credentials.get({ publicKey });
        if (!(credential instanceof PublicKeyCredential) || !(credential.response instanceof AuthenticatorAssertionResponse)) {
            throw new Error("ERROR_PASSKEY_NO_CREDENTIAL");
        }
        if (!isCurrentPage()) throw new Error("ERROR_PASSKEY_SESSION_CHANGED");
        const response = credential.response;
        const body = JSON.stringify({
            authenticationId: options.authenticationId,
            clientUUID: client.uuid,
            clientName: client.name.slice(0, 100),
            credential: {
                id: credential.id,
                rawId: encodeBase64Url(credential.rawId),
                type: credential.type,
                response: {
                    authenticatorData: encodeBase64Url(response.authenticatorData),
                    clientDataJSON: encodeBase64Url(response.clientDataJSON),
                    signature: encodeBase64Url(response.signature),
                    userHandle: response.userHandle === null ? null : encodeBase64Url(response.userHandle)
                },
                clientExtensionResults: credential.getClientExtensionResults()
            }
        }, webAuthnJsonReplacer);
        const resultResponse = await FetchHelper.fetchAsync(`/api/pwdman/auth/passkey?locale=${encodeURIComponent(language)}`, { method: "POST", headers, body });
        const result: unknown = await resultResponse.json();
        if (typeof result !== "object" || result === null || !("token" in result) ||
            typeof result.token !== "string" || !result.token || !("username" in result) ||
            typeof result.username !== "string" || !("requiresPass2" in result) || result.requiresPass2 !== false ||
            !("requiresPin" in result) || result.requiresPin !== false || !("longLivedToken" in result) ||
            (result.longLivedToken !== null && typeof result.longLivedToken !== "string")) {
            throw new Error("ERROR_PASSKEY_RESPONSE");
        }
        return { token: result.token, username: result.username, requiresPass2: false, requiresPin: false, longLivedToken: result.longLivedToken };
    }
}
