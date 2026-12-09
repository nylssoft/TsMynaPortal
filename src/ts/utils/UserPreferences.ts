export class UserPreferences {
    private userId: number | null = null;
    private guestValues = new Map<string, string>();

    setUser(userId: number | null): void {
        this.userId = userId;
        this.guestValues.clear();
    }

    get(key: string): string | null {
        return this.userId === null
            ? this.guestValues.get(key) ?? null
            : window.localStorage.getItem(`${key}-${this.userId}`);
    }

    set(key: string, value: string): void {
        if (this.userId === null) {
            this.guestValues.set(key, value);
        } else {
            window.localStorage.setItem(`${key}-${this.userId}`, value);
        }
    }

    remove(key: string): void {
        if (this.userId === null) {
            this.guestValues.delete(key);
        } else {
            window.localStorage.removeItem(`${key}-${this.userId}`);
        }
    }
}
