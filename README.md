# TsMynaPortal

TsMynaPortal is the web client for [stockfleth.eu](https://stockfleth.eu/), a private portal for family and friends. It brings everyday tools together: keep personal records, find a date that works for a group, check the weather, and back up your data.

This repository contains the browser application, built with TypeScript, Bootstrap, and Vite. The companion [MynaAPIServer](https://github.com/nylssoft/MynaAPIServer) handles sign-in, storage, and server-side permissions. The standalone password-backup reader can open an exported backup without connecting to that API.

## Getting started

The welcome page is available in English and German. Returning users can **Sign in**; family and friends who do not yet have access can choose **Request an account**. Requests require approval before registration. The **Photos** card shows a carousel linking to the slideshow, digital photo frame, and Bärbel Jentz's website, using the images from the About page. The external website opens in a new tab. The welcome page's **Games** card shows an image carousel for Tetris Arcade, Tetris Classic, Arkanoid, Skat, Backgammon, Chess, and Bomb Runner, using screenshots of the live games. Select an image or game name to open the game in the current tab. Most tools are on the signed-in desktop. An existing session opens the desktop if its data-protection key is available; otherwise it opens Data Protection. A pending PIN or two-factor prompt resumes instead of returning to the welcome page.

The welcome page also features a carousel of restaurants from the About page, in a matching card within the responsive, equal-sized feature-card grid. Select a photo or name to open the restaurant's website in a new tab. Its photos are bundled with the portal, center-cropped and resized to 320 × 200 pixels. The curated list must be reviewed periodically for closures and changed links.

### Sign-in for games and applications

Applications can open `/desktop/?return=<application-id>` in the same tab to
use portal sign-in. Supported IDs are `skat`, `backgammon`, and `chess`, returning
to `/skat/?portal-login=1`, `/backgammon/?portal-login=1`, and
`/chess/?portal-login=1`, respectively. An existing authenticated session returns
immediately; otherwise password, passkey, PIN, and second-factor sign-in all
complete before returning. A portal data-protection key is not needed for this flow.

Callers can optionally append `&username=<URL-encoded-name>` to prefill the
username/password form, for example `/desktop/?return=chess&username=Alice`.
The field remains editable; this hint does not authenticate the user or override
the game's account check. All three games supply the entered name automatically.
As part of the URL, the hint can appear in browser history and server logs.

The portal and application must use the same origin (scheme, host, and port),
because the authenticated session is shared through the current tab's session
storage. Tokens are never placed in the return URL. Each game saves the
requested name before leaving, consumes it on return, and checks the signed-in
account before joining. A different account produces an error without joining.

To support another application, add its ID and fixed same-origin callback path
to [`AuthenticationReturn.ts`](src/ts/utils/AuthenticationReturn.ts), and implement
that application's callback. Unregistered IDs, arbitrary URLs, and duplicate
`return` parameters are not used as redirect destinations. The application is
responsible for restoring its pending action and handling authentication errors.
This is a same-origin integration, not a cross-origin single-sign-on protocol.

During local testing, expose the portal and games through one origin, proxying
each game's path to its Vite server. Opening games directly on separate Vite
ports prevents session sharing.

### User manual and installation

The [online user manual](https://www.stockfleth.eu/desktop/manual.html) provides English and German instructions for installing and using the portal; its source is in [`src/manual.html`](src/manual.html). In the deployed application, open **User manual** from the welcome page or navigation menu. The manual uses the current tab's portal language and theme. It is publicly accessible and does not require the API, but it is not cached for offline use.

On supported browsers, use the browser's install or add-to-home-screen command. On iOS, use Safari's Share menu and **Add to Home Screen**. The installed portal requires an internet connection to sign in and access account data. After an initial online visit and successful service-worker installation, an offline page is shown if the portal cannot be reached. It uses the current tab's portal language when available, otherwise the browser language, and links to the cached password-backup reader, which can open a previously exported ZIP offline. The service worker caches the offline page and reader application files, not account data, API responses, passwords, or documents. Browser storage can be cleared or evicted, so offline access is not guaranteed.

If startup cannot reach the API or receives HTTP 502, 503, or 504, the portal opens the offline page. Choose **Try again** after the API is available; temporary outages do not clear saved authentication tokens.

When an app update is ready, save your work before choosing **Reload**. You can postpone the update. Browser and installed-app sessions may be separate, so you might need to sign in again.

## What you can do

| Tool | What it is for |
| --- | --- |
| **Notes and diary** | Keep notes for things you want to remember and write dated diary entries. |
| **Contacts and birthdays** | Keep contact details together and see upcoming birthdays recorded in your contacts. |
| **Passwords** | Store website logins and make a separately encrypted backup that you can read without signing in. |
| **Documents** | Organize files in folders, preview supported images, PDFs, and text files in the browser, or download them. Rename, move, and delete selected items. |
| **Appointments** | Propose dates and share a voting link so participants can indicate when they are available. |
| **Weather** | Search for a city to see current conditions, an hourly forecast for the next 24 hours, or a seven-day forecast. |

Use **Settings > View settings** to choose a language, a light or dark theme, and which desktop apps are visible. **Account information** shows the previous sign-in and storage usage against the account quota. **Account settings** includes profile and sign-in options such as staying signed in, PIN, and two-factor authentication.

Language, theme, visible apps, selected desktop and settings tabs, notes sorting, and weather location are saved in this browser separately for each signed-in account. When signed out, language and theme are kept for the current browser tab's session, including navigation back from the manual or password-backup reader. Old browser-wide settings are not imported, because their owner cannot be determined.

Signing out clears the portal's user-specific in-memory selections and revokes temporary account-export downloads. The documents tab starts at its root on the next sign-in. Saved per-account preferences and the protected data-protection key remain in this browser.

Under **Account settings**, choose **Automatic logout after inactivity**: 5, 10 (default), 15, 30, or 60 minutes. This preference is saved separately for each account in this browser, not synchronized between devices. Automatic logout applies when PIN is enabled or staying signed in is disabled; a warning appears one minute before expiry. Trusted mouse movement, clicks, typing, mouse-wheel scrolling and touch gestures in the visible portal count as activity; frequent movements are limited to one activity update per second. API requests and page rerenders do not renew activity. Interacting with the portal or dismissing the warning renews activity only before the timeout expires. Expiry clears the current tab's session and reloads the portal, retaining any long-lived sign-in token so PIN-enabled accounts can unlock again. This is a client-side timeout, not server-side session revocation, and it does not change the password-backup reader's two-minute lock.

Under **Account settings > Manage passkeys**, signed-in users can register a passkey by expanding **Register a passkey**, confirming their account password and following their device's instructions. A label is optional. Expand **Your passkeys** to load the list and rename or remove passkeys; removal requires the account password. Close and reopen the list to reload it. Removal prevents future sign-in with that credential but does not remove its authenticator copy, revoke existing sessions or cancel a separate registration already in progress. The last passkey can be removed; password sign-in and any configured second factor remain available.

Under **Account settings > Manage account**, **Secure account** requires your password and confirmation, removes all server-side passkeys and revokes all sessions, including your current session. Pending registrations cannot complete. Your password, TOTP and data-protection key remain unchanged; the locally stored key in this browser is retained, and passkeys remain on authenticators. Change your password and review devices and credentials separately. If the result is unconfirmed, sign in again, check your passkeys and repeat the action if needed; the server may already have completed it. The same page lets you permanently delete your account and its data after entering your account password and confirming the consequences. If deletion is unconfirmed, check the account status before retrying.

You can also permanently delete an entire category of notes, diary entries, documents, stored passwords or contacts on that page, with your account password and confirmation. Documents includes all owned folders and files, including shared files, but not contacts; appointments are not included. If a response is unconfirmed, check the category before trying again. Deleting the last individual password or contact leaves an empty encrypted collection, which may prompt for confirmation on import. Deploy a compatible API and client together because the bulk-delete routes now require a password.

Choose **Sign in with a passkey** on the login page to sign in without entering a username; device verification replaces the separate two-factor prompt for that sign-in. Password sign-in still requires the configured second factor. A supported browser, a secure page (HTTPS or localhost), and a compatible, configured API are required. On a new device, enter your existing data-protection key separately; it is not contained in the passkey. For a new account without protected data, you can explicitly generate a key on the Data Protection page, save it and keep a safe copy. A new key cannot decrypt data protected with an older one.

In **Notes**, use the two header icons to toggle sorting by name or last modified and ascending or descending order. Tooltips describe the current settings and the next action; the browser remembers your choice.

### Documents and sharing

The Documents tab opens in browsing mode. Turn on selection mode to rename, move, delete, or download items. Downloading one file preserves its name; selecting multiple items or a folder creates a ZIP of the selection, including nested and empty folders. ZIP paths use sanitized, ID-prefixed names, as in document exports. Private files are decrypted in the browser, so the ZIP is unencrypted; store it securely. Large selections are assembled in browser memory. The mode lasts until you turn it off or reload the page; the selected items are cleared when the list reloads.

Markdown files are rendered locally in the preview. Switch between **Rendered** and **Source**, or download the original file. For privacy, images in Markdown are not loaded, including relative images; only their alternative text is shown. Absolute HTTP(S) and email links can be opened explicitly; relative links are not followed. Raw HTML is displayed as text, not executed.

Users with the `usermanager` role can set an owned folder to **Private**, **Family**, or **Public**. Family files are available to signed-in users with the `family` role; public files can be downloaded without signing in. Private uploads are encrypted, while new files uploaded directly into shared folders are unencrypted and inherit the folder's visibility. Changing folder visibility does not update existing files or subfolders. Moving items does not change their visibility or encryption, and new subfolders start private. Use **New Markdown** in a folder to create a file on first save; enter a name (the `.md` suffix is added if needed). Existing names are rejected and cancelling creates nothing. Signed-in users can edit their own Markdown files in the browser and switch between editing and a rendered preview of unsaved changes. Private files are decrypted and re-encrypted in the browser; shared files remain unencrypted. The preview uses the same privacy restrictions described above. Editing requires a compatible API server.

### Weather forecasts

Search by city name and select a location if several match. Forecast cards scroll horizontally, and you can switch between hourly and daily views without another request. Times use the city's time zone. Hourly cards show wind speed when available; the daily view covers today and the next six days and includes temperature ranges, maximum precipitation probability, and maximum wind speed. The browser remembers the last successfully selected location and fetches a fresh forecast when you reopen Weather.

Weather requires the authenticated `GET /api/weather` endpoint. Use a compatible API version that supplies the `daily` and hourly `windSpeedKph` fields for those views. The API sends city searches to [Open-Meteo](https://open-meteo.com/), which provides weather data under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## Back up and restore your data

**Settings > Export data** creates a ZIP for one data type at a time. The browser assembles the archive and handles the download; a download link remains available if automatic downloading is blocked. The archive is ready when the export completes, but the browser does not confirm that the file has been saved. Store ZIP files securely: **only the password export is encrypted**. Notes and other account data that are decrypted for export are readable in the resulting archive.

Export and document selection ZIP requests wait 100 ms before each data request to reduce proxy rate-limit errors. Large exports can therefore take longer. Other tabs, users, or requests sharing the same proxy limit can still trigger rate limiting.

| Data type | What's in the ZIP | What happens when you import |
| --- | --- | --- |
| **Notes** | One UTF-8 text file per note under `notes/`. | Adds notes; repeated imports can create duplicates. |
| **Diary** | One UTF-8 `diary/yyyy-MM-dd.txt` file per recorded date. | Skips dates that already have an entry. |
| **Contacts** | Full data in `contacts/contacts.json` plus a spreadsheet-friendly `contacts/contacts.csv`. | Restores from JSON, not CSV; repeated imports can create duplicates. |
| **Passwords** | `passwords/passwords.encrypted.json`, protected by an export passphrase of at least 12 characters. | Adds password items after you enter the export passphrase; repeated imports can create duplicates. |
| **Documents** | The owned folder tree under `documents/`, including empty folders. | Restores files and folders as private, renaming conflicting files instead of overwriting them. |

To restore data, open **Settings > Import data**, select the type, and choose its ZIP. A data-protection key is required. If the selected type already contains data, the portal asks for confirmation before proceeding. Imports are not transactional: if one fails, check what was imported before retrying. Avoid running imports concurrently from multiple sessions. The importer accepts at most 10,000 entries and limits both the ZIP size and total extracted size to 512 MiB (16 MiB for password backups). Large archives may require substantially more browser memory than their ZIP size.

### Read a password backup without importing

Choose **Open password backup** on the welcome page or under **Settings > Export data > Passwords**. You can also open [`password-backup.html`](https://www.stockfleth.eu/desktop/password-backup.html) directly over HTTPS. The reader uses the current tab's portal language and theme when available; otherwise it uses the browser language and light theme. Select the ZIP and enter the passphrase you set when exporting; it is not stored and cannot be recovered.

The reader needs no account. It decrypts the archive locally and keeps unlocked data in memory without uploading or saving it. Search by name, username, or website; passwords and notes are hidden by default and can be revealed or copied individually. **Lock backup** clears the unlocked view; it also locks after two minutes of inactivity or when you leave the page. Copied passwords and notes can remain in your clipboard. The same 16 MiB password-backup limit applies to the reader.

### Use the backup in Myna Password Manager

On Windows, [Myna Password Manager](https://github.com/nylssoft/MynaPasswordManager) can import the encrypted password backup ZIP into an open local repository. Select **File > Import web password backup...**, choose the ZIP without extracting it, and enter the export passphrase. Imported items are added to the repository; save it to keep them. Importing the same backup again creates duplicates. See the password manager's README for installation and repository setup.

<details>
<summary>Password backup format</summary>

The version-1 JSON envelope uses `format: myna-passwords`, `cipher: AES-256-GCM`, `kdf: PBKDF2-SHA256`, and `iterations: 600000`. The `salt` (16 bytes), `iv` (12 bytes), and `ciphertext` fields are hex-encoded. The UTF-8 passphrase is used to derive a 256-bit key. The final 16 bytes of `ciphertext` are the GCM authentication tag; no additional authenticated data is used. Each export generates a fresh salt and IV. The decrypted UTF-8 JSON has the shape `{ version: 1, items: [...] }`, with `Name`, `Login`, `Password`, `Description`, and `Url` fields on each item.

</details>

## Administration

The **Administration** menu is available to signed-in users with the `usermanager` role. **Registration requests** lets administrators approve or reject requests and optionally send email notifications. Approval displays the registration code, which remains available until the applicant registers. If a notification fails, check the request status before retrying; the decision may already have been saved.

**Registered users** lets administrators view account and storage details, adjust quotas and roles, allow or block sign-in, unlock accounts, and delete accounts after confirmation. After verifying the user's identity, an administrator can also reset another user's two-factor authentication. This revokes all of that user's sessions but preserves their password and passkeys; the user should set up two-factor authentication again after signing in. Quota changes save when the edited field is committed. The API enforces administrative permissions and account-protection rules.

## Development and builds

Use Node.js 24. For local development, start [MynaAPIServer](https://github.com/nylssoft/MynaAPIServer) with its HTTP endpoint on `localhost:5000`, then run these commands from this repository:

```shell
npm ci
npm start
```

Open [http://localhost:8080](http://localhost:8080). Vite proxies API, translation, and profile-image requests to the local backend; adjust `vite.config.js` if your backend uses a different address. To test passkeys, configure the API's passkey RP ID as `localhost` and allow the browser origin `http://localhost:8080` (or the actual Vite port).

Run `npm run test:passkeys` for the focused registration, sign-in, management, account-security and navigation tests. These mock WebAuthn and the API; they do not replace testing with a real browser and authenticator. Run `npm run test:admin` for the administrator two-factor reset client tests; these mock the API.

Carousel images are bundled in `src/public/images/restaurants/`, `src/public/images/games/`, and `src/public/images/photos/` and copied into the build. All are 320 × 200 pixels: restaurant and photo images are center-cropped, while game screenshots use transparent padding to preserve the full image and let the carousel background follow the light or dark theme. The welcome carousel and Games page use the same bundled game screenshots with relative URLs, so they also work when the portal is deployed under `/desktop/` without API image requests. The About page still uses its original images under `/images/markdown/`, which Vite proxies to the local API server.

The seven welcome-page game screenshots are captured from live games. The board/card games use computer-game views; the captures exclude public leaderboards. Refresh these bundled previews when the live games change.

Run `node --test tests/authentication-return-startup.test.mjs tests/passkey-authentication.test.mjs`
for application-return startup and sign-in regression tests.

Run `npm run build` to type-check the client and generate static files in `dist`. The build includes `index.html`, `password-backup.html` and `manual.html`, the manifest, icons, offline page, and a generated service worker. Service-worker registration is disabled in the Vite development server; test the production build on HTTPS or localhost. When deploying, serve the contents over HTTPS and configure the site to route the portal's API and related backend requests to MynaAPIServer. The **About** page's image gallery links to the separately deployed TsSlideShow at `/slideshow/`, which restores the user's shuffle setting. Tetris Arcade and Tetris Classic are available at `/tetrisarcade/` and `/tetrisclassic/`; Bomb Runner is available at `/bombrunner`. Serve `service-worker.js` without a long-lived cache (for example `Cache-Control: no-cache`) and deploy the complete build together. The portal CSP must permit the same-origin manifest and worker (`manifest-src 'self'; worker-src 'self'`, or appropriate fallbacks). The worker caches only the offline page and the reader's static files; do not apply a blanket offline fallback or caching rule to API responses or the manual. The **About** page shows the client version and the running API version from `GET /api/version`.

To build on GitHub, open **Actions > Build TsMynaPortal > Run workflow**. The workflow builds on Ubuntu with Node.js 24 and publishes `dist` as the `tsmynaportal-<run number>` artifact.

## License and third-party notices

See [`LICENSE`](LICENSE) for TsMynaPortal's license and [third-party notices](docs/third-party-notices.md) for the principal software libraries, external assets, and data services used by the client.
