import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import {
  Flame,
  TrendingUp,
  TrendingDown,
  Cpu,
  Layers,
  Activity,
  CheckCircle2,
  BookOpen,
  FileText,
  RefreshCw,
} from 'lucide-react';
import { ExamResult, ExamType, Difficulty, TimeIntensity } from '../../types';
import { getExamHistory, BackendExamHistoryItem } from '../../services/geminiService';
import { UploadedFileRecord } from './types';
import {
  toLocalDateKey,
  loadUploadedFiles,
  computeActiveStreakFromDateMap,
} from '../../utils/studyStreak';
import { AnimatedNumber, SpotlightCard } from '@/components/ui/motion-primitives';

interface Page2AnalyticsProps {
  history: ExamResult[];
  userId?: string;
}

interface NormalizedExamRecord {
  id: string;
  title: string;
  subject: string;
  date: string;
  score: number; // 0 - 100 percentage
  timeTaken: number; // seconds
  totalQuestions: number;
  correctAnswers: number;
  difficulty: string;
  type: string;
  intensity?: TimeIntensity;
  evaluations: Array<{
    score: number;
    isCorrect: boolean;
    topic: string;
  }>;
}

interface CognitiveAttribute {
  id: string;
  label: string;
  current: number;   // 0 - 100
  benchmark: number; // 0 - 100
  delta: string;
  status: string;
  description: string;
}

interface ActivityEvent {
  id: string;
  kind: 'exam' | 'upload';
  date: Date;
  title: string;
  subtitle: string;
  badge: string;
}

const TARGET_PACE_SECONDS: Record<string, number> = {
  [TimeIntensity.RELAXED]: 180,
  [TimeIntensity.MODERATE]: 90,
  [TimeIntensity.CHALLENGING]: 45,
};

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function formatDuration(totalSeconds: number): string {
  if (totalSeconds <= 0) return '0m';
  if (totalSeconds < 60) return `${Math.round(totalSeconds)}s`;
  const totalMinutes = Math.round(totalSeconds / 60);
  if (totalMinutes < 60) return `${totalMinutes}m`;
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
}

function normalizeLocalExam(exam: ExamResult, idx: number): NormalizedExamRecord {
  const evals = Array.isArray(exam.evaluations) ? exam.evaluations : [];
  const totalQuestions = exam.totalQuestions || evals.length || exam.questions?.length || 0;
  const correctAnswers = evals.filter((e) => e.isCorrect).length;
  const computedScore =
    typeof exam.score === 'number' && Number.isFinite(exam.score)
      ? Math.round(clamp(exam.score, 0, 100))
      : evals.length > 0
        ? Math.round(
            clamp(
              (evals.reduce((sum, e) => sum + (e.score || 0), 0) / (evals.length * 10)) * 100,
              0,
              100
            )
          )
        : 0;

  const firstQuestionExamId = exam.questions?.[0]?.examId;
  const title = exam.config?.title?.trim() || exam.config?.topics?.trim() || 'Assessment';
  const subject =
    exam.config?.topics?.split(',')[0]?.trim() ||
    evals[0]?.topic ||
    title;

  return {
    id: firstQuestionExamId || `local-${exam.date || idx}-${title}`,
    title,
    subject,
    date: exam.date || new Date().toISOString(),
    score: computedScore,
    timeTaken: Math.max(0, Number(exam.timeTaken) || 0),
    totalQuestions,
    correctAnswers,
    difficulty: String(exam.config?.difficulty || Difficulty.INTERMEDIATE),
    type: String(exam.config?.type || ExamType.OBJECTIVE),
    intensity: exam.config?.intensity,
    evaluations: evals.map((e) => ({
      score: Number(e.score) || 0,
      isCorrect: Boolean(e.isCorrect),
      topic: (e.topic || subject || 'General').trim(),
    })),
  };
}

function normalizeBackendExam(item: BackendExamHistoryItem): NormalizedExamRecord {
  const evals = Array.isArray(item.evaluations) ? item.evaluations : [];
  const totalQuestions = Number(item.totalQuestions) || evals.length || 0;
  const correctAnswers =
    typeof item.correctAnswers === 'number'
      ? item.correctAnswers
      : evals.filter((e) => e.isCorrect).length;
  const score =
    typeof item.percentage === 'number' && Number.isFinite(item.percentage)
      ? Math.round(clamp(item.percentage, 0, 100))
      : totalQuestions > 0
        ? Math.round((correctAnswers / totalQuestions) * 100)
        : 0;

  return {
    id: item.examId || item.id,
    title: item.title || 'Assessment',
    subject: item.subject || item.title || 'General',
    date: item.dateTaken || new Date().toISOString(),
    score,
    timeTaken: Math.max(0, Number(item.timeTaken) || 0),
    totalQuestions,
    correctAnswers,
    difficulty: String(item.difficulty || 'medium'),
    type: String(item.type || 'OBJECTIVE'),
    evaluations: evals.map((e) => ({
      score: Number(e.score) || 0,
      isCorrect: Boolean(e.isCorrect),
      topic: (e.topic || item.subject || 'General').trim(),
    })),
  };
}

function computeStatusAndDelta(
  current: number,
  benchmark: number,
  hasData: boolean
): { delta: string; status: string } {
  if (!hasData) {
    return { delta: 'No attempts yet', status: '[No Data]' };
  }
  const diff = current - benchmark;
  if (diff >= 5) return { delta: `+${diff}% vs Target`, status: '[Optimal]' };
  if (diff >= 0) return { delta: `+${diff}% vs Target`, status: '[Mastered]' };
  if (diff >= -15) return { delta: `${diff}% vs Target`, status: '[In Progress]' };
  return { delta: `${diff}% Focus Area`, status: '[Review Needed]' };
}

export const Page2Analytics: React.FC<Page2AnalyticsProps> = ({ history, userId }) => {
  const [backendExams, setBackendExams] = useState<BackendExamHistoryItem[]>([]);
  const [uploadedFiles, setUploadedFiles] = useState<UploadedFileRecord[]>(() => loadUploadedFiles(userId));
  const [isSyncing, setIsSyncing] = useState<boolean>(true);
  const [selectedAttributeId, setSelectedAttributeId] = useState<string>('precision');

  const currentYearStr = String(new Date().getFullYear());
  const [selectedYear, setSelectedYear] = useState<string>(currentYearStr);

  const syncAnalytics = useCallback(async () => {
    setIsSyncing(true);
    setUploadedFiles(loadUploadedFiles(userId));
    try {
      const remote = await getExamHistory(50);
      setBackendExams(remote);
    } finally {
      setIsSyncing(false);
    }
  }, [userId]);

  useEffect(() => {
    void syncAnalytics();
  }, [syncAnalytics, history.length]);

  // Merge local detailed history + backend persisted history without duplicates
  const exams = useMemo<NormalizedExamRecord[]>(() => {
    const localNormalized = history.map((item, idx) => normalizeLocalExam(item, idx));
    const merged: NormalizedExamRecord[] = [...localNormalized];
    const seenIds = new Set(localNormalized.map((e) => e.id));

    for (const remoteItem of backendExams) {
      const normalized = normalizeBackendExam(remoteItem);
      if (seenIds.has(normalized.id)) continue;

      // Also avoid duplicating a local exam saved within 60s with the same title and score
      const remoteMs = new Date(normalized.date).getTime();
      const duplicateByWindow = localNormalized.some((loc) => {
        const locMs = new Date(loc.date).getTime();
        return (
          Number.isFinite(remoteMs) &&
          Number.isFinite(locMs) &&
          Math.abs(remoteMs - locMs) < 60_000 &&
          loc.title.toLowerCase() === normalized.title.toLowerCase() &&
          loc.totalQuestions === normalized.totalQuestions
        );
      });

      if (!duplicateByWindow) {
        seenIds.add(normalized.id);
        merged.push(normalized);
      }
    }

    return merged.sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
    );
  }, [history, backendExams]);

  // Daily interaction map (YYYY-MM-DD -> interaction count)
  const dailyCheckpoints = useMemo(() => {
    const counts = new Map<string, number>();
    const bump = (isoDate: string | undefined, amount: number) => {
      if (!isoDate) return;
      const d = new Date(isoDate);
      if (Number.isNaN(d.getTime())) return;
      const key = toLocalDateKey(d);
      counts.set(key, (counts.get(key) || 0) + Math.max(1, amount));
    };

    for (const exam of exams) {
      bump(exam.date, Math.max(1, exam.totalQuestions));
    }
    for (const file of uploadedFiles) {
      bump(file.uploadedAt, 1);
    }

    return counts;
  }, [exams, uploadedFiles]);

  // Real consecutive-day active streak counting backward from today (or yesterday if none yet today)
  const currentStreak = useMemo(
    () => computeActiveStreakFromDateMap(dailyCheckpoints),
    [dailyCheckpoints]
  );

  // Core KPI stats strictly derived from real exams
  const stats = useMemo(() => {
    const totalExams = exams.length;
    const totalQuestions = exams.reduce((sum, e) => sum + e.totalQuestions, 0);
    const totalDeliberationSeconds = exams.reduce((sum, e) => sum + e.timeTaken, 0);

    if (totalExams === 0) {
      return {
        totalExams: 0,
        averageScore: 0,
        accuracyDelta: null as number | null,
        totalQuestions: 0,
        totalDeliberationSeconds,
        bestScore: 0,
        bestExamTitle: null as string | null,
      };
    }

    const averageScore = Math.round(
      exams.reduce((sum, e) => sum + e.score, 0) / totalExams
    );

    // Trend delta: compare recent half vs earlier half (chronological)
    let accuracyDelta: number | null = null;
    if (totalExams >= 2) {
      const chronological = [...exams].reverse();
      const splitIndex = Math.floor(chronological.length / 2);
      const earlier = chronological.slice(0, splitIndex);
      const recent = chronological.slice(splitIndex);
      const earlierAvg = earlier.reduce((s, e) => s + e.score, 0) / earlier.length;
      const recentAvg = recent.reduce((s, e) => s + e.score, 0) / recent.length;
      accuracyDelta = Math.round((recentAvg - earlierAvg) * 10) / 10;
    }

    const bestExam = exams.reduce((best, curr) =>
      curr.score > best.score ? curr : best
    );

    return {
      totalExams,
      averageScore,
      accuracyDelta,
      totalQuestions,
      totalDeliberationSeconds,
      bestScore: bestExam.score,
      bestExamTitle: bestExam.title,
    };
  }, [exams]);

  // Real Think Time vs Accuracy trajectory (chronological, up to last 12 sessions)
  const trendData = useMemo(() => {
    return [...exams]
      .slice(0, 12)
      .reverse()
      .map((exam, i) => {
        const parsedDate = new Date(exam.date);
        const dateStr = !Number.isNaN(parsedDate.getTime())
          ? parsedDate.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
          : `Exam ${i + 1}`;
        const avgSecondsPerQ =
          exam.totalQuestions > 0 ? Math.round(exam.timeTaken / exam.totalQuestions) : 0;
        return {
          session: exams.length <= 1 ? `${dateStr}` : `${dateStr} (#${i + 1})`,
          accuracy: exam.score,
          thinkTime: avgSecondsPerQ,
        };
      });
  }, [exams]);

  // Real Topic / Discipline Mastery Breakdown
  const topicData = useMemo(() => {
    const topicBuckets = new Map<string, { scoreSum: number; count: number }>();

    for (const exam of exams) {
      if (exam.evaluations.length > 0) {
        for (const ev of exam.evaluations) {
          const label = ev.topic || exam.subject || 'General';
          const bucket = topicBuckets.get(label) || { scoreSum: 0, count: 0 };
          const pct = ev.score > 10 ? clamp(ev.score, 0, 100) : clamp((ev.score / 10) * 100, 0, 100);
          bucket.scoreSum += pct;
          bucket.count += 1;
          topicBuckets.set(label, bucket);
        }
      } else {
        const label = exam.subject || exam.title || 'General';
        const bucket = topicBuckets.get(label) || { scoreSum: 0, count: 0 };
        bucket.scoreSum += exam.score;
        bucket.count += 1;
        topicBuckets.set(label, bucket);
      }
    }

    return [...topicBuckets.entries()]
      .map(([subject, data]) => ({
        subject: subject.length > 24 ? `${subject.slice(0, 22)}...` : subject,
        fullSubject: subject,
        accuracy: Math.round(data.scoreSum / data.count),
        attempts: data.count,
      }))
      .sort((a, b) => b.accuracy - a.accuracy || b.attempts - a.attempts)
      .slice(0, 8);
  }, [exams]);

  // Real Mastery Tier Distribution
  const masteryData = useMemo(() => {
    const items =
      topicData.length > 0
        ? topicData.map((t) => t.accuracy)
        : exams.map((e) => e.score);

    if (items.length === 0) {
      return [
        { name: 'Mastered (>=80%)', value: 0, count: 0, color: 'var(--color-text-1)' },
        { name: 'Proficient (60-79%)', value: 0, count: 0, color: 'var(--color-text-2)' },
        { name: 'Developing (<60%)', value: 0, count: 0, color: 'var(--color-surface-3)' },
      ];
    }

    const masteredCount = items.filter((v) => v >= 80).length;
    const proficientCount = items.filter((v) => v >= 60 && v < 80).length;
    const developingCount = items.filter((v) => v < 60).length;
    const total = items.length;

    const masteredPct = Math.round((masteredCount / total) * 100);
    const proficientPct = Math.round((proficientCount / total) * 100);
    const developingPct = Math.max(0, 100 - masteredPct - proficientPct);

    return [
      { name: 'Mastered (>=80%)', value: masteredPct, count: masteredCount, color: 'var(--color-text-1)' },
      { name: 'Proficient (60-79%)', value: proficientPct, count: proficientCount, color: 'var(--color-text-2)' },
      { name: 'Developing (<60%)', value: developingPct, count: developingCount, color: 'var(--color-surface-3)' },
    ];
  }, [topicData, exams]);

  // Real rolling 52-week contribution calendar ending today
  const { heatmapWeeks, monthHeaders, totalYearCheckpoints } = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // Align the final column to end on Saturday of the current week (52 columns x 7 rows)
    const endSaturday = new Date(today);
    endSaturday.setDate(today.getDate() + (6 - today.getDay()));

    const startSunday = new Date(endSaturday);
    startSunday.setDate(endSaturday.getDate() - (52 * 7 - 1));

    const weeks: Array<Array<{ dateKey: string; label: string; count: number; level: number; isFuture: boolean }>> = [];
    const months: Array<{ label: string; weekIndex: number }> = [];
    let lastMonth = -1;
    let totalCount = 0;

    const cursor = new Date(startSunday);
    for (let w = 0; w < 52; w++) {
      const weekStartMonth = cursor.getMonth();
      if (weekStartMonth !== lastMonth) {
        months.push({
          label: cursor.toLocaleDateString(undefined, { month: 'short' }),
          weekIndex: w,
        });
        lastMonth = weekStartMonth;
      }

      const days = [];
      for (let d = 0; d < 7; d++) {
        const isFuture = cursor > today;
        const dateKey = toLocalDateKey(cursor);
        const count = isFuture ? 0 : dailyCheckpoints.get(dateKey) || 0;
        totalCount += count;

        const level =
          count === 0 ? 0 : count <= 4 ? 1 : count <= 11 ? 2 : count <= 24 ? 3 : 4;

        days.push({
          dateKey,
          label: cursor.toLocaleDateString(undefined, {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
          }),
          count,
          level,
          isFuture,
        });
        cursor.setDate(cursor.getDate() + 1);
      }
      weeks.push(days);
    }

    return {
      heatmapWeeks: weeks,
      monthHeaders: months,
      totalYearCheckpoints: totalCount,
    };
  }, [dailyCheckpoints]);

  // Real Study Activity Timeline events (exams + uploads)
  const allActivityEvents = useMemo<ActivityEvent[]>(() => {
    const events: ActivityEvent[] = [];

    for (const exam of exams) {
      const date = new Date(exam.date);
      if (Number.isNaN(date.getTime())) continue;
      events.push({
        id: `exam-${exam.id}-${exam.date}`,
        kind: 'exam',
        date,
        title: `Completed "${exam.title}"`,
        subtitle: `${exam.correctAnswers}/${exam.totalQuestions} correct (${exam.score}%) · ${formatDuration(exam.timeTaken)} · ${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`,
        badge: exam.score >= 60 ? '[Passed]' : '[Review Needed]',
      });
    }

    for (const file of uploadedFiles) {
      const date = new Date(file.uploadedAt);
      if (Number.isNaN(date.getTime())) continue;
      events.push({
        id: `file-${file.id}`,
        kind: 'upload',
        date,
        title: `Uploaded study material "${file.name}"`,
        subtitle: `${file.method || 'text-extraction'} · ${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`,
        badge: '[Material]',
      });
    }

    return events.sort((a, b) => b.date.getTime() - a.date.getTime());
  }, [exams, uploadedFiles]);

  const availableYears = useMemo(() => {
    const yearSet = new Set<string>([currentYearStr]);
    for (const event of allActivityEvents) {
      yearSet.add(String(event.date.getFullYear()));
    }
    return [...yearSet].sort((a, b) => Number(b) - Number(a));
  }, [allActivityEvents, currentYearStr]);

  const filteredActivity = useMemo(() => {
    return allActivityEvents
      .filter((e) => String(e.date.getFullYear()) === selectedYear)
      .slice(0, 12);
  }, [allActivityEvents, selectedYear]);

  // Real 6-Axis Cognitive Competency Radar derived from user performance
  const cognitiveAttributes = useMemo<CognitiveAttribute[]>(() => {
    const hasExams = exams.length > 0;

    // 1. Think Velocity: pace efficiency weighted by accuracy
    let velocity = 0;
    if (hasExams) {
      const timedExams = exams.filter((e) => e.totalQuestions > 0 && e.timeTaken > 0);
      if (timedExams.length > 0) {
        const paceScores = timedExams.map((e) => {
          const avgSec = e.timeTaken / e.totalQuestions;
          const targetSec = (e.intensity && TARGET_PACE_SECONDS[e.intensity]) || 90;
          const speedScore = clamp(Math.round((targetSec / Math.max(15, avgSec)) * 85), 25, 100);
          return Math.round(speedScore * 0.5 + e.score * 0.5);
        });
        velocity = Math.round(paceScores.reduce((s, v) => s + v, 0) / paceScores.length);
      } else {
        velocity = stats.averageScore;
      }
    }

    // 2. Precision & Logic: overall scoring accuracy
    const precision = hasExams ? stats.averageScore : 0;

    // 3. Concept Retention: consistency across sessions + streak momentum
    let retention = 0;
    if (hasExams) {
      const mean = stats.averageScore;
      const variance =
        exams.reduce((sum, e) => sum + Math.pow(e.score - mean, 2), 0) / exams.length;
      const stdDev = Math.sqrt(variance);
      const consistencyBonus = Math.min(10, currentStreak * 2);
      retention = Math.round(clamp(mean - stdDev * 0.35 + consistencyBonus, 0, 100));
    }

    // 4. Critical Reasoning: accuracy on intermediate/advanced exams
    let reasoning = 0;
    if (hasExams) {
      const rigorous = exams.filter((e) =>
        /medium|intermediate|hard|advanced/i.test(e.difficulty)
      );
      const source = rigorous.length > 0 ? rigorous : exams;
      reasoning = Math.round(source.reduce((s, e) => s + e.score, 0) / source.length);
    }

    // 5. Analytical Depth: written/longer exams weighted with accuracy
    let depth = 0;
    if (hasExams) {
      const deepExams = exams.filter(
        (e) => /short|essay/i.test(e.type) || e.totalQuestions >= 10
      );
      const source = deepExams.length > 0 ? deepExams : exams;
      depth = Math.round(source.reduce((s, e) => s + e.score, 0) / source.length);
    }

    // 6. Systems Synthesis: breadth of topics mastered across assessments
    let synthesis = 0;
    if (hasExams) {
      const topicAvg =
        topicData.length > 0
          ? topicData.reduce((s, t) => s + t.accuracy, 0) / topicData.length
          : stats.averageScore;
      const breadthFactor = Math.min(1, Math.max(0.55, topicData.length / 5));
      synthesis = Math.round(clamp(topicAvg * breadthFactor, 0, 100));
    }

    const specs = [
      {
        id: 'velocity',
        label: 'Think Velocity',
        current: velocity,
        benchmark: 80,
        description: hasExams
          ? 'Derived from your real average response time per question balanced against scoring accuracy.'
          : 'Complete an exam to measure response pace relative to accuracy.',
      },
      {
        id: 'precision',
        label: 'Precision & Logic',
        current: precision,
        benchmark: 85,
        description: hasExams
          ? `Direct cumulative scoring accuracy (${precision}%) across ${stats.totalExams} completed exam${stats.totalExams === 1 ? '' : 's'}.`
          : 'Complete an exam to calculate your baseline precision score.',
      },
      {
        id: 'retention',
        label: 'Concept Retention',
        current: retention,
        benchmark: 80,
        description: hasExams
          ? 'Reflects score stability across sessions combined with your active study streak.'
          : 'Take multiple exams over time to track retention stability.',
      },
      {
        id: 'reasoning',
        label: 'Critical Reasoning',
        current: reasoning,
        benchmark: 80,
        description: hasExams
          ? 'Measured from your accuracy on intermediate and advanced difficulty assessments.'
          : 'Attempt intermediate or advanced exams to evaluate critical reasoning.',
      },
      {
        id: 'depth',
        label: 'Analytical Depth',
        current: depth,
        benchmark: 80,
        description: hasExams
          ? 'Computed from extended exams (10+ questions) and short-answer/essay evaluations.'
          : 'Complete longer or written-response exams to measure analytical depth.',
      },
      {
        id: 'synthesis',
        label: 'Systems Synthesis',
        current: synthesis,
        benchmark: 80,
        description: hasExams
          ? `Measures cross-topic mastery breadth across ${topicData.length} evaluated topic${topicData.length === 1 ? '' : 's'}.`
          : 'Practice across multiple subjects and topics to build synthesis coverage.',
      },
    ];

    return specs.map((spec) => {
      const { delta, status } = computeStatusAndDelta(spec.current, spec.benchmark, hasExams);
      return { ...spec, delta, status };
    });
  }, [exams, stats, currentStreak, topicData]);

  const selectedAttribute = useMemo(() => {
    return (
      cognitiveAttributes.find((attr) => attr.id === selectedAttributeId) ||
      cognitiveAttributes[0]
    );
  }, [cognitiveAttributes, selectedAttributeId]);

  // Hexagonal Radar Chart Geometry
  const radarGeometry = useMemo(() => {
    const cx = 220;
    const cy = 185;
    const r = 115;
    const count = cognitiveAttributes.length;

    const rings = [0.2, 0.4, 0.6, 0.8, 1.0].map((scale) => {
      return cognitiveAttributes
        .map((_, i) => {
          const angle = -Math.PI / 2 + (i * 2 * Math.PI) / count;
          const x = cx + scale * r * Math.cos(angle);
          const y = cy + scale * r * Math.sin(angle);
          return `${x.toFixed(1)},${y.toFixed(1)}`;
        })
        .join(' ');
    });

    const spokes = cognitiveAttributes.map((_, i) => {
      const angle = -Math.PI / 2 + (i * 2 * Math.PI) / count;
      return {
        x1: cx,
        y1: cy,
        x2: cx + r * Math.cos(angle),
        y2: cy + r * Math.sin(angle),
      };
    });

    const learnerCoords = cognitiveAttributes.map((attr, i) => {
      const angle = -Math.PI / 2 + (i * 2 * Math.PI) / count;
      const dist = (attr.current / 100) * r;
      return {
        x: cx + dist * Math.cos(angle),
        y: cy + dist * Math.sin(angle),
        attr,
      };
    });
    const learnerPoints = learnerCoords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');

    const benchmarkCoords = cognitiveAttributes.map((attr, i) => {
      const angle = -Math.PI / 2 + (i * 2 * Math.PI) / count;
      const dist = (attr.benchmark / 100) * r;
      return {
        x: cx + dist * Math.cos(angle),
        y: cy + dist * Math.sin(angle),
        attr,
      };
    });
    const benchmarkPoints = benchmarkCoords
      .map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`)
      .join(' ');

    const labelPositions = cognitiveAttributes.map((attr, i) => {
      const angle = -Math.PI / 2 + (i * 2 * Math.PI) / count;
      const x = cx + (r + 34) * Math.cos(angle);
      const y = cy + (r + 30) * Math.sin(angle);
      let textAnchor: 'middle' | 'start' | 'end' = 'middle';
      if (Math.abs(Math.cos(angle)) > 0.3) {
        textAnchor = Math.cos(angle) > 0 ? 'start' : 'end';
      }
      return { attr, x, y, textAnchor };
    });

    return {
      rings,
      spokes,
      learnerPoints,
      learnerCoords,
      benchmarkPoints,
      benchmarkCoords,
      labelPositions,
    };
  }, [cognitiveAttributes]);

  const heatmapBgColors = [
    'var(--color-surface-3)',
    '#0e4429',
    '#006d32',
    '#26a641',
    '#39d353',
  ];

  const heatmapBorderColors = [
    'var(--color-border)',
    '#0e4429',
    '#006d32',
    '#26a641',
    '#39d353',
  ];

  return (
    <div className="w-full max-w-6xl mx-auto flex flex-col gap-6 py-4 px-4 sm:px-6">
      {/* Top Header & Real Streak Banner */}
      <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 p-5 bg-surface-1 border border-border">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2 text-xs font-mono text-text-3 uppercase tracking-wider">
            <Activity className="size-3.5 text-text-1" />
            <span>Live Performance Telemetry</span>
            <span className="text-[10px] px-1.5 py-0.5 bg-surface-2 border border-border text-text-2">
              {isSyncing ? '[Syncing]' : '[Live Data]'}
            </span>
          </div>
          <h2
            className="text-2xl sm:text-3xl font-medium tracking-tight text-text-1 font-serif"
            style={{ fontFamily: "'ITC Garamond Std', Georgia, serif" }}
          >
            Cognitive Diagnostics
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void syncAnalytics()}
            disabled={isSyncing}
            className="inline-flex h-9 items-center gap-1.5 rounded-none px-3.5 text-xs font-medium bg-surface-2 border border-border text-text-2 hover:border-foreground/40 hover:text-text-1 hover:bg-surface-3 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 touch-manipulation"
            title="Refresh live analytics"
          >
            <RefreshCw className={`size-3.5 ${isSyncing ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>Refresh</span>
          </button>

          {/* Streak Counter Pill */}
          <div className="flex items-center gap-3 h-9 px-3 bg-surface-2 border border-border">
            <Flame className="size-4 text-text-1 shrink-0" aria-hidden="true" />
            <AnimatedNumber
              value={currentStreak}
              suffix={currentStreak === 1 ? ' Day Active Streak' : ' Days Active Streak'}
              className="text-xs font-semibold tabular-nums text-text-1 whitespace-nowrap"
            />
          </div>
        </div>
      </div>

      {/* KPI Stats Grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <SpotlightCard className="p-4 bg-surface-1 border border-border transition-[border-color] duration-200 hover:border-primary/40">
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-mono text-text-3 uppercase">Average Accuracy</span>
            <span className="text-2xl sm:text-3xl font-semibold font-mono tabular-nums text-text-1">
              {stats.totalExams > 0 ? <AnimatedNumber value={stats.averageScore} suffix="%" /> : '--'}
            </span>
            <span className="text-[11px] text-text-2 flex items-center gap-1 tabular-nums">
              {stats.accuracyDelta !== null ? (
                <>
                  {stats.accuracyDelta >= 0 ? (
                    <TrendingUp className="size-3 text-text-1" aria-hidden="true" />
                  ) : (
                    <TrendingDown className="size-3 text-text-2" aria-hidden="true" />
                  )}
                  <span>
                    {stats.accuracyDelta >= 0 ? '+' : ''}
                    {stats.accuracyDelta}% vs earlier
                  </span>
                </>
              ) : (
                <span>
                  {stats.totalExams === 1
                    ? '1 more exam for trend'
                    : 'No completed exams yet'}
                </span>
              )}
            </span>
          </div>
        </SpotlightCard>

        <SpotlightCard className="p-4 bg-surface-1 border border-border transition-[border-color] duration-200 hover:border-primary/40">
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-mono text-text-3 uppercase">Questions</span>
            <span className="text-2xl sm:text-3xl font-semibold font-mono tabular-nums text-text-1">
              <AnimatedNumber value={stats.totalQuestions} />
            </span>
            <span className="text-[11px] text-text-2 tabular-nums">
              Across {stats.totalExams} completed {stats.totalExams === 1 ? 'exam' : 'exams'}
            </span>
          </div>
        </SpotlightCard>

        <SpotlightCard className="p-4 bg-surface-1 border border-border transition-[border-color] duration-200 hover:border-primary/40">
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-mono text-text-3 uppercase">Study Time</span>
            <span className="text-2xl sm:text-3xl font-semibold font-mono tabular-nums text-text-1">
              {formatDuration(stats.totalDeliberationSeconds)}
            </span>
            <span className="text-[11px] text-text-2">Total exam time</span>
          </div>
        </SpotlightCard>

        <SpotlightCard className="p-4 bg-surface-1 border border-border transition-[border-color] duration-200 hover:border-primary/40">
          <div className="flex flex-col gap-1">
            <span className="text-[11px] font-mono text-text-3 uppercase">Best Score</span>
            <span className="text-2xl sm:text-3xl font-semibold font-mono tabular-nums text-text-1">
              {stats.totalExams > 0 ? <AnimatedNumber value={stats.bestScore} suffix="%" /> : '--'}
            </span>
            <span className="text-[11px] text-text-2 truncate">
              {stats.bestExamTitle ? stats.bestExamTitle : 'No exams yet'}
            </span>
          </div>
        </SpotlightCard>
      </div>

      {/* 52-Week Real Contribution Heatmap & Study Activity Timeline */}
      <div className="p-5 bg-surface-1 border border-border flex flex-col gap-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-text-1">
            {totalYearCheckpoints}{' '}
            {totalYearCheckpoints === 1 ? 'study checkpoint' : 'study checkpoints'} completed in the
            last 12 months
          </h3>
          <span className="text-[11px] font-mono text-text-3">
            {exams.length} {exams.length === 1 ? 'exam' : 'exams'} · {uploadedFiles.length}{' '}
            {uploadedFiles.length === 1 ? 'material' : 'materials'}
          </span>
        </div>

        {/* Heatmap Outer Canvas */}
        <div className="p-4 bg-surface-2/60 border border-border overflow-x-auto">
          <div className="min-w-[760px] flex flex-col gap-2">
            {/* Dynamic Rolling Month Headers */}
            <div className="flex items-center pl-7 text-[10px] font-mono text-text-3 justify-between pr-2">
              {monthHeaders.map((m, idx) => (
                <span key={`${m.label}-${m.weekIndex}-${idx}`}>{m.label}</span>
              ))}
            </div>

            {/* Grid Container with Day Labels */}
            <div className="flex items-start gap-2">
              <div className="flex flex-col justify-between h-[84px] text-[9px] font-mono text-text-3 pr-1 pt-0.5">
                <span className="leading-none">Mon</span>
                <span className="leading-none">Wed</span>
                <span className="leading-none">Fri</span>
              </div>

              <div className="flex-1 grid grid-flow-col grid-cols-52 gap-[3px]">
                {heatmapWeeks.map((week, wIdx) => (
                  <div key={wIdx} className="grid grid-rows-7 gap-[3px]">
                    {week.map((day, dIdx) => (
                      <div
                        key={dIdx}
                        className="size-[10px] rounded-[2px] transition-transform hover:scale-125"
                        style={{
                          backgroundColor: day.isFuture
                            ? 'transparent'
                            : heatmapBgColors[day.level],
                          border: day.isFuture
                            ? '1px solid transparent'
                            : `1px solid ${heatmapBorderColors[day.level]}`,
                        }}
                        title={
                          day.isFuture
                            ? ''
                            : `${day.count} ${day.count === 1 ? 'checkpoint' : 'checkpoints'} on ${day.label}`
                        }
                      />
                    ))}
                  </div>
                ))}
              </div>
            </div>

            {/* Heatmap Legend */}
            <div className="flex items-center justify-between text-xs pt-2 text-text-3">
              <span className="text-[11px] text-text-2">
                Tracked from completed exams and uploaded study materials
              </span>

              <div className="flex items-center gap-1.5 text-[10px] font-mono">
                <span>Less</span>
                {heatmapBgColors.map((bg, lvl) => (
                  <span
                    key={lvl}
                    className="size-[10px] rounded-[2px]"
                    style={{
                      backgroundColor: bg,
                      border: `1px solid ${heatmapBorderColors[lvl]}`,
                    }}
                  />
                ))}
                <span>More</span>
              </div>
            </div>
          </div>
        </div>

        {/* Real Study Activity Timeline */}
        <div className="flex flex-col gap-3 pt-2">
          <div className="flex items-center justify-between border-b border-border pb-2">
            <h4 className="text-xs font-mono font-semibold uppercase tracking-wider text-text-1">
              Study Activity
            </h4>
            <div className="flex items-center gap-1 text-xs">
              {availableYears.map((yr) => (
                <button
                  key={yr}
                  type="button"
                  onClick={() => setSelectedYear(yr)}
                  aria-pressed={selectedYear === yr}
                  className={`inline-flex h-8 items-center rounded-none border px-2.5 font-mono text-[11px] tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring touch-manipulation ${
                    selectedYear === yr
                      ? 'bg-primary text-primary-foreground border-primary font-semibold'
                      : 'border-border text-text-2 hover:border-foreground/40 hover:text-text-1 hover:bg-surface-2'
                  }`}
                >
                  {yr}
                </button>
              ))}
            </div>
          </div>

          {filteredActivity.length === 0 ? (
            <div className="p-4 bg-surface-2/40 border border-border/60 text-xs text-text-2">
              No recorded study activity in {selectedYear} yet. Complete an exam or upload study
              materials in New exam to populate this timeline.
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              {filteredActivity.map((event) => (
                <div
                  key={event.id}
                  className="flex items-start gap-3 p-2.5 bg-surface-2/40 border border-border/60"
                >
                  <div className="p-1.5 bg-surface-3 text-text-1 shrink-0">
                    {event.kind === 'exam' ? (
                      <CheckCircle2 className="size-3.5 text-text-1" />
                    ) : (
                      <FileText className="size-3.5 text-text-1" />
                    )}
                  </div>
                  <div className="flex flex-col gap-0.5 text-xs flex-1 min-w-0">
                    <span className="text-text-1 font-medium truncate">{event.title}</span>
                    <span className="text-text-3 font-mono text-[10px]">{event.subtitle}</span>
                  </div>
                  <span className="text-[10px] font-mono text-text-1 px-1.5 py-0.5 bg-surface-2 border border-border shrink-0">
                    {event.badge}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Two Columns: Line Chart (Think Time vs Accuracy) & Donut Chart (Mastery Distribution) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 p-5 bg-surface-1 border border-border flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-text-1 font-mono uppercase tracking-wide">
                Pace vs. Accuracy
              </h3>
              <p className="text-xs text-text-2">
                Seconds per question compared with exam accuracy.
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs font-mono">
              <span className="flex items-center gap-1.5 text-text-1">
                <span className="size-2 bg-text-1" /> Accuracy (%)
              </span>
              <span className="flex items-center gap-1.5 text-text-2">
                <span className="size-2 bg-text-2" /> Think Time (s)
              </span>
            </div>
          </div>

          <div className="h-64 w-full pt-2">
            {trendData.length === 0 ? (
              <div className="h-full w-full flex flex-col items-center justify-center text-center border border-border bg-surface-2/40 p-6 gap-2">
                <BookOpen className="size-5 text-text-3" />
                <p className="text-xs text-text-2 max-w-sm">
                  No exam sessions recorded yet. Complete your first exam to chart accuracy against
                  deliberation time per question.
                </p>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trendData}>
                  <XAxis dataKey="session" stroke="var(--color-text-2)" fontSize={11} tickLine={false} />
                  <YAxis
                    yAxisId="left"
                    stroke="var(--color-text-2)"
                    fontSize={11}
                    domain={[0, 100]}
                    tickLine={false}
                  />
                  <YAxis
                    yAxisId="right"
                    orientation="right"
                    stroke="var(--color-text-2)"
                    fontSize={11}
                    domain={[0, 'auto']}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--color-surface-1)',
                      borderColor: 'var(--color-border)',
                      borderRadius: '0px',
                      fontSize: '12px',
                      color: 'var(--color-text-1)',
                    }}
                  />
                  <Line
                    yAxisId="left"
                    type="monotone"
                    dataKey="accuracy"
                    stroke="var(--color-text-1)"
                    strokeWidth={2}
                    dot={{ r: 3, fill: 'var(--color-text-1)' }}
                    name="Accuracy (%)"
                  />
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="thinkTime"
                    stroke="var(--color-text-2)"
                    strokeWidth={2}
                    strokeDasharray="4 4"
                    dot={{ r: 3, fill: 'var(--color-text-2)' }}
                    name="Think Time (s)"
                  />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Donut Chart: Real Mastery Tier Distribution */}
        <div className="p-5 bg-surface-1 border border-border flex flex-col gap-4">
          <div>
            <h3 className="text-sm font-semibold text-text-1 font-mono uppercase tracking-wide">
              Mastery Tier Distribution
            </h3>
            <p className="text-xs text-text-2">
              {exams.length > 0
                ? 'Calculated from your evaluated topic and exam scores.'
                : 'Complete an exam to classify your mastery tiers.'}
            </p>
          </div>

          <div className="h-44 w-full flex items-center justify-center">
            {exams.length === 0 ? (
              <div className="h-full w-full flex items-center justify-center border border-border bg-surface-2/40 p-4 text-center">
                <span className="text-xs font-mono text-text-3">[No Data]</span>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={masteryData.filter((d) => d.value > 0)}
                    cx="50%"
                    cy="50%"
                    innerRadius={50}
                    outerRadius={75}
                    paddingAngle={3}
                    dataKey="value"
                  >
                    {masteryData
                      .filter((d) => d.value > 0)
                      .map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.color} />
                      ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--color-surface-1)',
                      borderColor: 'var(--color-border)',
                      borderRadius: '0px',
                      fontSize: '12px',
                      color: 'var(--color-text-1)',
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>

          <div className="flex flex-col gap-2 pt-2 border-t border-border text-xs">
            {masteryData.map((tier) => (
              <div key={tier.name} className="flex items-center justify-between text-text-2">
                <div className="flex items-center gap-2">
                  <span className="size-2.5 rounded-none" style={{ backgroundColor: tier.color }} />
                  <span>{tier.name}</span>
                </div>
                <span className="font-mono text-text-1">
                  {tier.value}% ({tier.count})
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Two Columns: Hexagonal Cognitive Radar & Discipline Mastery Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-5 bg-surface-1 border border-border flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Cpu className="size-4 text-text-1" />
              <h3 className="text-sm font-semibold text-text-1 font-mono uppercase tracking-wide">
                Cognitive Competency Radar
              </h3>
            </div>
            <div className="flex items-center gap-3 text-[11px] font-mono">
              <span className="flex items-center gap-1.5 text-sky-400">
                <span className="size-2 rounded-full bg-sky-400" /> Learner (Live)
              </span>
              <span className="flex items-center gap-1.5 text-emerald-400">
                <span className="size-2 rounded-full bg-emerald-400" /> Target Benchmark
              </span>
            </div>
          </div>

          <p className="text-xs text-text-2">
            6-axis profile from your exam scores, pace, and topic breadth.
          </p>

          <div className="relative w-full h-[360px] bg-surface-2/50 border border-border flex items-center justify-center p-2 select-none overflow-hidden">
            <svg className="w-full h-full max-w-[480px] max-h-[350px]" viewBox="0 0 440 370">
              {radarGeometry.rings.map((ringPoints, idx) => (
                <polygon
                  key={idx}
                  points={ringPoints}
                  fill="none"
                  stroke="var(--color-border)"
                  strokeWidth="1"
                  strokeDasharray={idx === 4 ? 'none' : '2 2'}
                />
              ))}

              {radarGeometry.spokes.map((spoke, idx) => (
                <line
                  key={idx}
                  x1={spoke.x1}
                  y1={spoke.y1}
                  x2={spoke.x2}
                  y2={spoke.y2}
                  stroke="var(--color-surface-3)"
                  strokeWidth="1"
                />
              ))}

              <polygon
                points={radarGeometry.benchmarkPoints}
                fill="rgba(52, 211, 153, 0.12)"
                stroke="#34d399"
                strokeWidth="1.5"
                strokeDasharray="4 3"
              />
              {radarGeometry.benchmarkCoords.map((coord, idx) => (
                <circle key={`bm-${idx}`} cx={coord.x} cy={coord.y} r="3" fill="#34d399" />
              ))}

              {exams.length > 0 && (
                <>
                  <polygon
                    points={radarGeometry.learnerPoints}
                    fill="rgba(56, 189, 248, 0.22)"
                    stroke="#38bdf8"
                    strokeWidth="2"
                  />
                  {radarGeometry.learnerCoords.map((coord, idx) => (
                    <circle
                      key={`ln-${idx}`}
                      cx={coord.x}
                      cy={coord.y}
                      r="4"
                      fill="#38bdf8"
                      className="cursor-pointer hover:scale-125 transition-transform"
                      onClick={() => setSelectedAttributeId(coord.attr.id)}
                    />
                  ))}
                </>
              )}

              {radarGeometry.labelPositions.map((pos) => {
                const isSelected = selectedAttributeId === pos.attr.id;
                return (
                  <g
                    key={pos.attr.id}
                    onClick={() => setSelectedAttributeId(pos.attr.id)}
                    className="cursor-pointer transition-opacity hover:opacity-100"
                    style={{ opacity: isSelected ? 1 : 0.85 }}
                  >
                    <text
                      x={pos.x}
                      y={pos.y - 6}
                      fill={isSelected ? 'var(--color-text-1)' : 'var(--color-text-2)'}
                      fontSize="11"
                      fontFamily="sans-serif"
                      fontWeight={isSelected ? '600' : '500'}
                      textAnchor={pos.textAnchor}
                    >
                      {pos.attr.label}
                    </text>
                    <text
                      x={pos.x}
                      y={pos.y + 9}
                      fontSize="10"
                      fontFamily="monospace"
                      textAnchor={pos.textAnchor}
                    >
                      <tspan fill="#38bdf8" fontWeight="600">
                        {exams.length > 0 ? pos.attr.current : '--'}
                      </tspan>
                      <tspan fill="var(--color-text-2)"> / </tspan>
                      <tspan fill="#34d399">{pos.attr.benchmark}</tspan>
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          <div className="p-3 bg-surface-2 border border-border flex flex-col gap-1.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-text-1 font-mono uppercase">
                  {selectedAttribute.label}
                </span>
                <span className="text-[10px] font-mono text-text-1 px-1.5 py-0.5 bg-surface-1 border border-border">
                  {selectedAttribute.status}
                </span>
              </div>
              <span className="font-mono text-xs font-semibold text-text-1">
                {selectedAttribute.delta}
              </span>
            </div>
            <p className="text-[11px] text-text-2">{selectedAttribute.description}</p>
          </div>
        </div>

        {/* Real Topic / Discipline Accuracy Breakdown */}
        <div className="p-5 bg-surface-1 border border-border flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Layers className="size-4 text-text-1" />
              <h3 className="text-sm font-semibold text-text-1 font-mono uppercase tracking-wide">
                Topic Mastery Breakdown
              </h3>
            </div>
            <span className="text-[10px] font-mono text-text-3 uppercase">Accuracy %</span>
          </div>

          <p className="text-xs text-text-2">
            Accuracy by topic across completed exams.
          </p>

          <div className="h-64 w-full pt-2">
            {topicData.length === 0 ? (
              <div className="h-full w-full flex flex-col items-center justify-center text-center border border-border bg-surface-2/40 p-6 gap-2">
                <Layers className="size-5 text-text-3" />
                <p className="text-xs text-text-2 max-w-sm">
                  No evaluated topics yet. Once you complete an exam, each tested topic and its
                  real accuracy score will appear here.
                </p>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={topicData} layout="vertical" margin={{ left: 10 }}>
                  <XAxis
                    type="number"
                    stroke="var(--color-text-2)"
                    domain={[0, 100]}
                    fontSize={11}
                    tickLine={false}
                  />
                  <YAxis
                    dataKey="subject"
                    type="category"
                    stroke="var(--color-text-2)"
                    fontSize={11}
                    tickLine={false}
                    width={130}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--color-surface-1)',
                      borderColor: 'var(--color-border)',
                      borderRadius: '0px',
                      fontSize: '12px',
                      color: 'var(--color-text-1)',
                    }}
                  />
                  <Bar
                    dataKey="accuracy"
                    fill="var(--color-text-1)"
                    radius={0}
                    barSize={14}
                    name="Accuracy (%)"
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default Page2Analytics;
