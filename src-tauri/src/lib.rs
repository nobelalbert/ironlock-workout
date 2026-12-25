pub mod blocker;

use blocker::{
    enforce_block_policy, list_running_blocked_processes, start_watchdog_thread, BlockerState,
    EnforceResult, PlatformStatus, VaultSyncPayload,
};
use tauri::{AppHandle, Emitter, Manager, State};

/// Focuses the main IronLock desktop window so the Lock Gate intercepts the user.
fn focus_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Synchronizes Screen-Time Vault state from the frontend into the Rust watchdog.
///
/// Accepts either a nested `{ payload: { ... } }` object or flat top-level arguments
/// (`bankSeconds`, `lockEnabled`, `strictness`, `blockedProcesses`) so any frontend
/// caller convention works seamlessly.
#[tauri::command]
fn sync_vault_state(
    state: State<'_, BlockerState>,
    payload: Option<VaultSyncPayload>,
    bank_seconds: Option<u64>,
    lock_enabled: Option<bool>,
    strictness: Option<String>,
    blocked_processes: Option<Vec<String>>,
) -> PlatformStatus {
    let resolved = match payload {
        Some(p) => p,
        None => {
            let current = state.snapshot();
            VaultSyncPayload {
                bank_seconds: bank_seconds.unwrap_or(current.bank_seconds),
                lock_enabled: lock_enabled.unwrap_or(current.lock_enabled),
                strictness: strictness.unwrap_or(current.strictness),
                blocked_processes: blocked_processes.unwrap_or(current.blocked_processes),
            }
        }
    };

    state.sync(resolved)
}

/// Lists blocked desktop processes currently running on the host OS.
#[tauri::command]
fn get_running_blocked_apps(state: State<'_, BlockerState>) -> Vec<String> {
    let blocked = state.blocked_processes();
    list_running_blocked_processes(&blocked)
}

/// Immediately evaluates and enforces the configured screen-time block policy.
#[tauri::command]
fn enforce_lock_now(app: AppHandle, state: State<'_, BlockerState>) -> EnforceResult {
    let result = enforce_block_policy(&state);
    if result.should_focus_gate {
        focus_main_window(&app);
        let _ = app.emit("ironlock://lock-triggered", &result);
    }
    result
}

/// Returns native desktop platform details and watchdog status.
#[tauri::command]
fn get_platform_status(state: State<'_, BlockerState>) -> PlatformStatus {
    state.platform_status()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let blocker_state = BlockerState::new();
    let watchdog_state = blocker_state.clone();

    tauri::Builder::default()
        .manage(blocker_state)
        .setup(move |app| {
            let app_handle = app.handle().clone();
            start_watchdog_thread(watchdog_state, move |event| {
                let _ = app_handle.emit("ironlock://vault-tick", &event);
                if event.lock_triggered {
                    focus_main_window(&app_handle);
                    let _ = app_handle.emit("ironlock://lock-triggered", &event);
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            sync_vault_state,
            get_running_blocked_apps,
            enforce_lock_now,
            get_platform_status
        ])
        .run(tauri::generate_context!())
        .expect("error while running IronLock desktop application");
}
