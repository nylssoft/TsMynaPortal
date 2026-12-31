import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { createServer as createHttpServer } from "node:http";
import { createServer } from "vite";

let server, AccountSettingsTab, PasskeyManagementPage, SecureAccountPage, PasskeyRegistration;
let root, requests, records;
class Element {
    children = []; listeners = {}; attributes = {}; style = {}; value = ""; checked = false; disabled = false; isConnected = true;
    constructor(tag) { this.tag = tag; }
    appendChild(child) { this.children.push(child); return child; }
    removeChild(child) { this.children.splice(this.children.indexOf(child), 1); }
    get lastChild() { return this.children.at(-1) ?? null; }
    setAttribute(key, value) { this.attributes[key] = value; }
    hasAttribute(key) { return key in this.attributes; }
    classList = {
        contains: name => (this.attributes.class ?? "").split(/\s+/).includes(name),
        add: name => { if (!this.classList.contains(name)) this.attributes.class = `${this.attributes.class ?? ""} ${name}`.trim(); },
        remove: name => { this.attributes.class = (this.attributes.class ?? "").split(/\s+/).filter(item => item !== name).join(" "); }
    };
    addEventListener(type, handler) { this.listeners[type] = handler; }
    click() { this.clicked = true; this.listeners.click?.({ preventDefault() {} }); }
    querySelectorAll(tag) { return all(this, node => node.tag === tag); }
}
const all = (node, predicate) => [...(predicate(node) ? [node] : []), ...node.children.flatMap(child => all(child, predicate))];
const byId = id => all(root, element => element.id === id)[0];
const text = value => all(root, element => element.textContent === value)[0];
const tick = () => new Promise(resolve => setImmediate(resolve));
const event = { preventDefault() {} };

before(async () => {
    server = await createServer({ configFile: false, server: { middlewareMode: true, hmr: { server: createHttpServer() } }, appType: "custom", optimizeDeps: { noDiscovery: true } });
    ({ AccountSettingsTab } = await server.ssrLoadModule("/src/ts/tabs/AccountSettingsTab.ts"));
    ({ PasskeyManagementPage, SecureAccountPage } = await server.ssrLoadModule("/src/ts/pages/AccountSecurityPages.ts"));
    ({ PasskeyRegistration } = await server.ssrLoadModule("/src/ts/utils/PasskeyRegistration.ts"));
});
after(async () => { await server.close(); });
beforeEach(() => {
    root = new Element("root"); requests = []; records = [];
    globalThis.document = { createElement: tag => new Element(tag), getElementById: byId };
    globalThis.window = { fetch: async (url, init) => { requests.push({ url, init }); return new Response(JSON.stringify(records), { status: 200, headers: { "content-type": "application/json" } }); } };
});
function context() {
    return {
        locale: { translate: key => key, translateError: error => error.message, translateWithArgs: (key, args) => `${key}:${args.join(",")}`, getLanguage: () => "en" },
        authenticationClient: { isLoggedIn: () => true, getToken: () => "token", getUserInfoAsync: async () => ({ email: "test@example.com", photo: null, useLongLivedToken: false, requires2FA: false, allowResetPassword: true }) },
        settings: { setLastUsedTabType(tab) { this.selected = tab; }, getAutoLogoutMinutes: () => 10 },
        updateActivity() { this.activityUpdates = (this.activityUpdates ?? 0) + 1; },
        pageType: "SETTINGS", renderAsync: async function () { this.renders = (this.renders ?? 0) + 1; }
    };
}

test("account inactivity timeout saves a supported choice and renews activity", async () => {
    const ctx = context();
    let saved = 10;
    ctx.settings.getAutoLogoutMinutes = () => saved;
    ctx.settings.setAutoLogoutMinutes = minutes => { saved = minutes; };
    await new AccountSettingsTab().renderAsync(ctx, root, new Element("div"));
    const select = byId("auto-logout-minutes-id");
    assert.equal(select.value, "10");
    assert.deepEqual(select.children.map(option => option.value), ["5", "10", "15", "30", "60"]);
    assert.equal(select.attributes["aria-describedby"], "auto-logout-help-id");
    select.value = "30";
    select.listeners.change();
    assert.equal(saved, 30);
    assert.equal(ctx.activityUpdates, 1);
    root = new Element("root");
    await new AccountSettingsTab().renderAsync(ctx, root, new Element("div"));
    assert.equal(byId("auto-logout-minutes-id").value, "30");
});

test("account settings offers separate navigation without rendering the three sections", async () => {
    const ctx = context();
    await new AccountSettingsTab().renderAsync(ctx, root, new Element("div"));
    assert.ok(byId("button-manage-passkeys-id"));
    assert.ok(byId("button-secure-account-id"));
    assert.equal(text("PASSKEY_MANAGEMENT_TITLE"), undefined);
    assert.equal(byId("passkey-password-id"), undefined);
    assert.equal(byId("secure-account-password-id"), undefined);
    assert.equal(requests.length, 0);
    await byId("button-manage-passkeys-id").listeners.click(event);
    assert.equal(ctx.pageType, "PASSKEY_MANAGEMENT");
    await byId("button-secure-account-id").listeners.click(event);
    assert.equal(ctx.pageType, "SECURE_ACCOUNT");
    assert.equal(ctx.renders, 2);
});

test("account photo placeholder opens the file picker without a server image", async () => {
    const ctx = context();
    await new AccountSettingsTab().renderAsync(ctx, root, new Element("div"));
    const button = byId("profile-photo-id");
    assert.equal(button.tag, "button");
    assert.equal(button.attributes.type, "button");
    assert.equal(button.attributes["aria-label"], "INFO_PROFILE_PHOTO");
    assert.equal(button.children[0].attributes.class, "bi bi-person-circle fs-1");
    assert.equal(button.children[0].attributes["aria-hidden"], "true");
    assert.equal(all(button, node => node.tag === "img").length, 0);
    assert.equal(all(root, node => node.attributes["data-bs-target"] === "#confirmationdialog-id_removephoto").length, 0);
    button.click();
    assert.equal(byId("upload-photo-input-id").clicked, true);
});

test("account photo remains visible and can be changed or removed", async () => {
    const ctx = context();
    ctx.authenticationClient.getUserInfoAsync = async () => ({ email: "test@example.com", photo: "/api/pwdman/photo/content?photoId=123", useLongLivedToken: false, requires2FA: false, allowResetPassword: true });
    let removed = false;
    ctx.authenticationClient.removePhotoAsync = async () => { removed = true; };
    await new AccountSettingsTab().renderAsync(ctx, root, new Element("div"));
    const button = byId("profile-photo-id");
    assert.equal(button.children[0].tag, "img");
    assert.equal(button.children[0].src, "/api/pwdman/photo/content?photoId=123");
    button.click();
    assert.equal(byId("upload-photo-input-id").clicked, true);
    assert.equal(all(root, node => node.attributes["data-bs-target"] === "#confirmationdialog-id_removephoto").length, 1);
    await byId("confirmationyesbutton-id_removephoto").listeners.click(event);
    assert.equal(removed, true);
    assert.equal(ctx.renders, 1);
});

test("password and passkey buttons retain their styles and account deletion is on the management page", async () => {
    const ctx = context();
    await new AccountSettingsTab().renderAsync(ctx, root, new Element("div"));
    const password = byId("button-changepwd-id"), passkeys = byId("button-manage-passkeys-id");
    const group = all(root, node => node.children.includes(password))[0];
    assert.ok(group.children.includes(passkeys));
    assert.ok(group.classList.contains("d-grid"));
    assert.equal(password.attributes.class, "btn btn-primary");
    assert.equal(passkeys.attributes.class, "btn btn-outline-primary");
    assert.equal(byId("button-delete-account-id"), undefined);
    assert.equal(byId("switch-allow-deleteaccount-id"), undefined);
    await password.listeners.click(event);
    assert.equal(ctx.pageType, "PASSWORD_EDIT");
    assert.equal(ctx.settings.passwordChanged, false);
});

test("passkey page groups management and expandable registration and returns to account settings", async () => {
    const ctx = context();
    ctx.pageType = "PASSKEY_MANAGEMENT";
    const page = new PasskeyManagementPage();
    assert.equal(page.hideNavBar, true);
    await page.renderAsync(root, ctx);
    const heading = all(root, element => element.tag === "h4")[0];
    assert.equal(heading.attributes.class, "my-2");
    assert.equal(heading.children[0], byId("backbutton-id"));
    assert.equal(byId("backbutton-id").attributes["aria-label"], "ACCOUNT_SETTINGS_BACK");
    assert.equal(byId("backbutton-id").children[0].attributes.class, "bi bi-arrow-left");
    assert.equal(heading.children[1].attributes.class, "ms-4");
    assert.equal(heading.children[1].textContent, "PASSKEY_MANAGE");
    assert.equal(requests.length, 0);
    const management = all(root, element => element.tag === "details" && element.children.some(child => child.textContent === "PASSKEY_MANAGEMENT_TITLE"))[0];
    assert.ok(management);
    assert.equal(management.hasAttribute("open"), false);
    management.setAttribute("open", "");
    management.listeners.toggle();
    await tick();
    assert.ok(text("PASSKEY_EMPTY"));
    const details = all(root, element => element.tag === "details" && element.children.some(child => child.textContent === "PASSKEY_REGISTRATION_TITLE"))[0];
    assert.ok(details);
    assert.equal(details.hasAttribute("open"), false);
    byId("passkey-password-id").value = "secret";
    details.listeners.toggle();
    assert.equal(byId("passkey-password-id").value, "");
    assert.equal(byId("secure-account-password-id"), undefined);
    await byId("backbutton-id").listeners.click(event);
    assert.equal(ctx.pageType, "SETTINGS");
    assert.equal(ctx.settings.selected, "ACCOUNT_SETTINGS");
    assert.equal(ctx.renders, 1);
});

test("registration keeps navigation disabled until completion and refreshes the passkey list", async () => {
    const originalSupported = PasskeyRegistration.isSupported, originalRegister = PasskeyRegistration.registerAsync;
    let release;
    PasskeyRegistration.isSupported = () => true;
    PasskeyRegistration.registerAsync = () => new Promise(resolve => { release = resolve; });
    try {
        const ctx = context(); ctx.pageType = "PASSKEY_MANAGEMENT";
        await new PasskeyManagementPage().renderAsync(root, ctx);
        const management = all(root, element => element.tag === "details" && element.children.some(child => child.textContent === "PASSKEY_MANAGEMENT_TITLE"))[0];
        management.setAttribute("open", "");
        management.listeners.toggle();
        await tick();
        byId("passkey-password-id").value = "secret";
        const form = all(root, element => element.tag === "form")[0];
        const pending = form.listeners.submit(event);
        assert.equal(byId("backbutton-id").disabled, true);
        let prevented = false;
        text("PASSKEY_REGISTRATION_TITLE").listeners.click({ preventDefault() { prevented = true; } });
        assert.equal(prevented, true);
        await form.listeners.submit(event);
        await byId("backbutton-id").listeners.click(event);
        assert.equal(ctx.pageType, "PASSKEY_MANAGEMENT");
        records = [{ id: 21, name: "Laptop", relyingPartyId: "stockfleth.eu", createdUtc: "2026-12-01T10:00:00Z", lastUsedUtc: null, backupEligible: true, backupState: false }];
        release(); await pending;
        assert.equal(byId("backbutton-id").disabled, false);
        assert.ok(text("PASSKEY_REGISTRATION_SUCCESS"));
        assert.ok(text("Laptop"));
    } finally { PasskeyRegistration.isSupported = originalSupported; PasskeyRegistration.registerAsync = originalRegister; }
});

test("category deletion blocks navigation and other account actions until it finishes", async () => {
    const ctx = context(); ctx.pageType = "SECURE_ACCOUNT";
    let release;
    ctx.authenticationClient.deleteDataCategoryAsync = () => new Promise(resolve => { release = resolve; });
    await new SecureAccountPage().renderAsync(root, ctx);
    const fields = root.children.filter(node => node.tag === "fieldset");
    assert.equal(fields.length, 3);
    byId("delete-data-notes-password").value = "secret";
    byId("delete-data-notes-confirm").checked = true;
    const form = all(fields[1], node => node.tag === "form")[0];
    const pending = form.listeners.submit(event);
    assert.equal(byId("backbutton-id").disabled, true);
    assert.equal(fields[0].disabled, true);
    assert.equal(fields[2].disabled, true);
    release("empty"); await pending;
    assert.ok(text("DELETE_DATA_EMPTY"));
    assert.equal(byId("backbutton-id").disabled, false);
    assert.equal(fields[0].disabled, false);
    assert.equal(fields[2].disabled, false);
});

test("secure account page returns to settings and keeps a rejection visible while pending", async () => {
    const ctx = context(); ctx.pageType = "SECURE_ACCOUNT";
    let reject;
    ctx.authenticationClient.secureAccountAsync = () => new Promise((_resolve, fail) => { reject = fail; });
    const page = new SecureAccountPage();
    assert.equal(page.hideNavBar, true);
    await page.renderAsync(root, ctx);
    const heading = all(root, element => element.tag === "h4")[0];
    assert.equal(heading.attributes.class, "my-2");
    assert.equal(heading.children[0], byId("backbutton-id"));
    assert.equal(heading.children[0].children[0].attributes.class, "bi bi-arrow-left");
    assert.equal(heading.children[1].textContent, "ACCOUNT_MANAGEMENT_TITLE");
    const secureTitle = text("SECURE_ACCOUNT_TITLE");
    assert.equal(secureTitle.tag, "h5");
    assert.equal(secureTitle.attributes.class, "h5");
    assert.equal(secureTitle, all(root, element => element.tag === "section")[0].children[0]);
    assert.ok(text("SECURE_ACCOUNT_WARNING"));
    assert.ok(text("DELETE_ACCOUNT_WARNING"));
    assert.equal(byId("passkey-password-id"), undefined);
    byId("secure-account-password-id").value = "secret";
    byId("secure-account-confirm-id").checked = true;
    const form = all(root, element => element.tag === "form")[0];
    const pending = form.listeners.submit(event);
    assert.equal(byId("backbutton-id").disabled, true);
    await byId("backbutton-id").listeners.click(event);
    assert.equal(ctx.pageType, "SECURE_ACCOUNT");
    reject(new Error("ERROR_INVALID_OLD_PWD")); await pending;
    assert.ok(text("ERROR_INVALID_OLD_PWD"));
    assert.equal(byId("backbutton-id").disabled, false);
    await byId("backbutton-id").listeners.click(event);
    assert.equal(ctx.pageType, "SETTINGS");
    assert.equal(ctx.settings.selected, "ACCOUNT_SETTINGS");
});
