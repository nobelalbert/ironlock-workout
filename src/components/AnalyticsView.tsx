import React, { useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Camera,
  Clock,
  Filter,
  Medal,
  Search,
  Sparkles,
  Swords,
  TrendingUp,
  Trophy,
  Zap,
} from 'lucide-react';
import type { IronLockStore } from '../store/useIronLockStore';

export interface AnalyticsViewProps {
  store: IronLockStore;
}

interface DayBucket {
  dateKey: string;
  label: string;
  volumeUnits: number;
  earnedMinutes: number;
  spentMinutes: number;
  xpEarned: number;
  sessions: number;
}

interface PersonalRecordEntry {
  exerciseId: string;
  exerciseName: string;
  bestUnits: number;
  bestFormScore: number;
  maxWeightKg: number;
  totalUnits: number;
  sessions: number;
  trackingMode: 'reps' | 'hold_seconds';
  achievedAt: string;
}

function getLast7Days(): { key: string; label: string }[] {
  const days: { key: string; label: string }[] = [];
  const now = new Date();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    const key = d.toISOString().slice(0, 10);
    const label = d.toLocaleDateString(undefined, { weekday: 'short' });
    days.push({ key, label });
  }
  return days;
}

function formatDateTime(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  return new Date(ms).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({ store }) => {
  const { logs, exercises, vault } = store.state;
  const exerciseMap = useMemo(
    () => new Map(exercises.map((e) => [e.id, e])),
    [exercises]
  );

  // Filters for History Log
  const [filterExerciseId, setFilterExerciseId] = useState<string>('all');
  const [visionOnly, setVisionOnly] = useState<boolean>(false);
  const [prOnly, setPrOnly] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [hoveredDayIdx, setHoveredDayIdx] = useState<number | null>(null);
  const [hoveredFormIdx, setHoveredFormIdx] = useState<number | null>(null);

  // 1. KPI Summary
  const summary = useMemo(() => {
    const totalSessions = logs.length;
    const totalUnits = logs.reduce((acc, l) => acc + l.totalUnits, 0);
    const avgForm =
      totalSessions > 0
        ? Math.round(
            logs.reduce((acc, l) => acc + l.avgFormScore, 0) / totalSessions
          )
        : 0;
    const totalBossDmg = logs.reduce((acc, l) => acc + l.bossDamageDealt, 0);
    const totalEarnedMinutes = Math.round(
      logs.reduce((acc, l) => acc + l.screenSecondsEarned, 0) / 60
    );
    const visionVerifiedCount = logs.filter((l) =>
      l.sets.some((s) => s.verifiedByVision)
    ).length;

    return {
      totalSessions,
      totalUnits,
      avgForm,
      totalBossDmg,
      totalEarnedMinutes,
      visionVerifiedCount,
    };
  }, [logs]);

  // 2. 7-Day Workout Volume & Screen-Time Earned vs Spent
  const dailyBuckets: DayBucket[] = useMemo(() => {
    const days = getLast7Days();
    const todayKey = days[days.length - 1].key;

    return days.map(({ key, label }) => {
      const matching = logs.filter((l) => l.date.slice(0, 10) === key);
      const volumeUnits = matching.reduce((s, l) => s + l.totalUnits, 0);
      const loggedEarnedMin =
        matching.reduce((s, l) => s + l.screenSecondsEarned, 0) / 60;
      const xpEarned = matching.reduce((s, l) => s + l.xpEarned, 0);

      // Blend today's live vault counters so Screen-Time Earned vs Spent reflects real usage immediately
      const earnedMinutes =
        key === todayKey
          ? Math.max(
              Math.round(loggedEarnedMin * 10) / 10,
              Math.round((vault.earnedTodaySeconds / 60) * 10) / 10
            )
          : Math.round(loggedEarnedMin * 10) / 10;

      const spentMinutes =
        key === todayKey
          ? Math.round((vault.spentTodaySeconds / 60) * 10) / 10
          : 0;

      return {
        dateKey: key,
        label,
        volumeUnits,
        earnedMinutes,
        spentMinutes,
        xpEarned,
        sessions: matching.length,
      };
    });
  }, [logs, vault.earnedTodaySeconds, vault.spentTodaySeconds]);

  // 3. AI Form Efficiency Trend (oldest -> newest, last 14 sets)
  const formTrendPoints = useMemo(() => {
    return [...logs]
      .slice(0, 14)
      .reverse()
      .map((l, idx) => ({
        index: idx,
        id: l.id,
        exerciseName: l.exerciseName,
        score: Math.max(0, Math.min(100, Math.round(l.avgFormScore))),
        date: l.date,
        verified: l.sets.some((s) => s.verifiedByVision),
      }));
  }, [logs]);

  // 4. Personal Records Trophy Board
  const personalRecords: PersonalRecordEntry[] = useMemo(() => {
    const map = new Map<string, PersonalRecordEntry>();
    for (const log of logs) {
      const def = exerciseMap.get(log.exerciseId);
      const maxSetWeight = log.sets.reduce(
        (m, s) => Math.max(m, s.weightKg || 0),
        0
      );
      const existing = map.get(log.exerciseId);
      if (!existing) {
        map.set(log.exerciseId, {
          exerciseId: log.exerciseId,
          exerciseName: def?.name ?? log.exerciseName,
          bestUnits: log.totalUnits,
          bestFormScore: log.avgFormScore,
          maxWeightKg: maxSetWeight,
          totalUnits: log.totalUnits,
          sessions: 1,
          trackingMode: def?.trackingMode ?? 'reps',
          achievedAt: log.date,
        });
      } else {
        const isBetterUnits = log.totalUnits > existing.bestUnits;
        map.set(log.exerciseId, {
          ...existing,
          bestUnits: Math.max(existing.bestUnits, log.totalUnits),
          bestFormScore: Math.max(existing.bestFormScore, log.avgFormScore),
          maxWeightKg: Math.max(existing.maxWeightKg, maxSetWeight),
          totalUnits: existing.totalUnits + log.totalUnits,
          sessions: existing.sessions + 1,
          achievedAt: isBetterUnits ? log.date : existing.achievedAt,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.totalUnits - a.totalUnits);
  }, [logs, exerciseMap]);

  // 5. Filtered History Logs
  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return logs.filter((log) => {
      if (filterExerciseId !== 'all' && log.exerciseId !== filterExerciseId) {
        return false;
      }
      if (visionOnly && !log.sets.some((s) => s.verifiedByVision)) {
        return false;
      }
      if (prOnly && !log.isPersonalRecord) {
        return false;
      }
      if (
        q &&
        !log.exerciseName.toLowerCase().includes(q) &&
        !log.routineName.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [logs, filterExerciseId, visionOnly, prOnly, searchQuery]);

  // Chart Scaling
  const maxVolume = Math.max(20, ...dailyBuckets.map((d) => d.volumeUnits));
  const maxMinutes = Math.max(
    5,
    ...dailyBuckets.map((d) => Math.max(d.earnedMinutes, d.spentMinutes))
  );

  const activeDay =
    hoveredDayIdx !== null
      ? dailyBuckets[hoveredDayIdx]
      : dailyBuckets[dailyBuckets.length - 1];

  const activeFormNode =
    hoveredFormIdx !== null
      ? formTrendPoints[hoveredFormIdx]
      : formTrendPoints[formTrendPoints.length - 1] ?? null;

  // SVG Line Chart coords for AI Form Trend
  const chartW = 460;
  const chartH = 170;
  const padX = 28;
  const padY = 18;
  const plotW = chartW - padX * 2;
  const plotH = chartH - padY * 2;

  const formCoords = formTrendPoints.map((pt, i) => {
    const x =
      formTrendPoints.length === 1
        ? padX + plotW / 2
        : padX + (i / (formTrendPoints.length - 1)) * plotW;
    const y = padY + (1 - pt.score / 100) * plotH;
    return { ...pt, x, y };
  });

  const linePath = formCoords
    .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
  const areaPath =
    formCoords.length > 0
      ? `${linePath} L ${formCoords[formCoords.length - 1].x.toFixed(1)} ${(padY + plotH).toFixed(1)} L ${formCoords[0].x.toFixed(1)} ${(padY + plotH).toFixed(1)} Z`
      : '';

  const minCreditLineY =
    padY + (1 - vault.minFormScoreForCredit / 100) * plotH;

  return (
    <div className="space-y-5">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          {
            label: 'Total Volume',
            value: summary.totalUnits.toLocaleString(),
            sub: `${summary.totalSessions} sets logged`,
            icon: <BarChart3 className="h-4 w-4 text-emerald-400" />,
          },
          {
            label: 'Avg AI Form',
            value: summary.totalSessions > 0 ? `${summary.avgForm}%` : '—',
            sub: `${summary.visionVerifiedCount} Vision-verified`,
            icon: <Sparkles className="h-4 w-4 text-teal-400" />,
          },
          {
            label: 'Time Earned',
            value: `${Math.max(summary.totalEarnedMinutes, Math.round(vault.earnedTodaySeconds / 60))}m`,
            sub: `Spent ${Math.round(vault.spentTodaySeconds / 60)}m today`,
            icon: <Clock className="h-4 w-4 text-amber-400" />,
          },
          {
            label: 'Boss Damage',
            value: summary.totalBossDmg.toLocaleString(),
            sub: `${store.state.gamification.boss.defeatedCount} bosses slain`,
            icon: <Swords className="h-4 w-4 text-red-400" />,
          },
          {
            label: 'PRs Tracked',
            value: String(personalRecords.length),
            sub: 'Exercises mastered',
            icon: <Trophy className="h-4 w-4 text-amber-300" />,
          },
        ].map((card) => (
          <div
            key={card.label}
            className="rounded-2xl border border-slate-800/90 bg-slate-950/75 p-4"
          >
            <div className="flex items-center justify-between text-xs font-semibold text-slate-400">
              <span>{card.label}</span>
              {card.icon}
            </div>
            <div className="mt-2 font-mono text-2xl font-black text-white">
              {card.value}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">{card.sub}</div>
          </div>
        ))}
      </div>

      {/* CHARTS ROW: 7-Day Volume & Screen-Time + AI Form Efficiency Trend */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* 7-Day Volume & Screen Time Earned vs Spent */}
        <div className="xl:col-span-7 rounded-2xl border border-slate-800/90 bg-slate-950/75 p-5">
          <div className="flex flex-wrap items-start justify-between gap-2 mb-4">
            <div>
              <div className="flex items-center gap-2">
                <Activity className="h-4 w-4 text-emerald-400" />
                <h3 className="text-sm sm:text-base font-extrabold text-white">
                  7-Day Volume &amp; Screen-Time Economy
                </h3>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                {activeDay.label} ({activeDay.dateKey}):{' '}
                <strong className="text-emerald-300">{activeDay.volumeUnits} units</strong> •{' '}
                <strong className="text-amber-300">+{activeDay.earnedMinutes}m earned</strong> •{' '}
                <strong className="text-rose-300">-{activeDay.spentMinutes}m spent</strong>
              </p>
            </div>

            <div className="flex items-center gap-3 text-[11px] text-slate-300">
              <span className="flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" /> Volume
              </span>
              <span className="flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm bg-amber-400" /> Earned (m)
              </span>
              <span className="flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-sm bg-rose-500" /> Spent (m)
              </span>
            </div>
          </div>

          <svg viewBox="0 0 500 190" className="w-full h-auto overflow-visible">
            {/* Horizontal grid lines */}
            {[0, 0.25, 0.5, 0.75, 1].map((t) => {
              const y = 20 + t * 135;
              return (
                <line
                  key={t}
                  x1="20"
                  y1={y}
                  x2="485"
                  y2={y}
                  stroke="#1e293b"
                  strokeDasharray="3 4"
                  strokeWidth="1"
                />
              );
            })}

            {dailyBuckets.map((day, idx) => {
              const groupX = 32 + idx * 65;
              const volH = Math.max(day.volumeUnits > 0 ? 4 : 0, (day.volumeUnits / maxVolume) * 130);
              const earnedH = Math.max(day.earnedMinutes > 0 ? 4 : 0, (day.earnedMinutes / maxMinutes) * 130);
              const spentH = Math.max(day.spentMinutes > 0 ? 4 : 0, (day.spentMinutes / maxMinutes) * 130);
              const isHighlighted = hoveredDayIdx === idx;

              return (
                <g
                  key={day.dateKey}
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredDayIdx(idx)}
                  onMouseLeave={() => setHoveredDayIdx(null)}
                >
                  {isHighlighted && (
                    <rect
                      x={groupX - 6}
                      y={14}
                      width={52}
                      height={146}
                      rx={8}
                      fill="#1e293b"
                      fillOpacity={0.45}
                    />
                  )}

                  {/* Volume bar */}
                  <rect
                    x={groupX}
                    y={155 - volH}
                    width={12}
                    height={volH}
                    rx={3}
                    fill="#10b981"
                    fillOpacity={isHighlighted ? 1 : 0.85}
                  />
                  {/* Earned minutes bar */}
                  <rect
                    x={groupX + 14}
                    y={155 - earnedH}
                    width={12}
                    height={earnedH}
                    rx={3}
                    fill="#f59e0b"
                    fillOpacity={isHighlighted ? 1 : 0.85}
                  />
                  {/* Spent minutes bar */}
                  <rect
                    x={groupX + 28}
                    y={155 - spentH}
                    width={12}
                    height={spentH}
                    rx={3}
                    fill="#ef4444"
                    fillOpacity={isHighlighted ? 1 : 0.85}
                  />

                  <text
                    x={groupX + 20}
                    y={176}
                    textAnchor="middle"
                    fill={isHighlighted ? '#f8fafc' : '#94a3b8'}
                    fontSize="11"
                    fontWeight="600"
                  >
                    {day.label}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* AI Form Efficiency Score Trend */}
        <div className="xl:col-span-5 rounded-2xl border border-slate-800/90 bg-slate-950/75 p-5">
          <div className="flex items-start justify-between gap-2 mb-4">
            <div>
              <div className="flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-emerald-400" />
                <h3 className="text-sm sm:text-base font-extrabold text-white">
                  AI Form Efficiency Trend
                </h3>
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                {activeFormNode ? (
                  <>
                    {activeFormNode.exerciseName}:{' '}
                    <strong className="text-emerald-300">{activeFormNode.score}% form</strong>{' '}
                    {activeFormNode.verified ? '(Vision Verified)' : '(Manual)'}
                  </>
                ) : (
                  'Log sets or use AI Vision Coach to track your form trend.'
                )}
              </p>
            </div>
            <span className="rounded-md bg-slate-900 border border-slate-700 px-2 py-1 text-[10px] font-bold text-slate-300">
              Gate: {vault.minFormScoreForCredit}%
            </span>
          </div>

          {formCoords.length > 0 ? (
            <svg viewBox={`0 0 ${chartW} ${chartH}`} className="w-full h-auto overflow-visible">
              <defs>
                <linearGradient id="formAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#10b981" stopOpacity="0.38" />
                  <stop offset="100%" stopColor="#10b981" stopOpacity="0.02" />
                </linearGradient>
              </defs>

              {/* Y-axis reference labels */}
              {[100, 75, 50, 25].map((pct) => {
                const y = padY + (1 - pct / 100) * plotH;
                return (
                  <g key={pct}>
                    <line
                      x1={padX}
                      y1={y}
                      x2={chartW - padX}
                      y2={y}
                      stroke="#1e293b"
                      strokeDasharray="3 4"
                    />
                    <text
                      x={padX - 6}
                      y={y + 3}
                      textAnchor="end"
                      fill="#64748b"
                      fontSize="9"
                    >
                      {pct}
                    </text>
                  </g>
                );
              })}

              {/* Min Form Credit Threshold */}
              <line
                x1={padX}
                y1={minCreditLineY}
                x2={chartW - padX}
                y2={minCreditLineY}
                stroke="#f59e0b"
                strokeDasharray="5 4"
                strokeWidth="1.3"
              />

              {/* Area & Line */}
              <path d={areaPath} fill="url(#formAreaGrad)" />
              <path
                d={linePath}
                fill="none"
                stroke="#10b981"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />

              {/* Nodes */}
              {formCoords.map((pt, idx) => {
                const active = hoveredFormIdx === idx;
                const nodeColor =
                  pt.score >= 85
                    ? '#10b981'
                    : pt.score >= vault.minFormScoreForCredit
                    ? '#f59e0b'
                    : '#ef4444';
                return (
                  <circle
                    key={pt.id}
                    cx={pt.x}
                    cy={pt.y}
                    r={active ? 6 : 4}
                    fill={nodeColor}
                    stroke="#090b10"
                    strokeWidth="2"
                    className="cursor-pointer transition-all"
                    onMouseEnter={() => setHoveredFormIdx(idx)}
                    onMouseLeave={() => setHoveredFormIdx(null)}
                  />
                );
              })}
            </svg>
          ) : (
            <div className="flex h-[160px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-800 text-center px-4">
              <Sparkles className="h-6 w-6 text-slate-600 mb-2" />
              <p className="text-xs font-semibold text-slate-400">
                No sets recorded yet. Strike the Boss or launch AI Vision Coach to plot your live form curve!
              </p>
            </div>
          )}
        </div>
      </div>

      {/* PERSONAL RECORDS TROPHY BOARD */}
      <div className="rounded-2xl border border-slate-800/90 bg-slate-950/75 p-5">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Trophy className="h-5 w-5 text-amber-400" />
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-white">
                Personal Records (PR) Trophy Board
              </h3>
              <p className="text-xs text-slate-400">
                All-time best single-set output and peak AI form per movement
              </p>
            </div>
          </div>
          <span className="text-xs font-bold text-amber-300">
            {personalRecords.length} Records
          </span>
        </div>

        {personalRecords.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
            {personalRecords.map((pr) => (
              <div
                key={pr.exerciseId}
                className="rounded-xl border border-amber-500/25 bg-gradient-to-br from-slate-900/90 to-amber-950/15 p-3.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-extrabold text-white">
                      {pr.exerciseName}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {pr.sessions} session{pr.sessions === 1 ? '' : 's'} • {pr.totalUnits} total
                    </div>
                  </div>
                  <Medal className="h-5 w-5 shrink-0 text-amber-400" />
                </div>

                <div className="mt-3 flex items-baseline justify-between">
                  <div>
                    <span className="font-mono text-2xl font-black text-amber-300">
                      {pr.bestUnits}
                    </span>
                    <span className="ml-1 text-xs font-semibold text-slate-400">
                      {pr.trackingMode === 'hold_seconds' ? 'sec' : 'reps'}
                    </span>
                  </div>
                  <div className="text-right text-[11px]">
                    <div className="font-bold text-emerald-400">
                      Peak Form: {pr.bestFormScore}%
                    </div>
                    {pr.maxWeightKg > 0 && (
                      <div className="text-slate-300">Max Load: {pr.maxWeightKg} kg</div>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-slate-800 p-6 text-center text-xs text-slate-400">
            Complete your first workout set to claim your opening Personal Records!
          </div>
        )}
      </div>

      {/* FILTERABLE WORKOUT HISTORY LOG */}
      <div className="rounded-2xl border border-slate-800/90 bg-slate-950/75 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Filter className="h-4 w-4 text-emerald-400" />
            <h3 className="text-sm sm:text-base font-extrabold text-white">
              Workout History Log ({filteredLogs.length})
            </h3>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-500" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search routine or move..."
                className="rounded-lg border border-slate-700 bg-slate-900 pl-8 pr-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <select
              value={filterExerciseId}
              onChange={(e) => setFilterExerciseId(e.target.value)}
              className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-200"
            >
              <option value="all">All Exercises</option>
              {exercises.map((ex) => (
                <option key={ex.id} value={ex.id}>
                  {ex.name}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setVisionOnly((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-bold cursor-pointer ${
                visionOnly
                  ? 'border-emerald-400 bg-emerald-500/20 text-emerald-300'
                  : 'border-slate-700 bg-slate-900 text-slate-400'
              }`}
            >
              <Camera className="h-3.5 w-3.5" /> Vision Only
            </button>

            <button
              type="button"
              onClick={() => setPrOnly((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-bold cursor-pointer ${
                prOnly
                  ? 'border-amber-400 bg-amber-500/20 text-amber-300'
                  : 'border-slate-700 bg-slate-900 text-slate-400'
              }`}
            >
              <Trophy className="h-3.5 w-3.5" /> PRs Only
            </button>
          </div>
        </div>

        <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
          {filteredLogs.map((log) => {
            const def = exerciseMap.get(log.exerciseId);
            const isVision = log.sets.some((s) => s.verifiedByVision);
            const weightKg = log.sets[0]?.weightKg ?? 0;
            const formBadgeClass =
              log.avgFormScore >= 85
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : log.avgFormScore >= 70
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                : 'bg-red-500/15 border-red-500/40 text-red-300';

            return (
              <div
                key={log.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800/80 bg-slate-900/60 px-3.5 py-3"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-extrabold text-white">
                      {log.exerciseName}
                    </span>
                    <span className="font-mono text-xs font-bold text-emerald-300">
                      {log.totalUnits}{' '}
                      {def?.trackingMode === 'hold_seconds' ? 'sec' : 'reps'}
                      {weightKg > 0 ? ` @ ${weightKg}kg` : ''}
                    </span>
                    {isVision && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/35 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                        <Camera className="h-2.5 w-2.5" /> Vision Verified
                      </span>
                    )}
                    {log.isPersonalRecord && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/20 border border-amber-400/50 px-2 py-0.5 text-[10px] font-black text-amber-300">
                        <Trophy className="h-2.5 w-2.5" /> PR
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    {log.routineName} • {formatDateTime(log.date)}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                  <span
                    className={`rounded-lg border px-2 py-1 text-[11px] font-bold ${formBadgeClass}`}
                  >
                    Form {log.avgFormScore}%
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-lg bg-slate-950 border border-slate-800 px-2 py-1 text-[11px] font-bold text-emerald-300">
                    <Zap className="h-3 w-3" /> +{log.xpEarned} XP
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-lg bg-slate-950 border border-slate-800 px-2 py-1 text-[11px] font-bold text-red-300">
                    <Swords className="h-3 w-3" /> -{log.bossDamageDealt}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-lg bg-slate-950 border border-slate-800 px-2 py-1 text-[11px] font-bold text-amber-300">
                    <Clock className="h-3 w-3" /> +{Math.round(log.screenSecondsEarned)}s
                  </span>
                </div>
              </div>
            );
          })}

          {filteredLogs.length === 0 && (
            <div className="rounded-xl border border-dashed border-slate-800 p-8 text-center text-xs text-slate-400">
              No workout sessions match your active filters yet.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
