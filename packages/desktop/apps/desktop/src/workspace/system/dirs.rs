//! Unified SkyCode filesystem paths (`~/.skycode` on all operating systems).
//! `RUNE_DIRS_ROOT=<root>` overrides the root for isolated debug/test runs.

use std::borrow::Cow;
use std::path::PathBuf;
#[cfg(not(target_arch = "wasm32"))]
use std::sync::OnceLock;

use crate::App;

#[cfg(not(target_arch = "wasm32"))]
fn skycode_root() -> Option<&'static PathBuf> {
    static ROOT: OnceLock<Option<PathBuf>> = OnceLock::new();
    ROOT.get_or_init(|| {
        if let Some(override_root) = std::env::var_os("RUNE_DIRS_ROOT").filter(|v| !v.is_empty()) {
            return Some(PathBuf::from(override_root).join(".skycode"));
        }
        if let Some(override_home) = std::env::var_os("SKYCODE_TEST_HOME").filter(|v| !v.is_empty()) {
            return Some(PathBuf::from(override_home).join(".skycode"));
        }
        let home = std::env::var_os("HOME")
            .or_else(|| std::env::var_os("USERPROFILE"))
            .filter(|v| !v.is_empty())?;
        Some(PathBuf::from(home).join(".skycode"))
    })
    .as_ref()
}

#[cfg(not(target_arch = "wasm32"))]
fn sub(name: &str) -> Option<PathBuf> {
    Some(skycode_root()?.join(name))
}

#[cfg(not(target_arch = "wasm32"))]
pub fn rooted() -> bool {
    std::env::var_os("RUNE_DIRS_ROOT").is_some_and(|v| !v.is_empty())
}
#[cfg(target_arch = "wasm32")]
#[inline]
pub fn rooted() -> bool { false }

#[cfg(not(target_arch = "wasm32"))]
pub(crate) fn app() -> Option<rune::dirs::AppDirs> {
    rune::dirs::AppDirs::new("skycode")
}

/// Application SQLite database (`skycode.sqlite` / `opencode.sqlite`) and session state.
#[cfg(not(target_arch = "wasm32"))]
pub fn data() -> Option<PathBuf> { sub("data") }
#[cfg(target_arch = "wasm32")]
#[inline]
pub fn data() -> Option<PathBuf> { None }

/// User configuration directory (`~/.skycode/config`).
#[cfg(not(target_arch = "wasm32"))]
pub fn config() -> Option<PathBuf> {
    std::env::var_os("SKYCODE_CONFIG_DIR")
        .filter(|value| !value.is_empty())
        .map(PathBuf::from)
        .or_else(|| sub("config"))
}

/// Rebuildable cache directory (`~/.skycode/cache`).
#[cfg(not(target_arch = "wasm32"))]
pub fn cache() -> Option<PathBuf> { sub("cache") }

/// Log directory (`~/.skycode/data/log`).
#[cfg(not(target_arch = "wasm32"))]
pub fn logs() -> Option<PathBuf> { Some(skycode_root()?.join("data").join("log")) }

/// Motion log (`motion.jsonl`).
#[cfg(not(target_arch = "wasm32"))]
pub fn motion_log() -> Option<PathBuf> { Some(logs()?.join("motion.jsonl")) }

/// Update downloads and records (`~/.skycode/cache/updates`).
#[cfg(not(target_arch = "wasm32"))]
pub fn updates() -> Option<PathBuf> { Some(skycode_root()?.join("cache").join("updates")) }
#[cfg(target_arch = "wasm32")]
#[inline]
pub fn updates() -> Option<PathBuf> { None }

/// Legacy official Electron userData migration disabled in SkyCode.
#[cfg(not(target_arch = "wasm32"))]
pub fn official() -> Vec<PathBuf> { Vec::new() }
#[cfg(target_arch = "wasm32")]
#[inline]
pub fn official() -> Vec<PathBuf> { Vec::new() }

/// Browser engine versions and profiles (`~/.skycode/engine`).
#[cfg(not(target_arch = "wasm32"))]
pub fn engine() -> Option<rune::dirs::AppDirs> {
    rune::dirs::AppDirs::new("skycode-engine")
}

/// Hex dictation removed in SkyCode.
#[cfg(not(target_arch = "wasm32"))]
pub fn hex_support() -> Option<PathBuf> { None }

/// User Downloads folder for exports.
#[cfg(not(target_arch = "wasm32"))]
pub fn downloads() -> Option<PathBuf> {
    if rooted() {
        return sub("downloads");
    }
    let home = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .filter(|v| !v.is_empty())?;
    Some(PathBuf::from(home).join("Downloads"))
}
#[cfg(target_arch = "wasm32")]
#[inline]
pub fn downloads() -> Option<PathBuf> { None }

/// User home directory as text.
#[cfg(not(target_arch = "wasm32"))]
pub fn home() -> String {
    std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .map(|h| PathBuf::from(h).to_string_lossy().into_owned())
        .unwrap_or_default()
}
#[cfg(target_arch = "wasm32")]
#[inline]
pub fn home() -> String { String::new() }

impl App {
    pub(crate) fn tilde(&self, server: &opencode_kit::servers::ServerKey, dir: &str) -> String {
        self.home_folder_on(server)
            .map_or_else(|| dir.to_owned(), |home| opencode_kit::path::tilde(dir, &home))
    }

    pub(crate) fn home_folder(&self) -> Option<Cow<'_, str>> {
        self.settings
            .home_folder()
            .then(|| self.home_folder_on(crate::servers::runtime::active(self)))
            .flatten()
    }

    fn home_folder_on(&self, server: &opencode_kit::servers::ServerKey) -> Option<Cow<'_, str>> {
        if crate::servers::runtime::is_local_sidecar(server) {
            return (!self.home.is_empty()).then(|| Cow::Borrowed(self.home.as_str()));
        }
        crate::servers::health::home(server).map(Cow::Owned)
    }
}
