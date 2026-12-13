import { Router, Response } from 'express';
import { asyncHandler } from '@/middleware/errorHandler';
import { AuthenticatedRequest } from '@/middleware/auth';
import {
  clampPagination,
  paginationValidation,
  resultValidation,
} from '@/middleware/requestValidator';
import { ExamResultService } from '@/services/supabaseService';
import { logger } from '@/shared/utils/logger';

const router = Router();

function requireAuthenticatedUserId(req: AuthenticatedRequest, res: Response): string | null {
  const userId = req.user?.id?.trim();
  if (!userId) {
    res.status(401).json({
      error: 'Sign in required',
      message: 'Please sign in to continue.'
    });
    return null;
  }
  return userId;
}

/**
 * @route   GET /api/result/exam/:examId
 * @desc    Get the authenticated user's results for a specific exam
 * @access  Private
 */
router.get('/exam/:examId', resultValidation.getExamResults, asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const userId = requireAuthenticatedUserId(req, res);
  if (!userId) return;

  const { examId } = req.params;
  const page = parseInt(req.query.page as string) || 1;
  const limit = parseInt(req.query.limit as string) || 10;

  try {
    const { data: results, total } = await ExamResultService.findByExamIdForUser(examId!, userId, page, limit);

    res.json({
      message: 'Exam results retrieved successfully',
      results: results.map(result => ({
        id: result.id,
        examId: result.exam_id,
        score: result.score,
        totalQuestions: result.total_questions,
        correctAnswers: result.correct_answers,
        timeTaken: result.time_taken,
        answers: result.answers,
        feedback: result.feedback,
        createdAt: result.created_at
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit)
      }
    });

  } catch (error: any) {
    logger.error('[result/exam] Get exam results error', {
      examId,
      userId,
      message: error?.message,
      stack: error?.stack,
    });
    res.status(500).json({
      error: 'Could not load results',
      message: 'We could not load those exam results right now. Please try again.'
    });
  }
}));

/**
 * @route   GET /api/result/user
 * @desc    Get results for the current user
 * @access  Private
 */
router.get('/user', paginationValidation, asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const userId = requireAuthenticatedUserId(req, res);
  if (!userId) return;

  const { page, limit } = clampPagination(req.query.page, req.query.limit);

  try {
    const { data: results, total } = await ExamResultService.findByUserId(userId, page, limit);

    res.json({
      message: 'User results retrieved successfully',
      results: results.map(result => ({
        id: result.id,
        examId: result.exam_id,
        score: result.score,
        totalQuestions: result.total_questions,
        correctAnswers: result.correct_answers,
        timeTaken: result.time_taken,
        feedback: result.feedback,
        createdAt: result.created_at
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit)
      }
    });

  } catch (error: any) {
    logger.error('[result/user] Get user results error', {
      userId,
      message: error?.message,
      stack: error?.stack,
    });
    res.status(500).json({
      error: 'Could not load results',
      message: 'We could not load your results right now. Please try again.'
    });
  }
}));

/**
 * @route   GET /api/result/analytics/summary
 * @desc    Get analytics summary for the authenticated user's results
 * @access  Private
 */
router.get('/analytics/summary', asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const userId = requireAuthenticatedUserId(req, res);
  if (!userId) return;

  try {
    const { data: results } = await ExamResultService.findByUserId(userId, 1, 1000);

    if (!results || results.length === 0) {
      res.json({
        message: 'No results found for analytics',
        analytics: {
          totalExams: 0,
          averageScore: 0,
          bestScore: 0,
          improvementTrend: 0,
          topicPerformance: {}
        }
      });
      return;
    }

    const totalExams = results.length;
    const averageScore = results.reduce((sum, result) => sum + result.score, 0) / totalExams;
    const bestScore = Math.max(...results.map(result => result.score));

    const midpoint = Math.floor(totalExams / 2);
    const firstHalf = results.slice(0, midpoint);
    const secondHalf = results.slice(midpoint);

    const firstHalfAvg = firstHalf.length > 0
      ? firstHalf.reduce((sum, result) => sum + result.score, 0) / firstHalf.length
      : 0;
    const secondHalfAvg = secondHalf.length > 0
      ? secondHalf.reduce((sum, result) => sum + result.score, 0) / secondHalf.length
      : 0;

    const improvementTrend = secondHalfAvg - firstHalfAvg;
    const topicPerformance: { [key: string]: { count: number; averageScore: number } } = {};

    res.json({
      message: 'Analytics summary retrieved successfully',
      analytics: {
        totalExams,
        averageScore: Math.round(averageScore * 100) / 100,
        bestScore,
        improvementTrend: Math.round(improvementTrend * 100) / 100,
        topicPerformance,
        recentResults: results.slice(0, 5).map(result => ({
          id: result.id,
          examId: result.exam_id,
          score: result.score,
          createdAt: result.created_at
        }))
      }
    });

  } catch (error: any) {
    logger.error('[result/analytics] Analytics summary error', {
      userId,
      message: error?.message,
      stack: error?.stack,
    });
    res.status(500).json({
      error: 'Could not load summary',
      message: 'We could not load your analytics summary right now. Please try again.'
    });
  }
}));

/**
 * @route   GET /api/result/:id
 * @desc    Get a specific exam result owned by the authenticated user
 * @access  Private
 */
router.get('/:id', asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const userId = requireAuthenticatedUserId(req, res);
  if (!userId) return;

  const { id } = req.params;

  try {
    const result = await ExamResultService.findByIdForUser(id!, userId);

    if (!result) {
      res.status(404).json({
        error: 'Result not found',
        message: 'We could not find that exam result.'
      });
      return;
    }

    res.json({
      message: 'Exam result retrieved successfully',
      result: {
        id: result.id,
        examId: result.exam_id,
        score: result.score,
        totalQuestions: result.total_questions,
        correctAnswers: result.correct_answers,
        timeTaken: result.time_taken,
        answers: result.answers,
        feedback: result.feedback,
        createdAt: result.created_at
      }
    });

  } catch (error: any) {
    logger.error('[result/get] Get result error', {
      resultId: id,
      userId,
      message: error?.message,
      stack: error?.stack,
    });
    res.status(500).json({
      error: 'Could not load result',
      message: 'We could not load that exam result right now. Please try again.'
    });
  }
}));

/**
 * @route   DELETE /api/result/:id
 * @desc    Delete an exam result owned by the authenticated user
 * @access  Private
 */
router.delete('/:id', asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
  const userId = requireAuthenticatedUserId(req, res);
  if (!userId) return;

  const { id } = req.params;

  try {
    const deleted = await ExamResultService.deleteForUser(id!, userId);

    if (!deleted) {
      res.status(404).json({
        error: 'Result not found',
        message: 'We could not find that exam result.'
      });
      return;
    }

    res.json({
      message: 'Exam result deleted successfully'
    });

  } catch (error: any) {
    logger.error('[result/delete] Result deletion error', {
      resultId: id,
      userId,
      message: error?.message,
      stack: error?.stack,
    });
    res.status(500).json({
      error: 'Could not delete result',
      message: 'We could not remove that exam result right now. Please try again.'
    });
  }
}));

export default router;
