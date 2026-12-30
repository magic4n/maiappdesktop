use rune::{El, Tx, col, el, text};

use super::{UI, UI_MED};
use crate::{App, palette::Pal};
use opencode_i18n::t;

/// Keep restored sessions and new chats out of the window until morowAI is connected.
pub(super) fn required(s: &App) -> bool {
    !s.integrations(None).is_some_and(|integrations| {
        integrations.iter().any(|integration| {
            integration.id == "morowai" && integration.connections.iter().any(|connection| connection.credential)
        })
    })
}

pub(super) fn view(p: &Pal) -> El {
    col().key("skycode-login").w_full().h_full().center()
        .child(
            col().w_full().max_w(420.0).gap(20.0).px(28.0).pt(28.0).pb(28.0).radius(0.0).fill(p.layer1)
                .child(
                    el().size(48.0, 48.0).radius(0.0).fill(p.layer2).center()
                        .child(text("S").font(UI_MED).color(p.text)),
                )
                .child(text("SkyCode").font(UI_MED.lh(28.0)).color(p.text))
                .child(text(t!("skycode.login.description")).font(UI.lh(20.0)).color(p.muted).wrap())
                .child(
                    crate::widgets::button(t!("skycode.login.action"), rune_kit::ButtonVariant::Contrast)
                        .on_press(|s: &mut App, tx: &mut Tx| s.open_connect(Some("morowai"), false, tx))
                        .build(&crate::palette::kit(p))
                        .radius(0.0)
                        .key("skycode-login-connect"),
                )
                .child(
                    crate::widgets::button(t!("skycode.login.retry"), rune_kit::ButtonVariant::GhostMuted)
                        .on_press(|s: &mut App, _tx: &mut Tx| s.sync_catalogs(None))
                        .build(&crate::palette::kit(p))
                        .radius(0.0)
                        .key("skycode-login-retry"),
                ),
        )
}
