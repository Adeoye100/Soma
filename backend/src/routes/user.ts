import { Router, Request, Response } from 'express';
import { body } from 'express-validator';
import multer from 'multer';
import { asyncHandler } from '@/middleware/errorHandler';
import { AuthenticatedRequest } from '@/middleware/auth';
import { checkValidationResult } from '@/middleware/requestValidator';
import { UserProfileService, validateAndSanitizeAvatarBuffer } from '@/services/userProfileService';
import { pinnedQuestionService } from '@/services/pinnedQuestionService';
import { studyReminderService } from '@/services/studyReminderService';
import { accountAbuseService } from '@/services/accountAbuseService';
import { dailyExamLimitService } from '@/services/dailyExamLimitService';
import { logger } from '@/shared/utils/logger';

const router = Router();

const storage = multer.memoryStorage();
const avatarUpload = multer({
  storage,
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Please upload a PNG, JPG, or WEBP image for your profile photo.'));
    }
  }
});

const handleAvatarUpload = (req: Request, res: Response, next: (err?: any) => void) => {
  avatarUpload.single('avatar')(req, res, (err: any) => {
    if (!err) return next();
    logger.warn('[user/avatar] Avatar upload rejected by multer', {
      code: err?.code,
      message: err?.message,
      userId: (req as AuthenticatedRequest).user?.id,
    });
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
      res.status(400).json({
        error: 'Photo too large',
        message: 'Your profile photo must be smaller than 5 MB.',
      });
      return;
    }
    res.status(400).json({
      error: 'Invalid photo',
      message: err.message || 'Please upload a valid PNG, JPG, or WEBP image.',
    });
  });
};

/**
 * @route   GET /api/user/profile
 * @desc    Get current user's profile
 * @access  Private
 */
router.get('/profile',
  asyncHandler(async (req: Request, res: Response) => {
    const userId = (req as AuthenticatedRequest).user?.id;
    if (!userId) {
      res.status(401).json({ error: 'Sign in required', message: 'Please sign in to continue.' });
      return;
    }

    try {
      const profile = await UserProfileService.getProfile(userId);
      res.json({ message: 'Profile retrieved successfully', profile });
    } catch (error: any) {
      logger.error('[user/profile] Get profile error', {
        userId,
        message: error?.message,
        stack: error?.stack,
      });
      res.status(500).json({ error: 'Could not load profile', message: 'We could not load your profile right now. Please try again.' });
    }
  })
);

/**
 * @route   PATCH /api/user/profile
 * @desc    Update user profile
 * @access  Private
 */
router.patch('/profile',
  body('display_name').optional().isLength({ min: 1, max: 100 }).withMessage('Display name must be between 1 and 100 characters.'),
  body('username').optional().isLength({ min: 3, max: 30 }).matches(/^[a-zA-Z0-9_]+$/).withMessage('Username must be 3 to 30 letters, numbers, or underscores.'),
  body('country').optional().isLength({ min: 2, max: 50 }).withMessage('Country must be between 2 and 50 characters.'),
  body('avatar_url')
    .optional()
    .isURL({ protocols: ['https'], require_protocol: true })
    .withMessage('Profile photo links must use https.'),
  checkValidationResult,
  asyncHandler(async (req: Request, res: Response) => {
    const userId = (req as AuthenticatedRequest).user?.id;
    if (!userId) {
      res.status(401).json({ error: 'Sign in required', message: 'Please sign in to continue.' });
      return;
    }

    const { display_name, username, country, avatar_url } = req.body;
    const updates: any = {};
    if (display_name !== undefined) updates.display_name = display_name;
    if (username !== undefined) updates.username = username;
    if (country !== undefined) updates.country = country;
    if (avatar_url !== undefined) updates.avatar_url = avatar_url;

    try {
      const profile = await UserProfileService.updateProfile(userId, updates);
      res.json({ message: 'Profile updated successfully', profile });
    } catch (error: any) {
      logger.error('[user/profile] Update profile error', {
        userId,
        message: error?.message,
        stack: error?.stack,
      });
      res.status(500).json({ error: 'Could not update profile', message: 'We could not save your profile changes right now. Please try again.' });
    }
  })
);

/**
 * @route   POST /api/user/avatar
 * @desc    Upload avatar image (magic-byte validated and re-encoded to strip metadata)
 * @access  Private
 */
router.post('/avatar',
  handleAvatarUpload,
  asyncHandler(async (req: Request, res: Response) => {
    const userId = (req as AuthenticatedRequest).user?.id;
    if (!userId) {
      res.status(401).json({ error: 'Sign in required', message: 'Please sign in to continue.' });
      return;
    }

    const file = req.file;
    if (!file || !file.buffer) {
      res.status(400).json({ error: 'Missing photo', message: 'Please choose an image file to upload.' });
      return;
    }

    let sanitized: { buffer: Buffer; mimeType: string; ext: string };
    try {
      sanitized = await validateAndSanitizeAvatarBuffer(file.buffer);
    } catch (validationErr: any) {
      logger.warn('[user/avatar] Magic-byte or image sanitization rejected upload', {
        userId,
        declaredMime: file.mimetype,
        error: validationErr?.message,
      });
      res.status(400).json({
        error: 'Invalid photo',
        message: 'That file does not appear to be a valid PNG, JPG, or WEBP image.',
      });
      return;
    }

    try {
      const avatarUrl = await UserProfileService.uploadAvatar(userId, sanitized.buffer, sanitized.mimeType);
      res.json({ message: 'Avatar uploaded successfully', avatarUrl });
    } catch (error: any) {
      logger.error('[user/avatar] Avatar upload error', {
        userId,
        message: error?.message,
        stack: error?.stack,
      });
      res.status(500).json({ error: 'Could not upload photo', message: 'We could not update your profile picture right now. Please try again.' });
    }
  })
);

/**
 * @route   GET /api/user/pins
 * @desc    List Knowledge Vault pinned questions owned by the authenticated user
 * @access  Private
 */
router.get('/pins',
  asyncHandler(async (req: Request, res: Response) => {
    const userId = (req as AuthenticatedRequest).user?.id;
    if (!userId) {
      res.status(401).json({ error: 'Sign in required', message: 'Please sign in to continue.' });
      return;
    }

    try {
      const pins = await pinnedQuestionService.listPins(userId);
      res.json({ success: true, pins });
    } catch (error: any) {
      logger.error('[user/pins] Failed to list pins', {
        userId,
        message: error?.message,
        stack: error?.stack,
      });
      res.status(500).json({
        error: 'Could not load pinned questions',
        message: 'We could not load your saved questions right now. Please try again.',
      });
    }
  })
);

/**
 * @route   PUT /api/user/pins
 * @desc    Upsert a Knowledge Vault pinned question for the authenticated user
 * @access  Private
 */
router.put('/pins',
  body('id').isString().trim().isLength({ min: 1, max: 160 }).withMessage('Pin ID is required.'),
  body('question').isString().trim().isLength({ min: 1, max: 2000 }).withMessage('Question text is required.'),
  body('answer').isString().trim().isLength({ min: 1, max: 4000 }).withMessage('Answer text is required.'),
  body('topic').optional().isString().trim().isLength({ max: 120 }),
  body('sourceTitle').optional().isString().trim().isLength({ max: 200 }),
  body('options').optional().isArray({ max: 10 }),
  checkValidationResult,
  asyncHandler(async (req: Request, res: Response) => {
    const userId = (req as AuthenticatedRequest).user?.id;
    if (!userId) {
      res.status(401).json({ error: 'Sign in required', message: 'Please sign in to continue.' });
      return;
    }

    try {
      const saved = await pinnedQuestionService.upsertPin(userId, {
        id: req.body.id,
        question: req.body.question,
        answer: req.body.answer,
        topic: req.body.topic || 'General',
        options: req.body.options,
        sourceTitle: req.body.sourceTitle,
        pinnedAt: typeof req.body.pinnedAt === 'string' ? req.body.pinnedAt : new Date().toISOString(),
      });
      res.status(200).json({ success: true, pin: saved });
    } catch (error: any) {
      logger.error('[user/pins] Failed to save pin', {
        userId,
        message: error?.message,
        stack: error?.stack,
      });
      res.status(500).json({
        error: 'Could not save pinned question',
        message: 'We could not save that pinned question right now. Please try again.',
      });
    }
  })
);

/**
 * @route   DELETE /api/user/pins/:id
 * @desc    Delete a Knowledge Vault pinned question owned by the authenticated user
 * @access  Private
 */
router.delete('/pins/:id',
  asyncHandler(async (req: Request, res: Response) => {
    const userId = (req as AuthenticatedRequest).user?.id;
    const pinId = String(req.params.id || '').trim();
    if (!userId) {
      res.status(401).json({ error: 'Sign in required', message: 'Please sign in to continue.' });
      return;
    }
    if (!pinId) {
      res.status(400).json({ error: 'Missing pin', message: 'Please choose a pinned question to remove.' });
      return;
    }

    try {
      const deleted = await pinnedQuestionService.deletePin(userId, pinId);
      if (!deleted) {
        res.status(404).json({ error: 'Not found', message: 'We could not find that pinned question.' });
        return;
      }
      res.status(200).json({ success: true, deleted: true });
    } catch (error: any) {
      logger.error('[user/pins] Failed to delete pin', {
        userId,
        pinId,
        message: error?.message,
        stack: error?.stack,
      });
      res.status(500).json({
        error: 'Could not delete pinned question',
        message: 'We could not remove that pinned question right now. Please try again.',
      });
    }
  })
);

/**
 * @route   GET /api/user/study-reminder
 * @desc    Get daily study reminder onboarding preferences for the authenticated user
 * @access  Private
 */
router.get('/study-reminder',
  asyncHandler(async (req: Request, res: Response) => {
    const userId = (req as AuthenticatedRequest).user?.id;
    if (!userId) {
      res.status(401).json({ error: 'Sign in required', message: 'Please sign in to continue.' });
      return;
    }

    try {
      const reminder = await studyReminderService.getPreferences(userId);
      res.status(200).json({ success: true, reminder });
    } catch (error: any) {
      logger.error('[user/study-reminder] Failed to load preferences', {
        userId,
        message: error?.message,
        stack: error?.stack,
      });
      res.status(500).json({
        error: 'Could not load reminder settings',
        message: 'We could not load your daily reminder settings right now. Please try again.',
      });
    }
  })
);

/**
 * @route   PUT /api/user/study-reminder
 * @desc    Save daily study reminder onboarding preferences for the authenticated user
 * @access  Private
 */
router.put('/study-reminder',
  body('enabled').isBoolean().withMessage('enabled must be a boolean.'),
  body('reminderTime')
    .isString()
    .matches(/^([01]\d|2[0-3]):[0-5]\d$/)
    .withMessage('reminderTime must be in 24-hour HH:MM format.'),
  body('timezone').optional().isString().trim().isLength({ min: 1, max: 80 }),
  body('daysOfWeek').optional().isArray({ min: 1, max: 7 }),
  body('emailEnabled').optional().isBoolean(),
  body('onboardingCompleted').optional().isBoolean(),
  checkValidationResult,
  asyncHandler(async (req: Request, res: Response) => {
    const userId = (req as AuthenticatedRequest).user?.id;
    if (!userId) {
      res.status(401).json({ error: 'Sign in required', message: 'Please sign in to continue.' });
      return;
    }

    try {
      const reminder = await studyReminderService.upsertPreferences(userId, {
        enabled: Boolean(req.body.enabled),
        reminderTime: req.body.reminderTime,
        timezone: req.body.timezone || 'UTC',
        daysOfWeek: Array.isArray(req.body.daysOfWeek) ? req.body.daysOfWeek : [0, 1, 2, 3, 4, 5, 6],
        emailEnabled: Boolean(req.body.emailEnabled),
        onboardingCompleted: req.body.onboardingCompleted !== false,
      });
      res.status(200).json({ success: true, reminder });
    } catch (error: any) {
      logger.error('[user/study-reminder] Failed to save preferences', {
        userId,
        message: error?.message,
        stack: error?.stack,
      });
      res.status(500).json({
        error: 'Could not save reminder settings',
        message: 'We could not save your daily reminder right now. Please try again.',
      });
    }
  })
);

/**
 * @route   GET /api/user/trust-status
 * @desc    Return 3-layer account abuse trust status and lifetime starter exam allowance
 * @access  Private
 */
router.get(
  '/trust-status',
  asyncHandler(async (req: AuthenticatedRequest, res: Response) => {
    const user = req.user;
    if (!user?.id) {
      res.status(401).json({ error: 'Sign in required', message: 'Please sign in to continue.' });
      return;
    }

    const rawDevice =
      typeof req.headers['x-somma-device'] === 'string' ? req.headers['x-somma-device'] : null;

    const [trust, quota] = await Promise.all([
      accountAbuseService.getUserTrustStatus(user, rawDevice),
      dailyExamLimitService.getQuotaStatusAsync(user.id, user.email, new Date(), user.role),
    ]);

    res.status(200).json({
      success: true,
      trust,
      quota,
    });
  })
);

export default router;
