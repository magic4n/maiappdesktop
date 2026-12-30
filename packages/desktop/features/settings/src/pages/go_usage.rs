//! morowAI quota and catalog refresh in Settings › Providers.

use std::collections::HashMap;

use opencode_i18n::t;
use opencode_kit::servers::ServerKey;
use opencode_ui::palette::{Pal, kit};
use opencode_ui::popover::{self, MENU};
use opencode_ui::widgets::{BODY, button};
use rune::{Align, El, EscapeBand, Key, KeyEvent, Side, Tx, col, row, text};
use rune_kit::ButtonVariant;

use crate::host::SettingsHost;
use crate::jobs::{SettingsJob, SettingsRequest};

pub const OVERLAY_ID: &str = "dialog.settings.go_usage";
const TRIGGER_KEY: &str = "settings-morow-usage";

#[derive(Clone, Copy, Debug)]
pub struct Window {
    used: u64,
    limit: u64,
    resets_at: i64,
}

pub type Quota = [Window; 2];

#[derive(Clone, Debug)]
pub struct CatalogModel {
    id: String,
    name: String,
    required_tier: Option<String>,
}

pub fn parse_models(bytes: &[u8]) -> Result<Vec<CatalogModel>, String> {
    let response: serde_json::Value = serde_json::from_slice(bytes).map_err(|error| error.to_string())?;
    Ok(response.get("models").and_then(serde_json::Value::as_array).into_iter().flatten().filter_map(|model| {
        let locked = model.get("locked")?.as_bool()?;
        Some(CatalogModel {
            id: model.get("id")?.as_str()?.to_owned(),
            name: model.get("display_name")?.as_str()?.to_owned(),
            required_tier: locked.then(|| model.get("min_tier_label")?.as_str().map(str::to_owned)).flatten(),
        })
    }).collect())
}

pub fn parse_quota(bytes: &[u8]) -> Result<Option<Quota>, String> {
    let account: serde_json::Value = serde_json::from_slice(bytes).map_err(|error| error.to_string())?;
    let window = |name| -> Option<Window> {
        let data = account.get("quota")?.get(name)?;
        Some(Window {
            used: data.get("used")?.as_u64()?,
            limit: data.get("limit")?.as_u64()?,
            resets_at: data.get("reset_at")?.as_i64()?.saturating_mul(1000),
        })
    };
    Ok(window("five_hour").zip(window("week")).map(|(rolling, weekly)| [rolling, weekly]))
}

#[derive(Default)]
enum Overlay {
    #[default]
    Closed,
    Open,
}

#[derive(Default)]
pub struct State {
    by_server: HashMap<ServerKey, Quota>,
    models: HashMap<ServerKey, Vec<CatalogModel>>,
    generation: HashMap<ServerKey, u64>,
    overlay: Overlay,
}

pub fn load(host: &mut dyn SettingsHost) {
    let key = host.settings_pages().server.key.clone();
    load_for(host, key, false);
}

fn load_for(host: &mut dyn SettingsHost, key: ServerKey, refresh_models: bool) {
    let generation = host.settings_pages_mut().go_usage.generation.entry(key.clone()).or_default();
    *generation = generation.wrapping_add(1);
    let generation = *generation;
    host.spawn_job(SettingsJob::ForServer {
        server: key.clone(),
        request: SettingsRequest::LoadGoUsage { key, generation, refresh_models },
    });
}

pub fn invalidate(host: &mut dyn SettingsHost, server: &ServerKey) {
    let current = host.settings_pages().server.key == *server;
    let viewing = current && host.settings_open() && host.settings_pages().page == super::Page::Providers;
    let state = &mut host.settings_pages_mut().go_usage;
    state.by_server.remove(server);
    state.models.remove(server);
    if let Some(generation) = state.generation.get_mut(server) {
        *generation = generation.wrapping_add(1);
    }
    if current {
        close(host);
    }
    if viewing {
        load_for(host, server.clone(), false);
    }
}

pub(crate) fn apply_loaded(
    host: &mut dyn SettingsHost,
    key: ServerKey,
    generation: u64,
    quota: Option<Quota>,
    models: Option<Vec<CatalogModel>>,
) {
    let state = &mut host.settings_pages_mut().go_usage;
    if state.generation.get(&key) != Some(&generation) {
        return;
    }
    if let Some(models) = models {
        state.models.insert(key.clone(), models);
    }
    if let Some(quota) = quota {
        state.by_server.insert(key, quota);
        return;
    }
    state.by_server.remove(&key);
}

pub fn close(host: &mut dyn SettingsHost) {
    let overlay = &mut host.settings_pages_mut().go_usage.overlay;
    if matches!(std::mem::take(overlay), Overlay::Open) {
        host.on_overlay_closed(OVERLAY_ID);
    }
}

pub fn key(host: &mut dyn SettingsHost, ev: &KeyEvent, tx: &mut Tx) -> bool {
    if !matches!(host.settings_pages().go_usage.overlay, Overlay::Open) || ev.key != Key::Escape {
        return false;
    }
    tx.instant();
    close(host);
    tx.focus(TRIGGER_KEY, true);
    true
}

pub fn trigger<H: SettingsHost + 'static>(s: &H, p: &Pal) -> Option<El> {
    let state = &s.settings_pages().go_usage;
    let trigger = button(t!("rune.morow.quota"), ButtonVariant::GhostMuted)
        .on_press(|s: &mut H, tx: &mut Tx| {
            tx.instant();
            if matches!(s.settings_pages().go_usage.overlay, Overlay::Open) {
                close(s);
                return;
            }
            s.settings_pages_mut().go_usage.overlay = Overlay::Open;
            s.on_overlay_opened(OVERLAY_ID, Some(TRIGGER_KEY.to_owned()));
            load(s);
        })
        .build(&kit(p))
        .key(TRIGGER_KEY);
    if matches!(state.overlay, Overlay::Closed) {
        return Some(trigger);
    }
    let key = &s.settings_pages().server.key;
    let body = if let Some(windows) = state.by_server.get(key) {
        let labels = [t!("usage.go.window.rolling"), t!("usage.go.window.weekly")];
        col().gap(8.0).children(labels.into_iter().zip(windows).map(|(label, window)| {
            let time = opencode_ui::go_meter::format_duration(window.resets_at, s.now_minute_ms());
            let resets = t!("usage.go.resetsIn", duration = time);
            col().gap(2.0)
                .child(row().gap(14.0)
                    .child(text(label).font(BODY).color(p.text).grow(1.0))
                    .child(text(format!("{} / {}", window.used, window.limit)).font(BODY).color(p.text)))
                .child(text(resets).font(BODY).color(p.muted))
        }))
    } else {
        col().child(text(t!("rune.morow.quotaUnavailable")).font(BODY).color(p.muted))
    };
    let refresh = button(t!("rune.morow.refresh"), ButtonVariant::Neutral)
        .on_press(|s: &mut H, _: &mut Tx| {
            let key = s.settings_pages().server.key.clone();
            load_for(s, key, true);
        })
        .build(&kit(p));
    let models = state.models.get(key).filter(|models| !models.is_empty()).map(|models| {
        col().gap(4.0)
            .child(text(t!("settings.models.title")).font(BODY).color(p.muted))
            .children(models.iter().map(|model| {
                row().key(model.id.clone()).gap(14.0)
                    .child(text(model.name.clone()).font(BODY).color(p.text).grow(1.0))
                    .children(model.required_tier.as_ref().map(|tier|
                        text(format!("{tier}+")).font(BODY).color(p.muted)
                    ))
            }))
    });
    let surface = popover::surface::<H>(p, MENU, "morow-quota-popover", t!("rune.morow.quota"))
        .min_w(230.0)
        .child(col().px(12.0).py(12.0).gap(12.0).child(body).children(models).child(refresh))
        .on_press(|_: &mut H| {})
        .escape_band(EscapeBand::POPOVER)
        .on_escape(|s: &mut H, tx: &mut Tx| {
            tx.instant();
            close(s);
            tx.focus(TRIGGER_KEY, true);
        })
        .anchored_fit(TRIGGER_KEY, Side::Bottom, Align::End, 6.0);
    let scrim = crate::dismiss_scrim::<H>("morow-quota-scrim", |s: &mut H, tx: &mut Tx| {
        tx.instant();
        close(s);
    });
    Some(trigger.portal(opencode_ui::portal::POPOVERS, scrim).portal(opencode_ui::portal::POPOVERS, surface))
}
