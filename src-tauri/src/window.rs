use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;

use tauri::{
    AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, PhysicalSize, WebviewWindow,
};

use crate::app_state::{PlacementMode, ShellState, SizeTier};
use crate::geometry::{self, MonitorInfo, Rect};

pub const WINDOW_LABEL: &str = "companion";
pub const WORKBENCH_LABEL: &str = "workbench";
pub const BUBBLE_LABEL: &str = "bubble";
const MIN_VISIBLE_LOGICAL: f64 = 48.0;
const INITIAL_INSET_LOGICAL: f64 = 24.0;
const DEFAULT_LOGICAL_SIZE: f64 = 144.0;
const BUBBLE_LOGICAL_SIZE: (f64, f64) = (360.0, 480.0);
const BUBBLE_GAP_LOGICAL: f64 = 8.0;
const BUBBLE_MARGIN_LOGICAL: f64 = 16.0;
const BUBBLE_MAX_WORK_RATIO: f64 = 0.7;

static MOVE_SEQUENCE: AtomicU64 = AtomicU64::new(0);

pub fn note_move() {
    MOVE_SEQUENCE.fetch_add(1, Ordering::Relaxed);
}

pub fn move_sequence() -> u64 {
    MOVE_SEQUENCE.load(Ordering::Relaxed)
}

pub fn setup(window: &WebviewWindow) -> tauri::Result<()> {
    let scale = window.scale_factor()?;
    let mut size = window.outer_size()?;
    if size.width == 0 || size.height == 0 {
        let fallback = (DEFAULT_LOGICAL_SIZE * scale).round() as u32;
        size = PhysicalSize::new(fallback, fallback);
    }

    if let Some(primary) = window.primary_monitor()? {
        let position = geometry::initial_position(
            (size.width, size.height),
            monitor_work(&primary),
            PlacementMode::Free,
            (INITIAL_INSET_LOGICAL * scale).round() as i32,
        );
        window.set_position(PhysicalPosition::new(position.x, position.y))?;
    }

    // focus: false 在创建期生效，但随后的 show() 会激活窗口；
    // 先用不可聚焦样式显示，再恢复可聚焦，避免启动抢焦点。
    window.set_focusable(false)?;
    window.show()?;
    window.set_focusable(true)
}

pub fn ensure_visible(window: &WebviewWindow) -> tauri::Result<()> {
    let monitors = monitor_infos(window)?;
    if monitors.is_empty() {
        return Ok(());
    }
    let current = current_rect(window)?;
    let clamped = geometry::clamp_free(current, &monitors, MIN_VISIBLE_LOGICAL);
    move_to(window, clamped)
}

pub fn enforce_placement(window: &WebviewWindow) -> tauri::Result<()> {
    let mode = shell_state(window)
        .map(|state| state.placement_mode)
        .unwrap_or(PlacementMode::Free);

    if mode == PlacementMode::Dock {
        let monitors = monitor_infos(window)?;
        if monitors.is_empty() {
            return Ok(());
        }
        let current = current_rect(window)?;
        let index = geometry::choose_monitor(current, &monitors).unwrap_or(0);
        let docked = geometry::dock_to_work_area(current, monitors[index].work);
        move_to(window, docked)
    } else {
        ensure_visible(window)
    }
}

pub fn reapply_after_scale(window: &WebviewWindow) -> tauri::Result<()> {
    let tier = shell_state(window)
        .map(|state| state.size_tier)
        .unwrap_or(SizeTier::Medium);
    let logical = tier.logical_size();
    window.set_size(LogicalSize::new(logical, logical))?;
    enforce_placement(window)
}

pub fn show(window: &WebviewWindow) -> tauri::Result<()> {
    window.show()?;
    let _ = window.unminimize();
    window.set_focus()?;
    with_state(window, |state| state.visible = true);
    Ok(())
}

pub fn hide(window: &WebviewWindow) -> tauri::Result<()> {
    window.hide()?;
    with_state(window, |state| state.visible = false);
    Ok(())
}

pub fn toggle_visibility(window: &WebviewWindow) -> tauri::Result<()> {
    if window.is_visible()? {
        hide(window)
    } else {
        show(window)
    }
}

pub fn open_bubble(app: &AppHandle, companion: &WebviewWindow) -> tauri::Result<()> {
    let bubble = app
        .get_webview_window(BUBBLE_LABEL)
        .ok_or(tauri::Error::WindowNotFound)?;
    if bubble.is_visible()? {
        bubble.hide()?;
        return Ok(());
    }

    let scale = companion.scale_factor()?;
    let anchor = current_rect(companion)?;
    let monitors = monitor_infos(companion)?;
    let work = if monitors.is_empty() {
        Rect::new(anchor.x, anchor.y, anchor.width, anchor.height)
    } else {
        let index = geometry::choose_monitor(anchor, &monitors).unwrap_or(0);
        monitors[index].work
    };

    let requested = (
        (BUBBLE_LOGICAL_SIZE.0 * scale).round().max(1.0) as u32,
        (BUBBLE_LOGICAL_SIZE.1 * scale).round().max(1.0) as u32,
    );
    bubble.set_size(PhysicalSize::new(requested.0, requested.1))?;
    let placed = geometry::place_bubble(
        anchor,
        requested,
        work,
        (BUBBLE_GAP_LOGICAL * scale).round() as i32,
        (BUBBLE_MARGIN_LOGICAL * scale).round() as i32,
        BUBBLE_MAX_WORK_RATIO,
    );
    bubble.set_size(PhysicalSize::new(placed.width, placed.height))?;
    bubble.set_position(PhysicalPosition::new(placed.x, placed.y))?;
    bubble.show()?;
    bubble.set_focus()?;
    Ok(())
}

pub fn hide_bubble(app: &AppHandle) -> tauri::Result<()> {
    if let Some(bubble) = app.get_webview_window(BUBBLE_LABEL) {
        bubble.hide()?;
    }
    Ok(())
}

pub fn set_size_tier(window: &WebviewWindow, tier: SizeTier) -> tauri::Result<()> {
    let scale = window.scale_factor()?;
    let current = current_rect(window)?;
    let mode = shell_state(window)
        .map(|state| state.placement_mode)
        .unwrap_or(PlacementMode::Free);
    let physical = geometry::tier_physical_size(tier, scale);
    let anchored = geometry::apply_size_anchor(current, physical, physical, mode);

    window.set_size(PhysicalSize::new(physical, physical))?;

    let monitors = monitor_infos(window)?;
    let target = if monitors.is_empty() {
        anchored
    } else {
        match mode {
            PlacementMode::Dock => {
                let index = geometry::choose_monitor(anchored, &monitors).unwrap_or(0);
                geometry::dock_to_work_area(anchored, monitors[index].work)
            }
            PlacementMode::Free => {
                geometry::clamp_free(anchored, &monitors, MIN_VISIBLE_LOGICAL)
            }
        }
    };

    move_to(window, target)?;
    with_state(window, |state| state.size_tier = tier);
    Ok(())
}

pub fn set_always_on_top(window: &WebviewWindow, enabled: bool) -> tauri::Result<()> {
    window.set_always_on_top(enabled)?;
    with_state(window, |state| state.always_on_top = enabled);
    Ok(())
}

pub fn set_placement_mode(window: &WebviewWindow, mode: PlacementMode) -> tauri::Result<()> {
    with_state(window, |state| state.placement_mode = mode);
    enforce_placement(window)
}

fn with_state(window: &WebviewWindow, update: impl FnOnce(&mut ShellState)) {
    if let Some(state) = window
        .app_handle()
        .try_state::<Mutex<ShellState>>()
    {
        if let Ok(mut guard) = state.lock() {
            update(&mut guard);
            let snapshot = *guard;
            let _ = window.emit("shell-state-v1", snapshot);
        }
    }
}

fn shell_state(window: &WebviewWindow) -> Option<ShellState> {
    window
        .app_handle()
        .try_state::<Mutex<ShellState>>()
        .and_then(|state| state.lock().ok().map(|guard| *guard))
}

pub(crate) fn current_rect(window: &WebviewWindow) -> tauri::Result<Rect> {
    let position = window.outer_position()?;
    let size = window.outer_size()?;
    Ok(Rect::new(
        position.x,
        position.y,
        size.width,
        size.height,
    ))
}

fn move_to(window: &WebviewWindow, target: Rect) -> tauri::Result<()> {
    let current = current_rect(window)?;
    if current.x != target.x || current.y != target.y {
        window.set_position(PhysicalPosition::new(target.x, target.y))?;
    }
    Ok(())
}

fn monitor_work(monitor: &tauri::Monitor) -> Rect {
    let work = monitor.work_area();
    Rect::new(
        work.position.x,
        work.position.y,
        work.size.width,
        work.size.height,
    )
}

pub(crate) fn monitor_infos(window: &WebviewWindow) -> tauri::Result<Vec<MonitorInfo>> {
    let monitors = window.available_monitors()?;
    let primary = window.primary_monitor()?;
    Ok(monitors
        .iter()
        .map(|monitor| MonitorInfo {
            work: monitor_work(monitor),
            scale_factor: monitor.scale_factor(),
            primary: primary
                .as_ref()
                .map(|value| value.position() == monitor.position() && value.size() == monitor.size())
                .unwrap_or(false),
        })
        .collect())
}
