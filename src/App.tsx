import { useState } from "react";
import {
  AlertTriangle,
  Check,
  Copy,
  Loader2,
  RefreshCw,
  Settings,
  X,
} from "lucide-react";
import { DownloadQueue } from "./components/DownloadQueue";
import { Header } from "./components/Header";
import { OptionsBar } from "./components/OptionsBar";
import { SettingsModal } from "./components/SettingsModal";
import { UrlInputPanel } from "./components/UrlInputPanel";
import { useDownloads } from "./hooks/useDownloads";
import type { DependencyStatus } from "./types";

function getInstallCommand(deps: DependencyStatus): string {
  if (deps.platform === "macos") {
    return "brew install yt-dlp ffmpeg";
  }
  if (deps.platform === "windows") {
    return "winget install yt-dlp.yt-dlp Gyan.FFmpeg";
  }
  return deps.installHint || "sudo apt install yt-dlp ffmpeg";
}

export function App() {
  const {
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
  } = useDownloads();

  const [url, setUrl] = useState("");
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [copiedBannerCmd, setCopiedBannerCmd] = useState(false);

  const missingYtdlp = dependencies ? !dependencies.ytdlp.found : false;
  const missingFfmpeg = dependencies ? !dependencies.ffmpeg.found : false;
  const hasMissingDep = missingYtdlp || missingFfmpeg;

  const missingNames = [
    missingYtdlp ? "yt-dlp" : null,
    missingFfmpeg ? "ffmpeg" : null,
  ]
    .filter(Boolean)
    .join(" and ");

  const installCmd = dependencies ? getInstallCommand(dependencies) : "";

  const handleCopyInstallCmd = async () => {
    if (!installCmd) return;
    try {
      await navigator.clipboard.writeText(installCmd);
      setCopiedBannerCmd(true);
      setTimeout(() => setCopiedBannerCmd(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100">
      <Header
        dependencies={dependencies}
        checkingDeps={checkingDeps}
        onOpenSettings={() => setIsSettingsOpen(true)}
      />

      <main className="mx-auto max-w-4xl space-y-4 px-4 py-6 sm:px-6">
        {hasMissingDep && !bannerDismissed && dependencies && (
          <div className="rounded-2xl border border-amber-500/35 bg-amber-500/10 p-4 text-xs">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3">
                <AlertTriangle className="mt-0.5 h-4.5 w-4.5 shrink-0 text-amber-400" />
                <div className="space-y-2">
                  <div>
                    <p className="text-sm font-semibold text-amber-200">
                      Missing required{" "}
                      {missingYtdlp && missingFfmpeg
                        ? "dependencies"
                        : "dependency"}
                      : {missingNames}
                    </p>
                    <p className="mt-0.5 text-amber-200/80">
                      {missingYtdlp
                        ? "yt-dlp is required to inspect links and download media. "
                        : ""}
                      {missingFfmpeg
                        ? "ffmpeg is required for audio conversion, HD video merging, and metadata/cover embedding."
                        : ""}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex items-center gap-2 rounded-lg border border-amber-500/25 bg-zinc-950/80 px-2.5 py-1.5">
                      <code className="font-mono text-[11px] text-zinc-100">
                        {installCmd}
                      </code>
                      <button
                        type="button"
                        onClick={handleCopyInstallCmd}
                        className="inline-flex items-center gap-1 rounded border border-zinc-700 bg-zinc-800 px-1.5 py-0.5 text-[11px] text-zinc-200 hover:bg-zinc-700"
                      >
                        {copiedBannerCmd ? (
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

                    <button
                      type="button"
                      onClick={() => refreshDependencies()}
                      disabled={checkingDeps}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/15 px-2.5 py-1.5 font-medium text-amber-100 transition-colors hover:bg-amber-500/25 disabled:opacity-50"
                    >
                      {checkingDeps ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="h-3.5 w-3.5" />
                      )}
                      Re-check
                    </button>

                    <button
                      type="button"
                      onClick={() => setIsSettingsOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700/80 bg-zinc-900/90 px-2.5 py-1.5 font-medium text-zinc-200 transition-colors hover:bg-zinc-800"
                    >
                      <Settings className="h-3.5 w-3.5" />
                      Custom Paths
                    </button>
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setBannerDismissed(true)}
                aria-label="Dismiss dependency warning"
                className="rounded-lg p-1 text-amber-300/70 transition-colors hover:bg-amber-500/20 hover:text-amber-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        <UrlInputPanel
          url={url}
          onUrlChange={setUrl}
          mediaInfo={mediaInfo}
          inspectedUrl={inspectedUrl}
          inspecting={inspecting}
          inspectError={inspectError}
          onInspect={inspectUrl}
          onClearInspect={clearInspect}
          onDownload={startDownload}
        />

        <OptionsBar settings={settings} onUpdateSettings={updateSettings} />

        <DownloadQueue
          items={items}
          onCancel={cancelDownload}
          onRetry={retryDownload}
          onRemove={removeItem}
          onClearCompleted={clearCompleted}
        />
      </main>

      <SettingsModal
        open={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        settings={settings}
        onUpdateSettings={updateSettings}
        dependencies={dependencies}
        checkingDeps={checkingDeps}
        onRefreshDependencies={refreshDependencies}
      />
    </div>
  );
}

export default App;
