export class UserPreferences {
    private userId: number | null = null;
    private guestValues = new Map<string, string>();

    setUser(userId: number | null): void {
        this.userId = userId;
        this.guestValues.clear();
    }

    get(key: string): string | null {
        if (this.userId !== null) return window.localStorage.getItem(`${key}-${this.userId}`);
        if (key === "locale" || key === "theme") return window.sessionStorage.getItem(`guest-${key}`);
        return this.guestValues.get(key) ?? null;
    }

    set(key: string, value: string): void {
        if (this.userId === null) {
            if (key === "locale" || key === "theme") {
                window.sessionStorage.setItem(`guest-${key}`, value);
            } else {
                this.guestValues.set(key, value);
            }
        } else {
            window.localStorage.setItem(`${key}-${this.userId}`, value);
        }
    }

    remove(key: string): void {
        if (this.userId === null) {
            if (key === "locale" || key === "theme") {
                window.sessionStorage.removeItem(`guest-${key}`);
            } else {
                this.guestValues.delete(key);
            }
        } else {
            window.localStorage.removeItem(`${key}-${this.userId}`);
        }
    }
}
