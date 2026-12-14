import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { config } from '@/config';
import { cacheService } from '@/infrastructure/cache';
import { DatabaseError } from '@/middleware/errorHandler';

export interface LeaderboardEntry {
  rank: number;
  username: string;
  totalScore: number;
  passRate: number;
  examsCompleted: number;
  streak: number;
}

const createSupabaseAdmin = (): SupabaseClient => {
  return createClient(config.supabaseUrl, config.supabaseServiceKey || config.supabaseAnonKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { headers: { 'X-Client-Info': 'soma-leaderboard' } }
  });
};

const ALLOWED_PERIODS = new Set(['weekly', 'monthly', 'alltime']);
const MAX_LEADERBOARD_SCAN_ROWS = 2000;
const MAX_LEADERBOARD_LIMIT = 100;

interface CachedResultRow {
  user_id: string;
  percentage: number;
  passed: boolean;
  examTitle: string;
}

export class LeaderboardService {
  static async getLeaderboard(
    subject?: string,
    period: string = 'alltime',
    limit: number = 10,
    supabaseClient?: SupabaseClient
  ): Promise<LeaderboardEntry[]> {
    const safePeriod = ALLOWED_PERIODS.has(period) ? period : 'alltime';
    const safeLimit = Math.max(1, Math.min(MAX_LEADERBOARD_LIMIT, Math.floor(Number(limit) || 10)));
    const normalizedSubject = typeof subject === 'string' ? subject.trim().toLowerCase().slice(0, 100) : '';
    const supabase = supabaseClient ?? createSupabaseAdmin();

    // Cache only by bounded period (3 keys max) to prevent unauthenticated cache-key flooding (SEC-008)
    const snapshotCacheKey = `leaderboard:snapshot:${safePeriod}`;
    const snapshot = await cacheService.cacheResponse<CachedResultRow[]>(snapshotCacheKey, async () => {
      let dateFilter = '';
      if (safePeriod === 'weekly') {
        const weekAgo = new Date();
        weekAgo.setDate(weekAgo.getDate() - 7);
        dateFilter = weekAgo.toISOString();
      } else if (safePeriod === 'monthly') {
        const monthAgo = new Date();
        monthAgo.setMonth(monthAgo.getMonth() - 1);
        dateFilter = monthAgo.toISOString();
      }

      let query = supabase
        .from('exam_results')
        .select('user_id, score, passed, percentage, created_at, exams(title)')
        .order('created_at', { ascending: false })
        .limit(MAX_LEADERBOARD_SCAN_ROWS);

      if (dateFilter) {
        query = query.gte('created_at', dateFilter);
      }

      const { data: results, error } = await query;

      if (error) {
        throw new DatabaseError(`Failed to fetch leaderboard data: ${error.message}`);
      }

      return (results || []).map((row: any) => ({
        user_id: String(row.user_id || ''),
        percentage: Number(row.percentage) || 0,
        passed: Boolean(row.passed),
        examTitle: String(row?.exams?.title ?? '').toLowerCase(),
      }));
    }, { ttl: 120 });

    const filteredResults = normalizedSubject
      ? snapshot.filter((row) => row.examTitle.includes(normalizedSubject))
      : snapshot;

    const userStats = new Map<string, { totalScore: number; passed: number; total: number }>();
    for (const r of filteredResults) {
      if (!r.user_id) continue;
      const existing = userStats.get(r.user_id) || { totalScore: 0, passed: 0, total: 0 };
      existing.totalScore += r.percentage;
      if (r.passed) existing.passed++;
      existing.total++;
      userStats.set(r.user_id, existing);
    }

    const sortedUsers = Array.from(userStats.entries())
      .map(([userId, stats]) => ({
        userId,
        totalScore: stats.totalScore,
        passRate: stats.total > 0 ? Math.round((stats.passed / stats.total) * 100) : 0,
        examsCompleted: stats.total
      }))
      .sort((a, b) => b.totalScore - a.totalScore)
      .slice(0, safeLimit);

    if (sortedUsers.length === 0) return [];

    const userIds = sortedUsers.map(u => u.userId);
    const { data: profiles } = await supabase
      .from('user_profiles')
      .select('id, username, display_name, current_streak')
      .in('id', userIds);

    const profileMap = new Map((profiles || []).map((p: any) => [p.id, p]));

    // Public leaderboard exposes only explicitly public fields (never raw internal userId or country)
    return sortedUsers.map((user, index) => {
      const profile = profileMap.get(user.userId);
      return {
        rank: index + 1,
        username: profile?.display_name || profile?.username || 'Anonymous',
        totalScore: user.totalScore,
        passRate: user.passRate,
        examsCompleted: user.examsCompleted,
        streak: profile?.current_streak || 0
      };
    });
  }

  static async invalidateLeaderboardCache(): Promise<void> {
    await cacheService.invalidate('leaderboard:');
  }
}

export default LeaderboardService;
