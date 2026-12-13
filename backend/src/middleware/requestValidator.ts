import { Request, Response, NextFunction } from 'express';
import { body, param, query, validationResult } from 'express-validator';
import { ValidationError } from './errorHandler';
import { logger } from '@/shared/utils/logger';
import {
  dailyExamLimitService,
  STANDARD_MAX_MATERIALS,
  ADMIN_MAX_MATERIALS,
} from '@/services/dailyExamLimitService';

/**
 * Request Validation Middleware
 * Validates incoming requests using express-validator
 */

/**
 * Check validation result and throw error if validation fails
 */
export const checkValidationResult = (
  req: Request,
  res: Response,
  next: NextFunction
): void => {
  const errors = validationResult(req);
  
  if (!errors.isEmpty()) {
    const formattedErrors = errors.array().map(error => ({
      field: error.type === 'field' ? error.path : error.type,
      message: error.msg,
      value: error.type === 'field' ? error.value : undefined,
      location: error.type === 'field' ? error.location : 'body'
    }));

    logger.warn('[requestValidator] Validation failed', {
      method: req.method,
      path: req.originalUrl || req.path,
      ip: req.ip,
      errors: formattedErrors,
    });

    const primaryMessage =
      typeof formattedErrors[0]?.message === 'string' && formattedErrors[0].message.trim().length > 0
        ? formattedErrors[0].message
        : 'Please check your details and try again.';

    throw new ValidationError(primaryMessage, {
      errors: formattedErrors,
      totalErrors: errors.array().length
    });
  }
  
  next();
};

/**
 * Common validation rules
 */
export const commonValidations = {
  email: body('email')
    .isEmail()
    .normalizeEmail()
    .withMessage('Must be a valid email address'),
  
  password: body('password')
    .isLength({ min: 8 })
    .withMessage('Password must be at least 8 characters long')
    .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]/)
    .withMessage('Password must contain at least one lowercase letter, one uppercase letter, one number, and one special character'),
  
  id: param('id')
    .isUUID()
    .withMessage('ID must be a valid UUID'),
  
  page: query('page')
    .optional()
    .isInt({ min: 1 })
    .withMessage('Page must be a positive integer'),
  
  limit: query('limit')
    .optional()
    .isInt({ min: 1, max: 100 })
    .withMessage('Limit must be between 1 and 100'),
  
  sortBy: query('sortBy')
    .optional()
    .isIn(['createdAt', 'updatedAt', 'name', 'email'])
    .withMessage('sortBy must be one of: createdAt, updatedAt, name, email'),
  
  sortOrder: query('sortOrder')
    .optional()
    .isIn(['asc', 'desc'])
    .withMessage('sortOrder must be either asc or desc')
};

/**
 * Authentication validation rules
 */
export const authValidation = {
  register: [
    body('email')
      .isEmail()
      .normalizeEmail()
      .withMessage('Must be a valid email address'),
    body('password')
      .isLength({ min: 8 })
      .withMessage('Password must be at least 8 characters long')
      .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]/)
      .withMessage('Password must contain at least one lowercase letter, one uppercase letter, one number, and one special character'),
    body('confirmPassword')
      .custom((value, { req }) => {
        if (value !== req.body.password) {
          throw new Error('Password confirmation does not match password');
        }
        return true;
      }),
    body('firstName')
      .trim()
      .isLength({ min: 2, max: 50 })
      .withMessage('First name must be between 2 and 50 characters'),
    body('lastName')
      .trim()
      .isLength({ min: 2, max: 50 })
      .withMessage('Last name must be between 2 and 50 characters'),
    body('role')
      .optional()
      .isIn(['student', 'educator'])
      .withMessage('Role must be either student or educator'),
    checkValidationResult
  ],
  
  login: [
    body('email')
      .isEmail()
      .normalizeEmail()
      .withMessage('Must be a valid email address'),
    body('password')
      .notEmpty()
      .withMessage('Password is required'),
    checkValidationResult
  ],
  
  refreshToken: [
    body('refreshToken')
      .notEmpty()
      .withMessage('Refresh token is required'),
    checkValidationResult
  ],
  
  forgotPassword: [
    body('email')
      .isEmail()
      .normalizeEmail()
      .withMessage('Must be a valid email address'),
    checkValidationResult
  ],
  
  resetPassword: [
    body('token')
      .notEmpty()
      .withMessage('Reset token is required'),
    body('password')
      .isLength({ min: 8 })
      .withMessage('Password must be at least 8 characters long')
      .matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]/)
      .withMessage('Password must contain at least one lowercase letter, one uppercase letter, one number, and one special character'),
    body('confirmPassword')
      .custom((value, { req }) => {
        if (value !== req.body.password) {
          throw new Error('Password confirmation does not match password');
        }
        return true;
      }),
    checkValidationResult
  ]
};

/**
 * Exam validation rules
 */
export const examValidation = {
  createExam: [
    body('title')
      .trim()
      .isLength({ min: 3, max: 100 })
      .withMessage('Title must be between 3 and 100 characters'),
    body('description')
      .optional()
      .trim()
      .isLength({ max: 500 })
      .withMessage('Description must be less than 500 characters'),
    body('type')
      .isIn(['OBJECTIVE', 'SHORT_ANSWER', 'ESSAY'])
      .withMessage('Type must be one of: OBJECTIVE, SHORT_ANSWER, ESSAY'),
    body('difficulty')
      .isIn(['easy', 'medium', 'hard'])
      .withMessage('Difficulty must be one of: easy, medium, hard'),
    body('numQuestions')
      .isInt({ min: 1, max: 50 })
      .withMessage('Number of questions must be between 1 and 50'),
    body('timeLimit')
      .optional()
      .isInt({ min: 1, max: 300 })
      .withMessage('Time limit must be between 1 and 300 minutes'),
    body('materials')
      .optional()
      .isArray()
      .withMessage('Study materials must be provided as a list.')
      .bail()
      .custom((value, { req }) => {
        const isExempt = dailyExamLimitService.isExemptUser((req as any)?.user);
        const maxAllowed = isExempt ? ADMIN_MAX_MATERIALS : STANDARD_MAX_MATERIALS;
        if (Array.isArray(value) && value.length > maxAllowed) {
          throw new Error(`You can attach up to ${maxAllowed} study materials at a time.`);
        }
        return true;
      }),
    body('materials.*.content')
      .notEmpty()
      .withMessage('Material content is required'),
    body('materials.*.mimeType')
      .isIn([
        'application/pdf',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'text/plain',
        'text/markdown',
        'image/png',
        'image/jpeg',
        'image/webp',
      ])
      .withMessage('Unsupported file type. Allowed: application/pdf, DOCX, PPTX, text/plain, text/markdown, image/png, image/jpeg, image/webp'),
    checkValidationResult
  ],
  
  submitAnswer: [
    body('examId')
      .isUUID()
      .withMessage('Valid exam ID is required'),
    body('questionId')
      .isUUID()
      .withMessage('Valid question ID is required'),
    body('answer')
      .notEmpty()
      .withMessage('Answer is required'),
    checkValidationResult
  ],
  
  completeExam: [
    body('examId')
      .isUUID()
      .withMessage('Valid exam ID is required'),
    body('answers')
      .isArray({ min: 1, max: 100 })
      .withMessage('Answers must contain between 1 and 100 entries')
      .custom((answers: unknown[]) => {
        const seen = new Set<string>();
        for (const item of answers) {
          const qid = typeof (item as any)?.questionId === 'string'
            ? (item as any).questionId.trim().toLowerCase()
            : '';
          if (qid && seen.has(qid)) {
            throw new Error('Duplicate questionId entries are not allowed');
          }
          if (qid) seen.add(qid);
        }
        return true;
      }),
    body('answers.*.questionId')
      .isUUID()
      .withMessage('Valid question ID is required'),
    body('answers.*.answer')
      .isString()
      .trim()
      .isLength({ min: 1, max: 4000 })
      .withMessage('Each answer must be between 1 and 4000 characters'),
    checkValidationResult
  ]
};

/**
 * Shared pagination bounds & service-level clamp (SEC-005)
 */
export const MAX_PAGE_NUMBER = 1000;
export const MAX_PAGE_LIMIT = 100;
export const DEFAULT_PAGE_LIMIT = 10;

export function clampPagination(
  rawPage: unknown,
  rawLimit: unknown,
  maxLimit: number = MAX_PAGE_LIMIT,
  maxPage: number = MAX_PAGE_NUMBER
): { page: number; limit: number; offset: number } {
  const parsedPage = typeof rawPage === 'number' ? rawPage : Number(rawPage);
  const parsedLimit = typeof rawLimit === 'number' ? rawLimit : Number(rawLimit);

  const page = Number.isFinite(parsedPage) && parsedPage >= 1
    ? Math.min(maxPage, Math.floor(parsedPage))
    : 1;
  const limit = Number.isFinite(parsedLimit) && parsedLimit >= 1
    ? Math.min(maxLimit, Math.floor(parsedLimit))
    : DEFAULT_PAGE_LIMIT;

  return {
    page,
    limit,
    offset: (page - 1) * limit,
  };
}

export const paginationValidation = [
  query('page')
    .optional()
    .isInt({ min: 1, max: MAX_PAGE_NUMBER })
    .withMessage(`Page must be a positive integer between 1 and ${MAX_PAGE_NUMBER}`),
  query('limit')
    .optional()
    .isInt({ min: 1, max: MAX_PAGE_LIMIT })
    .withMessage(`Limit must be a positive integer between 1 and ${MAX_PAGE_LIMIT}`),
  checkValidationResult,
];

/**
 * Material validation rules
 */
export const materialValidation = {
  uploadMaterial: [
    body('title')
      .trim()
      .isLength({ min: 1, max: 100 })
      .withMessage('Title is required and must be less than 100 characters'),
    body('description')
      .optional()
      .trim()
      .isLength({ max: 500 })
      .withMessage('Description must be less than 500 characters'),
    body('content')
      .notEmpty()
      .withMessage('Content is required'),
    body('mimeType')
      .isIn(['application/pdf', 'text/plain', 'image/png', 'image/jpeg', 'image/jpg', 'image/webp'])
      .withMessage('Unsupported file type'),
    checkValidationResult
  ]
};

/**
 * Result validation rules
 */
export const resultValidation = {
  getExamResults: [
    param('examId')
      .isUUID()
      .withMessage('Valid exam ID is required'),
    query('page')
      .optional()
      .isInt({ min: 1 })
      .withMessage('Page must be a positive integer'),
    query('limit')
      .optional()
      .isInt({ min: 1, max: 100 })
      .withMessage('Limit must be between 1 and 100'),
    checkValidationResult
  ]
};

/**
 * Generic validation middleware factory
 */
export const createValidationMiddleware = (validations: any[]) => {
  return [...validations];
};

/**
 * File upload validation
 */
export const fileValidation = {
  singleFile: [
    body('file')
      .custom((value, { req }) => {
        if (!req.file) {
          throw new Error('File is required');
        }
        return true;
      }),
    checkValidationResult
  ],
  
  multipleFiles: [
    body('files')
      .custom((value, { req }) => {
        if (!req.files || !Array.isArray(req.files) || req.files.length === 0) {
          throw new Error('At least one file is required');
        }
        return true;
      }),
    checkValidationResult
  ]
};

/**
 * Sanitization middleware
 */
export const sanitizeInput = (req: Request, res: Response, next: NextFunction): void => {
  // Sanitize string inputs to prevent XSS
  const sanitizeString = (str: string): string => {
    return str
      .replace(/[<>]/g, '') // Remove angle brackets
      .replace(/javascript:/gi, '') // Remove javascript: protocols
      .replace(/on\w+=/gi, '') // Remove event handlers
      .trim();
  };

  // Recursively sanitize object properties with depth limit
  const sanitizeObject = (obj: any, depth: number = 0): any => {
    // Prevent excessive recursion (DoS protection)
    if (depth > 20) {
      throw new Error('Input nested too deeply');
    }

    if (typeof obj === 'string') {
      return sanitizeString(obj);
    }
    
    if (Array.isArray(obj)) {
      // Limit array length (DoS protection)
      if (obj.length > 1000) {
        throw new Error('Input array too large');
      }
      return obj.map(item => sanitizeObject(item, depth + 1));
    }
    
    if (obj && typeof obj === 'object') {
      // Limit number of keys (DoS protection)
      if (Object.keys(obj).length > 100) {
        throw new Error('Input object has too many properties');
      }

      const sanitized: any = {};
      for (const [key, value] of Object.entries(obj)) {
        sanitized[key] = sanitizeObject(value, depth + 1);
      }
      return sanitized;
    }
    
    return obj;
  };

  // Sanitize request body, query, and params
  if (req.body && typeof req.body === 'object') {
    req.body = sanitizeObject(req.body);
  }
  
  if (req.query && typeof req.query === 'object') {
    req.query = sanitizeObject(req.query);
  }
  
  if (req.params && typeof req.params === 'object') {
    req.params = sanitizeObject(req.params);
  }

  next();
};

export default {
  checkValidationResult,
  commonValidations,
  authValidation,
  examValidation,
  materialValidation,
  resultValidation,
  fileValidation,
  createValidationMiddleware,
  sanitizeInput
};