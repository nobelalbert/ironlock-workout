import React, { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Ban,
  Camera,
  Check,
  Copy,
  Download,
  Dumbbell,
  FileJson,
  Play,
  Plus,
  Save,
  Search,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  Wand2,
  X,
} from 'lucide-react';
import type { IronLockStore } from '../store/useIronLockStore';
import type {
  DifficultyLevel,
  EquipmentType,
  ExerciseDefinition,
  FitnessGoal,
  MuscleGroup,
  RoutineExerciseItem,
  TrackingMode,
  WorkoutRoutine,
} from '../types/ironlock';
import {
  MAJOR_MUSCLE_GROUPS,
  MUSCLE_LABELS,
  computeMuscleRecovery,
  getRecoveryColor,
} from '../engine/muscleRecovery';
import {
  estimateRoutineMinutes,
  exportRoutineToJson,
  generateCuratedRoutine,
  parseRoutineFromJson,
} from '../engine/routineGenerator';
import { playRepChime, playUnlockFanfare } from '../utils/sound';

export interface CurateLabProps {
  store: IronLockStore;
  onLaunchExercise: (exerciseId: string) => void;
}

const GOALS: { id: FitnessGoal; label: string; sub: string }[] = [
  { id: 'hypertrophy', label: 'Hypertrophy', sub: '10–12 reps • 75s rest' },
  { id: 'strength', label: 'Strength', sub: '5–6 reps • 120s rest' },
  { id: 'fat_loss', label: 'Fat Loss', sub: '15–20 reps • 40s rest' },
  { id: 'calisthenics', label: 'Calisthenics', sub: 'Bodyweight mastery' },
  { id: 'endurance', label: 'Endurance', sub: '20+ reps • 35s rest' },
];

const DIFFICULTIES: DifficultyLevel[] = ['beginner', 'intermediate', 'advanced'];

const EQUIPMENT_OPTIONS: { id: EquipmentType; label: string }[] = [
  { id: 'bodyweight', label: 'Bodyweight' },
  { id: 'dumbbells', label: 'Dumbbells' },
  { id: 'barbell', label: 'Barbell' },
  { id: 'pullup_bar', label: 'Pull-Up Bar' },
  { id: 'bands', label: 'Resistance Bands' },
  { id: 'kettlebell', label: 'Kettlebell' },
  { id: 'bench', label: 'Bench' },
];

export const CurateLab: React.FC<CurateLabProps> = ({
  store,
  onLaunchExercise,
}) => {
  const { state } = store;
  const { preferences, exercises, routines, logs } = state;

  const recoverySnapshots = useMemo(
    () => computeMuscleRecovery(logs, exercises),
    [logs, exercises]
  );
  const recoveryByMuscle = useMemo(
    () => new Map(recoverySnapshots.map((s) => [s.muscle, s])),
    [recoverySnapshots]
  );

  // Active routine being edited
  const initialRoutine =
    routines.find((r) => r.id === state.activeRoutineId) ?? routines[0];
  const [draft, setDraft] = useState<WorkoutRoutine>(() => ({
    ...initialRoutine,
    exercises: initialRoutine.exercises.map((e) => ({ ...e })),
  }));
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [showExclusions, setShowExclusions] = useState(false);

  // JSON Export/Import Modal
  const [jsonModalMode, setJsonModalMode] = useState<'export' | 'import' | null>(null);
  const [jsonText, setJsonText] = useState('');
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [copiedJson, setCopiedJson] = useState(false);

  // Custom Exercise Creator Modal
  const [showCustomModal, setShowCustomModal] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customCategory, setCustomCategory] =
    useState<ExerciseDefinition['category']>('custom');
  const [customPrimary, setCustomPrimary] = useState<MuscleGroup[]>(['chest']);
  const [customSecondary, setCustomSecondary] = useState<MuscleGroup[]>(['core']);
  const [customEquipment, setCustomEquipment] = useState<EquipmentType[]>(['bodyweight']);
  const [customDifficulty, setCustomDifficulty] =
    useState<DifficultyLevel>('intermediate');
  const [customTracking, setCustomTracking] = useState<TrackingMode>('reps');
  const [customUnitsPerMin, setCustomUnitsPerMin] = useState<number>(12);
  const [customXpPerUnit, setCustomXpPerUnit] = useState<number>(10);
  const [customBossDmg, setCustomBossDmg] = useState<number>(7);
  const [customDescription, setCustomDescription] = useState('');
  const [customCuesText, setCustomCuesText] = useState('');
  const [customError, setCustomError] = useState<string | null>(null);

  const flashStatus = (msg: string) => {
    setStatusMessage(msg);
    window.setTimeout(() => {
      setStatusMessage((curr) => (curr === msg ? null : curr));
    }, 3500);
  };

  // Personalization Toggles
  const toggleEquipment = (eq: EquipmentType) => {
    const exists = preferences.availableEquipment.includes(eq);
    const next = exists
      ? preferences.availableEquipment.filter((e) => e !== eq)
      : [...preferences.availableEquipment, eq];
    store.updatePreferences({
      availableEquipment: next.length > 0 ? next : ['bodyweight'],
    });
  };

  const toggleFocusMuscle = (muscle: MuscleGroup) => {
    const exists = preferences.focusMuscles.includes(muscle);
    const next = exists
      ? preferences.focusMuscles.filter((m) => m !== muscle)
      : [...preferences.focusMuscles, muscle];
    store.updatePreferences({ focusMuscles: next });
  };

  const toggleExcludedExercise = (exerciseId: string) => {
    const exists = preferences.excludedExercises.includes(exerciseId);
    const next = exists
      ? preferences.excludedExercises.filter((id) => id !== exerciseId)
      : [...preferences.excludedExercises, exerciseId];
    store.updatePreferences({ excludedExercises: next });
  };

  const handleGenerateSmartSplit = () => {
    const generated = generateCuratedRoutine(
      preferences,
      exercises,
      recoverySnapshots
    );
    store.saveRoutine(generated);
    setDraft({
      ...generated,
      exercises: generated.exercises.map((e) => ({ ...e })),
    });
    if (preferences.soundEffectsEnabled) {
      playUnlockFanfare();
    }
    flashStatus(`Generated "${generated.name}" tuned for fresh muscles!`);
  };

  // Routine Library & Manual Editor
  const handleSelectRoutine = (routine: WorkoutRoutine) => {
    store.setActiveRoutineId(routine.id);
    setDraft({
      ...routine,
      exercises: routine.exercises.map((e) => ({ ...e })),
    });
  };

  const handleCreateBlankRoutine = () => {
    const blank: WorkoutRoutine = {
      id: `custom-${Date.now()}`,
      name: 'My Custom Iron Split',
      description: 'Hand-crafted workout split for maximum consistency.',
      goal: preferences.goal,
      difficulty: preferences.difficulty,
      estimatedMinutes: 15,
      isUserCurated: true,
      createdAt: new Date().toISOString(),
      exercises: [
        {
          id: `item-${Date.now()}`,
          exerciseId: exercises[0]?.id ?? 'pushups',
          sets: 3,
          targetUnits: 12,
          restSeconds: 60,
        },
      ],
    };
    setDraft(blank);
    flashStatus('Drafted new routine — add exercises and click Save Routine.');
  };

  const handleSaveDraft = () => {
    if (!draft.name.trim()) {
      flashStatus('Please enter a routine name before saving.');
      return;
    }
    if (draft.exercises.length === 0) {
      flashStatus('Add at least one exercise before saving.');
      return;
    }
    const updated: WorkoutRoutine = {
      ...draft,
      name: draft.name.trim(),
      estimatedMinutes: estimateRoutineMinutes(draft.exercises, exercises),
      isUserCurated: true,
    };
    store.saveRoutine(updated);
    setDraft(updated);
    if (preferences.soundEffectsEnabled) {
      playRepChime(92);
    }
    flashStatus(`Saved "${updated.name}" to your Routine Library!`);
  };

  const handleDeleteRoutine = (id: string) => {
    if (routines.length <= 1) {
      flashStatus('Keep at least one routine in your library.');
      return;
    }
    store.deleteRoutine(id);
    const remaining = routines.filter((r) => r.id !== id);
    if (draft.id === id && remaining[0]) {
      setDraft({
        ...remaining[0],
        exercises: remaining[0].exercises.map((e) => ({ ...e })),
      });
    }
    flashStatus('Routine deleted.');
  };

  const updateItem = (
    idx: number,
    patch: Partial<RoutineExerciseItem>
  ) => {
    setDraft((prev) => {
      const nextItems = prev.exercises.map((item, i) =>
        i === idx ? { ...item, ...patch } : item
      );
      return {
        ...prev,
        exercises: nextItems,
        estimatedMinutes: estimateRoutineMinutes(nextItems, exercises),
      };
    });
  };

  const moveItem = (idx: number, direction: -1 | 1) => {
    const target = idx + direction;
    setDraft((prev) => {
      if (target < 0 || target >= prev.exercises.length) return prev;
      const copy = [...prev.exercises];
      const [moved] = copy.splice(idx, 1);
      copy.splice(target, 0, moved);
      return { ...prev, exercises: copy };
    });
  };

  const removeItem = (idx: number) => {
    setDraft((prev) => {
      const nextItems = prev.exercises.filter((_, i) => i !== idx);
      return {
        ...prev,
        exercises: nextItems,
        estimatedMinutes: estimateRoutineMinutes(nextItems, exercises),
      };
    });
  };

  const addExerciseToDraft = (ex: ExerciseDefinition) => {
    setDraft((prev) => {
      const nextItems: RoutineExerciseItem[] = [
        ...prev.exercises,
        {
          id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          exerciseId: ex.id,
          sets: 3,
          targetUnits:
            ex.trackingMode === 'hold_seconds'
              ? 35
              : Math.max(8, ex.defaultUnitsPerMinute),
          restSeconds: 60,
        },
      ];
      return {
        ...prev,
        exercises: nextItems,
        estimatedMinutes: estimateRoutineMinutes(nextItems, exercises),
      };
    });
    if (preferences.soundEffectsEnabled) {
      playRepChime(85);
    }
  };

  // JSON Export & Import
  const openExportModal = () => {
    setJsonText(exportRoutineToJson(draft));
    setJsonError(null);
    setCopiedJson(false);
    setJsonModalMode('export');
  };

  const openImportModal = () => {
    setJsonText('');
    setJsonError(null);
    setJsonModalMode('import');
  };

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(jsonText);
      setCopiedJson(true);
      window.setTimeout(() => setCopiedJson(false), 2000);
    } catch {
      // Fallback: user can copy directly from textarea
    }
  };

  const handleDownloadJson = () => {
    const blob = new Blob([jsonText], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${draft.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'routine'}.ironlock.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleConfirmImport = () => {
    const parsed = parseRoutineFromJson(jsonText);
    if (!parsed.ok) {
      setJsonError(parsed.error);
      return;
    }
    const importedRoutine: WorkoutRoutine = {
      ...parsed.routine,
      id: `imported-${Date.now()}`,
      estimatedMinutes: estimateRoutineMinutes(parsed.routine.exercises, exercises),
    };
    store.saveRoutine(importedRoutine);
    setDraft(importedRoutine);
    setJsonModalMode(null);
    if (preferences.soundEffectsEnabled) {
      playUnlockFanfare();
    }
    flashStatus(`Imported "${importedRoutine.name}"!`);
  };

  // Custom Exercise Creator submit
  const handleCreateCustomExercise = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customName.trim()) {
      setCustomError('Please give your custom exercise a name.');
      return;
    }
    if (customPrimary.length === 0) {
      setCustomError('Select at least one primary muscle group.');
      return;
    }
    if (customEquipment.length === 0) {
      setCustomError('Select at least one equipment type.');
      return;
    }

    const slug = customName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '');
    const id = `custom_${slug || 'move'}_${Date.now().toString(36)}`;

    const cues = customCuesText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);

    const newExercise: ExerciseDefinition = {
      id,
      name: customName.trim(),
      category: customCategory,
      primaryMuscles: customPrimary,
      secondaryMuscles: customSecondary.filter((m) => !customPrimary.includes(m)),
      equipment: customEquipment,
      difficulty: customDifficulty,
      trackingMode: customTracking,
      visionSupported: false,
      defaultUnitsPerMinute: Math.max(1, Math.round(customUnitsPerMin)),
      xpPerUnit: Math.max(1, Math.round(customXpPerUnit)),
      bossDamagePerUnit: Math.max(1, Math.round(customBossDmg)),
      formTips:
        cues.length > 0
          ? cues
          : ['Control the eccentric phase and keep full range of motion.'],
      description:
        customDescription.trim() ||
        `Custom ${customCategory} exercise targeting ${customPrimary
          .map((m) => MUSCLE_LABELS[m])
          .join(', ')}.`,
      isCustom: true,
    };

    store.addCustomExercise(newExercise);
    addExerciseToDraft(newExercise);
    setShowCustomModal(false);
    setCustomName('');
    setCustomDescription('');
    setCustomCuesText('');
    setCustomError(null);
    flashStatus(`Created custom exercise "${newExercise.name}" & added to routine!`);
  };

  const filteredCatalog = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    if (!q) return exercises;
    return exercises.filter(
      (ex) =>
        ex.name.toLowerCase().includes(q) ||
        ex.category.toLowerCase().includes(q) ||
        ex.primaryMuscles.some((m) => MUSCLE_LABELS[m].toLowerCase().includes(q)) ||
        ex.equipment.some((eq) => eq.toLowerCase().includes(q))
    );
  }, [exercises, catalogSearch]);

  // Estimate total screen time earned if user completes this routine
  const estimatedVaultYieldMinutes = useMemo(() => {
    let totalMin = 0;
    for (const item of draft.exercises) {
      const def = exercises.find((e) => e.id === item.exerciseId);
      const rate = state.vault.exchangeRates[item.exerciseId] ?? {
        unitsRequired: def?.defaultUnitsPerMinute ?? 10,
        minutesRewarded: 1,
      };
      if (rate.unitsRequired > 0) {
        totalMin += ((item.sets * item.targetUnits) / rate.unitsRequired) * rate.minutesRewarded;
      }
    }
    return Math.round(totalMin * 10) / 10;
  }, [draft.exercises, exercises, state.vault.exchangeRates]);

  return (
    <div className="space-y-5">
      {/* Studio Banner + Toast */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800/90 bg-slate-950/80 p-4 sm:p-5">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-400">
            <Sliders className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg sm:text-xl font-black text-white tracking-tight">
              Curate Lab — Custom Workout Studio
            </h2>
            <p className="text-xs sm:text-sm text-slate-400">
              Generate recovery-aware splits, hand-tune every set &amp; rest timer, or forge brand-new custom exercises.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowCustomModal(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 px-3.5 py-2 text-xs font-bold text-amber-300 transition-colors cursor-pointer"
          >
            <Plus className="h-4 w-4" /> New Custom Exercise
          </button>
          <button
            type="button"
            onClick={openImportModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 px-3 py-2 text-xs font-bold text-slate-200 transition-colors cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5" /> Import JSON
          </button>
          <button
            type="button"
            onClick={openExportModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 px-3 py-2 text-xs font-bold text-slate-200 transition-colors cursor-pointer"
          >
            <FileJson className="h-3.5 w-3.5" /> Export JSON
          </button>
        </div>
      </div>

      {statusMessage && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-4 py-2.5 text-xs sm:text-sm font-semibold text-emerald-200">
          <Sparkles className="h-4 w-4 shrink-0 text-emerald-400" />
          {statusMessage}
        </div>
      )}

      {/* SMART PERSONALIZATION CONTROLS */}
      <div className="rounded-2xl border border-emerald-500/25 bg-gradient-to-br from-slate-950 via-slate-900/95 to-emerald-950/20 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
              AI Recovery-Aware Generator
            </span>
            <h3 className="text-base font-extrabold text-white">
              Personalize Your Training Constraints
            </h3>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() =>
                store.updatePreferences({
                  voiceCoachEnabled: !preferences.voiceCoachEnabled,
                })
              }
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold cursor-pointer transition-colors ${
                preferences.voiceCoachEnabled
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                  : 'border-slate-700 bg-slate-900 text-slate-400'
              }`}
            >
              {preferences.voiceCoachEnabled ? (
                <Volume2 className="h-3.5 w-3.5" />
              ) : (
                <VolumeX className="h-3.5 w-3.5" />
              )}
              Voice Coach {preferences.voiceCoachEnabled ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={() =>
                store.updatePreferences({
                  soundEffectsEnabled: !preferences.soundEffectsEnabled,
                })
              }
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold cursor-pointer transition-colors ${
                preferences.soundEffectsEnabled
                  ? 'border-amber-500/40 bg-amber-500/15 text-amber-300'
                  : 'border-slate-700 bg-slate-900 text-slate-400'
              }`}
            >
              SFX {preferences.soundEffectsEnabled ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Goal + Difficulty + Duration */}
          <div className="lg:col-span-6 space-y-4">
            {/* Goal Pills */}
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
                Primary Goal
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {GOALS.map((g) => {
                  const active = preferences.goal === g.id;
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => store.updatePreferences({ goal: g.id })}
                      className={`rounded-xl border px-3 py-2 text-left transition-all cursor-pointer ${
                        active
                          ? 'border-emerald-400 bg-emerald-500/20 text-white shadow-[0_0_16px_rgba(16,185,129,0.18)]'
                          : 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      <div className="text-xs font-extrabold">{g.label}</div>
                      <div className="text-[10px] text-slate-400 mt-0.5">{g.sub}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Difficulty & Session Duration */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
                  Difficulty Level
                </label>
                <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-900/80 p-1 border border-slate-800">
                  {DIFFICULTIES.map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => store.updatePreferences({ difficulty: lvl })}
                      className={`rounded-lg py-1.5 text-xs font-bold capitalize transition-colors cursor-pointer ${
                        preferences.difficulty === lvl
                          ? 'bg-emerald-500 text-slate-950'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {lvl}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Session Duration
                  </label>
                  <span className="font-mono text-xs font-black text-emerald-400">
                    {preferences.sessionMinutes} min
                  </span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={60}
                  step={5}
                  value={preferences.sessionMinutes}
                  onChange={(e) =>
                    store.updatePreferences({ sessionMinutes: Number(e.target.value) })
                  }
                  className="w-full accent-emerald-500 cursor-pointer"
                />
                <div className="flex justify-between text-[10px] text-slate-500 mt-0.5">
                  <span>5m Quick</span>
                  <span>25m Standard</span>
                  <span>60m Titan</span>
                </div>
              </div>
            </div>
          </div>

          {/* Right: Equipment + Focus Muscles + Exclusions */}
          <div className="lg:col-span-6 space-y-4">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
                Available Equipment
              </label>
              <div className="flex flex-wrap gap-1.5">
                {EQUIPMENT_OPTIONS.map((eq) => {
                  const active = preferences.availableEquipment.includes(eq.id);
                  return (
                    <button
                      key={eq.id}
                      type="button"
                      onClick={() => toggleEquipment(eq.id)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                        active
                          ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                          : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {active && <Check className="h-3 w-3 text-emerald-400" />}
                      {eq.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
                Focus Muscles (live recovery dots)
              </label>
              <div className="flex flex-wrap gap-1.5">
                {MAJOR_MUSCLE_GROUPS.map((m) => {
                  const active = preferences.focusMuscles.includes(m);
                  const snap = recoveryByMuscle.get(m);
                  const dotColor = getRecoveryColor(snap?.status ?? 'fresh');
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => toggleFocusMuscle(m)}
                      className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-bold transition-all cursor-pointer ${
                        active
                          ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                          : 'border-slate-800 bg-slate-900/70 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: dotColor }}
                      />
                      {MUSCLE_LABELS[m]}
                      <span className="text-[10px] opacity-75">
                        {snap?.recoveryPercent ?? 100}%
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowExclusions((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 hover:text-slate-200 cursor-pointer"
              >
                <Ban className="h-3.5 w-3.5 text-red-400" />
                Excluded Exercises ({preferences.excludedExercises.length}){' '}
                {showExclusions ? '▲' : '▼'}
              </button>

              <button
                type="button"
                onClick={handleGenerateSmartSplit}
                className="inline-flex items-center gap-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs sm:text-sm px-4 py-2.5 shadow-[0_0_22px_rgba(16,185,129,0.35)] transition-all cursor-pointer"
              >
                <Wand2 className="h-4 w-4" />
                Generate Smart Curated Split
              </button>
            </div>

            {showExclusions && (
              <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-2.5 flex flex-wrap gap-1.5">
                {exercises.map((ex) => {
                  const excluded = preferences.excludedExercises.includes(ex.id);
                  return (
                    <button
                      key={ex.id}
                      type="button"
                      onClick={() => toggleExcludedExercise(ex.id)}
                      className={`rounded-md border px-2 py-1 text-[11px] font-semibold cursor-pointer ${
                        excluded
                          ? 'border-red-500/60 bg-red-500/20 text-red-300 line-through'
                          : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      {ex.name}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* MANUAL ROUTINE LIBRARY + EDITOR + CATALOG */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Left: Saved Routines Library */}
        <div className="xl:col-span-3 rounded-2xl border border-slate-800/90 bg-slate-950/75 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold text-white">
              Routine Library ({routines.length})
            </h3>
            <button
              type="button"
              onClick={handleCreateBlankRoutine}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 px-2 py-1 text-[11px] font-bold text-emerald-300 cursor-pointer"
            >
              <Plus className="h-3 w-3" /> New
            </button>
          </div>

          <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
            {routines.map((r) => {
              const selected = draft.id === r.id;
              return (
                <div
                  key={r.id}
                  onClick={() => handleSelectRoutine(r)}
                  className={`group rounded-xl border p-3 transition-all cursor-pointer ${
                    selected
                      ? 'border-emerald-500/60 bg-emerald-500/10'
                      : 'border-slate-800 bg-slate-900/50 hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-xs font-extrabold text-white">
                        {r.name}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        {r.exercises.length} moves • {r.estimatedMinutes}m •{' '}
                        <span className="capitalize">{r.goal.replace('_', ' ')}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeleteRoutine(r.id);
                      }}
                      aria-label={`Delete ${r.name}`}
                      className="opacity-60 hover:opacity-100 text-slate-400 hover:text-red-400 p-1 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Center: Active Routine Editor */}
        <div className="xl:col-span-6 rounded-2xl border border-slate-800/90 bg-slate-950/75 p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Manual Routine Editor
              </span>
              <div className="text-xs text-emerald-400 font-semibold mt-0.5">
                Est. {draft.estimatedMinutes} min • Unlocks ~{estimatedVaultYieldMinutes} min Screen Time
              </div>
            </div>
            <button
              type="button"
              onClick={handleSaveDraft}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs px-4 py-2 cursor-pointer transition-colors"
            >
              <Save className="h-3.5 w-3.5" /> Save Routine
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              value={draft.name}
              onChange={(e) => setDraft((p) => ({ ...p, name: e.target.value }))}
              placeholder="Routine name..."
              className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm font-bold text-white focus:border-emerald-500 focus:outline-none"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                value={draft.goal}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, goal: e.target.value as FitnessGoal }))
                }
                className="rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs font-bold text-slate-200 focus:border-emerald-500 focus:outline-none"
              >
                {GOALS.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.label}
                  </option>
                ))}
              </select>
              <select
                value={draft.difficulty}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    difficulty: e.target.value as DifficultyLevel,
                  }))
                }
                className="rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs font-bold text-slate-200 capitalize focus:border-emerald-500 focus:outline-none"
              >
                {DIFFICULTIES.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <input
            type="text"
            value={draft.description}
            onChange={(e) =>
              setDraft((p) => ({ ...p, description: e.target.value }))
            }
            placeholder="Short split description..."
            className="w-full rounded-xl border border-slate-800 bg-slate-900/70 px-3 py-2 text-xs text-slate-300 focus:border-emerald-500 focus:outline-none"
          />

          {/* Exercise Rows */}
          <div className="space-y-2.5">
            {draft.exercises.map((item, idx) => {
              const def = exercises.find((e) => e.id === item.exerciseId);
              const isHold = def?.trackingMode === 'hold_seconds';
              return (
                <div
                  key={item.id}
                  className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-800 font-mono text-xs font-bold text-slate-300">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-sm font-extrabold text-white">
                            {def?.name ?? item.exerciseId}
                          </span>
                          {def?.visionSupported && (
                            <span className="shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-400">
                              AI Vision
                            </span>
                          )}
                          {def?.isCustom && (
                            <span className="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                              Custom
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onLaunchExercise(item.exerciseId)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 px-2 py-1 text-[11px] font-bold text-emerald-300 cursor-pointer"
                      >
                        {def?.visionSupported ? (
                          <Camera className="h-3 w-3" />
                        ) : (
                          <Play className="h-3 w-3" />
                        )}
                        Launch
                      </button>
                      <button
                        type="button"
                        onClick={() => moveItem(idx, -1)}
                        disabled={idx === 0}
                        aria-label="Move exercise up"
                        className="rounded-md bg-slate-800 hover:bg-slate-700 disabled:opacity-30 p-1.5 text-slate-300 cursor-pointer"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveItem(idx, 1)}
                        disabled={idx === draft.exercises.length - 1}
                        aria-label="Move exercise down"
                        className="rounded-md bg-slate-800 hover:bg-slate-700 disabled:opacity-30 p-1.5 text-slate-300 cursor-pointer"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeItem(idx)}
                        aria-label="Remove exercise"
                        className="rounded-md bg-slate-800 hover:bg-red-500/20 p-1.5 text-slate-400 hover:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <label className="block">
                      <span className="text-[10px] font-bold uppercase text-slate-400">
                        Sets
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={12}
                        value={item.sets}
                        onChange={(e) =>
                          updateItem(idx, {
                            sets: Math.max(1, Math.min(12, Number(e.target.value) || 1)),
                          })
                        }
                        className="mt-0.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 font-mono text-xs font-bold text-white"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[10px] font-bold uppercase text-slate-400">
                        {isHold ? 'Target Sec' : 'Target Reps'}
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={300}
                        value={item.targetUnits}
                        onChange={(e) =>
                          updateItem(idx, {
                            targetUnits: Math.max(1, Number(e.target.value) || 1),
                          })
                        }
                        className="mt-0.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 font-mono text-xs font-bold text-white"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[10px] font-bold uppercase text-slate-400">
                        Rest (sec)
                      </span>
                      <input
                        type="number"
                        min={0}
                        max={300}
                        step={5}
                        value={item.restSeconds}
                        onChange={(e) =>
                          updateItem(idx, {
                            restSeconds: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        className="mt-0.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 font-mono text-xs font-bold text-white"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[10px] font-bold uppercase text-slate-400">
                        Weight (kg)
                      </span>
                      <input
                        type="number"
                        min={0}
                        max={400}
                        step={2.5}
                        value={item.targetWeightKg ?? 0}
                        onChange={(e) => {
                          const val = Number(e.target.value) || 0;
                          updateItem(idx, {
                            targetWeightKg: val > 0 ? val : undefined,
                          });
                        }}
                        className="mt-0.5 w-full rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 font-mono text-xs font-bold text-white"
                      />
                    </label>
                  </div>
                </div>
              );
            })}

            {draft.exercises.length === 0 && (
              <div className="rounded-xl border border-dashed border-slate-700 p-6 text-center text-xs text-slate-400">
                No exercises yet. Click <strong>+ Add</strong> from the Exercise Catalog on the right.
              </div>
            )}
          </div>
        </div>

        {/* Right: Exercise Catalog Picker */}
        <div className="xl:col-span-3 rounded-2xl border border-slate-800/90 bg-slate-950/75 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold text-white">
              Exercise Catalog ({exercises.length})
            </h3>
            <Dumbbell className="h-4 w-4 text-emerald-400" />
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-500" />
            <input
              type="text"
              value={catalogSearch}
              onChange={(e) => setCatalogSearch(e.target.value)}
              placeholder="Search muscle, move, gear..."
              className="w-full rounded-xl border border-slate-800 bg-slate-900 pl-8 pr-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
            />
          </div>

          <div className="space-y-2 max-h-[500px] overflow-y-auto pr-1">
            {filteredCatalog.map((ex) => (
              <div
                key={ex.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/60 p-2.5"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-xs font-bold text-slate-100">
                      {ex.name}
                    </span>
                    {ex.isCustom && (
                      <span className="rounded bg-amber-500/20 px-1 py-0.5 text-[9px] font-bold text-amber-300">
                        CUSTOM
                      </span>
                    )}
                  </div>
                  <div className="text-[10px] text-slate-400 truncate mt-0.5">
                    {ex.primaryMuscles.map((m) => MUSCLE_LABELS[m]).join(', ')} •{' '}
                    {ex.defaultUnitsPerMinute}
                    {ex.trackingMode === 'hold_seconds' ? 's' : 'r'}=1m
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => addExerciseToDraft(ex)}
                  className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-slate-800 hover:bg-emerald-500 hover:text-slate-950 px-2.5 py-1.5 text-[11px] font-bold text-emerald-300 transition-colors cursor-pointer"
                >
                  <Plus className="h-3 w-3" /> Add
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* JSON EXPORT / IMPORT MODAL */}
      {jsonModalMode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-xl rounded-2xl border border-slate-700 bg-slate-950 p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileJson className="h-5 w-5 text-emerald-400" />
                <h3 className="text-base font-extrabold text-white">
                  {jsonModalMode === 'export'
                    ? `Export "${draft.name}"`
                    : 'Import Routine JSON'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setJsonModalMode(null)}
                className="rounded-lg p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <textarea
              rows={12}
              value={jsonText}
              readOnly={jsonModalMode === 'export'}
              onChange={(e) => {
                setJsonText(e.target.value);
                setJsonError(null);
              }}
              placeholder='Paste IronLock routine JSON here...'
              className="w-full rounded-xl border border-slate-700 bg-slate-900 p-3 font-mono text-xs text-slate-200 focus:border-emerald-500 focus:outline-none"
            />

            {jsonError && (
              <div className="rounded-xl border border-red-500/40 bg-red-500/15 px-3 py-2 text-xs font-semibold text-red-300">
                {jsonError}
              </div>
            )}

            <div className="flex justify-end gap-2">
              {jsonModalMode === 'export' ? (
                <>
                  <button
                    type="button"
                    onClick={handleCopyJson}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 px-3.5 py-2 text-xs font-bold text-white cursor-pointer"
                  >
                    {copiedJson ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedJson ? 'Copied!' : 'Copy JSON'}
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadJson}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-3.5 py-2 text-xs font-black text-slate-950 cursor-pointer"
                  >
                    <Download className="h-3.5 w-3.5" /> Download .json
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={handleConfirmImport}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-black text-slate-950 cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5" /> Validate &amp; Import Routine
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* CUSTOM EXERCISE CREATOR MODAL */}
      {showCustomModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm overflow-y-auto">
          <div className="w-full max-w-2xl rounded-2xl border border-amber-500/40 bg-slate-950 p-5 shadow-2xl my-8">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Dumbbell className="h-5 w-5 text-amber-400" />
                <h3 className="text-base font-extrabold text-white">
                  Create Custom Exercise
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowCustomModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleCreateCustomExercise} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="sm:col-span-2 block">
                  <span className="text-xs font-bold text-slate-300">Exercise Name</span>
                  <input
                    type="text"
                    required
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                    placeholder="e.g. Kettlebell Swings, Diamond Push-Ups"
                    className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
                  />
                </label>

                <label className="block">
                  <span className="text-xs font-bold text-slate-300">Category</span>
                  <select
                    value={customCategory}
                    onChange={(e) =>
                      setCustomCategory(e.target.value as ExerciseDefinition['category'])
                    }
                    className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                  >
                    <option value="push">Push</option>
                    <option value="pull">Pull</option>
                    <option value="legs">Legs</option>
                    <option value="core">Core</option>
                    <option value="cardio">Cardio</option>
                    <option value="custom">Custom</option>
                  </select>
                </label>
              </div>

              {/* Primary Muscles */}
              <div>
                <span className="block text-xs font-bold text-slate-300 mb-1.5">
                  Primary Muscles
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {MAJOR_MUSCLE_GROUPS.map((m) => {
                    const active = customPrimary.includes(m);
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() =>
                          setCustomPrimary((prev) =>
                            prev.includes(m)
                              ? prev.filter((x) => x !== m)
                              : [...prev, m]
                          )
                        }
                        className={`rounded-lg border px-2.5 py-1 text-xs font-bold cursor-pointer ${
                          active
                            ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                            : 'border-slate-800 bg-slate-900 text-slate-400'
                        }`}
                      >
                        {MUSCLE_LABELS[m]}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Secondary Muscles */}
              <div>
                <span className="block text-xs font-bold text-slate-300 mb-1.5">
                  Secondary Muscles (optional)
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {MAJOR_MUSCLE_GROUPS.filter((m) => !customPrimary.includes(m)).map(
                    (m) => {
                      const active = customSecondary.includes(m);
                      return (
                        <button
                          key={m}
                          type="button"
                          onClick={() =>
                            setCustomSecondary((prev) =>
                              prev.includes(m)
                                ? prev.filter((x) => x !== m)
                                : [...prev, m]
                            )
                          }
                          className={`rounded-lg border px-2.5 py-1 text-xs font-bold cursor-pointer ${
                            active
                              ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                              : 'border-slate-800 bg-slate-900 text-slate-400'
                          }`}
                        >
                          {MUSCLE_LABELS[m]}
                        </button>
                      );
                    }
                  )}
                </div>
              </div>

              {/* Equipment */}
              <div>
                <span className="block text-xs font-bold text-slate-300 mb-1.5">
                  Required Equipment
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {EQUIPMENT_OPTIONS.map((eq) => {
                    const active = customEquipment.includes(eq.id);
                    return (
                      <button
                        key={eq.id}
                        type="button"
                        onClick={() =>
                          setCustomEquipment((prev) =>
                            prev.includes(eq.id)
                              ? prev.filter((x) => x !== eq.id)
                              : [...prev, eq.id]
                          )
                        }
                        className={`rounded-lg border px-2.5 py-1 text-xs font-bold cursor-pointer ${
                          active
                            ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                            : 'border-slate-800 bg-slate-900 text-slate-400'
                        }`}
                      >
                        {eq.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Tracking Mode, Difficulty, Economy & RPG Values */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <label className="block">
                  <span className="text-[11px] font-bold text-slate-300">Tracking</span>
                  <select
                    value={customTracking}
                    onChange={(e) => setCustomTracking(e.target.value as TrackingMode)}
                    className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs text-white"
                  >
                    <option value="reps">Reps</option>
                    <option value="hold_seconds">Hold Sec</option>
                  </select>
                </label>

                <label className="block">
                  <span className="text-[11px] font-bold text-slate-300">Difficulty</span>
                  <select
                    value={customDifficulty}
                    onChange={(e) =>
                      setCustomDifficulty(e.target.value as DifficultyLevel)
                    }
                    className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs text-white capitalize"
                  >
                    {DIFFICULTIES.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="text-[11px] font-bold text-emerald-300">
                    {customTracking === 'hold_seconds' ? 'Sec' : 'Reps'} = 1 Min
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={300}
                    value={customUnitsPerMin}
                    onChange={(e) => setCustomUnitsPerMin(Number(e.target.value) || 1)}
                    className="mt-1 w-full rounded-xl border border-emerald-500/40 bg-slate-900 px-2.5 py-2 font-mono text-xs font-bold text-white"
                  />
                </label>

                <label className="block">
                  <span className="text-[11px] font-bold text-slate-300">XP / Unit</span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={customXpPerUnit}
                    onChange={(e) => setCustomXpPerUnit(Number(e.target.value) || 1)}
                    className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-2 font-mono text-xs font-bold text-white"
                  />
                </label>

                <label className="block">
                  <span className="text-[11px] font-bold text-slate-300">Boss DMG</span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={customBossDmg}
                    onChange={(e) => setCustomBossDmg(Number(e.target.value) || 1)}
                    className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-900 px-2.5 py-2 font-mono text-xs font-bold text-white"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-xs font-bold text-slate-300">Description</span>
                  <textarea
                    rows={2}
                    value={customDescription}
                    onChange={(e) => setCustomDescription(e.target.value)}
                    placeholder="What makes this move great?"
                    className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                  />
                </label>

                <label className="block">
                  <span className="text-xs font-bold text-slate-300">
                    Form Cues (one per line)
                  </span>
                  <textarea
                    rows={2}
                    value={customCuesText}
                    onChange={(e) => setCustomCuesText(e.target.value)}
                    placeholder={'Brace core throughout\nLock out cleanly at top'}
                    className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                  />
                </label>
              </div>

              {customError && (
                <div className="rounded-xl border border-red-500/40 bg-red-500/15 px-3 py-2 text-xs font-semibold text-red-300">
                  {customError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCustomModal(false)}
                  className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-bold text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 px-4 py-2 text-xs font-black text-slate-950 cursor-pointer"
                >
                  <Plus className="h-4 w-4" /> Save Custom Exercise
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
