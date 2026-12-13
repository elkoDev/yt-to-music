import {
  AlertTriangle,
  CheckCircle2,
  Disc3,
  Loader2,
  Settings,
} from "lucide-react";
import type { BinaryInfo, DependencyStatus } from "../types";

interface HeaderProps {
  dependencies: DependencyStatus | null;
  checkingDeps: boolean;
  onOpenSettings: () => void;
}

function DependencyPill({
  label,
  info,
  checking,
  onClick,
}: {
  label: string;
  info?: BinaryInfo;
  checking: boolean;
  onClick: () => void;
}) {
  const found = info?.found ?? false;
  const tooltip = checking
    ? `Checking ${label}...`
    : found
      ? `${label}${info?.version ? ` ${info.version}` : ""}${
          info?.path ? ` (${info.path})` : ""
        }`
      : `${label} not found — click to configure`;

  return (
    <button
      type="button"
      onClick={onClick}
      title={tooltip}
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
        checking
          ? "border-zinc-800 bg-zinc-900/80 text-zinc-400 hover:border-zinc-700"
          : found
            ? "border-emerald-500/25 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/15"
            : "border-amber-500/35 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20"
      }`}
    >
      {checking ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin text-zinc-400" />
      ) : found ? (
        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
      ) : (
        <AlertTriangle className="h-3.5 w-3.5 text-amber-400" />
      )}
      <span>{label}</span>
    </button>
  );
}

export function Header({
  dependencies,
  checkingDeps,
  onOpenSettings,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-zinc-800/80 bg-zinc-950/85 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-4xl items-center justify-between gap-3 px-4 sm:px-6">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-rose-500/30 bg-rose-500/15 text-rose-400 shadow-sm shadow-rose-950/30">
            <Disc3 className="h-4.5 w-4.5" />
          </div>
          <div className="flex flex-col">
            <h1 className="text-sm font-semibold tracking-tight text-zinc-100">
              YT to Music
            </h1>
            <p className="hidden text-[11px] leading-none text-zinc-500 sm:block">
              Audio &amp; video downloader
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5">
            <DependencyPill
              label="yt-dlp"
              info={dependencies?.ytdlp}
              checking={checkingDeps}
              onClick={onOpenSettings}
            />
            <DependencyPill
              label="ffmpeg"
              info={dependencies?.ffmpeg}
              checking={checkingDeps}
              onClick={onOpenSettings}
            />
          </div>

          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Open settings"
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-800/80 bg-zinc-900/90 px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:border-zinc-700 hover:bg-zinc-800"
          >
            <Settings className="h-3.5 w-3.5 text-zinc-400" />
            <span className="hidden sm:inline">Settings</span>
          </button>
        </div>
      </div>
    </header>
  );
}
