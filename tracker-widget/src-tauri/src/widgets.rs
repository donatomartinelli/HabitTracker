// THE DESKTOP (js/core/widgets.js, js/core/desk.js, Settings → Desktop): Cortex as the desktop of Windows.
//
// Widgets: a view of the app in a window of its own, a cell like a module of Cortex, under your windows
// and out of the taskbar. Its page is a satellite of the main window: same data, and what you change there
// goes back to it; the main window saves and syncs.
//
// Two ways to have Cortex (Settings → Desktop, desk_mode): App is only its window, as any program, and
// closing it quits; Immersive is the desktop: no big window, the widgets fill the screens and the sections
// come out of the dock as panels (src-tauri/src/panels.rs). Going to App the widgets glide back into the
// dock, and the dock goes; back to Immersive they come out of it again.
//
// The dock: the dock of Cortex itself (its sections, More, the command bar), on the primary screen (you
// choose it), against its top or bottom edge (never the one with the taskbar). It sits under your windows
// like the widgets; push the pointer against its edge and it comes up in front of them, until the pointer
// leaves it. While a panel of Cortex is in front it stays up, its icon lit. More and the command bar open
// out of it: its window grows for them (dock_room) and shrinks back after.
//
// Situations: the screens connected now are a situation ("2 screens", "One screen": rename them as you
// like). Each one keeps its widgets, its primary screen and its dock; when the screens change Cortex
// knows the situation and puts everything back. One never seen before starts with a copy of what was
// on the primary screen of the last one.
//
//   widgets.json, in Cortex's own folder:
//     { "last": "<situation>", "mode": "app" (absent: immersive),
//       "situations": { "<the screens' ids, joined by +>": { "name", "primary": "<screen>", "dock": "left|right|top|bottom",
//           "widgets": { "<key>": { "screen", "x", "y", "w", "h", "compact", "opts": { … } } } } } }
//   x, y from the top left of the screen's work area (the screen without the taskbar), in page pixels:
//   a widget keeps its size on a screen with another scale. opts: what the widget's ⚙ chose (the folder
//   of the notes…), kept with it.
//
// Edit mode (desk_edit: the dock, Alt+Shift+E, the icon by the clock): a veil comes up over every screen
// (desk.html) and the widgets and the dock come in front of it. A widget moves and sizes freely; near
// another one (or the edge of the screen, or the dock) it is pulled in line with it, or GAP from it, and
// the guides show why (desk-guides). Let go on top of another one, it goes back where it was. "−" takes
// it away, + opens the gallery, ✓ ends it. The dock dragged to another edge goes there; to another
// screen, and that screen is the primary one.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindowBuilder, WindowEvent};

// the panels of immersive mode: they need the screens, the dock and the windows of this file
#[path = "panels.rs"]
pub(crate) mod panels;

// Page pixels. A widget's window is its cell (what you see) and INSET all round, room for "−" and ⚙:
// two windows side by side touch, and their cells are GAP apart.
pub const GAP: f64 = 20.0; // between two cells, and from a cell to the edge of the screen
pub(crate) const INSET: f64 = 10.0; // the window around a cell (css/shell.css: #app-content-wrapper)
pub(crate) const DOCK_INSET: f64 = 8.0; // the window around the dock's pill (js/core/widgets.js: dock_fit)
const FINE: f64 = 4.0; // where nothing pulls, the edges land on this
const PULL: f64 = 14.0; // how near an edge must come to be pulled in line
pub(crate) const DOCK: &str = "desk-dock";
const OVERLAY: &str = "desk-grid-";
// the dock of Cortex lies along an edge, as at the bottom of its window: the bottom of the screen, or the top
const EDGES: [&str; 2] = ["bottom", "top"];
const MIN: (f64, f64) = (144.0, 96.0); // the smallest a widget's window can be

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
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    opts: BTreeMap<String, String>,
}

// A rectangle in page pixels from the corner of a screen's work area: a cell, or the dock's pill
#[derive(Clone, Copy, Debug, PartialEq)]
pub(crate) struct Rect {
    l: f64,
    t: f64,
    r: f64,
    b: f64,
}

impl Rect {
    fn of_spot(p: &Spot) -> Rect {
        Rect { l: p.x + INSET, t: p.y + INSET, r: p.x + p.w - INSET, b: p.y + p.h - INSET }
    }
    fn w(&self) -> f64 {
        self.r - self.l
    }
    fn h(&self) -> f64 {
        self.b - self.t
    }
    // on top of each other (touching is not)
    fn over(&self, o: &Rect) -> bool {
        self.l < o.r - 0.5 && o.l < self.r - 0.5 && self.t < o.b - 0.5 && o.t < self.b - 0.5
    }
    // nearer than GAP
    fn crowds(&self, o: &Rect) -> bool {
        self.l < o.r + GAP - 0.5 && o.l < self.r + GAP - 0.5 && self.t < o.b + GAP - 0.5 && o.t < self.b + GAP - 0.5
    }
}

// What the guides of edit mode show while a widget moves (desk.html draws them): a line where an edge is in
// line with another, and the GAP where it keeps that distance from one
#[derive(Serialize, Clone, Debug, Default, PartialEq)]
pub(crate) struct Guides {
    screen: String,
    v: Option<f64>,
    h: Option<f64>,
    gap: Option<(f64, f64, bool)>, // the middle of the gap (its label), and whether it is across (true) or down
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
    // "app": only the window of Cortex; anything else, immersive: the desktop
    #[serde(default, skip_serializing_if = "String::is_empty")]
    mode: String,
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
    dock_rest: Mutex<Option<(f64, f64)>>,        // the same, out of edit mode (its sections): what widgets keep clear of
    dock_at: Mutex<Option<(Screen, String)>>,    // its screen and edge
    dock_up: AtomicBool,                         // pushed up in front of your windows
    dock_room: Mutex<Option<(f64, f64)>>,        // its window while More or the command bar is open
    pub(crate) dock_icons: Mutex<BTreeMap<String, (f64, f64)>>, // the middle of each icon, in its page: where panels come from
    arriving: AtomicBool,                        // the widgets being opened come out of the dock
    aside: AtomicBool,                           // the widgets hidden, a panel being on the whole screen
    pub(crate) panels: Mutex<panels::Panels>,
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

// All of it on the screen
fn clamp(mut p: Spot, s: &Screen) -> Spot {
    let (sw, sh) = (s.width(), s.height());
    p.w = p.w.max(MIN.0).min(sw - 16.0);
    p.h = p.h.max(MIN.1).min(sh - 16.0);
    p.x = p.x.min(sw - p.w).max(0.0);
    p.y = p.y.min(sh - p.h).max(0.0);
    p
}

// Where a new widget goes on a screen: the first place where its cell keeps GAP from everything, from the
// top right corner down, then column by column to the left. The places tried are the ones in line with
// what is there (under a cell, left of one), so a new widget lines up with the others.
fn free_spot(w: f64, h: f64, s: &Screen, taken: &[Rect]) -> Spot {
    let (sw, sh) = (s.width(), s.height());
    let (w, h) = (w.min(sw - 2.0 * (GAP - INSET)), h.min(sh - 2.0 * (GAP - INSET)));
    let (cw, ch) = (w - 2.0 * INSET, h - 2.0 * INSET);
    let mut xs: Vec<f64> = vec![sw - GAP - cw];
    xs.extend(taken.iter().map(|o| o.l - GAP - cw));
    let mut ys: Vec<f64> = vec![GAP];
    ys.extend(taken.iter().map(|o| o.b + GAP));
    xs.retain(|x| *x >= GAP - 0.5);
    ys.retain(|y| *y + ch <= sh - GAP + 0.5);
    xs.sort_by(|a, b| b.total_cmp(a));
    ys.sort_by(|a, b| a.total_cmp(b));
    let spot = |l: f64, t: f64| Spot { screen: s.id.clone(), x: (l - INSET).round(), y: (t - INSET).round(), w, h, ..Default::default() };
    for &l in &xs {
        for &t in &ys {
            let c = Rect { l, t, r: l + cw, b: t + ch };
            if !taken.iter().any(|o| c.crowds(o)) {
                return spot(l, t);
            }
        }
    }
    spot((sw - GAP - cw).max(GAP), GAP)
}

// A cell being moved (edge None) or sized from an edge (WMSZ_*: 1 left, 2 right, 3 top, 4 top left, 5 top
// right, 6 bottom, 7 bottom left, 8 bottom right), on a screen sw × sh: each of its edges that moves is
// pulled in line with an edge of another cell (or the dock), or GAP from it, or GAP from the edge of the
// screen, when it comes within PULL of it; otherwise it lands on the fine grid. A GAP from another cell
// only counts beside it (side by side, or one above the other).
pub(crate) fn pulled(c: Rect, sw: f64, sh: f64, others: &[Rect], edge: Option<u32>) -> (Rect, Guides) {
    // (where the edge would go, the guide, the side its gap is on: -1 before the edge, 1 after, 0 no gap;
    // where the gap's label goes along the other axis)
    type Pull = (f64, f64, f64, f64);
    let near = |me: f64, options: &[Pull]| options.iter().copied().filter(|o| (o.0 - me).abs() <= PULL).min_by(|a, b| (a.0 - me).abs().total_cmp(&(b.0 - me).abs()));
    let fine = |v: f64| (v / FINE).round() * FINE;
    let mid_y = (c.t + c.b) / 2.0;
    let mid_x = (c.l + c.r) / 2.0;
    let beside_x = |o: &Rect| o.t < c.b && c.t < o.b; // side by side
    let beside_y = |o: &Rect| o.l < c.r && c.l < o.r; // one above the other
    // what a left edge, a right edge, a top edge, a bottom edge can be pulled to
    let mut left: Vec<Pull> = vec![(GAP, GAP, -1.0, mid_y)];
    let mut right: Vec<Pull> = vec![(sw - GAP, sw - GAP, 1.0, mid_y)];
    let mut top: Vec<Pull> = vec![(GAP, GAP, -1.0, mid_x)];
    let mut bottom: Vec<Pull> = vec![(sh - GAP, sh - GAP, 1.0, mid_x)];
    for o in others {
        left.push((o.l, o.l, 0.0, 0.0));
        right.push((o.r, o.r, 0.0, 0.0));
        top.push((o.t, o.t, 0.0, 0.0));
        bottom.push((o.b, o.b, 0.0, 0.0));
        if beside_x(o) {
            left.push((o.r + GAP, o.r + GAP, -1.0, mid_y));
            right.push((o.l - GAP, o.l - GAP, 1.0, mid_y));
        }
        if beside_y(o) {
            top.push((o.b + GAP, o.b + GAP, -1.0, mid_x));
            bottom.push((o.t - GAP, o.t - GAP, 1.0, mid_x));
        }
    }
    let mut out = c;
    let mut g = Guides::default();
    let mark = |g: &mut Guides, p: Pull, across: bool| {
        if across {
            g.v = Some(p.1);
        } else {
            g.h = Some(p.1);
        }
        // the label in the middle of the gap
        if p.2 != 0.0 && g.gap.is_none() {
            let mid = p.1 + p.2 * GAP / 2.0;
            g.gap = Some(if across { (mid, p.3, true) } else { (p.3, mid, false) });
        }
    };
    let (w, h) = (c.w(), c.h());
    match edge {
        None => {
            // the whole cell: the nearer of its two edges wins, its size stays
            let by_l = near(c.l, &left).map(|p| (p.0 - c.l, p));
            let by_r = near(c.r, &right).map(|p| (p.0 - c.r, p));
            match [by_l, by_r].into_iter().flatten().min_by(|a, b| a.0.abs().total_cmp(&b.0.abs())) {
                Some((d, p)) => {
                    out.l = c.l + d;
                    mark(&mut g, p, true);
                }
                None => out.l = fine(c.l),
            }
            out.r = out.l + w;
            let by_t = near(c.t, &top).map(|p| (p.0 - c.t, p));
            let by_b = near(c.b, &bottom).map(|p| (p.0 - c.b, p));
            match [by_t, by_b].into_iter().flatten().min_by(|a, b| a.0.abs().total_cmp(&b.0.abs())) {
                Some((d, p)) => {
                    out.t = c.t + d;
                    mark(&mut g, p, false);
                }
                None => out.t = fine(c.t),
            }
            out.b = out.t + h;
        }
        Some(e) => {
            let one = |v: f64, options: &[Pull], g: &mut Guides, across: bool| match near(v, options) {
                Some(p) => {
                    mark(g, p, across);
                    p.0
                }
                None => fine(v),
            };
            if matches!(e, 1 | 4 | 7) {
                out.l = one(c.l, &left, &mut g, true);
            }
            if matches!(e, 2 | 5 | 8) {
                out.r = one(c.r, &right, &mut g, true);
            }
            if matches!(e, 3 | 4 | 5) {
                out.t = one(c.t, &top, &mut g, false);
            }
            if matches!(e, 6 | 7 | 8) {
                out.b = one(c.b, &bottom, &mut g, false);
            }
            // never smaller than a widget can be
            let (mw, mh) = (MIN.0 - 2.0 * INSET, MIN.1 - 2.0 * INSET);
            if out.w() < mw {
                if matches!(e, 1 | 4 | 7) {
                    out.l = out.r - mw;
                } else {
                    out.r = out.l + mw;
                }
            }
            if out.h() < mh {
                if matches!(e, 3 | 4 | 5) {
                    out.t = out.b - mh;
                } else {
                    out.b = out.t + mh;
                }
            }
        }
    }
    (out, g)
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
    #[cfg(windows)]
    let me = win.hwnd().map(|h| h.0 as isize).unwrap_or(0);
    win.on_window_event(move |e| {
        if let WindowEvent::Destroyed = e {
            // this window, not a new one with the same name
            #[cfg(windows)]
            native::forget(me);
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
        // its name is free only once the window is really gone: the new one waits for that (never on the
        // thread of the windows: sync and widget_place run elsewhere)
        for _ in 0..60 {
            if app.get_webview_window(&label(key)).is_none() {
                break;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
    }
    let mut script = format!("window.__CORTEX_WIDGET__ = '{key}'; window.__CORTEX_COMPACT__ = {};", spot.compact);
    // back to immersive: it comes out of the dock (the way from its middle to the dock's, page pixels)
    if st.arriving.load(Ordering::SeqCst) {
        if let Some((d, edge)) = st.dock_at.lock().unwrap().clone().filter(|(d, _)| d.id == s.id) {
            let (long, thick) = st.dock_rest.lock().unwrap().unwrap_or((440.0, 76.0));
            let (x, y, w, h) = dock_box(&d, &edge, long, thick);
            let (dx, dy) = (x + w / 2.0 - (p.x + p.w / 2.0), y + h / 2.0 - (p.y + p.h / 2.0));
            script.push_str(&format!(" window.__CORTEX_ARRIVE__ = [{dx:.0}, {dy:.0}];"));
        }
    }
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
    let size = st.dock_size.lock().unwrap().unwrap_or((440.0, 76.0));
    // More or the command bar open: the window is as big as they need, the dock where it was
    let (long, thick) = st.dock_room.lock().unwrap().map(|(l, t)| (l.max(size.0), t.max(size.1))).unwrap_or(size);
    let (x, y, w, h) = dock_box(&s, edge, long, thick);
    set_rect(&win, &s, x.round(), y.round(), w, h);
    if changed {
        let _ = app.emit("dock-edge", edge);
    }
}

// The dock's window: in the middle of its edge
fn dock_box(s: &Screen, edge: &str, long: f64, thick: f64) -> (f64, f64, f64, f64) {
    let (sw, sh) = (s.width(), s.height());
    match edge {
        "left" => (0.0, (sh - long) / 2.0, thick, long),
        "right" => (sw - thick, (sh - long) / 2.0, thick, long),
        "top" => ((sw - long) / 2.0, 0.0, long, thick),
        _ => ((sw - long) / 2.0, sh - thick, long, thick),
    }
}

// The dock's pill, if it is on this screen: as it is out of edit mode (with its sections), the longer one
fn dock_pill(app: &AppHandle, screen: &str) -> Option<Rect> {
    let st = app.state::<Widgets>();
    let (s, edge) = st.dock_at.lock().unwrap().clone()?;
    if s.id != screen {
        return None;
    }
    let rest = *st.dock_rest.lock().unwrap();
    let now = *st.dock_size.lock().unwrap();
    let (long, thick) = match (rest, now) {
        (Some(a), Some(b)) => (a.0.max(b.0), a.1.max(b.1)),
        (a, b) => a.or(b)?,
    };
    let (x, y, w, h) = dock_box(&s, &edge, long, thick);
    Some(Rect { l: x + DOCK_INSET, t: y + DOCK_INSET, r: x + w - DOCK_INSET, b: y + h - DOCK_INSET })
}

// What a widget on this screen keeps clear of: the other cells there, and the dock
fn obstacles(app: &AppHandle, screen: &str, except: &str) -> Vec<Rect> {
    let mut out: Vec<Rect> = {
        let st = app.state::<Widgets>();
        let saved = st.saved.lock().unwrap();
        saved
            .situations
            .get(&saved.last)
            .map(|sit| sit.widgets.iter().filter(|(k, p)| k.as_str() != except && p.screen == screen).map(|(_, p)| Rect::of_spot(p)).collect())
            .unwrap_or_default()
    };
    out.extend(dock_pill(app, screen));
    out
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
    // App: no desktop at all
    if !immersive(app) {
        for (lbl, win) in app.webview_windows() {
            if lbl.starts_with("widget-") || lbl == DOCK || lbl.starts_with(panels::PANEL) {
                let _ = win.destroy();
            }
        }
        save(app);
        return;
    }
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

// Immersive (the desktop) or App (only the window)
pub fn immersive(app: &AppHandle) -> bool {
    app.state::<Widgets>().saved.lock().unwrap().mode != "app"
}

// In front or behind: in edit mode all of them, above the grid; the dock also while it is pushed up.
// Sizing from the edges only in edit mode.
pub fn restack(app: &AppHandle) {
    let st = app.state::<Widgets>();
    let edit = st.editing.load(Ordering::SeqCst);
    let up = st.dock_up.load(Ordering::SeqCst);
    // a panel on the whole screen: the widgets step aside until it is small again (only when that changes)
    let big = st.panels.lock().unwrap().any_big();
    if st.aside.swap(big, Ordering::SeqCst) != big {
        for (lbl, win) in app.webview_windows() {
            if lbl.starts_with("widget-") {
                if big {
                    let _ = win.hide();
                } else {
                    show_quiet(app, &win);
                }
            }
        }
    }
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
            // a panel of Cortex in front (or the dock itself, its menu open): it stays up, its icons lit
            #[cfg(windows)]
            let keep = {
                let (fg, ours) = native::foreground();
                ours && (st.panels.lock().unwrap().any_shown() || win.hwnd().map(|w| w.0 as isize == fg).unwrap_or(false))
            };
            #[cfg(not(windows))]
            let keep = false;
            let up = st.dock_up.load(Ordering::SeqCst);
            if !up && (pushed >= 2 || keep) {
                st.dock_up.store(true, Ordering::SeqCst);
                restack(&h);
            } else if up && !at_edge && !inside && !keep {
                st.dock_up.store(false, Ordering::SeqCst);
                restack(&h);
                // under your windows again: what it had open closes
                let _ = h.emit_to(DOCK, "dock-down", ());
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
        // a panel's page is made ahead, out of sight: the first section from the dock opens at once
        let w = h.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_secs(5));
            if immersive(&w) {
                panels::warm(&w);
            }
        });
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

// A move by hand is over (native::proc, WM_EXITSIZEMOVE): where it is now is its place. Let go on top of
// another widget (or the dock), it goes back where it was (start: its window then, real pixels).
pub fn moved(app: &AppHandle, key: &str, _sized: bool, start: Option<[i32; 4]>) {
    show_guides(app, None);
    if key == "dock" {
        dock_moved(app);
        return;
    }
    let Some(win) = app.get_webview_window(&label(key)) else { return };
    let (Ok(pos), Ok(size)) = (win.outer_position(), win.outer_size()) else { return };
    let (_, _, list) = now(app);
    let Some(s) = screen_at(&list, pos.x + size.width as i32 / 2, pos.y + size.height as i32 / 2).cloned() else { return };
    let here = Spot {
        screen: s.id.clone(),
        x: ((pos.x - s.x) as f64 / s.scale).round(),
        y: ((pos.y - s.y) as f64 / s.scale).round(),
        w: (size.width as f64 / s.scale).round(),
        h: (size.height as f64 / s.scale).round(),
        ..Default::default()
    };
    let cell = Rect::of_spot(&here);
    if let Some([l, t, r, b]) = start {
        if obstacles(app, &s.id, key).iter().any(|o| cell.over(o)) {
            let _ = win.set_position(PhysicalPosition::new(l, t));
            let _ = win.set_size(PhysicalSize::new((r - l).max(1) as u32, (b - t).max(1) as u32));
            let _ = app.emit("desk-say", "Something is there already: it went back.");
            restack(app);
            return;
        }
    }
    let k = key.to_string();
    change(app, |sit, _| {
        let before = sit.widgets.get(&k).cloned().unwrap_or_default();
        sit.widgets.insert(k, Spot { compact: before.compact, opts: before.opts, ..here });
    });
    restack(app);
    let _ = app.emit("desk-changed", ());
}

// The guides of edit mode, to the veils over the screens (desk.html): only when they change
pub(crate) fn show_guides(app: &AppHandle, g: Option<Guides>) {
    static LAST: Mutex<Option<Guides>> = Mutex::new(None);
    let mut last = LAST.lock().unwrap();
    if *last == g {
        return;
    }
    *last = g.clone();
    drop(last);
    for lbl in app.webview_windows().into_keys() {
        if lbl.starts_with(OVERLAY) {
            let _ = app.emit_to(lbl.as_str(), "desk-guides", g.clone());
        }
    }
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
    mode: String,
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
        grid: GAP,
        mode: if immersive(app) { "immersive".into() } else { "app".into() },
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
    widget_place(app, key, Some(screen.unwrap_or_else(|| "primary".into())), None, None, w, h, compact, Some(true)).await
}

// A widget put somewhere: on a screen ("cursor", "primary", a screen's id; none: where it is, or the primary
// one), at x, y (its window, page pixels) or, without them, where it is; this size, compact or whole. Where
// its cell would be on top of something, or with fresh, it goes to the first free place instead: the others
// never move. Its opts stay.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn widget_place(app: AppHandle, key: String, screen: Option<String>, x: Option<f64>, y: Option<f64>, w: f64, h: f64, compact: bool, fresh: Option<bool>) -> Result<Info, String> {
    valid(&key)?;
    let (_, sit, list) = now(&app);
    let before = sit.widgets.get(&key).cloned();
    let s = match screen.as_deref() {
        Some("primary") => primary_of(&sit, &list),
        Some(what) => which_screen(&app, &list, what),
        None => before.as_ref().and_then(|b| list.iter().find(|s| s.id == b.screen).cloned()),
    }
    .or_else(|| primary_of(&sit, &list))
    .ok_or("no screen")?;
    let (w, h) = (w.clamp(MIN.0, 2400.0).round(), h.clamp(MIN.1, 1600.0).round());
    let taken = obstacles(&app, &s.id, &key);
    let stays = before.as_ref().filter(|b| b.screen == s.id && fresh != Some(true));
    let at = match (x, y, stays) {
        (Some(x), Some(y), _) => Some(clamp(Spot { screen: s.id.clone(), x, y, w, h, ..Default::default() }, &s)),
        (_, _, Some(b)) => Some(clamp(Spot { screen: s.id.clone(), x: b.x, y: b.y, w, h, ..Default::default() }, &s)),
        _ => None,
    };
    let mut spot = match at {
        Some(p) if !taken.iter().any(|o| Rect::of_spot(&p).over(o)) => p,
        _ => free_spot(w, h, &s, &taken),
    };
    spot.compact = compact;
    spot.opts = before.map(|b| b.opts).unwrap_or_default();
    let k = key.clone();
    let put = spot.clone();
    change(&app, move |sit, _| {
        sit.widgets.insert(k, put);
    });
    // App mode: kept for when the desktop is back
    if !immersive(&app) {
        return Ok(info(&app));
    }
    open(&app, &key, &spot, &list)?;
    restack(&app);
    let _ = app.emit("desk-changed", ());
    Ok(info(&app))
}

// What a widget's ⚙ chose (the folder of the notes…): kept with it, in this situation
#[tauri::command]
pub fn widget_opts(app: AppHandle, key: String, opts: BTreeMap<String, String>) -> Result<Info, String> {
    valid(&key)?;
    let opts: BTreeMap<String, String> = opts
        .into_iter()
        .filter(|(k, v)| valid(k).is_ok() && v.len() <= 200)
        .take(16)
        .collect();
    let mut found = false;
    change(&app, |sit, _| {
        if let Some(p) = sit.widgets.get_mut(&key) {
            p.opts = opts;
            found = true;
        }
    });
    if !found {
        return Err("that widget is not on the desktop".into());
    }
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
    if now_on && !immersive(&app) {
        return Err("In App mode there is no desktop to edit: Settings → Desktop → Immersive.".into());
    }
    if now_on {
        panels::all_small(&app);
    }
    // the panels step aside while you arrange the widgets, and come back after
    panels::aside(&app, now_on);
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
            let desk = serde_json::json!({ "screen": s.id, "grid": GAP, "inset": INSET });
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
    if !st.editing.load(Ordering::SeqCst) {
        *st.dock_rest.lock().unwrap() = Some(size);
    }
    let (_, sit, list) = now(&app);
    place_dock(&app, &sit, &list);
}

// More or the command bar opens out of the dock: its window as big as they need (page pixels: along the
// edge, and away from it); none: back to the dock alone
#[tauri::command]
pub fn dock_room(app: AppHandle, long: Option<f64>, thick: Option<f64>) {
    let room = match (long, thick) {
        (Some(l), Some(t)) => Some((l.clamp(60.0, 1600.0).ceil(), t.clamp(40.0, 1000.0).ceil())),
        _ => None,
    };
    let st = app.state::<Widgets>();
    if *st.dock_room.lock().unwrap() == room {
        return;
    }
    *st.dock_room.lock().unwrap() = room;
    let (_, sit, list) = now(&app);
    place_dock(&app, &sit, &list);
}

// Where the dock's icons are (the middle of each, in its page): a panel comes out of its own and goes back into it
#[tauri::command]
pub fn dock_icons(app: AppHandle, icons: BTreeMap<String, (f64, f64)>) {
    let icons: BTreeMap<String, (f64, f64)> = icons.into_iter().filter(|(k, _)| valid(k).is_ok()).take(40).collect();
    *app.state::<Widgets>().dock_icons.lock().unwrap() = icons;
}

// The middle of the dock, real pixels
fn dock_middle(app: &AppHandle) -> Option<(i32, i32)> {
    let win = app.get_webview_window(DOCK)?;
    let (p, z) = (win.outer_position().ok()?, win.outer_size().ok()?);
    Some((p.x + z.width as i32 / 2, p.y + z.height as i32 / 2))
}

// App or Immersive (Settings → Desktop).
// App: the widgets glide back into the dock (their pages shrink as they go), then the dock goes, and the
// window of Cortex is what is left; closing it quits. Immersive: the window steps aside, the dock comes back
// and the widgets come out of it.
#[tauri::command]
pub async fn desk_mode(app: AppHandle, mode: String) -> Result<Info, String> {
    let to_app = match mode.as_str() {
        "app" => true,
        "immersive" => false,
        _ => return Err("no such mode".into()),
    };
    if to_app == !immersive(&app) {
        return Ok(info(&app));
    }
    let main = app.get_webview_window("main");
    // the window steps aside while the desktop moves, or it would hide it
    if let Some(m) = &main {
        let _ = m.hide();
    }
    if to_app {
        if app.state::<Widgets>().editing.load(Ordering::SeqCst) {
            desk_edit(app.clone(), Some(false)).await?;
        }
        panels::close_all(&app);
        let a = app.clone();
        let _ = tauri::async_runtime::spawn_blocking(move || fly_home(&a)).await;
        {
            let st = app.state::<Widgets>();
            st.saved.lock().unwrap().mode = "app".into();
            st.dirty.store(true, Ordering::SeqCst);
        }
        sync(&app);
        show_main(&app);
    } else {
        {
            let st = app.state::<Widgets>();
            st.saved.lock().unwrap().mode = String::new();
            st.dirty.store(true, Ordering::SeqCst);
        }
        let st = app.state::<Widgets>();
        // the dock first: the widgets know where it is, and come out of it
        let (_, sit, list) = now(&app);
        open_dock(&app, &sit, &list)?;
        st.arriving.store(true, Ordering::SeqCst);
        sync(&app);
        st.arriving.store(false, Ordering::SeqCst);
        // once they are out: Today, as a panel (the window went)
        let w = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(900));
            front(&w);
        });
    }
    let _ = app.emit("desk-changed", ());
    Ok(info(&app))
}

// The widgets into the dock: each window glides to the dock's middle, one a moment after the other, faster as
// it goes, while its page shrinks away (desk-leave); then the dock fades (dock-leave)
fn fly_home(app: &AppHandle) {
    let Some((tx, ty)) = dock_middle(app) else { return };
    let mut wins = Vec::new();
    for (lbl, win) in app.webview_windows() {
        if !lbl.starts_with("widget-") || !win.is_visible().unwrap_or(false) {
            continue;
        }
        let (Ok(p), Ok(z)) = (win.outer_position(), win.outer_size()) else { continue };
        #[cfg(windows)]
        if let Ok(h) = win.hwnd() {
            native::set_top(h, true);
        }
        wins.push((win, (p.x, p.y), (z.width as i32, z.height as i32)));
    }
    let _ = app.emit("desk-leave", ());
    // the farthest go first, so they all arrive about together
    wins.sort_by_key(|(_, (x, y), (w, h))| -(((x + w / 2 - tx).pow(2) + (y + h / 2 - ty).pow(2)) as i64));
    let start = std::time::Instant::now();
    let (each, step) = (340.0, 40.0);
    loop {
        let ms = start.elapsed().as_secs_f64() * 1000.0;
        for (i, (win, (x, y), (w, h))) in wins.iter().enumerate() {
            let t = ((ms - i as f64 * step) / each).clamp(0.0, 1.0);
            let e = t * t * t;
            let to = (tx - w / 2, ty - h / 2);
            let _ = win.set_position(PhysicalPosition::new(x + ((to.0 - x) as f64 * e).round() as i32, y + ((to.1 - y) as f64 * e).round() as i32));
        }
        if ms >= each + step * wins.len().saturating_sub(1) as f64 {
            break;
        }
        std::thread::sleep(Duration::from_millis(12));
    }
    for (win, _, _) in &wins {
        let _ = win.hide();
    }
    let _ = app.emit_to(DOCK, "dock-leave", ());
    std::thread::sleep(Duration::from_millis(260));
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
        // immersive: no big window; what only the window of Cortex does (Settings…) comes where a panel would
        if immersive(app) && !w.is_visible().unwrap_or(false) {
            if let Some((s, r)) = panels::single(app) {
                let _ = w.unmaximize();
                set_rect(&w, &s, r.l, r.t, r.w(), r.h());
            }
        }
        let _ = w.show();
        let _ = w.set_focus();
    }
}

// Cortex asked to come forward (the icon by the clock, opened again): App, its window; Immersive, Today
// as a panel
pub fn front(app: &AppHandle) {
    if !immersive(app) {
        show_main(app);
        return;
    }
    let a = app.clone();
    tauri::async_runtime::spawn(async move {
        if panels::panel_open(a.clone(), "today".into(), None, None, None).await.is_err() {
            show_main(&a);
        }
    });
}

#[tauri::command]
pub fn show_main_window(app: AppHandle) {
    show_main(&app);
}

// WINDOWS: what Tauri does not say about a window being moved by hand. Each window of the desktop gets
// this procedure in front of its own:
//   WM_ENTERSIZEMOVE    it comes in front of everything while you move it (and where it was is kept)
//   WM_MOVING/SIZING    in edit mode a widget's edges are pulled in line with the others (widgets::pulled),
//                       and the guides show it
//   WM_EXITSIZEMOVE     done (widgets::moved: its new place, or back where it was)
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
        GetForegroundWindow, GetWindowRect, GetWindowThreadProcessId, SetForegroundWindow, SetWindowPos, HWND_NOTOPMOST, HWND_TOPMOST, SWP_ASYNCWINDOWPOS, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, WINDOWPOS,
        WM_ENTERSIZEMOVE, WM_EXITSIZEMOVE, WM_MOVING, WM_SIZING, WM_WINDOWPOSCHANGING,
    };

    struct Win {
        hwnd: isize,
        key: String,
        top: bool,    // in front for a reason that lasts (edit mode, the dock pushed up)
        moving: bool, // in front while it moves
        sized: bool,  // this move changes its size
        start: Option<[i32; 4]>, // where it was when the move began
    }

    static APP: OnceLock<AppHandle> = OnceLock::new();
    static WINS: Mutex<Vec<Win>> = Mutex::new(Vec::new());

    fn with<T>(hwnd: isize, f: impl FnOnce(&mut Win) -> T) -> Option<T> {
        WINS.lock().unwrap().iter_mut().find(|w| w.hwnd == hwnd).map(f)
    }

    pub fn watch(app: &AppHandle, hwnd: HWND, key: &str) {
        let _ = APP.set(app.clone());
        WINS.lock().unwrap().push(Win { hwnd: hwnd.0 as isize, key: key.to_string(), top: false, moving: false, sized: false, start: None });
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

    pub fn forget(hwnd: isize) {
        WINS.lock().unwrap().retain(|w| w.hwnd != hwnd);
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

    // The cell of r pulled in line with what is on the screen it is over (not itself); while sizing, only
    // the edges being dragged. The guides go to the veils of edit mode.
    fn snap(r: &mut RECT, edge: Option<u32>, key: &str) {
        let Some(app) = APP.get() else { return };
        let list = app.state::<Widgets>().list.lock().unwrap().clone();
        let Some(s) = super::screen_at(&list, (r.left + r.right) / 2, (r.top + r.bottom) / 2).cloned() else { return };
        let k = s.scale;
        let inset = super::INSET;
        let cell = super::Rect {
            l: (r.left - s.x) as f64 / k + inset,
            t: (r.top - s.y) as f64 / k + inset,
            r: (r.right - s.x) as f64 / k - inset,
            b: (r.bottom - s.y) as f64 / k - inset,
        };
        let (c, mut g) = super::pulled(cell, s.width(), s.height(), &super::obstacles(app, &s.id, key), edge);
        let px = |v: f64, o: i32| o + (v * k).round() as i32;
        if edge.is_none() {
            // moved: the same size in real pixels, whatever the rounding
            let (w, h) = (r.right - r.left, r.bottom - r.top);
            r.left = px(c.l - inset, s.x);
            r.top = px(c.t - inset, s.y);
            r.right = r.left + w;
            r.bottom = r.top + h;
        } else {
            r.left = px(c.l - inset, s.x);
            r.top = px(c.t - inset, s.y);
            r.right = px(c.r + inset, s.x);
            r.bottom = px(c.b + inset, s.y);
        }
        g.screen = s.id.clone();
        super::show_guides(app, if g.v.is_some() || g.h.is_some() { Some(g) } else { None });
    }

    unsafe extern "system" fn proc(hwnd: HWND, msg: u32, wparam: WPARAM, lparam: LPARAM, _id: usize, _data: usize) -> LRESULT {
        let id = hwnd.0 as isize;
        let widget = || with(id, |w| w.key.clone()).filter(|k| k != "dock");
        match msg {
            WM_ENTERSIZEMOVE => {
                let mut r = RECT::default();
                let start = unsafe { GetWindowRect(hwnd, &mut r) }.ok().map(|_| [r.left, r.top, r.right, r.bottom]);
                with(id, |w| {
                    w.sized = false;
                    w.start = start;
                });
                set_moving(hwnd, true);
            }
            WM_MOVING if editing() => {
                if let Some(key) = widget() {
                    snap(unsafe { &mut *(lparam.0 as *mut RECT) }, None, &key);
                }
            }
            WM_SIZING => {
                with(id, |w| w.sized = true);
                if let (true, Some(key)) = (editing(), widget()) {
                    snap(unsafe { &mut *(lparam.0 as *mut RECT) }, Some(wparam.0 as u32), &key);
                }
            }
            WM_EXITSIZEMOVE => {
                let done = with(id, |w| {
                    w.moving = false;
                    (w.key.clone(), w.sized, w.top, w.start.take())
                });
                if let Some((key, sized, top, start)) = done {
                    front(hwnd, top);
                    if let Some(app) = APP.get().cloned() {
                        // only edit mode keeps them apart: out of it a widget does not move by hand
                        let start = if editing() { start } else { None };
                        std::thread::spawn(move || super::moved(&app, &key, sized, start));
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
        let mut opts = BTreeMap::new();
        opts.insert("folder".to_string(), "Fisica 1".to_string());
        home.widgets.insert("day".into(), Spot { screen: side.id.clone(), x: 1800.0, y: 24.0, w: 360.0, h: 384.0, compact: false, opts });
        home.widgets.insert("timer".into(), Spot { screen: laptop.id.clone(), x: 24.0, y: 24.0, w: 168.0, h: 168.0, compact: true, ..Default::default() });
        // out with the laptop alone: the big screen's widgets, on the laptop; the dock on the same edge
        let away = new_situation(Some(&home), &[laptop.clone()]);
        assert_eq!(away.primary, laptop.id);
        assert_eq!(away.dock, "right");
        assert_eq!(away.widgets.keys().collect::<Vec<_>>(), vec!["day"]);
        let day = &away.widgets["day"];
        assert_eq!(day.screen, laptop.id);
        assert!(day.x + day.w <= laptop.width(), "{day:?} is off the laptop's screen");
        assert_eq!(day.opts["folder"], "Fisica 1", "what its ⚙ chose goes with it");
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
        assert_eq!(edge_of(&sit, &s), "top");
        sit.dock = "left".into(); // from before: the dock lies along the top or the bottom now
        assert_eq!(edge_of(&sit, &s), "top");
        s.bar = "left".into();
        sit.dock = String::new();
        assert_eq!(edge_of(&sit, &s), "bottom");
        sit.dock = "top".into();
        assert_eq!(edge_of(&sit, &s), "top");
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
    fn new_widgets_find_a_free_place_in_line_with_the_others() {
        let s = screen("A 1920x1080", true, 1920, 1040, 1.0);
        let mut taken: Vec<Rect> = Vec::new();
        for _ in 0..7 {
            let p = free_spot(340.0, 340.0, &s, &taken);
            assert!(p.x >= 0.0 && p.x + p.w <= s.width() && p.y + p.h <= s.height(), "{p:?} is off the screen");
            let c = Rect::of_spot(&p);
            assert!(taken.iter().all(|t| !c.crowds(t)), "{p:?} is in the way of another");
            taken.push(c);
        }
        // the first one in the top right corner, GAP from both edges; the second under it, GAP apart
        assert_eq!((taken[0].r, taken[0].t), (s.width() - GAP, GAP));
        assert_eq!((taken[1].l, taken[1].t), (taken[0].l, taken[0].b + GAP));
        // then the next column, GAP to the left of the first
        let col = taken.iter().find(|c| c.l < taken[0].l).unwrap();
        assert_eq!(col.r, taken[0].l - GAP);
        // the dock is in the way like a widget
        let dock = Rect { l: 1600.0, t: 0.0, r: 1920.0, b: 72.0 };
        let p = Rect::of_spot(&free_spot(340.0, 170.0, &s, &[dock]));
        assert!(!p.crowds(&dock) && p.t >= dock.b + GAP);
    }

    #[test]
    fn a_widget_is_pulled_in_line_with_the_others() {
        let (sw, sh) = (1920.0, 1040.0);
        let other = Rect { l: 100.0, t: 100.0, r: 420.0, b: 420.0 };
        // moved near the right of the other one: GAP from it, its top in line with the other's
        let (c, g) = pulled(Rect { l: 447.0, t: 106.0, r: 767.0, b: 426.0 }, sw, sh, &[other], None);
        assert_eq!(c, Rect { l: 440.0, t: 100.0, r: 760.0, b: 420.0 });
        assert_eq!((g.v, g.h), (Some(440.0), Some(100.0)));
        assert!(matches!(g.gap, Some((x, _, true)) if x == 430.0), "the label in the middle of the gap: {:?}", g.gap);
        // near the edge of the screen: GAP from it
        let (c, _) = pulled(Rect { l: 31.0, t: 600.0, r: 351.0, b: 770.0 }, sw, sh, &[other], None);
        assert_eq!(c.l, GAP);
        // far from everything: free, on the fine grid, the size kept
        let (c, g) = pulled(Rect { l: 803.0, t: 601.0, r: 1123.0, b: 771.0 }, sw, sh, &[other], None);
        assert_eq!(c, Rect { l: 804.0, t: 600.0, r: 1124.0, b: 770.0 });
        assert_eq!(g, Guides::default());
        // a gap only beside the other: far below it, no pull to GAP from its right edge
        let (c, _) = pulled(Rect { l: 446.0, t: 800.0, r: 766.0, b: 970.0 }, sw, sh, &[other], None);
        assert_eq!(c.l, 448.0);
        // sized from the bottom right: those edges only, in line with the other's bottom
        let (c, g) = pulled(Rect { l: 440.0, t: 100.0, r: 703.0, b: 411.0 }, sw, sh, &[other], Some(8));
        assert_eq!(c, Rect { l: 440.0, t: 100.0, r: 704.0, b: 420.0 });
        assert_eq!(g.h, Some(420.0));
        // never smaller than a widget can be
        let (c, _) = pulled(Rect { l: 440.0, t: 100.0, r: 450.0, b: 110.0 }, sw, sh, &[], Some(8));
        assert!(c.w() >= MIN.0 - 2.0 * INSET && c.h() >= MIN.1 - 2.0 * INSET);
    }

    #[test]
    fn cells_touching_are_not_on_top_of_each_other() {
        let a = Rect { l: 0.0, t: 0.0, r: 100.0, b: 100.0 };
        assert!(!a.over(&Rect { l: 100.0, t: 0.0, r: 200.0, b: 100.0 }));
        assert!(a.over(&Rect { l: 99.0, t: 50.0, r: 200.0, b: 150.0 }));
        assert!(a.crowds(&Rect { l: 110.0, t: 0.0, r: 200.0, b: 100.0 }));
        assert!(!a.crowds(&Rect { l: 120.0, t: 0.0, r: 200.0, b: 100.0 }));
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
