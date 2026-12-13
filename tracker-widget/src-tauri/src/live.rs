// CORTEX THAT KEEPS UP WITH THE SITE (js/core/updates.js)
//
// The program carries a copy of Cortex inside (tracker-widget/dist, made by scripts/stage.mjs). When
// the site has a newer one, its files are downloaded next to your data and the window is served from
// there: same address, so the same data, and no installer to run again.
//
//   version.json   { "builtAt": seconds, "files": { "js/core/boot.js": "<sha256>", … } }, made by
//                  scripts/stage.mjs for the program and by the Pages workflow for the site
//   live/<builtAt>/   one complete version, every file checked against its sha256 before it is used
//   live/trying       the version being opened for the first times. If it does not say "I am up"
//                     (live_ok) twice in a row it is set aside, and the one in the program comes back.
//
// The newest complete version wins, so a program built on this computer stays in front of an older site.

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::borrow::Cow;
use std::collections::BTreeMap;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::{Arc, RwLock};
use tauri::utils::assets::{AssetKey, AssetsIter, CspHash};
use tauri::{Assets, Manager, Wry};

// CORTEX_SITE, set while building, points a trial program at another address
const SITE: &str = match option_env!("CORTEX_SITE") {
    Some(s) => s,
    None => "https://donatomartinelli.github.io/HabitTracker/",
};
const MAX_FILE: usize = 20 * 1024 * 1024;

#[derive(Serialize, Deserialize, Clone, Default)]
pub struct Version {
    #[serde(rename = "builtAt")]
    built_at: u64,
    files: BTreeMap<String, String>,
}

#[derive(Default)]
struct State {
    home: PathBuf,                // …\com.donat.tracker-widget\live
    inside: Version,              // the copy in the program
    open: Option<u64>,            // the downloaded version on screen, if any
    ready: Option<u64>,           // a newer one, complete, waiting for a reload
}

#[derive(Clone, Default)]
pub struct Live(Arc<RwLock<State>>);

// One of our relative paths: no drive, no "..", nothing hidden in it
fn safe(path: &str) -> bool {
    !path.is_empty() && !path.contains(['\\', ':']) && Path::new(path).components().all(|c| matches!(c, Component::Normal(_)))
}

fn sha(bytes: &[u8]) -> String {
    Sha256::digest(bytes).iter().map(|b| format!("{b:02x}")).collect()
}

fn read_version(dir: &Path) -> Option<Version> {
    serde_json::from_slice(&fs::read(dir.join("version.json")).ok()?).ok()
}

// Every file there and untouched
fn complete(dir: &Path, v: &Version) -> bool {
    v.files.contains_key("index.html") && v.files.iter().all(|(p, h)| safe(p) && fs::read(dir.join(p)).map(|b| sha(&b) == *h).unwrap_or(false))
}

// live/trying and live/refused: "<builtAt> <times>" and "<builtAt>"
fn note(home: &Path, name: &str) -> (u64, u32) {
    let s = fs::read_to_string(home.join(name)).unwrap_or_default();
    let mut n = s.split_whitespace();
    (n.next().and_then(|x| x.parse().ok()).unwrap_or(0), n.next().and_then(|x| x.parse().ok()).unwrap_or(0))
}

impl State {
    fn current(&self) -> u64 {
        self.open.unwrap_or(self.inside.built_at)
    }
    fn dir(&self, v: u64) -> PathBuf {
        self.home.join(v.to_string())
    }
    // Opens a downloaded version, unless it already failed to start twice
    fn try_open(&mut self, v: u64) -> bool {
        let (last, times) = note(&self.home, "trying");
        let times = if last == v { times } else { 0 };
        if times >= 2 {
            let _ = fs::write(self.home.join("refused"), v.to_string());
            let _ = fs::remove_file(self.home.join("trying"));
            let _ = fs::remove_dir_all(self.dir(v));
            return false;
        }
        let _ = fs::write(self.home.join("trying"), format!("{v} {}", times + 1));
        self.open = Some(v);
        self.ready = None;
        true
    }
}

pub struct LiveAssets {
    pub inside: Box<dyn Assets<Wry>>,
    pub live: Live,
}

impl Assets<Wry> for LiveAssets {
    // Runs before the window opens: the newest complete version; what is old or damaged is deleted
    fn setup(&self, app: &tauri::App<Wry>) {
        let mut s = self.live.0.write().unwrap();
        if let Some(raw) = self.inside.get(&AssetKey::from("version.json")) {
            s.inside = serde_json::from_slice(&raw).unwrap_or_default();
        }
        let Ok(data) = app.path().app_local_data_dir() else { return };
        s.home = data.join("live");
        let mut found: Vec<u64> = fs::read_dir(&s.home).into_iter().flatten().flatten().filter_map(|e| e.file_name().to_str()?.parse().ok()).collect();
        found.sort_unstable();
        while let Some(v) = found.pop() {
            let dir = s.dir(v);
            let good = v > s.inside.built_at && read_version(&dir).is_some_and(|x| x.built_at == v && complete(&dir, &x));
            // the ones before stay until this one has started (live_ok): if it never does, they are next
            if good && (s.open.is_some() || s.try_open(v)) {
                continue;
            }
            let _ = fs::remove_dir_all(&dir);
        }
    }

    fn get(&self, key: &AssetKey) -> Option<Cow<'_, [u8]>> {
        let path = key.as_ref().trim_start_matches('/');
        let dir = {
            let s = self.live.0.read().unwrap();
            s.open.map(|v| s.dir(v))
        };
        if let Some(dir) = dir {
            if safe(path) {
                if let Ok(bytes) = fs::read(dir.join(path)) {
                    return Some(Cow::Owned(bytes));
                }
            }
        }
        self.inside.get(key)
    }

    fn iter(&self) -> Box<AssetsIter<'_>> {
        self.inside.iter()
    }

    fn csp_hashes(&self, html_path: &AssetKey) -> Box<dyn Iterator<Item = CspHash<'_>> + '_> {
        self.inside.csp_hashes(html_path)
    }
}

// Holds the place while the program's own files change hands (lib.rs)
pub struct Nothing;
impl Assets<Wry> for Nothing {
    fn get(&self, _: &AssetKey) -> Option<Cow<'_, [u8]>> {
        None
    }
    fn iter(&self) -> Box<AssetsIter<'_>> {
        Box::new(std::iter::empty())
    }
    fn csp_hashes(&self, _: &AssetKey) -> Box<dyn Iterator<Item = CspHash<'_>> + '_> {
        Box::new(std::iter::empty())
    }
}

#[derive(Serialize)]
pub struct Info {
    program: String,
    #[serde(rename = "builtAt")]
    built_at: u64,
    #[serde(rename = "fromSite")]
    from_site: bool,
    ready: Option<u64>,
}

#[tauri::command]
pub fn live_info(app: tauri::AppHandle, live: tauri::State<Live>) -> Info {
    let s = live.0.read().unwrap();
    Info { program: app.package_info().version.to_string(), built_at: s.current(), from_site: s.open.is_some(), ready: s.ready }
}

// Looks at the site; downloads what changed. Answers with the version that is ready, if there is one.
#[tauri::command]
pub async fn live_check(live: tauri::State<'_, Live>) -> Result<Option<u64>, String> {
    static ONE: tauri::async_runtime::Mutex<()> = tauri::async_runtime::Mutex::const_new(());
    let _one = ONE.lock().await;
    let (home, current, ready, refused) = {
        let s = live.0.read().unwrap();
        (s.home.clone(), s.current(), s.ready, note(&s.home, "refused").0)
    };
    if home.as_os_str().is_empty() || current == 0 {
        return Err("no place for the files".into());
    }
    use tauri_plugin_http::reqwest;
    let client = reqwest::Client::builder().timeout(std::time::Duration::from_secs(60)).build().map_err(|e| e.to_string())?;
    let get = |url: String| {
        let client = client.clone();
        async move {
            let r = client.get(url).header("cache-control", "no-cache").send().await.map_err(|e| e.to_string())?;
            if !r.status().is_success() {
                return Err(format!("HTTP {}", r.status().as_u16()));
            }
            let b = r.bytes().await.map_err(|e| e.to_string())?;
            if b.len() > MAX_FILE { Err("too big".to_string()) } else { Ok(b) }
        }
    };
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let next: Version = serde_json::from_slice(&get(format!("{SITE}version.json?t={now}")).await?).map_err(|e| e.to_string())?;
    let v = next.built_at;
    if v <= ready.unwrap_or(current) || v == refused {
        return Ok(ready);
    }
    if !next.files.contains_key("index.html") || !next.files.keys().all(|p| safe(p)) {
        return Err("that version is not complete".into());
    }

    // Made in a folder of its own, and given its name only when everything in it is right
    let making = home.join("making");
    let _ = fs::remove_dir_all(&making);
    let here = home.join(current.to_string());
    for (path, want) in &next.files {
        let to = making.join(path);
        if let Some(up) = to.parent() {
            fs::create_dir_all(up).map_err(|e| e.to_string())?;
        }
        let have = fs::read(here.join(path)).ok().filter(|b| sha(b) == *want);
        let bytes = match have {
            Some(b) => b,
            None => {
                let b = get(format!("{SITE}{path}?v={}", want.get(..12).unwrap_or("0"))).await.map_err(|e| format!("{path}: {e}"))?;
                // half published, or cached on the way: next time
                if sha(&b) != *want {
                    return Err(format!("{path}: not the file that was announced"));
                }
                b.to_vec()
            }
        };
        fs::write(&to, bytes).map_err(|e| e.to_string())?;
    }
    fs::write(making.join("version.json"), serde_json::to_vec(&next).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
    let dir = home.join(v.to_string());
    let _ = fs::remove_dir_all(&dir);
    fs::rename(&making, &dir).map_err(|e| e.to_string())?;
    let mut s = live.0.write().unwrap();
    s.ready = Some(v);
    Ok(s.ready)
}

// Puts the version that is ready on screen; the page reloads itself right after
#[tauri::command]
pub fn live_open(live: tauri::State<Live>) -> bool {
    let mut s = live.0.write().unwrap();
    match s.ready {
        Some(v) => s.try_open(v),
        None => false,
    }
}

// Cortex is up: this version works
#[tauri::command]
pub fn live_ok(live: tauri::State<Live>) {
    let s = live.0.read().unwrap();
    let _ = fs::remove_file(s.home.join("trying"));
    for e in fs::read_dir(&s.home).into_iter().flatten().flatten() {
        if e.file_name().to_str().and_then(|n| n.parse::<u64>().ok()).is_some_and(|v| v < s.current()) {
            let _ = fs::remove_dir_all(e.path());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_paths_of_ours() {
        for p in ["index.html", "js/core/boot.js"] {
            assert!(safe(p), "{p}");
        }
        for p in ["", "../x", "js/../../x", "/etc/x", "C:/x", "C:x", "js\\x", "a:b"] {
            assert!(!safe(p), "{p}");
        }
    }

    #[test]
    fn a_version_is_complete_only_with_every_file_untouched() {
        let d = std::env::temp_dir().join(format!("cortex-live-{}", std::process::id()));
        fs::create_dir_all(d.join("js")).unwrap();
        fs::write(d.join("index.html"), "hi").unwrap();
        fs::write(d.join("js/a.js"), "1").unwrap();
        let mut v = Version { built_at: 5, files: BTreeMap::from([("index.html".into(), sha(b"hi")), ("js/a.js".into(), sha(b"1"))]) };
        assert!(complete(&d, &v));
        fs::write(d.join("js/a.js"), "2").unwrap();
        assert!(!complete(&d, &v));
        v.files.remove("js/a.js");
        assert!(complete(&d, &v));
        v.files.remove("index.html");
        assert!(!complete(&d, &v));
        fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn a_version_that_never_starts_is_set_aside() {
        let home = std::env::temp_dir().join(format!("cortex-try-{}", std::process::id()));
        fs::create_dir_all(home.join("9")).unwrap();
        let mut s = State { home: home.clone(), ..Default::default() };
        assert!(s.try_open(9));
        assert!(s.try_open(9));
        assert!(!s.try_open(9));
        assert!(!home.join("9").exists());
        assert_eq!(note(&home, "refused").0, 9);
        fs::remove_dir_all(&home).unwrap();
    }
}
