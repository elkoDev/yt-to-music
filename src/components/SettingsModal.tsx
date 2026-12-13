import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Cookie,
  Copy,
  Folder,
  Loader2,
  RefreshCw,
  SlidersHorizontal,
  Terminal,
  X,
} from "lucide-react";
import type { AppSettings } from "../hooks/useDownloads";
import { pickFile, pickFolder } from "../lib/tauri";
import type { DependencyStatus } from "../types";

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  dependencies: DependencyStatus | null;
  checkingDeps: boolean;
  onRefreshDependencies: () => Promise<void>;
}

const BROWSER_OPTIONS = [
  { value: "", label: "None" },
  { value: "chrome", label: "Chrome" },
  { value: "safari", label: "Safari" },
  { value: "firefox", label: "Firefox" },
  { value: "edge", label: "Edge" },
  { value: "brave", label: "Brave" },
  { value: "vivaldi", label: "Vivaldi" },
];

export function SettingsModal({
  open,
  onClose,
  settings,
  onUpdateSettings,
  dependencies,
  checkingDeps,
  onRefreshDependencies,
}: SettingsModalProps) {
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const copyCommand = async (key: string, cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedCmd(key);
      setTimeout(() => setCopiedCmd(null), 1600);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleBrowseBinary = async (
    field: "customYtdlpPath" | "customFfmpegPath",
    title: string
  ) => {
    try {
      const selected = await pickFile(title, settings[field] || undefined);
      if (selected) {
        onUpdateSettings({ [field]: selected });
      }
    } catch {
      // Cancelled or unavailable
    }
  };

  const handleBrowseOutputDir = async () => {
    try {
      const selected = await pickFolder(settings.outputDir || undefined);
      if (selected) {
        onUpdateSettings({ outputDir: selected });
      }
    } catch {
      // Cancelled or unavailable
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
    >
      <div
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl shadow-black/60"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between border-b border-zinc-800/80 px-5 py-4">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-rose-400" />
            <h2
              id="settings-modal-title"
              className="text-base font-semibold text-zinc-100"
            >
              Settings
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="space-y-6 overflow-y-auto p-5">
          {/* Dependencies */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
                Dependencies
              </h3>
              <button
                type="button"
                onClick={() => onRefreshDependencies()}
                disabled={checkingDeps}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-800/80 px-2.5 py-1 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-600 hover:bg-zinc-800 disabled:opacity-50"
              >
                {checkingDeps ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                Re-check Dependencies
              </button>
            </div>

            <div className="grid gap-2.5 sm:grid-cols-2">
              {[
                { name: "yt-dlp", info: dependencies?.ytdlp },
                { name: "ffmpeg", info: dependencies?.ffmpeg },
              ].map((dep) => {
                const found = dep.info?.found ?? false;
                return (
                  <div
                    key={dep.name}
                    className={`rounded-xl border p-3 ${
                      found
                        ? "border-emerald-500/25 bg-emerald-500/5"
                        : "border-amber-500/30 bg-amber-500/5"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-medium text-zinc-100">
                        {dep.name}
                      </span>
                      {found ? (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-400">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Found
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-400">
                          <AlertTriangle className="h-3.5 w-3.5" />
                          Missing
                        </span>
                      )}
                    </div>
                    <p
                      className="mt-1 truncate font-mono text-[11px] text-zinc-400"
                      title={dep.info?.path || "Not detected in PATH"}
                    >
                      {dep.info?.path || "Not detected in PATH"}
                    </p>
                    {dep.info?.version && (
                      <p className="mt-0.5 truncate text-[11px] text-zinc-500">
                        Version: {dep.info.version}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Install commands */}
            <div className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-950/70 p-3 text-xs">
              <p className="font-medium text-zinc-300">
                Quick install commands
              </p>
              <div className="space-y-1.5">
                {[
                  {
                    key: "macos",
                    label: "macOS (Homebrew)",
                    cmd: "brew install yt-dlp ffmpeg",
                  },
                  {
                    key: "windows",
                    label: "Windows (winget)",
                    cmd: "winget install yt-dlp.yt-dlp Gyan.FFmpeg",
                  },
                ].map((item) => (
                  <div
                    key={item.key}
                    className="flex items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-zinc-900/70 px-2.5 py-1.5"
                  >
                    <div className="min-w-0">
                      <span className="mr-2 text-[11px] text-zinc-500">
                        {item.label}:
                      </span>
                      <code className="font-mono text-[11px] text-zinc-200">
                        {item.cmd}
                      </code>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyCommand(item.key, item.cmd)}
                      className="inline-flex shrink-0 items-center gap-1 rounded border border-zinc-700/70 bg-zinc-800 px-2 py-0.5 text-[11px] text-zinc-300 hover:text-white"
                    >
                      {copiedCmd === item.key ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-400" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          Copy
                        </>
                      )}
                    </button>
                  </div>
                ))}
                {dependencies?.installHint && (
                  <p className="pt-1 text-[11px] text-zinc-400">
                    {dependencies.installHint}
                  </p>
                )}
              </div>
            </div>
          </section>

          {/* Custom Binary Paths */}
          <section className="space-y-3 border-t border-zinc-800/80 pt-5">
            <h3 className="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
              Custom Binary Paths (Optional)
            </h3>

            <div className="space-y-3">
              <div>
                <label
                  htmlFor="custom-ytdlp-path"
                  className="mb-1.5 block text-xs font-medium text-zinc-300"
                >
                  Custom yt-dlp executable
                </label>
                <div className="flex gap-2">
                  <input
                    id="custom-ytdlp-path"
                    type="text"
                    value={settings.customYtdlpPath}
                    onChange={(e) =>
                      onUpdateSettings({ customYtdlpPath: e.target.value })
                    }
                    placeholder="Leave empty to auto-detect"
                    className="h-9 flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 font-mono text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-rose-500/70 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      handleBrowseBinary(
                        "customYtdlpPath",
                        "Select yt-dlp binary"
                      )
                    }
                    className="rounded-lg border border-zinc-700/80 bg-zinc-800 px-3 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
                  >
                    Browse...
                  </button>
                  {settings.customYtdlpPath && (
                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ customYtdlpPath: "" })}
                      className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 text-xs text-zinc-400 hover:text-zinc-200"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              <div>
                <label
                  htmlFor="custom-ffmpeg-path"
                  className="mb-1.5 block text-xs font-medium text-zinc-300"
                >
                  Custom ffmpeg executable
                </label>
                <div className="flex gap-2">
                  <input
                    id="custom-ffmpeg-path"
                    type="text"
                    value={settings.customFfmpegPath}
                    onChange={(e) =>
                      onUpdateSettings({ customFfmpegPath: e.target.value })
                    }
                    placeholder="Leave empty to auto-detect"
                    className="h-9 flex-1 rounded-lg border border-zinc-800 bg-zinc-950 px-3 font-mono text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-rose-500/70 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      handleBrowseBinary(
                        "customFfmpegPath",
                        "Select ffmpeg binary"
                      )
                    }
                    className="rounded-lg border border-zinc-700/80 bg-zinc-800 px-3 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
                  >
                    Browse...
                  </button>
                  {settings.customFfmpegPath && (
                    <button
                      type="button"
                      onClick={() => onUpdateSettings({ customFfmpegPath: "" })}
                      className="rounded-lg border border-zinc-800 bg-zinc-950 px-2.5 text-xs text-zinc-400 hover:text-zinc-200"
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>
            </div>
          </section>

          {/* Output & Concurrency */}
          <section className="space-y-4 border-t border-zinc-800/80 pt-5">
            <h3 className="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
              Downloads &amp; Storage
            </h3>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                Default output folder
              </label>
              <div className="flex items-center gap-2">
                <div className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950 px-3">
                  <Folder className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                  <span
                    className="truncate font-mono text-xs text-zinc-300"
                    title={settings.outputDir}
                  >
                    {settings.outputDir || "System default"}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleBrowseOutputDir}
                  className="h-9 shrink-0 rounded-lg border border-zinc-700/80 bg-zinc-800 px-3 text-xs font-medium text-zinc-200 hover:bg-zinc-700"
                >
                  Choose Folder...
                </button>
              </div>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label
                  htmlFor="max-concurrent-range"
                  className="text-xs font-medium text-zinc-300"
                >
                  Max concurrent downloads
                </label>
                <span className="tabular-nums rounded-md border border-zinc-800 bg-zinc-950 px-2 py-0.5 text-xs font-semibold text-rose-400">
                  {settings.maxConcurrent}
                </span>
              </div>
              <input
                id="max-concurrent-range"
                type="range"
                min={1}
                max={5}
                step={1}
                value={settings.maxConcurrent}
                onChange={(e) =>
                  onUpdateSettings({ maxConcurrent: Number(e.target.value) })
                }
                className="h-2 w-full cursor-pointer appearance-none rounded-lg bg-zinc-800 accent-rose-500"
              />
              <div className="tabular-nums mt-1 flex justify-between text-[10px] text-zinc-500">
                <span>1</span>
                <span>2</span>
                <span>3</span>
                <span>4</span>
                <span>5</span>
              </div>
            </div>
          </section>

          {/* Cookies & Extra Flags */}
          <section className="space-y-4 border-t border-zinc-800/80 pt-5">
            <h3 className="text-xs font-semibold tracking-wider text-zinc-400 uppercase">
              Authentication &amp; Advanced
            </h3>

            <div>
              <label
                htmlFor="cookies-browser-select"
                className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-zinc-300"
              >
                <Cookie className="h-3.5 w-3.5 text-zinc-400" />
                Browser cookies
              </label>
              <select
                id="cookies-browser-select"
                value={settings.cookiesFromBrowser}
                onChange={(e) =>
                  onUpdateSettings({ cookiesFromBrowser: e.target.value })
                }
                className="h-9 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-xs text-zinc-200 focus:border-rose-500/70 focus:outline-none"
              >
                {BROWSER_OPTIONS.map((opt) => (
                  <option key={opt.value || "none"} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <p className="mt-1.5 text-[11px] text-zinc-500">
                Uses cookies from your browser session to help access
                age-restricted, private, or sign-in-protected videos.
              </p>
            </div>

            <div>
              <label
                htmlFor="extra-ytdlp-args"
                className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-zinc-300"
              >
                <Terminal className="h-3.5 w-3.5 text-zinc-400" />
                Extra yt-dlp flags
              </label>
              <input
                id="extra-ytdlp-args"
                type="text"
                value={settings.extraArgs}
                onChange={(e) =>
                  onUpdateSettings({ extraArgs: e.target.value })
                }
                placeholder="e.g. --sponsorblock-remove all"
                className="h-9 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 font-mono text-xs text-zinc-200 placeholder:text-zinc-600 focus:border-rose-500/70 focus:outline-none"
              />
              <p className="mt-1.5 text-[11px] text-zinc-500">
                Space-separated arguments appended to yt-dlp invocations.
              </p>
            </div>
          </section>
        </div>

        {/* Modal Footer */}
        <div className="flex items-center justify-end border-t border-zinc-800/80 bg-zinc-950/50 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-rose-500 px-4 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-rose-400"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
