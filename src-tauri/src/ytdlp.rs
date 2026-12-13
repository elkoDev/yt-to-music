use std::path::{Path, PathBuf};
use std::process::Stdio;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use tokio::process::Command;

use crate::binaries::{configure_command, ffmpeg_location_dir};
use crate::error::{classify_ytdlp_error, AppError};

pub const PROGRESS_TEMPLATE: &str = "download:PROGRESS|%(progress.status)s|%(progress._percent_str)s|%(progress._speed_str)s|%(progress._eta_str)s|%(progress._total_bytes_str)s|%(progress._total_bytes_estimate_str)s|%(info.playlist_index)s|%(info.n_entries)s|%(info.title)s";
pub const FINAL_PATH_TEMPLATE: &str = "after_move:FINAL_PATH|%(filepath)s";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaInfo {
    pub id: String,
    pub title: String,
    pub uploader: Option<String>,
    pub duration: Option<f64>,
    pub thumbnail: Option<String>,
    pub webpage_url: String,
    pub is_playlist: bool,
    pub entry_count: Option<u64>,
    pub extractor: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadRequest {
    pub url: String,
    pub mode: String,
    pub audio_format: String,
    pub audio_quality: String,
    pub video_resolution: String,
    pub video_format: String,
    pub output_dir: String,
    pub embed_metadata: bool,
    pub embed_thumbnail: bool,
    pub download_playlist: bool,
    pub cookies_from_browser: Option<String>,
    pub custom_ytdlp_path: Option<String>,
    pub custom_ffmpeg_path: Option<String>,
    pub extra_args: Option<String>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ParsedProgress {
    pub stage: String,
    pub percent: f64,
    pub speed: Option<String>,
    pub eta: Option<String>,
    pub total_size: Option<String>,
    pub current_item_title: Option<String>,
    pub playlist_index: Option<u32>,
    pub playlist_count: Option<u32>,
}

#[derive(Debug, Clone, PartialEq)]
pub enum ParsedLine {
    Progress(ParsedProgress),
    FinalPath(String),
    StageProcessing,
    Ignored,
}

pub fn validate_url(url: &str) -> Result<String, AppError> {
    let trimmed = url.trim();
    if trimmed.is_empty() {
        return Err(AppError::InvalidUrl("URL cannot be empty.".to_string()));
    }
    if trimmed.chars().any(char::is_whitespace) {
        return Err(AppError::InvalidUrl(
            "URL cannot contain whitespace.".to_string(),
        ));
    }

    let lower = trimmed.to_ascii_lowercase();
    let rest = if let Some(r) = lower.strip_prefix("https://") {
        r
    } else if let Some(r) = lower.strip_prefix("http://") {
        r
    } else {
        return Err(AppError::InvalidUrl(
            "URL must start with https:// or http://.".to_string(),
        ));
    };

    let host = rest.split(['/', '?', '#']).next().unwrap_or("");
    if host.is_empty() {
        return Err(AppError::InvalidUrl(
            "URL is missing a domain name.".to_string(),
        ));
    }

    Ok(trimmed.to_string())
}

pub fn split_extra_args(input: &str) -> Result<Vec<String>, AppError> {
    let mut args = Vec::new();
    let mut current = String::new();
    let mut in_token = false;
    let mut quote: Option<char> = None;
    let mut chars = input.chars().peekable();

    while let Some(ch) = chars.next() {
        match quote {
            Some('\'') => {
                if ch == '\'' {
                    quote = None;
                } else {
                    current.push(ch);
                }
            }
            Some('"') => {
                if ch == '"' {
                    quote = None;
                } else if ch == '\\' {
                    match chars.next() {
                        Some(escaped) if matches!(escaped, '"' | '\\' | '$' | '`') => {
                            current.push(escaped);
                        }
                        Some(other) => {
                            current.push('\\');
                            current.push(other);
                        }
                        None => {
                            return Err(AppError::InvalidArgs(
                                "Trailing backslash inside double-quoted argument.".to_string(),
                            ));
                        }
                    }
                } else {
                    current.push(ch);
                }
            }
            None => {
                if ch.is_whitespace() {
                    if in_token {
                        args.push(std::mem::take(&mut current));
                        in_token = false;
                    }
                } else if ch == '\'' || ch == '"' {
                    quote = Some(ch);
                    in_token = true;
                } else if ch == '\\' {
                    in_token = true;
                    match chars.next() {
                        Some(escaped) => current.push(escaped),
                        None => {
                            return Err(AppError::InvalidArgs(
                                "Trailing backslash in extra arguments.".to_string(),
                            ));
                        }
                    }
                } else {
                    in_token = true;
                    current.push(ch);
                }
            }
            Some(_) => unreachable!(),
        }
    }

    if let Some(q) = quote {
        return Err(AppError::InvalidArgs(format!(
            "Unclosed {q} quote in extra arguments."
        )));
    }

    if in_token {
        args.push(current);
    }

    Ok(args)
}

pub fn build_download_args(
    request: &DownloadRequest,
    ffmpeg_path: Option<&str>,
) -> Result<Vec<String>, AppError> {
    let valid_url = validate_url(&request.url)?;
    let output_dir = request.output_dir.trim();
    if output_dir.is_empty() {
        return Err(AppError::InvalidConfig(
            "Output directory cannot be empty.".to_string(),
        ));
    }

    let mut args = Vec::new();

    match request.mode.as_str() {
        "audio" => {
            if request.audio_format.trim().is_empty() {
                return Err(AppError::InvalidConfig(
                    "Audio format cannot be empty.".to_string(),
                ));
            }
            args.push("-x".to_string());
            args.push("--audio-format".to_string());
            args.push(request.audio_format.clone());
            if request.audio_format != "wav" && !request.audio_quality.trim().is_empty() {
                args.push("--audio-quality".to_string());
                args.push(request.audio_quality.clone());
            }
        }
        "video" => {
            if request.video_format.trim().is_empty() {
                return Err(AppError::InvalidConfig(
                    "Video format cannot be empty.".to_string(),
                ));
            }
            let format_expr = if request.video_resolution == "best" {
                "bv*+ba/b".to_string()
            } else {
                let res = request.video_resolution.trim();
                if !res.chars().all(|c| c.is_ascii_digit()) || res.is_empty() {
                    return Err(AppError::InvalidConfig(format!(
                        "Unsupported video resolution: {}",
                        request.video_resolution
                    )));
                }
                format!("bv*[height<={res}]+ba/b[height<={res}]/b")
            };
            args.push("-f".to_string());
            args.push(format_expr);
            args.push("--merge-output-format".to_string());
            args.push(request.video_format.clone());
        }
        other => {
            return Err(AppError::InvalidConfig(format!(
                "Unsupported download mode: {other}"
            )));
        }
    }

    if request.embed_metadata {
        args.push("--embed-metadata".to_string());
    }

    if request.embed_thumbnail && !(request.mode == "audio" && request.audio_format == "wav") {
        args.push("--embed-thumbnail".to_string());
    }

    if let Some(ff) = ffmpeg_path.map(str::trim).filter(|s| !s.is_empty()) {
        if let Some(dir) = ffmpeg_location_dir(ff) {
            args.push("--ffmpeg-location".to_string());
            args.push(dir);
        }
    }

    args.push(if request.download_playlist {
        "--yes-playlist".to_string()
    } else {
        "--no-playlist".to_string()
    });

    if let Some(browser) = request
        .cookies_from_browser
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("none"))
    {
        args.push("--cookies-from-browser".to_string());
        args.push(browser.to_string());
    }

    let output_template = if request.download_playlist {
        PathBuf::from(output_dir).join("%(playlist_index&{} - |)s%(title)s.%(ext)s")
    } else {
        PathBuf::from(output_dir).join("%(title)s.%(ext)s")
    };

    args.push("--newline".to_string());
    args.push("--progress-template".to_string());
    args.push(PROGRESS_TEMPLATE.to_string());
    args.push("--print".to_string());
    args.push(FINAL_PATH_TEMPLATE.to_string());
    args.push("-o".to_string());
    args.push(output_template.to_string_lossy().into_owned());

    if let Some(extra) = request
        .extra_args
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        args.extend(split_extra_args(extra)?);
    }

    args.push("--".to_string());
    args.push(valid_url);

    Ok(args)
}

fn clean_ytdlp_field(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || trimmed.eq_ignore_ascii_case("NA")
        || trimmed.eq_ignore_ascii_case("N/A")
        || trimmed.eq_ignore_ascii_case("None")
        || trimmed.eq_ignore_ascii_case("Unknown")
    {
        None
    } else {
        Some(trimmed.to_string())
    }
}

fn parse_percent(raw: &str) -> Option<f64> {
    let cleaned = clean_ytdlp_field(raw)?;
    let num_str = cleaned.trim_end_matches('%').trim();
    num_str.parse::<f64>().ok().map(|v| v.clamp(0.0, 100.0))
}

fn parse_u32_field(raw: &str) -> Option<u32> {
    clean_ytdlp_field(raw)?.parse::<u32>().ok()
}

pub fn parse_progress_line(line: &str) -> ParsedLine {
    let trimmed = line.trim();
    if trimmed.is_empty() {
        return ParsedLine::Ignored;
    }

    if let Some(path) = trimmed.strip_prefix("FINAL_PATH|") {
        if let Some(cleaned) = clean_ytdlp_field(path) {
            return ParsedLine::FinalPath(cleaned);
        }
        return ParsedLine::Ignored;
    }

    if let Some(rest) = trimmed.strip_prefix("PROGRESS|") {
        let parts: Vec<&str> = rest.splitn(9, '|').collect();
        if parts.len() >= 9 {
            let status = parts[0].trim();
            let stage = if status.eq_ignore_ascii_case("finished") {
                "processing".to_string()
            } else {
                "downloading".to_string()
            };

            let percent = if stage == "processing" {
                100.0
            } else {
                parse_percent(parts[1]).unwrap_or(0.0)
            };

            let speed = if stage == "processing" {
                None
            } else {
                clean_ytdlp_field(parts[2])
            };
            let eta = if stage == "processing" {
                None
            } else {
                clean_ytdlp_field(parts[3])
            };
            let total_size = clean_ytdlp_field(parts[4]).or_else(|| clean_ytdlp_field(parts[5]));
            let playlist_index = parse_u32_field(parts[6]);
            let playlist_count = parse_u32_field(parts[7]);
            let current_item_title = clean_ytdlp_field(parts[8]);

            return ParsedLine::Progress(ParsedProgress {
                stage,
                percent,
                speed,
                eta,
                total_size,
                current_item_title,
                playlist_index,
                playlist_count,
            });
        }
    }

    const PROCESSING_MARKERS: &[&str] = &[
        "[ExtractAudio]",
        "[Merger]",
        "[EmbedThumbnail]",
        "[Metadata]",
        "[Fixup",
        "[VideoRemuxer]",
        "[VideoConvertor]",
    ];

    if PROCESSING_MARKERS.iter().any(|m| trimmed.starts_with(m)) {
        return ParsedLine::StageProcessing;
    }

    ParsedLine::Ignored
}

fn json_string(v: &Value, key: &str) -> Option<String> {
    v.get(key)
        .and_then(|val| val.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
}

pub fn parse_media_info_json(raw_json: &str, fallback_url: &str) -> Result<MediaInfo, AppError> {
    let v: Value =
        serde_json::from_str(raw_json).map_err(|e| AppError::JsonParse(e.to_string()))?;

    let is_playlist = v.get("_type").and_then(|t| t.as_str()) == Some("playlist")
        || v.get("entries").and_then(|e| e.as_array()).is_some();

    let entry_count = if is_playlist {
        v.get("playlist_count")
            .and_then(|n| n.as_u64())
            .or_else(|| v.get("n_entries").and_then(|n| n.as_u64()))
            .or_else(|| {
                v.get("entries")
                    .and_then(|e| e.as_array())
                    .map(|arr| arr.len() as u64)
            })
    } else {
        None
    };

    let id = json_string(&v, "id").unwrap_or_else(|| "unknown".to_string());
    let title = json_string(&v, "title").unwrap_or_else(|| "Untitled".to_string());
    let uploader = json_string(&v, "uploader")
        .or_else(|| json_string(&v, "channel"))
        .or_else(|| json_string(&v, "playlist_uploader"));
    let duration = v.get("duration").and_then(|d| d.as_f64());

    let thumbnail = json_string(&v, "thumbnail").or_else(|| {
        v.get("thumbnails")
            .and_then(|t| t.as_array())
            .and_then(|arr| arr.iter().rev().find_map(|item| json_string(item, "url")))
    });

    let webpage_url = json_string(&v, "webpage_url")
        .or_else(|| json_string(&v, "original_url"))
        .unwrap_or_else(|| fallback_url.to_string());

    let extractor = json_string(&v, "extractor_key").or_else(|| json_string(&v, "extractor"));

    Ok(MediaInfo {
        id,
        title,
        uploader,
        duration,
        thumbnail,
        webpage_url,
        is_playlist,
        entry_count,
        extractor,
    })
}

pub async fn fetch_media_info(
    ytdlp_path: &Path,
    url: &str,
    cookies_from_browser: Option<&str>,
) -> Result<MediaInfo, AppError> {
    let valid_url = validate_url(url)?;

    let mut cmd = Command::new(ytdlp_path);
    configure_command(&mut cmd);
    cmd.args(["--dump-single-json", "--no-warnings", "--flat-playlist"]);

    if let Some(browser) = cookies_from_browser
        .map(str::trim)
        .filter(|s| !s.is_empty() && !s.eq_ignore_ascii_case("none"))
    {
        cmd.args(["--cookies-from-browser", browser]);
    }

    cmd.args(["--", &valid_url])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let output = cmd.output().await.map_err(|source| AppError::ProcessSpawn {
        command: ytdlp_path.to_string_lossy().into_owned(),
        source,
    })?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(AppError::YtdlpFailed(classify_ytdlp_error(&stderr)));
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    parse_media_info_json(&stdout, &valid_url)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::error::classify_ytdlp_error;

    fn base_request() -> DownloadRequest {
        DownloadRequest {
            url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ".to_string(),
            mode: "audio".to_string(),
            audio_format: "mp3".to_string(),
            audio_quality: "192K".to_string(),
            video_resolution: "1080".to_string(),
            video_format: "mp4".to_string(),
            output_dir: "/tmp/music".to_string(),
            embed_metadata: true,
            embed_thumbnail: true,
            download_playlist: false,
            cookies_from_browser: None,
            custom_ytdlp_path: None,
            custom_ffmpeg_path: None,
            extra_args: None,
        }
    }

    #[test]
    fn test_validate_url() {
        assert!(validate_url("https://youtube.com/watch?v=123").is_ok());
        assert!(validate_url("  http://example.com/video  ").is_ok());
        assert!(validate_url("").is_err());
        assert!(validate_url("ftp://example.com/file").is_err());
        assert!(validate_url("https://").is_err());
        assert!(validate_url("https://example.com/foo bar").is_err());
    }

    #[test]
    fn test_parse_progress_line_downloading() {
        let line = "PROGRESS|downloading| 42.5%| 2.34MiB/s|00:12| 28.10MiB|NA|NA|NA|Song | With Pipe";
        let parsed = parse_progress_line(line);
        assert_eq!(
            parsed,
            ParsedLine::Progress(ParsedProgress {
                stage: "downloading".to_string(),
                percent: 42.5,
                speed: Some("2.34MiB/s".to_string()),
                eta: Some("00:12".to_string()),
                total_size: Some("28.10MiB".to_string()),
                current_item_title: Some("Song | With Pipe".to_string()),
                playlist_index: None,
                playlist_count: None,
            })
        );
    }

    #[test]
    fn test_parse_progress_line_playlist_and_finished() {
        let line = "PROGRESS|finished|100.0%|NA|NA|NA|~15.4MiB|3|10|Track Three";
        let parsed = parse_progress_line(line);
        assert_eq!(
            parsed,
            ParsedLine::Progress(ParsedProgress {
                stage: "processing".to_string(),
                percent: 100.0,
                speed: None,
                eta: None,
                total_size: Some("~15.4MiB".to_string()),
                current_item_title: Some("Track Three".to_string()),
                playlist_index: Some(3),
                playlist_count: Some(10),
            })
        );
    }

    #[test]
    fn test_parse_final_path_and_stages() {
        assert_eq!(
            parse_progress_line("FINAL_PATH|/Users/test/Music/Song.mp3"),
            ParsedLine::FinalPath("/Users/test/Music/Song.mp3".to_string())
        );
        assert_eq!(parse_progress_line("FINAL_PATH|NA"), ParsedLine::Ignored);
        assert_eq!(
            parse_progress_line("[ExtractAudio] Destination: /tmp/song.mp3"),
            ParsedLine::StageProcessing
        );
        assert_eq!(
            parse_progress_line("[Merger] Merging formats into \"/tmp/video.mp4\""),
            ParsedLine::StageProcessing
        );
        assert_eq!(
            parse_progress_line("[EmbedThumbnail] ffmpeg: Adding thumbnail"),
            ParsedLine::StageProcessing
        );
        assert_eq!(
            parse_progress_line("[Metadata] Adding metadata to \"/tmp/song.mp3\""),
            ParsedLine::StageProcessing
        );
        assert_eq!(
            parse_progress_line("[FixupM4a] Correcting container"),
            ParsedLine::StageProcessing
        );
        assert_eq!(
            parse_progress_line("[youtube] Extracting URL"),
            ParsedLine::Ignored
        );
    }

    #[test]
    fn test_split_extra_args() {
        let args = split_extra_args(r#"--rate-limit 5M --sponsorblock-remove "all,-intro" --user-agent 'My Agent\' --foo bar\ baz"#)
            .expect("valid args");
        assert_eq!(
            args,
            vec![
                "--rate-limit",
                "5M",
                "--sponsorblock-remove",
                "all,-intro",
                "--user-agent",
                "My Agent\\",
                "--foo",
                "bar baz",
            ]
        );

        assert!(split_extra_args(r#"--foo "unclosed"#).is_err());
        assert!(split_extra_args("--foo 'unclosed").is_err());
        assert!(split_extra_args("--foo trailing\\").is_err());
    }

    #[test]
    fn test_build_download_args_audio() {
        let req = base_request();
        let args = build_download_args(&req, Some("/opt/homebrew/bin/ffmpeg")).unwrap();

        assert!(args.windows(2).any(|w| w == ["-x", "--audio-format"]));
        assert!(args.windows(2).any(|w| w == ["--audio-format", "mp3"]));
        assert!(args.windows(2).any(|w| w == ["--audio-quality", "192K"]));
        assert!(args.contains(&"--embed-metadata".to_string()));
        assert!(args.contains(&"--embed-thumbnail".to_string()));
        assert!(args.contains(&"--no-playlist".to_string()));
        assert!(args
            .windows(2)
            .any(|w| w == ["--ffmpeg-location", "/opt/homebrew/bin"]));
        assert_eq!(
            &args[args.len() - 2..],
            &["--", "https://www.youtube.com/watch?v=dQw4w9WgXcQ"]
        );
    }

    #[test]
    fn test_build_download_args_wav_skips_thumbnail_and_quality() {
        let mut req = base_request();
        req.audio_format = "wav".to_string();
        req.embed_thumbnail = true;

        let args = build_download_args(&req, None).unwrap();
        assert!(!args.contains(&"--embed-thumbnail".to_string()));
        assert!(!args.contains(&"--audio-quality".to_string()));
        assert!(args.contains(&"--embed-metadata".to_string()));
    }

    #[test]
    fn test_build_download_args_video_playlist_cookies() {
        let mut req = base_request();
        req.mode = "video".to_string();
        req.video_resolution = "1080".to_string();
        req.video_format = "mkv".to_string();
        req.download_playlist = true;
        req.cookies_from_browser = Some("chrome".to_string());
        req.extra_args = Some("--sleep-interval 2".to_string());

        let args = build_download_args(&req, None).unwrap();
        assert!(args
            .windows(2)
            .any(|w| w == ["-f", "bv*[height<=1080]+ba/b[height<=1080]/b"]));
        assert!(args.windows(2).any(|w| w == ["--merge-output-format", "mkv"]));
        assert!(args.contains(&"--yes-playlist".to_string()));
        assert!(args
            .windows(2)
            .any(|w| w == ["--cookies-from-browser", "chrome"]));
        assert!(args.windows(2).any(|w| w == ["--sleep-interval", "2"]));
    }

    #[test]
    fn test_build_download_args_video_best() {
        let mut req = base_request();
        req.mode = "video".to_string();
        req.video_resolution = "best".to_string();
        req.cookies_from_browser = Some("none".to_string());

        let args = build_download_args(&req, None).unwrap();
        assert!(args.windows(2).any(|w| w == ["-f", "bv*+ba/b"]));
        assert!(!args.contains(&"--cookies-from-browser".to_string()));
    }

    #[test]
    fn test_parse_media_info_json_single_and_playlist() {
        let single = r#"{
            "id": "abc123",
            "title": "Sample Track",
            "uploader": "Artist",
            "duration": 215.5,
            "thumbnail": "https://img.example.com/1.jpg",
            "webpage_url": "https://youtube.com/watch?v=abc123",
            "extractor_key": "Youtube"
        }"#;
        let info = parse_media_info_json(single, "https://youtube.com/watch?v=abc123").unwrap();
        assert!(!info.is_playlist);
        assert_eq!(info.entry_count, None);
        assert_eq!(info.title, "Sample Track");
        assert_eq!(info.extractor.as_deref(), Some("Youtube"));

        let playlist = r#"{
            "_type": "playlist",
            "id": "PL999",
            "title": "My Mix",
            "entries": [{"id": "1"}, {"id": "2"}],
            "playlist_count": 12
        }"#;
        let pinfo = parse_media_info_json(playlist, "https://youtube.com/playlist?list=PL999").unwrap();
        assert!(pinfo.is_playlist);
        assert_eq!(pinfo.entry_count, Some(12));
    }

    #[test]
    fn test_classify_ytdlp_error() {
        assert_eq!(
            classify_ytdlp_error("ERROR: Unsupported URL: https://example.com").code,
            "UNSUPPORTED_URL"
        );
        assert_eq!(
            classify_ytdlp_error("ERROR: [youtube] xyz: Private video. Sign in if you've been granted access").code,
            "VIDEO_UNAVAILABLE"
        );
        assert_eq!(
            classify_ytdlp_error("ERROR: [youtube] xyz: Sign in to confirm you’re not a bot. Use --cookies-from-browser").code,
            "AUTH_REQUIRED"
        );
        assert_eq!(
            classify_ytdlp_error("ERROR: [youtube] xyz: Sign in to confirm your age").code,
            "AUTH_REQUIRED"
        );
        assert_eq!(
            classify_ytdlp_error("ERROR: [youtube] xyz: Video unavailable. The uploader has not made this video available in your country").code,
            "GEO_BLOCKED"
        );
        assert_eq!(
            classify_ytdlp_error("ERROR: Postprocessing: ffprobe and ffmpeg not found. Please install").code,
            "MISSING_FFMPEG"
        );
        assert_eq!(
            classify_ytdlp_error("ERROR: unable to open for writing: [Errno 13] Permission denied").code,
            "FILESYSTEM_ERROR"
        );
        assert_eq!(
            classify_ytdlp_error("ERROR: [Errno 8] nodename nor servname provided, or not known").code,
            "NETWORK_ERROR"
        );
        assert_eq!(
            classify_ytdlp_error("ERROR: 'foo' is not a valid URL.").code,
            "INVALID_URL"
        );
    }
}
