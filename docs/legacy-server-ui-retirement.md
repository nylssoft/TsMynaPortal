# Retiring the API server's legacy UI

## Status and scope

The portal covers the main account and personal-data workflows, but the API server's legacy pages and JavaScript are not yet ready for wholesale removal. This is a source review, not a complete feature-parity audit or a test of the deployed environment. No removal has been performed.

The intended outcome is to retire legacy browser pages and scripts in stages while preserving required functionality, existing links, and the API and resources used by the portal and other applications. Decide explicitly whether each legacy-only feature must be replaced or can be retired.

## Findings

### Separate applications and shared resources

- The portal links to games rather than implementing them: see [GamesPage.ts](../src/ts/pages/GamesPage.ts) and [WelcomePage.ts](../src/ts/pages/WelcomePage.ts). It also links to the slideshow and photo frame in [AboutPage.ts](../src/ts/pages/AboutPage.ts). Separate TypeScript repositories exist for these applications, but their deployed versions, routes, and feature parity have not been verified.
- The legacy games still use server pages, scripts, and shared helpers. For example, the server's `APIServer/Pages/Backgammon.cshtml` loads `wwwroot/js/backgammon` and the common helpers. Legacy game login can send users to `/pwdman?nexturl=...`; retain or replace that flow for as long as those games are supported.
- The portal loads the API server's locale URL and translations in [Locale.ts](../src/ts/utils/Locale.ts). Separate games also use the locale endpoint and files; other apps use API endpoints and server-hosted images. Audit translations currently exist in both repositories. Do not remove locale files, images, API endpoints, or Markdown content merely because a legacy page is removed.
- The portal writes `pwdman-state` for compatibility with older applications ([AuthenticationClient.ts](../src/ts/AuthenticationClient.ts)). The separate slideshow, photo frame, and games also read this state. Do not remove it without checking all consumers.

### Existing URLs and metadata

- Legacy appointment links use `/makeadate?id=...`. `APIServer/wwwroot/js/makeadate/makeadate.js` redirects those links to `/desktop?vid=...` unless `old` is present; [App.ts](../src/ts/App.ts) handles `vid`, not `id`. Preserve existing links with a tested redirect or compatibility handler. Decide what to do with `?old`.
- `APIServer/Pages/Makeadate.cshtml.cs` provides appointment-specific Open Graph metadata. A redirect or static portal page is not necessarily equivalent for link previews; decide whether this behavior needs a replacement.
- Legacy `/pwdman` supports query-driven registration, password-reset, password-change and `nexturl` flows in `APIServer/wwwroot/js/pwdman/pwdman.js`. The portal has corresponding interactive account screens, but [App.ts](../src/ts/App.ts) does not handle these legacy parameters. Inventory deployed email templates, bookmarks, and application links before choosing redirects; validate any return destination rather than trusting an arbitrary URL.
- Legacy `/view?page=...` links appear in the server's sample content and legacy applications. The portal accepts `?page=...` at its own entry point, but `/view` routing and parameters such as `locale` and `nomenu` need an explicit compatibility decision. The legacy page also generates Open Graph metadata.
- `APIServer/Pages/Index.cshtml.cs` redirects `/` to `/desktop`. Preserve the desired root behavior when changing page routing.

### Known behavior differences

- The legacy diary can display a decrypted monthly summary (`APIServer/wwwroot/js/diary/diary.js`, `renderSummary`); the portal's [DiaryTab.ts](../src/ts/tabs/DiaryTab.ts) provides a calendar and individual entries, but no equivalent summary was found.
- Legacy contacts allow ascending and descending sorting by first name, surname, and birthday (`APIServer/wwwroot/js/contacts/contacts.js`, `renderSortOptions`). The portal's [ContactTab.ts](../src/ts/tabs/ContactTab.ts) sorts by name; the [birthday tab](../src/ts/tabs/BirthdayTab.ts) separately shows upcoming birthdays.
- The legacy Markdown renderer processes `$plain`, `$backbutton`, `$background(...)`, and `$role-begin(...)`/`$role-end` (`APIServer/wwwroot/js/markdown/markdown.js`). The portal's [ViewMarkdownPage.ts](../src/ts/pages/ViewMarkdownPage.ts) inserts the HTML returned by the API without equivalent directive processing. Inspect actual configured content and decide how to replace or retire these behaviors. Client-side role-based display is not an authorization boundary; protect restricted content on the server.
- These examples are not an exhaustive list. Compare remaining account, administration, documents, appointments, and other flows before declaring parity. The legacy appointment view also polls for changes; decide whether its refresh behavior remains necessary.

## Proposed stages

1. **Inventory deployment and usage.** Record the live routes, hosting and reverse-proxy mappings, deployed versions of the separate applications, existing email templates and persistent links, and configured Markdown content. Identify assets and session-state consumers. Agree on support for legacy URLs and any features to retire.
2. **Close selected gaps.** Implement or explicitly accept the diary, contacts, Markdown, appointment-refresh, and other differences discovered during comparison. Keep authorization server-side. Add focused tests for retained behavior.
3. **Introduce compatibility routes.** Map old links to their replacements, preserving relevant parameters and social previews where required. Test registration and reset links, game sign-in and return navigation, public and authenticated Markdown, and old appointment links. Avoid open redirects and exposing secret query parameters in logs or referrers.
4. **Validate replacements together.** On a staging deployment with representative data, verify sign-in including PIN, 2FA and passkeys; registration and recovery; account administration and audit history; notes, diary, contacts, passwords, documents and sharing; appointment creation and anonymous voting; games, slideshow and photo frame. Test the required languages, browser navigation, old links, assets and session compatibility. Compare results with the agreed inventory.
5. **Remove incrementally.** After a successful cutover, remove only pages and scripts whose replacements and redirects are verified. Update `APIServer/scripts/build-assets.mjs`, Razor-page routing, CSP rules, deployment configuration, sample content and documentation as applicable. Keep the API, locale files, shared images, and compatible session state until each consumer has been migrated. Plan rollback before deployment.

## Completion criteria

- Every legacy route and feature has a verified replacement, a compatibility path, or an explicit retirement decision.
- Existing supported links and external applications work in the deployed configuration; required previews and shared assets remain available.
- The API server and portal build successfully, focused automated tests pass, and the staging flows above have been exercised with recorded results.
- No production deployment depends on the removed pages, scripts, or their build inputs.
