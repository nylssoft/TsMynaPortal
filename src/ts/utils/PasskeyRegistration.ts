import { FetchHelper } from "./FetchHelper";

type CreationOptionsJSON = Omit<PublicKeyCredentialCreationOptions, "challenge" | "user" | "excludeCredentials"> & {
    challenge: string;
    user: Omit<PublicKeyCredentialUserEntity, "id"> & { id: string };
    excludeCredentials?: (Omit<PublicKeyCredentialDescriptor, "id"> & { id: string })[];
};

type RegistrationOptions = {
    registrationId: string;
    publicKey: CreationOptionsJSON;
};

function decodeBase64Url(value: string): ArrayBuffer {
    const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
    const bytes = Uint8Array.from(atob(base64), character => character.charCodeAt(0));
    return bytes.buffer;
}

function encodeBase64Url(value: ArrayBuffer): string {
    const bytes = new Uint8Array(value);
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export class PasskeyCompletionError extends Error {
    constructor(readonly originalError: unknown) {
        super("ERROR_PASSKEY_COMPLETION_UNCONFIRMED");
    }
}

export class PasskeyRegistration {
    static isSupported(): boolean {
        return window.isSecureContext && typeof window.PublicKeyCredential !== "undefined" &&
            typeof navigator.credentials?.create === "function";
    }

    static async registerAsync(token: string, password: string, name: string, isCurrentSession: () => boolean): Promise<void> {
        if (!this.isSupported()) throw new Error("ERROR_PASSKEY_BROWSER_UNSUPPORTED");
        const headers = { "Content-Type": "application/json", "token": token };
        const optionsResponse = await FetchHelper.fetchAsync("/api/pwdman/user/passkeys/registration/options", {
            method: "POST", headers, body: JSON.stringify({ password })
        });
        const options = await optionsResponse.json() as RegistrationOptions;
        if (!isCurrentSession()) throw new Error("ERROR_PASSKEY_SESSION_CHANGED");
        const json = options.publicKey;
        const publicKey: PublicKeyCredentialCreationOptions = {
            ...json,
            challenge: decodeBase64Url(json.challenge),
            user: { ...json.user, id: decodeBase64Url(json.user.id) },
            excludeCredentials: json.excludeCredentials?.map(credential => ({
                ...credential, id: decodeBase64Url(credential.id)
            }))
        };
        const credential = await navigator.credentials.create({ publicKey });
        if (!(credential instanceof PublicKeyCredential) || !(credential.response instanceof AuthenticatorAttestationResponse)) {
            throw new Error("ERROR_PASSKEY_NO_CREDENTIAL");
        }
        if (!isCurrentSession()) throw new Error("ERROR_PASSKEY_SESSION_CHANGED");
        const response = credential.response;
        const extensionResults = credential.getClientExtensionResults();
        const body = JSON.stringify({
            registrationId: options.registrationId,
            name: name.trim() || null,
            credential: {
                id: credential.id,
                rawId: encodeBase64Url(credential.rawId),
                type: credential.type,
                response: {
                    attestationObject: encodeBase64Url(response.attestationObject),
                    clientDataJSON: encodeBase64Url(response.clientDataJSON),
                    transports: typeof response.getTransports === "function" ? response.getTransports() : []
                },
                clientExtensionResults: extensionResults
            }
        }, (_key, value: unknown) => {
            if (value instanceof ArrayBuffer) return encodeBase64Url(value);
            if (ArrayBuffer.isView(value)) {
                const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
                return encodeBase64Url(Uint8Array.from(bytes).buffer);
            }
            return value;
        });
        try {
            const completion = await FetchHelper.fetchAsync("/api/pwdman/user/passkeys/registration", { method: "POST", headers, body });
            let result: unknown;
            try {
                result = await completion.json();
            } catch (error: unknown) {
                if (!(error instanceof SyntaxError)) throw error;
                throw new Error("ERROR_PASSKEY_RESPONSE");
            }
            if (typeof result !== "object" || result === null || !("id" in result) ||
                typeof result.id !== "number" || !Number.isInteger(result.id) || result.id <= 0) {
                throw new Error("ERROR_PASSKEY_RESPONSE");
            }
        } catch (error: unknown) {
            throw new PasskeyCompletionError(error);
        }
    }
}
