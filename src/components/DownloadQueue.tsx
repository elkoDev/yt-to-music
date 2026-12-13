import { useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  FolderOpen,
  Globe,
  ListMusic,
  Loader2,
  Music,
  RotateCcw,
  Trash2,
  Video,
  X,
  XCircle,
} from "lucide-react";
import type { DownloadItem, DownloadStatus } from "../hooks/useDownloads";
import { revealOrOpen } from "../lib/tauri";

interface DownloadQueueProps {
  items: DownloadItem[];
  onCancel: (id: string) => void;
  onRetry: (id: string) => void;
  onRemove: (id: string) => void;
  onClearCompleted: () => void;
}

const ACTIVE_STATUSES = new Set<DownloadStatus>([
  "queued",
  "fetching",
  "downloading",
  "processing",
]);

function getStageBadge(status: DownloadStatus): {
  label: string;
  classes: string;
  spinning?: boolean;
} {
  switch (status) {
    case "queued":
      return {
        label: "Queued",
        classes: "border-zinc-700/80 bg-zinc-800/80 text-zinc-300",
      };
    case "fetching":
      return {
        label: "Fetching",
        classes: "border-sky-500/30 bg-sky-500/15 text-sky-300",
        spinning: true,
      };
    case "downloading":
      return {
        label: "Downloading",
        classes: "border-rose-500/30 bg-rose-500/15 text-rose-300",
        spinning: true,
      };
    case "processing":
      return {
        label: "Processing",
        classes: "border-violet-500/30 bg-violet-500/15 text-violet-300",
        spinning: true,
      };
    case "completed":
      return {
        label: "Completed",
        classes: "border-emerald-500/30 bg-emerald-500/15 text-emerald-300",
      };
    case "error":
      return {
        label: "Failed",
        classes: "border-red-500/35 bg-red-500/15 text-red-300",
      };
    case "cancelled":
      return {
        label: "Cancelled",
        classes: "border-zinc-700/80 bg-zinc-800/70 text-zinc-400",
      };
  }
}

function formatBadgeLabel(item: DownloadItem): string {
  const { request } = item;
  if (request.mode === "audio") {
    const fmt = request.audioFormat.toUpperCase();
    if (request.audioFormat === "flac" || request.audioFormat === "wav") {
      return fmt;
    }
    return `${fmt} · ${
      request.audioQuality === "0" ? "VBR 0" : request.audioQuality
    }`;
  }
  const res =
    request.videoResolution === "best"
      ? "Best"
      : `${request.videoResolution}p`;
  return `${request.videoFormat.toUpperCase()} · ${res}`;
}

function DownloadCard({
  item,
  onCancel,
  onRetry,
  onRemove,
}: {
  item: DownloadItem;
  onCancel: (id: string) => void;
  onRetry: (id: string) => void;
  onRemove: (id: string) => void;
}) {
  const [showRawDetails, setShowRawDetails] = useState(false);
  const [copiedError, setCopiedError] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  const isActive = ACTIVE_STATUSES.has(item.status);
  const stage = getStageBadge(item.status);
  const displayTitle =
    item.currentItemTitle || item.mediaTitle || item.request.url;
  const clampedPercent = Math.max(0, Math.min(100, item.percent));
  const isIndeterminate =
    item.status === "fetching" ||
    item.status === "processing" ||
    (item.status === "queued" && clampedPercent === 0);

  const handleReveal = async () => {
    try {
      await revealOrOpen(item.filePath, item.outputDir);
    } catch {
      // Ignore opener failures
    }
  };

  const handleCopyError = async () => {
    if (!item.error) return;
    const text = [
      `URL: ${item.request.url}`,
      `Code: ${item.error.code}`,
      `Message: ${item.error.message}`,
      item.error.hint ? `Hint: ${item.error.hint}` : "",
      item.error.details ? `\nDetails:\n${item.error.details}` : "",
    ]
      .filter(Boolean)
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopiedError(true);
      setTimeout(() => setCopiedError(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <article className="rounded-xl border border-zinc-800/80 bg-zinc-900/60 p-3.5 transition-colors hover:border-zinc-700/80">
      <div className="flex items-start gap-3">
        {/* Thumbnail / Fallback Icon */}
        <div className="relative h-14 w-20 shrink-0 overflow-hidden rounded-lg border border-zinc-800 bg-zinc-950">
          {item.thumbnail && !imgFailed ? (
            <img
              src={item.thumbnail}
              alt={displayTitle}
              onError={() => setImgFailed(true)}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-zinc-500">
              {item.request.mode === "audio" ? (
                <Music className="h-5 w-5 text-rose-400/80" />
              ) : (
                <Video className="h-5 w-5 text-rose-400/80" />
              )}
            </div>
          )}
        </div>

        {/* Main details */}
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <h3
                className="truncate text-sm font-medium text-zinc-100"
                title={displayTitle}
              >
                {displayTitle}
              </h3>
              <p
                className="truncate text-xs text-zinc-500"
                title={item.uploader || item.request.url}
              >
                {item.uploader ? `${item.uploader} · ` : ""}
                {item.request.url}
              </p>
            </div>

            {/* Action buttons */}
            <div className="flex shrink-0 items-center gap-1">
              {isActive && (
                <button
                  type="button"
                  onClick={() => onCancel(item.id)}
                  title="Cancel download"
                  aria-label="Cancel download"
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1 text-xs font-medium text-zinc-300 transition-colors hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-300"
                >
                  <X className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Cancel</span>
                </button>
              )}

              {(item.status === "error" || item.status === "cancelled") && (
                <>
                  <button
                    type="button"
                    onClick={() => onRetry(item.id)}
                    title="Retry download"
                    aria-label="Retry download"
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-950 px-2 py-1 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-700 hover:bg-zinc-800"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Retry</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemove(item.id)}
                    title="Remove from queue"
                    aria-label="Remove from queue"
                    className="rounded-lg p-1.5 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-200"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </>
              )}

              {item.status === "completed" && (
                <>
                  <button
                    type="button"
                    onClick={handleReveal}
                    title={
                      item.filePath
                        ? "Reveal file in Finder / Explorer"
                        : "Open output folder"
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-800/80 px-2.5 py-1 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-600 hover:bg-zinc-800"
                  >
                    <FolderOpen className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Reveal</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemove(item.id)}
                    title="Remove from list"
                    aria-label="Remove from list"
                    className="rounded-lg p-1.5 text-zinc-500 transition-colors hover:bg-zinc-800 hover:text-zinc-200"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Badges + Live stats */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="rounded-md border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[11px] font-medium text-zinc-300">
                {formatBadgeLabel(item)}
              </span>

              <span
                className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium ${stage.classes}`}
              >
                {stage.spinning ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : item.status === "completed" ? (
                  <CheckCircle2 className="h-3 w-3" />
                ) : item.status === "error" ? (
                  <XCircle className="h-3 w-3" />
                ) : null}
                {stage.label}
              </span>

              {item.playlistIndex != null && item.playlistCount != null ? (
                <span className="tabular-nums inline-flex items-center gap-1 rounded-md border border-rose-500/25 bg-rose-500/10 px-1.5 py-0.5 text-[11px] font-medium text-rose-300">
                  <ListMusic className="h-3 w-3" />
                  Track {item.playlistIndex}/{item.playlistCount}
                </span>
              ) : item.request.downloadPlaylist ? (
                <span className="inline-flex items-center gap-1 rounded-md border border-zinc-800 bg-zinc-950 px-1.5 py-0.5 text-[11px] text-zinc-400">
                  <ListMusic className="h-3 w-3" />
                  Playlist
                </span>
              ) : null}
            </div>

            {/* Tabular stats */}
            {(isActive || item.status === "completed") && (
              <div className="tabular-nums flex flex-wrap items-center gap-2.5 text-[11px] text-zinc-400">
                {item.totalSize && <span>{item.totalSize}</span>}
                {item.speed && isActive && (
                  <span className="text-zinc-300">{item.speed}</span>
                )}
                {item.eta && isActive && <span>ETA {item.eta}</span>}
                <span className="font-semibold text-zinc-200">
                  {clampedPercent.toFixed(item.status === "completed" ? 0 : 1)}%
                </span>
              </div>
            )}
          </div>

          {/* Progress Bar */}
          {item.status !== "cancelled" && item.status !== "error" && (
            <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-zinc-800/90">
              {isIndeterminate && clampedPercent === 0 ? (
                <div className="animate-indeterminate h-full w-1/3 rounded-full bg-rose-500/80" />
              ) : (
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ease-out ${
                    item.status === "completed"
                      ? "bg-emerald-500"
                      : item.status === "processing"
                        ? "bg-violet-500"
                        : "bg-rose-500"
                  }`}
                  style={{ width: `${clampedPercent}%` }}
                />
              )}
            </div>
          )}

          {/* Error Panel */}
          {item.status === "error" && item.error && (
            <div className="mt-2 rounded-lg border border-red-500/30 bg-red-950/25 p-2.5 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
                  <div className="space-y-0.5">
                    <p className="font-medium text-red-200">
                      {item.error.message}
                    </p>
                    {item.error.hint && (
                      <p className="text-red-300/80">{item.error.hint}</p>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={handleCopyError}
                    className="inline-flex items-center gap-1 rounded border border-red-500/25 bg-red-500/10 px-2 py-0.5 text-[11px] text-red-200 hover:bg-red-500/20"
                  >
                    {copiedError ? (
                      <>
                        <Check className="h-3 w-3" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        Copy Error
                      </>
                    )}
                  </button>
                  {item.error.details && (
                    <button
                      type="button"
                      onClick={() => setShowRawDetails((v) => !v)}
                      className="inline-flex items-center gap-1 rounded border border-red-500/25 bg-red-500/10 px-2 py-0.5 text-[11px] text-red-200 hover:bg-red-500/20"
                    >
                      {showRawDetails ? (
                        <>
                          Hide <ChevronUp className="h-3 w-3" />
                        </>
                      ) : (
                        <>
                          Details <ChevronDown className="h-3 w-3" />
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>

              {showRawDetails && item.error.details && (
                <pre className="mt-2 max-h-44 overflow-auto rounded-md border border-red-500/20 bg-zinc-950/90 p-2 font-mono text-[11px] whitespace-pre-wrap text-zinc-300">
                  {item.error.details}
                </pre>
              )}
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

export function DownloadQueue({
  items,
  onCancel,
  onRetry,
  onRemove,
  onClearCompleted,
}: DownloadQueueProps) {
  const activeCount = items.filter((i) => ACTIVE_STATUSES.has(i.status)).length;
  const completedCount = items.filter((i) => i.status === "completed").length;

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between px-1">
        <div className="flex items-center gap-2.5">
          <h2 className="text-sm font-semibold text-zinc-200">
            Download Queue
          </h2>
          <span className="tabular-nums rounded-full border border-zinc-800 bg-zinc-900 px-2 py-0.5 text-[11px] font-medium text-zinc-400">
            {activeCount > 0
              ? `${activeCount} active · ${items.length} total`
              : `${items.length} ${items.length === 1 ? "item" : "items"}`}
          </span>
        </div>

        <button
          type="button"
          onClick={onClearCompleted}
          disabled={completedCount === 0}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800 bg-zinc-900/80 px-2.5 py-1 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-700 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
        >
          Clear Completed
        </button>
      </div>

      {items.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-800/90 bg-zinc-900/30 px-6 py-12 text-center">
          <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900 text-zinc-400">
            <Globe className="h-5 w-5 text-rose-400" />
          </div>
          <p className="text-sm font-medium text-zinc-200">
            Ready to download audio or video
          </p>
          <p className="mt-1 max-w-md text-xs leading-relaxed text-zinc-500">
            Supports YouTube, SoundCloud, Bandcamp, Vimeo, and 1,000+ other
            sites powered by <span className="text-zinc-300">yt-dlp</span>.
            Paste a link above to inspect or start downloading right away.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {items.map((item) => (
            <DownloadCard
              key={item.id}
              item={item}
              onCancel={onCancel}
              onRetry={onRetry}
              onRemove={onRemove}
            />
          ))}
        </div>
      )}
    </section>
  );
}
