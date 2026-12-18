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

// THE WINDOW THAT GLIDES (the HUD, js/core/workspace.js): from the whole app to the small window and
// back in one continuous movement. Position and size change together, once per frame of the screen;
// from the page they would be two separate calls, and you would see the jumps.
#[cfg(windows)]
pub(crate) mod glide {
    use serde::Serialize;
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::sync::Mutex;
    use std::time::{Duration, Instant};
    use windows::Win32::Foundation::{HWND, POINT, RECT};
    use windows::Win32::Graphics::Dwm::{DwmFlush, DwmSetWindowAttribute, DWMWA_TRANSITIONS_FORCEDISABLED};
    use windows::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromPoint, MonitorFromWindow, HMONITOR, MONITORINFO, MONITOR_DEFAULTTONEAREST};
    use windows::Win32::UI::HiDpi::{GetDpiForMonitor, MDT_EFFECTIVE_DPI};
    use windows::Win32::UI::WindowsAndMessaging::{
        GetClientRect, GetWindowPlacement, GetWindowRect, IsZoomed, SetWindowPlacement, SetWindowPos, ShowWindow, SWP_NOACTIVATE, SWP_NOOWNERZORDER,
        SWP_NOZORDER, SW_SHOWMAXIMIZED, SW_SHOWNORMAL, WINDOWPLACEMENT,
    };

    static RUN: AtomicU64 = AtomicU64::new(0);                // a new glide takes over the one before
    static NORMAL: Mutex<Option<[i32; 4]>> = Mutex::new(None); // where a maximized window goes when restored

    // The outer frame of the window, in real pixels
    #[derive(Serialize, Clone, Copy)]
    pub struct Frame {
        x: i32,
        y: i32,
        width: i32,
        height: i32,
        maximized: bool,
    }

    fn frame(hwnd: HWND) -> Result<Frame, String> {
        let mut r = RECT::default();
        unsafe { GetWindowRect(hwnd, &mut r) }.map_err(|e| e.to_string())?;
        Ok(Frame { x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top, maximized: unsafe { IsZoomed(hwnd) }.as_bool() })
    }

    fn monitor(m: HMONITOR) -> (RECT, f64) {
        let mut info = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
        let (mut dx, mut dy) = (96u32, 96u32);
        unsafe {
            let _ = GetMonitorInfoW(m, &mut info);
            let _ = GetDpiForMonitor(m, MDT_EFFECTIVE_DPI, &mut dx, &mut dy);
        }
        (info.rcWork, dx as f64 / 96.0)
    }

    // Windows' own animation for maximize and restore would play on top of this one
    fn transitions(hwnd: HWND, on: bool) {
        let off: i32 = if on { 0 } else { 1 };
        unsafe {
            let _ = DwmSetWindowAttribute(hwnd, DWMWA_TRANSITIONS_FORCEDISABLED, &off as *const i32 as *const _, 4);
        }
    }

    fn placement(hwnd: HWND) -> WINDOWPLACEMENT {
        let mut wp = WINDOWPLACEMENT { length: std::mem::size_of::<WINDOWPLACEMENT>() as u32, ..Default::default() };
        unsafe {
            let _ = GetWindowPlacement(hwnd, &mut wp);
        }
        wp
    }

    fn put(hwnd: HWND, f: &Frame) {
        unsafe {
            let _ = SetWindowPos(hwnd, None, f.x, f.y, f.width, f.height, SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOOWNERZORDER);
        }
    }

    pub struct Goal {
        pub width: f64,
        pub height: f64,
        pub physical: bool,
        pub x: Option<i32>,
        pub y: Option<i32>,
        pub corner: bool,
        pub ms: u64,
        pub maximize: bool,
    }

    pub fn run(raw: isize, goal: Goal) -> Result<Frame, String> {
        let hwnd = HWND(raw as *mut _);
        let id = RUN.fetch_add(1, Ordering::SeqCst) + 1;
        let before = frame(hwnd)?;

        // a maximized window becomes a normal one exactly where it is
        if before.maximized {
            transitions(hwnd, false);
            let mut wp = placement(hwnd);
            let n = wp.rcNormalPosition;
            *NORMAL.lock().unwrap() = Some([n.left, n.top, n.right, n.bottom]);
            wp.showCmd = SW_SHOWNORMAL.0 as u32;
            wp.rcNormalPosition = RECT { left: before.x, top: before.y, right: before.x + before.width, bottom: before.y + before.height };
            unsafe {
                let _ = SetWindowPlacement(hwnd, &wp);
            }
            put(hwnd, &before);
        }

        // where it goes: sizes from the page are for the content, in its own units
        let place = match (goal.x, goal.y) {
            (Some(x), Some(y)) => Some((x, y)),
            _ => None,
        };
        let (area, scale) = monitor(unsafe {
            match place {
                Some((x, y)) => MonitorFromPoint(POINT { x: x + 20, y: y + 20 }, MONITOR_DEFAULTTONEAREST),
                None => MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST),
            }
        });
        let mut to = Frame { x: before.x, y: before.y, width: goal.width.round() as i32, height: goal.height.round() as i32, maximized: false };
        if !goal.physical {
            let mut c = RECT::default();
            unsafe {
                let _ = GetClientRect(hwnd, &mut c);
            }
            to.width = (goal.width * scale).round() as i32 + (before.width - (c.right - c.left)).max(0);
            to.height = (goal.height * scale).round() as i32 + (before.height - (c.bottom - c.top)).max(0);
        }
        if let Some((x, y)) = place {
            to.x = x;
            to.y = y;
        } else if goal.corner {
            let m = (24.0 * scale).round() as i32;
            to.x = area.right - to.width - m;
            to.y = area.top + m;
        }
        if !goal.physical {
            // all of it stays on the screen
            let m = (8.0 * scale).round() as i32;
            to.x = to.x.min(area.right - to.width - m).max(area.left);
            to.y = to.y.min(area.bottom - to.height - m).max(area.top);
        }

        let start = Instant::now();
        let total = goal.ms.max(1) as f64;
        loop {
            if RUN.load(Ordering::SeqCst) != id {
                return Ok(before);
            }
            let t = (start.elapsed().as_secs_f64() * 1000.0 / total).min(1.0);
            // a soft start, then it settles slowly
            let s = 1.0 - (1.0 - t.powf(1.6)).powi(3);
            let mix = |a: i32, b: i32| (a as f64 + (b - a) as f64 * s).round() as i32;
            put(hwnd, &Frame { x: mix(before.x, to.x), y: mix(before.y, to.y), width: mix(before.width, to.width), height: mix(before.height, to.height), maximized: false });
            if t >= 1.0 {
                break;
            }
            let drawn = Instant::now();
            unsafe {
                let _ = DwmFlush();                          // until the screen has shown this frame
            }
            if drawn.elapsed() < Duration::from_millis(2) {
                std::thread::sleep(Duration::from_millis(7));
            }
        }

        if goal.maximize {
            transitions(hwnd, false);
            // maximized first, from where it is; then the place it restores to (all in one call, it would
            // be seen there for a moment)
            unsafe {
                let _ = ShowWindow(hwnd, SW_SHOWMAXIMIZED);
            }
            let mut wp = placement(hwnd);
            wp.showCmd = SW_SHOWMAXIMIZED.0 as u32;
            if let Some(n) = *NORMAL.lock().unwrap() {
                wp.rcNormalPosition = RECT { left: n[0], top: n[1], right: n[2], bottom: n[3] };
            }
            unsafe {
                let _ = SetWindowPlacement(hwnd, &wp);
            }
        }
        transitions(hwnd, true);
        Ok(before)
    }
}

// width, height: the content in page pixels, or (physical) the whole window in real pixels.
// x, y in real pixels; without them the window stays where it is, or goes to the top right corner.
// Answers with the frame the window had before, to go back to it.
#[cfg(windows)]
#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn glide_window(window: tauri::WebviewWindow, width: f64, height: f64, physical: bool, x: Option<i32>, y: Option<i32>, corner: bool, ms: u64, maximize: bool) -> Result<glide::Frame, String> {
    let raw = window.hwnd().map_err(|e| e.to_string())?.0 as isize;
    let goal = glide::Goal { width, height, physical, x, y, corner, ms, maximize };
    tauri::async_runtime::spawn_blocking(move || glide::run(raw, goal)).await.map_err(|e| e.to_string())?
}

// Elsewhere the page moves the window itself
#[cfg(not(windows))]
#[tauri::command]
async fn glide_window() -> Result<(), String> {
    Err("not on this system".into())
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

mod anki;
mod live;
mod widgets;

// START WITH WINDOWS (Settings → Desktop): Cortex opens when you sign in to Windows, with "--autostart":
// then the main window stays hidden (the widgets and the icon next to the clock are there). On by default
// the first time, once: if you turn it off it stays off. Only the installed Cortex, never a trial copy.
const REAL_APP: &str = "com.donat.tracker-widget";

pub(crate) fn autostart_on(app: &tauri::AppHandle) -> bool {
    use tauri_plugin_autostart::ManagerExt;
    app.autolaunch().is_enabled().unwrap_or(false)
}

#[tauri::command]
fn autostart_set(app: tauri::AppHandle, on: bool) -> Result<bool, String> {
    use tauri_plugin_autostart::ManagerExt;
    let a = app.autolaunch();
    if on { a.enable() } else { a.disable() }.map_err(|e| e.to_string())?;
    Ok(autostart_on(&app))
}

fn autostart_first_time(app: &tauri::AppHandle) {
    use tauri::Manager;
    use tauri_plugin_autostart::ManagerExt;
    if app.config().identifier != REAL_APP {
        return;
    }
    let Ok(dir) = app.path().app_config_dir() else { return };
    let mark = dir.join("autostart-set");
    if mark.exists() {
        return;
    }
    let _ = std::fs::create_dir_all(&dir);
    if app.autolaunch().enable().is_ok() {
        let _ = std::fs::write(mark, "on by default; Settings → Desktop turns it off");
    }
}

// QUIT (the icon next to the clock): the page writes what it has not written yet, then says app_quit.
// If it does not answer in three seconds, Cortex closes anyway. Before it does, its windows go away and
// Anki syncs with AnkiWeb (and closes, if Cortex opened it: src/anki.rs).
fn quit(app: &tauri::AppHandle) {
    use tauri::{Emitter, Manager};
    app.state::<widgets::Widgets>().quitting.store(true, std::sync::atomic::Ordering::SeqCst);
    let _ = app.emit_to("main", "cortex-quit", ());
    let h = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_secs(3));
        finish(&h);
    });
}

fn finish(app: &tauri::AppHandle) {
    use tauri::Manager;
    for w in app.webview_windows().values() {
        let _ = w.hide();
    }
    anki::shutdown(app);
    app.exit(0);
}

#[tauri::command]
fn app_quit(app: tauri::AppHandle) {
    std::thread::spawn(move || finish(&app));
}

// The icon next to the clock: click = the main window; right click = Open, Edit the desktop, Quit
fn tray(app: &tauri::App) -> tauri::Result<()> {
    use tauri::menu::{Menu, MenuItem};
    use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
    use tauri::menu::PredefinedMenuItem;
    let open = MenuItem::with_id(app, "open", "Open Cortex", true, None::<&str>)?;
    let arrange = MenuItem::with_id(app, "arrange", "Edit the desktop", true, Some("Alt+Shift+E"))?;
    let quit_item = MenuItem::with_id(app, "quit", "Quit Cortex", true, None::<&str>)?;
    let line = PredefinedMenuItem::separator(app)?;
    let menu = Menu::with_items(app, &[&open, &arrange, &line, &quit_item])?;
    let mut b = TrayIconBuilder::with_id("cortex").tooltip("Cortex").menu(&menu).show_menu_on_left_click(false);
    if let Some(icon) = app.default_window_icon() {
        b = b.icon(icon.clone());
    }
    b.on_menu_event(|app, e| match e.id().as_ref() {
        "open" => widgets::front(app),
        "arrange" => {
            let a = app.clone();
            tauri::async_runtime::spawn(async move {
                let _ = widgets::desk_edit(a, Some(true)).await;
            });
        }
        "quit" => quit(app),
        _ => {}
    })
    .on_tray_icon_event(|t, e| {
        if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
            widgets::front(t.app_handle());
        }
    })
    .build(app)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // The window is served by live.rs: the newest between the copy in the program and the one from the site
    let mut context = tauri::generate_context!();
    let live = live::Live::default();
    let inside = context.set_assets(Box::new(live::Nothing));
    context.set_assets(Box::new(live::LiveAssets { inside, live: live.clone() }));

    tauri::Builder::default()
        // Opened twice: the window that is already there comes forward (two would sync against each other)
        .plugin(tauri_plugin_single_instance::init(|app, _, _| widgets::front(app)))
        .plugin(tauri_plugin_autostart::init(tauri_plugin_autostart::MacosLauncher::LaunchAgent, Some(vec!["--autostart"])))
        .manage(live)
        .manage(widgets::Widgets::default())
        .manage(anki::Anki::default())
        .setup(|app| {
            use tauri::Manager;
            #[cfg(windows)]
            if let Some(w) = app.get_webview_window("main") {
                if let Ok(hwnd) = w.hwnd() {
                    glass::install(hwnd);
                }
            }
            // opened by Windows at sign-in: hidden (tauri.conf.json: the window starts hidden). Opened by you:
            // App, the window; Immersive, the desktop and Today as a panel (widgets::front, once it is up)
            widgets::start(app.handle());
            if !std::env::args().any(|a| a == "--autostart") {
                if widgets::immersive(app.handle()) {
                    let h = app.handle().clone();
                    std::thread::spawn(move || {
                        std::thread::sleep(std::time::Duration::from_millis(1500));
                        widgets::front(&h);
                    });
                } else if let Some(w) = app.get_webview_window("main") {
                    let _ = w.show();
                }
            }
            if let Err(e) = tray(app) {
                eprintln!("tray: {e}");
            }
            autostart_first_time(app.handle());
            // Anki, out of sight, for the Anki panel and its widget (src/anki.rs)
            anki::start(app.handle());
            Ok(())
        })
        // Immersive: the desktop (the dock, the widgets) stays, closing the main window hides it and Cortex stays
        // next to the clock. App: closing the window quits Cortex (what is not written yet is written first)
        .on_window_event(|window, event| {
            use std::sync::atomic::Ordering;
            use tauri::Manager;
            if window.label() != "main" {
                return;
            }
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                let app = window.app_handle();
                if app.state::<widgets::Widgets>().quitting.load(Ordering::SeqCst) {
                    return;
                }
                api.prevent_close();
                if widgets::immersive(app) {
                    let _ = window.hide();
                } else {
                    quit(app);
                }
            }
        })
        .plugin(tauri_plugin_opener::init())
        // Shortcuts that work from any app (HUD, timer, ghost HUD) and system notifications: js/core/desktop.js
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_notification::init())
        // Requests to the bank service, to iCloud calendars and to Anki (no browser CORS here); only
        // api.enablebanking.com, *.icloud.com, NVIDIA and localhost:8765 are allowed (capabilities/*.json)
        .plugin(tauri_plugin_http::init())
        .invoke_handler(tauri::generate_handler![
            bank::bank_key_load,
            bank::bank_key_import,
            bank::bank_key_forget,
            bank::bank_auth_window,
            apple::apple_cred_load,
            apple::apple_cred_save,
            apple::apple_cred_forget,
            glide_window,
            autostart_set,
            app_quit,
            anki::anki_status,
            anki::anki_start,
            anki::anki_set_path,
            anki::anki_window,
            anki::anki_mathtex,
            widgets::desk_info,
            widgets::widget_add,
            widgets::widget_place,
            widgets::widget_opts,
            widgets::widget_remove,
            widgets::desk_edit,
            widgets::desk_primary,
            widgets::desk_dock,
            widgets::dock_fit,
            widgets::dock_room,
            widgets::dock_icons,
            widgets::desk_mode,
            widgets::panels::panel_open,
            widgets::panels::panel_ready,
            widgets::panels::panel_close,
            widgets::panels::panel_big,
            widgets::panels::panel_shows,
            widgets::panels::panel_point,
            widgets::desk_situation,
            widgets::show_main_window,
            live::live_info,
            live::live_check,
            live::live_open,
            live::live_ok
        ])
        .run(context)
        .expect("error while running tauri application");
}
