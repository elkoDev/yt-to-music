import { useState, type FormEvent } from "react";
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Clock,
  Copy,
  Download,
  Link2,
  ListMusic,
  Loader2,
  Music,
  Search,
  User,
  X,
} from "lucide-react";
import { formatDuration, isLikelyUrl } from "../lib/tauri";
import type { AppErrorPayload, MediaInfo } from "../types";

interface UrlInputPanelProps {
  url: string;
  onUrlChange: (value: string) => void;
  mediaInfo: MediaInfo | null;
  inspectedUrl: string | null;
  inspecting: boolean;
  inspectError: AppErrorPayload | null;
  onInspect: (url: string) => Promise<MediaInfo | null>;
  onClearInspect: () => void;
  onDownload: (url: string, preview?: MediaInfo | null) => Promise<void>;
}

export function UrlInputPanel({
  url,
  onUrlChange,
  mediaInfo,
  inspectedUrl,
  inspecting,
  inspectError,
  onInspect,
  onClearInspect,
  onDownload,
}: UrlInputPanelProps) {
  const [validationError, setValidationError] = useState<string | null>(null);
  const [showErrorDetails, setShowErrorDetails] = useState(false);
  const [copiedError, setCopiedError] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  const trimmedUrl = url.trim();
  const hasMatchingPreview = Boolean(
    mediaInfo && inspectedUrl && inspectedUrl === trimmedUrl
  );

  const validateUrl = (value: string): string | null => {
    if (!value.trim()) {
      return "Paste a media or playlist URL to inspect or download.";
    }
    if (!isLikelyUrl(value)) {
      return "Please enter a valid http:// or https:// URL.";
    }
    return null;
  };

  const handleInputChange = (value: string) => {
    onUrlChange(value);
    if (validationError) setValidationError(null);
    setImgFailed(false);
  };

  const handlePaste = async () => {
    try {
      const clip = await navigator.clipboard.readText();
      if (clip) {
        const cleaned = clip.trim();
        handleInputChange(cleaned);
        setShowErrorDetails(false);
      }
    } catch {
      setValidationError(
        "Clipboard access was blocked. Paste directly into the field with Cmd/Ctrl+V."
      );
    }
  };

  const handleClear = () => {
    onUrlChange("");
    setValidationError(null);
    setShowErrorDetails(false);
    setImgFailed(false);
    onClearInspect();
  };

  const handleInspect = async () => {
    const err = validateUrl(url);
    if (err) {
      setValidationError(err);
      return;
    }
    setValidationError(null);
    setShowErrorDetails(false);
    setImgFailed(false);
    await onInspect(trimmedUrl);
  };

  const handleDownloadClick = async () => {
    const err = validateUrl(url);
    if (err) {
      setValidationError(err);
      return;
    }
    setValidationError(null);
    await onDownload(trimmedUrl, hasMatchingPreview ? mediaInfo : null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (hasMatchingPreview) {
      await handleDownloadClick();
    } else {
      await handleInspect();
    }
  };

  const handleCopyInspectError = async () => {
    if (!inspectError) return;
    const text = [
      `${inspectError.code}: ${inspectError.message}`,
      inspectError.hint ? `Hint: ${inspectError.hint}` : "",
      inspectError.details ? `\nDetails:\n${inspectError.details}` : "",
    ]
      .filter(Boolean)
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setCopiedError(true);
      setTimeout(() => setCopiedError(false), 1800);
    } catch {
      // Ignore clipboard error
    }
  };

  return (
    <section className="rounded-2xl border border-zinc-800/80 bg-zinc-900/60 p-4 shadow-lg shadow-black/20">
      <form onSubmit={handleSubmit} className="space-y-2.5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex flex-1 items-center">
            <Link2 className="pointer-events-none absolute left-3.5 h-4 w-4 text-zinc-500" />
            <input
              type="url"
              value={url}
              onChange={(e) => handleInputChange(e.target.value)}
              placeholder="Paste YouTube, SoundCloud, Bandcamp, or playlist URL..."
              aria-label="Media URL"
              spellCheck={false}
              autoComplete="off"
              className="h-11 w-full rounded-xl border border-zinc-800 bg-zinc-950/90 pl-10 pr-20 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-rose-500/70 focus:outline-none focus:ring-2 focus:ring-rose-500/20"
            />
            <div className="absolute right-2 flex items-center gap-1">
              {url && (
                <button
                  type="button"
                  onClick={handleClear}
                  title="Clear URL"
                  aria-label="Clear URL"
                  className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-200"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
              <button
                type="button"
                onClick={handlePaste}
                title="Paste from clipboard"
                className="inline-flex items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2 py-1 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-700 hover:bg-zinc-800 hover:text-white"
              >
                <ClipboardPaste className="h-3.5 w-3.5" />
                <span className="hidden xs:inline">Paste</span>
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleInspect}
              disabled={inspecting || !trimmedUrl}
              title="Fetch title, thumbnail, and playlist info"
              className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border border-zinc-700/80 bg-zinc-800/80 px-3.5 text-sm font-medium text-zinc-200 transition-colors hover:border-zinc-600 hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-45 sm:flex-none"
            >
              {inspecting ? (
                <Loader2 className="h-4 w-4 animate-spin text-zinc-300" />
              ) : (
                <Search className="h-4 w-4 text-zinc-400" />
              )}
              <span>{inspecting ? "Inspecting..." : "Inspect"}</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadClick}
              disabled={!trimmedUrl}
              title="Queue download immediately with current options"
              className="inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-rose-500 px-4 text-sm font-semibold text-white shadow-sm shadow-rose-950/50 transition-colors hover:bg-rose-400 active:bg-rose-600 disabled:cursor-not-allowed disabled:opacity-45 sm:flex-none"
            >
              <Download className="h-4 w-4" />
              <span>Download</span>
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between text-[11px] text-zinc-500">
          <span>
            {hasMatchingPreview
              ? "Preview ready — press Enter or click Download to add to queue."
              : "Press Enter to inspect metadata, or click Download to queue immediately."}
          </span>
        </div>
      </form>

      {validationError && (
        <div className="mt-3 flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
          <AlertCircle className="h-4 w-4 shrink-0 text-amber-400" />
          <span>{validationError}</span>
        </div>
      )}

      {inspectError && (
        <div className="mt-3 rounded-xl border border-rose-500/30 bg-rose-950/30 p-3 text-xs">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
              <div className="space-y-1">
                <p className="font-medium text-rose-200">
                  {inspectError.message}
                </p>
                {inspectError.hint && (
                  <p className="text-rose-300/80">{inspectError.hint}</p>
                )}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={handleCopyInspectError}
                className="inline-flex items-center gap-1 rounded-md border border-rose-500/25 bg-rose-500/10 px-2 py-1 text-[11px] text-rose-200 hover:bg-rose-500/20"
              >
                {copiedError ? (
                  <>
                    <Check className="h-3 w-3" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    Copy
                  </>
                )}
              </button>
              {inspectError.details && (
                <button
                  type="button"
                  onClick={() => setShowErrorDetails((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-md border border-rose-500/25 bg-rose-500/10 px-2 py-1 text-[11px] text-rose-200 hover:bg-rose-500/20"
                >
                  {showErrorDetails ? (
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
          {showErrorDetails && inspectError.details && (
            <pre className="mt-2.5 max-h-40 overflow-auto rounded-lg border border-rose-500/20 bg-zinc-950/90 p-2.5 font-mono text-[11px] whitespace-pre-wrap text-zinc-300">
              {inspectError.details}
            </pre>
          )}
        </div>
      )}

      {mediaInfo && (
        <div className="mt-3.5 flex flex-col gap-3.5 rounded-xl border border-zinc-800/90 bg-zinc-950/75 p-3 sm:flex-row sm:items-center">
          <div className="relative h-28 w-full shrink-0 overflow-hidden rounded-lg border border-zinc-800 bg-zinc-900 sm:h-20 sm:w-36">
            {mediaInfo.thumbnail && !imgFailed ? (
              <img
                src={mediaInfo.thumbnail}
                alt={mediaInfo.title}
                onError={() => setImgFailed(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-zinc-600">
                <Music className="h-7 w-7" />
              </div>
            )}
            {mediaInfo.duration != null && (
              <span className="tabular-nums absolute right-1.5 bottom-1.5 inline-flex items-center gap-1 rounded bg-black/80 px-1.5 py-0.5 text-[11px] font-medium text-zinc-100 backdrop-blur-xs">
                <Clock className="h-2.5 w-2.5 text-zinc-400" />
                {formatDuration(mediaInfo.duration)}
              </span>
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {mediaInfo.extractor && (
                <span className="rounded-md border border-zinc-700/80 bg-zinc-800/80 px-1.5 py-0.5 text-[10px] font-medium tracking-wide text-zinc-300 uppercase">
                  {mediaInfo.extractor}
                </span>
              )}
              {mediaInfo.isPlaylist && (
                <span className="inline-flex items-center gap-1 rounded-md border border-rose-500/30 bg-rose-500/15 px-1.5 py-0.5 text-[11px] font-medium text-rose-300">
                  <ListMusic className="h-3 w-3" />
                  Playlist · {mediaInfo.entryCount ?? "?"}{" "}
                  {mediaInfo.entryCount === 1 ? "item" : "items"}
                </span>
              )}
            </div>

            <h2
              className="line-clamp-2 text-sm font-semibold text-zinc-100"
              title={mediaInfo.title}
            >
              {mediaInfo.title}
            </h2>

            {mediaInfo.uploader && (
              <p className="flex items-center gap-1.5 truncate text-xs text-zinc-400">
                <User className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                <span className="truncate">{mediaInfo.uploader}</span>
              </p>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:flex-col sm:items-stretch">
            <button
              type="button"
              onClick={() =>
                onDownload(mediaInfo.webpageUrl || trimmedUrl, mediaInfo)
              }
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-rose-500 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-rose-400"
            >
              <Download className="h-3.5 w-3.5" />
              Download Now
            </button>
            <button
              type="button"
              onClick={onClearInspect}
              className="inline-flex items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-200"
            >
              Clear
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
