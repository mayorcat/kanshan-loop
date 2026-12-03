use crate::app_state::{PlacementMode, SizeTier};

/// 物理像素矩形，用于窗口与显示器工作区计算。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Rect {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

impl Rect {
    pub const fn new(x: i32, y: i32, width: u32, height: u32) -> Self {
        Self {
            x,
            y,
            width,
            height,
        }
    }

    pub fn right(self) -> i32 {
        self.x.saturating_add(self.width as i32)
    }

    pub fn bottom(self) -> i32 {
        self.y.saturating_add(self.height as i32)
    }
}

/// 显示器工作区与缩放信息，不依赖 Tauri 类型。
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct MonitorInfo {
    pub work: Rect,
    pub scale_factor: f64,
    pub primary: bool,
}

/// 将窗口夹回某个显示器工作区内部。
fn clamp_into(window: Rect, work: Rect) -> Rect {
    let max_x = work.right().saturating_sub(window.width as i32).max(work.x);
    let max_y = work.bottom().saturating_sub(window.height as i32).max(work.y);
    Rect::new(
        window.x.clamp(work.x, max_x),
        window.y.clamp(work.y, max_y),
        window.width,
        window.height,
    )
}

fn overlap(a: Rect, b: Rect) -> (i64, i64) {
    let left = a.x.max(b.x) as i64;
    let right = a.right().min(b.right()) as i64;
    let top = a.y.max(b.y) as i64;
    let bottom = a.bottom().min(b.bottom()) as i64;
    ((right - left).max(0), (bottom - top).max(0))
}

fn distance_sq(a: Rect, b: Rect) -> i64 {
    let ax = a.x as i64 * 2 + a.width as i64;
    let ay = a.y as i64 * 2 + a.height as i64;
    let bx = b.x as i64 * 2 + b.width as i64;
    let by = b.y as i64 * 2 + b.height as i64;
    let dx = ax - bx;
    let dy = ay - by;
    dx * dx + dy * dy
}

fn prefer_primary(monitors: &[MonitorInfo], candidate: usize, current: Option<usize>) -> bool {
    match current {
        Some(current) => monitors[candidate].primary && !monitors[current].primary,
        None => true,
    }
}

/// 选择与窗口交集最大（或距离最近）的显示器。
pub fn choose_monitor(window: Rect, monitors: &[MonitorInfo]) -> Option<usize> {
    if monitors.is_empty() {
        return None;
    }

    let mut best_area = 0_i64;
    let mut best = None;
    for (index, monitor) in monitors.iter().enumerate() {
        let (width, height) = overlap(window, monitor.work);
        let area = width * height;
        if area > best_area || (area == best_area && area > 0 && prefer_primary(monitors, index, best)) {
            best_area = area;
            best = Some(index);
        }
    }
    if best_area > 0 {
        return best;
    }

    let mut best_distance = i64::MAX;
    for (index, monitor) in monitors.iter().enumerate() {
        let distance = distance_sq(window, monitor.work);
        if distance < best_distance
            || (distance == best_distance && prefer_primary(monitors, index, best))
        {
            best_distance = distance;
            best = Some(index);
        }
    }
    best.or(Some(0))
}

/// 自由模式：至少保留 min_visible_logical 逻辑像素可见；完全不可见时夹回最近的显示器。
/// 每个显示器按自己的缩放换算阈值，避免混合 DPI 下阈值失真。
pub fn clamp_free(window: Rect, monitors: &[MonitorInfo], min_visible_logical: f64) -> Rect {
    if monitors.is_empty() {
        return window;
    }

    let still_visible = monitors.iter().any(|monitor| {
        let need = (min_visible_logical * monitor.scale_factor).round().max(1.0) as i64;
        let need_width = need.min(window.width as i64);
        let need_height = need.min(window.height as i64);
        let (width, height) = overlap(window, monitor.work);
        width >= need_width && height >= need_height
    });
    if still_visible {
        return window;
    }

    match choose_monitor(window, monitors) {
        Some(index) => clamp_into(window, monitors[index].work),
        None => window,
    }
}

/// 任务栏停靠带：底边贴工作区下缘，水平限制在工作区内。
pub fn dock_to_work_area(window: Rect, work: Rect) -> Rect {
    let max_x = work.right().saturating_sub(window.width as i32).max(work.x);
    let x = window.x.clamp(work.x, max_x);
    let y = work
        .bottom()
        .saturating_sub(window.height as i32)
        .max(work.y);
    Rect::new(x, y, window.width, window.height)
}

/// 尺寸切换时保持停靠模式右下角、自由模式中心不变。
pub fn apply_size_anchor(current: Rect, new_width: u32, new_height: u32, mode: PlacementMode) -> Rect {
    let old_width = current.width as i32;
    let old_height = current.height as i32;
    let new_width_i32 = new_width as i32;
    let new_height_i32 = new_height as i32;
    let (x, y) = match mode {
        PlacementMode::Dock => (
            current.right().saturating_sub(new_width_i32),
            current.bottom().saturating_sub(new_height_i32),
        ),
        PlacementMode::Free => (
            current.x + (old_width - new_width_i32) / 2,
            current.y + (old_height - new_height_i32) / 2,
        ),
    };
    Rect::new(x, y, new_width, new_height)
}

/// 首次启动位置：主显示器右下；自由模式距右/下留 inset，停靠模式底边贴工作区。
pub fn initial_position(window: (u32, u32), primary_work: Rect, mode: PlacementMode, inset: i32) -> Rect {
    let width = window.0;
    let height = window.1;
    let x = primary_work
        .right()
        .saturating_sub(width as i32)
        .saturating_sub(inset)
        .max(primary_work.x);
    let y = match mode {
        PlacementMode::Dock => primary_work
            .bottom()
            .saturating_sub(height as i32)
            .max(primary_work.y),
        PlacementMode::Free => primary_work
            .bottom()
            .saturating_sub(height as i32)
            .saturating_sub(inset)
            .max(primary_work.y),
    };
    Rect::new(x, y, width, height)
}

/// 逻辑档位按当前缩放换算为物理像素。
pub fn tier_physical_size(tier: SizeTier, scale_factor: f64) -> u32 {
    (tier.logical_size() * scale_factor).round().max(1.0) as u32
}

/// 把气泡放在锚点窗口旁边：优先左侧，放不下翻右侧；垂直底部对齐；
/// 尺寸受工作区与 max_height_ratio 限制，至少保留 margin 边距。
pub fn place_bubble(
    anchor: Rect,
    bubble: (u32, u32),
    work: Rect,
    gap: i32,
    margin: i32,
    max_height_ratio: f64,
) -> Rect {
    let margin = margin.max(0);
    let gap = gap.max(0);
    let usable_width = work
        .width
        .saturating_sub((margin as u32).saturating_mul(2))
        .max(1);
    let width = bubble.0.clamp(1, usable_width);
    let max_height = ((work.height as f64) * max_height_ratio.clamp(0.1, 1.0))
        .round()
        .max(1.0) as u32;
    let height = bubble.1.clamp(1, max_height);

    let min_x = work.x.saturating_add(margin);
    let max_x = work
        .right()
        .saturating_sub(width as i32)
        .saturating_sub(margin)
        .max(min_x);
    let left_x = anchor
        .x
        .saturating_sub(width as i32)
        .saturating_sub(gap);
    let right_x = anchor.right().saturating_add(gap);
    let x = if left_x >= min_x && left_x <= max_x {
        left_x
    } else if right_x >= min_x && right_x <= max_x {
        right_x
    } else {
        left_x.clamp(min_x, max_x)
    };

    let min_y = work.y.saturating_add(margin);
    let max_y = work
        .bottom()
        .saturating_sub(height as i32)
        .saturating_sub(margin)
        .max(min_y);
    let y = anchor
        .bottom()
        .saturating_sub(height as i32)
        .clamp(min_y, max_y);

    Rect::new(x, y, width, height)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn monitor(x: i32, y: i32, width: u32, height: u32, primary: bool) -> MonitorInfo {
        MonitorInfo {
            work: Rect::new(x, y, width, height),
            scale_factor: 1.0,
            primary,
        }
    }

    #[test]
    fn free_window_inside_work_area_is_unchanged() {
        let work = monitor(0, 0, 1920, 1040, true);
        let window = Rect::new(500, 300, 144, 144);
        assert_eq!(clamp_free(window, &[work], 48.0), window);
    }

    #[test]
    fn free_window_too_far_right_is_clamped_back() {
        let work = monitor(0, 0, 1920, 1040, true);
        let window = Rect::new(1900, 300, 144, 144);
        let clamped = clamp_free(window, &[work], 48.0);
        assert_eq!(clamped.x, 1920 - 144);
        assert_eq!(clamped.y, 300);
    }

    #[test]
    fn free_window_completely_off_screen_moves_to_nearest_monitor() {
        let work = monitor(0, 0, 1920, 1040, true);
        let window = Rect::new(4000, 3000, 144, 144);
        let clamped = clamp_free(window, &[work], 48.0);
        assert!(clamped.right() <= 1920);
        assert!(clamped.bottom() <= 1040);
    }

    #[test]
    fn negative_coordinate_secondary_monitor_is_respected() {
        let left = monitor(-1280, 0, 1280, 984, false);
        let main = monitor(0, 0, 1920, 1040, true);
        let window = Rect::new(-1000, 300, 144, 144);
        assert_eq!(clamp_free(window, &[left, main], 48.0), window);
    }

    #[test]
    fn empty_monitor_list_keeps_window() {
        let window = Rect::new(3000, 3000, 144, 144);
        assert_eq!(clamp_free(window, &[], 48.0), window);
    }

    #[test]
    fn dock_band_alines_bottom_and_clamps_horizontally() {
        let work = Rect::new(0, 0, 1920, 1040);
        let window = Rect::new(1800, 500, 144, 144);
        let docked = dock_to_work_area(window, work);
        assert_eq!(docked.y, 1040 - 144);
        assert_eq!(docked.x, 1920 - 144);
    }

    #[test]
    fn dock_band_keeps_left_edge_when_work_area_is_too_narrow() {
        let work = Rect::new(0, 0, 100, 1040);
        let window = Rect::new(50, 500, 144, 144);
        let docked = dock_to_work_area(window, work);
        assert_eq!(docked.x, 0);
        assert_eq!(docked.y, 1040 - 144);
    }

    #[test]
    fn size_anchor_keeps_bottom_right_in_dock_mode() {
        let current = Rect::new(100, 896, 144, 144);
        let resized = apply_size_anchor(current, 112, 112, PlacementMode::Dock);
        assert_eq!(resized.x, 244 - 112);
        assert_eq!(resized.y, 1040 - 112);
    }

    #[test]
    fn size_anchor_keeps_center_in_free_mode() {
        let current = Rect::new(100, 100, 144, 144);
        let resized = apply_size_anchor(current, 192, 192, PlacementMode::Free);
        assert_eq!(resized.x, 76);
        assert_eq!(resized.y, 76);
    }

    #[test]
    fn size_tier_converts_to_physical_pixels() {
        assert_eq!(tier_physical_size(SizeTier::Small, 1.0), 112);
        assert_eq!(tier_physical_size(SizeTier::Medium, 1.25), 180);
        assert_eq!(tier_physical_size(SizeTier::Large, 1.5), 288);
    }

    #[test]
    fn initial_position_uses_primary_work_area() {
        let work = Rect::new(0, 0, 1920, 1040);
        let position = initial_position((144, 144), work, PlacementMode::Free, 24);
        assert_eq!(position.x, 1920 - 144 - 24);
        assert_eq!(position.y, 1040 - 144 - 24);
    }

    #[test]
    fn mixed_dpi_uses_each_monitor_scale_for_visibility() {
        let mut work = monitor(0, 0, 1920, 1040, true);
        work.scale_factor = 1.5;
        let window = Rect::new(1900, 300, 144, 144);
        let clamped = clamp_free(window, &[work], 48.0);
        assert_eq!(clamped.x, 1920 - 144);
    }

    #[test]
    fn choose_monitor_prefers_primary_on_tie() {
        let left = monitor(-1280, 0, 1280, 984, false);
        let main = monitor(0, 0, 1920, 1040, true);
        let window = Rect::new(-600, 300, 144, 144);
        assert_eq!(choose_monitor(window, &[left, main]), Some(0));
        let window_on_main = Rect::new(600, 300, 144, 144);
        assert_eq!(choose_monitor(window_on_main, &[left, main]), Some(1));
    }

    #[test]
    fn bubble_prefers_left_of_anchor() {
        let work = Rect::new(0, 0, 1920, 1040);
        let anchor = Rect::new(1000, 500, 144, 144);
        let placed = place_bubble(anchor, (360, 480), work, 8, 16, 0.7);
        assert_eq!(placed.x, 632);
        assert_eq!(placed.y, 164);
        assert_eq!(placed.width, 360);
        assert_eq!(placed.height, 480);
    }

    #[test]
    fn bubble_flips_right_when_left_has_no_space() {
        let work = Rect::new(0, 0, 1920, 1040);
        let anchor = Rect::new(100, 500, 144, 144);
        let placed = place_bubble(anchor, (360, 480), work, 8, 16, 0.7);
        assert_eq!(placed.x, 252);
    }

    #[test]
    fn bubble_clamps_bottom_inside_margin() {
        let work = Rect::new(0, 0, 1920, 1040);
        let anchor = Rect::new(1000, 900, 144, 144);
        let placed = place_bubble(anchor, (360, 480), work, 8, 16, 0.7);
        assert_eq!(placed.y, 544);
    }

    #[test]
    fn bubble_clamps_top_inside_margin() {
        let work = Rect::new(0, 0, 1920, 1040);
        let anchor = Rect::new(1000, 0, 144, 144);
        let placed = place_bubble(anchor, (360, 480), work, 8, 16, 0.7);
        assert_eq!(placed.y, 16);
    }

    #[test]
    fn bubble_height_is_capped_by_ratio() {
        let work = Rect::new(0, 0, 1920, 1000);
        let anchor = Rect::new(1000, 0, 144, 144);
        let placed = place_bubble(anchor, (360, 900), work, 8, 16, 0.7);
        assert_eq!(placed.height, 700);
    }

    #[test]
    fn bubble_width_is_capped_by_narrow_work_area() {
        let work = Rect::new(0, 0, 300, 1040);
        let anchor = Rect::new(100, 500, 144, 144);
        let placed = place_bubble(anchor, (360, 480), work, 8, 16, 0.7);
        assert_eq!(placed.width, 268);
        assert_eq!(placed.x, 16);
    }

    #[test]
    fn bubble_respects_negative_monitor_coordinates() {
        let work = Rect::new(-1280, 0, 1280, 984);
        let anchor = Rect::new(-200, 500, 144, 144);
        let placed = place_bubble(anchor, (360, 480), work, 8, 16, 0.7);
        assert_eq!(placed.x, -568);
        assert!(placed.x >= work.x + 16);
    }

    #[test]
    fn bubble_never_exceeds_work_area_margins() {
        let work = Rect::new(0, 0, 1920, 1040);
        let anchor = Rect::new(0, 0, 144, 144);
        let placed = place_bubble(anchor, (360, 480), work, 8, 16, 0.7);
        assert!(placed.x >= work.x + 16);
        assert!(placed.right() <= work.right() - 16);
        assert!(placed.y >= work.y + 16);
        assert!(placed.bottom() <= work.bottom() - 16);
    }
}
