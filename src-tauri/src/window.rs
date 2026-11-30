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
