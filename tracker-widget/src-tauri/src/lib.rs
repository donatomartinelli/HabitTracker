use serde::Serialize;
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

#[derive(Serialize)]
pub struct SonyTransferredAudio {
    pub name: String,
    pub size: u64,
    pub last_modified_ms: u64,
    pub saved_path: String,
    pub base64_data: String,
}

fn encode_base64_std(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity((bytes.len() + 2) / 3 * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;

        out.push(TABLE[((triple >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3F) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((triple >> 6) & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(triple & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

fn is_audio_extension(path: &Path) -> bool {
    if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
        matches!(
            ext.to_ascii_lowercase().as_str(),
            "mp3" | "wav" | "m4a" | "ogg" | "aac" | "flac" | "webm"
        )
    } else {
        false
    }
}

#[tauri::command]
fn poll_and_move_sony_audio(
    custom_archive_dir: Option<String>,
    processed_signatures: Vec<String>,
    include_pending_archive: bool,
) -> Result<Vec<SonyTransferredAudio>, String> {
    let default_archive = r"C:\Users\donat\Desktop\Progetti\SonyArchive";
    let archive_path = match custom_archive_dir {
        Some(ref s) if !s.trim().is_empty() => PathBuf::from(s.trim()),
        _ => PathBuf::from(default_archive),
    };

    let _ = fs::create_dir_all(&archive_path);
    let mut newly_moved_paths: Vec<PathBuf> = Vec::new();

    // 1. Scansiona le unità rimovibili (D: .. Z:) cercando VOICE\A
    for drive_letter in b'D'..=b'Z' {
        let drive_char = drive_letter as char;
        let voice_a_dir = PathBuf::from(format!(r"{}:\VOICE\A", drive_char));

        if !voice_a_dir.exists() || !voice_a_dir.is_dir() {
            continue;
        }

        let entries = match fs::read_dir(&voice_a_dir) {
            Ok(rd) => rd,
            Err(_) => continue,
        };

        let mut usb_files: Vec<PathBuf> = entries
            .filter_map(|e| e.ok().map(|de| de.path()))
            .filter(|p| p.is_file() && is_audio_extension(p))
            .collect();

        usb_files.sort_by_key(|p| fs::metadata(p).and_then(|m| m.modified()).unwrap_or(UNIX_EPOCH));

        for src_path in usb_files {
            let file_name = match src_path.file_name().and_then(|n| n.to_str()) {
                Some(n) => n.to_string(),
                None => continue,
            };

            let meta = match fs::metadata(&src_path) {
                Ok(m) => m,
                Err(_) => continue,
            };
            let src_size = meta.len();
            if src_size == 0 {
                continue;
            }

            let mut dest_path = archive_path.join(&file_name);
            if dest_path.exists() {
                let same_size = fs::metadata(&dest_path).map(|m| m.len() == src_size).unwrap_or(false);
                if !same_size {
                    let last_mod = meta
                        .modified()
                        .ok()
                        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                        .map(|d| d.as_millis() as u64)
                        .unwrap_or(0);
                    let stem = src_path.file_stem().and_then(|s| s.to_str()).unwrap_or("audio");
                    let ext = src_path.extension().and_then(|e| e.to_str()).unwrap_or("mp3");
                    dest_path = archive_path.join(format!("{}_{}.{}", stem, last_mod, ext));
                }
            }

            if fs::copy(&src_path, &dest_path).is_ok() {
                let copy_verified = fs::metadata(&dest_path)
                    .map(|dm| dm.len() == src_size)
                    .unwrap_or(false);

                if copy_verified {
                    let _ = fs::remove_file(&src_path);
                    newly_moved_paths.push(dest_path);
                }
            }
        }
    }

    // 2. Se abbiamo appena spostato file da USB oppure l'utente ha premuto [SYNC SONY],
    //    raccoglie da SonyArchive tutti i file non ancora trascritti.
    if newly_moved_paths.is_empty() && !include_pending_archive {
        return Ok(Vec::new());
    }

    let processed_set: HashSet<String> = processed_signatures.into_iter().collect();

    let candidate_paths: Vec<PathBuf> = if include_pending_archive {
        match fs::read_dir(&archive_path) {
            Ok(rd) => {
                let mut all: Vec<PathBuf> = rd
                    .filter_map(|e| e.ok().map(|de| de.path()))
                    .filter(|p| p.is_file() && is_audio_extension(p))
                    .collect();
                all.sort_by_key(|p| fs::metadata(p).and_then(|m| m.modified()).unwrap_or(UNIX_EPOCH));
                all
            }
            Err(_) => newly_moved_paths,
        }
    } else {
        newly_moved_paths
    };

    let mut result = Vec::new();

    for path in candidate_paths {
        let file_name = match path.file_name().and_then(|n| n.to_str()) {
            Some(n) => n.to_string(),
            None => continue,
        };
        let meta = match fs::metadata(&path) {
            Ok(m) => m,
            Err(_) => continue,
        };
        let size = meta.len();
        if size == 0 {
            continue;
        }
        let last_modified_ms = meta
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0);

        let sig_full = format!("{}_{}_{}", file_name, size, last_modified_ms);
        let sig_name_size = format!("{}_{}", file_name, size);

        if processed_set.contains(&sig_full) || processed_set.contains(&sig_name_size) {
            continue;
        }

        if let Ok(bytes) = fs::read(&path) {
            result.push(SonyTransferredAudio {
                name: file_name,
                size,
                last_modified_ms,
                saved_path: path.to_string_lossy().to_string(),
                base64_data: encode_base64_std(&bytes),
            });
        }
    }

    Ok(result)
}

// Windows 11 paints a window's acrylic only while the window is active: as soon as you click
// another app it becomes a flat grey, so the glass HUD looked opaque most of the time. The window
// is told it is always active (WM_NCACTIVATE with TRUE); it has no title bar, so nothing else changes.
#[cfg(windows)]
mod glass {
    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
    use windows::Win32::UI::WindowsAndMessaging::WM_NCACTIVATE;

    unsafe extern "system" fn keep_active(hwnd: HWND, msg: u32, wparam: WPARAM, lparam: LPARAM, _id: usize, _data: usize) -> LRESULT {
        if msg == WM_NCACTIVATE {
            return unsafe { DefSubclassProc(hwnd, msg, WPARAM(1), lparam) };
        }
        unsafe { DefSubclassProc(hwnd, msg, wparam, lparam) }
    }

    pub fn install(hwnd: HWND) {
        unsafe {
            let _ = SetWindowSubclass(hwnd, Some(keep_active), 0xC0A7, 0);
        }
    }
}

// BANK (Money → Connect your bank, js/core/bank.js): Cortex reads your bank through Enable Banking (PSD2).
// - The private key Enable Banking gave you stays in Cortex's own folder on this computer, never in the
//   synced data: it is found in Downloads (<application id>.pem) or pasted once.
// - Your bank's sign-in page opens in a separate window; when the bank sends you back to the redirect
//   address, the window closes and the page tells the app (event "bank-auth-return" with the full URL).
mod bank {
    use serde::Serialize;
    use std::fs;
    use std::path::PathBuf;
    use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder};

    #[derive(Serialize)]
    pub struct BankKey {
        pub app_id: String,
        pub pem: String,
    }

    fn store_dir(app: &AppHandle) -> Result<PathBuf, String> {
        let d = app.path().app_config_dir().map_err(|e| e.to_string())?.join("bank");
        fs::create_dir_all(&d).map_err(|e| e.to_string())?;
        Ok(d)
    }

    fn is_app_id(s: &str) -> bool {
        s.len() == 36
            && s.chars().enumerate().all(|(i, c)| if [8, 13, 18, 23].contains(&i) { c == '-' } else { c.is_ascii_hexdigit() })
    }

    fn looks_like_key(pem: &str) -> bool {
        pem.contains("-----BEGIN") && pem.contains("PRIVATE KEY-----")
    }

    #[tauri::command]
    pub fn bank_key_load(app: AppHandle) -> Result<Option<BankKey>, String> {
        let d = store_dir(&app)?;
        let id = fs::read_to_string(d.join("app_id.txt")).ok().map(|s| s.trim().to_string());
        let pem = fs::read_to_string(d.join("key.pem")).ok();
        match (id, pem) {
            (Some(i), Some(p)) if is_app_id(&i) && looks_like_key(&p) => Ok(Some(BankKey { app_id: i, pem: p })),
            _ => Ok(None),
        }
    }

    // Without arguments: the newest "<application id>.pem" in Downloads. With both: what you pasted.
    #[tauri::command]
    pub fn bank_key_import(app: AppHandle, app_id: Option<String>, pem: Option<String>) -> Result<Option<BankKey>, String> {
        let (id, key) = match (app_id, pem) {
            (Some(i), Some(p)) if !i.trim().is_empty() && !p.trim().is_empty() => (i.trim().to_lowercase(), p),
            _ => {
                let dl = app.path().download_dir().map_err(|e| e.to_string())?;
                let mut best: Option<(std::time::SystemTime, String, PathBuf)> = None;
                for e in fs::read_dir(&dl).map_err(|e| e.to_string())?.flatten() {
                    let p = e.path();
                    let name = match p.file_name().and_then(|n| n.to_str()) {
                        Some(n) => n.to_lowercase(),
                        None => continue,
                    };
                    let stem = match name.strip_suffix(".pem") {
                        Some(s) => s.to_string(),
                        None => continue,
                    };
                    if !is_app_id(&stem) {
                        continue;
                    }
                    let t = e.metadata().and_then(|m| m.modified()).unwrap_or(std::time::UNIX_EPOCH);
                    if best.as_ref().map(|b| t > b.0).unwrap_or(true) {
                        best = Some((t, stem, p));
                    }
                }
                match best {
                    Some((_, stem, p)) => (stem, fs::read_to_string(&p).map_err(|e| e.to_string())?),
                    None => return Ok(None),
                }
            }
        };
        if !is_app_id(&id) {
            return Err("The application ID looks like aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee".into());
        }
        if !looks_like_key(&key) {
            return Err("That is not a private key (it starts with -----BEGIN PRIVATE KEY-----)".into());
        }
        let d = store_dir(&app)?;
        fs::write(d.join("key.pem"), &key).map_err(|e| e.to_string())?;
        fs::write(d.join("app_id.txt"), &id).map_err(|e| e.to_string())?;
        Ok(Some(BankKey { app_id: id, pem: key }))
    }

    #[tauri::command]
    pub fn bank_key_forget(app: AppHandle) -> Result<(), String> {
        let d = store_dir(&app)?;
        let _ = fs::remove_file(d.join("key.pem"));
        let _ = fs::remove_file(d.join("app_id.txt"));
        Ok(())
    }

    // async: building a window from a synchronous command can hang on Windows
    #[tauri::command]
    pub async fn bank_auth_window(app: AppHandle, url: String, redirect: String) -> Result<(), String> {
        if let Some(w) = app.get_webview_window("bank-auth") {
            let _ = w.destroy();
        }
        let target = url.parse::<tauri::Url>().map_err(|e| e.to_string())?;
        let nav_app = app.clone();
        let win = WebviewWindowBuilder::new(&app, "bank-auth", WebviewUrl::External(target))
            .title("Cortex · Connect your bank")
            .inner_size(500.0, 780.0)
            .center()
            .focused(true)
            .on_navigation(move |u| {
                if !redirect.is_empty() && u.as_str().starts_with(&redirect) {
                    let _ = nav_app.emit("bank-auth-return", u.as_str().to_string());
                    let h = nav_app.clone();
                    tauri::async_runtime::spawn(async move {
                        if let Some(w) = h.get_webview_window("bank-auth") {
                            let _ = w.destroy();
                        }
                    });
                    return false;
                }
                true
            })
            .build()
            .map_err(|e| e.to_string())?;
        let close_app = app.clone();
        win.on_window_event(move |e| {
            if let tauri::WindowEvent::Destroyed = e {
                let _ = close_app.emit("bank-auth-closed", ());
            }
        });
        let _ = win.set_focus();
        Ok(())
    }
}

// APPLE CALENDAR (js/core/apple-calendar.js): your Apple ID and an app-specific password for iCloud
// calendars (CalDAV). Like the bank key they stay in Cortex's own folder on this computer, never in the
// synced data. The page reaches caldav.icloud.com through tauri-plugin-http (capabilities: *.icloud.com).
mod apple {
    use serde::{Deserialize, Serialize};
    use std::fs;
    use std::path::PathBuf;
    use tauri::{AppHandle, Manager};

    #[derive(Serialize, Deserialize)]
    pub struct AppleCred {
        pub apple_id: String,
        pub password: String,
    }

    fn file(app: &AppHandle) -> Result<PathBuf, String> {
        let d = app.path().app_config_dir().map_err(|e| e.to_string())?.join("apple");
        fs::create_dir_all(&d).map_err(|e| e.to_string())?;
        Ok(d.join("icloud.json"))
    }

    #[tauri::command]
    pub fn apple_cred_load(app: AppHandle) -> Result<Option<AppleCred>, String> {
        let f = file(&app)?;
        let raw = match fs::read_to_string(&f) {
            Ok(r) => r,
            Err(_) => return Ok(None),
        };
        match serde_json::from_str::<AppleCred>(&raw) {
            Ok(c) if !c.apple_id.trim().is_empty() && !c.password.trim().is_empty() => Ok(Some(c)),
            _ => Ok(None),
        }
    }

    #[tauri::command]
    pub fn apple_cred_save(app: AppHandle, apple_id: String, password: String) -> Result<(), String> {
        let apple_id = apple_id.trim().to_string();
        let password = password.trim().to_string();
        if !apple_id.contains('@') || password.len() < 16 {
            return Err("Apple ID or app-specific password missing".into());
        }
        let raw = serde_json::to_string(&AppleCred { apple_id, password }).map_err(|e| e.to_string())?;
        fs::write(file(&app)?, raw).map_err(|e| e.to_string())
    }

    #[tauri::command]
    pub fn apple_cred_forget(app: AppHandle) -> Result<(), String> {
        let _ = fs::remove_file(file(&app)?);
        Ok(())
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|_app| {
            #[cfg(windows)]
            {
                use tauri::Manager;
                if let Some(w) = _app.get_webview_window("main") {
                    if let Ok(hwnd) = w.hwnd() {
                        glass::install(hwnd);
                    }
                }
            }
            Ok(())
        })
        .plugin(tauri_plugin_opener::init())
        // Shortcuts that work from any app (HUD, timer, ghost HUD) and system notifications: js/core/desktop.js
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_notification::init())
        // Requests to the bank service and to iCloud calendars (no browser CORS here); only
        // api.enablebanking.com and *.icloud.com are allowed (capabilities/default.json)
        .plugin(tauri_plugin_http::init())
        .invoke_handler(tauri::generate_handler![
            poll_and_move_sony_audio,
            bank::bank_key_load,
            bank::bank_key_import,
            bank::bank_key_forget,
            bank::bank_auth_window,
            apple::apple_cred_load,
            apple::apple_cred_save,
            apple::apple_cred_forget
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
