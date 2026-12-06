export function decodeBase64Url(value: string): ArrayBuffer {
    const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
    const bytes = Uint8Array.from(atob(base64), character => character.charCodeAt(0));
    return bytes.buffer;
}

export function encodeBase64Url(value: ArrayBuffer): string {
    const bytes = new Uint8Array(value);
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function webAuthnJsonReplacer(_key: string, value: unknown): unknown {
    if (value instanceof ArrayBuffer) return encodeBase64Url(value);
    if (ArrayBuffer.isView(value)) {
        const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
        return encodeBase64Url(Uint8Array.from(bytes).buffer);
    }
    return value;
}
