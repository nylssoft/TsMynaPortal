import type { AuthenticationClient } from "../AuthenticationClient";

const returnTargets = new Map([
    ["skat", "/skat/?portal-login=1"],
    ["backgammon", "/backgammon/?portal-login=1"],
    ["chess", "/chess/?portal-login=1"],
]);

export function getAuthenticationReturnTarget(): string | null {
    const values = new URLSearchParams(window.location.search).getAll("return");
    return values.length === 1 ? returnTargets.get(values[0]) ?? null : null;
}

export function returnToApplicationIfRequested(client: AuthenticationClient): boolean {
    const target = getAuthenticationReturnTarget();
    if (!target || !client.isLoggedIn()) return false;
    window.location.replace(target);
    return true;
}
