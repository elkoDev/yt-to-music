import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import { openPath, revealItemInDir } from "@tauri-apps/plugin-opener";
import type {
  AppErrorPayload,
  DependencyStatus,
  DownloadCancelledEvent,
  DownloadCompleteEvent,
  DownloadErrorEvent,
  DownloadProgressEvent,
  DownloadRequest,
  MediaInfo,
} from "../types";

export async function checkDependencies(params?: {
  customYtdlpPath?: string;
  customFfmpegPath?: string;
}): Promise<DependencyStatus> {
  return invoke<DependencyStatus>("check_dependencies", {
    customYtdlpPath: params?.customYtdlpPath || undefined,
    customFfmpegPath: params?.customFfmpegPath || undefined,
  });
}

export async function getDefaultOutputDir(): Promise<string> {
  return invoke<string>("get_default_output_dir", {});
}

export async function fetchMediaInfo(params: {
  url: string;
  customYtdlpPath?: string;
  cookiesFromBrowser?: string;
}): Promise<MediaInfo> {
  return invoke<MediaInfo>("fetch_media_info", {
    url: params.url,
    customYtdlpPath: params.customYtdlpPath || undefined,
    cookiesFromBrowser: params.cookiesFromBrowser || undefined,
  });
}

export async function startDownload(request: DownloadRequest): Promise<string> {
  return invoke<string>("start_download", { request });
}

export async function cancelDownload(id: string): Promise<void> {
  return invoke<void>("cancel_download", { id });
}

export async function setMaxConcurrent(limit: number): Promise<void> {
  return invoke<void>("set_max_concurrent", { limit });
}

export function onDownloadProgress(
  handler: (payload: DownloadProgressEvent) => void
): Promise<UnlistenFn> {
  return listen<DownloadProgressEvent>("download:progress", (event) => {
    handler(event.payload);
  });
}

export function onDownloadComplete(
  handler: (payload: DownloadCompleteEvent) => void
): Promise<UnlistenFn> {
  return listen<DownloadCompleteEvent>("download:complete", (event) => {
    handler(event.payload);
  });
}

export function onDownloadError(
  handler: (payload: DownloadErrorEvent) => void
): Promise<UnlistenFn> {
  return listen<DownloadErrorEvent>("download:error", (event) => {
    handler(event.payload);
  });
}

export function onDownloadCancelled(
  handler: (payload: DownloadCancelledEvent) => void
): Promise<UnlistenFn> {
  return listen<DownloadCancelledEvent>("download:cancelled", (event) => {
    handler(event.payload);
  });
}

export async function pickFolder(defaultPath?: string): Promise<string | null> {
  const result = await open({
    directory: true,
    multiple: false,
    defaultPath: defaultPath || undefined,
  });
  return typeof result === "string" ? result : null;
}

export async function pickFile(
  title?: string,
  defaultPath?: string
): Promise<string | null> {
  const result = await open({
    directory: false,
    multiple: false,
    title,
    defaultPath: defaultPath || undefined,
  });
  return typeof result === "string" ? result : null;
}

export async function openFolder(path: string): Promise<void> {
  if (!path) return;
  await openPath(path);
}

export async function revealOrOpen(
  filePath: string | undefined,
  outputDir: string
): Promise<void> {
  if (filePath) {
    try {
      await revealItemInDir(filePath);
      return;
    } catch {
      // Fall back to opening the output directory below
    }
  }
  if (outputDir) {
    await openPath(outputDir);
  }
}

export function normalizeAppError(err: unknown): AppErrorPayload {
  if (err && typeof err === "object") {
    const candidate = err as Partial<AppErrorPayload>;
    if (typeof candidate.message === "string") {
      return {
        code: typeof candidate.code === "string" ? candidate.code : "UNKNOWN_ERROR",
        message: candidate.message,
        details: typeof candidate.details === "string" ? candidate.details : undefined,
        hint: typeof candidate.hint === "string" ? candidate.hint : undefined,
      };
    }
  }

  if (typeof err === "string") {
    try {
      const parsed = JSON.parse(err) as Partial<AppErrorPayload>;
      if (parsed && typeof parsed.message === "string") {
        return {
          code: typeof parsed.code === "string" ? parsed.code : "UNKNOWN_ERROR",
          message: parsed.message,
          details: typeof parsed.details === "string" ? parsed.details : undefined,
          hint: typeof parsed.hint === "string" ? parsed.hint : undefined,
        };
      }
    } catch {
      // Not JSON, fall through
    }
    return {
      code: "ERROR",
      message: err,
    };
  }

  if (err instanceof Error) {
    return {
      code: "ERROR",
      message: err.message,
    };
  }

  return {
    code: "UNKNOWN_ERROR",
    message: "An unexpected error occurred.",
  };
}

export function formatDuration(seconds?: number): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) {
    return "--:--";
  }
  const totalSeconds = Math.floor(seconds);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;

  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function isLikelyUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return false;
    }
    return parsed.hostname.includes(".") || parsed.hostname === "localhost";
  } catch {
    return false;
  }
}
