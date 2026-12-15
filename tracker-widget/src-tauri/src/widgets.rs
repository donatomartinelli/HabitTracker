// DESKTOP WIDGETS (js/core/widgets.js, Settings → Desktop): Cortex modules on the desktop. Each one is
// the module exactly as it is in the app, in a glass window of its own that stays below the other
// windows and out of the taskbar. Its page is a satellite of the main window: it shows the same data
// and sends back what you change there (js/core/widgets.js), the main window saves and syncs.
//
// Where each widget is, is remembered per screen. A widget lives on one screen (its home): if that
// screen is unplugged it waits on the main one, and goes back when the screen comes back.
//
//   widgets.json, in Cortex's own folder:
//     { "<key>": { "on": true, "home": "<screen>", "at": { "<screen>": { "x", "y", "w", "h" } } } }
//   x, y from the top left of the screen's work area (the screen without the taskbar); all in page
//   pixels, so a widget keeps its size on a screen with another scale.
//
// Only a move made with the mouse is remembered (the left button is down, the pointer on the widget):
// when Windows moves the windows of a screen that was unplugged, or Cortex puts one back, the place
// it remembers stays.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder, WindowEvent};

// key, name, size it opens with (page pixels)
const KINDS: [(&str, &str, f64, f64); 3] = [("day", "Day", 400.0, 680.0), ("timer", "Timer", 340.0, 150.0), ("today", "Today", 360.0, 540.0)];
const MARGIN: f64 = 24.0;

#[derive(Serialize, Deserialize, Clone, Copy, Default, Debug, PartialEq)]
pub struct Spot {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

#[derive(Serialize, Deserialize, Clone, Default)]
struct Widget {
    #[serde(default)]
    on: bool,
    #[serde(default)]
    home: String,
    #[serde(default)]
    at: BTreeMap<String, Spot>,
}

#[derive(Default)]
pub struct Widgets {
    saved: Mutex<BTreeMap<String, Widget>>,
    dirty: AtomicBool,
    pub quitting: AtomicBool,
}

// A screen: its work area in real pixels, and its scale (1.5 = 150%)
#[derive(Serialize, Clone, Debug)]
pub struct Screen {
    id: String,
    primary: bool,
    x: i32,
    y: i32,
    w: u32,
    h: u32,
    scale: f64,
}

impl Screen {
    fn width(&self) -> f64 {
        self.w as f64 / self.scale
    }
    fn height(&self) -> f64 {
        self.h as f64 / self.scale
    }
}

fn kind(key: &str) -> Option<(&'static str, &'static str, f64, f64)> {
    KINDS.iter().copied().find(|k| k.0 == key)
}

fn label(key: &str) -> String {
    format!("widget-{key}")
}

fn file(app: &AppHandle) -> Option<PathBuf> {
    let d = app.path().app_config_dir().ok()?;
    let _ = fs::create_dir_all(&d);
    Some(d.join("widgets.json"))
}

pub fn screens(app: &AppHandle) -> Vec<Screen> {
    let primary = app.primary_monitor().ok().flatten().map(|m| *m.position());
    app.available_monitors()
        .unwrap_or_default()
        .iter()
        .map(|m| {
            let a = m.work_area();
            // the name Windows gives the screen and its size: the same screen plugged in again is the same one
            let name = m.name().cloned().unwrap_or_else(|| "screen".into());
            Screen {
                id: format!("{} {}x{}", name.trim_start_matches(r"\\.\"), m.size().width, m.size().height),
                primary: Some(*m.position()) == primary,
                x: a.position.x,
                y: a.position.y,
                w: a.size.width,
                h: a.size.height,
                scale: if m.scale_factor() > 0.0 { m.scale_factor() } else { 1.0 },
            }
        })
        .collect()
}

// Where a widget opens the first time on a screen: down the right side, the timer above Today, the day to their left
fn default_spot(key: &str, s: &Screen) -> Spot {
    let (_, _, w, h) = kind(key).unwrap_or(("", "", 360.0, 480.0));
    let right = s.width() - MARGIN;
    match key {
        "timer" => Spot { x: right - w, y: MARGIN, w, h },
        "today" => Spot { x: right - w, y: MARGIN + 150.0 + 16.0, w, h },
        _ => Spot { x: right - 360.0 - 16.0 - w, y: MARGIN, w, h },
    }
}

// All of it on the screen
fn clamp(mut p: Spot, s: &Screen) -> Spot {
    let (sw, sh) = (s.width(), s.height());
    p.w = p.w.max(160.0).min(sw - 16.0);
    p.h = p.h.max(90.0).min(sh - 16.0);
    p.x = p.x.min(sw - p.w).max(0.0);
    p.y = p.y.min(sh - p.h).max(0.0);
    p
}

// The screen a widget belongs on now, and where on it
fn resolve(key: &str, w: &Widget, list: &[Screen]) -> Option<(Screen, Spot)> {
    let s = list.iter().find(|s| s.id == w.home).or_else(|| list.iter().find(|s| s.primary)).or(list.first())?.clone();
    let p = w.at.get(&s.id).copied().unwrap_or_else(|| default_spot(key, &s));
    Some((s.clone(), clamp(p, &s)))
}

fn place(app: &AppHandle, key: &str) {
    let Some(win) = app.get_webview_window(&label(key)) else { return };
    let list = screens(app);
    let found = {
        let st = app.state::<Widgets>();
        let saved = st.saved.lock().unwrap();
        resolve(key, &saved.get(key).cloned().unwrap_or_default(), &list)
    };
    let Some((s, p)) = found else { return };
    // first onto the screen (Windows may rescale it there), then the size for that screen
    let _ = win.set_position(PhysicalPosition::new(s.x + (p.x * s.scale).round() as i32, s.y + (p.y * s.scale).round() as i32));
    let _ = win.set_size(PhysicalSize::new((p.w * s.scale).round() as u32, (p.h * s.scale).round() as u32));
}

#[cfg(windows)]
fn mouse_down() -> bool {
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON};
    (unsafe { GetAsyncKeyState(VK_LBUTTON.0 as i32) } as u16 & 0x8000) != 0
}
#[cfg(not(windows))]
fn mouse_down() -> bool {
    true
}

// Moved or resized with the mouse: this is its place now, on the screen it is on
fn remember(app: &AppHandle, key: &str) {
    if !mouse_down() {
        return;
    }
    let Some(win) = app.get_webview_window(&label(key)) else { return };
    let (Ok(pos), Ok(size)) = (win.outer_position(), win.outer_size()) else { return };
    // and the pointer is on this widget (its bar, or an edge it is resized from): the button may be
    // down in another program while Windows or Cortex moves the widget
    let Ok(c) = app.cursor_position() else { return };
    let m = 16.0;
    let on = c.x >= pos.x as f64 - m && c.y >= pos.y as f64 - m && c.x <= (pos.x + size.width as i32) as f64 + m && c.y <= (pos.y + size.height as i32) as f64 + m;
    if !on {
        return;
    }
    let list = screens(app);
    let (cx, cy) = (pos.x + size.width as i32 / 2, pos.y + size.height as i32 / 2);
    let inside = |s: &&Screen| cx >= s.x && cy >= s.y && cx < s.x + s.w as i32 && cy < s.y + s.h as i32;
    let near = |s: &&Screen| {
        let dx = (cx - (s.x + s.w as i32 / 2)) as i64;
        let dy = (cy - (s.y + s.h as i32 / 2)) as i64;
        dx * dx + dy * dy
    };
    let Some(s) = list.iter().find(inside).or_else(|| list.iter().min_by_key(near)) else { return };
    let spot = Spot {
        x: ((pos.x - s.x) as f64 / s.scale).round(),
        y: ((pos.y - s.y) as f64 / s.scale).round(),
        w: (size.width as f64 / s.scale).round(),
        h: (size.height as f64 / s.scale).round(),
    };
    let st = app.state::<Widgets>();
    let mut saved = st.saved.lock().unwrap();
    let w = saved.entry(key.to_string()).or_default();
    if w.home == s.id && w.at.get(&s.id) == Some(&spot) {
        return;
    }
    w.home = s.id.clone();
    w.at.insert(s.id.clone(), spot);
    st.dirty.store(true, Ordering::SeqCst);
}

fn save(app: &AppHandle) {
    let st = app.state::<Widgets>();
    if !st.dirty.swap(false, Ordering::SeqCst) {
        return;
    }
    let raw = serde_json::to_vec_pretty(&*st.saved.lock().unwrap()).unwrap_or_default();
    if let Some(f) = file(app) {
        // written next to it, then put in its place: never half a file
        let tmp = f.with_extension("json.tmp");
        if fs::write(&tmp, raw).is_ok() {
            let _ = fs::rename(&tmp, &f);
        }
    }
}

fn open(app: &AppHandle, key: &str) -> Result<(), String> {
    let (key, name, w, h) = kind(key).ok_or("no such widget")?;
    if let Some(win) = app.get_webview_window(&label(key)) {
        place(app, key);
        let _ = win.show();
        return Ok(());
    }
    // the page learns which widget it is before anything of it runs (js/core/boot.js)
    let win = WebviewWindowBuilder::new(app, label(key), WebviewUrl::App("index.html".into()))
        .title(format!("Cortex · {name}"))
        .initialization_script(format!("window.__CORTEX_WIDGET__ = '{key}';"))
        .inner_size(w, h)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(true)
        .skip_taskbar(true)
        .always_on_bottom(true)
        .focused(false)
        .visible(false)
        .build()
        .map_err(|e| e.to_string())?;
    #[cfg(windows)]
    if let Ok(hwnd) = win.hwnd() {
        crate::glass::install(hwnd);
    }
    place(app, key);
    let h = app.clone();
    let k = key.to_string();
    win.on_window_event(move |e| {
        if let WindowEvent::Moved(_) | WindowEvent::Resized(_) = e {
            remember(&h, &k);
        }
    });
    let _ = win.show();
    Ok(())
}

fn close(app: &AppHandle, key: &str) {
    if let Some(win) = app.get_webview_window(&label(key)) {
        let _ = win.destroy();
    }
}

pub fn any_on(app: &AppHandle) -> bool {
    app.state::<Widgets>().saved.lock().unwrap().values().any(|w| w.on)
}

// At start: what you had on the desktop comes back; then, every two seconds, a look at the screens
pub fn start(app: &AppHandle) {
    let st = app.state::<Widgets>();
    if let Some(raw) = file(app).and_then(|f| fs::read(f).ok()) {
        if let Ok(saved) = serde_json::from_slice::<BTreeMap<String, Widget>>(&raw) {
            *st.saved.lock().unwrap() = saved.into_iter().filter(|(k, _)| kind(k).is_some()).collect();
        }
    }
    let on: Vec<String> = st.saved.lock().unwrap().iter().filter(|(_, w)| w.on).map(|(k, _)| k.clone()).collect();
    for k in on {
        let _ = open(app, &k);
    }
    let h = app.clone();
    std::thread::spawn(move || {
        let mut layout = String::new();
        let mut tick = 0u32;
        loop {
            std::thread::sleep(Duration::from_millis(500));
            save(&h);
            tick += 1;
            if tick % 4 != 0 {
                continue;
            }
            // a screen came or went (or changed size, scale, taskbar): every widget to its place
            let now = format!("{:?}", screens(&h));
            if now != layout {
                let first = layout.is_empty();
                layout = now;
                if !first {
                    let on: Vec<String> = h.state::<Widgets>().saved.lock().unwrap().iter().filter(|(_, w)| w.on).map(|(k, _)| k.clone()).collect();
                    for k in on {
                        place(&h, &k);
                    }
                }
            }
        }
    });
}

#[derive(Serialize)]
pub struct Shown {
    on: bool,
    name: &'static str,
    screen: String,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

#[derive(Serialize)]
pub struct Info {
    screens: Vec<Screen>,
    widgets: BTreeMap<String, Shown>,
    autostart: bool,
}

fn info(app: &AppHandle) -> Info {
    let list = screens(app);
    let saved = app.state::<Widgets>().saved.lock().unwrap().clone();
    let widgets = KINDS
        .iter()
        .map(|(key, name, _, _)| {
            let w = saved.get(*key).cloned().unwrap_or_default();
            let (s, p) = resolve(key, &w, &list).map(|(s, p)| (s.id, p)).unwrap_or_default();
            (key.to_string(), Shown { on: w.on, name, screen: s, x: p.x, y: p.y, w: p.w, h: p.h })
        })
        .collect();
    Info { screens: list, widgets, autostart: crate::autostart_on(app) }
}

#[tauri::command]
pub fn widgets_info(app: AppHandle) -> Info {
    info(&app)
}

// async: building a window from a synchronous command can hang on Windows
#[tauri::command]
pub async fn widget_set(app: AppHandle, key: String, on: bool) -> Result<Info, String> {
    kind(&key).ok_or("no such widget")?;
    {
        let st = app.state::<Widgets>();
        st.saved.lock().unwrap().entry(key.clone()).or_default().on = on;
        st.dirty.store(true, Ordering::SeqCst);
    }
    if on {
        open(&app, &key)?;
    } else {
        close(&app, &key);
    }
    save(&app);
    Ok(info(&app))
}

// From the map in Settings → Desktop: on this screen, here (page pixels from its top left)
#[tauri::command]
pub fn widget_place(app: AppHandle, key: String, screen: String, x: f64, y: f64) -> Result<Info, String> {
    kind(&key).ok_or("no such widget")?;
    let list = screens(&app);
    let s = list.iter().find(|s| s.id == screen).ok_or("that screen is not connected")?;
    {
        let st = app.state::<Widgets>();
        let mut saved = st.saved.lock().unwrap();
        let w = saved.entry(key.clone()).or_default();
        let before = resolve(&key, w, &list).map(|(_, p)| p).unwrap_or_else(|| default_spot(&key, s));
        let spot = clamp(Spot { x: x.round(), y: y.round(), w: before.w, h: before.h }, s);
        w.home = s.id.clone();
        w.at.insert(s.id.clone(), spot);
        st.dirty.store(true, Ordering::SeqCst);
    }
    place(&app, &key);
    save(&app);
    Ok(info(&app))
}

// The main window, from a widget or the tray: shown, in front
pub fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

#[tauri::command]
pub fn show_main_window(app: AppHandle) {
    show_main(&app);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn screen(id: &str, primary: bool, w: u32, h: u32, scale: f64) -> Screen {
        Screen { id: id.into(), primary, x: 0, y: 0, w, h, scale }
    }

    #[test]
    fn a_widget_waits_on_the_main_screen_and_goes_back_home() {
        let main = screen("DISPLAY1 1920x1080", true, 1920, 1040, 1.0);
        let side = screen("DISPLAY2 2560x1440", false, 2560, 1400, 1.5);
        let mut w = Widget { on: true, home: side.id.clone(), at: BTreeMap::new() };
        w.at.insert(side.id.clone(), Spot { x: 100.0, y: 50.0, w: 300.0, h: 200.0 });
        let (s, p) = resolve("today", &w, &[main.clone(), side.clone()]).unwrap();
        assert_eq!(s.id, side.id);
        assert_eq!(p, Spot { x: 100.0, y: 50.0, w: 300.0, h: 200.0 });
        // unplugged: on the main screen, where it opens by default there
        let (s, p) = resolve("today", &w, &[main.clone()]).unwrap();
        assert_eq!(s.id, main.id);
        assert_eq!(p, clamp(default_spot("today", &main), &main));
        // plugged in again: home
        assert_eq!(resolve("today", &w, &[main, side.clone()]).unwrap().0.id, side.id);
    }

    #[test]
    fn a_widget_always_fits_on_its_screen() {
        let small = screen("A 1280x720", true, 1280, 680, 1.25); // 1024 × 544 page pixels
        let p = clamp(Spot { x: 2000.0, y: -40.0, w: 400.0, h: 900.0 }, &small);
        assert!(p.x >= 0.0 && p.x + p.w <= small.width());
        assert!(p.y >= 0.0 && p.y + p.h <= small.height());
        for (k, _, _, _) in KINDS {
            let d = clamp(default_spot(k, &small), &small);
            assert!(d.x >= 0.0 && d.x + d.w <= small.width(), "{k}");
            assert!(d.y >= 0.0 && d.y + d.h <= small.height(), "{k}");
        }
    }
}
