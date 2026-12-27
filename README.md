# Local Todo

Mobile todo app built with Expo and React Native.

## Run

Install a standalone Android build on a USB-connected phone:

```sh
make install
make android-release-install
```

This installs the release APK on the phone. It embeds the JavaScript bundle, so
the app does not need Metro, Expo Go, or the computer after installation.

For Expo Go development:

```sh
make install
make start
```

Scan the QR code with Expo Go while your phone and computer are on the same
Wi-Fi network.

Google Drive backup on Android needs a development build, not Expo Go. Without
USB, build a standalone APK in EAS cloud:

```sh
make android-preview-cloud
```

Install the EAS APK link or QR code on the Android phone. This standalone build
also runs without a Metro server.

For a development client with live reload and dev tools:

```sh
make android-dev-cloud
make start-dev
```

When the EAS build finishes, open the install link or QR code on the Android
phone, install the APK, then scan the `make start-dev` QR code from that installed
Local Todo development app. This mode does need the phone and computer on the
same Wi-Fi while you are running it.
If the phone cannot reach the computer on LAN, use `make start-dev-tunnel`
instead of `make start-dev`.

If Expo Go still shows an SDK compatibility error after package changes:

```sh
make start-clear
```

For simulator-only local development:

```sh
make start-local
```

For a physical phone on a different network:

```sh
make start-tunnel
```

The default Metro port is `8083`. Override it with `make start PORT=8090`.

## Google Drive Backup

Google Drive backup is one action in the app: tap **Back up to Google Drive**,
Google login opens if permission is needed, then the backup continues. Android
uses native Google Sign-In authorization; iOS uses the OAuth browser flow. The
production build uploads unlimited `local-todo-backup-slot-NN.json` files to
Drive `appDataFolder`. Development builds use
`local-todo-dev-backup-slot-NN.json` so dev and prod restores do not overwrite
each other.

There is no API key or client secret in the app. Google still requires OAuth
client IDs so the user can grant Drive permission to each build identity. Create
separate OAuth clients in Google Cloud for:

- iOS dev bundle ID: `com.localtodo.app.dev`
- iOS prod bundle ID: `com.localtodo.app`
- Android dev package: `com.localtodo.app.dev`
- Android prod package: `com.localtodo.app`
- Web/desktop, if you run the web target or packaged desktop app

Then copy `.env.example` to `.env` and fill:

```sh
EXPO_PUBLIC_GOOGLE_IOS_DEV_CLIENT_ID=...
EXPO_PUBLIC_GOOGLE_IOS_PROD_CLIENT_ID=...
EXPO_PUBLIC_GOOGLE_ANDROID_DEV_CLIENT_ID=...
EXPO_PUBLIC_GOOGLE_ANDROID_PROD_CLIENT_ID=...
EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=...
```

For the packaged desktop app, create a Web OAuth client and add this authorized
JavaScript origin:

- `http://127.0.0.1:17873`

For the local dev APK installed with `make android-dev`, use this Android OAuth
client setup in Google Cloud:

- Application type: Android
- Package name: `com.localtodo.app.dev`
- SHA-1: `5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25`

For the local production APK installed with `make android-release-install`, use:

- Application type: Android
- Package name: `com.localtodo.app`
- SHA-1: `A7:6E:45:8E:75:D1:67:F6:EA:F9:3E:F8:AB:95:4C:AA:DA:70:43:43`

For the EAS `preview` APK, create another Android OAuth client with the same
package name and this EAS keystore SHA-1:

```text
2E:FF:D2:31:45:94:68:D0:46:A2:65:A1:5F:0F:99:66:98:5A:E0:1E
```

The Google Cloud checklist is:

1. Open Google Cloud Console, select the project used for this app, and enable
   the Google Drive API.
2. Open Google Auth Platform, configure the app/consent screen, and add the
   Drive `appDataFolder` scope:
   `https://www.googleapis.com/auth/drive.appdata`.
3. Open Google Auth Platform > Clients and create the Android OAuth client for
   the APK you are installing, using the package name and matching SHA-1 above.
4. Put the created Android client ID in the matching dev or prod env variable
   and rebuild/reinstall the APK.

If a production APK opens Google, including in Brave, and says **Access blocked:
Local Todo has not completed the Google verification process**, publish the
Google OAuth consent screen. This is not the same as publishing the Android app
to the Google Play Store. Check the Google Cloud project that owns the
production OAuth client ID, then open Google Auth Platform > Audience and set
the publishing status to **In production**. The APK can stay privately
installed; the OAuth app is what becomes available to Google accounts.

Then open Data Access in the same project and make sure the app declares the
Drive `appDataFolder` scope used by this app:
`https://www.googleapis.com/auth/drive.appdata`. The backup code only requests
that app-data scope, so this block usually means the OAuth app is still in
Testing, the scope was not declared on the consent screen, or the APK is using a
client ID from a different Google Cloud project than the one you configured.

OAuth redirects require a development or production build with the app scheme
from `app.json`. Expo Go cannot complete this OAuth redirect reliably because it
does not use this app's custom scheme.

Android Google Sign-In also requires a development or production build because
the native Google module is not included in Expo Go. The Android OAuth client
must use the package name and SHA-1 fingerprint of the certificate that signs
the APK you install. For EAS cloud APKs, use the SHA-1 from the EAS Android
credentials for this project.

## Use

- Type in the top field to search existing items.
- Press return while typing to add a new todo.
- Double tap the todo list to open the menu.
- Tap a checkbox to mark a todo done or active.
- Swipe right on a todo to reveal done/delete actions.
- Swipe left on a todo to open its item settings.
- Open Settings from the filter menu to back up or restore Google Drive data.

## Search

Search uses normalized substring matching over todo titles and notes, with
`AND` term combination.

## App lock

Open Settings and enable **Fingerprint / Face lock**. Enabling or disabling it
requires authentication. Once enabled, the app locks on a fresh launch. After
leaving the app, it asks again after the configurable lock delay (five minutes
by default; zero locks immediately). Use Unlock to retry after cancellation.
The phone uses enrolled system biometrics (including face authentication when
the device exposes it to apps), with the device PIN/passcode as a fallback.
The system chooses the biometric modality; the app cannot independently turn
off fingerprint while retaining face authentication.
The Mac desktop app uses Touch ID; ordinary browser builds cannot enable it.

The preference stays on this device and is excluded from app-data backups.
Rebuild the native app after adding the authentication module; iOS also requires
updating CocoaPods. Run `npm run test:biometric-lock` for the authentication and
lifecycle tests.

## Storage

Todos are stored locally through SQLite. App settings are stored through
AsyncStorage. Google OAuth tokens are stored through SecureStore. Google Drive
backup stores todos and app settings, but not OAuth tokens.

## Routine logs

After unlocking the app, open **Routines** and tap a routine to view its logs,
newest first. Tap the circular **+** beside a routine to write a log immediately,
or use **+** inside its history. The history opens as a full-page view with
blank reach space above the routine and lightly indented log entries. Each saved note includes its date and time.
**Edit routine** opens the existing routine editor. Swipe a log left to reveal
Delete; the app undo history can restore it. Switching a routine bell on or off
sends one immediate test notification, including during routine quiet hours. Logging keeps the routine's
interval and reminder schedule intact. Logs are saved with the routine in SQLite
and included in Google Drive backups and existing Firebase sync.

Run `npm run test:routine-logs` for ordering, migration, persistence, and restore checks.

### Android voice commands

Hold the microphone at the bottom right while speaking and release to process. Recordings shorter than 0.35 seconds and holds that reach 20 seconds are discarded. The same mic can search, open a list, or draft a task.

| Say | Result |
| --- | --- |
| “Search for leaky faucet” | Search tasks for those words. |
| “Bring me House” | Show tasks in House. |
| “Bring me the important ones in House” | Show House tasks marked High priority. |
| “Show tasks tagged errands” | Show tasks that have the Errands tag. |
| “Buy milk, low priority, tag errands” | Draft Buy milk with Low priority and the Errands tag. |
| “Önümüzdeki üç gün neler var?” | Show scheduled tasks for three days starting tomorrow. |
| “Bring me what’s next for next week” | Show scheduled tasks for the next Monday through Sunday. |
| “Bring me this list” | Open the current list when there is one. |
| “Show my lists” | Open the list and preset browser. |
| “Fix toulet leaking musluk list House and Grocerie, tomorrow at nine in the morning, repeat weekly” | Draft **Fix the leaking toilet** in House and Groceries with a 09:00 weekly reminder. |

In an existing task’s editor, you can say “set priority to low and add tag errands,” “tarihi 5 Aralık yap,” or “her üç saatte bir rutin yap.” You can also say “open notifications,” “open calendar,” “open settings,” “open backlog,” “show overdue,” “show routines,” “show repeating items,” “scroll down,” or “undo.” Name a task to open, edit, complete, reopen, pin, unpin, or delete it. Deletion opens a confirmation. In the editor, say “rename the title to …,” “set notes to …,” “save draft,” or “go back.” Keep **Auto** selected for mixed Turkish and English. Review and save dictated drafts in the editor. OpenAI voice supports specific and relative reminder dates and times, and daily, weekly, monthly, or yearly repetition.

For Android-wide controls, open **Settings → Voice input → Android Voice Access settings**. Set up the Android Voice Access shortcut to tap named buttons, select numbered controls, scroll, and type on any screen in a supported language. [Android Voice Access commands](https://support.google.com/accessibility/android/answer/6151854).

#### Quick notes on Android

**Notes** in the bottom bar opens text that is saved exactly as given. Nothing is parsed, so no task, date, or list is created.

- Add the **Quick note** widget to the home screen. Tap it, speak, and tap **Done**.
- Select text in another app and choose **Local to do** in the selection menu. The text is saved without leaving that app.
  On Samsung phones, first turn it on under **Manage apps** in the same menu.
- If an app has its own selection menu, such as Claude, choose **Share** and then **Local to do**.

Swipe a note left to give it a point. Sort by **Points** or **Latest**. Tap a note to edit it, take a
point back, or delete it. Swipe it right to be reminded every 15 minutes to 12 hours until midnight. If midnight comes
before the first reminder, it still arrives once. Tap **Stop reminding** on the notification to end it early.

Quick notes stay on the phone. They are not part of Google Drive backups or Firebase sync.

#### Enable OpenAI voice on Firebase

Use a Firebase project with billing enabled for Cloud Functions. From the repository root, install the function dependencies and sign in with the Firebase CLI.

```sh
npm ci --prefix server
npx firebase-tools login
```

Replace `PROJECT_ID` below with the Firebase project ID. Enter a fresh OpenAI project key when the CLI prompts for `OPENAI_API_KEY`, a Soniox key for `SONIOX_API_KEY` (used for real-time `stt-rt-v6` live transcription, falling back to OpenAI if unavailable), and a separate random access token generated with `openssl rand -hex 32` for `VOICE_RELAY_TOKEN`. Keep a copy of that relay token for the Android app.

```sh
npx firebase-tools functions:secrets:set OPENAI_API_KEY --project PROJECT_ID
npx firebase-tools functions:secrets:set SONIOX_API_KEY --project PROJECT_ID
npx firebase-tools functions:secrets:set VOICE_RELAY_TOKEN --project PROJECT_ID
npx firebase-tools deploy --config firebase.voice.json --only functions:voice --project PROJECT_ID
```

Copy the HTTPS function URL shown after deployment. On Android, open **Settings → Voice input**, paste the URL and the relay token, and tap **Use OpenAI**. Both mic buttons then use OpenAI. The key stays in [Secret Manager](https://firebase.google.com/docs/functions/config-env#secret_parameters), and Android keeps the relay token in device secure storage.

#### Run the relay on your own server

1. On a server with Node.js 22 or later, set `OPENAI_API_KEY` to your OpenAI project API key. Set `VOICE_RELAY_TOKEN` to a separate random token, for example one generated with `openssl rand -hex 32`. Keep both in the server environment.
2. Run `node server/voiceRelay.mjs`. It listens on `127.0.0.1:8787` by default. Expose its `POST /voice` route through an HTTPS reverse proxy. `VOICE_RELAY_HOST` and `VOICE_RELAY_PORT` can override the bind settings.
3. On Android, open **Settings → Voice input**, enter the HTTPS URL (for example, `https://voice.example.com/voice`) and the relay token, then tap **Use OpenAI**. Both mic buttons will use OpenAI. The app keeps the relay token in device secure storage.

The relay sends the recording to `gpt-transcribe` and sends the transcript, list and tag names, current list, and device date and time context to `gpt-6-luna` when interpretation is needed. Both calls use your OpenAI project. `OPENAI_TRANSCRIPTION_MODEL` and `OPENAI_VOICE_PARSER_MODEL` can select compatible models.

**Use offline voice input** disconnects the relay. Offline mode uses multilingual Whisper small and local parsing for common searches, list commands, and single-list task drafts. The first offline use downloads the 190 MB model. Both modes use a temporary app-private recording and remove it after processing.
