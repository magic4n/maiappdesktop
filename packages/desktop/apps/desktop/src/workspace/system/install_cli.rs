//! SkyCode does not ship a public CLI — "Install CLI" menu action is disabled.

use opencode_kernel::Slot;

use crate::App;

#[derive(Default)]
pub(crate) struct InstallCli;

pub(crate) static INSTALL_CLI: Slot<InstallCli> = Slot::new();

pub(crate) fn poll(_: &mut App) -> bool {
    false
}

#[cfg(not(target_arch = "wasm32"))]
impl App {
    pub(crate) fn install_cli(&mut self) {}
}
