use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AppErrorPayload {
    pub code: String,
    pub message: String,
    pub details: Option<String>,
    pub hint: Option<String>,
}

#[derive(Debug, Error)]
pub enum AppError {
    #[error("Invalid URL: {0}")]
    InvalidUrl(String),

    #[error("Required binary not found: {name}")]
    BinaryNotFound { name: String, hint: String },

    #[error("Invalid arguments: {0}")]
    InvalidArgs(String),

    #[error("Invalid configuration: {0}")]
    InvalidConfig(String),

    #[error("Failed to spawn {command}: {source}")]
    ProcessSpawn {
        command: String,
        #[source]
        source: std::io::Error,
    },

    #[error("Failed to parse media metadata: {0}")]
    JsonParse(String),

    #[error("{0:?}")]
    YtdlpFailed(AppErrorPayload),

    #[error("Download not found: {0}")]
    DownloadNotFound(String),

    #[error("Filesystem error: {0}")]
    Filesystem(String),
}

impl From<AppError> for AppErrorPayload {
    fn from(err: AppError) -> Self {
        match err {
            AppError::InvalidUrl(msg) => AppErrorPayload {
                code: "INVALID_URL".to_string(),
                message: msg,
                details: None,
                hint: Some("Enter a full URL starting with https:// or http://.".to_string()),
            },
            AppError::BinaryNotFound { name, hint } => AppErrorPayload {
                code: "BINARY_NOT_FOUND".to_string(),
                message: format!("{name} could not be found on this system."),
                details: None,
                hint: Some(hint),
            },
            AppError::InvalidArgs(msg) => AppErrorPayload {
                code: "INVALID_ARGS".to_string(),
                message: msg,
                details: None,
                hint: Some("Check extra yt-dlp arguments for unclosed quotes or invalid syntax.".to_string()),
            },
            AppError::InvalidConfig(msg) => AppErrorPayload {
                code: "INVALID_CONFIG".to_string(),
                message: msg,
                details: None,
                hint: None,
            },
            AppError::ProcessSpawn { command, source } => AppErrorPayload {
                code: "PROCESS_SPAWN_FAILED".to_string(),
                message: format!("Could not start {command}."),
                details: Some(source.to_string()),
                hint: Some(format!("Verify that {command} exists and has execute permissions.")),
            },
            AppError::JsonParse(details) => AppErrorPayload {
                code: "METADATA_PARSE_ERROR".to_string(),
                message: "Could not read media metadata returned by yt-dlp.".to_string(),
                details: truncate_details(&details, 1200),
                hint: Some("Try updating yt-dlp to the latest version.".to_string()),
            },
            AppError::YtdlpFailed(payload) => payload,
            AppError::DownloadNotFound(id) => AppErrorPayload {
                code: "DOWNLOAD_NOT_FOUND".to_string(),
                message: format!("No active download found for id {id}."),
                details: None,
                hint: None,
            },
            AppError::Filesystem(msg) => AppErrorPayload {
                code: "FILESYSTEM_ERROR".to_string(),
                message: msg,
                details: None,
                hint: Some("Choose an output directory that you have permission to write to.".to_string()),
            },
        }
    }
}

pub fn truncate_details(raw: &str, max_chars: usize) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let char_count = trimmed.chars().count();
    if char_count <= max_chars {
        return Some(trimmed.to_string());
    }
    let skip = char_count.saturating_sub(max_chars);
    let tail: String = trimmed.chars().skip(skip).collect();
    Some(format!("... {tail}"))
}

fn extract_ytdlp_error_line(stderr: &str) -> Option<String> {
    stderr
        .lines()
        .rev()
        .map(str::trim)
        .find_map(|line| {
            line.strip_prefix("ERROR:")
                .map(|rest| rest.trim().to_string())
                .filter(|s| !s.is_empty())
        })
}

pub fn classify_ytdlp_error(stderr: &str) -> AppErrorPayload {
    let lower = stderr.to_lowercase();
    let details = truncate_details(stderr, 1200);

    if lower.contains("unsupported url") {
        return AppErrorPayload {
            code: "UNSUPPORTED_URL".to_string(),
            message: "This URL is not supported by yt-dlp.".to_string(),
            details,
            hint: Some("Check that the link points to a supported video, audio track, or playlist.".to_string()),
        };
    }

    if lower.contains("is not a valid url") {
        return AppErrorPayload {
            code: "INVALID_URL".to_string(),
            message: "The provided URL is not valid.".to_string(),
            details,
            hint: Some("Make sure the URL begins with https:// or http://.".to_string()),
        };
    }

    if lower.contains("available in your country")
        || lower.contains("blocked it in your country")
        || lower.contains("geo-restricted")
        || lower.contains("geo restricted")
        || lower.contains("geo blocked")
    {
        return AppErrorPayload {
            code: "GEO_BLOCKED".to_string(),
            message: "This media is geo-blocked in your region.".to_string(),
            details,
            hint: Some("The content owner has restricted playback in your country.".to_string()),
        };
    }

    if lower.contains("sign in to confirm your age")
        || lower.contains("age-restricted")
        || lower.contains("sign in to confirm you're not a bot")
        || lower.contains("sign in to confirm you’re not a bot")
        || lower.contains("confirm you're not a bot")
        || lower.contains("confirm you’re not a bot")
        || lower.contains("login required")
        || lower.contains("use --cookies")
        || lower.contains("cookies-from-browser")
        || lower.contains("http error 403")
        || lower.contains("http error 401")
    {
        return AppErrorPayload {
            code: "AUTH_REQUIRED".to_string(),
            message: "Sign-in, age verification, or bot check failed.".to_string(),
            details,
            hint: Some("Select a browser in Cookies (where you are signed in) and try again.".to_string()),
        };
    }

    if lower.contains("private video")
        || lower.contains("video unavailable")
        || lower.contains("this video has been removed")
        || lower.contains("this video is no longer available")
        || lower.contains("uploader has not made this video available")
        || lower.contains("members-only")
        || lower.contains("join this channel")
    {
        return AppErrorPayload {
            code: "VIDEO_UNAVAILABLE".to_string(),
            message: "This video is private, removed, or unavailable.".to_string(),
            details,
            hint: Some("Verify the link in a browser, or pass browser cookies if you have access.".to_string()),
        };
    }

    if (lower.contains("ffmpeg") || lower.contains("ffprobe"))
        && (lower.contains("not found")
            || lower.contains("is not installed")
            || lower.contains("no such file")
            || lower.contains("please install")
            || lower.contains("could not find"))
    {
        return AppErrorPayload {
            code: "MISSING_FFMPEG".to_string(),
            message: "FFmpeg is required for audio extraction or merging formats.".to_string(),
            details,
            hint: Some("Install FFmpeg or set a custom FFmpeg path in Settings.".to_string()),
        };
    }

    if lower.contains("permission denied")
        || lower.contains("read-only file system")
        || lower.contains("no space left on device")
        || lower.contains("disk full")
        || lower.contains("errno 13")
        || lower.contains("errno 28")
    {
        return AppErrorPayload {
            code: "FILESYSTEM_ERROR".to_string(),
            message: "Could not write the downloaded file to disk.".to_string(),
            details,
            hint: Some("Check output folder permissions and available disk space.".to_string()),
        };
    }

    if lower.contains("urlopen error")
        || lower.contains("timed out")
        || lower.contains("timeout")
        || lower.contains("name or service not known")
        || lower.contains("nodename nor servname")
        || lower.contains("temporary failure in name resolution")
        || lower.contains("connection refused")
        || lower.contains("connection reset")
        || lower.contains("network is unreachable")
        || lower.contains("unable to download webpage")
        || lower.contains("http error 5")
    {
        return AppErrorPayload {
            code: "NETWORK_ERROR".to_string(),
            message: "A network error occurred while communicating with the server.".to_string(),
            details,
            hint: Some("Check your internet connection or proxy settings and try again.".to_string()),
        };
    }

    let message = extract_ytdlp_error_line(stderr)
        .unwrap_or_else(|| "yt-dlp failed to complete the operation.".to_string());

    AppErrorPayload {
        code: "YTDLP_ERROR".to_string(),
        message,
        details,
        hint: Some("Check the error details or try updating yt-dlp.".to_string()),
    }
}
