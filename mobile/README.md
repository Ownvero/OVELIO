# Ownvero CRM native companions · G12

**PARTIAL · source for internal evaluation.** The iOS SwiftUI and Android Kotlin apps target an independently hosted Ownvero CRM installation. The operating system projects have not been compiled, signed, installed or tested on a simulator or device in the Linux development environment. Distribution, independent security review and store approval are pending.

## Available workflows

Use a trusted, exact HTTPS workspace origin, including any non-default port, and a local Ownvero CRM account. Verify the address with your administrator before entering credentials. Developer preview sign-in and federated sign-in are unsupported.

Both apps use [login](../src/app/api/auth/login/route.ts), [My work](../src/server/crm/my-work.ts), [task completion](../src/server/crm/tasks.ts) and [logout](../src/app/api/auth/logout/route.ts). My work returns the first 25 tasks due through today and eight upcoming tasks for the next seven days. The dashboard shows aggregate totals independently of the list limits. Unread counts require mailbox access. Analysts can read. Administrators and marketers can confirm completion, subject to current server permissions.

The native clients reject redirects, send the exact origin, and retain only the workspace session in memory. They use platform TLS trust, disable shared cookie storage and keep no offline CRM database. Sign out before switching clients. Sign-out clears local credentials on network failure. The server session can survive interruption until revoked or expired. A 401 requires another login. After an interrupted completion, refresh and verify state before retrying.

## Build and inspect

From the repository root run `python3 mobile/check_contract.py` for offline source consistency checks. This checks identifiers, route and field names, selected transport guards and project references. It cannot exercise platform networking, UI or compilation.

On a Mac with Xcode 16 or later and an iOS 17+ simulator, open `mobile/ios/Ownvero-CRM.xcodeproj` or run

```sh
xcodebuild -project mobile/ios/Ownvero-CRM.xcodeproj -target Ownvero-CRM -configuration Debug -sdk iphonesimulator CODE_SIGNING_ALLOWED=NO build
```

For devices, set the signing team and an approved bundle ID in Xcode. No external Swift libraries are required.

For Android, open `mobile/android` in a compatible Android Studio installation or use a local Gradle 9.9.4 installation with JDK 17, Android SDK platform 36 and the matching Android build tools. Minimum device API is 26. From `mobile/android` run

```sh
gradle :app:buildEnvironment :app:dependencies --no-build-cache
gradle :app:assembleDebug :app:lintDebug --no-build-cache
```

The Android Gradle plugin 9.5.3 uses [built-in Kotlin](https://developer.android.com/build/migrate-to-built-in-kotlin). The build classpath pins the Kotlin plugin to 2.4.21 because the older default falls in the affected range of [GHSA-r937-wjx7-w2jp](https://osv.dev/vulnerability/GHSA-r937-wjx7-w2jp). Confirm the selected version in the build environment before enabling shared builds. The Maven POMs for AGP, Kotlin plugin and Kotlin standard library state Apache 2.0. A 14 December 2026 OSV batch query found no listed advisories for those three coordinates at 9.5.3, 2.4.21 and 2.4.21 respectively. Verify the resolved transitive graph, licences and binary contents separately. Use isolated caches. Keep all signing keys and local SDK settings out of Git.

## Device acceptance

- Use synthetic local accounts in two isolated installations behind trusted TLS. Reject HTTP, path suffixes, invalid certificates and redirects. Verify no credentials reach a second origin.
- Compare dashboard values and both task lists to the web console. Include empty data, overdue tasks, multiple currencies, long titles, missing mailboxes and the list limits.
- Check read-only analyst behaviour. Cancel and confirm a marketer completion. Verify the server event and refresh on both devices. Exercise access denial and lost connections.
- Revoke a session and demote an account while signed in. Verify the next refresh requires login, and a later client never sees the previous client's data.
- Exercise VoiceOver, TalkBack, larger text, rotation, foreground refresh, process death and sign-out offline. Record exact source revision, toolchain, device, OS, output checksums and results before acceptance.
