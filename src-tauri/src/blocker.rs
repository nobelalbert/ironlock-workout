use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use sysinfo::{ProcessesToUpdate, System};

/// Tick interval for the background PC screen-time watchdog.
pub const WATCHDOG_INTERVAL_SECS: u64 = 2;

/// Payload synchronized from the IronLock frontend into the native Rust blocker.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct VaultSyncPayload {
    #[serde(alias = "bank_seconds")]
    pub bank_seconds: u64,
    #[serde(alias = "lock_enabled")]
    pub lock_enabled: bool,
    pub strictness: String,
    #[serde(alias = "blocked_processes")]
    pub blocked_processes: Vec<String>,
}

impl Default for VaultSyncPayload {
    fn default() -> Self {
        Self {
            bank_seconds: 300,
            lock_enabled: true,
            strictness: "gate".to_string(),
            blocked_processes: Vec::new(),
        }
    }
}

/// Result returned from `enforce_lock_now` and watchdog enforcement checks.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct EnforceResult {
    pub lock_triggered: bool,
    pub strictness: String,
    pub bank_seconds: u64,
    pub running_blocked_apps: Vec<String>,
    pub active_blocked_processes: Vec<String>,
    pub terminated_apps: Vec<String>,
    pub should_focus_gate: bool,
    pub message: String,
}

/// Snapshot of native desktop blocker status for the UI status panel.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PlatformStatus {
    pub platform: String,
    pub os: String,
    pub arch: String,
    pub watchdog_running: bool,
    pub lock_enabled: bool,
    pub strictness: String,
    pub bank_seconds: u64,
    pub blocked_process_count: usize,
    pub last_detected_apps: Vec<String>,
    pub last_tick_unix: u64,
}

/// Event emitted to the Tauri frontend whenever the watchdog ticks while monitoring.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct WatchdogEvent {
    pub bank_seconds: u64,
    pub running_blocked_apps: Vec<String>,
    pub terminated_apps: Vec<String>,
    pub lock_triggered: bool,
    pub strictness: String,
}

/// Internal decision produced by pure policy evaluation (unit-testable without OS processes).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PolicyDecision {
    pub lock_triggered: bool,
    pub should_terminate: bool,
    pub should_focus_gate: bool,
    pub remaining_bank_seconds: u64,
    pub strictness: String,
}

#[derive(Debug, Clone)]
pub struct BlockerInner {
    pub bank_seconds: u64,
    pub lock_enabled: bool,
    pub strictness: String,
    pub blocked_processes: Vec<String>,
    pub last_detected_apps: Vec<String>,
    pub last_tick_unix: u64,
}

impl Default for BlockerInner {
    fn default() -> Self {
        let defaults = VaultSyncPayload::default();
        Self {
            bank_seconds: defaults.bank_seconds,
            lock_enabled: defaults.lock_enabled,
            strictness: defaults.strictness,
            blocked_processes: defaults.blocked_processes,
            last_detected_apps: Vec::new(),
            last_tick_unix: 0,
        }
    }
}

/// Thread-safe shared blocker state managed by Tauri and polled by the watchdog thread.
#[derive(Clone)]
pub struct BlockerState {
    inner: Arc<Mutex<BlockerInner>>,
    watchdog_running: Arc<AtomicBool>,
}

impl Default for BlockerState {
    fn default() -> Self {
        Self {
            inner: Arc::new(Mutex::new(BlockerInner::default())),
            watchdog_running: Arc::new(AtomicBool::new(false)),
        }
    }
}

impl BlockerState {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn sync(&self, payload: VaultSyncPayload) -> PlatformStatus {
        {
            let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            guard.bank_seconds = payload.bank_seconds;
            guard.lock_enabled = payload.lock_enabled;
            guard.strictness = normalize_strictness(&payload.strictness);
            guard.blocked_processes = payload
                .blocked_processes
                .into_iter()
                .map(|p| p.trim().to_string())
                .filter(|p| !p.is_empty())
                .collect();
        }
        self.platform_status()
    }

    pub fn blocked_processes(&self) -> Vec<String> {
        let guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        guard.blocked_processes.clone()
    }

    pub fn snapshot(&self) -> BlockerInner {
        let guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        guard.clone()
    }

    pub fn platform_status(&self) -> PlatformStatus {
        let guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        PlatformStatus {
            platform: "tauri".to_string(),
            os: std::env::consts::OS.to_string(),
            arch: std::env::consts::ARCH.to_string(),
            watchdog_running: self.watchdog_running.load(Ordering::SeqCst),
            lock_enabled: guard.lock_enabled,
            strictness: guard.strictness.clone(),
            bank_seconds: guard.bank_seconds,
            blocked_process_count: guard.blocked_processes.len(),
            last_detected_apps: guard.last_detected_apps.clone(),
            last_tick_unix: guard.last_tick_unix,
        }
    }
}

/// Normalizes a process name for case-insensitive matching with or without `.exe`.
pub fn normalize_process_name(name: &str) -> String {
    let trimmed = name.trim().to_ascii_lowercase();
    trimmed
        .strip_suffix(".exe")
        .unwrap_or(&trimmed)
        .trim()
        .to_string()
}

/// Normalizes strictness mode to one of `"nudge"`, `"gate"`, or `"hardcore"`.
pub fn normalize_strictness(raw: &str) -> String {
    match raw.trim().to_ascii_lowercase().as_str() {
        "hardcore" => "hardcore".to_string(),
        "nudge" => "nudge".to_string(),
        _ => "gate".to_string(),
    }
}

/// Returns true if `running_name` matches any entry in `blocked_list`.
pub fn matches_blocked_process(running_name: &str, blocked_list: &[String]) -> bool {
    let normalized_running = normalize_process_name(running_name);
    if normalized_running.is_empty() {
        return false;
    }
    blocked_list.iter().any(|entry| {
        let normalized_entry = normalize_process_name(entry);
        !normalized_entry.is_empty() && normalized_entry == normalized_running
    })
}

/// Pure policy evaluation used by both the watchdog loop and on-demand enforcement.
///
/// If `elapsed_secs > 0`, deducts screen time while at least one blocked app is active
/// and lock enforcement is enabled.
pub fn evaluate_policy_step(
    inner: &mut BlockerInner,
    running_blocked: &[String],
    elapsed_secs: u64,
) -> PolicyDecision {
    inner.last_detected_apps = running_blocked.to_vec();
    inner.last_tick_unix = current_unix_seconds();

    let strictness = normalize_strictness(&inner.strictness);

    if !inner.lock_enabled || running_blocked.is_empty() {
        return PolicyDecision {
            lock_triggered: false,
            should_terminate: false,
            should_focus_gate: false,
            remaining_bank_seconds: inner.bank_seconds,
            strictness,
        };
    }

    if elapsed_secs > 0 {
        inner.bank_seconds = inner.bank_seconds.saturating_sub(elapsed_secs);
    }

    if inner.bank_seconds == 0 {
        let should_terminate = strictness == "hardcore";
        PolicyDecision {
            lock_triggered: true,
            should_terminate,
            should_focus_gate: true,
            remaining_bank_seconds: 0,
            strictness,
        }
    } else {
        PolicyDecision {
            lock_triggered: false,
            should_terminate: false,
            should_focus_gate: false,
            remaining_bank_seconds: inner.bank_seconds,
            strictness,
        }
    }
}

/// Scans currently running OS processes and returns deduplicated names matching `blocked_list`.
pub fn list_running_blocked_processes(blocked_list: &[String]) -> Vec<String> {
    if blocked_list.is_empty() {
        return Vec::new();
    }

    let mut system = System::new();
    system.refresh_processes(ProcessesToUpdate::All, true);

    let mut seen = HashSet::new();
    let mut matches = Vec::new();

    for process in system.processes().values() {
        let proc_name = process.name().to_string_lossy().to_string();
        if matches_blocked_process(&proc_name, blocked_list) {
            let key = normalize_process_name(&proc_name);
            if seen.insert(key) {
                matches.push(proc_name);
            }
        }
    }

    matches.sort_by_key(|name| name.to_ascii_lowercase());
    matches
}

/// Terminates running processes that match `blocked_list` (used in `hardcore` mode).
pub fn terminate_blocked_processes(blocked_list: &[String]) -> Vec<String> {
    if blocked_list.is_empty() {
        return Vec::new();
    }

    let mut system = System::new();
    system.refresh_processes(ProcessesToUpdate::All, true);

    let mut seen = HashSet::new();
    let mut terminated = Vec::new();

    for process in system.processes().values() {
        let proc_name = process.name().to_string_lossy().to_string();
        if matches_blocked_process(&proc_name, blocked_list) && process.kill() {
            let key = normalize_process_name(&proc_name);
            if seen.insert(key) {
                terminated.push(proc_name);
            }
        }
    }

    terminated.sort_by_key(|name| name.to_ascii_lowercase());
    terminated
}

/// Evaluates and enforces the active block policy against currently running processes.
///
/// - In `hardcore` mode with `bank_seconds == 0`, terminates matching processes and reports them.
/// - In `gate` / `nudge` mode with `bank_seconds == 0`, leaves processes intact and signals the
///   Tauri frontend to focus the IronLock window and show the Lock Gate.
pub fn enforce_block_policy(state: &BlockerState) -> EnforceResult {
    enforce_with_elapsed(state, 0)
}

fn enforce_with_elapsed(state: &BlockerState, elapsed_secs: u64) -> EnforceResult {
    let (lock_enabled, blocked_list) = {
        let guard = state.inner.lock().unwrap_or_else(|e| e.into_inner());
        (guard.lock_enabled, guard.blocked_processes.clone())
    };

    let running_blocked = if blocked_list.is_empty() {
        Vec::new()
    } else {
        list_running_blocked_processes(&blocked_list)
    };

    let decision = {
        let mut guard = state.inner.lock().unwrap_or_else(|e| e.into_inner());
        evaluate_policy_step(&mut guard, &running_blocked, elapsed_secs)
    };

    let terminated_apps = if decision.should_terminate && !running_blocked.is_empty() {
        terminate_blocked_processes(&blocked_list)
    } else {
        Vec::new()
    };

    let message = if !lock_enabled {
        "Lock enforcement is currently disabled.".to_string()
    } else if running_blocked.is_empty() {
        "No blocked processes are currently running.".to_string()
    } else if decision.lock_triggered {
        if decision.should_terminate {
            format!(
                "Hardcore lock enforced: terminated {} blocked app(s).",
                terminated_apps.len()
            )
        } else {
            format!(
                "Lock gate triggered ({}) for active app(s): {}.",
                decision.strictness,
                running_blocked.join(", ")
            )
        }
    } else {
        format!(
            "Blocked app(s) active ({}); {}s screen time remaining.",
            running_blocked.join(", "),
            decision.remaining_bank_seconds
        )
    };

    EnforceResult {
        lock_triggered: decision.lock_triggered,
        strictness: decision.strictness,
        bank_seconds: decision.remaining_bank_seconds,
        active_blocked_processes: running_blocked.clone(),
        running_blocked_apps: running_blocked,
        terminated_apps,
        should_focus_gate: decision.should_focus_gate,
        message,
    }
}

/// Spawns the 2-second background watchdog thread once per process lifetime.
pub fn start_watchdog_thread<F>(state: BlockerState, on_tick: F)
where
    F: Fn(WatchdogEvent) + Send + 'static,
{
    if state
        .watchdog_running
        .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
        .is_err()
    {
        return;
    }

    let _ = std::thread::Builder::new()
        .name("ironlock-watchdog".to_string())
        .spawn(move || loop {
            std::thread::sleep(Duration::from_secs(WATCHDOG_INTERVAL_SECS));

            let should_scan = {
                let guard = state.inner.lock().unwrap_or_else(|e| e.into_inner());
                guard.lock_enabled && !guard.blocked_processes.is_empty()
            };

            if !should_scan {
                continue;
            }

            let result = enforce_with_elapsed(&state, WATCHDOG_INTERVAL_SECS);
            if !result.running_blocked_apps.is_empty() || result.lock_triggered {
                on_tick(WatchdogEvent {
                    bank_seconds: result.bank_seconds,
                    running_blocked_apps: result.running_blocked_apps,
                    terminated_apps: result.terminated_apps,
                    lock_triggered: result.lock_triggered,
                    strictness: result.strictness,
                });
            }
        });
}

fn current_unix_seconds() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn process_matching_is_case_insensitive_and_ignores_exe_suffix() {
        let blocked = vec![
            "Discord.exe".to_string(),
            "steam".to_string(),
            "  VALORANT.EXE  ".to_string(),
            "".to_string(),
        ];

        assert!(matches_blocked_process("discord.exe", &blocked));
        assert!(matches_blocked_process("DISCORD", &blocked));
        assert!(matches_blocked_process("Steam.exe", &blocked));
        assert!(matches_blocked_process("valorant", &blocked));
        assert!(!matches_blocked_process("notepad.exe", &blocked));
        assert!(!matches_blocked_process("", &blocked));
    }

    #[test]
    fn watchdog_deducts_bank_seconds_when_blocked_app_runs() {
        let mut inner = BlockerInner {
            bank_seconds: 5,
            lock_enabled: true,
            strictness: "gate".to_string(),
            blocked_processes: vec!["discord.exe".to_string()],
            ..Default::default()
        };
        let running = vec!["Discord.exe".to_string()];

        // First 2s tick -> 3s left, not locked yet
        let step1 = evaluate_policy_step(&mut inner, &running, 2);
        assert_eq!(step1.remaining_bank_seconds, 3);
        assert!(!step1.lock_triggered);
        assert!(!step1.should_focus_gate);

        // Second 2s tick -> 1s left
        let step2 = evaluate_policy_step(&mut inner, &running, 2);
        assert_eq!(step2.remaining_bank_seconds, 1);
        assert!(!step2.lock_triggered);

        // Third 2s tick -> clamps at 0 and triggers gate
        let step3 = evaluate_policy_step(&mut inner, &running, 2);
        assert_eq!(step3.remaining_bank_seconds, 0);
        assert!(step3.lock_triggered);
        assert!(step3.should_focus_gate);
        assert!(!step3.should_terminate);
    }

    #[test]
    fn watchdog_does_not_deduct_when_disabled_or_idle() {
        let mut inner = BlockerInner {
            bank_seconds: 120,
            lock_enabled: false,
            strictness: "hardcore".to_string(),
            blocked_processes: vec!["steam.exe".to_string()],
            ..Default::default()
        };
        let running = vec!["steam.exe".to_string()];

        let disabled_decision = evaluate_policy_step(&mut inner, &running, 2);
        assert_eq!(disabled_decision.remaining_bank_seconds, 120);
        assert!(!disabled_decision.lock_triggered);
        assert!(!disabled_decision.should_terminate);

        inner.lock_enabled = true;
        let idle_decision = evaluate_policy_step(&mut inner, &[], 2);
        assert_eq!(idle_decision.remaining_bank_seconds, 120);
        assert!(!idle_decision.lock_triggered);
    }

    #[test]
    fn strictness_modes_differentiate_hardcore_gate_and_nudge() {
        let running = vec!["discord.exe".to_string()];

        let mut hardcore = BlockerInner {
            bank_seconds: 0,
            lock_enabled: true,
            strictness: "hardcore".to_string(),
            blocked_processes: running.clone(),
            ..Default::default()
        };
        let d_hardcore = evaluate_policy_step(&mut hardcore, &running, 0);
        assert!(d_hardcore.lock_triggered);
        assert!(d_hardcore.should_terminate);
        assert!(d_hardcore.should_focus_gate);

        let mut gate = BlockerInner {
            bank_seconds: 0,
            lock_enabled: true,
            strictness: "gate".to_string(),
            blocked_processes: running.clone(),
            ..Default::default()
        };
        let d_gate = evaluate_policy_step(&mut gate, &running, 0);
        assert!(d_gate.lock_triggered);
        assert!(!d_gate.should_terminate);
        assert!(d_gate.should_focus_gate);

        let mut nudge = BlockerInner {
            bank_seconds: 0,
            lock_enabled: true,
            strictness: "nudge".to_string(),
            blocked_processes: running.clone(),
            ..Default::default()
        };
        let d_nudge = evaluate_policy_step(&mut nudge, &running, 0);
        assert!(d_nudge.lock_triggered);
        assert!(!d_nudge.should_terminate);
        assert!(d_nudge.should_focus_gate);
        assert_eq!(d_nudge.strictness, "nudge");
    }

    #[test]
    fn vault_sync_payload_deserializes_camel_and_snake_case() {
        let camel_json = r#"{
            "bankSeconds": 240,
            "lockEnabled": true,
            "strictness": "hardcore",
            "blockedProcesses": ["discord.exe", "steam.exe"]
        }"#;
        let parsed_camel: VaultSyncPayload = serde_json::from_str(camel_json).unwrap();
        assert_eq!(parsed_camel.bank_seconds, 240);
        assert!(parsed_camel.lock_enabled);
        assert_eq!(parsed_camel.strictness, "hardcore");
        assert_eq!(parsed_camel.blocked_processes.len(), 2);

        let snake_json = r#"{
            "bank_seconds": 60,
            "lock_enabled": false,
            "strictness": "nudge",
            "blocked_processes": ["reddit"]
        }"#;
        let parsed_snake: VaultSyncPayload = serde_json::from_str(snake_json).unwrap();
        assert_eq!(parsed_snake.bank_seconds, 60);
        assert!(!parsed_snake.lock_enabled);
        assert_eq!(parsed_snake.strictness, "nudge");
        assert_eq!(parsed_snake.blocked_processes, vec!["reddit".to_string()]);
    }

    #[test]
    fn blocker_state_sync_updates_platform_status() {
        let state = BlockerState::new();
        let status = state.sync(VaultSyncPayload {
            bank_seconds: 180,
            lock_enabled: true,
            strictness: "HARDCORE".to_string(),
            blocked_processes: vec!["discord.exe".to_string(), "  ".to_string()],
        });

        assert_eq!(status.platform, "tauri");
        assert_eq!(status.bank_seconds, 180);
        assert!(status.lock_enabled);
        assert_eq!(status.strictness, "hardcore");
        assert_eq!(status.blocked_process_count, 1);
    }
}
