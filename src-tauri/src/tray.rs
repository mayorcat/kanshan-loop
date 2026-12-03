use std::sync::Mutex;

use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, Wry};

use crate::app_state::{PlacementMode, ShellState, SizeTier};
use crate::window;

const TRAY_ID: &str = "companion-tray";

pub fn create(app: &AppHandle<Wry>) -> tauri::Result<()> {
    let state = current_state(app);
    let menu = build_menu(app, state)?;
    let mut builder = TrayIconBuilder::with_id(TRAY_ID)
        .tooltip("看山·共进")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| handle_menu(app, event.id().as_ref()))
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                if let Some(companion) = tray
                    .app_handle()
                    .get_webview_window(window::WINDOW_LABEL)
                {
                    let _ = window::toggle_visibility(&companion);
                    let _ = refresh(tray.app_handle());
                }
            }
        });

    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }

    builder.build(app)?;
    Ok(())
}

pub fn refresh(app: &AppHandle<Wry>) {
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        if let Ok(menu) = build_menu(app, current_state(app)) {
            let _ = tray.set_menu(Some(menu));
        }
    }
}

fn build_menu(app: &AppHandle<Wry>, state: ShellState) -> tauri::Result<Menu<Wry>> {
    let show = CheckMenuItem::with_id(
        app,
        "tray.show",
        if state.visible { "隐藏看山" } else { "显示看山" },
        true,
        state.visible,
        None::<&str>,
    )?;
    let workbench = MenuItem::with_id(app, "tray.workbench", "打开工作台", true, None::<&str>)?;
    let always_on_top = CheckMenuItem::with_id(
        app,
        "tray.always_on_top",
        "总在最前",
        true,
        state.always_on_top,
        None::<&str>,
    )?;
    let small = CheckMenuItem::with_id(
        app,
        "tray.size.small",
        "小（112）",
        true,
        state.size_tier == SizeTier::Small,
        None::<&str>,
    )?;
    let medium = CheckMenuItem::with_id(
        app,
        "tray.size.medium",
        "中（144）",
        true,
        state.size_tier == SizeTier::Medium,
        None::<&str>,
    )?;
    let large = CheckMenuItem::with_id(
        app,
        "tray.size.large",
        "大（192）",
        true,
        state.size_tier == SizeTier::Large,
        None::<&str>,
    )?;
    let sizes = Submenu::with_items(app, "尺寸", true, &[&small, &medium, &large])?;
    let dock = CheckMenuItem::with_id(
        app,
        "tray.dock",
        "限制在任务栏上方",
        true,
        state.placement_mode == PlacementMode::Dock,
        None::<&str>,
    )?;
    let quit = MenuItem::with_id(app, "tray.quit", "退出", true, None::<&str>)?;
    let separator_one = PredefinedMenuItem::separator(app)?;
    let separator_two = PredefinedMenuItem::separator(app)?;

    Menu::with_items(
        app,
        &[
            &show,
            &workbench,
            &always_on_top,
            &sizes,
            &separator_one,
            &dock,
            &separator_two,
            &quit,
        ],
    )
}

fn handle_menu(app: &AppHandle<Wry>, id: &str) {
    if id == "tray.workbench" {
        if let Some(workbench) = app.get_webview_window(window::WORKBENCH_LABEL) {
            let _ = workbench.show();
            let _ = workbench.unminimize();
            let _ = workbench.set_focus();
        }
        return;
    }
    let Some(companion) = app.get_webview_window(window::WINDOW_LABEL) else {
        return;
    };

    match id {
        "tray.show" => {
            let _ = window::toggle_visibility(&companion);
        }
        "tray.always_on_top" => {
            let enabled = current_state(app).always_on_top;
            let _ = window::set_always_on_top(&companion, !enabled);
        }
        "tray.size.small" => {
            let _ = window::set_size_tier(&companion, SizeTier::Small);
        }
        "tray.size.medium" => {
            let _ = window::set_size_tier(&companion, SizeTier::Medium);
        }
        "tray.size.large" => {
            let _ = window::set_size_tier(&companion, SizeTier::Large);
        }
        "tray.dock" => {
            let next = if current_state(app).placement_mode == PlacementMode::Dock {
                PlacementMode::Free
            } else {
                PlacementMode::Dock
            };
            let _ = window::set_placement_mode(&companion, next);
        }
        "tray.quit" => {
            app.exit(0);
            // 窗口关闭被本应用拦截时，退出请求可能不落到进程结束；兜底强制结束。
            std::thread::spawn(|| {
                std::thread::sleep(std::time::Duration::from_millis(800));
                std::process::exit(0);
            });
            return;
        }
        _ => {}
    }

    let _ = refresh(app);
}

fn current_state(app: &AppHandle<Wry>) -> ShellState {
    app.try_state::<Mutex<ShellState>>()
        .and_then(|state| state.lock().ok().map(|guard| *guard))
        .unwrap_or_default()
}
