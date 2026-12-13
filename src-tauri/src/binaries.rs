use std::path::{Path, PathBuf};
use std::process::Stdio;

use serde::Serialize;
use tokio::process::Command;

use crate::error::AppError;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BinaryInfo {
    pub found: bool,
    pub path: Option<String>,
    pub version: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DependencyStatus {
    pub ytdlp: BinaryInfo,
    pub ffmpeg: BinaryInfo,
    pub platform: String,
    pub install_hint: String,
}

pub fn configure_command(cmd: &mut Command) {
    #[cfg(target_os = "windows")]
    {
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = cmd;
    }
}

pub fn current_platform() -> &'static str {
    if cfg!(target_os = "macos") {
        "macos"
    } else if cfg!(target_os = "windows") {
        "windows"
    } else {
        "linux"
    }
}

pub fn platform_install_hint() -> &'static str {
    if cfg!(target_os = "macos") {
        "Install with Homebrew: brew install yt-dlp ffmpeg"
    } else if cfg!(target_os = "windows") {
        "Install with Winget: winget install yt-dlp.yt-dlp Gyan.FFmpeg"
    } else {
        "Install yt-dlp and ffmpeg via your package manager (or pipx install yt-dlp)."
    }
}

fn executable_name(base: &str) -> String {
    if cfg!(target_os = "windows") {
        if base.ends_with(".exe") {
            base.to_string()
        } else {
            format!("{base}.exe")
        }
    } else {
        base.to_string()
    }
}

fn is_executable_file(path: &Path) -> bool {
    if !path.is_file() {
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if let Ok(meta) = std::fs::metadata(path) {
            return meta.permissions().mode() & 0o111 != 0;
        }
    }
    true
}

fn resolve_candidate(candidate: &Path, exe_name: &str) -> Option<PathBuf> {
    if candidate.is_dir() {
        let joined = candidate.join(exe_name);
        if is_executable_file(&joined) {
            return Some(joined);
        }
    } else if is_executable_file(candidate) {
        return Some(candidate.to_path_buf());
    } else if cfg!(target_os = "windows") && candidate.extension().is_none() {
        let with_exe = candidate.with_extension("exe");
        if is_executable_file(&with_exe) {
            return Some(with_exe);
        }
    }
    None
}

fn platform_fallback_dirs() -> Vec<PathBuf> {
    let mut dirs_list = Vec::new();

    #[cfg(target_os = "macos")]
    {
        dirs_list.push(PathBuf::from("/opt/homebrew/bin"));
        dirs_list.push(PathBuf::from("/usr/local/bin"));
        if let Some(home) = dirs::home_dir() {
            dirs_list.push(home.join(".local/bin"));
        }
        dirs_list.push(PathBuf::from("/usr/bin"));
    }

    #[cfg(target_os = "linux")]
    {
        if let Some(home) = dirs::home_dir() {
            dirs_list.push(home.join(".local/bin"));
        }
        dirs_list.push(PathBuf::from("/usr/local/bin"));
        dirs_list.push(PathBuf::from("/usr/bin"));
        dirs_list.push(PathBuf::from("/snap/bin"));
    }

    #[cfg(target_os = "windows")]
    {
        if let Some(local_app_data) = std::env::var_os("LOCALAPPDATA") {
            let base = PathBuf::from(local_app_data);
            dirs_list.push(base.join("Microsoft").join("WinGet").join("Links"));
            dirs_list.push(base.join("Programs").join("yt-dlp"));
        }
        if let Some(program_files) = std::env::var_os("PROGRAMFILES") {
            let base = PathBuf::from(program_files);
            dirs_list.push(base.join("yt-dlp"));
            dirs_list.push(base.join("ffmpeg").join("bin"));
        }
        dirs_list.push(PathBuf::from(r"C:\ffmpeg\bin"));
        if let Some(user_profile) = std::env::var_os("USERPROFILE") {
            dirs_list.push(PathBuf::from(user_profile).join("scoop").join("shims"));
        }
        if let Some(choco) = std::env::var_os("ChocolateyInstall") {
            dirs_list.push(PathBuf::from(choco).join("bin"));
        }
    }

    dirs_list
}

pub fn find_binary(name: &str, custom_path: Option<&str>) -> Option<PathBuf> {
    let exe_name = executable_name(name);

    if let Some(custom) = custom_path.map(str::trim).filter(|s| !s.is_empty()) {
        if let Some(found) = resolve_candidate(Path::new(custom), &exe_name) {
            return Some(found);
        }
    }

    if let Some(path_env) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_env) {
            if let Some(found) = resolve_candidate(&dir.join(&exe_name), &exe_name) {
                return Some(found);
            }
        }
    }

    for dir in platform_fallback_dirs() {
        if let Some(found) = resolve_candidate(&dir.join(&exe_name), &exe_name) {
            return Some(found);
        }
    }

    None
}

pub fn ffmpeg_location_dir(ffmpeg_path: &str) -> Option<String> {
    let p = Path::new(ffmpeg_path);
    if p.is_dir() {
        return Some(ffmpeg_path.to_string());
    }
    p.parent()
        .map(|parent| parent.to_string_lossy().into_owned())
        .filter(|s| !s.is_empty())
}

async fn probe_version(path: &Path, flag: &str, is_ffmpeg: bool) -> Option<String> {
    let mut cmd = Command::new(path);
    configure_command(&mut cmd);
    cmd.arg(flag)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let output = cmd.output().await.ok()?;
    if !output.status.success() {
        return None;
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let first_line = stdout.lines().map(str::trim).find(|l| !l.is_empty())?;

    if is_ffmpeg {
        if let Some(rest) = first_line.strip_prefix("ffmpeg version ") {
            return rest.split_whitespace().next().map(|s| s.to_string());
        }
    }

    Some(first_line.to_string())
}

pub async fn inspect_binary(name: &str, custom_path: Option<&str>, is_ffmpeg: bool) -> BinaryInfo {
    let Some(path) = find_binary(name, custom_path) else {
        return BinaryInfo {
            found: false,
            path: None,
            version: None,
        };
    };

    let version_flag = if is_ffmpeg { "-version" } else { "--version" };
    let version = probe_version(&path, version_flag, is_ffmpeg).await;

    BinaryInfo {
        found: true,
        path: Some(path.to_string_lossy().into_owned()),
        version,
    }
}

pub async fn check_dependencies(
    custom_ytdlp_path: Option<String>,
    custom_ffmpeg_path: Option<String>,
) -> DependencyStatus {
    let (ytdlp, ffmpeg) = tokio::join!(
        inspect_binary("yt-dlp", custom_ytdlp_path.as_deref(), false),
        inspect_binary("ffmpeg", custom_ffmpeg_path.as_deref(), true),
    );

    DependencyStatus {
        ytdlp,
        ffmpeg,
        platform: current_platform().to_string(),
        install_hint: platform_install_hint().to_string(),
    }
}

pub fn resolve_ytdlp(custom_path: Option<&str>) -> Result<PathBuf, AppError> {
    find_binary("yt-dlp", custom_path).ok_or_else(|| AppError::BinaryNotFound {
        name: "yt-dlp".to_string(),
        hint: platform_install_hint().to_string(),
    })
}

pub fn resolve_ffmpeg(custom_path: Option<&str>) -> Option<PathBuf> {
    find_binary("ffmpeg", custom_path)
}
