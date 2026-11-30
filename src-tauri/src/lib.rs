use std::sync::Mutex;

mod app_state;
mod geometry;

pub fn run() {
    tauri::Builder::default()
        .manage(Mutex::new(app_state::ShellState::default()))
        .run(tauri::generate_context!())
        .expect("failed to run Kanshan companion");
}
