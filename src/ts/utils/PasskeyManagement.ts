import { FetchHelper } from "./FetchHelper";

export type PasskeyInfo = {
    id: number;
    name: string | null;
    relyingPartyId: string | null;
    createdUtc: string;
    lastUsedUtc: string | null;
    backupEligible: boolean;
    backupState: boolean;
};

function isPasskeyInfo(value: unknown): value is PasskeyInfo {
    if (typeof value !== "object" || value === null) return false;
    const item = value as Record<string, unknown>;
    return typeof item.id === "number" && Number.isSafeInteger(item.id) && item.id > 0 &&
        (item.name === null || typeof item.name === "string") &&
        (item.relyingPartyId === null || (typeof item.relyingPartyId === "string" && item.relyingPartyId.length > 0)) &&
        typeof item.createdUtc === "string" && !Number.isNaN(Date.parse(item.createdUtc)) &&
        (item.lastUsedUtc === null || (typeof item.lastUsedUtc === "string" && !Number.isNaN(Date.parse(item.lastUsedUtc)))) &&
        typeof item.backupEligible === "boolean" && typeof item.backupState === "boolean";
}

export class PasskeyManagement {
    static async listAsync(token: string): Promise<PasskeyInfo[]> {
        const response = await FetchHelper.fetchAsync("/api/pwdman/user/passkeys", { headers: { token } });
        const result: unknown = await response.json();
        if (!Array.isArray(result) || !result.every(isPasskeyInfo)) throw new Error("ERROR_PASSKEY_RESPONSE");
        return result;
    }

    static async renameAsync(token: string, id: number, name: string): Promise<void> {
        await this.updateAsync(token, id, "PUT", { name: name.trim() || null });
    }

    static async removeAsync(token: string, id: number, password: string): Promise<void> {
        await this.updateAsync(token, id, "DELETE", { password });
    }

    private static async updateAsync(token: string, id: number, method: "PUT" | "DELETE", body: object): Promise<void> {
        if (!Number.isSafeInteger(id) || id <= 0) throw new Error("ERROR_INVALID_PARAMETERS");
        const response = await FetchHelper.fetchAsync(`/api/pwdman/user/passkeys/${id}`, {
            method, headers: { "Content-Type": "application/json", token }, body: JSON.stringify(body)
        });
        if (await response.json() !== true) throw new Error("ERROR_PASSKEY_RESPONSE");
    }
}
