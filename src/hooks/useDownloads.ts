import { useCallback, useEffect, useRef, useState } from "react";
import {
  cancelDownload as invokeCancelDownload,
  checkDependencies,
  fetchMediaInfo,
  getDefaultOutputDir,
  normalizeAppError,
  onDownloadCancelled,
  onDownloadComplete,
  onDownloadError,
  onDownloadProgress,
  setMaxConcurrent as invokeSetMaxConcurrent,
  startDownload as invokeStartDownload,
} from "../lib/tauri";
import type {
  AppErrorPayload,
  AudioFormat,
  AudioQuality,
  DependencyStatus,
  DownloadCancelledEvent,
  DownloadCompleteEvent,
  DownloadErrorEvent,
  DownloadMode,
  DownloadProgressEvent,
  DownloadRequest,
  MediaInfo,
  VideoFormat,
  VideoResolution,
} from "../types";

export const SETTINGS_STORAGE_KEY = "yt-to-music:settings:v1";

export interface AppSettings {
  mode: DownloadMode;
  audioFormat: AudioFormat;
  audioQuality: AudioQuality;
  videoResolution: VideoResolution;
  videoFormat: VideoFormat;
  outputDir: string;
  embedMetadata: boolean;
  embedThumbnail: boolean;
  downloadPlaylist: boolean;
  cookiesFromBrowser: string;
  customYtdlpPath: string;
  customFfmpegPath: string;
  extraArgs: string;
  maxConcurrent: number;
}

export type DownloadStatus =
  | "queued"
  | "fetching"
  | "downloading"
  | "processing"
  | "completed"
  | "error"
  | "cancelled";

export interface DownloadItem {
  id: string;
  status: DownloadStatus;
  percent: number;
  speed?: string;
  eta?: string;
  totalSize?: string;
  currentItemTitle?: string;
  playlistIndex?: number;
  playlistCount?: number;
  filePath?: string;
  outputDir: string;
  error?: AppErrorPayload;
  request: DownloadRequest;
  createdAt: number;
  mediaTitle?: string;
  thumbnail?: string;
  uploader?: string;
}

const DEFAULT_SETTINGS: AppSettings = {
  mode: "audio",
  audioFormat: "mp3",
  audioQuality: "0",
  videoResolution: "1080",
  videoFormat: "mp4",
  outputDir: "",
  embedMetadata: true,
  embedThumbnail: true,
  downloadPlaylist: false,
  cookiesFromBrowser: "",
  customYtdlpPath: "",
  customFfmpegPath: "",
  extraArgs: "",
  maxConcurrent: 3,
};

function loadInitialSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const maxConcurrent =
      typeof parsed.maxConcurrent === "number" &&
      Number.isFinite(parsed.maxConcurrent)
        ? Math.min(5, Math.max(1, Math.round(parsed.maxConcurrent)))
        : DEFAULT_SETTINGS.maxConcurrent;

    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      maxConcurrent,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

type BufferedEvent =
  | { type: "progress"; payload: DownloadProgressEvent }
  | { type: "complete"; payload: DownloadCompleteEvent }
  | { type: "error"; payload: DownloadErrorEvent }
  | { type: "cancelled"; payload: DownloadCancelledEvent };

function applyProgressToItem(
  item: DownloadItem,
  event: DownloadProgressEvent
): DownloadItem {
  if (
    item.status === "completed" ||
    item.status === "error" ||
    item.status === "cancelled"
  ) {
    return item;
  }
  return {
    ...item,
    status: event.stage,
    percent: Number.isFinite(event.percent)
      ? Math.max(0, Math.min(100, event.percent))
      : item.percent,
    speed: event.speed ?? item.speed,
    eta: event.eta ?? item.eta,
    totalSize: event.totalSize ?? item.totalSize,
    currentItemTitle: event.currentItemTitle ?? item.currentItemTitle,
    playlistIndex: event.playlistIndex ?? item.playlistIndex,
    playlistCount: event.playlistCount ?? item.playlistCount,
  };
}

function applyCompleteToItem(
  item: DownloadItem,
  event: DownloadCompleteEvent
): DownloadItem {
  return {
    ...item,
    status: "completed",
    percent: 100,
    filePath: event.filePath ?? item.filePath,
    outputDir: event.outputDir || item.outputDir,
    speed: undefined,
    eta: undefined,
    error: undefined,
  };
}

function applyErrorToItem(
  item: DownloadItem,
  event: DownloadErrorEvent
): DownloadItem {
  return {
    ...item,
    status: "error",
    error: event.error,
    speed: undefined,
    eta: undefined,
  };
}

function applyCancelledToItem(item: DownloadItem): DownloadItem {
  return {
    ...item,
    status: "cancelled",
    speed: undefined,
    eta: undefined,
  };
}

export function useDownloads() {
  const [settings, setSettings] = useState<AppSettings>(loadInitialSettings);
  const [dependencies, setDependencies] = useState<DependencyStatus | null>(
    null
  );
  const [checkingDeps, setCheckingDeps] = useState<boolean>(true);

  const [mediaInfo, setMediaInfo] = useState<MediaInfo | null>(null);
  const [inspectedUrl, setInspectedUrl] = useState<string | null>(null);
  const [inspecting, setInspecting] = useState<boolean>(false);
  const [inspectError, setInspectError] = useState<AppErrorPayload | null>(
    null
  );

  const [items, setItems] = useState<DownloadItem[]>([]);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const pendingEventsRef = useRef<Map<string, BufferedEvent[]>>(new Map());
  const inspectRequestIdRef = useRef(0);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next: AppSettings = { ...prev, ...patch };
      if (typeof next.maxConcurrent === "number") {
        next.maxConcurrent = Math.min(
          5,
          Math.max(1, Math.round(next.maxConcurrent))
        );
      }
      return next;
    });
  }, []);

  // Persist settings to localStorage
  useEffect(() => {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota errors
    }
  }, [settings]);

  // Initialize default output directory if missing
  useEffect(() => {
    if (settingsRef.current.outputDir) return;
    let active = true;
    getDefaultOutputDir()
      .then((dir) => {
        if (active && dir) {
          setSettings((prev) =>
            prev.outputDir ? prev : { ...prev, outputDir: dir }
          );
        }
      })
      .catch(() => {
        // Backend unavailable in non-Tauri browser preview
      });
    return () => {
      active = false;
    };
  }, []);

  // Sync maxConcurrent setting with backend
  useEffect(() => {
    invokeSetMaxConcurrent(settings.maxConcurrent).catch(() => {
      // Ignore if backend not ready
    });
  }, [settings.maxConcurrent]);

  const refreshDependencies = useCallback(
    async (overrides?: {
      customYtdlpPath?: string;
      customFfmpegPath?: string;
    }) => {
      setCheckingDeps(true);
      try {
        const current = settingsRef.current;
        const status = await checkDependencies({
          customYtdlpPath:
            overrides?.customYtdlpPath ??
            (current.customYtdlpPath.trim() || undefined),
          customFfmpegPath:
            overrides?.customFfmpegPath ??
            (current.customFfmpegPath.trim() || undefined),
        });
        setDependencies(status);
      } catch {
        // Leave existing status if check itself fails
      } finally {
        setCheckingDeps(false);
      }
    },
    []
  );

  // Check dependencies on mount and whenever custom binary paths change
  useEffect(() => {
    refreshDependencies({
      customYtdlpPath: settings.customYtdlpPath.trim() || undefined,
      customFfmpegPath: settings.customFfmpegPath.trim() || undefined,
    });
  }, [
    settings.customYtdlpPath,
    settings.customFfmpegPath,
    refreshDependencies,
  ]);

  // Subscribe to Tauri download lifecycle events
  useEffect(() => {
    let mounted = true;
    const unlisteners: Array<() => void> = [];

    const bufferOrApply = (
      id: string,
      buffered: BufferedEvent,
      updater: (item: DownloadItem) => DownloadItem
    ) => {
      setItems((prev) => {
        const index = prev.findIndex((item) => item.id === id);
        if (index === -1) {
          const queue = pendingEventsRef.current.get(id) ?? [];
          queue.push(buffered);
          pendingEventsRef.current.set(id, queue);
          return prev;
        }
        const next = [...prev];
        next[index] = updater(next[index]);
        return next;
      });
    };

    async function subscribe() {
      try {
        const results = await Promise.all([
          onDownloadProgress((payload) => {
            if (!mounted) return;
            bufferOrApply(
              payload.id,
              { type: "progress", payload },
              (item) => applyProgressToItem(item, payload)
            );
          }),
          onDownloadComplete((payload) => {
            if (!mounted) return;
            bufferOrApply(
              payload.id,
              { type: "complete", payload },
              (item) => applyCompleteToItem(item, payload)
            );
          }),
          onDownloadError((payload) => {
            if (!mounted) return;
            bufferOrApply(
              payload.id,
              { type: "error", payload },
              (item) => applyErrorToItem(item, payload)
            );
          }),
          onDownloadCancelled((payload) => {
            if (!mounted) return;
            bufferOrApply(
              payload.id,
              { type: "cancelled", payload },
              (item) => applyCancelledToItem(item)
            );
          }),
        ]);

        if (!mounted) {
          results.forEach((fn) => fn());
          return;
        }
        unlisteners.push(...results);
      } catch {
        // Running outside Tauri runtime
      }
    }

    subscribe();

    return () => {
      mounted = false;
      unlisteners.forEach((fn) => fn());
    };
  }, []);

  const clearInspect = useCallback(() => {
    inspectRequestIdRef.current += 1;
    setMediaInfo(null);
    setInspectedUrl(null);
    setInspectError(null);
    setInspecting(false);
  }, []);

  const inspectUrl = useCallback(
    async (rawUrl: string): Promise<MediaInfo | null> => {
      const url = rawUrl.trim();
      if (!url) return null;

      const reqId = ++inspectRequestIdRef.current;
      setInspecting(true);
      setInspectError(null);

      try {
        const current = settingsRef.current;
        const info = await fetchMediaInfo({
          url,
          customYtdlpPath: current.customYtdlpPath.trim() || undefined,
          cookiesFromBrowser: current.cookiesFromBrowser || undefined,
        });
        if (inspectRequestIdRef.current !== reqId) return null;
        setMediaInfo(info);
        setInspectedUrl(url);
        return info;
      } catch (err) {
        if (inspectRequestIdRef.current !== reqId) return null;
        setMediaInfo(null);
        setInspectedUrl(null);
        setInspectError(normalizeAppError(err));
        return null;
      } finally {
        if (inspectRequestIdRef.current === reqId) {
          setInspecting(false);
        }
      }
    },
    []
  );

  const enqueueRequest = useCallback(
    async (
      request: DownloadRequest,
      meta?: {
        mediaTitle?: string;
        thumbnail?: string;
        uploader?: string;
        replaceId?: string;
      }
    ) => {
      try {
        const id = await invokeStartDownload(request);

        let newItem: DownloadItem = {
          id,
          status: "queued",
          percent: 0,
          outputDir: request.outputDir,
          request,
          createdAt: Date.now(),
          mediaTitle: meta?.mediaTitle,
          thumbnail: meta?.thumbnail,
          uploader: meta?.uploader,
        };

        // Drain any events that arrived before start_download returned
        const buffered = pendingEventsRef.current.get(id);
        if (buffered && buffered.length > 0) {
          pendingEventsRef.current.delete(id);
          for (const ev of buffered) {
            if (ev.type === "progress") {
              newItem = applyProgressToItem(newItem, ev.payload);
            } else if (ev.type === "complete") {
              newItem = applyCompleteToItem(newItem, ev.payload);
            } else if (ev.type === "error") {
              newItem = applyErrorToItem(newItem, ev.payload);
            } else if (ev.type === "cancelled") {
              newItem = applyCancelledToItem(newItem);
            }
          }
        }

        setItems((prev) => {
          const filtered = meta?.replaceId
            ? prev.filter((item) => item.id !== meta.replaceId)
            : prev;
          return [newItem, ...filtered];
        });
      } catch (err) {
        const errorItem: DownloadItem = {
          id: meta?.replaceId ?? `local-err-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          status: "error",
          percent: 0,
          outputDir: request.outputDir,
          error: normalizeAppError(err),
          request,
          createdAt: Date.now(),
          mediaTitle: meta?.mediaTitle,
          thumbnail: meta?.thumbnail,
          uploader: meta?.uploader,
        };
        setItems((prev) => {
          const filtered = meta?.replaceId
            ? prev.filter((item) => item.id !== meta.replaceId)
            : prev;
          return [errorItem, ...filtered];
        });
      }
    },
    []
  );

  const startDownload = useCallback(
    async (rawUrl: string, preview?: MediaInfo | null) => {
      const url = rawUrl.trim();
      if (!url) return;

      const current = settingsRef.current;
      let outputDir = current.outputDir.trim();
      if (!outputDir) {
        try {
          outputDir = await getDefaultOutputDir();
          if (outputDir) {
            setSettings((prev) =>
              prev.outputDir ? prev : { ...prev, outputDir }
            );
          }
        } catch {
          // Proceed; backend will validate or resolve default
        }
      }

      const request: DownloadRequest = {
        url,
        mode: current.mode,
        audioFormat: current.audioFormat,
        audioQuality: current.audioQuality,
        videoResolution: current.videoResolution,
        videoFormat: current.videoFormat,
        outputDir,
        embedMetadata: current.embedMetadata,
        embedThumbnail: current.embedThumbnail,
        downloadPlaylist: current.downloadPlaylist,
        cookiesFromBrowser: current.cookiesFromBrowser || undefined,
        customYtdlpPath: current.customYtdlpPath.trim() || undefined,
        customFfmpegPath: current.customFfmpegPath.trim() || undefined,
        extraArgs: current.extraArgs.trim() || undefined,
      };

      const matchingPreview =
        preview && inspectedUrl === url ? preview : preview ?? undefined;

      await enqueueRequest(request, {
        mediaTitle: matchingPreview?.title,
        thumbnail: matchingPreview?.thumbnail,
        uploader: matchingPreview?.uploader,
      });
    },
    [enqueueRequest, inspectedUrl]
  );

  const cancelDownload = useCallback(async (id: string) => {
    try {
      await invokeCancelDownload(id);
    } catch {
      // If cancel fails because task already ended, leave status as-is
    }
  }, []);

  const retryDownload = useCallback(
    async (id: string) => {
      const target = items.find((item) => item.id === id);
      if (!target) return;

      const current = settingsRef.current;
      const updatedRequest: DownloadRequest = {
        ...target.request,
        outputDir: target.request.outputDir || current.outputDir,
        customYtdlpPath:
          current.customYtdlpPath.trim() || target.request.customYtdlpPath,
        customFfmpegPath:
          current.customFfmpegPath.trim() || target.request.customFfmpegPath,
        cookiesFromBrowser:
          current.cookiesFromBrowser || target.request.cookiesFromBrowser,
      };

      await enqueueRequest(updatedRequest, {
        mediaTitle: target.mediaTitle,
        thumbnail: target.thumbnail,
        uploader: target.uploader,
        replaceId: id,
      });
    },
    [items, enqueueRequest]
  );

  const removeItem = useCallback((id: string) => {
    pendingEventsRef.current.delete(id);
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const clearCompleted = useCallback(() => {
    setItems((prev) => prev.filter((item) => item.status !== "completed"));
  }, []);

  return {
    settings,
    updateSettings,
    dependencies,
    checkingDeps,
    refreshDependencies,
    mediaInfo,
    inspectedUrl,
    inspecting,
    inspectError,
    inspectUrl,
    clearInspect,
    items,
    startDownload,
    cancelDownload,
    retryDownload,
    removeItem,
    clearCompleted,
  };
}
