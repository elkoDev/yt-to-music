use tauri::{AppHandle, State};

use crate::binaries::{self, DependencyStatus};
use crate::error::AppErrorPayload;
use crate::manager::DownloadManager;
use crate::ytdlp::{self, DownloadRequest, MediaInfo};

#[tauri::command]
pub async fn check_dependencies(
    custom_ytdlp_path: Option<String>,
    custom_ffmpeg_path: Option<String>,
) -> Result<DependencyStatus, AppErrorPayload> {
    Ok(binaries::check_dependencies(custom_ytdlp_path, custom_ffmpeg_path).await)
}

#[tauri::command]
pub async fn get_default_output_dir() -> Result<String, AppErrorPayload> {
    let dir = dirs::audio_dir()
        .or_else(dirs::download_dir)
        .or_else(dirs::home_dir)
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_else(|| ".".to_string());

    Ok(dir)
}

#[tauri::command]
pub async fn fetch_media_info(
    url: String,
    custom_ytdlp_path: Option<String>,
    cookies_from_browser: Option<String>,
) -> Result<MediaInfo, AppErrorPayload> {
    let ytdlp_path =
        binaries::resolve_ytdlp(custom_ytdlp_path.as_deref()).map_err(AppErrorPayload::from)?;

    ytdlp::fetch_media_info(&ytdlp_path, &url, cookies_from_browser.as_deref())
        .await
        .map_err(AppErrorPayload::from)
}

#[tauri::command]
pub async fn start_download(
    app: AppHandle,
    state: State<'_, DownloadManager>,
    request: DownloadRequest,
) -> Result<String, AppErrorPayload> {
    state
        .start_download(app, request)
        .await
        .map_err(AppErrorPayload::from)
}

#[tauri::command]
pub async fn cancel_download(
    state: State<'_, DownloadManager>,
    id: String,
) -> Result<(), AppErrorPayload> {
    state
        .cancel_download(&id)
        .await
        .map_err(AppErrorPayload::from)
}

#[tauri::command]
pub async fn set_max_concurrent(
    state: State<'_, DownloadManager>,
    limit: usize,
) -> Result<(), AppErrorPayload> {
    state
        .set_max_concurrent(limit)
        .await
        .map_err(AppErrorPayload::from)
}
