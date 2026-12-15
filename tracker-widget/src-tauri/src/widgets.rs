// THE DESKTOP (js/core/widgets.js, js/core/desk.js, Settings → Desktop): Cortex as the desktop of Windows.
//
// Widgets: a view of the app in a window of its own, a cell like a module of Cortex, under your windows
// and out of the taskbar. Its page is a satellite of the main window: same data, and what you change there
// goes back to it; the main window saves and syncs.
//
// The dock: the sections of Cortex and "Edit the desktop", on the primary screen (you choose it), against
// the edge you choose (never the one with the taskbar). It sits under your windows like the widgets; push
// the pointer against its edge and it comes up in front of them, until the pointer leaves it.
//
// Situations: the screens connected now are a situation ("2 screens", "One screen": rename them as you
// like). Each one keeps its widgets, its primary screen and its dock; when the screens change Cortex
// knows the situation and puts everything back. One never seen before starts with a copy of what was
// on the primary screen of the last one.
//
//   widgets.json, in Cortex's own folder:
//     { "last": "<situation>",
//       "situations": { "<the screens' ids, joined by +>": { "name", "primary": "<screen>", "dock": "left|right|top|bottom",
//           "widgets": { "<key>": { "screen", "x", "y", "w", "h", "compact" } } } } }
//   x, y from the top left of the screen's work area (the screen without the taskbar), in page pixels:
//   a widget keeps its size on a screen with another scale.
//
// Edit mode (desk_edit: the dock, Alt+Shift+E, the icon by the clock): a grid comes up over every screen
// (desk.html) and the widgets and the dock come in front of it. A widget moves and sizes on the grid,
// "−" takes it away, + opens the gallery, ✓ ends it. The dock dragged to another edge goes there; to
// another screen, and that screen is the primary one.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder, WindowEvent};

pub const GRID: f64 = 24.0; // the grid widgets snap to in edit mode (page pixels)
const DOCK: &str = "desk-dock";
const OVERLAY: &str = "desk-grid-";
const EDGES: [&str; 4] = ["left", "right", "top", "bottom"];
const MIN: (f64, f64) = (144.0, 96.0); // the smallest a widget can be

#[derive(Serialize, Deserialize, Clone, Default, Debug, PartialEq)]
pub struct Spot {
    #[serde(default)]
    screen: String,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    #[serde(default)]
    compact: bool,
}

#[derive(Serialize, Deserialize, Clone, Default, Debug)]
struct Situation {
    #[serde(default)]
    name: String,
    #[serde(default)]
    primary: String,
    #[serde(default)]
    dock: String,
    #[serde(default)]
    widgets: BTreeMap<String, Spot>,
}

#[derive(Serialize, Deserialize, Clone, Default, Debug)]
struct Saved {
    #[serde(default)]
    last: String,
    #[serde(default)]
    situations: BTreeMap<String, Situation>,
}

#[derive(Default)]
pub struct Widgets {
    saved: Mutex<Saved>,
    dirty: AtomicBool,
    pub quitting: AtomicBool,
    editing: AtomicBool,
    list: Mutex<Vec<Screen>>,                    // the screens now, for the snapping while a window moves
    pages: Mutex<BTreeMap<String, bool>>,        // the widget windows up, and whether each one is compact
    dock_size: Mutex<Option<(f64, f64)>>,        // the dock: its length along the edge, its thickness (page pixels)
    dock_at: Mutex<Option<(Screen, String)>>,    // its screen and edge
    dock_up: AtomicBool,                         // pushed up in front of your windows
}

// A screen: its work area in real pixels, its scale (1.5 = 150%), and the edge the taskbar is on ("" if none)
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct Screen {
    id: String,
    name: String,
    main: bool, // Windows' main screen
    x: i32,
    y: i32,
    w: u32,
    h: u32,
    scale: f64,
    bar: String,
}

impl Screen {
    fn width(&self) -> f64 {
        self.w as f64 / self.scale
    }
    fn height(&self) -> f64 {
        self.h as f64 / self.scale
    }
    fn has(&self, x: i32, y: i32) -> bool {
        x >= self.x && y >= self.y && x < self.x + self.w as i32 && y < self.y + self.h as i32
    }
}

// A key is what the page is told it is: letters, digits and _, nothing else gets into the window
fn valid(key: &str) -> Result<(), String> {
    let ok = (2..=24).contains(&key.len())
        && key != "dock"
        && key.starts_with(|c: char| c.is_ascii_lowercase())
        && key.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_');
    if ok {
        Ok(())
    } else {
        Err("no such widget".into())
    }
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
    let main = app.primary_monitor().ok().flatten().map(|m| *m.position());
    let mut list: Vec<Screen> = app
        .available_monitors()
        .unwrap_or_default()
        .iter()
        .map(|m| {
            let a = m.work_area();
            let (p, s) = (*m.position(), *m.size());
            // the taskbar takes a strip of the screen off its work area
            let bar = if a.position.y > p.y {
                "top"
            } else if a.position.x > p.x {
                "left"
            } else if a.position.x + (a.size.width as i32) < p.x + s.width as i32 {
                "right"
            } else if a.position.y + (a.size.height as i32) < p.y + s.height as i32 {
                "bottom"
            } else {
                // a taskbar that hides itself leaves the work area whole: Windows still knows its edge
                hidden_bar(p.x, p.y, p.x + s.width as i32, p.y + s.height as i32)
            };
            // the name Windows gives the screen and its size: the same screen plugged in again is the same one
            let name = m.name().cloned().unwrap_or_else(|| "screen".into());
            Screen {
                id: format!("{} {}x{}", name.trim_start_matches(r"\\.\"), s.width, s.height),
                name: String::new(),
                main: Some(p) == main,
                x: a.position.x,
                y: a.position.y,
                w: a.size.width,
                h: a.size.height,
                scale: if m.scale_factor() > 0.0 { m.scale_factor() } else { 1.0 },
                bar: bar.into(),
            }
        })
        .collect();
    name_screens(&mut list);
    list
}

#[cfg(windows)]
fn hidden_bar(l: i32, t: i32, r: i32, b: i32) -> &'static str {
    use windows::Win32::Foundation::RECT;
    use windows::Win32::UI::Shell::{SHAppBarMessage, ABM_GETAUTOHIDEBAREX, APPBARDATA};
    for (edge, name) in [(3u32, "bottom"), (1, "top"), (0, "left"), (2, "right")] {
        let mut d = APPBARDATA { cbSize: std::mem::size_of::<APPBARDATA>() as u32, uEdge: edge, rc: RECT { left: l, top: t, right: r, bottom: b }, ..Default::default() };
        if unsafe { SHAppBarMessage(ABM_GETAUTOHIDEBAREX, &mut d) } != 0 {
            return name;
        }
    }
    ""
}
#[cfg(not(windows))]
fn hidden_bar(_: i32, _: i32, _: i32, _: i32) -> &'static str {
    ""
}

// "Screen 1", "Screen 2"… from left to right (as the grid of edit mode and Settings → Desktop say them)
fn name_screens(list: &mut [Screen]) {
    let mut order: Vec<usize> = (0..list.len()).collect();
    order.sort_by_key(|&i| (list[i].x, list[i].y));
    let one = list.len() == 1;
    for (n, &i) in order.iter().enumerate() {
        list[i].name = if one { "This screen".into() } else { format!("Screen {}", n + 1) };
    }
}

fn screen_at(list: &[Screen], x: i32, y: i32) -> Option<&Screen> {
    let near = |s: &&Screen| {
        let dx = (x - (s.x + s.w as i32 / 2)) as i64;
        let dy = (y - (s.y + s.h as i32 / 2)) as i64;
        dx * dx + dy * dy
    };
    list.iter().find(|s| s.has(x, y)).or_else(|| list.iter().min_by_key(near))
}

// The situation: which screens are connected, whatever their order
fn situation_key(list: &[Screen]) -> String {
    let mut ids: Vec<&str> = list.iter().map(|s| s.id.as_str()).collect();
    ids.sort_unstable();
    ids.join(" + ")
}

fn first_name(n: usize) -> String {
    if n == 1 { "One screen".into() } else { format!("{n} screens") }
}

// The primary screen of a situation: the one you chose, or (unplugged) Windows' main one
fn primary_of(sit: &Situation, list: &[Screen]) -> Option<Screen> {
    list.iter().find(|s| s.id == sit.primary).or_else(|| list.iter().find(|s| s.main)).or(list.first()).cloned()
}

// The edge of the dock: the one you chose, never the taskbar's
fn edge_of(sit: &Situation, s: &Screen) -> &'static str {
    let free: Vec<&'static str> = EDGES.iter().copied().filter(|e| *e != s.bar).collect();
    free.iter().copied().find(|e| *e == sit.dock).unwrap_or(free[0])
}

// A situation never seen before: what was on the primary screen of the last one, on its primary screen
fn new_situation(prev: Option<&Situation>, list: &[Screen]) -> Situation {
    let main = list.iter().find(|s| s.main).or(list.first());
    let to = prev.and_then(|p| list.iter().find(|s| s.id == p.primary)).or(main).cloned();
    let mut widgets = BTreeMap::new();
    if let (Some(p), Some(to)) = (prev, &to) {
        for (k, sp) in &p.widgets {
            if sp.screen == p.primary {
                widgets.insert(k.clone(), clamp(Spot { screen: to.id.clone(), ..sp.clone() }, to));
            }
        }
    }
    Situation {
        name: first_name(list.len()),
        primary: to.map(|s| s.id).unwrap_or_default(),
        dock: prev.map(|p| p.dock.clone()).unwrap_or_default(),
        widgets,
    }
}

fn snap(v: f64) -> f64 {
    (v / GRID).round() * GRID
}

// All of it on the screen
fn clamp(mut p: Spot, s: &Screen) -> Spot {
    let (sw, sh) = (s.width(), s.height());
    p.w = p.w.max(MIN.0).min(sw - 16.0);
    p.h = p.h.max(MIN.1).min(sh - 16.0);
    p.x = p.x.min(sw - p.w).max(0.0);
    p.y = p.y.min(sh - p.h).max(0.0);
    p
}

// Two widgets closer than a square of the grid are in each other's way
fn crowds(a: &Spot, b: &Spot) -> bool {
    a.x < b.x + b.w + GRID && b.x < a.x + a.w + GRID && a.y < b.y + b.h + GRID && b.y < a.y + a.h + GRID
}

// Where a new widget goes on a screen: the first free place on the grid, from the top right corner
// down, then column by column to the left
fn free_spot(w: f64, h: f64, s: &Screen, taken: &[Spot]) -> Spot {
    let (sw, sh) = (s.width(), s.height());
    let (w, h) = (w.min(sw - 2.0 * GRID), h.min(sh - 2.0 * GRID));
    let right = ((sw - GRID - w) / GRID).floor() * GRID;
    let mut x = right;
    while x >= GRID - 0.5 {
        let mut y = GRID;
        while y + h <= sh - GRID + 0.5 {
            let p = Spot { screen: s.id.clone(), x, y, w, h, compact: false };
            if !taken.iter().any(|t| crowds(&p, t)) {
                return p;
            }
            y += GRID;
        }
        x -= GRID;
    }
    Spot { screen: s.id.clone(), x: right.max(0.0), y: GRID, w, h, compact: false }
}

// The situation now (made if it is new), and the screens
fn now(app: &AppHandle) -> (String, Situation, Vec<Screen>) {
    let list = app.state::<Widgets>().list.lock().unwrap().clone();
    let list = if list.is_empty() { screens(app) } else { list };
    let key = situation_key(&list);
    let st = app.state::<Widgets>();
    let mut saved = st.saved.lock().unwrap();
    if !saved.situations.contains_key(&key) {
        let prev = saved.situations.get(&saved.last).cloned();
        saved.situations.insert(key.clone(), new_situation(prev.as_ref(), &list));
        st.dirty.store(true, Ordering::SeqCst);
    }
    if saved.last != key {
        saved.last = key.clone();
        st.dirty.store(true, Ordering::SeqCst);
    }
    let sit = saved.situations[&key].clone();
    (key, sit, list)
}

// Change the situation now, and remember it
fn change(app: &AppHandle, f: impl FnOnce(&mut Situation, &[Screen])) {
    let (key, _, list) = now(app);
    let st = app.state::<Widgets>();
    if let Some(sit) = st.saved.lock().unwrap().situations.get_mut(&key) {
        f(sit, &list);
    }
    st.dirty.store(true, Ordering::SeqCst);
    save(app);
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

// ----------------------------------------------------------------------------------------------------
// The windows
// ----------------------------------------------------------------------------------------------------

// A window of the desktop (a widget or the dock): under the other windows, out of the taskbar, see-through.
// Windows lets only the thread of the window hook into it (SetWindowSubclass): the window is made here,
// off that thread (making it there would wait on itself), and hooked there.
fn build(app: &AppHandle, lbl: &str, hook: &str, title: &str, script: String) -> Result<tauri::WebviewWindow, String> {
    let win = WebviewWindowBuilder::new(app, lbl, WebviewUrl::App("index.html".into()))
        .title(title)
        .initialization_script(script)
        .inner_size(360.0, 360.0)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(false)
        .skip_taskbar(true)
        .always_on_bottom(true)
        .focused(false)
        .visible(false)
        .build()
        .map_err(|e| e.to_string())?;
    #[cfg(windows)]
    if let Ok(hwnd) = win.hwnd() {
        let (a, k, h) = (app.clone(), hook.to_string(), hwnd.0 as isize);
        let _ = app.run_on_main_thread(move || {
            let hwnd = windows::Win32::Foundation::HWND(h as _);
            crate::glass::install(hwnd);
            native::watch(&a, hwnd, &k);
            restack(&a);
        });
    }
    let k = hook.to_string();
    let h = app.clone();
    win.on_window_event(move |e| {
        if let WindowEvent::Destroyed = e {
            #[cfg(windows)]
            native::forget(&k);
            if k != "dock" {
                h.state::<Widgets>().pages.lock().unwrap().remove(&k);
            }
        }
    });
    Ok(win)
}

fn set_rect(win: &tauri::WebviewWindow, s: &Screen, x: f64, y: f64, w: f64, h: f64) {
    // first onto the screen (Windows may rescale it there), then the size for that screen
    let _ = win.set_position(PhysicalPosition::new(s.x + (x * s.scale).round() as i32, s.y + (y * s.scale).round() as i32));
    let _ = win.set_size(PhysicalSize::new((w * s.scale).round() as u32, (h * s.scale).round() as u32));
}

// A widget, where it is in the situation now; its page made again if it changed from compact to whole
fn open(app: &AppHandle, key: &str, spot: &Spot, list: &[Screen]) -> Result<(), String> {
    valid(key)?;
    let st = app.state::<Widgets>();
    let s = list.iter().find(|s| s.id == spot.screen).or_else(|| list.first()).ok_or("no screen")?.clone();
    let p = clamp(spot.clone(), &s);
    if let Some(win) = app.get_webview_window(&label(key)) {
        if st.pages.lock().unwrap().get(key) == Some(&spot.compact) {
            set_rect(&win, &s, p.x, p.y, p.w, p.h);
            return Ok(());
        }
        let _ = win.destroy();
    }
    let script = format!("window.__CORTEX_WIDGET__ = '{key}'; window.__CORTEX_COMPACT__ = {};", spot.compact);
    let win = build(app, &label(key), key, &format!("Cortex · {key}"), script)?;
    st.pages.lock().unwrap().insert(key.to_string(), spot.compact);
    set_rect(&win, &s, p.x, p.y, p.w, p.h);
    show_quiet(app, &win);
    Ok(())
}

// Shown without taking the keyboard from the window you are in: Windows hands it to a window that
// appears, and these appear by themselves (at sign in, when the screens change). The check runs on the
// thread of the windows after the showing, which goes there first.
fn show_quiet(app: &AppHandle, win: &tauri::WebviewWindow) {
    #[cfg(windows)]
    {
        let before = native::foreground().0;
        let _ = win.show();
        let w = win.clone();
        let _ = app.run_on_main_thread(move || {
            let me = w.hwnd().map(|h| h.0 as isize).unwrap_or(0);
            if before != 0 && before != me && native::foreground().0 == me {
                native::give_back(before);
            }
        });
    }
    #[cfg(not(windows))]
    {
        let _ = app;
        let _ = win.show();
    }
}

// The dock: on the primary screen, in the middle of its edge
fn place_dock(app: &AppHandle, sit: &Situation, list: &[Screen]) {
    let Some(s) = primary_of(sit, list) else { return };
    let edge = edge_of(sit, &s);
    let st = app.state::<Widgets>();
    let changed = st.dock_at.lock().unwrap().as_ref().map(|(o, e)| o != &s || e != edge).unwrap_or(true);
    *st.dock_at.lock().unwrap() = Some((s.clone(), edge.to_string()));
    let Some(win) = app.get_webview_window(DOCK) else { return };
    let (long, thick) = st.dock_size.lock().unwrap().unwrap_or((440.0, 72.0));
    let (sw, sh) = (s.width(), s.height());
    let (x, y, w, h) = match edge {
        "left" => (0.0, (sh - long) / 2.0, thick, long),
        "right" => (sw - thick, (sh - long) / 2.0, thick, long),
        "top" => ((sw - long) / 2.0, 0.0, long, thick),
        _ => ((sw - long) / 2.0, sh - thick, long, thick),
    };
    set_rect(&win, &s, x.round(), y.round(), w, h);
    if changed {
        let _ = app.emit("dock-edge", edge);
    }
}

fn open_dock(app: &AppHandle, sit: &Situation, list: &[Screen]) -> Result<(), String> {
    if app.get_webview_window(DOCK).is_none() {
        let win = build(app, DOCK, "dock", "Cortex · Dock", "window.__CORTEX_WIDGET__ = 'dock';".into())?;
        place_dock(app, sit, list);
        show_quiet(app, &win);
    } else {
        place_dock(app, sit, list);
    }
    Ok(())
}

// Everything where the situation now wants it: its widgets up and in place, the others closed, the dock
pub fn sync(app: &AppHandle) {
    let (_, sit, list) = now(app);
    for (lbl, win) in app.webview_windows() {
        if let Some(k) = lbl.strip_prefix("widget-") {
            if !sit.widgets.contains_key(k) {
                let _ = win.destroy();
            }
        }
    }
    for (k, spot) in &sit.widgets {
        if let Err(e) = open(app, k, spot, &list) {
            eprintln!("widget {k}: {e}");
        }
    }
    if let Err(e) = open_dock(app, &sit, &list) {
        eprintln!("dock: {e}");
    }
    save(app);
    restack(app);
}

// Cortex stays (next to the clock) when you close its window: the desktop is there
pub fn on_desktop(app: &AppHandle) -> bool {
    app.get_webview_window(DOCK).is_some()
}

// In front or behind: in edit mode all of them, above the grid; the dock also while it is pushed up.
// Sizing from the edges only in edit mode.
pub fn restack(app: &AppHandle) {
    let st = app.state::<Widgets>();
    let edit = st.editing.load(Ordering::SeqCst);
    let up = st.dock_up.load(Ordering::SeqCst);
    for (lbl, win) in app.webview_windows() {
        let widget = lbl.starts_with("widget-");
        if !widget && lbl != DOCK {
            continue;
        }
        if widget {
            let _ = win.set_resizable(edit);
        }
        #[cfg(windows)]
        if let Ok(h) = win.hwnd() {
            native::set_top(h, edit || (!widget && up));
        }
    }
}

// The dock comes up when the pointer is pushed against its edge (two looks in a row, a tenth of a second),
// and goes back under your windows once the pointer is away from it
fn watch_dock(app: &AppHandle) {
    let h = app.clone();
    std::thread::spawn(move || {
        let mut pushed = 0u32;
        loop {
            std::thread::sleep(Duration::from_millis(50));
            let st = h.state::<Widgets>();
            if st.editing.load(Ordering::SeqCst) {
                continue;
            }
            let Some(win) = h.get_webview_window(DOCK) else { continue };
            let Some((s, edge)) = st.dock_at.lock().unwrap().clone() else { continue };
            let (Ok(p), Ok(z), Ok(c)) = (win.outer_position(), win.outer_size(), h.cursor_position()) else { continue };
            let (cx, cy) = (c.x.floor() as i32, c.y.floor() as i32);
            let (l, t, r, b) = (p.x, p.y, p.x + z.width as i32, p.y + z.height as i32);
            let reach = (48.0 * s.scale) as i32;
            let along = |a: i32, from: i32, to: i32| a >= from - reach && a <= to + reach;
            let at_edge = match edge.as_str() {
                "left" => (cx - s.x).abs() <= 1 && along(cy, t, b),
                "right" => (cx - (s.x + s.w as i32 - 1)).abs() <= 1 && along(cy, t, b),
                "top" => (cy - s.y).abs() <= 1 && along(cx, l, r),
                _ => (cy - (s.y + s.h as i32 - 1)).abs() <= 1 && along(cx, l, r),
            };
            let m = (16.0 * s.scale) as i32;
            let inside = cx >= l - m && cx <= r + m && cy >= t - m && cy <= b + m;
            pushed = if at_edge { pushed + 1 } else { 0 };
            let up = st.dock_up.load(Ordering::SeqCst);
            if !up && pushed >= 2 {
                st.dock_up.store(true, Ordering::SeqCst);
                restack(&h);
            } else if up && !at_edge && !inside {
                st.dock_up.store(false, Ordering::SeqCst);
                restack(&h);
            }
        }
    });
}

// At start: the desktop of the situation now; then, every two seconds, a look at the screens
pub fn start(app: &AppHandle) {
    let st = app.state::<Widgets>();
    if let Some(raw) = file(app).and_then(|f| fs::read(f).ok()) {
        // a file from before situations (one list of widgets) reads as empty: they were all off
        if let Ok(mut saved) = serde_json::from_slice::<Saved>(&raw) {
            for sit in saved.situations.values_mut() {
                sit.widgets.retain(|k, _| valid(k).is_ok());
            }
            *st.saved.lock().unwrap() = saved;
        }
    }
    let h = app.clone();
    std::thread::spawn(move || {
        *h.state::<Widgets>().list.lock().unwrap() = screens(&h);
        sync(&h);
        let mut layout = format!("{:?}", h.state::<Widgets>().list.lock().unwrap());
        let mut tick = 0u32;
        loop {
            std::thread::sleep(Duration::from_millis(500));
            save(&h);
            tick += 1;
            if tick % 4 != 0 {
                continue;
            }
            // a screen came or went (or changed size, scale, taskbar): the situation, and everything to its place
            let list = screens(&h);
            let now = format!("{list:?}");
            if now != layout {
                layout = now;
                *h.state::<Widgets>().list.lock().unwrap() = list;
                sync(&h);
                let _ = h.emit("desk-changed", ());
            }
        }
    });
    watch_dock(app);
}

// A move by hand is over (native::proc, WM_EXITSIZEMOVE): where it is now is its place
pub fn moved(app: &AppHandle, key: &str, _sized: bool) {
    if key == "dock" {
        dock_moved(app);
        return;
    }
    let Some(win) = app.get_webview_window(&label(key)) else { return };
    let (Ok(pos), Ok(size)) = (win.outer_position(), win.outer_size()) else { return };
    let (_, _, list) = now(app);
    let Some(s) = screen_at(&list, pos.x + size.width as i32 / 2, pos.y + size.height as i32 / 2).cloned() else { return };
    let k = key.to_string();
    change(app, |sit, _| {
        let compact = sit.widgets.get(&k).map(|w| w.compact).unwrap_or(false);
        let spot = Spot {
            screen: s.id.clone(),
            x: ((pos.x - s.x) as f64 / s.scale).round(),
            y: ((pos.y - s.y) as f64 / s.scale).round(),
            w: (size.width as f64 / s.scale).round(),
            h: (size.height as f64 / s.scale).round(),
            compact,
        };
        sit.widgets.insert(k, spot);
    });
    restack(app);
    let _ = app.emit("desk-changed", ());
}

// The dock let go: the nearest edge it may be on, of the screen it is over (the primary one now)
fn dock_moved(app: &AppHandle) {
    let Some(win) = app.get_webview_window(DOCK) else { return };
    let (Ok(p), Ok(z)) = (win.outer_position(), win.outer_size()) else { return };
    let (cx, cy) = (p.x + z.width as i32 / 2, p.y + z.height as i32 / 2);
    let (_, _, list) = now(app);
    let Some(s) = screen_at(&list, cx, cy).cloned() else { return };
    let gap = |e: &str| match e {
        "left" => cx - s.x,
        "right" => s.x + s.w as i32 - cx,
        "top" => cy - s.y,
        _ => s.y + s.h as i32 - cy,
    };
    let edge = EDGES.iter().copied().filter(|e| *e != s.bar).min_by_key(|e| gap(e)).unwrap_or("left");
    change(app, |sit, _| {
        sit.primary = s.id.clone();
        sit.dock = edge.into();
    });
    let (_, sit, list) = now(app);
    place_dock(app, &sit, &list);
    restack(app);
    let _ = app.emit("desk-changed", ());
}

// ----------------------------------------------------------------------------------------------------
// What the pages ask
// ----------------------------------------------------------------------------------------------------

#[derive(Serialize)]
pub struct Row {
    key: String,
    name: String,
    screens: usize,
    widgets: usize,
    now: bool,
}

#[derive(Serialize)]
pub struct Info {
    screens: Vec<Screen>,
    situation: String,
    name: String,
    primary: String,
    dock: String,
    editing: bool,
    widgets: BTreeMap<String, Spot>,
    situations: Vec<Row>,
    autostart: bool,
    grid: f64,
}

fn info(app: &AppHandle) -> Info {
    let (key, sit, list) = now(app);
    let primary = primary_of(&sit, &list);
    let dock = primary.as_ref().map(|s| edge_of(&sit, s)).unwrap_or("left").to_string();
    let situations = app
        .state::<Widgets>()
        .saved
        .lock()
        .unwrap()
        .situations
        .iter()
        .map(|(k, s)| Row { key: k.clone(), name: s.name.clone(), screens: k.split(" + ").count(), widgets: s.widgets.len(), now: *k == key })
        .collect();
    Info {
        screens: list,
        situation: key,
        name: sit.name.clone(),
        primary: primary.map(|s| s.id).unwrap_or_default(),
        dock,
        editing: app.state::<Widgets>().editing.load(Ordering::SeqCst),
        widgets: sit.widgets,
        situations,
        autostart: crate::autostart_on(app),
        grid: GRID,
    }
}

#[tauri::command]
pub fn desk_info(app: AppHandle) -> Info {
    info(&app)
}

// "cursor": the screen the pointer is on; or a screen's id
fn which_screen(app: &AppHandle, list: &[Screen], what: &str) -> Option<Screen> {
    if what == "cursor" {
        let c = app.cursor_position().ok()?;
        return screen_at(list, c.x as i32, c.y as i32).cloned();
    }
    list.iter().find(|s| s.id == what).cloned()
}

// On the desktop (the gallery): on that screen (or the primary one), in the first free place, this size.
// Already there: it comes to that screen, with this size.
// async: building a window from a synchronous command can hang on Windows
#[tauri::command]
pub async fn widget_add(app: AppHandle, key: String, screen: Option<String>, w: f64, h: f64, compact: bool) -> Result<Info, String> {
    valid(&key)?;
    let (_, sit, list) = now(&app);
    let s = screen.as_deref().and_then(|s| which_screen(&app, &list, s)).or_else(|| primary_of(&sit, &list)).ok_or("no screen")?;
    let taken: Vec<Spot> = sit.widgets.iter().filter(|(k, o)| **k != key && o.screen == s.id).map(|(_, o)| o.clone()).collect();
    let mut spot = free_spot(snap(w.clamp(MIN.0, 2400.0)), snap(h.clamp(MIN.1, 1600.0)), &s, &taken);
    spot.compact = compact;
    let k = key.clone();
    let put = spot.clone();
    change(&app, move |sit, _| {
        sit.widgets.insert(k, put);
    });
    open(&app, &key, &spot, &list)?;
    restack(&app);
    let _ = app.emit("desk-changed", ());
    Ok(info(&app))
}

// Off the desktop ("−" in edit mode)
#[tauri::command]
pub fn widget_remove(app: AppHandle, key: String) -> Result<Info, String> {
    valid(&key)?;
    let k = key.clone();
    change(&app, move |sit, _| {
        sit.widgets.remove(&k);
    });
    if let Some(win) = app.get_webview_window(&label(&key)) {
        let _ = win.destroy();
    }
    let _ = app.emit("desk-changed", ());
    Ok(info(&app))
}

#[cfg(windows)]
static BEFORE_EDIT: std::sync::atomic::AtomicIsize = std::sync::atomic::AtomicIsize::new(0);

// Edit mode on, off, or the other way round (None): a grid over every screen
#[tauri::command]
pub async fn desk_edit(app: AppHandle, on: Option<bool>) -> Result<Info, String> {
    let st = app.state::<Widgets>();
    let now_on = on.unwrap_or(!st.editing.load(Ordering::SeqCst));
    let was = st.editing.swap(now_on, Ordering::SeqCst);
    let grids: Vec<tauri::WebviewWindow> = app.webview_windows().into_iter().filter(|(l, _)| l.starts_with(OVERLAY)).map(|(_, w)| w).collect();
    if now_on && grids.is_empty() {
        // the window you were in gets the keyboard back at the end
        #[cfg(windows)]
        if !was {
            BEFORE_EDIT.store(native::foreground().0, Ordering::SeqCst);
        }
        #[cfg(not(windows))]
        let _ = was;
        st.dock_up.store(false, Ordering::SeqCst);
        let list = screens(&app);
        *st.list.lock().unwrap() = list.clone();
        let here = which_screen(&app, &list, "cursor").map(|s| s.id);
        for (i, s) in list.iter().enumerate() {
            let desk = serde_json::json!({ "screen": s.id, "grid": GRID });
            let win = WebviewWindowBuilder::new(&app, format!("{OVERLAY}{i}"), WebviewUrl::App("desk.html".into()))
                .title("Cortex · Edit the desktop")
                .initialization_script(format!("window.__CORTEX_DESK__ = {desk};"))
                .decorations(false)
                .transparent(true)
                .shadow(false)
                .resizable(false)
                .skip_taskbar(true)
                .always_on_top(true)
                .focused(false)
                .visible(false)
                .build()
                .map_err(|e| e.to_string())?;
            let _ = win.set_position(PhysicalPosition::new(s.x, s.y));
            let _ = win.set_size(PhysicalSize::new(s.w, s.h));
            let h = app.clone();
            // clicked, a grid comes to the front: the widgets and the dock go back above it
            win.on_window_event(move |e| {
                if let WindowEvent::Focused(true) = e {
                    restack(&h);
                }
            });
            let _ = win.show();
            if here.as_deref() == Some(s.id.as_str()) {
                let _ = win.set_focus();
            }
        }
    } else if !now_on {
        for w in grids {
            let _ = w.destroy();
        }
        #[cfg(windows)]
        {
            let back = BEFORE_EDIT.swap(0, Ordering::SeqCst);
            if back != 0 {
                let _ = app.run_on_main_thread(move || native::give_back(back));
            }
        }
    }
    restack(&app);
    let _ = app.emit("desk-edit", now_on);
    Ok(info(&app))
}

// The primary screen (the chip in edit mode, Settings → Desktop): the dock goes there
#[tauri::command]
pub fn desk_primary(app: AppHandle, screen: String) -> Result<Info, String> {
    let (_, _, list) = now(&app);
    let s = list.iter().find(|s| s.id == screen).ok_or("that screen is not connected")?.clone();
    change(&app, |sit, _| sit.primary = s.id.clone());
    let (_, sit, list) = now(&app);
    place_dock(&app, &sit, &list);
    restack(&app);
    let _ = app.emit("desk-changed", ());
    Ok(info(&app))
}

// The dock on another edge of the primary screen (a place shown in edit mode)
#[tauri::command]
pub fn desk_dock(app: AppHandle, edge: String) -> Result<Info, String> {
    if !EDGES.contains(&edge.as_str()) {
        return Err("no such edge".into());
    }
    change(&app, |sit, _| sit.dock = edge.clone());
    let (_, sit, list) = now(&app);
    place_dock(&app, &sit, &list);
    restack(&app);
    let _ = app.emit("desk-changed", ());
    Ok(info(&app))
}

// The dock's page measured itself: its length along the edge and its thickness
#[tauri::command]
pub fn dock_fit(app: AppHandle, long: f64, thick: f64) {
    let size = (long.clamp(60.0, 1600.0).ceil(), thick.clamp(40.0, 200.0).ceil());
    let st = app.state::<Widgets>();
    if *st.dock_size.lock().unwrap() == Some(size) {
        return;
    }
    *st.dock_size.lock().unwrap() = Some(size);
    let (_, sit, list) = now(&app);
    place_dock(&app, &sit, &list);
}

// A situation renamed, or forgotten (not the one now)
#[tauri::command]
pub fn desk_situation(app: AppHandle, key: String, name: Option<String>, forget: Option<bool>) -> Result<Info, String> {
    let (now_key, _, _) = now(&app);
    {
        let st = app.state::<Widgets>();
        let mut saved = st.saved.lock().unwrap();
        if forget == Some(true) {
            if key == now_key {
                return Err("this is the situation now".into());
            }
            saved.situations.remove(&key);
        } else if let Some(n) = name {
            let n: String = n.chars().filter(|c| !c.is_control()).take(40).collect();
            let sit = saved.situations.get_mut(&key).ok_or("no such situation")?;
            sit.name = if n.trim().is_empty() { first_name(key.split(" + ").count()) } else { n.trim().to_string() };
        }
        st.dirty.store(true, Ordering::SeqCst);
    }
    save(&app);
    let _ = app.emit("desk-changed", ());
    Ok(info(&app))
}

// The main window, from the dock, a widget or the tray: shown, in front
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

// A window's edges (left, top, right, bottom, in real pixels) on the grid of its screen. Moving (no edge):
// its corner on a point of the grid, its size as it is. Sizing from an edge or corner (WMSZ_*: 1 left,
// 2 right, 3 top, 4 top left, 5 top right, 6 bottom, 7 bottom left, 8 bottom right): only those edges.
pub(crate) fn on_grid(r: [i32; 4], s: &Screen, edge: Option<u32>) -> [i32; 4] {
    let cell = GRID * s.scale;
    let on = |v: i32, o: i32| o + (((v - o) as f64 / cell).round() * cell).round() as i32;
    let [mut l, mut t, mut rr, mut b] = r;
    match edge {
        None => {
            let (w, h) = (rr - l, b - t);
            l = on(l, s.x);
            t = on(t, s.y);
            rr = l + w;
            b = t + h;
        }
        Some(e) => {
            if matches!(e, 1 | 4 | 7) {
                l = on(l, s.x);
            }
            if matches!(e, 2 | 5 | 8) {
                rr = on(rr, s.x);
            }
            if matches!(e, 3 | 4 | 5) {
                t = on(t, s.y);
            }
            if matches!(e, 6 | 7 | 8) {
                b = on(b, s.y);
            }
            // never smaller than a widget can be
            let (mw, mh) = ((MIN.0 * s.scale).ceil() as i32, (MIN.1 * s.scale).ceil() as i32);
            if rr - l < mw {
                if matches!(e, 1 | 4 | 7) {
                    l = rr - mw;
                } else {
                    rr = l + mw;
                }
            }
            if b - t < mh {
                if matches!(e, 3 | 4 | 5) {
                    t = b - mh;
                } else {
                    b = t + mh;
                }
            }
        }
    }
    [l, t, rr, b]
}

// WINDOWS: what Tauri does not say about a window being moved by hand. Each window of the desktop gets
// this procedure in front of its own:
//   WM_ENTERSIZEMOVE    it comes in front of everything while you move it
//   WM_MOVING/SIZING    in edit mode a widget's edges snap to the grid
//   WM_EXITSIZEMOVE     done (widgets::moved: its new place)
//   WM_WINDOWPOSCHANGING  the window library puts an always-on-bottom window at the bottom at every
//                       change: when it must be in front, it goes on top of everything instead
#[cfg(windows)]
mod native {
    use super::Widgets;
    use std::sync::{Mutex, OnceLock};
    use tauri::{AppHandle, Manager};
    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM};
    use windows::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
    use windows::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetWindowThreadProcessId, SetForegroundWindow, SetWindowPos, HWND_NOTOPMOST, HWND_TOPMOST, SWP_ASYNCWINDOWPOS, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, WINDOWPOS,
        WM_ENTERSIZEMOVE, WM_EXITSIZEMOVE, WM_MOVING, WM_SIZING, WM_WINDOWPOSCHANGING,
    };

    struct Win {
        hwnd: isize,
        key: String,
        top: bool,    // in front for a reason that lasts (edit mode, the dock pushed up)
        moving: bool, // in front while it moves
        sized: bool,  // this move changes its size
    }

    static APP: OnceLock<AppHandle> = OnceLock::new();
    static WINS: Mutex<Vec<Win>> = Mutex::new(Vec::new());

    fn with<T>(hwnd: isize, f: impl FnOnce(&mut Win) -> T) -> Option<T> {
        WINS.lock().unwrap().iter_mut().find(|w| w.hwnd == hwnd).map(f)
    }

    pub fn watch(app: &AppHandle, hwnd: HWND, key: &str) {
        let _ = APP.set(app.clone());
        WINS.lock().unwrap().push(Win { hwnd: hwnd.0 as isize, key: key.to_string(), top: false, moving: false, sized: false });
        unsafe {
            let _ = SetWindowSubclass(hwnd, Some(proc), 0xC0A8, 0);
        }
    }

    // the window you are in now, and whether it is one of Cortex's
    pub fn foreground() -> (isize, bool) {
        let h = unsafe { GetForegroundWindow() };
        let mut pid = 0u32;
        unsafe { GetWindowThreadProcessId(h, Some(&mut pid)) };
        (h.0 as isize, pid == std::process::id())
    }

    // the keyboard back to the window you were in
    pub fn give_back(h: isize) {
        unsafe {
            let _ = SetForegroundWindow(HWND(h as _));
        }
    }

    pub fn forget(key: &str) {
        WINS.lock().unwrap().retain(|w| w.key != key);
    }

    fn front(hwnd: HWND, on: bool) {
        unsafe {
            let _ = SetWindowPos(hwnd, Some(if on { HWND_TOPMOST } else { HWND_NOTOPMOST }), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS);
        }
    }

    pub fn set_top(hwnd: HWND, on: bool) {
        let moving = with(hwnd.0 as isize, |w| {
            w.top = on;
            w.moving
        })
        .unwrap_or(false);
        front(hwnd, on || moving);
    }

    fn set_moving(hwnd: HWND, on: bool) {
        let top = with(hwnd.0 as isize, |w| {
            w.moving = on;
            w.top
        })
        .unwrap_or(false);
        front(hwnd, on || top);
    }

    fn editing() -> bool {
        APP.get().map(|a| a.state::<Widgets>().editing.load(std::sync::atomic::Ordering::SeqCst)).unwrap_or(false)
    }

    // The edges of r on the grid of the screen it is on; while sizing, only the edges being dragged
    fn snap(r: &mut RECT, edge: Option<u32>) {
        let Some(app) = APP.get() else { return };
        let list = app.state::<Widgets>().list.lock().unwrap().clone();
        let Some(s) = super::screen_at(&list, (r.left + r.right) / 2, (r.top + r.bottom) / 2) else { return };
        [r.left, r.top, r.right, r.bottom] = super::on_grid([r.left, r.top, r.right, r.bottom], s, edge);
    }

    unsafe extern "system" fn proc(hwnd: HWND, msg: u32, wparam: WPARAM, lparam: LPARAM, _id: usize, _data: usize) -> LRESULT {
        let id = hwnd.0 as isize;
        let widget = || with(id, |w| w.key != "dock").unwrap_or(false);
        match msg {
            WM_ENTERSIZEMOVE => {
                with(id, |w| w.sized = false);
                set_moving(hwnd, true);
            }
            WM_MOVING if editing() && widget() => snap(unsafe { &mut *(lparam.0 as *mut RECT) }, None),
            WM_SIZING => {
                with(id, |w| w.sized = true);
                if editing() && widget() {
                    snap(unsafe { &mut *(lparam.0 as *mut RECT) }, Some(wparam.0 as u32));
                }
            }
            WM_EXITSIZEMOVE => {
                let done = with(id, |w| {
                    w.moving = false;
                    (w.key.clone(), w.sized, w.top)
                });
                if let Some((key, sized, top)) = done {
                    front(hwnd, top);
                    if let Some(app) = APP.get().cloned() {
                        std::thread::spawn(move || super::moved(&app, &key, sized));
                    }
                }
            }
            WM_WINDOWPOSCHANGING => {
                let r = unsafe { DefSubclassProc(hwnd, msg, wparam, lparam) };
                if with(id, |w| w.top || w.moving).unwrap_or(false) {
                    let wp = unsafe { &mut *(lparam.0 as *mut WINDOWPOS) };
                    wp.hwndInsertAfter = HWND_TOPMOST;
                    wp.flags &= !SWP_NOZORDER;
                }
                return r;
            }
            _ => {}
        }
        unsafe { DefSubclassProc(hwnd, msg, wparam, lparam) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn screen(id: &str, main: bool, w: u32, h: u32, scale: f64) -> Screen {
        Screen { id: id.into(), name: String::new(), main, x: 0, y: 0, w, h, scale, bar: String::new() }
    }

    #[test]
    fn a_situation_is_the_screens_connected_whatever_their_order() {
        let a = screen("DISPLAY1 1920x1080", true, 1920, 1040, 1.25);
        let b = screen("DISPLAY2 1920x1080", false, 1920, 1080, 1.0);
        assert_eq!(situation_key(&[a.clone(), b.clone()]), situation_key(&[b.clone(), a.clone()]));
        assert_ne!(situation_key(&[a.clone(), b]), situation_key(&[a]));
    }

    #[test]
    fn a_new_situation_starts_with_what_the_primary_screen_had() {
        let laptop = screen("DISPLAY1 1920x1080", true, 1920, 1040, 1.25);
        let side = screen("DISPLAY2 2560x1440", false, 2560, 1400, 1.0);
        let mut home = Situation { name: "Home".into(), primary: side.id.clone(), dock: "right".into(), widgets: BTreeMap::new() };
        home.widgets.insert("day".into(), Spot { screen: side.id.clone(), x: 1800.0, y: 24.0, w: 360.0, h: 384.0, compact: false });
        home.widgets.insert("timer".into(), Spot { screen: laptop.id.clone(), x: 24.0, y: 24.0, w: 168.0, h: 168.0, compact: true });
        // out with the laptop alone: the big screen's widgets, on the laptop; the dock on the same edge
        let away = new_situation(Some(&home), &[laptop.clone()]);
        assert_eq!(away.primary, laptop.id);
        assert_eq!(away.dock, "right");
        assert_eq!(away.widgets.keys().collect::<Vec<_>>(), vec!["day"]);
        let day = &away.widgets["day"];
        assert_eq!(day.screen, laptop.id);
        assert!(day.x + day.w <= laptop.width(), "{day:?} is off the laptop's screen");
        // the very first time: Windows' main screen, nothing on it
        let first = new_situation(None, &[side.clone(), laptop.clone()]);
        assert_eq!(first.primary, laptop.id);
        assert_eq!(first.name, "2 screens");
        assert!(first.widgets.is_empty());
    }

    #[test]
    fn the_primary_screen_falls_back_when_it_is_unplugged() {
        let laptop = screen("DISPLAY1 1920x1080", true, 1920, 1040, 1.25);
        let side = screen("DISPLAY2 2560x1440", false, 2560, 1400, 1.0);
        let sit = Situation { primary: side.id.clone(), ..Default::default() };
        assert_eq!(primary_of(&sit, &[laptop.clone(), side.clone()]).unwrap().id, side.id);
        assert_eq!(primary_of(&sit, &[laptop.clone()]).unwrap().id, laptop.id);
    }

    #[test]
    fn the_dock_is_never_on_the_edge_of_the_taskbar() {
        let mut s = screen("A", true, 1920, 1040, 1.0);
        s.bar = "bottom".into();
        let mut sit = Situation { dock: "bottom".into(), ..Default::default() };
        assert_eq!(edge_of(&sit, &s), "left");
        sit.dock = "top".into();
        assert_eq!(edge_of(&sit, &s), "top");
        s.bar = "left".into();
        sit.dock = String::new();
        assert_eq!(edge_of(&sit, &s), "right");
    }

    #[test]
    fn a_widget_always_fits_on_its_screen() {
        let small = screen("A 1280x720", true, 1280, 680, 1.25); // 1024 × 544 page pixels
        let p = clamp(Spot { x: 2000.0, y: -40.0, w: 400.0, h: 900.0, ..Default::default() }, &small);
        assert!(p.x >= 0.0 && p.x + p.w <= small.width());
        assert!(p.y >= 0.0 && p.y + p.h <= small.height());
        let big = free_spot(3000.0, 3000.0, &small, &[]);
        assert!(big.x >= 0.0 && big.x + big.w <= small.width() && big.y + big.h <= small.height());
    }

    #[test]
    fn new_widgets_find_a_free_place_on_the_grid() {
        let s = screen("A 1920x1080", true, 1920, 1040, 1.0);
        let mut taken = Vec::new();
        for _ in 0..6 {
            let p = free_spot(336.0, 288.0, &s, &taken);
            assert!(p.x >= 0.0 && p.x + p.w <= s.width() && p.y + p.h <= s.height());
            assert_eq!(p.x % GRID, 0.0);
            assert_eq!(p.y % GRID, 0.0);
            assert!(taken.iter().all(|t| !crowds(&p, t)), "{p:?} is in the way of another");
            taken.push(p);
        }
        // the first one in the top right corner
        assert!(taken[0].x + taken[0].w > s.width() - 3.0 * GRID && taken[0].y == GRID);
    }

    #[test]
    fn widgets_snap_to_the_grid_of_their_screen() {
        // a screen at 125%: a cell of the grid is 30 real pixels, from the screen's own corner
        let mut s = screen("DISPLAY2 1920x1080", false, 1920, 1080, 1.25);
        s.x = 1920;
        s.y = -594;
        // moved: the corner on the nearest point, the size kept
        assert_eq!(on_grid([1920 + 44, -594 + 16, 1920 + 444, -594 + 316], &s, None), [1920 + 30, -594 + 30, 1920 + 430, -594 + 330]);
        // sized from the bottom right: those two edges only
        assert_eq!(on_grid([1950, -564, 2361, -250], &s, Some(8)), [1950, -564, 2370, -264]);
        // sized from the left: the left edge only
        assert_eq!(on_grid([1934, -564, 2361, -250], &s, Some(1)), [1920, -564, 2361, -250]);
        // never smaller than a widget can be
        let r = on_grid([1950, -564, 1980, -540], &s, Some(8));
        assert!(r[2] - r[0] >= (MIN.0 * 1.25) as i32 && r[3] - r[1] >= (MIN.1 * 1.25) as i32);
    }

    #[test]
    fn only_simple_keys_get_into_a_window() {
        assert!(valid("day").is_ok() && valid("timer").is_ok() && valid("m_tx").is_ok());
        for bad in ["", "x", "Day", "a'b", "a-b", "1ab", "a b", "abcdefghijklmnopqrstuvwxyz", "dock"] {
            assert!(valid(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn screens_are_named_from_left_to_right() {
        let mut list = vec![screen("B", false, 1920, 1080, 1.0), screen("A", true, 1920, 1080, 1.0)];
        list[0].x = 1920;
        name_screens(&mut list);
        assert_eq!(list[1].name, "Screen 1");
        assert_eq!(list[0].name, "Screen 2");
        let mut one = vec![screen("A", true, 1920, 1080, 1.0)];
        name_screens(&mut one);
        assert_eq!(one[0].name, "This screen");
    }
}
