import {
  Folder,
  FolderOpen,
  Image,
  ListVideo,
  Music,
  Tag,
  Video,
} from "lucide-react";
import type { AppSettings } from "../hooks/useDownloads";
import { openFolder, pickFolder } from "../lib/tauri";
import type {
  AudioFormat,
  AudioQuality,
  VideoFormat,
  VideoResolution,
} from "../types";

interface OptionsBarProps {
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
}

const AUDIO_FORMATS: Array<{ value: AudioFormat; label: string }> = [
  { value: "mp3", label: "MP3" },
  { value: "m4a", label: "M4A" },
  { value: "flac", label: "FLAC" },
  { value: "opus", label: "OPUS" },
  { value: "wav", label: "WAV" },
];

const AUDIO_QUALITIES: Array<{ value: AudioQuality; label: string }> = [
  { value: "0", label: "Best VBR (0)" },
  { value: "320K", label: "320 kbps" },
  { value: "192K", label: "192 kbps" },
  { value: "128K", label: "128 kbps" },
];

const VIDEO_RESOLUTIONS: Array<{ value: VideoResolution; label: string }> = [
  { value: "best", label: "Best" },
  { value: "2160", label: "4K (2160p)" },
  { value: "1080", label: "1080p" },
  { value: "720", label: "720p" },
  { value: "480", label: "480p" },
];

const VIDEO_FORMATS: Array<{ value: VideoFormat; label: string }> = [
  { value: "mp4", label: "MP4" },
  { value: "mkv", label: "MKV" },
  { value: "webm", label: "WEBM" },
];

function TogglePill({
  active,
  onClick,
  icon,
  label,
  title,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
  title?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={active}
      onClick={onClick}
      title={title}
      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
        active
          ? "border-rose-500/40 bg-rose-500/15 text-rose-200"
          : "border-zinc-800 bg-zinc-950/70 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
      }`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

export function OptionsBar({ settings, onUpdateSettings }: OptionsBarProps) {
  const isLossless =
    settings.audioFormat === "flac" || settings.audioFormat === "wav";

  const handleChooseFolder = async () => {
    try {
      const selected = await pickFolder(settings.outputDir || undefined);
      if (selected) {
        onUpdateSettings({ outputDir: selected });
      }
    } catch {
      // Cancelled or unavailable
    }
  };

  const handleOpenFolder = async () => {
    if (!settings.outputDir) return;
    try {
      await openFolder(settings.outputDir);
    } catch {
      // Ignore opener error
    }
  };

  return (
    <section className="rounded-2xl border border-zinc-800/80 bg-zinc-900/50 p-4 space-y-3.5">
      {/* Row 1: Mode segmented control + format/quality + toggles */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Audio / Video Segmented Control */}
          <div
            role="tablist"
            aria-label="Download mode"
            className="inline-flex rounded-xl border border-zinc-800 bg-zinc-950 p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={settings.mode === "audio"}
              onClick={() => onUpdateSettings({ mode: "audio" })}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                settings.mode === "audio"
                  ? "bg-rose-500 text-white shadow-xs"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Music className="h-3.5 w-3.5" />
              Audio
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={settings.mode === "video"}
              onClick={() => onUpdateSettings({ mode: "video" })}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                settings.mode === "video"
                  ? "bg-rose-500 text-white shadow-xs"
                  : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              <Video className="h-3.5 w-3.5" />
              Video
            </button>
          </div>

          {/* Format & Quality/Resolution selectors */}
          {settings.mode === "audio" ? (
            <div className="flex flex-wrap items-center gap-2">
              <label className="sr-only" htmlFor="audio-format-select">
                Audio format
              </label>
              <select
                id="audio-format-select"
                value={settings.audioFormat}
                onChange={(e) =>
                  onUpdateSettings({
                    audioFormat: e.target.value as AudioFormat,
                  })
                }
                className="h-9 rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-xs font-medium text-zinc-200 focus:border-rose-500/70 focus:outline-none"
              >
                {AUDIO_FORMATS.map((fmt) => (
                  <option key={fmt.value} value={fmt.value}>
                    {fmt.label}
                  </option>
                ))}
              </select>

              <label className="sr-only" htmlFor="audio-quality-select">
                Audio quality
              </label>
              <select
                id="audio-quality-select"
                value={settings.audioQuality}
                disabled={isLossless}
                title={
                  isLossless
                    ? "Lossless formats ignore bitrate quality settings"
                    : "Target audio quality"
                }
                onChange={(e) =>
                  onUpdateSettings({
                    audioQuality: e.target.value as AudioQuality,
                  })
                }
                className="h-9 rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-xs font-medium text-zinc-200 focus:border-rose-500/70 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
              >
                {AUDIO_QUALITIES.map((q) => (
                  <option key={q.value} value={q.value}>
                    {isLossless ? "Lossless" : q.label}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <label className="sr-only" htmlFor="video-res-select">
                Video resolution
              </label>
              <select
                id="video-res-select"
                value={settings.videoResolution}
                onChange={(e) =>
                  onUpdateSettings({
                    videoResolution: e.target.value as VideoResolution,
                  })
                }
                className="h-9 rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-xs font-medium text-zinc-200 focus:border-rose-500/70 focus:outline-none"
              >
                {VIDEO_RESOLUTIONS.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>

              <label className="sr-only" htmlFor="video-format-select">
                Video container
              </label>
              <select
                id="video-format-select"
                value={settings.videoFormat}
                onChange={(e) =>
                  onUpdateSettings({
                    videoFormat: e.target.value as VideoFormat,
                  })
                }
                className="h-9 rounded-xl border border-zinc-800 bg-zinc-950 px-3 text-xs font-medium text-zinc-200 focus:border-rose-500/70 focus:outline-none"
              >
                {VIDEO_FORMATS.map((fmt) => (
                  <option key={fmt.value} value={fmt.value}>
                    {fmt.label}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Toggle pills */}
        <div className="flex flex-wrap items-center gap-2">
          <TogglePill
            active={settings.embedMetadata}
            onClick={() =>
              onUpdateSettings({ embedMetadata: !settings.embedMetadata })
            }
            icon={<Tag className="h-3.5 w-3.5" />}
            label="Metadata"
            title="Embed artist, title, and album tags"
          />
          <TogglePill
            active={settings.embedThumbnail}
            onClick={() =>
              onUpdateSettings({ embedThumbnail: !settings.embedThumbnail })
            }
            icon={<Image className="h-3.5 w-3.5" />}
            label="Cover Art"
            title="Embed video thumbnail as cover artwork"
          />
          <TogglePill
            active={settings.downloadPlaylist}
            onClick={() =>
              onUpdateSettings({
                downloadPlaylist: !settings.downloadPlaylist,
              })
            }
            icon={<ListVideo className="h-3.5 w-3.5" />}
            label="Playlist"
            title="Download full playlist instead of only the current track"
          />
        </div>
      </div>

      {/* Row 2: Output Folder */}
      <div className="flex flex-col gap-2 border-t border-zinc-800/70 pt-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-1 items-center gap-2 text-xs">
          <Folder className="h-4 w-4 shrink-0 text-zinc-400" />
          <span className="shrink-0 font-medium text-zinc-400">Save to:</span>
          <span
            className="truncate rounded-md bg-zinc-950/80 px-2 py-1 font-mono text-[11px] text-zinc-300"
            title={settings.outputDir || "Default Music folder"}
          >
            {settings.outputDir || "Default Music folder"}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={handleChooseFolder}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-800/80 px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-600 hover:bg-zinc-800"
          >
            <Folder className="h-3.5 w-3.5 text-zinc-400" />
            Choose Folder...
          </button>
          <button
            type="button"
            onClick={handleOpenFolder}
            disabled={!settings.outputDir}
            title="Open destination folder"
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-700 hover:text-white disabled:cursor-not-allowed disabled:opacity-45"
          >
            <FolderOpen className="h-3.5 w-3.5 text-zinc-400" />
            Open Folder
          </button>
        </div>
      </div>
    </section>
  );
}
