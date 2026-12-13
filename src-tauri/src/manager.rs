use std::collections::{HashMap, VecDeque};
use std::process::Stdio;
use std::sync::Arc;

use serde::Serialize;
use tauri::{AppHandle, Emitter};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::Command;
use tokio::sync::{watch, Mutex, RwLock, Semaphore};
use uuid::Uuid;

use crate::binaries::{configure_command, resolve_ffmpeg, resolve_ytdlp};
use crate::error::{classify_ytdlp_error, AppError, AppErrorPayload};
use crate::ytdlp::{build_download_args, parse_progress_line, DownloadRequest, ParsedLine};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadProgressEvent {
    pub id: String,
    pub stage: String,
    pub percent: f64,
    pub speed: Option<String>,
    pub eta: Option<String>,
    pub total_size: Option<String>,
    pub current_item_title: Option<String>,
    pub playlist_index: Option<u32>,
    pub playlist_count: Option<u32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadCompleteEvent {
    pub id: String,
    pub file_path: Option<String>,
    pub output_dir: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadErrorEvent {
    pub id: String,
    pub error: AppErrorPayload,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadCancelledEvent {
    pub id: String,
}

struct ActiveDownload {
    cancel_tx: watch::Sender<bool>,
}

pub struct DownloadManager {
    active: Arc<Mutex<HashMap<String, ActiveDownload>>>,
    semaphore: Arc<RwLock<Arc<Semaphore>>>,
}

impl DownloadManager {
    pub fn new(max_concurrent: usize) -> Self {
        let limit = max_concurrent.max(1);
        Self {
            active: Arc::new(Mutex::new(HashMap::new())),
            semaphore: Arc::new(RwLock::new(Arc::new(Semaphore::new(limit)))),
        }
    }

    pub async fn set_max_concurrent(&self, limit: usize) -> Result<(), AppError> {
        if limit == 0 {
            return Err(AppError::InvalidConfig(
                "Max concurrent downloads must be at least 1.".to_string(),
            ));
        }
        let mut guard = self.semaphore.write().await;
        *guard = Arc::new(Semaphore::new(limit));
        Ok(())
    }

    pub async fn cancel_download(&self, id: &str) -> Result<(), AppError> {
        let guard = self.active.lock().await;
        let entry = guard
            .get(id)
            .ok_or_else(|| AppError::DownloadNotFound(id.to_string()))?;
        let _ = entry.cancel_tx.send(true);
        Ok(())
    }

    pub async fn start_download(
        &self,
        app: AppHandle,
        request: DownloadRequest,
    ) -> Result<String, AppError> {
        let ytdlp_path = resolve_ytdlp(request.custom_ytdlp_path.as_deref())?;
        let ffmpeg_path = resolve_ffmpeg(request.custom_ffmpeg_path.as_deref())
            .map(|p| p.to_string_lossy().into_owned());

        let args = build_download_args(&request, ffmpeg_path.as_deref())?;
        let output_dir = request.output_dir.trim().to_string();

        if let Err(err) = std::fs::create_dir_all(&output_dir) {
            return Err(AppError::Filesystem(format!(
                "Could not prepare output directory '{output_dir}': {err}"
            )));
        }

        let id = Uuid::new_v4().to_string();
        let (cancel_tx, cancel_rx) = watch::channel(false);

        {
            let mut active = self.active.lock().await;
            active.insert(id.clone(), ActiveDownload { cancel_tx });
        }

        let active_map = Arc::clone(&self.active);
        let semaphore_lock = Arc::clone(&self.semaphore);
        let task_id = id.clone();

        tokio::spawn(async move {
            run_download_task(
                app,
                task_id.clone(),
                ytdlp_path,
                args,
                output_dir,
                semaphore_lock,
                cancel_rx,
            )
            .await;

            active_map.lock().await.remove(&task_id);
        });

        Ok(id)
    }
}

async fn run_download_task(
    app: AppHandle,
    id: String,
    ytdlp_path: std::path::PathBuf,
    args: Vec<String>,
    output_dir: String,
    semaphore_lock: Arc<RwLock<Arc<Semaphore>>>,
    mut cancel_rx: watch::Receiver<bool>,
) {
    let _ = app.emit(
        "download:progress",
        DownloadProgressEvent {
            id: id.clone(),
            stage: "fetching".to_string(),
            percent: 0.0,
            speed: None,
            eta: None,
            total_size: None,
            current_item_title: None,
            playlist_index: None,
            playlist_count: None,
        },
    );

    if *cancel_rx.borrow() {
        let _ = app.emit("download:cancelled", DownloadCancelledEvent { id });
        return;
    }

    let sem = { semaphore_lock.read().await.clone() };
    let _permit = tokio::select! {
        res = sem.acquire_owned() => match res {
            Ok(permit) => permit,
            Err(_) => {
                let _ = app.emit(
                    "download:error",
                    DownloadErrorEvent {
                        id,
                        error: AppErrorPayload {
                            code: "INTERNAL_ERROR".to_string(),
                            message: "Download queue was closed unexpectedly.".to_string(),
                            details: None,
                            hint: None,
                        },
                    },
                );
                return;
            }
        },
        _ = cancel_rx.changed() => {
            if *cancel_rx.borrow() {
                let _ = app.emit("download:cancelled", DownloadCancelledEvent { id });
                return;
            }
            return;
        }
    };

    if *cancel_rx.borrow() {
        let _ = app.emit("download:cancelled", DownloadCancelledEvent { id });
        return;
    }

    let mut cmd = Command::new(&ytdlp_path);
    configure_command(&mut cmd);
    cmd.args(&args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);

    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(source) => {
            let err: AppErrorPayload = AppError::ProcessSpawn {
                command: ytdlp_path.to_string_lossy().into_owned(),
                source,
            }
            .into();
            let _ = app.emit("download:error", DownloadErrorEvent { id, error: err });
            return;
        }
    };

    let stdout = child.stdout.take();
    let stderr = child.stderr.take();

    let mut stdout_lines = stdout.map(|s| BufReader::new(s).lines());
    let mut stderr_lines = stderr.map(|s| BufReader::new(s).lines());

    let mut stdout_done = stdout_lines.is_none();
    let mut stderr_done = stderr_lines.is_none();

    let mut final_path: Option<String> = None;
    let mut stderr_buf: VecDeque<String> = VecDeque::with_capacity(200);
    let mut last_title: Option<String> = None;
    let mut last_index: Option<u32> = None;
    let mut last_count: Option<u32> = None;
    let mut cancelled = false;

    while !stdout_done || !stderr_done {
        tokio::select! {
            _ = cancel_rx.changed(), if !cancelled => {
                if *cancel_rx.borrow() {
                    cancelled = true;
                    let _ = child.kill().await;
                    break;
                }
            }
            line = async {
                match stdout_lines.as_mut() {
                    Some(reader) => reader.next_line().await,
                    None => Ok(None),
                }
            }, if !stdout_done => {
                match line {
                    Ok(Some(text)) => {
                        match parse_progress_line(&text) {
                            ParsedLine::Progress(p) => {
                                if p.current_item_title.is_some() {
                                    last_title = p.current_item_title.clone();
                                }
                                if p.playlist_index.is_some() {
                                    last_index = p.playlist_index;
                                }
                                if p.playlist_count.is_some() {
                                    last_count = p.playlist_count;
                                }
                                let _ = app.emit(
                                    "download:progress",
                                    DownloadProgressEvent {
                                        id: id.clone(),
                                        stage: p.stage,
                                        percent: p.percent,
                                        speed: p.speed,
                                        eta: p.eta,
                                        total_size: p.total_size,
                                        current_item_title: p.current_item_title.or_else(|| last_title.clone()),
                                        playlist_index: p.playlist_index.or(last_index),
                                        playlist_count: p.playlist_count.or(last_count),
                                    },
                                );
                            }
                            ParsedLine::FinalPath(path) => {
                                final_path = Some(path);
                            }
                            ParsedLine::StageProcessing => {
                                let _ = app.emit(
                                    "download:progress",
                                    DownloadProgressEvent {
                                        id: id.clone(),
                                        stage: "processing".to_string(),
                                        percent: 100.0,
                                        speed: None,
                                        eta: None,
                                        total_size: None,
                                        current_item_title: last_title.clone(),
                                        playlist_index: last_index,
                                        playlist_count: last_count,
                                    },
                                );
                            }
                            ParsedLine::Ignored => {}
                        }
                    }
                    Ok(None) | Err(_) => {
                        stdout_done = true;
                    }
                }
            }
            line = async {
                match stderr_lines.as_mut() {
                    Some(reader) => reader.next_line().await,
                    None => Ok(None),
                }
            }, if !stderr_done => {
                match line {
                    Ok(Some(text)) => {
                        if stderr_buf.len() >= 200 {
                            stderr_buf.pop_front();
                        }
                        stderr_buf.push_back(text);
                    }
                    Ok(None) | Err(_) => {
                        stderr_done = true;
                    }
                }
            }
        }
    }

    let status = child.wait().await;

    if cancelled || *cancel_rx.borrow() {
        let _ = app.emit("download:cancelled", DownloadCancelledEvent { id });
        return;
    }

    match status {
        Ok(exit) if exit.success() => {
            let _ = app.emit(
                "download:complete",
                DownloadCompleteEvent {
                    id,
                    file_path: final_path,
                    output_dir,
                },
            );
        }
        Ok(_) => {
            let joined = stderr_buf.make_contiguous().join("\n");
            let error = classify_ytdlp_error(&joined);
            let _ = app.emit("download:error", DownloadErrorEvent { id, error });
        }
        Err(source) => {
            let error = AppError::ProcessSpawn {
                command: ytdlp_path.to_string_lossy().into_owned(),
                source,
            }
            .into();
            let _ = app.emit("download:error", DownloadErrorEvent { id, error });
        }
    }
}
