// PANELS (immersive mode; js/core/widgets.js, mountPanel): a section of Cortex in a window of its own.
// It comes out of its icon in the dock and grows to two thirds of the primary screen; another section from the
// dock shows in it. A second one comes beside it only when you ask (⊞, Ctrl+click), and a third then sends
// the one you used least recently back into the dock. ⤢ gives it all the room (the widgets step
// aside until it is small again); only ✕ closes it, back into its icon. While one is in front the dock stays
// up, lighting the icons of the sections open (event "panels" to the dock).
//
// The two windows are kept once made, hidden when closed: the next panel opens at once, its page ready.
// Their pages are satellites like the widgets: what you change there goes to the main window, which saves.

use super::{edge_of, immersive, now, primary_of, restack, set_rect, valid, Rect, Screen, Widgets, DOCK, DOCK_INSET, GAP, INSET};
use serde::Serialize;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};

pub const PANEL: &str = "desk-panel-";
const SLOTS: usize = 2;

// What a panel is told to show: a section (its tab, something to do there) and where it comes out from
#[derive(Serialize, Clone, Debug, Default, PartialEq)]
pub struct Go {
    sec: String,
    tab: Option<String>,
    act: Option<String>,
    from: Option<(f64, f64)>, // its icon in the dock, in the panel's page
}

#[derive(Clone, Debug, Default)]
struct Slot {
    sec: String,
    shown: bool,
    big: bool,
    order: u64,          // when it came out: side by side, the older one on the left
    front: u64,          // when it was last in front: the dock's pill is on it
    ready: bool,         // its page is up
    pending: Option<Go>, // what it shows once it is
}

#[derive(Default)]
pub struct Panels {
    slots: [Slot; SLOTS],
    tick: u64,
}

impl Panels {
    pub fn any_big(&self) -> bool {
        self.slots.iter().any(|s| s.shown && s.big)
    }
    pub fn any_shown(&self) -> bool {
        self.slots.iter().any(|s| s.shown)
    }
    fn next(&mut self) -> u64 {
        self.tick += 1;
        self.tick
    }
}

fn label(i: usize) -> String {
    format!("{PANEL}{i}")
}

fn slot_of(lbl: &str) -> Option<usize> {
    lbl.strip_prefix(PANEL)?.parse().ok().filter(|i| *i < SLOTS)
}

// The room for panels on the primary screen (page pixels from its work area's corner): all of it but the
// gaps and the dock's band
fn room(app: &AppHandle) -> Option<(Screen, Rect)> {
    let (_, sit, list) = now(app);
    let s = primary_of(&sit, &list)?;
    let edge = edge_of(&sit, &s);
    let thick = { let st = app.state::<Widgets>(); let t = st.dock_rest.lock().unwrap().map(|(_, t)| t).unwrap_or(76.0); t };
    Some((s.clone(), room_of(s.width(), s.height(), edge, thick)))
}

pub(crate) fn room_of(sw: f64, sh: f64, edge: &str, dock_thick: f64) -> Rect {
    let band = dock_thick - DOCK_INSET; // from the edge to the far side of the dock's pill
    let mut r = Rect { l: GAP, t: GAP, r: sw - GAP, b: sh - GAP };
    if edge == "top" {
        r.t = band + GAP;
    } else {
        r.b = sh - band - GAP;
    }
    r
}

// The cells of n panels: one in the middle, two thirds of the room wide; two side by side
pub(crate) fn cells(room: &Rect, n: usize) -> Vec<Rect> {
    match n {
        0 => vec![],
        1 => {
            let w = (room.w() * 2.0 / 3.0).round().max(480.0).min(room.w());
            let l = (room.l + (room.w() - w) / 2.0).round();
            vec![Rect { l, t: room.t, r: l + w, b: room.b }]
        }
        _ => {
            let w = ((room.w() - GAP) / 2.0).floor();
            vec![Rect { l: room.l, t: room.t, r: room.l + w, b: room.b }, Rect { l: room.r - w, t: room.t, r: room.r, b: room.b }]
        }
    }
}

// A window and the cell in it: INSET all round, for the cell's rim and shadow
fn around(c: &Rect) -> Rect {
    Rect { l: c.l - INSET, t: c.t - INSET, r: c.r + INSET, b: c.b + INSET }
}

// Where a single panel's window goes (the main window comes there in immersive mode)
pub(crate) fn single(app: &AppHandle) -> Option<(Screen, Rect)> {
    let (s, r) = room(app)?;
    let c = cells(&r, 1);
    Some((s, around(&c[0])))
}

// The window of each panel out: the older on the left; a big one takes all the room
fn layout(p: &Panels, room: &Rect) -> Vec<(usize, Rect)> {
    let mut on: Vec<usize> = (0..SLOTS).filter(|i| p.slots[*i].shown).collect();
    on.sort_by_key(|i| p.slots[*i].order);
    let cs = cells(room, on.len());
    on.iter()
        .zip(cs)
        .map(|(i, c)| (*i, around(if p.slots[*i].big { room } else { &c })))
        .collect()
}

// A window to its place: gliding when it is on screen
async fn glide(win: &tauri::WebviewWindow, s: &Screen, r: &Rect) {
    #[cfg(windows)]
    let raw = if win.is_visible().unwrap_or(false) { win.hwnd().ok().map(|h| h.0 as isize) } else { None };
    #[cfg(windows)]
    {
        if let Some(raw) = raw {
            let goal = crate::glide::Goal {
                width: (r.w() * s.scale).round(),
                height: (r.h() * s.scale).round(),
                physical: true,
                x: Some(s.x + (r.l * s.scale).round() as i32),
                y: Some(s.y + (r.t * s.scale).round() as i32),
                corner: false,
                ms: 260,
                maximize: false,
            };
            let _ = tauri::async_runtime::spawn_blocking(move || crate::glide::run(raw, goal)).await;
            return;
        }
    }
    set_rect(win, s, r.l, r.t, r.w(), r.h());
}

// A section's icon in the dock (More's, for one under More), seen from a window at wx, wy (real pixels)
fn icon_in(app: &AppHandle, sec: &str, wx: i32, wy: i32, scale: f64) -> Option<(f64, f64)> {
    let dock = app.get_webview_window(DOCK)?;
    let dp = dock.outer_position().ok()?;
    let st = app.state::<Widgets>();
    let icons = st.dock_icons.lock().unwrap();
    let (ix, iy) = icons.get(sec).or_else(|| icons.get("more")).copied()?;
    let (sx, sy) = (dp.x as f64 + ix * scale, dp.y as f64 + iy * scale);
    Some((((sx - wx as f64) / scale).round(), ((sy - wy as f64) / scale).round()))
}

// The dock lights the sections out, the pill on the one in front
fn lit(app: &AppHandle) {
    let list: Vec<(String, bool)> = {
        let st = app.state::<Widgets>();
        let p = st.panels.lock().unwrap();
        let top = p.slots.iter().filter(|s| s.shown).map(|s| s.front).max().unwrap_or(0);
        p.slots.iter().filter(|s| s.shown).map(|s| (s.sec.clone(), s.front == top)).collect()
    };
    let _ = app.emit_to(DOCK, "panels", list);
}

fn build(app: &AppHandle, i: usize) -> Result<tauri::WebviewWindow, String> {
    let win = WebviewWindowBuilder::new(app, label(i), WebviewUrl::App("index.html".into()))
        .title("Cortex")
        .initialization_script(format!("window.__CORTEX_WIDGET__ = 'panel'; window.__CORTEX_PANEL__ = {i};"))
        .inner_size(900.0, 640.0)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(false)
        .visible(false)
        // the microphone of AI (js/ai/assistant.js): this page is Cortex's own, so no prompt for it
        .on_permission_request(|_, kind| match kind {
            tauri::webview::PermissionKind::Microphone => tauri::webview::PermissionResponse::Allow,
            _ => tauri::webview::PermissionResponse::Default,
        })
        .build()
        .map_err(|e| e.to_string())?;
    let h = app.clone();
    let me = win.clone();
    win.on_window_event(move |e| match e {
        WindowEvent::Focused(true) => {
            {
                let st = h.state::<Widgets>();
                let mut p = st.panels.lock().unwrap();
                let t = p.next();
                p.slots[i].front = t;
            }
            lit(&h);
        }
        // Alt+F4 and the like: as ✕, back into the dock
        WindowEvent::CloseRequested { api, .. } => {
            if !h.state::<Widgets>().quitting.load(std::sync::atomic::Ordering::SeqCst) {
                api.prevent_close();
                let _ = me.emit("panel-close-asked", ());
            }
        }
        WindowEvent::Destroyed => {
            let st = h.state::<Widgets>();
            st.panels.lock().unwrap().slots[i] = Slot::default();
            lit(&h);
        }
        _ => {}
    });
    Ok(win)
}

// The first panel's page made ahead, out of sight
pub(crate) fn warm(app: &AppHandle) {
    if immersive(app) && app.get_webview_window(&label(0)).is_none() {
        if let Err(e) = build(app, 0) {
            eprintln!("panel: {e}");
        }
    }
}

// All of them back (App mode)
pub(crate) fn close_all(app: &AppHandle) {
    for i in 0..SLOTS {
        if let Some(w) = app.get_webview_window(&label(i)) {
            let _ = w.hide();
        }
    }
    let st = app.state::<Widgets>();
    let mut p = st.panels.lock().unwrap();
    for s in p.slots.iter_mut() {
        s.shown = false;
        s.big = false;
    }
}

// Edit mode: out of sight (still out), and back
pub(crate) fn aside(app: &AppHandle, on: bool) {
    let shown: Vec<usize> = {
        let st = app.state::<Widgets>();
        let p = st.panels.lock().unwrap();
        (0..SLOTS).filter(|i| p.slots[*i].shown).collect()
    };
    for i in shown {
        if let Some(w) = app.get_webview_window(&label(i)) {
            let _ = if on { w.hide() } else { w.show() };
        }
    }
}

// None on the whole screen (edit mode needs the widgets)
pub(crate) fn all_small(app: &AppHandle) {
    let st = app.state::<Widgets>();
    let was = {
        let mut p = st.panels.lock().unwrap();
        let was = p.any_big();
        for s in p.slots.iter_mut() {
            s.big = false;
        }
        was
    };
    if !was {
        return;
    }
    if let Some((s, room)) = room(app) {
        let plan = layout(&st.panels.lock().unwrap(), &room);
        for (j, r) in plan {
            if let Some(w) = app.get_webview_window(&label(j)) {
                set_rect(&w, &s, r.l, r.t, r.w(), r.h());
                let _ = app.emit_to(label(j).as_str(), "panel-big", false);
            }
        }
    }
    restack(app);
}

// A section as a panel, out of its icon in the dock (the dock, a widget, the command bar…). Out already: it
// comes in front, on that tab. One out: that one shows it (one at a time, unless you ask for another beside it:
// ⊞ in a panel, Ctrl+click in the dock). Beside, with two out: the one you used least recently goes back first.
#[tauri::command]
pub async fn panel_open(app: AppHandle, sec: String, tab: Option<String>, act: Option<String>, beside: Option<bool>) -> Result<(), String> {
    valid(&sec)?;
    for x in [&tab, &act].into_iter().flatten() {
        valid(x)?;
    }
    if !immersive(&app) {
        return Err("App mode".into());
    }
    let (s, room) = room(&app).ok_or("no screen")?;
    let st = app.state::<Widgets>();
    // which one, decided and marked at once: two asking together (a click and a key) get one panel
    enum Pick {
        Out(usize),
        Swap(usize),
        New(usize, bool),
    }
    let beside = beside.unwrap_or(false);
    let pick = {
        let mut p = st.panels.lock().unwrap();
        let t = p.next();
        let front = (0..SLOTS).filter(|i| p.slots[*i].shown).max_by_key(|i| p.slots[*i].front);
        if let Some(i) = p.slots.iter().position(|x| x.shown && x.sec == sec) {
            p.slots[i].front = t;
            Pick::Out(i)
        } else if let (false, Some(i)) = (beside, front) {
            // one at a time: the panel in front shows the other section, where it is
            let x = &mut p.slots[i];
            x.sec = sec.clone();
            x.front = t;
            Pick::Swap(i)
        } else {
            // beside it (asked for): a free place, or the one you used least recently goes back into the dock
            let (i, oldest) = match (0..SLOTS).find(|i| !p.slots[*i].shown) {
                Some(i) => (i, false),
                None => ((0..SLOTS).min_by_key(|i| p.slots[*i].front).unwrap_or(0), true),
            };
            // a new one beside it: none keeps all the room
            for x in p.slots.iter_mut() {
                x.big = false;
            }
            let x = &mut p.slots[i];
            x.sec = sec.clone();
            x.shown = true;
            x.order = t;
            x.front = t;
            Pick::New(i, oldest)
        }
    };
    let i = match pick {
        Pick::Out(i) => {
            if let Some(w) = app.get_webview_window(&label(i)) {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
                if tab.is_some() || act.is_some() {
                    let _ = app.emit_to(label(i).as_str(), "panel-go", Go { sec, tab, act, from: None });
                }
            }
            lit(&app);
            return Ok(());
        }
        Pick::Swap(i) => {
            let go = Go { sec, tab, act, from: None };
            let ready = {
                let mut p = st.panels.lock().unwrap();
                let x = &mut p.slots[i];
                if !x.ready {
                    x.pending = Some(go.clone());
                }
                x.ready
            };
            if ready {
                let _ = app.emit_to(label(i).as_str(), "panel-go", go);
            }
            if let Some(w) = app.get_webview_window(&label(i)) {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
            lit(&app);
            return Ok(());
        }
        Pick::New(i, oldest) => {
            // the one it replaces goes back into the dock first
            if oldest {
                let _ = app.emit_to(label(i).as_str(), "panel-leave", ());
                let _ = tauri::async_runtime::spawn_blocking(|| std::thread::sleep(Duration::from_millis(300))).await;
                if let Some(w) = app.get_webview_window(&label(i)) {
                    let _ = w.hide();
                }
            }
            i
        }
    };
    let win = match app.get_webview_window(&label(i)) {
        Some(w) => w,
        None => build(&app, i)?,
    };
    // the others glide to where they go now; this one is put in its place
    let plan = layout(&st.panels.lock().unwrap(), &room);
    for (j, r) in &plan {
        if *j == i {
            set_rect(&win, &s, r.l, r.t, r.w(), r.h());
        } else if let Some(w) = app.get_webview_window(&label(*j)) {
            glide(&w, &s, r).await;
            let _ = app.emit_to(label(*j).as_str(), "panel-big", false);
        }
    }
    let from = win.outer_position().ok().and_then(|p| icon_in(&app, &sec, p.x, p.y, s.scale));
    let go = Go { sec, tab, act, from };
    let ready = {
        let mut p = st.panels.lock().unwrap();
        let x = &mut p.slots[i];
        if !x.ready {
            x.pending = Some(go.clone());
        }
        x.ready
    };
    if ready {
        let _ = app.emit_to(label(i).as_str(), "panel-go", go);
    }
    let _ = win.show();
    let _ = win.set_focus();
    restack(&app);
    lit(&app);
    Ok(())
}

// A panel's page is up: what it was to show, if it was opened before (or is out already)
#[tauri::command]
pub fn panel_ready(app: AppHandle, window: tauri::WebviewWindow) -> Option<Go> {
    let i = slot_of(window.label())?;
    let st = app.state::<Widgets>();
    let mut p = st.panels.lock().unwrap();
    p.slots[i].ready = true;
    let x = &mut p.slots[i];
    // made again while out (a new version of the page): what it showed
    x.pending.take().or_else(|| x.shown.then(|| Go { sec: x.sec.clone(), ..Default::default() }))
}

// ✕: the page went back into its icon; the window goes
#[tauri::command]
pub async fn panel_close(app: AppHandle, window: tauri::WebviewWindow) -> Result<(), String> {
    let Some(i) = slot_of(window.label()) else { return Ok(()) };
    let _ = window.hide();
    let at = room(&app);
    let plan = {
        let st = app.state::<Widgets>();
        let mut p = st.panels.lock().unwrap();
        p.slots[i].shown = false;
        p.slots[i].big = false;
        at.map(|(s, r)| (s, layout(&p, &r)))
    };
    restack(&app);
    lit(&app);
    // the one left glides back to the middle
    if let Some((s, plan)) = plan {
        for (j, r) in &plan {
            if let Some(w) = app.get_webview_window(&label(*j)) {
                glide(&w, &s, r).await;
            }
        }
    }
    Ok(())
}

// ⤢: all the room, or back to its place
#[tauri::command]
pub async fn panel_big(app: AppHandle, window: tauri::WebviewWindow, on: bool) -> Result<(), String> {
    let i = slot_of(window.label()).ok_or("not a panel")?;
    let (s, room) = room(&app).ok_or("no screen")?;
    let plan = {
        let st = app.state::<Widgets>();
        let mut p = st.panels.lock().unwrap();
        for (j, x) in p.slots.iter_mut().enumerate() {
            x.big = on && j == i && x.shown;
        }
        layout(&p, &room)
    };
    if on {
        let _ = window.set_focus();
        restack(&app);
    }
    if let Some((_, r)) = plan.iter().find(|(j, _)| *j == i) {
        glide(&window, &s, r).await;
    }
    if !on {
        restack(&app);
    }
    let _ = app.emit_to(window.label(), "panel-big", on);
    Ok(())
}

// The page went to another section (a link in it): the dock lights that one
#[tauri::command]
pub fn panel_shows(app: AppHandle, window: tauri::WebviewWindow, sec: String) {
    let Some(i) = slot_of(window.label()) else { return };
    if valid(&sec).is_err() {
        return;
    }
    let st = app.state::<Widgets>();
    st.panels.lock().unwrap().slots[i].sec = sec;
    lit(&app);
}

// Where this panel's icon is, in its page: it goes back into it
#[tauri::command]
pub fn panel_point(app: AppHandle, window: tauri::WebviewWindow) -> Option<(f64, f64)> {
    let i = slot_of(window.label())?;
    let st = app.state::<Widgets>();
    let sec = st.panels.lock().unwrap().slots[i].sec.clone();
    let p = window.outer_position().ok()?;
    let scale = window.scale_factor().ok()?;
    icon_in(&app, &sec, p.x, p.y, scale)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_panel_is_two_thirds_in_the_middle_two_are_side_by_side() {
        // 1920 × 1040 with the dock at the bottom (its window 76 thick)
        let room = room_of(1920.0, 1040.0, "bottom", 76.0);
        assert_eq!((room.t, room.b), (GAP, 1040.0 - 68.0 - GAP));
        let one = cells(&room, 1);
        assert_eq!(one[0].w(), 1253.0);
        assert!(((one[0].l - room.l) - (room.r - one[0].r)).abs() <= 1.0);
        let two = cells(&room, 2);
        assert_eq!(two[1].l - two[0].r, GAP);
        assert_eq!((two[0].l, two[1].r), (room.l, room.r));
        // the dock at the top: the room starts under it
        assert_eq!(room_of(1920.0, 1040.0, "top", 76.0).t, 68.0 + GAP);
    }

    #[test]
    fn the_oldest_is_on_the_left_and_a_big_one_takes_the_room() {
        let room = room_of(1600.0, 900.0, "bottom", 76.0);
        let mut p = Panels::default();
        p.slots[0] = Slot { shown: true, order: 5, ..Default::default() };
        p.slots[1] = Slot { shown: true, order: 2, ..Default::default() };
        let plan = layout(&p, &room);
        assert_eq!(plan[0].0, 1);
        assert!(plan[0].1.l < plan[1].1.l);
        p.slots[0].big = true;
        let big = layout(&p, &room).into_iter().find(|(i, _)| *i == 0).unwrap().1;
        assert_eq!(big, around(&room));
    }
}
