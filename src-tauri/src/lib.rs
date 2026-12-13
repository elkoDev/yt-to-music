mod binaries;
mod commands;
mod error;
mod manager;
mod ytdlp;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(manager::DownloadManager::new(3))
        .invoke_handler(tauri::generate_handler![
            commands::check_dependencies,
            commands::get_default_output_dir,
            commands::fetch_media_info,
            commands::start_download,
            commands::cancel_download,
            commands::set_max_concurrent,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
