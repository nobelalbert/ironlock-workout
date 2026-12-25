# IRONLOCK — Earn Your Screen. Master Your Form.

**IronLock** is a cross-platform (**Windows PC + Android + PWA**) workout addiction engine and real-time AI movement coach that fuses the highest-impact behavioral and functional mechanics from top fitness apps into one unified platform:

| Inspiration | What IronLock Synthesizes |
|---|---|
| **Pushscroll / PushUp Time / ScrollToll** | **Adjustable Screen-Time Lock Vault** — trade verified reps for screen time (default **10 push-ups = 1 minute**, fully customizable per exercise) with real native Windows & Android app blocking. |
| **Kemtai / Zing Vision** | **Real-Time AI Exercise Auto-Recognition & Form Correction** — on-device **MediaPipe Pose Landmarker** (`@mediapipe/tasks-vision`) automatically detects what exercise you're doing, scores form efficiency `0–100%`, colors offending joints red, speaks live voice corrections, and blocks low-form cheat reps. |
| **Duolingo** | **Streak Flame & Loss Aversion** — daily workout streaks, purchasable Streak Freezes, combo multipliers, and daily XP rings. |
| **Habitica** | **RPG Boss Battles & Athlete Attributes** — every clean rep deals damage to weekly bosses (*The Doomscroll Golem*, *Sloth Leviathan*, *Algorithm Phantom*) and levels up **STR / END / AGI / CORE**. |
| **Fitbod** | **Interactive Muscle Recovery Heatmap** — dual Front/Back SVG body diagram tracking fatigue & 48h recovery decay across 10 muscle groups and feeding smart routine generation. |
| **Hevy / Strong** | **Curate Lab & Frictionless Logger** — user-curated custom workouts, custom exercise creator, JSON import/export, quick set logging with audio rest timers, PR celebrations, and 7-day trend analytics. |

---

## Key Features

### 1. Adjustable Screen-Time Lock Vault (PC + Android + Simulator)
- **Custom Exchange Rates**: Default **10 Push-Ups = 1 Minute** (plus customizable rates for Squats, Lunges, Plank, Jumping Jacks, Bicep Curls, Shoulder Press, and any custom exercise). Includes quick presets (**Casual 5:1**, **Standard 10:1**, **Monk Mode 20:1**).
- **Anti-Cheat Form Gate**: Adjustable minimum form efficiency (`50%–95%`, default `70%`). Sloppy or cheated reps are flagged and do not unlock screen time.
- **Strictness Levels**: `Gentle Nudge`, `Auto-Lock Gate`, and `Hardcore Kill`.
- **Native Windows Enforcement (`src-tauri/`)**: Rust Tauri v2 background watchdog using `sysinfo` monitors user-selected Windows `.exe` processes (`Discord.exe`, `steam.exe`, custom apps), counts down the bank, and enforces lock/termination when the bank reaches `00:00`.
- **Native Android Enforcement (`android/`)**: Capacitor + Kotlin `ScreenLockPlugin`, Google Play–compliant `BlockerForegroundService` (`UsageStatsManager` + `FOREGROUND_SERVICE_SPECIAL_USE`), and full-screen `BlockerActivity` (`SYSTEM_ALERT_WINDOW`) that intercepts blocked apps (TikTok, Instagram, YouTube, etc.) and deep-links straight into IronLock's AI Vision Coach.

### 2. Real-Time AI Vision Coach (Auto-Recognition + Form Correction)
- Runs on-device via **MediaPipe Pose Landmarker** (33 landmarks) with zero cloud video uploads.
- **Auto-Detect Mode**: Automatically identifies **Push-Ups**, **Squats**, **Lunges**, **Jumping Jacks**, **Plank**, **Bicep Curls**, and **Overhead Shoulder Press** from live body kinematics.
- **Live Biomechanical Diagnostics**:
  - Push-Ups: elbow depth, hip sag / pike alignment, elbow flare.
  - Squats: knee parallel depth, excessive torso lean, knee valgus.
  - Lunges: front/back knee depth, torso uprightness.
  - Plank: continuous clean hold timer that pauses credit when hips sag or pike.
  - Bicep Curls: full ROM + shoulder-elbow momentum swing cheat detection.
  - Shoulder Press: rack-to-overhead lockout + lower-back arch detection.
  - Jumping Jacks: overhead wrist elevation + ankle stance spread.
- **Interactive Pose Simulator**: Built-in 33-keypoint 2-bone IK simulator with **Good Form** vs **Faulty Form** toggle so you can test auto-recognition, form alerts, and screen-time unlocking immediately even without a webcam.

### 3. User-Curated Workout Studio (`Curate Lab`)
- Input your **Goal**, **Difficulty**, **Available Equipment**, **Session Duration (5–60 min)**, **Focus Muscles**, and **Excluded Exercises** to generate a recovery-aware workout split.
- Full manual routine editor (add/remove/reorder exercises, sets, target reps/seconds, rest timer, weight) + **JSON Export/Import**.
- **Custom Exercise Creator**: Add your own exercises with custom muscle groups, rep/hold mode, XP rewards, and custom screen-time exchange rates.

---

## Architecture

```text
ironlock-workout/
├── src/
│   ├── types/ironlock.ts           # Shared domain contracts
│   ├── data/exerciseCatalog.ts     # Built-in exercises, default rates & routines
│   ├── store/useIronLockStore.ts   # Persistent local state & progression reducer
│   ├── engine/
│   │   ├── poseEngine.ts           # Auto-exercise classifier, FSM rep counter & form scorer
│   │   ├── poseSimulator.ts        # 33-keypoint analytical IK pose simulator
│   │   ├── screenTimeVault.ts      # Rep-to-time economy math & presets
│   │   ├── muscleRecovery.ts       # 48h fatigue/recovery heatmap calculator
│   │   └── routineGenerator.ts     # Preference + recovery-aware routine generator
│   ├── services/nativeBridge.ts    # Unified Tauri (PC) / Capacitor (Android) / Web bridge
│   └── components/                 # VisionCoach, ScreenTimeVault, LockGateModal,
│                                   # GamificationDashboard, MuscleHeatmap, CurateLab, AnalyticsView
├── src-tauri/                      # Windows PC Native Desktop App (Tauri v2 + Rust blocker)
├── android/                        # Android Native App (Capacitor + Kotlin UsageStats/Overlay)
├── capacitor.config.ts             # Capacitor Android configuration
└── .github/workflows/build.yml     # CI/CD: Tests + Windows Installer + Android APK
```

---

## Getting Started

### Prerequisites
- **Node.js 22+** & npm
- **Rust / Cargo** (for PC Tauri desktop builds)
- **Android Studio / JDK 21 + Android SDK** (for local Android APK builds)

### 1. Web & PWA Development
```bash
npm install
npm run dev
```

### 2. Run Automated Tests & Typecheck
```bash
npm run typecheck
npm test
npm run build
```

### 3. PC Desktop Build (Windows — Tauri v2)
```bash
# Run Rust unit tests for the Windows process blocker
cargo test --manifest-path src-tauri/Cargo.toml

# Build Windows desktop app & installer
npm run build
npx @tauri-apps/cli build
```

### 4. Android Build (Capacitor + Kotlin)
```bash
npm run build
npx cap sync android
cd android && ./gradlew assembleDebug
```
The compiled APK will be at `android/app/build/outputs/apk/debug/app-debug.apk`.

On Android, grant **Usage Access** (`PACKAGE_USAGE_STATS`), **Display Over Other Apps** (`SYSTEM_ALERT_WINDOW`), and **Camera** permissions inside the **Screen-Time Vault → Platform Enforcement** panel to activate real background app blocking.

---

## CI/CD Builds
Every push to `main` triggers [`.github/workflows/build.yml`](.github/workflows/build.yml), which:
1. Runs TypeScript typecheck, Vitest unit tests, and production Vite bundle.
2. Runs Rust `cargo test` and builds the Windows PC installer (`.msi` / `.exe`).
3. Syncs Capacitor and compiles the Android APK (`IronLock-debug.apk`) as a downloadable workflow artifact.
