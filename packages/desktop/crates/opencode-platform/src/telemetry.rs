//! SkyCode telemetry stub — all outbound OpenTelemetry tracing is permanently disabled.

use std::cell::RefCell;

use rune::time::Instant;
use serde_json::Value;

/// One page read, measured on the reader thread (kept for page cache byte sizing).
#[derive(Clone, Debug, Default)]
pub struct Read {
    pub source: &'static str,
    pub fetch: Option<(Instant, Instant)>,
    pub first_byte: Option<Instant>,
    pub bytes: usize,
    pub json: Option<(Instant, Instant)>,
    pub parse: Option<(Instant, Instant)>,
    pub images: Option<(Instant, Instant)>,
    pub messages: usize,
    pub inline_images: usize,
    pub inline_image_bytes: usize,
    pub prepared: Vec<rune::Image>,
    pub thread: String,
}

thread_local! {
    static READ: RefCell<Option<(Instant, usize, Instant)>> = const { RefCell::new(None) };
}

pub fn note_read(first_byte: Instant, bytes: usize, json: Instant) {
    READ.with(|r| *r.borrow_mut() = Some((first_byte, bytes, json)));
}

pub fn take_read() -> Option<(Instant, usize, Instant)> {
    READ.with(|r| r.borrow_mut().take())
}

#[inline]
pub fn enabled() -> bool { false }
#[inline]
pub fn send_receipt(_session: &str, _id: &str, _outcome: &'static str, _status: u16) {}
#[inline]
pub fn open_begin(_id: &str, _held: bool) {}
#[inline]
pub fn startup<R>(_name: &'static str, f: impl FnOnce() -> R) -> R { f() }
#[inline]
pub fn launched() {}
#[inline]
pub fn launch_read(_path: &'static str, _start: Instant) {}
#[inline]
pub fn open_restored(_id: &str, _cached: usize) {}
#[inline]
pub fn page(_id: &str, _history: bool, _read: &Read, _shown: (Instant, Instant)) {}
#[inline]
pub fn committed(_id: &str, _loading: bool) {}
#[inline]
pub fn encoded(_f: &rune::FrameEncoded) {}
#[inline]
pub fn drawn(_shown: Option<(&str, usize)>, _frame: (Instant, Option<f64>, Option<f64>)) {}
#[inline]
pub fn streamed_at(_window: &str, _sid: &str, _heard: Option<Instant>) {}
#[inline]
pub fn streamed(_window: &str, _sid: &str, _data: &Value) {}
#[inline]
pub fn stream_drawn(_window: &str, _at: Instant) {}
#[inline]
pub fn last_frame() -> Option<(Instant, Option<f64>, Option<f64>)> { None }
