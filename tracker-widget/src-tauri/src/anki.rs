// ANKI ON THIS COMPUTER (js/core/anki-link.js, js/modules/anki.js). Anki keeps the cards, their due dates,
// the history and the algorithm; Cortex talks to it through AnkiConnect (localhost:8765).
//
// When Cortex starts, Anki starts too, out of sight: Anki opens its window normal whatever it is asked
// (Start-Process -WindowStyle Minimized does nothing), so its window is hidden as soon as it shows. Anki's
// reviewer keeps working hidden: Cortex shows the cards. Where Anki is: %LOCALAPPDATA%\Programs\Anki\Anki.exe,
// or the path set once in the Anki panel (anki-path.txt in Cortex's folder).
//
// When Cortex quits: Anki syncs with AnkiWeb, then closes, if Cortex opened it; one you opened yourself
// only syncs. Here the requests go without an Origin (AnkiConnect lets them in); the page's go through
// tauri-plugin-http with the Origin taken away (js/core/anki-link.js).

use serde::Serialize;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

#[derive(Default)]
pub struct Anki {
    launched: AtomicBool, // Cortex opened it, so Cortex closes it
    starting: AtomicBool,
    shut: AtomicBool,
}

#[derive(Serialize)]
pub struct Status {
    ready: bool,    // AnkiConnect answers
    found: bool,    // Anki.exe is where Cortex looks
    path: String,
    launched: bool, // opened by Cortex
    starting: bool,
    visible: bool,  // its window is on screen
}

// ------------------------------------------------------------------ AnkiConnect, from here
// A plain POST: one request, the answer read to the end (Connection: close).
fn post(body: &str, wait: Duration) -> Option<String> {
    let addr: SocketAddr = "127.0.0.1:8765".parse().ok()?;
    let mut s = TcpStream::connect_timeout(&addr, Duration::from_millis(600)).ok()?;
    s.set_read_timeout(Some(wait)).ok()?;
    s.set_write_timeout(Some(Duration::from_secs(2))).ok()?;
    let req = format!(
        "POST / HTTP/1.1\r\nHost: 127.0.0.1:8765\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
        body.len(),
        body
    );
    s.write_all(req.as_bytes()).ok()?;
    let mut out = Vec::new();
    s.read_to_end(&mut out).ok()?;
    let text = String::from_utf8_lossy(&out).to_string();
    text.split_once("\r\n\r\n").map(|(_, b)| b.to_string())
}

pub fn ready() -> bool {
    post(r#"{"action":"version","version":6}"#, Duration::from_secs(2)).map_or(false, |b| b.contains("\"result\""))
}

// ------------------------------------------------------------------ where Anki is
fn path_file(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|d| d.join("anki-path.txt"))
}

fn exe(app: &AppHandle) -> PathBuf {
    if let Some(f) = path_file(app) {
        if let Ok(p) = std::fs::read_to_string(f) {
            let p = p.trim();
            if !p.is_empty() {
                return PathBuf::from(p);
            }
        }
    }
    let base = std::env::var("LOCALAPPDATA").unwrap_or_default();
    PathBuf::from(base).join("Programs").join("Anki").join("Anki.exe")
}

// ------------------------------------------------------------------ its window
#[cfg(windows)]
mod win {
    use windows::core::BOOL;
    use windows::Win32::Foundation::{HWND, LPARAM};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetClassNameW, GetWindowTextW, IsIconic, IsWindowVisible, SetForegroundWindow, ShowWindow, SW_HIDE, SW_RESTORE, SW_SHOW,
    };

    // Anki's main window: a Qt window whose title ends with " - Anki" ("Utente 1 - Anki")
    unsafe extern "system" fn each(h: HWND, l: LPARAM) -> BOOL {
        let mut title = [0u16; 256];
        let n = unsafe { GetWindowTextW(h, &mut title) } as usize;
        let t = String::from_utf16_lossy(&title[..n]);
        let mut class = [0u16; 128];
        let c = unsafe { GetClassNameW(h, &mut class) } as usize;
        let cl = String::from_utf16_lossy(&class[..c]);
        if t.ends_with(" - Anki") && cl.starts_with("Qt") {
            let out = unsafe { &mut *(l.0 as *mut Vec<isize>) };
            out.push(h.0 as isize);
        }
        BOOL(1)
    }

    pub fn main_windows() -> Vec<HWND> {
        let mut found: Vec<isize> = Vec::new();
        unsafe {
            let _ = EnumWindows(Some(each), LPARAM(&mut found as *mut Vec<isize> as isize));
        }
        found.into_iter().map(|h| HWND(h as *mut _)).collect()
    }

    pub fn visible() -> bool {
        main_windows().iter().any(|h| unsafe { IsWindowVisible(*h).as_bool() })
    }

    // true when there was a window on screen to hide
    pub fn hide() -> bool {
        let mut did = false;
        for h in main_windows() {
            unsafe {
                if IsWindowVisible(h).as_bool() {
                    let _ = ShowWindow(h, SW_HIDE);
                    did = true;
                }
            }
        }
        did
    }

    pub fn show() {
        for h in main_windows() {
            unsafe {
                let _ = ShowWindow(h, SW_SHOW);
                if IsIconic(h).as_bool() {
                    let _ = ShowWindow(h, SW_RESTORE);
                }
                let _ = SetForegroundWindow(h);
            }
        }
    }
}

#[cfg(not(windows))]
mod win {
    pub fn visible() -> bool { false }
    pub fn hide() -> bool { false }
    pub fn show() {}
}

// ------------------------------------------------------------------ start, stop
// Opens Anki if it is not open, hides its window, waits for AnkiConnect (at most 60 s). In its own thread.
pub fn start(app: &AppHandle) {
    let state = app.state::<Anki>();
    if state.starting.swap(true, Ordering::SeqCst) {
        return;
    }
    let h = app.clone();
    std::thread::spawn(move || {
        let st = h.state::<Anki>();
        if !ready() {
            let exe = exe(&h);
            if exe.exists() {
                let mut cmd = std::process::Command::new(&exe);
                if let Some(dir) = exe.parent() {
                    cmd.current_dir(dir);
                }
                if cmd.spawn().is_ok() {
                    st.launched.store(true, Ordering::SeqCst);
                    // Anki shows its window, loads the profile (and may show it again): it is hidden for the
                    // first 25 s each time it shows; after that, if you show it, it stays.
                    let t0 = Instant::now();
                    while t0.elapsed() < Duration::from_secs(25) {
                        win::hide();
                        std::thread::sleep(Duration::from_millis(80));
                    }
                }
            }
        }
        let t0 = Instant::now();
        while !ready() && t0.elapsed() < Duration::from_secs(60) {
            std::thread::sleep(Duration::from_millis(400));
        }
        st.starting.store(false, Ordering::SeqCst);
    });
}

// Cortex quits: sync with AnkiWeb (it waits for it, up to 45 s), then Anki closes if Cortex opened it.
// Blocking: called from a thread of its own, before the app exits.
pub fn shutdown(app: &AppHandle) {
    let st = app.state::<Anki>();
    if st.shut.swap(true, Ordering::SeqCst) || !ready() {
        return;
    }
    // While Anki is busy (its own sync when a profile opens, a review being saved) a sync is refused with
    // "A collection operation is active": it is asked again, for up to 30 s.
    let t0 = Instant::now();
    while t0.elapsed() < Duration::from_secs(30) {
        match post(r#"{"action":"sync","version":6}"#, Duration::from_secs(45)) {
            Some(b) if b.contains("operation is active") => std::thread::sleep(Duration::from_millis(700)),
            _ => break,
        }
    }
    if st.launched.load(Ordering::SeqCst) {
        let _ = post(r#"{"action":"guiExitAnki","version":6}"#, Duration::from_secs(5));
    }
}

// ------------------------------------------------------------------ commands of the page
#[tauri::command]
pub fn anki_status(app: AppHandle) -> Status {
    let st = app.state::<Anki>();
    let p = exe(&app);
    Status {
        ready: ready(),
        found: p.exists(),
        path: p.to_string_lossy().to_string(),
        launched: st.launched.load(Ordering::SeqCst),
        starting: st.starting.load(Ordering::SeqCst),
        visible: win::visible(),
    }
}

#[tauri::command]
pub fn anki_start(app: AppHandle) {
    start(&app);
}

// Where Anki.exe is (empty: the standard place). Then it is opened.
#[tauri::command]
pub fn anki_set_path(app: AppHandle, path: String) -> Result<(), String> {
    let f = path_file(&app).ok_or("no folder")?;
    if let Some(d) = f.parent() {
        let _ = std::fs::create_dir_all(d);
    }
    std::fs::write(f, path.trim()).map_err(|e| e.to_string())?;
    start(&app);
    Ok(())
}

// ------------------------------------------------------------------ math-tex → Anki
// The button math-tex of the Anki panel runs math-tex's own tools/anki_sync.py (it does not rewrite its logic):
// --elenco --json for the courses and their chapters, then --corso … --capitoli … --struttura … [--dry-run]
// --json. Only that script, only those options, each one a separate argument (no shell). Where math-tex is:
// %USERPROFILE%\Desktop\Progetti\math-tex, or the folder in mathtex-path.txt in Cortex's folder.
#[derive(Serialize)]
pub struct Run {
    code: i32,
    out: String,
    err: String,
}

fn mathtex_dir(app: &AppHandle) -> PathBuf {
    if let Some(f) = app.path().app_config_dir().ok().map(|d| d.join("mathtex-path.txt")) {
        if let Ok(p) = std::fs::read_to_string(f) {
            let p = p.trim();
            if !p.is_empty() {
                return PathBuf::from(p);
            }
        }
    }
    let home = std::env::var("USERPROFILE").unwrap_or_default();
    PathBuf::from(home).join("Desktop").join("Progetti").join("math-tex")
}

fn allowed(args: &[String]) -> Result<(), String> {
    let mut i = 0;
    while i < args.len() {
        match args[i].as_str() {
            "--elenco" | "--json" | "--dry-run" => i += 1,
            "--corso" | "--capitoli" | "--mazzo" => {
                let v = args.get(i + 1).ok_or("a value is missing")?;
                if v.starts_with('-') || v.len() > 120 {
                    return Err(format!("not a value: {v}"));
                }
                i += 2;
            }
            "--struttura" => {
                match args.get(i + 1).map(|s| s.as_str()) {
                    Some("unico") | Some("capitoli") => i += 2,
                    _ => return Err("--struttura is unico or capitoli".into()),
                }
            }
            other => return Err(format!("not an option of anki_sync.py here: {other}")),
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn anki_mathtex(app: AppHandle, args: Vec<String>) -> Result<Run, String> {
    allowed(&args)?;
    let dir = mathtex_dir(&app);
    let script = dir.join("tools").join("anki_sync.py");
    if !script.exists() {
        return Err(format!("anki_sync.py is not in {}", dir.to_string_lossy()));
    }
    tauri::async_runtime::spawn_blocking(move || {
        let mut last = String::new();
        for py in ["python", "py"] {
            let mut cmd = std::process::Command::new(py);
            cmd.arg(&script).args(&args).current_dir(&dir).env("PYTHONIOENCODING", "utf-8").env("PYTHONUTF8", "1");
            #[cfg(windows)]
            {
                use std::os::windows::process::CommandExt;
                cmd.creation_flags(0x0800_0000); // no console window
            }
            match cmd.output() {
                Ok(o) => {
                    return Ok(Run {
                        code: o.status.code().unwrap_or(-1),
                        out: String::from_utf8_lossy(&o.stdout).to_string(),
                        err: String::from_utf8_lossy(&o.stderr).to_string(),
                    })
                }
                Err(e) => last = format!("{py}: {e}"),
            }
        }
        Err(format!("Python not found ({last})"))
    })
    .await
    .map_err(|e| e.to_string())?
}

// Anki's own window: on screen (to use Anki itself) or out of sight again
#[tauri::command]
pub fn anki_window(show: bool) {
    if show {
        win::show();
    } else {
        win::hide();
    }
}
