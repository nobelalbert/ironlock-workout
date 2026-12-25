import React, { useMemo, useState } from 'react';
import { Activity, Camera, Dumbbell, Filter, Sparkles, Zap } from 'lucide-react';
import type {
  ExerciseDefinition,
  MuscleGroup,
  MuscleRecoverySnapshot,
} from '../types/ironlock';
import {
  MAJOR_MUSCLE_GROUPS,
  MUSCLE_LABELS,
  getRecoveryColor,
} from '../engine/muscleRecovery';

export interface MuscleHeatmapProps {
  snapshots: MuscleRecoverySnapshot[];
  exercises: ExerciseDefinition[];
  onSelectMuscle?: (muscle: MuscleGroup) => void;
  onLaunchExercise?: (exerciseId: string) => void;
  compact?: boolean;
}

function formatLastTrained(hoursAgo: number | null): string {
  if (hoursAgo === null) return 'Never trained — 100% ready';
  if (hoursAgo < 1) return `Trained ${Math.max(1, Math.round(hoursAgo * 60))}m ago`;
  if (hoursAgo < 24) return `Trained ${hoursAgo.toFixed(1)}h ago`;
  const days = Math.floor(hoursAgo / 24);
  const remHours = Math.round(hoursAgo % 24);
  return remHours > 0 ? `Trained ${days}d ${remHours}h ago` : `Trained ${days}d ago`;
}

export const MuscleHeatmap: React.FC<MuscleHeatmapProps> = ({
  snapshots,
  exercises,
  onSelectMuscle,
  onLaunchExercise,
  compact = false,
}) => {
  const [selectedMuscle, setSelectedMuscle] = useState<MuscleGroup>('chest');
  const [hoveredMuscle, setHoveredMuscle] = useState<MuscleGroup | null>(null);

  const snapshotMap = useMemo(() => {
    const map = new Map<MuscleGroup, MuscleRecoverySnapshot>();
    for (const s of snapshots) {
      map.set(s.muscle, s);
    }
    return map;
  }, [snapshots]);

  const activeMuscle = hoveredMuscle ?? selectedMuscle;
  const activeSnapshot = snapshotMap.get(activeMuscle) ?? {
    muscle: activeMuscle,
    recoveryPercent: 100,
    lastTrainedHoursAgo: null,
    status: 'fresh' as const,
  };

  const matchingExercises = useMemo(() => {
    return exercises
      .filter(
        (ex) =>
          ex.primaryMuscles.includes(activeMuscle) ||
          ex.secondaryMuscles.includes(activeMuscle)
      )
      .sort((a, b) => {
        const aPrimary = a.primaryMuscles.includes(activeMuscle) ? 1 : 0;
        const bPrimary = b.primaryMuscles.includes(activeMuscle) ? 1 : 0;
        if (bPrimary !== aPrimary) return bPrimary - aPrimary;
        return Number(b.visionSupported) - Number(a.visionSupported);
      });
  }, [exercises, activeMuscle]);

  const fillFor = (muscle: MuscleGroup) => {
    const snap = snapshotMap.get(muscle);
    const color = getRecoveryColor(snap?.status ?? 'fresh');
    const isActive = activeMuscle === muscle;
    return {
      fill: color,
      fillOpacity: isActive ? 0.92 : 0.65,
      stroke: isActive ? '#ffffff' : color,
      strokeWidth: isActive ? 2.2 : 1,
    };
  };

  const interactiveProps = (muscle: MuscleGroup) => ({
    role: 'button' as const,
    tabIndex: 0,
    'aria-label': `${MUSCLE_LABELS[muscle]} recovery ${snapshotMap.get(muscle)?.recoveryPercent ?? 100}%`,
    className: 'cursor-pointer transition-all duration-200 outline-none',
    onMouseEnter: () => setHoveredMuscle(muscle),
    onMouseLeave: () => setHoveredMuscle(null),
    onClick: () => setSelectedMuscle(muscle),
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        setSelectedMuscle(muscle);
      }
    },
  });

  const activeColor = getRecoveryColor(activeSnapshot.status);
  const freshCount = snapshots.filter((s) => s.status === 'fresh').length;

  return (
    <div className="rounded-2xl border border-slate-800/90 bg-slate-950/75 p-4 sm:p-5 backdrop-blur-md">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400">
            <Activity className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-sm sm:text-base font-bold text-slate-100 tracking-tight">
              Muscle Recovery Heatmap
            </h3>
            <p className="text-xs text-slate-400">
              {freshCount}/10 muscle groups fresh • Hover or tap any group
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 text-[11px] font-medium text-slate-300">
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 shadow-[0_0_8px_#10b981]" />
            Fresh 85%+
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-500 shadow-[0_0_8px_#f59e0b]" />
            50–84%
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-red-500 shadow-[0_0_8px_#ef4444]" />
            &lt;50%
          </span>
        </div>
      </div>

      <div
        className={`grid gap-4 ${
          compact ? 'grid-cols-1 lg:grid-cols-12' : 'grid-cols-1 md:grid-cols-12'
        }`}
      >
        {/* Dual SVG Body Views */}
        <div className="md:col-span-7 lg:col-span-7 grid grid-cols-2 gap-3 rounded-xl border border-slate-800/80 bg-slate-900/50 p-3">
          {/* FRONT VIEW */}
          <div className="flex flex-col items-center">
            <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-1">
              Front View
            </span>
            <svg
              viewBox="0 0 180 330"
              className="w-full max-w-[165px] h-auto drop-shadow-[0_0_18px_rgba(15,23,42,0.85)]"
            >
              {/* Athletic Silhouette Base */}
              <g fill="#161d2b" stroke="#334155" strokeWidth="1.2">
                {/* Head & Neck */}
                <circle cx="90" cy="28" r="16" />
                <rect x="82" y="44" width="16" height="12" rx="4" />
                {/* Torso frame */}
                <path d="M56,60 C64,54 116,54 124,60 L118,162 L62,162 Z" />
                {/* Arms silhouette */}
                <path d="M55,64 L34,116 L28,166 L41,168 L48,122 L60,82 Z" />
                <path d="M125,64 L146,116 L152,166 L139,168 L132,122 L120,82 Z" />
                {/* Legs silhouette */}
                <path d="M62,162 L88,162 L85,244 L80,316 L64,316 L60,244 Z" />
                <path d="M92,162 L118,162 L120,244 L116,316 L100,316 L95,244 Z" />
              </g>

              {/* Shoulders (Front Delts) */}
              <g {...interactiveProps('shoulders')}>
                <ellipse cx="52" cy="72" rx="13" ry="15" {...fillFor('shoulders')} />
                <ellipse cx="128" cy="72" rx="13" ry="15" {...fillFor('shoulders')} />
              </g>

              {/* Chest (Pecs) */}
              <g {...interactiveProps('chest')}>
                <path
                  d="M61,66 Q75,62 88,70 L88,97 Q73,103 60,92 Z"
                  {...fillFor('chest')}
                />
                <path
                  d="M119,66 Q105,62 92,70 L92,97 Q107,103 120,92 Z"
                  {...fillFor('chest')}
                />
              </g>

              {/* Biceps */}
              <g {...interactiveProps('biceps')}>
                <ellipse
                  cx="43"
                  cy="104"
                  rx="8.5"
                  ry="18"
                  transform="rotate(11 43 104)"
                  {...fillFor('biceps')}
                />
                <ellipse
                  cx="137"
                  cy="104"
                  rx="8.5"
                  ry="18"
                  transform="rotate(-11 137 104)"
                  {...fillFor('biceps')}
                />
              </g>

              {/* Core (Abs & Obliques) */}
              <g {...interactiveProps('core')}>
                <rect x="74" y="102" width="14" height="14" rx="4" {...fillFor('core')} />
                <rect x="92" y="102" width="14" height="14" rx="4" {...fillFor('core')} />
                <rect x="74" y="119" width="14" height="14" rx="4" {...fillFor('core')} />
                <rect x="92" y="119" width="14" height="14" rx="4" {...fillFor('core')} />
                <rect x="76" y="136" width="12" height="16" rx="4" {...fillFor('core')} />
                <rect x="92" y="136" width="12" height="16" rx="4" {...fillFor('core')} />
              </g>

              {/* Quads */}
              <g {...interactiveProps('quads')}>
                <path
                  d="M63,168 L86,168 L83,234 Q72,240 62,232 Z"
                  {...fillFor('quads')}
                />
                <path
                  d="M94,168 L117,168 L118,232 Q108,240 97,234 Z"
                  {...fillFor('quads')}
                />
              </g>

              {/* Calves (Front outer tibia/gastroc hint) */}
              <g {...interactiveProps('calves')}>
                <ellipse cx="69" cy="276" rx="8" ry="23" {...fillFor('calves')} />
                <ellipse cx="111" cy="276" rx="8" ry="23" {...fillFor('calves')} />
              </g>
            </svg>
          </div>

          {/* BACK VIEW */}
          <div className="flex flex-col items-center">
            <span className="text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-1">
              Back View
            </span>
            <svg
              viewBox="0 0 180 330"
              className="w-full max-w-[165px] h-auto drop-shadow-[0_0_18px_rgba(15,23,42,0.85)]"
            >
              {/* Athletic Silhouette Base */}
              <g fill="#161d2b" stroke="#334155" strokeWidth="1.2">
                <circle cx="90" cy="28" r="16" />
                <rect x="82" y="44" width="16" height="12" rx="4" />
                <path d="M56,60 C64,54 116,54 124,60 L118,162 L62,162 Z" />
                <path d="M55,64 L34,116 L28,166 L41,168 L48,122 L60,82 Z" />
                <path d="M125,64 L146,116 L152,166 L139,168 L132,122 L120,82 Z" />
                <path d="M62,162 L88,162 L85,244 L80,316 L64,316 L60,244 Z" />
                <path d="M92,162 L118,162 L120,244 L116,316 L100,316 L95,244 Z" />
              </g>

              {/* Rear Shoulders */}
              <g {...interactiveProps('shoulders')}>
                <ellipse cx="52" cy="72" rx="12" ry="14" {...fillFor('shoulders')} />
                <ellipse cx="128" cy="72" rx="12" ry="14" {...fillFor('shoulders')} />
              </g>

              {/* Back (Traps + Lats + Mid-Back) */}
              <g {...interactiveProps('back')}>
                <path
                  d="M72,56 L108,56 L120,76 L111,134 L90,142 L69,134 L60,76 Z"
                  {...fillFor('back')}
                />
              </g>

              {/* Triceps */}
              <g {...interactiveProps('triceps')}>
                <ellipse
                  cx="43"
                  cy="104"
                  rx="8.5"
                  ry="19"
                  transform="rotate(11 43 104)"
                  {...fillFor('triceps')}
                />
                <ellipse
                  cx="137"
                  cy="104"
                  rx="8.5"
                  ry="19"
                  transform="rotate(-11 137 104)"
                  {...fillFor('triceps')}
                />
              </g>

              {/* Glutes */}
              <g {...interactiveProps('glutes')}>
                <ellipse cx="75" cy="166" rx="15" ry="18" {...fillFor('glutes')} />
                <ellipse cx="105" cy="166" rx="15" ry="18" {...fillFor('glutes')} />
              </g>

              {/* Hamstrings */}
              <g {...interactiveProps('hamstrings')}>
                <path
                  d="M64,186 L86,186 L83,240 L64,238 Z"
                  {...fillFor('hamstrings')}
                />
                <path
                  d="M94,186 L116,186 L116,238 L97,240 Z"
                  {...fillFor('hamstrings')}
                />
              </g>

              {/* Calves (Gastrocnemius) */}
              <g {...interactiveProps('calves')}>
                <ellipse cx="72" cy="274" rx="10" ry="25" {...fillFor('calves')} />
                <ellipse cx="108" cy="274" rx="10" ry="25" {...fillFor('calves')} />
              </g>
            </svg>
          </div>
        </div>

        {/* Muscle Inspector Panel */}
        <div className="md:col-span-5 lg:col-span-5 flex flex-col justify-between gap-3 rounded-xl border border-slate-800/80 bg-slate-900/60 p-3.5">
          <div>
            <div className="flex items-start justify-between gap-2">
              <div>
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Selected Muscle Group
                </span>
                <h4 className="text-lg font-extrabold text-white mt-0.5">
                  {MUSCLE_LABELS[activeMuscle]}
                </h4>
              </div>
              <span
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold border"
                style={{
                  color: activeColor,
                  borderColor: `${activeColor}55`,
                  backgroundColor: `${activeColor}1a`,
                }}
              >
                {activeSnapshot.recoveryPercent}%{' '}
                {activeSnapshot.status === 'fresh'
                  ? 'Fresh'
                  : activeSnapshot.status === 'recovering'
                  ? 'Recovering'
                  : 'Fatigued'}
              </span>
            </div>

            {/* Recovery Progress Bar */}
            <div className="mt-3">
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${activeSnapshot.recoveryPercent}%`,
                    backgroundColor: activeColor,
                    boxShadow: `0 0 12px ${activeColor}`,
                  }}
                />
              </div>
              <p className="mt-1.5 text-xs text-slate-400">
                {formatLastTrained(activeSnapshot.lastTrainedHoursAgo)}
              </p>
            </div>

            {/* Matching Exercises */}
            <div className="mt-3.5">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Target Exercises ({matchingExercises.length})
                </span>
                {onSelectMuscle && (
                  <button
                    type="button"
                    onClick={() => onSelectMuscle(activeMuscle)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400 hover:text-emerald-300 transition-colors cursor-pointer"
                  >
                    <Filter className="h-3 w-3" />
                    Curate Focus
                  </button>
                )}
              </div>

              <div className="space-y-1.5 max-h-[155px] overflow-y-auto pr-1">
                {matchingExercises.slice(0, 4).map((ex) => {
                  const isPrimary = ex.primaryMuscles.includes(activeMuscle);
                  return (
                    <div
                      key={ex.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-slate-950/70 px-2.5 py-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-xs font-semibold text-slate-100">
                            {ex.name}
                          </span>
                          {ex.visionSupported && (
                            <span className="shrink-0 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-400">
                              AI Cam
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] text-slate-400">
                          {isPrimary ? 'Primary target' : 'Secondary synergy'} •{' '}
                          {ex.defaultUnitsPerMinute}{' '}
                          {ex.trackingMode === 'hold_seconds' ? 'sec' : 'reps'} = 1m
                        </span>
                      </div>
                      {onLaunchExercise && (
                        <button
                          type="button"
                          onClick={() => onLaunchExercise(ex.id)}
                          className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 px-2.5 py-1.5 text-[11px] font-bold text-emerald-300 transition-colors cursor-pointer"
                        >
                          {ex.visionSupported ? (
                            <>
                              <Camera className="h-3 w-3" /> Train
                            </>
                          ) : (
                            <>
                              <Dumbbell className="h-3 w-3" /> Log
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  );
                })}
                {matchingExercises.length === 0 && (
                  <p className="text-xs text-slate-500 italic py-2">
                    Add a custom exercise targeting {MUSCLE_LABELS[activeMuscle]} in Curate Lab.
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* All 10 Muscle Quick Selector Pills */}
          <div className="pt-2 border-t border-slate-800/80">
            <div className="flex flex-wrap gap-1.5">
              {MAJOR_MUSCLE_GROUPS.map((m) => {
                const snap = snapshotMap.get(m);
                const pct = snap?.recoveryPercent ?? 100;
                const color = getRecoveryColor(snap?.status ?? 'fresh');
                const isSel = activeMuscle === m;
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setSelectedMuscle(m)}
                    onMouseEnter={() => setHoveredMuscle(m)}
                    onMouseLeave={() => setHoveredMuscle(null)}
                    className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold transition-all cursor-pointer border ${
                      isSel
                        ? 'bg-slate-800 text-white border-slate-500'
                        : 'bg-slate-950/60 text-slate-400 border-slate-800 hover:text-slate-200'
                    }`}
                  >
                    <span
                      className="h-1.5 w-1.5 rounded-full"
                      style={{ backgroundColor: color }}
                    />
                    {MUSCLE_LABELS[m]}
                    <span className="text-[10px] opacity-75">{pct}%</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Fresh Recommendation Footer */}
      {!compact && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-3 py-2 text-xs text-slate-300">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-emerald-400 shrink-0" />
            <span>
              <strong className="text-emerald-300">Fitbod-Style Tip:</strong>{' '}
              {activeSnapshot.status === 'fatigued'
                ? `${MUSCLE_LABELS[activeMuscle]} is recovering (${activeSnapshot.recoveryPercent}%). Hit a fresh muscle group today for peak output.`
                : `${MUSCLE_LABELS[activeMuscle]} is primed at ${activeSnapshot.recoveryPercent}% recovery — great time for a PR!`}
            </span>
          </div>
          {onSelectMuscle && (
            <button
              type="button"
              onClick={() => onSelectMuscle(activeMuscle)}
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 px-2.5 py-1 text-[11px] font-bold text-emerald-300 transition-colors cursor-pointer"
            >
              <Zap className="h-3 w-3" /> Build {MUSCLE_LABELS[activeMuscle]} Split
            </button>
          )}
        </div>
      )}
    </div>
  );
};
