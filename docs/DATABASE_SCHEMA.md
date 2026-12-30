# KeyFlow storage and recovery

## Device database

SQLite is the authority for one learner on this installation. No account,
network or cloud configuration is required. `openRepository(bundledIds?)`
opens `keyflow.db` through Expo SQLite's async API. [Local migrations](../src/data/sqlite.ts)
enable foreign keys and WAL, then upgrade `PRAGMA user_version` within a
`BEGIN IMMEDIATE` transaction. Version 1 creates the core library; version 2
adds selection, full-song status, the progress view and account pairing;
version 3 adds private original MIDI bytes, excluded from portable backups.
Newer versions fail closed. The repository never wipes data on an open,
migration or read error. Bound queries, writes and consistent read snapshots
share one serialized connection so foreign keys apply in every transaction.

| SQLite object | Key and contents |
| --- | --- |
| `preferences` | Singleton; validated `Preferences` JSON, contract defaults when absent. |
| `songs` | `id` primary key; bundled ID stub or local `Song` JSON including metadata, ordered correction strings and save time. No source bytes. |
| `favorites` | `song_id` primary key referencing `songs`. |
| `sessions` | `id` primary key, immutable `song_id`, unique opaque UUID `run_key`, `updated_at` (Unix ms), elapsed ms, event index, measure, progress fraction, completion, optional `selection` JSON and `full_song`. |
| `skills` | `session_id` primary key referencing `sessions`; validated `SkillMetrics` JSON including any observations, note breakdown and mistakes. |
| `progress` | View: latest checkpoint per song by `updated_at DESC, id DESC`, backed by an index beginning with `song_id`. |
| `cloud_binding` | Optional singleton containing the paired Supabase project and user UUID, never credentials. |

Only the bundled IDs passed by the application are active. Earlier bundled
IDs may remain as history-only stubs after a catalog change. `load()` returns
local songs only, favorites for either kind, preferences and newest-first
sessions joined to skills. Validate with `src/contracts` on write and read.
Reject malformed Unicode keys before binding them: UTF-8 replacement could
otherwise alias a different song or session. Saving a local song preserves
corrections if omitted, replaces them if supplied and cannot overwrite a
bundled ID. Store up to 10,000 correction strings of 2,048 characters each.
Deleting a local song cascades to favorites, sessions and skills.
One new session ID per actual run; checkpoints update the session and replace
its skills atomically, never increment totals twice. Only a strictly newer
timestamp replaces a local checkpoint. Reusing a run ID for another song
fails. `Repository.clear()` resets local data, retired IDs and pairing, then
reseeds the current curriculum. It never deletes the remote account. Before
reset, runtime removes the saved sign-in directly from SecureStore. No
network call, server revocation or valid cached session is required. Failure
to remove credentials stops the reset before account pairing is erased.
The separate Sign out button also requests server-side revocation.

## Backup and restore

The export and restore limit is **16 MiB of UTF-8 JSON** (`MAX_BACKUP_BYTES`
from `src/data`). Runtime owns the picker, size preflight and replacement
confirmation. The [version 1 format](../src/data/backup.ts) includes
`format: "keyflow"`, preferences, local songs with corrections and save times,
favorites, sessions with skills and run keys, and any owner binding. When
previously bundled lessons are no longer available, an optional
`retiredLessons` list preserves only their referenced IDs. An older reader
that rejects unknown fields needs an app update to restore such a backup.
This does not change the SQLite or Supabase schema. No passwords,
tokens or media. This is a **private, unencrypted** document.

Validate size, format/version, schemas, bounds, unique IDs and run keys,
reserved IDs, references and owner compatibility before replacing data in
one transaction. Referenced lessons must exist in the current curriculum or
backup. Checkpoint validation rejects unrepresentable dates, impossible
progress or skill counts and positions beyond the score contract's limits.
For each local song with a resumable latest run, compile its saved filters and
next event with the same timeline as the player. Bundled IDs alone do not
provide the score, so exact event selection there is checked by the player.
Academy exercises additionally have a bundled event/target index. Validate
their saved settings, indices and evidence against it at save and restore.
Each is an independent `full_song = 0` record, even when a whole teaching
exercise uses both hands. Never promote a lesson excerpt to repertoire credit.
The stored start is always zero; only a proven checkpoint can advance it.
An incomplete hold reopens at its onset. During play SQLite receives proofs
immediately; pause or completion publishes them to the surrounding screens.
Malformed input or a failed write leaves the previous library intact.
Restoring a paired backup retains its owner. Restoring an unpaired backup
cannot remove a current pairing. Restore never signs in or starts sync.
If a library record cannot be read, a valid backup can replace it without
loading that record first. A database that cannot be opened still requires
device-level recovery; no automatic destructive fallback is attempted.

## Google sign-in on Android

No account or server is required for local practice. To enable Google for
the standalone APK, use a Supabase project you control or trust:

1. In Google Auth Platform, set the consent screen and audience (add test
   users if in testing). Use `openid`, email and profile. Create a **Web
   application** OAuth client for Supabase's browser flow. Its authorized
   redirect URI is `https://<project-ref>.supabase.co/auth/v1/callback`
   (replace `<project-ref>` with your actual project reference).
2. In Supabase **Authentication → Providers → Google**, enable Google and
   save the Google client ID and secret there only. In **Authentication →
   URL Configuration → Redirect URLs**, add exactly
   `app.keyflow.piano.auth://google/callback` without a wildcard or trailing slash.
3. Open **Profile → Sign in with Google**. If prompted, enter the hosted
   `https://<project-ref>.supabase.co` URL and **publishable** `sb_publishable_…`
   key from the project. Review the destination and **Trust and save**.
   Tap **Sign in with Google** again and finish in the system browser.
   No rebuild is needed. Never enter a Google secret, service-role key,
   database password or access token into project setup.

The optional build defaults `EXPO_PUBLIC_SUPABASE_URL` and
`EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY` take precedence when both are set.
Without either configuration the account service remains off. Device setup
and the Supabase session are in SecureStore, not the library or its backups.
Sign out keeps the project. To correct device setup, sign out, choose
**Remove project**, then set it up again. This does not erase account pairing.
Erasing local data forgets both device setup and saved sign-in.

Google redirects to Supabase, not directly to KeyFlow. Only the waiting
system-browser session accepts the exact app callback with one code. The SDK
uses S256 PKCE with a fresh in-memory verifier and exchanges the code once.
The Router discards callback URLs instead of storing them in navigation.
After cancellation, a failed exchange or a process restart, start sign-in
again from Profile. Google provider tokens are not retained. Signing out
of KeyFlow does not sign out of Google in the browser.

## Optional Supabase progress

For sync, apply [the migration](../backend/supabase/migrations/20261225000100_practice_progress.sql)
to the trusted project and verify row-level security. It is not required for
sign-in alone. Enable email/password for the alternative login in **Profile →
Settings → Check cloud account**. That screen also offers a separate, explicit
choice to sync for a signed-in account.

- Auth initializes lazily on user action. Expo SecureStore holds sign-in
  state with no plaintext fallback, URL session detection or background
  refresh. `email()` reads only the cached display address. A registration
  requiring confirmation returns no saved address until sign-in. Sync and
  remote deletion require server-verified identity. Sign-in never syncs.
- **Sync** pairs this library with the authenticated project/user before
  transfer. Sign-out removes credentials but retains the local library and
  pairing. Refuse a different owner until an explicit local reset. Devices
  paired to the same owner merge independent runs; no hardware ID is needed.
- **Sync while open** is a separate confirmation for the displayed account,
  off at launch. It queues a merge immediately and after eligible local
  checkpoints, not private imports or drills. It pauses new requests while
  playing or backgrounded; a failed merge retries in the foreground after
  5 seconds, doubling to at most 2 minutes, or on returning to KeyFlow.
  There is no third-party connectivity probe. The cached account is checked
  before each retry; the port still verifies server identity and pairing.
  Sign-out, account changes, restore, local reset, remote erase and closing
  the app revoke this choice. Turning it off stops future requests, not an
  operation already submitted. The choice is not stored in backups.
- `public.practice_progress` is keyed by
  `(user_id, run_key)`, with `user_id` referencing `auth.users` on delete
  cascade. Use constrained columns for bundled lesson ID, checkpoint fields,
  accuracy and aggregate skill counts. Index `(user_id, updated_at, run_key)`.
  Revoke public/anonymous access. Enable RLS with separate authenticated
  SELECT, INSERT, UPDATE and DELETE policies matching `auth.uid()` to
  `user_id`; check new rows on INSERT and both old and new on UPDATE.
- Project only allowlisted whole curriculum/arrangement runs and exact
  Academy exercise attempts into those columns. A prescribed one-hand
  exercise qualifies under its own immutable exercise ID, **not** as a
  whole arrangement. On another device reconstruct its authored selection
  from that ID and verify its summary before accepting it. Free practice,
  Demo and ordinary sections are excluded. No extra cloud columns, XP
  or reward records. A run key comes from Expo Crypto, not a device identifier,
  filename or user-provided session ID. Retired stubs never expand the
  allowlist. Ignore a previously uploaded retired lesson only when both its
  local run key and lesson match; refuse new unknown lessons. Never send
  local session IDs, imports, drills, scores, corrections, filenames, audio,
  selections, observations, note/mistake details, favorites or preferences.
  New downloads have empty note and mistake collections. A newer summary
  preserves the original device's richer details and exact selection.
- On explicit sync, upsert by owner/run key, then page by immutable run key
  through that owner's rows and validate each page before a transactional
  merge. A server trigger keeps the latest timestamp, accepts the first
  writer on ties and rejects lesson reassignment. Check that uploads became
  visible. No SQLite transaction spans network I/O; checkpoints can still be
  saved. Account changes and local reset/restore wait for sync. Some pages
  may have committed before a failure; the UI reloads them even on failure,
  reports the error and allows retrying the full merge safely.
- `CloudPort.clear()` deletes only that owner's remote progress and checks
  for remaining rows. A later manual sync from **any** device can republish
  local history. Neither clear operation deletes the Supabase account.

## Integration and checks

Runtime supplies trusted curriculum IDs, saves drills before practice, uses
increasing timestamps per run and reloads after restore or sync. Settings
explains scope and confirms destructive actions. Exclude app data from
Android automatic backup.

For host integration, import `openTestRepository` from `src/data/testing`
and pass a Node 26 `DatabaseSync(':memory:')` plus trusted lesson IDs. The
caller owns and closes the database. This uses the production migrations and
queries with no native imports. Run `repository.test.ts`, `sync.test.ts` and
`supabase.test.ts` under `tsx --test` for migration, recovery, privacy,
conflict and retry checks. The SDK test uses injected storage and fake fetch.
`tests/account.ui.test.tsx` exercises Profile and Settings with the Android
browser session and Router listening to the same simulated linking events.

Separate release gates: verify Android offline restart, picker and SecureStore
on device. With an authorized project verify browser consent, return to
Profile, cancellation and sign-out. In a disposable project verify anonymous denial,
independent reads/writes/deletes for two accounts, stale and concurrent
upserts, and account deletion cascade. Host tests do not establish live RLS
or device behavior.
