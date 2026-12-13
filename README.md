# YT to Music

A lightweight, responsive desktop UI built on top of [`yt-dlp`](https://github.com/yt-dlp/yt-dlp) using **Tauri v2**, **Rust**, **React 19**, **TypeScript**, and **Tailwind CSS v4**. Designed primarily for **macOS**, with full **Windows** support.

![YT to Music Desktop UI](docs/screenshot.png)

## Features

- **Audio & Video Extraction**: Extract audio (`MP3`, `M4A`, `FLAC`, `OPUS`, `WAV` with configurable bitrate/VBR quality) or download video (`Best`, `4K`, `1080p`, `720p`, `480p` in `MP4`, `MKV`, `WEBM`).
- **Metadata & Cover Art**: Automatically embed track metadata and cover art thumbnails via `yt-dlp` and `ffmpeg`.
- **Media Preview & Playlists**: Inspect video/audio metadata (`title`, `uploader`, `duration`, `thumbnail`, playlist count) before downloading, or toggle full playlist downloads.
- **Concurrent Queue & Live Progress**: Background Tokio task queue (configurable 1–5 concurrent downloads) with real-time progress bar, speed, ETA, file size, playlist index, and instant cancel/retry.
- **Structured Error Handling**: Translates common `yt-dlp` failures (age/sign-in restrictions, geo-blocks, missing `ffmpeg`, unsupported URLs, network/filesystem errors) into clear messages with actionable hints and collapsible raw `stderr` logs.
- **macOS & Windows Ready**: Automatically discovers `yt-dlp` and `ffmpeg` across Homebrew (`/opt/homebrew/bin`, `/usr/local/bin`), `PATH`, WinGet, Scoop, and Chocolatey, passes `--ffmpeg-location` explicitly, and suppresses Windows console window flashes (`CREATE_NO_WINDOW`).

---

## Download & Install

Prebuilt installers for **macOS** (`.dmg`) and **Windows** (`.msi` / `.exe`) are published on the GitHub Releases page:

- **Latest Release**: https://github.com/elkoDev/yt-to-music/releases/latest

### macOS First Launch (Unsigned Build Note)

Because open-source builds are not notarized with an Apple Developer ID, macOS Gatekeeper may show *"YT to Music is damaged"* or *"cannot be opened because the developer cannot be verified"* on first launch. After dragging `YT to Music.app` into `/Applications`, clear the quarantine attribute in Terminal:

```bash
xattr -cr "/Applications/YT to Music.app"
```

---

## Prerequisites (`yt-dlp` & `ffmpeg`)

YT to Music wraps your local `yt-dlp` and `ffmpeg` binaries (nothing is bundled inside the app). Install both before downloading:

### macOS (Homebrew)
```bash
brew install yt-dlp ffmpeg
```

### Windows (WinGet)
```powershell
winget install yt-dlp.yt-dlp Gyan.FFmpeg
```

If either binary is installed in a non-standard directory, open **Settings** inside the app to set custom paths for `yt-dlp` and `ffmpeg` and click **Re-check Dependencies**.

---

## Build from Source

### 1. Install Toolchain Prerequisites

- **All Platforms**:
  - [Node.js](https://nodejs.org/) v20+ (`npm`)
  - [Rust](https://rustup.rs/) (`cargo` & `rustc`)
  - `yt-dlp` and `ffmpeg` (see above)
- **macOS**: Xcode Command Line Tools (`xcode-select --install`)
- **Windows**: Microsoft Visual Studio C++ Build Tools (Desktop development with C++) and WebView2 Runtime (preinstalled on Windows 10/11)

### 2. Clone & Install Dependencies

```bash
git clone https://github.com/elkoDev/yt-to-music.git
cd yt-to-music
npm install
```

### 3. Run in Development Mode

```bash
npm run tauri dev
```

### 4. Build Production Installer

```bash
npm run tauri build
```

Generated installers will be written under `src-tauri/target/release/bundle/`:
- **macOS**: `dmg/` (`.dmg`) and `macos/` (`.app`)
- **Windows**: `msi/` (`.msi`) and `nsis/` (`-setup.exe`)

---

## Testing & Architecture

```bash
npx tsc --noEmit                                 # TypeScript strict type-check
npm run build                                    # Production Vite frontend build
cargo test --manifest-path src-tauri/Cargo.toml  # Rust unit tests (arg building, progress/error parsing)
```

### Project Layout

- `src/` — React 19 + TypeScript + Tailwind CSS v4 frontend (`UrlInputPanel`, `OptionsBar`, `DownloadQueue`, `SettingsModal`, `Header`)
- `src-tauri/src/` — Rust Tauri v2 backend:
  - `binaries.rs` — Cross-platform `yt-dlp` & `ffmpeg` discovery + Windows `CREATE_NO_WINDOW`
  - `ytdlp.rs` — URL validation, `--dump-single-json` inspection, argument builder, progress & stage parser
  - `error.rs` — `yt-dlp` stderr classifier with user hints
  - `manager.rs` — Tokio-based concurrent `DownloadManager` & process cancellation
  - `commands.rs` — Tauri IPC commands

## License

MIT — see [LICENSE](LICENSE).
