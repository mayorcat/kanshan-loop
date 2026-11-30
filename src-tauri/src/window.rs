use std::sync::Mutex;

use tauri::{LogicalSize, Manager, PhysicalPosition, PhysicalSize, WebviewWindow};

use crate::app_state::{PlacementMode, ShellState, SizeTier};
use crate::geometry::{self, MonitorInfo, Rect};

pub const WINDOW_LABEL: &str = "companion";
const MIN_VISIBLE_LOGICAL: f64 = 48.0;
const INITIAL_INSET_LOGICAL: f64 = 24.0;
const DEFAULT_LOGICAL_SIZE: f64 = 144.0;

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

    window.show()
}

pub fn ensure_visible(window: &WebviewWindow) -> tauri::Result<()> {
    let monitors = monitor_infos(window)?;
    if monitors.is_empty() {
        return Ok(());
    }
    let scale = window.scale_factor()?;
    let current = current_rect(window)?;
    let clamped = geometry::clamp_free(
        current,
        &monitors,
        geometry::min_visible_physical(MIN_VISIBLE_LOGICAL, scale),
    );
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
            PlacementMode::Free => geometry::clamp_free(
                anchored,
                &monitors,
                geometry::min_visible_physical(MIN_VISIBLE_LOGICAL, scale),
            ),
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
        }
    }
}

fn shell_state(window: &WebviewWindow) -> Option<ShellState> {
    window
        .app_handle()
        .try_state::<Mutex<ShellState>>()
        .and_then(|state| state.lock().ok().map(|guard| *guard))
}

fn current_rect(window: &WebviewWindow) -> tauri::Result<Rect> {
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

fn monitor_infos(window: &WebviewWindow) -> tauri::Result<Vec<MonitorInfo>> {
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
