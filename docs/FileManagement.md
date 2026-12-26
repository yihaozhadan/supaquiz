# File Management

The admin **Files** page (`/admin/files`, sidebar → **Files**) is a media
library for everything a quiz can reference: files uploaded through the app
and external media URLs registered by URL. It replaces browsing raw folders
under `DATA_DIR` with a searchable, folder-organized view.

## What the library contains

Every entry is one of two sources:

- **Uploaded files** — stored on disk under
  `DATA_DIR/uploads/` as `<uuid>.<ext>`:
  - `uploads/quizzes/<quizId>/<uuid>.<ext>` — media attached to a question
    during quiz editing.
  - `uploads/library/<uuid>.<ext>` — files uploaded directly to the library,
    not tied to any quiz.
- **External URLs** — http(s) links registered in the library. The remote
  file is **referenced, never copied**; registrations live in
  `DATA_DIR/media-library.json` alongside folder assignments and metadata
  overrides.

Each entry has a stable **key**: `file:<relativePath>` for uploads and
`ext:<id>` for external entries. The same key identifies the entry across
the library UI, metadata, and question `mediaUrl` references.

## Public media URLs

Uploaded files are served through stable, kind-prefixed routes — the stored
`question.mediaUrl` carries no extension:

| Kind     | URL pattern                    |
| -------- | ------------------------------ |
| image    | `/images/<uuid>`               |
| audio    | `/sound/<uuid>`                |
| video    | `/video/<uuid>`                |
| other    | `/other/<uuid>`                |

The uuid resolves back to the stored `<uuid>.<ext>` file anywhere under
`uploads/`, and the server infers the real `Content-Type` from the
extension. Uuids are immutable, so responses are sent with
`Cache-Control: public, max-age=31536000, immutable`.

Legacy `/uploads/...` `mediaUrl`s keep working — `resolveLocalMedia`
accepts both forms when resolving a reference to a file on disk.

## Using the Files page

- **Upload** — pick a file (≤ 50 MB, allowlisted MIME types: jpeg/png/gif/
  webp images, mp3/wav/ogg audio, mp4/webm/ogv video). Optionally set a
  display name, note, and folder at upload time; the file lands in the
  **Library** folder.
- **Add external URL** — register any http(s) media URL. Duplicate URLs
  are deduplicated (re-adding returns the existing entry). External entries
  show `—` for size and land in the **External URLs** folder.
- **Search & filters** — search matches name, folder, quiz title, and UUID;
  filter by quiz, media kind, or folder chip.
- **Views & sorting** — grid view sorts by date/name/size/type with a
  direction toggle; list view sorts via column headers.
- **Folders** — entries can be assigned to named folders from the details
  dialog. Unassigned entries fall back to a default folder: the owning
  quiz's title for question media, **Library** for direct uploads, or
  **External URLs** for registered links.
- **Details** — edit the display name, note, and folder of any entry. The
  name override is what the picker shows; clearing it restores the derived
  name.
- **Preview** — image, audio, and video entries open an inline preview
  dialog. The dialog also exposes the entry's public URL (with a copy
  button) and its admin raw URL.
- **Orphaned badge** — an entry is orphaned when no `question.mediaUrl`
  references it (matched by canonical reference key, so legacy `/uploads/`
  paths and public `/images/...` paths count as the same file). The header
  shows a total orphan count.
- **Delete** — removes the file from disk (uploads) or the registry entry
  (external), cleans up its folder assignment and metadata, and prunes
  empty parent directories. Deleting a quiz's media does not affect other
  quizzes.

## Picking media in the question editor

The question editor's media section offers three ways to set
`question.mediaUrl`:

1. **Upload a file** — stored under the quiz's folder and referenced by its
   new public URL.
2. **Paste a URL** — any http(s) URL or root-relative path, including a
   public `/images/<uuid>` path.
3. **Browse the library** — a searchable picker over every library entry
   (uploads and external URLs), showing kind icon, folder, owning quiz, and
   orphan status. Picking an entry stores its canonical `mediaUrl`: the
   public path for uploads, the registered URL for externals.

Switching or removing media only deletes the previously referenced file
when **no other question still references it** — reference counting uses
the same canonical key, so files shared between questions or picked from
the library survive edits.

## Import / export

Quiz JSON export embeds `question.mediaUrl` values. On import,
`copyQuestionMedia` copies referenced local files into the new quiz's
upload folder and rewrites the URLs; missing files produce a warning and
the original URL is kept. External URLs import as-is since nothing is
copied.

## Limits & notes

- Max upload size: **50 MB**; MIME types are validated server-side against
  the allowlist above.
- File names are never trusted — stored files are always `<uuid>.<ext>`,
  and paths are validated to stay inside `uploads/` (traversal-safe).
- The admin raw endpoint (`/admin/files/raw/...`) serves uploads for
  authenticated admins only; public media routes serve by uuid and require
  no session.
- Library metadata (`media-library.json`) holds only name overrides, notes,
  folder assignments, and external registrations — deleting it loses folder
  organization and external entries but never affects uploaded files or
  question references.
