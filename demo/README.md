# mydas Demo Generator

Deterministic Playwright script that launches the real `mydas` desktop app against an isolated, fictional MYR ledger (never touches your real data) and produces `demo/mydas.mp4` and `demo/mydas.gif`.

## Prerequisites (one-time)

```bash
pnpm add -D playwright
# Install ffmpeg:
#   Windows: winget install Gyan.FFmpeg
#   macOS:   brew install ffmpeg
#   Linux:   sudo apt install ffmpeg
```

## Record

```bash
pnpm build
pnpm demo
```

Outputs:
- `demo/mydas.mp4` — 1080p H.264 framed on `#121212` charcoal
- `demo/mydas.gif` — palette-optimized 15fps GIF ready for `README.md`

## Embed in `README.md`

```markdown
<p align="center">
  <img src="demo/mydas.gif" alt="mydas demo" width="840" />
</p>
```
