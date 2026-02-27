import { body, validationResult } from 'express-validator';

/**
 * Middleware to check validation results and return errors
 */
export function handleValidationErrors(req, res, next) {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    return res.status(400).json({
      error: 'Validation failed',
      details: errors.array().map(e => ({ field: e.path, message: e.msg })),
    });
  }
  next();
}

/**
 * Sanitize a string value to prevent NoSQL injection.
 * Strips leading $ (blocks $gt, $ne etc.) but keeps dots
 * intact so that email addresses and other values are preserved.
 */
export function sanitizeInput(value) {
  if (typeof value === 'string') {
    return value.replace(/^\$/, '');
  }
  return value;
}

/**
 * Validation rules for teacher registration
 */
export const validateTeacherRegister = [
  body('name')
    .trim()
    .notEmpty().withMessage('Name is required')
    .isLength({ min: 2, max: 100 }).withMessage('Name must be 2-100 characters')
    .escape(),
  body('email')
    .trim()
    .notEmpty().withMessage('Email is required')
    .isEmail().withMessage('Invalid email address')
    .normalizeEmail(),
  body('teacherId')
    .trim()
    .notEmpty().withMessage('Teacher ID is required')
    .isLength({ min: 1, max: 50 }).withMessage('Teacher ID must be 1-50 characters')
    .matches(/^[a-zA-Z0-9_-]+$/).withMessage('Teacher ID can only contain letters, numbers, hyphens, and underscores'),
  body('instituteName')
    .trim()
    .notEmpty().withMessage('Institute name is required')
    .isLength({ min: 2, max: 200 }).withMessage('Institute name must be 2-200 characters'),
  body('password')
    .notEmpty().withMessage('Password is required')
    .isLength({ min: 8 }).withMessage('Password must be at least 8 characters')
    .matches(/[A-Z]/).withMessage('Password must contain at least one uppercase letter')
    .matches(/[a-z]/).withMessage('Password must contain at least one lowercase letter')
    .matches(/[0-9]/).withMessage('Password must contain at least one number'),
  handleValidationErrors,
];

/**
 * Validation rules for teacher login
 */
export const validateTeacherLogin = [
  body('email')
    .trim()
    .notEmpty().withMessage('Email is required')
    .isEmail().withMessage('Invalid email address')
    .normalizeEmail(),
  body('password')
    .notEmpty().withMessage('Password is required'),
  handleValidationErrors,
];

/**
 * Validation rules for student registration
 */
export const validateStudentRegister = [
  body('name')
    .trim()
    .notEmpty().withMessage('Name is required')
    .isLength({ min: 2, max: 100 }).withMessage('Name must be 2-100 characters')
    .escape(),
  body('email')
    .trim()
    .notEmpty().withMessage('Email is required')
    .isEmail().withMessage('Invalid email address')
    .normalizeEmail(),
  body('studentId')
    .trim()
    .notEmpty().withMessage('Student ID is required')
    .isLength({ min: 1, max: 50 }).withMessage('Student ID must be 1-50 characters')
    .matches(/^[a-zA-Z0-9_-]+$/).withMessage('Student ID can only contain letters, numbers, hyphens, and underscores'),
  body('instituteName')
    .trim()
    .notEmpty().withMessage('Institute name is required')
    .isLength({ min: 2, max: 200 }).withMessage('Institute name must be 2-200 characters'),
  body('password')
    .notEmpty().withMessage('Password is required')
    .isLength({ min: 8 }).withMessage('Password must be at least 8 characters')
    .matches(/[A-Z]/).withMessage('Password must contain at least one uppercase letter')
    .matches(/[a-z]/).withMessage('Password must contain at least one lowercase letter')
    .matches(/[0-9]/).withMessage('Password must contain at least one number'),
  handleValidationErrors,
];

/**
 * Validation rules for student login
 */
export const validateStudentLogin = [
  body('email')
    .trim()
    .notEmpty().withMessage('Email is required')
    .isEmail().withMessage('Invalid email address')
    .normalizeEmail(),
  body('password')
    .notEmpty().withMessage('Password is required'),
  handleValidationErrors,
];

/**
 * Validation rules for scheduling a meeting
 */
export const validateMeeting = [
  body('studentId')
    .trim()
    .notEmpty().withMessage('Student ID is required'),
  body('date')
    .trim()
    .notEmpty().withMessage('Date is required')
    .isISO8601().withMessage('Invalid date format'),
  body('time')
    .trim()
    .notEmpty().withMessage('Time is required'),
  body('agenda')
    .optional()
    .trim()
    .isLength({ max: 500 }).withMessage('Agenda must be under 500 characters'),
  body('notes')
    .optional()
    .trim()
    .isLength({ max: 1000 }).withMessage('Notes must be under 1000 characters'),
  handleValidationErrors,
];

/**
 * Validation rules for sending a message
 */
export const validateMessage = [
  body('studentId')
    .trim()
    .notEmpty().withMessage('Student ID is required'),
  body('message')
    .trim()
    .notEmpty().withMessage('Message is required')
    .isLength({ max: 2000 }).withMessage('Message must be under 2000 characters'),
  body('subject')
    .optional()
    .trim()
    .isLength({ max: 200 }).withMessage('Subject must be under 200 characters'),
  handleValidationErrors,
];
