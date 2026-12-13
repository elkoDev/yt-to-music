export interface AppErrorPayload {
  code: string;
  message: string;
  details?: string;
  hint?: string;
}

export interface BinaryInfo {
  found: boolean;
  path?: string;
  version?: string;
}

export interface DependencyStatus {
  ytdlp: BinaryInfo;
  ffmpeg: BinaryInfo;
  platform: 'macos' | 'windows' | 'linux';
  installHint: string;
}

export interface MediaInfo {
  id: string;
  title: string;
  uploader?: string;
  duration?: number;
  thumbnail?: string;
  webpageUrl: string;
  isPlaylist: boolean;
  entryCount?: number;
  extractor?: string;
}

export type DownloadMode = 'audio' | 'video';
export type AudioFormat = 'mp3' | 'm4a' | 'flac' | 'opus' | 'wav';
export type AudioQuality = '0' | '320K' | '192K' | '128K';
export type VideoResolution = 'best' | '2160' | '1080' | '720' | '480';
export type VideoFormat = 'mp4' | 'mkv' | 'webm';

export interface DownloadRequest {
  url: string;
  mode: DownloadMode;
  audioFormat: AudioFormat;
  audioQuality: AudioQuality;
  videoResolution: VideoResolution;
  videoFormat: VideoFormat;
  outputDir: string;
  embedMetadata: boolean;
  embedThumbnail: boolean;
  downloadPlaylist: boolean;
  cookiesFromBrowser?: string;
  customYtdlpPath?: string;
  customFfmpegPath?: string;
  extraArgs?: string;
}

export interface DownloadProgressEvent {
  id: string;
  stage: 'fetching' | 'downloading' | 'processing';
  percent: number;
  speed?: string;
  eta?: string;
  totalSize?: string;
  currentItemTitle?: string;
  playlistIndex?: number;
  playlistCount?: number;
}

export interface DownloadCompleteEvent {
  id: string;
  filePath?: string;
  outputDir: string;
}

export interface DownloadErrorEvent {
  id: string;
  error: AppErrorPayload;
}

export interface DownloadCancelledEvent {
  id: string;
}
