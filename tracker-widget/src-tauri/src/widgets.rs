// DESKTOP WIDGETS (js/core/widgets.js, Settings → Desktop): Cortex on the desktop. Any view of the app
// (a module, or a card of Today) can go out of the window and live on the desktop, in a window of its
// own that stays below the other windows and out of the taskbar. Its page is a satellite of the main
// window: same data, and what you change there goes back to it; the main window saves and syncs.
//
// Where each widget is, is remembered per screen. A widget lives on one screen (its home): if that
// screen is unplugged it waits on the main one, and goes back when the screen comes back.
//
//   widgets.json, in Cortex's own folder:
//     { "<key>": { "on", "home": "<screen>", "at": { "<screen>": { "x", "y", "w", "h" } },
//                  "name", "size": [w, h] (it opens with), "folded": [w, h] (only its capsule), "when" } }
//   x, y from the top left of the screen's work area (the screen without the taskbar); all in page
//   pixels, so a widget keeps its size on a screen with another scale.
//
// Arranging a screen (desk_edit): a grid comes up over that screen (desk.html), its widgets come in
// front of it and snap to the grid while you move or size them; Done and the grid goes. At other times
// a widget moves by its capsule, free. While it moves it is in front of everything; let go of it over
// the Cortex window and it goes back into the app (it closes: the app has it already).
// Alt+Shift+D (desk_peek) brings all of them in front of your windows until you click elsewhere.
// A widget can be shown only while you focus, or only when you don't (widgets_studying).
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
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder, WindowEvent};

pub const GRID: f64 = 24.0; // the grid widgets snap to while you arrange a screen (page pixels)
const OVERLAY: &str = "desk-grid";

#[derive(Serialize, Deserialize, Clone, Copy, Default, Debug, PartialEq)]
pub struct Spot {
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

#[derive(Serialize, Deserialize, Clone, Default, Debug)]
struct Widget {
    #[serde(default)]
    on: bool,
    #[serde(default)]
    home: String,
    #[serde(default)]
    at: BTreeMap<String, Spot>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    size: Option<[f64; 2]>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    folded: Option<[f64; 2]>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    when: String,
}

#[derive(Default)]
pub struct Widgets {
    saved: Mutex<BTreeMap<String, Widget>>,
    dirty: AtomicBool,
    pub quitting: AtomicBool,
    editing: Mutex<Option<String>>, // the screen being arranged
    peeking: AtomicBool,            // all in front of your windows
    studying: AtomicBool,           // a focus session is on
    list: Mutex<Vec<Screen>>,       // the screens, for the snapping while a widget moves
}

// A screen: its work area in real pixels, and its scale (1.5 = 150%)
#[derive(Serialize, Clone, Debug)]
pub struct Screen {
    id: String,
    name: String,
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
    fn has(&self, x: i32, y: i32) -> bool {
        x >= self.x && y >= self.y && x < self.x + self.w as i32 && y < self.y + self.h as i32
    }
}

// A key is what the page is told it is: letters, digits and _, nothing else gets into the window
fn valid(key: &str) -> Result<(), String> {
    let ok = (2..=24).contains(&key.len())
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

// The size it opens with: its own, or the one the first three widgets had
fn first_size(key: &str, w: &Widget) -> [f64; 2] {
    w.size.unwrap_or(match key {
        "day" => [400.0, 680.0],
        "timer" => [340.0, 150.0],
        "today" => [360.0, 540.0],
        _ => [360.0, 480.0],
    })
}

fn file(app: &AppHandle) -> Option<PathBuf> {
    let d = app.path().app_config_dir().ok()?;
    let _ = fs::create_dir_all(&d);
    Some(d.join("widgets.json"))
}

pub fn screens(app: &AppHandle) -> Vec<Screen> {
    let primary = app.primary_monitor().ok().flatten().map(|m| *m.position());
    let mut list: Vec<Screen> = app
        .available_monitors()
        .unwrap_or_default()
        .iter()
        .map(|m| {
            let a = m.work_area();
            // the name Windows gives the screen and its size: the same screen plugged in again is the same one
            let name = m.name().cloned().unwrap_or_else(|| "screen".into());
            Screen {
                id: format!("{} {}x{}", name.trim_start_matches(r"\\.\"), m.size().width, m.size().height),
                name: String::new(),
                primary: Some(*m.position()) == primary,
                x: a.position.x,
                y: a.position.y,
                w: a.size.width,
                h: a.size.height,
                scale: if m.scale_factor() > 0.0 { m.scale_factor() } else { 1.0 },
            }
        })
        .collect();
    name_screens(&mut list);
    list
}

// "Main screen", then "Screen 2", "Screen 3" from left to right (as Settings → Desktop draws them)
fn name_screens(list: &mut [Screen]) {
    let mut order: Vec<usize> = (0..list.len()).collect();
    order.sort_by_key(|&i| (!list[i].primary, list[i].x, list[i].y));
    for (n, &i) in order.iter().enumerate() {
        list[i].name = if list[i].primary { "Main screen".into() } else { format!("Screen {}", n + 1) };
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

fn snap(v: f64) -> f64 {
    (v / GRID).round() * GRID
}

// All of it on the screen
fn clamp(mut p: Spot, s: &Screen) -> Spot {
    let (sw, sh) = (s.width(), s.height());
    p.w = p.w.max(120.0).min(sw - 16.0);
    p.h = p.h.max(48.0).min(sh - 16.0);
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
            let p = Spot { x, y, w, h };
            if !taken.iter().any(|t| crowds(&p, t)) {
                return p;
            }
            y += GRID;
        }
        x -= GRID;
    }
    Spot { x: right.max(0.0), y: GRID, w, h }
}

// The screen a widget belongs on now: its home, or the main one while home is unplugged
fn home_screen(w: &Widget, list: &[Screen]) -> Option<Screen> {
    list.iter().find(|s| s.id == w.home).or_else(|| list.iter().find(|s| s.primary)).or(list.first()).cloned()
}

// Its screen and its place there; a widget new to that screen gets a free place, kept from then on
fn spot_on(app: &AppHandle, key: &str, list: &[Screen]) -> Option<(Screen, Spot, Option<[f64; 2]>)> {
    let st = app.state::<Widgets>();
    let mut saved = st.saved.lock().unwrap();
    let w = saved.get(key).cloned().unwrap_or_default();
    let s = home_screen(&w, list)?;
    if let Some(p) = w.at.get(&s.id) {
        return Some((s.clone(), clamp(*p, &s), w.folded));
    }
    let taken: Vec<Spot> = saved
        .iter()
        .filter(|(k, o)| k.as_str() != key && o.on && home_screen(o, list).map(|h| h.id) == Some(s.id.clone()))
        .filter_map(|(_, o)| o.at.get(&s.id).copied())
        .collect();
    let [fw, fh] = first_size(key, &w);
    let p = free_spot(fw, fh, &s, &taken);
    saved.entry(key.to_string()).or_default().at.insert(s.id.clone(), p);
    st.dirty.store(true, Ordering::SeqCst);
    Some((s, p, w.folded))
}

fn place(app: &AppHandle, key: &str) {
    let Some(win) = app.get_webview_window(&label(key)) else { return };
    let list = screens(app);
    let Some((s, p, folded)) = spot_on(app, key, &list) else { return };
    let [w, h] = folded.unwrap_or([p.w, p.h]);
    // first onto the screen (Windows may rescale it there), then the size for that screen
    let _ = win.set_position(PhysicalPosition::new(s.x + (p.x * s.scale).round() as i32, s.y + (p.y * s.scale).round() as i32));
    let _ = win.set_size(PhysicalSize::new((w * s.scale).round() as u32, (h * s.scale).round() as u32));
}

#[cfg(windows)]
pub fn mouse_down() -> bool {
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON};
    (unsafe { GetAsyncKeyState(VK_LBUTTON.0 as i32) } as u16 & 0x8000) != 0
}
#[cfg(not(windows))]
pub fn mouse_down() -> bool {
    false
}

// Moved or resized with the mouse: this is its place now, on the screen it is on
fn remember(app: &AppHandle, key: &str, checked: bool) {
    if checked && !mouse_down() {
        return;
    }
    let Some(win) = app.get_webview_window(&label(key)) else { return };
    let (Ok(pos), Ok(size)) = (win.outer_position(), win.outer_size()) else { return };
    // and the pointer is on this widget (its capsule, or an edge it is resized from): the button may be
    // down in another program while Windows or Cortex moves the widget
    if checked {
        let Ok(c) = app.cursor_position() else { return };
        let m = 16.0;
        let on = c.x >= pos.x as f64 - m && c.y >= pos.y as f64 - m && c.x <= (pos.x + size.width as i32) as f64 + m && c.y <= (pos.y + size.height as i32) as f64 + m;
        if !on {
            return;
        }
    }
    let list = screens(app);
    let Some(s) = screen_at(&list, pos.x + size.width as i32 / 2, pos.y + size.height as i32 / 2) else { return };
    let st = app.state::<Widgets>();
    let mut saved = st.saved.lock().unwrap();
    let w = saved.entry(key.to_string()).or_default();
    let mut spot = Spot {
        x: ((pos.x - s.x) as f64 / s.scale).round(),
        y: ((pos.y - s.y) as f64 / s.scale).round(),
        w: (size.width as f64 / s.scale).round(),
        h: (size.height as f64 / s.scale).round(),
    };
    // folded, the window is only the capsule: the size it opens to stays
    if w.folded.is_some() {
        let [fw, fh] = w.at.get(&s.id).map(|p| [p.w, p.h]).unwrap_or_else(|| first_size(key, w));
        spot.w = fw;
        spot.h = fh;
    }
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

// Shown now? Some only while you focus, some only when you don't
fn shown(w: &Widget, studying: bool) -> bool {
    match w.when.as_str() {
        "focus" => studying,
        "free" => !studying,
        _ => true,
    }
}

fn open(app: &AppHandle, key: &str) -> Result<(), String> {
    valid(key)?;
    let (name, show) = {
        let st = app.state::<Widgets>();
        let saved = st.saved.lock().unwrap();
        let w = saved.get(key).cloned().unwrap_or_default();
        (if w.name.is_empty() { key.to_string() } else { w.name.clone() }, shown(&w, st.studying.load(Ordering::SeqCst)))
    };
    if let Some(win) = app.get_webview_window(&label(key)) {
        place(app, key);
        if show {
            show_quiet(app, &win);
        }
        return Ok(());
    }
    // the page learns which widget it is before anything of it runs (js/core/boot.js)
    let win = WebviewWindowBuilder::new(app, label(key), WebviewUrl::App("index.html".into()))
        .title(format!("Cortex · {name}"))
        .initialization_script(format!("window.__CORTEX_WIDGET__ = '{key}';"))
        .inner_size(360.0, 480.0)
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
    // Windows lets only the thread of the window hook into it (SetWindowSubclass): the window is made
    // here, off that thread (making it there would wait on itself), and hooked there. In front, the grid
    // and the way back into Cortex come from the hook: the order of the windows is set once it is in.
    #[cfg(windows)]
    if let Ok(hwnd) = win.hwnd() {
        let (a, k, h) = (app.clone(), key.to_string(), hwnd.0 as isize);
        let _ = app.run_on_main_thread(move || {
            let hwnd = windows::Win32::Foundation::HWND(h as _);
            crate::glass::install(hwnd);
            native::watch(&a, hwnd, &k);
            restack(&a);
        });
    }
    place(app, key);
    let h = app.clone();
    let k = key.to_string();
    win.on_window_event(move |e| match e {
        WindowEvent::Moved(_) | WindowEvent::Resized(_) => remember(&h, &k, true),
        #[cfg(windows)]
        WindowEvent::Destroyed => native::forget(&k),
        _ => {}
    });
    if show {
        show_quiet(app, &win);
    }
    restack(app);
    Ok(())
}

// Shown without taking the keyboard from the window you are in: Windows hands it to a window that
// appears, and a widget appears by itself (at sign in, when a focus starts or ends). The check runs on
// the thread of the windows after the showing, which goes there first.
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
    let _ = win.show();
}

fn close(app: &AppHandle, key: &str) {
    if let Some(win) = app.get_webview_window(&label(key)) {
        let _ = win.destroy();
    }
}

pub fn any_on(app: &AppHandle) -> bool {
    app.state::<Widgets>().saved.lock().unwrap().values().any(|w| w.on)
}

// In front or behind: while it moves, while all are brought in front, and on the screen being arranged.
// Sizing from the edges only while arranging.
pub fn restack(app: &AppHandle) {
    let st = app.state::<Widgets>();
    let peek = st.peeking.load(Ordering::SeqCst);
    let edit = st.editing.lock().unwrap().clone();
    let list = screens(app);
    let homes: Vec<(String, String)> = st
        .saved
        .lock()
        .unwrap()
        .iter()
        .filter(|(_, w)| w.on)
        .filter_map(|(k, w)| home_screen(w, &list).map(|s| (k.clone(), s.id)))
        .collect();
    for (key, sid) in homes {
        let Some(win) = app.get_webview_window(&label(&key)) else { continue };
        let arranging = edit.as_deref() == Some(sid.as_str());
        let _ = win.set_resizable(arranging);
        let _ = win.emit_to(label(&key).as_str(), "desk-edit", arranging);
        #[cfg(windows)]
        if let Ok(h) = win.hwnd() {
            native::set_top(h, peek || arranging);
        }
    }
}

// All in front of your windows until you go to another one: a look, four times a second, at the window
// you are in. The one you were in when they came forward, a widget, or the menu by the clock keep them there;
// any other, the Cortex window too, and they go back.
fn peek_watch(app: &AppHandle) {
    #[cfg(windows)]
    {
        let h = app.clone();
        std::thread::spawn(move || {
            let start = native::foreground().0;
            loop {
                std::thread::sleep(Duration::from_millis(250));
                let st = h.state::<Widgets>();
                if !st.peeking.load(Ordering::SeqCst) {
                    return;
                }
                let (now, mine) = native::foreground();
                if now == start || now == 0 {
                    continue;
                }
                let main = h.get_webview_window("main").and_then(|w| w.hwnd().ok()).map(|x| x.0 as isize);
                if !mine || main == Some(now) {
                    st.peeking.store(false, Ordering::SeqCst);
                    restack(&h);
                    return;
                }
            }
        });
    }
}

// Shown or hidden for a focus session (Settings → Desktop: "Show")
fn apply_when(app: &AppHandle) {
    let st = app.state::<Widgets>();
    let studying = st.studying.load(Ordering::SeqCst);
    let all: Vec<(String, bool)> = st.saved.lock().unwrap().iter().filter(|(_, w)| w.on).map(|(k, w)| (k.clone(), shown(w, studying))).collect();
    for (key, show) in all {
        if let Some(win) = app.get_webview_window(&label(&key)) {
            if show {
                show_quiet(app, &win);
            } else {
                let _ = win.hide();
            }
        }
    }
}

// At start: what you had on the desktop comes back; then, every two seconds, a look at the screens
pub fn start(app: &AppHandle) {
    let st = app.state::<Widgets>();
    if let Some(raw) = file(app).and_then(|f| fs::read(f).ok()) {
        if let Ok(saved) = serde_json::from_slice::<BTreeMap<String, Widget>>(&raw) {
            *st.saved.lock().unwrap() = saved.into_iter().filter(|(k, _)| valid(k).is_ok()).collect();
        }
    }
    *st.list.lock().unwrap() = screens(app);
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
            let list = screens(&h);
            let now = format!("{list:?}");
            *h.state::<Widgets>().list.lock().unwrap() = list;
            if now != layout {
                let first = layout.is_empty();
                layout = now;
                if !first {
                    let on: Vec<String> = h.state::<Widgets>().saved.lock().unwrap().iter().filter(|(_, w)| w.on).map(|(k, _)| k.clone()).collect();
                    for k in on {
                        place(&h, &k);
                    }
                    restack(&h);
                }
            }
        }
    });
}

// A move by hand is over (native::proc, WM_EXITSIZEMOVE). Let go over the Cortex window: back in the app.
pub fn moved(app: &AppHandle, key: &str, sized: bool) {
    remember(app, key, false);
    if !sized && over_main(app) {
        {
            let st = app.state::<Widgets>();
            st.saved.lock().unwrap().entry(key.to_string()).or_default().on = false;
            st.dirty.store(true, Ordering::SeqCst);
        }
        close(app, key);
        save(app);
        let _ = app.emit_to("main", "widget-home", key);
        return;
    }
    save(app);
    restack(app);
}

fn over_main(app: &AppHandle) -> bool {
    let Some(main) = app.get_webview_window("main") else { return false };
    if !main.is_visible().unwrap_or(false) || main.is_minimized().unwrap_or(false) {
        return false;
    }
    let (Ok(p), Ok(s), Ok(c)) = (main.outer_position(), main.outer_size(), app.cursor_position()) else { return false };
    c.x >= p.x as f64 && c.y >= p.y as f64 && c.x < (p.x + s.width as i32) as f64 && c.y < (p.y + s.height as i32) as f64
}

#[derive(Serialize)]
pub struct Shown {
    on: bool,
    name: String,
    screen: String,
    x: f64,
    y: f64,
    w: f64,
    h: f64,
    folded: bool,
    when: String,
}

#[derive(Serialize)]
pub struct Info {
    screens: Vec<Screen>,
    widgets: BTreeMap<String, Shown>,
    autostart: bool,
    editing: Option<String>,
    grid: f64,
}

fn info(app: &AppHandle) -> Info {
    let list = screens(app);
    let keys: Vec<String> = app.state::<Widgets>().saved.lock().unwrap().keys().cloned().collect();
    let mut widgets = BTreeMap::new();
    for key in keys {
        let w = app.state::<Widgets>().saved.lock().unwrap().get(&key).cloned().unwrap_or_default();
        let (sid, p) = if w.on { spot_on(app, &key, &list).map(|(s, p, _)| (s.id, p)).unwrap_or_default() } else { Default::default() };
        let name = if w.name.is_empty() { key.clone() } else { w.name.clone() };
        widgets.insert(key, Shown { on: w.on, name, screen: sid, x: p.x, y: p.y, w: p.w, h: p.h, folded: w.folded.is_some(), when: w.when.clone() });
    }
    let editing = app.state::<Widgets>().editing.lock().unwrap().clone();
    Info { screens: list, widgets, autostart: crate::autostart_on(app), editing, grid: GRID }
}

#[tauri::command]
pub fn widgets_info(app: AppHandle) -> Info {
    info(&app)
}

// "main": the screen the Cortex window is on; "cursor": the one the pointer is on; or a screen's id
fn which_screen(app: &AppHandle, list: &[Screen], what: &str) -> Option<Screen> {
    let at = match what {
        "cursor" => app.cursor_position().ok().map(|c| (c.x as i32, c.y as i32)),
        "main" => app.get_webview_window("main").and_then(|m| {
            let (p, s) = (m.outer_position().ok()?, m.outer_size().ok()?);
            Some((p.x + s.width as i32 / 2, p.y + s.height as i32 / 2))
        }),
        id => return list.iter().find(|s| s.id == id).cloned(),
    };
    at.and_then(|(x, y)| screen_at(list, x, y).cloned())
}

// On or off the desktop. A new one says its name and size, and may say which screen.
// async: building a window from a synchronous command can hang on Windows
#[tauri::command]
pub async fn widget_set(app: AppHandle, key: String, on: bool, name: Option<String>, w: Option<f64>, h: Option<f64>, screen: Option<String>) -> Result<Info, String> {
    valid(&key)?;
    let list = screens(&app);
    let target = screen.as_deref().and_then(|s| which_screen(&app, &list, s));
    {
        let st = app.state::<Widgets>();
        let mut saved = st.saved.lock().unwrap();
        let e = saved.entry(key.clone()).or_default();
        e.on = on;
        if let Some(n) = name {
            e.name = n.chars().filter(|c| !c.is_control()).take(48).collect();
        }
        if let (Some(w), Some(h)) = (w, h) {
            e.size = Some([w.clamp(120.0, 2400.0), h.clamp(48.0, 1600.0)]);
        }
        if let Some(s) = target {
            if on && e.home != s.id {
                e.home = s.id;
            }
        }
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
    valid(&key)?;
    let list = screens(&app);
    let s = list.iter().find(|s| s.id == screen).ok_or("that screen is not connected")?;
    let before = spot_on(&app, &key, &list).map(|(_, p, _)| p);
    {
        let st = app.state::<Widgets>();
        let mut saved = st.saved.lock().unwrap();
        let w = saved.entry(key.clone()).or_default();
        let [fw, fh] = first_size(&key, w);
        let b = before.unwrap_or(Spot { x: 0.0, y: 0.0, w: fw, h: fh });
        w.home = s.id.clone();
        w.at.insert(s.id.clone(), clamp(Spot { x: snap(x), y: snap(y), w: b.w, h: b.h }, s));
        st.dirty.store(true, Ordering::SeqCst);
    }
    place(&app, &key);
    restack(&app);
    save(&app);
    Ok(info(&app))
}

// Folded into its capsule (the capsule's size, page pixels), or open again
#[tauri::command]
pub fn widget_fold(app: AppHandle, key: String, folded: bool, w: f64, h: f64) -> Result<(), String> {
    valid(&key)?;
    {
        let st = app.state::<Widgets>();
        let mut saved = st.saved.lock().unwrap();
        let e = saved.get_mut(&key).ok_or("no such widget")?;
        e.folded = if folded { Some([w.clamp(48.0, 600.0).ceil(), h.clamp(24.0, 120.0).ceil()]) } else { None };
        st.dirty.store(true, Ordering::SeqCst);
    }
    place(&app, &key);
    save(&app);
    Ok(())
}

// "" always, "focus" only while you focus, "free" only when you don't
#[tauri::command]
pub fn widget_when(app: AppHandle, key: String, when: String) -> Result<Info, String> {
    valid(&key)?;
    if !["", "focus", "free"].contains(&when.as_str()) {
        return Err("no such choice".into());
    }
    {
        let st = app.state::<Widgets>();
        st.saved.lock().unwrap().entry(key.clone()).or_default().when = when;
        st.dirty.store(true, Ordering::SeqCst);
    }
    apply_when(&app);
    save(&app);
    Ok(info(&app))
}

// A focus session started or ended (js/core/widgets.js)
#[tauri::command]
pub fn widgets_studying(app: AppHandle, on: bool) {
    let st = app.state::<Widgets>();
    if st.studying.swap(on, Ordering::SeqCst) != on {
        apply_when(&app);
    }
}

// Out of the window (js/core/arrange.js, a piece held in Arrange): if the pointer leaves the Cortex window
// with the button still down, the piece becomes a widget there and follows the pointer until you let go.
#[tauri::command]
pub async fn widget_watch(app: AppHandle, key: String, name: String, w: f64, h: f64) -> Result<bool, String> {
    valid(&key)?;
    // it waits on the pointer: a thread of its own, not one of the commands'
    tauri::async_runtime::spawn_blocking(move || tear(&app, &key, &name, w, h)).await.map_err(|e| e.to_string())?
}

fn tear(app: &AppHandle, key: &str, name: &str, w: f64, h: f64) -> Result<bool, String> {
    let (app, key) = (app.clone(), key.to_string());
    let main = app.get_webview_window("main").ok_or("no window")?;
    loop {
        std::thread::sleep(Duration::from_millis(12));
        if !mouse_down() {
            return Ok(false);
        }
        let (Ok(p), Ok(s), Ok(c)) = (main.outer_position(), main.outer_size(), app.cursor_position()) else { continue };
        let inside = c.x >= p.x as f64 && c.y >= p.y as f64 && c.x < (p.x + s.width as i32) as f64 && c.y < (p.y + s.height as i32) as f64;
        if !inside {
            break;
        }
    }
    let _ = app.emit_to("main", "widget-torn", &key);
    let list = screens(&app);
    let c = app.cursor_position().map_err(|e| e.to_string())?;
    let s = screen_at(&list, c.x as i32, c.y as i32).cloned().ok_or("no screen")?;
    const GRAB: (f64, f64) = (36.0, 16.0); // the pointer holds it by its capsule
    {
        let st = app.state::<Widgets>();
        let mut saved = st.saved.lock().unwrap();
        let e = saved.entry(key.clone()).or_default();
        e.on = true;
        e.name = name.chars().filter(|c| !c.is_control()).take(48).collect();
        e.size = Some([w.clamp(120.0, 2400.0), h.clamp(48.0, 1600.0)]);
        e.folded = None;
        e.home = s.id.clone();
        let spot = Spot { x: (c.x - s.x as f64) / s.scale - GRAB.0, y: (c.y - s.y as f64) / s.scale - GRAB.1, w, h };
        e.at.insert(s.id.clone(), clamp(spot, &s));
        st.dirty.store(true, Ordering::SeqCst);
    }
    open(&app, &key)?;
    let win = app.get_webview_window(&label(&key)).ok_or("no widget")?;
    #[cfg(windows)]
    let hwnd = win.hwnd().ok();
    #[cfg(windows)]
    if let Some(h) = hwnd {
        // it is hooked on the thread of the windows (open): then it can stay in front while it follows you
        for _ in 0..50 {
            if native::hooked(h) {
                break;
            }
            std::thread::sleep(Duration::from_millis(8));
        }
        native::set_moving(h, true);
    }
    while mouse_down() {
        std::thread::sleep(Duration::from_millis(8));
        let Ok(c) = app.cursor_position() else { continue };
        let at = screen_at(&list, c.x as i32, c.y as i32).map(|s| s.scale).unwrap_or(1.0);
        let _ = win.set_position(PhysicalPosition::new((c.x - GRAB.0 * at).round() as i32, (c.y - GRAB.1 * at).round() as i32));
    }
    #[cfg(windows)]
    if let Some(h) = hwnd {
        native::set_moving(h, false);
    }
    remember(&app, &key, false);
    save(&app);
    restack(&app);
    let _ = win.set_focus();
    Ok(true)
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
        }
    }
    [l, t, rr, b]
}

#[cfg(windows)]
static BEFORE_EDIT: std::sync::atomic::AtomicIsize = std::sync::atomic::AtomicIsize::new(0);

// Arrange a screen ("cursor": the one the pointer is on), or stop (None)
#[tauri::command]
pub async fn desk_edit(app: AppHandle, screen: Option<String>) -> Result<Info, String> {
    let list = screens(&app);
    let target = screen.as_deref().filter(|s| !s.is_empty()).and_then(|s| which_screen(&app, &list, s));
    *app.state::<Widgets>().editing.lock().unwrap() = target.as_ref().map(|s| s.id.clone());
    let had = app.get_webview_window(OVERLAY);
    // the window you were in when the grid came up gets the keyboard back when it goes
    #[cfg(windows)]
    if had.is_none() && target.is_some() {
        BEFORE_EDIT.store(native::foreground().0, Ordering::SeqCst);
    }
    if let Some(w) = &had {
        let _ = w.destroy();
        #[cfg(windows)]
        if target.is_none() {
            let back = BEFORE_EDIT.swap(0, Ordering::SeqCst);
            if back != 0 {
                let _ = app.run_on_main_thread(move || native::give_back(back));
            }
        }
    }
    if let Some(s) = target {
        let desk = serde_json::json!({ "screen": s.id, "name": s.name, "grid": GRID });
        let win = WebviewWindowBuilder::new(&app, OVERLAY, WebviewUrl::App("desk.html".into()))
            .title("Cortex · Arrange the desktop")
            .initialization_script(format!("window.__CORTEX_DESK__ = {desk};"))
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .resizable(false)
            .skip_taskbar(true)
            .always_on_top(true)
            .focused(true)
            .visible(false)
            .build()
            .map_err(|e| e.to_string())?;
        let _ = win.set_position(PhysicalPosition::new(s.x, s.y));
        let _ = win.set_size(PhysicalSize::new(s.w, s.h));
        let h = app.clone();
        // clicked, it comes to the front: the widgets go back above it
        win.on_window_event(move |e| {
            if let WindowEvent::Focused(true) = e {
                restack(&h);
            }
        });
        let _ = win.show();
        let _ = win.set_focus();
    }
    restack(&app);
    Ok(info(&app))
}

// All the widgets in front of your windows, or back behind them (None: the other way round)
#[tauri::command]
pub fn desk_peek(app: AppHandle, on: Option<bool>) -> bool {
    let st = app.state::<Widgets>();
    let now = on.unwrap_or(!st.peeking.load(Ordering::SeqCst));
    let was = st.peeking.swap(now, Ordering::SeqCst);
    restack(&app);
    if now && !was {
        peek_watch(&app);
    }
    now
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

// WINDOWS: what Tauri does not say about a window being moved by hand. Each widget window gets this
// procedure in front of its own:
//   WM_ENTERSIZEMOVE    it comes in front of everything while you move it
//   WM_MOVING/SIZING    while a screen is arranged, its edges snap to the grid
//   WM_EXITSIZEMOVE     done (widgets::moved: remembered, or back into the app)
//   WM_WINDOWPOSCHANGING  the window library puts an always-on-bottom window at the bottom at every
//                       change: when it must be in front, it goes on top of everything instead
#[cfg(windows)]
mod native {
    use super::{Widgets, GRID};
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
        top: bool,    // in front for a reason that lasts (arranging, all in front)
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

    pub fn hooked(hwnd: HWND) -> bool {
        with(hwnd.0 as isize, |_| ()).is_some()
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

    pub fn set_moving(hwnd: HWND, on: bool) {
        let top = with(hwnd.0 as isize, |w| {
            w.moving = on;
            w.top
        })
        .unwrap_or(false);
        front(hwnd, on || top);
    }

    fn arranging() -> bool {
        APP.get().map(|a| a.state::<Widgets>().editing.lock().unwrap().is_some()).unwrap_or(false)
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
        match msg {
            WM_ENTERSIZEMOVE => {
                with(id, |w| w.sized = false);
                set_moving(hwnd, true);
            }
            WM_MOVING if arranging() => snap(unsafe { &mut *(lparam.0 as *mut RECT) }, None),
            WM_SIZING => {
                with(id, |w| w.sized = true);
                if arranging() {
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

    fn screen(id: &str, primary: bool, w: u32, h: u32, scale: f64) -> Screen {
        Screen { id: id.into(), name: String::new(), primary, x: 0, y: 0, w, h, scale }
    }

    #[test]
    fn a_widget_waits_on_the_main_screen_and_goes_back_home() {
        let main = screen("DISPLAY1 1920x1080", true, 1920, 1040, 1.0);
        let side = screen("DISPLAY2 2560x1440", false, 2560, 1400, 1.5);
        let w = Widget { on: true, home: side.id.clone(), ..Default::default() };
        assert_eq!(home_screen(&w, &[main.clone(), side.clone()]).unwrap().id, side.id);
        // unplugged: on the main screen
        assert_eq!(home_screen(&w, &[main.clone()]).unwrap().id, main.id);
        // plugged in again: home
        assert_eq!(home_screen(&w, &[main, side.clone()]).unwrap().id, side.id);
    }

    #[test]
    fn a_widget_always_fits_on_its_screen() {
        let small = screen("A 1280x720", true, 1280, 680, 1.25); // 1024 × 544 page pixels
        let p = clamp(Spot { x: 2000.0, y: -40.0, w: 400.0, h: 900.0 }, &small);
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
            let p = free_spot(340.0, 300.0, &s, &taken);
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
        assert_eq!(on_grid([1934, -564, 2361, -250], &s, Some(1)), [1920 + 30 * 0, -564, 2361, -250]);
    }

    #[test]
    fn only_simple_keys_get_into_a_window() {
        assert!(valid("day").is_ok() && valid("card_exam").is_ok() && valid("m_tx").is_ok());
        for bad in ["", "x", "Day", "a'b", "a-b", "1ab", "a b", "abcdefghijklmnopqrstuvwxyz"] {
            assert!(valid(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn screens_are_named_like_the_map() {
        let mut list = vec![screen("B", false, 1920, 1080, 1.0), screen("A", true, 1920, 1080, 1.0)];
        list[0].x = 1920;
        name_screens(&mut list);
        assert_eq!(list[1].name, "Main screen");
        assert_eq!(list[0].name, "Screen 2");
    }
}
