import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createServer as createHttpServer } from "node:http";
import { createServer } from "vite";

class Storage {
    values = new Map();
    getItem(key) { return this.values.get(key) ?? null; }
    setItem(key, value) { this.values.set(key, String(value)); }
    removeItem(key) { this.values.delete(key); }
    clear() { this.values.clear(); }
}

let server, PageContext, getPortalLanguage, Controls, NoteTab, NoteService, WeatherTab, WeatherService, AboutPage, FetchHelper, HttpResponseError;

before(async () => {
    server = await createServer({ configFile: false, define: { __APP_VERSION__: JSON.stringify("test") }, server: { middlewareMode: true, hmr: { server: createHttpServer() } }, appType: "custom", optimizeDeps: { noDiscovery: true } });
    ({ FetchHelper } = await server.ssrLoadModule("/src/ts/utils/FetchHelper.ts"));
    ({ HttpResponseError } = await server.ssrLoadModule("/src/ts/utils/HttpResponseError.ts"));
    ({ PageContext } = await server.ssrLoadModule("/src/ts/PageContext.ts"));
    ({ getPortalLanguage } = await server.ssrLoadModule("/src/ts/utils/LanguagePreference.ts"));
    ({ Controls } = await server.ssrLoadModule("/src/ts/utils/Controls.ts"));
    ({ NoteTab } = await server.ssrLoadModule("/src/ts/tabs/NoteTab.ts"));
    ({ NoteService } = await server.ssrLoadModule("/src/ts/services/NoteService.ts"));
    ({ WeatherTab } = await server.ssrLoadModule("/src/ts/tabs/WeatherTab.ts"));
    ({ WeatherService } = await server.ssrLoadModule("/src/ts/services/WeatherService.ts"));
    ({ AboutPage } = await server.ssrLoadModule("/src/ts/pages/AboutPage.ts"));
});

after(async () => { await server.close(); });

beforeEach(() => {
    const navigator = { language: "en-US", userAgent: "test" };
    globalThis.window = {
        navigator, crypto: { randomUUID: () => "uuid" },
        localStorage: new Storage(), sessionStorage: new Storage()
    };
    globalThis.document = { documentElement: { setAttribute() {} } };
    globalThis.fetch = async url => new Response(JSON.stringify(
        String(url).startsWith("/api/pwdman/locale/url/") ? "/translations" : {}
    ));
    window.fetch = globalThis.fetch;
});

function contextForUser(getUserId) {
    const context = new PageContext();
    context.authenticationClient.isLoggedIn = () => getUserId() !== null;
    context.authenticationClient.getUserInfoAsync = async () => ({ id: getUserId() });
    return context;
}

for (const language of ["en", "de"]) {
    test(`server error titles remain translated in ${language} with HTTP status preserved`, async () => {
        const context = contextForUser(() => null);
        await context.locale.setLanguageAsync(language);
        for (const status of [400, 401, 429, 502]) {
            window.fetch = async () => new Response(JSON.stringify({ title: "WELCOME_TITLE" }), {
                status, headers: { "content-type": "application/problem+json" }
            });
            await assert.rejects(FetchHelper.fetchAsync("/api/test"), error => {
                assert.ok(error instanceof HttpResponseError);
                assert.equal(error.status, status);
                assert.equal(context.locale.translateError(error), language === "de" ? "Dein persönliches Portal" : "Your personal portal");
                return true;
            });
        }
        assert.equal(context.locale.translateError(new HttpResponseError(502)),
            context.locale.translateWithArgs("ERROR_HTTP_STATUS_1", ["502"]));
        assert.equal(context.locale.translateError(new HttpResponseError(429)),
            context.locale.translate("ERROR_RATE_LIMITED"));
    });
}

test("preferences follow the authenticated user across switches and reloads", async () => {
    let userId = null;
    const context = contextForUser(() => userId);
    window.localStorage.setItem("desktop-tab", "WEATHER");
    window.localStorage.setItem("locale", "de");

    await context.syncPreferencesAsync();
    assert.equal(context.locale.getLanguage(), "en");
    context.desktop.setLastUsedTabType("NOTES");
    await context.locale.setLanguageAsync("de");
    assert.equal(window.localStorage.getItem("desktop-tab"), "WEATHER");
    assert.equal(window.localStorage.getItem("locale"), "de");

    userId = 1;
    await context.syncPreferencesAsync();
    assert.equal(context.locale.getLanguage(), "en");
    assert.equal(context.desktop.getLastUsedTabType(), "BIRTHDAYS");
    await context.locale.setLanguageAsync("de");
    context.desktop.setLastUsedTabType("NOTES");
    context.settings.setDesktopApplications(["NOTES", "WEATHER"]);
    context.settings.setLastUsedTabType("ACCOUNT_SETTINGS");
    context.preferences.set("notes-sort-by", "modified");
    context.preferences.set("notes-sort-order", "descending");
    context.preferences.set("weather-location-id", "123");
    context.note.resetPreferences();

    userId = 2;
    await context.syncPreferencesAsync();
    assert.equal(context.locale.getLanguage(), "en");
    assert.equal(context.desktop.getLastUsedTabType(), "BIRTHDAYS");
    assert.equal(context.settings.getDesktopApplications(), null);
    assert.equal(context.settings.getLastUsedTabType(), "VIEW_SETTINGS");
    assert.equal(context.note.sortBy, "name");
    assert.equal(context.note.sortOrder, "ascending");
    assert.equal(context.preferences.get("weather-location-id"), null);
    context.desktop.setLastUsedTabType("CONTACTS");
    context.settings.setDesktopApplications(["CONTACTS"]);
    context.preferences.set("weather-location-id", "456");
    context.preferences.remove("weather-location-id");
    assert.equal(window.localStorage.getItem("weather-location-id-1"), "123");
    assert.equal(window.localStorage.getItem("weather-location-id-2"), null);

    userId = 1;
    await context.syncPreferencesAsync();
    assert.equal(context.locale.getLanguage(), "de");
    assert.equal(context.desktop.getLastUsedTabType(), "NOTES");
    assert.deepEqual(context.settings.getDesktopApplications(), ["NOTES", "WEATHER"]);
    assert.equal(context.settings.getLastUsedTabType(), "ACCOUNT_SETTINGS");
    assert.equal(context.note.sortBy, "modified");
    assert.equal(context.note.sortOrder, "descending");
    assert.equal(context.preferences.get("weather-location-id"), "123");
    assert.equal(getPortalLanguage(), "de");
    for (const key of ["locale", "desktop-tab", "desktop-applications", "settings-tab", "notes-sort-by", "notes-sort-order", "weather-location-id"]) {
        assert.notEqual(window.localStorage.getItem(`${key}-1`), null, key);
    }

    const reloaded = contextForUser(() => 1);
    await reloaded.syncPreferencesAsync();
    assert.equal(reloaded.locale.getLanguage(), "de");
    assert.equal(reloaded.desktop.getLastUsedTabType(), "NOTES");
    assert.equal(reloaded.note.sortBy, "modified");

    userId = null;
    await context.syncPreferencesAsync();
    assert.equal(context.locale.getLanguage(), "de");
    assert.equal(getPortalLanguage(), "de");
    assert.equal(context.desktop.getLastUsedTabType(), "BIRTHDAYS");
    assert.equal(context.settings.getDesktopApplications(), null);
    assert.equal(context.note.sortBy, "name");
    assert.equal(context.preferences.get("weather-location-id"), null);
});

test("theme follows the signed-in user and remains temporary for guests", async () => {
    let userId = null;
    window.localStorage.setItem("theme", "dark");
    const context = contextForUser(() => userId);
    await context.syncPreferencesAsync();
    assert.equal(context.theme.isLight(), true);
    context.theme.set("dark");
    assert.equal(window.localStorage.getItem("theme"), "dark");
    assert.equal(window.localStorage.getItem("theme-1"), null);
    assert.equal(window.sessionStorage.getItem("portal-display-theme"), "dark");

    userId = 1;
    await context.syncPreferencesAsync();
    assert.equal(context.theme.isLight(), true);
    context.theme.set("dark");
    userId = 2;
    await context.syncPreferencesAsync();
    assert.equal(context.theme.isLight(), true);
    context.theme.set("light");
    assert.equal(window.localStorage.getItem("theme-1"), "dark");
    assert.equal(window.localStorage.getItem("theme-2"), "light");

    userId = 1;
    await context.syncPreferencesAsync();
    assert.equal(context.theme.isLight(), false);
    assert.equal(window.sessionStorage.getItem("portal-display-theme"), "dark");
    const reloaded = contextForUser(() => 1);
    await reloaded.syncPreferencesAsync();
    assert.equal(reloaded.theme.isLight(), false);
    userId = null;
    await context.syncPreferencesAsync();
    assert.equal(context.theme.isLight(), false);
    assert.equal(window.sessionStorage.getItem("portal-display-theme"), "dark");
});

test("guest language and theme survive navigation and reload without affecting accounts", async () => {
    let userId = null;
    const context = contextForUser(() => userId);
    await context.syncPreferencesAsync();
    await context.locale.setLanguageAsync("de");
    context.theme.set("dark");
    assert.equal(window.localStorage.getItem("locale"), null);
    assert.equal(window.localStorage.getItem("theme"), null);

    const returned = contextForUser(() => userId);
    await returned.syncPreferencesAsync();
    assert.equal(returned.locale.getLanguage(), "de");
    assert.equal(returned.theme.isLight(), false);
    assert.equal(getPortalLanguage(), "de");
    assert.equal(window.sessionStorage.getItem("portal-display-theme"), "dark");

    userId = 1;
    const account = contextForUser(() => userId);
    await account.syncPreferencesAsync();
    assert.equal(account.locale.getLanguage(), "en");
    assert.equal(account.theme.isLight(), true);
    await account.locale.setLanguageAsync("en");
    account.theme.set("light");
    userId = null;
    await account.syncPreferencesAsync();
    assert.equal(account.locale.getLanguage(), "de");
    assert.equal(account.theme.isLight(), false);

    window.sessionStorage.clear();
    const newSession = contextForUser(() => null);
    await newSession.syncPreferencesAsync();
    assert.equal(newSession.locale.getLanguage(), "en");
    assert.equal(newSession.theme.isLight(), true);
});

test("manual uses the current tab theme rather than an unscoped theme", async () => {
    const listeners = new Map();
    window.localStorage.setItem("theme", "dark");
    window.sessionStorage.setItem("portal-display-theme", "light");
    window.location = { hash: "" };
    window.addEventListener = (type, handler) => listeners.set(type, handler);
    document.documentElement.dataset = {};
    document.querySelectorAll = () => [];
    await server.ssrLoadModule("/src/ts/manual.ts");
    assert.notEqual(document.documentElement.dataset.bsTheme, "dark");
    listeners.get("storage")({ key: "theme", newValue: "dark", storageArea: window.localStorage });
    assert.notEqual(document.documentElement.dataset.bsTheme, "dark");
    listeners.get("storage")({ key: "portal-display-theme", newValue: "dark", storageArea: window.sessionStorage });
    assert.equal(document.documentElement.dataset.bsTheme, "dark");
});

test("offline page uses the portal language or browser language", async () => {
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: window.navigator });
    const setup = () => {
        const english = { dataset: { language: "en" }, hidden: false };
        const german = { dataset: { language: "de" }, hidden: true };
        document.querySelectorAll = () => [english, german];
        return { english, german };
    };

    window.sessionStorage.setItem("portal-display-locale", "de");
    let { english, german } = setup();
    await server.ssrLoadModule("/src/ts/offline.ts?portal");
    assert.equal(document.documentElement.lang, "de");
    assert.equal(document.title, "Verbindung erforderlich - stockfleth.eu");
    assert.equal(english.hidden, true);
    assert.equal(german.hidden, false);

    window.sessionStorage.setItem("portal-display-locale", "en");
    window.navigator.language = "de-DE";
    ({ english, german } = setup());
    await server.ssrLoadModule("/src/ts/offline.ts?english");
    assert.equal(document.documentElement.lang, "en");
    assert.equal(english.hidden, false);
    assert.equal(german.hidden, true);

    window.sessionStorage.clear();
    ({ english, german } = setup());
    await server.ssrLoadModule("/src/ts/offline.ts?browser");
    assert.equal(document.documentElement.lang, "de");
    assert.equal(english.hidden, true);
    assert.equal(german.hidden, false);

    window.sessionStorage.getItem = () => { throw new Error("storage unavailable"); };
    const originalWarn = console.warn;
    let warning;
    console.warn = (...args) => { warning = args; };
    try {
        ({ english, german } = setup());
        await server.ssrLoadModule("/src/ts/offline.ts?blocked");
        assert.equal(document.documentElement.lang, "de");
        assert.equal(english.hidden, true);
        assert.equal(german.hidden, false);
        assert.match(warning[0], /display preferences/);
    } finally {
        console.warn = originalWarn;
    }
});

test("password backup uses portal display preferences and standalone defaults", async () => {
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: window.navigator });
    const setup = () => {
        const nodes = new Map();
        const title = { dataset: { label: "title" } };
        const element = () => ({ addEventListener() {} });
        document.documentElement = { dataset: {} };
        document.querySelectorAll = () => [title];
        document.querySelector = selector => {
            if (!nodes.has(selector)) nodes.set(selector, element());
            return nodes.get(selector);
        };
        document.addEventListener = () => {};
        window.addEventListener = () => {};
        window.isSecureContext = false;
        return { title, nodes };
    };

    window.sessionStorage.setItem("portal-display-locale", "de");
    window.sessionStorage.setItem("portal-display-theme", "dark");
    let { title, nodes } = setup();
    await server.ssrLoadModule("/src/ts/password-backup.ts?portal");
    assert.equal(document.documentElement.lang, "de");
    assert.equal(document.documentElement.dataset.bsTheme, "dark");
    assert.equal(title.textContent, "Passwortsicherung öffnen");
    assert.equal(nodes.get("#backup-error").hidden, false);

    window.sessionStorage.clear();
    ({ title } = setup());
    await server.ssrLoadModule("/src/ts/password-backup.ts?standalone");
    assert.equal(document.documentElement.lang, "en");
    assert.notEqual(document.documentElement.dataset.bsTheme, "dark");
    assert.equal(title.textContent, "Open password backup");

    ({ title } = setup());
    window.sessionStorage.getItem = () => { throw new Error("storage unavailable"); };
    const originalWarn = console.warn;
    let warning;
    console.warn = (...args) => { warning = args; };
    try {
        await server.ssrLoadModule("/src/ts/password-backup.ts?blocked");
        assert.equal(document.documentElement.lang, "en");
        assert.equal(title.textContent, "Open password backup");
        assert.match(warning[0], /display preferences/);
    } finally {
        console.warn = originalWarn;
    }
});

test("about page inherits the selected theme and follows theme changes", async () => {
    class Element {
        attributes = {};
        children = [];
        style = {};
        classList = { add() {} };
        appendChild(child) { child.parent = this; this.children.push(child); return child; }
        setAttribute(name, value) { this.attributes[name] = value; }
        addEventListener() {}
        theme() { return this.attributes["data-bs-theme"] ?? this.parent?.theme(); }
    }
    const root = new Element();
    document.documentElement = root;
    document.createElement = () => new Element();
    window.fetch = async () => new Response(JSON.stringify({ version: "1.0" }));
    const context = contextForUser(() => null);
    await context.syncPreferencesAsync();
    context.theme.set("dark");
    const parent = new Element();
    root.appendChild(parent);
    await new AboutPage().renderAsync(parent, context);
    const card = parent.children[0];
    assert.equal(card.theme(), "dark");
    context.theme.set("light");
    assert.equal(card.theme(), "light");
});

test("note sort controls save and restore each account's choices", async () => {
    let userId = 1;
    const context = contextForUser(() => userId);
    context.authenticationClient.getToken = () => "token";
    await context.syncPreferencesAsync();
    const buttons = new Map();
    const element = () => ({ setAttribute() {}, addEventListener(type, handler) { this[type] = handler; } });
    const replacements = {
        createHeading: element, createSearch: () => ({}), createSpan: element,
        createDiv: element, createElement: element,
        createButton: (_parent, _type, _text, _className, id) => {
            const button = element();
            buttons.set(id, button);
            return button;
        }
    };
    const originals = Object.fromEntries(Object.keys(replacements).map(key => [key, Controls[key]]));
    const originalGetNotes = NoteService.getNotesAsync;
    Object.assign(Controls, replacements);
    NoteService.getNotesAsync = async () => [{ title: "Note", lastModifiedUtc: "2026-01-01T00:00:00Z" }];
    try {
        const tab = new NoteTab();
        tab.filterNoteItemList = () => {};
        await tab.renderAsync(context, {}, {});
        buttons.get("notes-sort-by-id").click();
        buttons.get("notes-sort-order-id").click();
        assert.equal(window.localStorage.getItem("notes-sort-by-1"), "modified");
        assert.equal(window.localStorage.getItem("notes-sort-order-1"), "descending");
        userId = 2;
        await context.syncPreferencesAsync();
        assert.equal(context.note.sortBy, "name");
        assert.equal(context.note.sortOrder, "ascending");
        userId = 1;
        await context.syncPreferencesAsync();
        assert.equal(context.note.sortBy, "modified");
        assert.equal(context.note.sortOrder, "descending");
    } finally {
        Object.assign(Controls, originals);
        NoteService.getNotesAsync = originalGetNotes;
    }
});

test("weather restores and removes locations only for the current account", async () => {
    let userId = 1;
    const context = contextForUser(() => userId);
    context.authenticationClient.getToken = () => userId === null ? null : `token-${userId}`;
    await context.syncPreferencesAsync();
    window.localStorage.setItem("weather-location-id-1", "123");
    window.localStorage.setItem("weather-location-id-2", "456");
    const element = () => ({ setAttribute() {}, addEventListener() {}, setCustomValidity() {} });
    const replacements = {
        createHeading: element, createDiv: element, createAlert: element,
        createSearch: () => ({ form: element(), input: element(), toggle: element() }),
        removeAllChildren: () => {}, showElem: () => {}
    };
    const originals = Object.fromEntries(Object.keys(replacements).map(key => [key, Controls[key]]));
    const originalGetWeather = WeatherService.getAsync;
    const requestedIds = [];
    Object.assign(Controls, replacements);
    WeatherService.getAsync = async (_token, query) => {
        requestedIds.push(query.locationId);
        return { kind: "weather", weather: { location: { id: query.locationId, name: "City" } } };
    };
    try {
        const tab = new WeatherTab();
        tab.renderWeather = () => {};
        await tab.renderAsync(context, {}, {});
        userId = 2;
        await context.syncPreferencesAsync();
        await tab.renderAsync(context, {}, {});
        assert.deepEqual(requestedIds, [123, 456]);
        window.localStorage.setItem("weather-location-id-2", "invalid");
        await tab.renderAsync(context, {}, {});
        assert.equal(window.localStorage.getItem("weather-location-id-2"), null);
        assert.equal(window.localStorage.getItem("weather-location-id-1"), "123");

        let finishRequest;
        window.localStorage.setItem("weather-location-id-2", "456");
        WeatherService.getAsync = () => new Promise(resolve => { finishRequest = resolve; });
        const pending = tab.renderAsync(context, {}, {});
        userId = 1;
        await context.syncPreferencesAsync();
        finishRequest({ kind: "weather", weather: { location: { id: 456, name: "City" } } });
        await pending;
        assert.equal(window.localStorage.getItem("weather-location-id-1"), "123");
    } finally {
        Object.assign(Controls, originals);
        WeatherService.getAsync = originalGetWeather;
    }
});
