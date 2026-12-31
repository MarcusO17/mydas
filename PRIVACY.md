# Privacy Policy — mydas

*Last updated: December 31, 2026*

**mydas** is designed to be **100% local-first and offline**.

## What We Collect
**Nothing.** **mydas** has:
- No user accounts or sign-in
- No analytics, tracking, or telemetry
- No advertising or third-party trackers
- No cloud servers or external API calls

The desktop renderer enforces a strict Content Security Policy (`connect-src 'none'`, `font-src 'self'`, `img-src 'self'`).

## Where Your Data Lives
When you use the packaged desktop app, all data is stored strictly on your own computer inside your Electron `userData` folder (typically `%APPDATA%\mydas\data\` on Windows):
- `ledger.jsonl` — your append-only financial ledger
- `index.sqlite` — a disposable local SQLite cache rebuilt from `ledger.jsonl`
- `attachments/` — SHA-256 content-addressed copies of PDF statements you attach

You can export, back up, move, or permanently delete this folder at any time.

## External Files & Links
When you attach a PDF statement, **mydas** copies it into your local `attachments/` folder and opens it using your operating system’s default PDF viewer. **mydas** never uploads attached files anywhere.
