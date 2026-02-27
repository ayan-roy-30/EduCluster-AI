import express from 'express';
import multer from 'multer';
import dotenv from 'dotenv';
import { MongoClient } from 'mongodb';
import xlsx from 'xlsx';
import { parse as parseCsv } from 'csv-parse/sync';
import { spawn } from 'child_process';
import fs from 'fs/promises';
import os from 'os';
import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import nodemailer from 'nodemailer';
import helmet from 'helmet';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import morgan from 'morgan';
import compression from 'compression';
import logger from './logger.js';
import {
  validateTeacherRegister,
  validateTeacherLogin,
  validateStudentRegister,
  validateStudentLogin,
  validateMeeting,
  validateMessage,
  sanitizeInput,
} from './validators.js';

// Load environment-specific config
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const envFile = process.env.NODE_ENV === 'production' ? '.env.production' : '.env';
dotenv.config({ path: path.resolve(__dirname, envFile) });

const app = express();

// ─── HTTPS enforcement in production ─────────────────────────────
if (process.env.NODE_ENV === 'production') {
  app.use((req, res, next) => {
    // trust proxy headers from reverse proxies (Netlify, Render, etc.)
    if (req.headers['x-forwarded-proto'] !== 'https') {
      return res.redirect(301, `https://${req.headers.host}${req.url}`);
    }
    next();
  });
  app.set('trust proxy', 1);
}

// ─── Compression ──────────────────────────────────────────────────
app.use(compression());

// ─── Security Middleware ───────────────────────────────────────────
// Helmet sets secure HTTP headers
app.use(helmet({
  contentSecurityPolicy: process.env.NODE_ENV === 'production' ? undefined : false,
  crossOriginEmbedderPolicy: false,
}));

// CORS configuration
const allowedOrigins = (process.env.CORS_ORIGINS || 'http://localhost:5173').split(',').map(s => s.trim());
app.use(cors({
  origin: (origin, callback) => {
    // Allow requests with no origin (mobile apps, curl, etc.)
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      callback(new Error('Not allowed by CORS'));
    }
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
  allowedHeaders: ['Content-Type', 'Authorization'],
}));

// Global rate limiter — 100 requests per 15 minutes per IP
const globalLimiter = rateLimit({
  windowMs: Number(process.env.RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
  max: Number(process.env.RATE_LIMIT_MAX) || 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please try again later.' },
  handler: (req, res, next, options) => {
    logger.warn(`Rate limit exceeded for IP: ${req.ip}`);
    res.status(options.statusCode).json(options.message);
  },
});
app.use(globalLimiter);

// Strict rate limiter for auth endpoints — 10 attempts per 15 minutes
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Please try again after 15 minutes.' },
  handler: (req, res, next, options) => {
    logger.warn(`Auth rate limit exceeded for IP: ${req.ip}, endpoint: ${req.path}`);
    res.status(options.statusCode).json(options.message);
  },
});

// HTTP request logging
const morganStream = { write: (msg) => logger.info(msg.trim()) };
app.use(morgan('short', { stream: morganStream }));

// Body parser with size limit
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));

// ─── Slow request logging ─────────────────────────────────────────
const SLOW_REQUEST_THRESHOLD_MS = Number(process.env.SLOW_REQUEST_MS) || 3000;
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    if (duration > SLOW_REQUEST_THRESHOLD_MS) {
      logger.warn(`Slow request: ${req.method} ${req.originalUrl} took ${duration}ms (threshold: ${SLOW_REQUEST_THRESHOLD_MS}ms)`, {
        method: req.method,
        url: req.originalUrl,
        statusCode: res.statusCode,
        durationMs: duration,
        ip: req.ip,
      });
    }
  });
  next();
});

// Sanitize all incoming request bodies to prevent NoSQL injection
app.use((req, _res, next) => {
  if (req.body && typeof req.body === 'object') {
    const sanitizeObj = (obj) => {
      const safeObj = {};
      for (const key of Object.keys(obj)) {
        // Sanitize keys: strip leading $ and dots (prevents $gt and nested field access)
        const safeKey = key.replace(/^\$/, '').replace(/\./g, '_');
        if (typeof obj[key] === 'string') {
          // Sanitize values: only strip leading $ (keep dots for emails etc.)
          safeObj[safeKey] = sanitizeInput(obj[key]);
        } else if (Array.isArray(obj[key])) {
          safeObj[safeKey] = obj[key].map(item =>
            typeof item === 'string' ? sanitizeInput(item) :
            (typeof item === 'object' && item !== null) ? sanitizeObj(item) : item
          );
        } else if (typeof obj[key] === 'object' && obj[key] !== null) {
          safeObj[safeKey] = sanitizeObj(obj[key]);
        } else {
          safeObj[safeKey] = obj[key];
        }
      }
      return safeObj;
    };
    req.body = sanitizeObj(req.body);
  }
  next();
});

const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-do-not-use-in-production-change-me';
if (!process.env.JWT_SECRET) {
  logger.warn('⚠️  JWT_SECRET is not set — using a default dev secret. Set a strong secret for production!');
}
const JWT_EXPIRES_IN = '1h'; // Short-lived access tokens
const REFRESH_TOKEN_EXPIRES_IN = '7d'; // Longer refresh tokens

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 25 * 1024 * 1024,
  },
});

const port = Number(process.env.PORT ?? 3001);
const mongoUri = process.env.MONGODB_URI || 'mongodb://localhost:27017';
const dbName = process.env.MONGODB_DB || 'bct';
const pythonBin = process.env.PYTHON_BIN || 'python';

// ─── Email configuration (Gmail SMTP) ──────────────────────────────
const SMTP_EMAIL = process.env.SMTP_EMAIL || '';
const SMTP_PASSWORD = process.env.SMTP_PASSWORD || '';

let mailTransporter = null;

if (SMTP_EMAIL && SMTP_PASSWORD) {
  mailTransporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
      user: SMTP_EMAIL,
      pass: SMTP_PASSWORD,
    },
  });

  // Verify connection on startup
  mailTransporter.verify()
    .then(() => logger.info('Email service connected (Gmail SMTP)'))
    .catch((err) => logger.warn('Email service failed to connect: ' + err.message));
} else {
  logger.warn('SMTP_EMAIL / SMTP_PASSWORD not set — email notifications disabled');
}

async function sendEmail({ to, subject, html }) {
  if (!mailTransporter) return; // silently skip if not configured
  try {
    await mailTransporter.sendMail({
      from: `"EduCluster AI" <${SMTP_EMAIL}>`,
      to,
      subject,
      html,
    });
  } catch (err) {
    // Log but don't fail the request if email fails
    logger.error('Email send error: ' + err.message);
  }
}

function buildWelcomeEmail(name, role, extra = '') {
  return `
    <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 32px; background: #f8fafc; border-radius: 12px;">
      <div style="text-align: center; margin-bottom: 24px;">
        <div style="display: inline-block; width: 48px; height: 48px; border-radius: 12px; background: linear-gradient(135deg, #3b82f6, #8b5cf6); line-height: 48px; color: white; font-size: 20px; font-weight: bold;">E</div>
      </div>
      <h2 style="text-align: center; color: #1e293b; margin: 0 0 8px;">Welcome to EduCluster AI!</h2>
      <p style="text-align: center; color: #64748b; margin: 0 0 24px;">Your ${role} account has been created successfully.</p>
      <div style="background: white; border-radius: 8px; padding: 20px; border: 1px solid #e2e8f0;">
        <p style="margin: 0 0 8px; color: #334155;"><strong>Name:</strong> ${name}</p>
        ${extra}
        <p style="margin: 8px 0 0; color: #334155;"><strong>Role:</strong> ${role.charAt(0).toUpperCase() + role.slice(1)}</p>
      </div>
      <p style="text-align: center; color: #64748b; font-size: 13px; margin-top: 24px;">You can now log in and start using the platform.</p>
      <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;" />
      <p style="text-align: center; color: #94a3b8; font-size: 12px; margin: 0;">&copy; 2026 EduCluster AI. All rights reserved.</p>
    </div>
  `;
}

function buildLoginNotificationEmail(name, role) {
  const now = new Date();
  const timeStr = now.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'full', timeStyle: 'short' });
  return `
    <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 32px; background: #f8fafc; border-radius: 12px;">
      <div style="text-align: center; margin-bottom: 24px;">
        <div style="display: inline-block; width: 48px; height: 48px; border-radius: 12px; background: linear-gradient(135deg, #3b82f6, #8b5cf6); line-height: 48px; color: white; font-size: 20px; font-weight: bold;">E</div>
      </div>
      <h2 style="text-align: center; color: #1e293b; margin: 0 0 8px;">Login Notification</h2>
      <p style="text-align: center; color: #64748b; margin: 0 0 24px;">Hi ${name}, you just logged into EduCluster AI.</p>
      <div style="background: white; border-radius: 8px; padding: 20px; border: 1px solid #e2e8f0;">
        <p style="margin: 0 0 8px; color: #334155;"><strong>Account:</strong> ${role.charAt(0).toUpperCase() + role.slice(1)}</p>
        <p style="margin: 0; color: #334155;"><strong>Time:</strong> ${timeStr}</p>
      </div>
      <p style="text-align: center; color: #ef4444; font-size: 13px; margin-top: 24px;">If this wasn't you, please change your password immediately.</p>
      <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;" />
      <p style="text-align: center; color: #94a3b8; font-size: 12px; margin: 0;">&copy; 2026 EduCluster AI. All rights reserved.</p>
    </div>
  `;
}

let mongoClient;

async function getDb() {
  if (!mongoClient) {
    mongoClient = new MongoClient(mongoUri);
    await mongoClient.connect();
    logger.info('Connected to MongoDB');
  }
  return mongoClient.db(dbName);
}

// ─── Database Indexes (run once on startup) ────────────────────────
async function ensureIndexes() {
  try {
    const db = await getDb();

    // Teachers collection indexes
    await db.collection('teachers').createIndex({ email: 1 }, { unique: true });
    await db.collection('teachers').createIndex({ teacherId: 1 }, { unique: true });

    // Students users collection indexes
    await db.collection('students_users').createIndex({ email: 1 }, { unique: true });
    await db.collection('students_users').createIndex({ studentId: 1 }, { unique: true });
    await db.collection('students_users').createIndex({ instituteName: 1 });

    // Students data collection indexes
    await db.collection('students').createIndex({ studentId: 1 });
    await db.collection('students').createIndex({ name: 1 });

    // Institutes collection index
    await db.collection('institutes').createIndex({ name: 1 }, { unique: true });

    // Meetings and messages
    await db.collection('meetings').createIndex({ studentId: 1 });
    await db.collection('meetings').createIndex({ teacherEmail: 1 });
    await db.collection('meetings').createIndex({ createdAt: -1 });
    await db.collection('messages').createIndex({ studentId: 1 });
    await db.collection('messages').createIndex({ createdAt: -1 });

    // Password reset tokens
    await db.collection('password_resets').createIndex({ token: 1 });
    await db.collection('password_resets').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });

    // Refresh tokens
    await db.collection('refresh_tokens').createIndex({ token: 1 });
    await db.collection('refresh_tokens').createIndex({ userId: 1 });
    await db.collection('refresh_tokens').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });

    logger.info('Database indexes ensured');
  } catch (err) {
    logger.error('Failed to create indexes: ' + err.message);
  }
}

function toNumber(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' && Number.isFinite(value)) return value;

  const str = String(value).trim();
  if (!str) return null;

  const num = Number(str);
  return Number.isFinite(num) ? num : null;
}

function normalizeHeader(header) {
  const h = String(header ?? '').trim();
  const compact = h.toLowerCase().replace(/\s+/g, ' ');

  const mapping = new Map([
    ['name', 'name'],
    ['student id', 'studentId'],
    ['attendance (%)', 'attendancePct'],
    ['attendance %', 'attendancePct'],
    ['bengali', 'bengali'],
    ['english', 'english'],
    ['math', 'math'],
    ['science', 'science'],
    ['total mark', 'totalMark'],
    ['total mark ', 'totalMark'],
    ['assignment score', 'assignmentScore'],
    ['assignment score ', 'assignmentScore'],
    ['class participation', 'classParticipation'],
    ['class participation score', 'classParticipationScore'],
    ['co-curricular activity', 'coCurricularActivity'],
    ['study hours per week', 'studyHoursPerWeek'],
  ]);

  return mapping.get(compact) ?? h;
}

function normalizeRecord(record) {
  const out = {};

  for (const [rawKey, rawValue] of Object.entries(record)) {
    const key = normalizeHeader(rawKey);
    out[key] = rawValue;
  }

  const name = String(out.name ?? '').trim();
  const studentId = String(out.studentId ?? '').trim();
  const attendancePct = toNumber(out.attendancePct);

  const bengali = toNumber(out.bengali);
  const english = toNumber(out.english);
  const math = toNumber(out.math);
  const science = toNumber(out.science);

  const totalMark = toNumber(out.totalMark);
  const assignmentScore = toNumber(out.assignmentScore);
  const classParticipation = toNumber(out.classParticipation);
  const classParticipationScore = toNumber(out.classParticipationScore);
  const studyHoursPerWeek = toNumber(out.studyHoursPerWeek);

  const coCurricularActivityRaw = String(out.coCurricularActivity ?? '').trim().toLowerCase();
  const coCurricularActivity = coCurricularActivityRaw === 'yes' ? true : coCurricularActivityRaw === 'no' ? false : null;

  return {
    name: name || null,
    studentId: studentId || null,
    attendancePct,
    bengali,
    english,
    math,
    science,
    totalMark,
    assignmentScore,
    classParticipation,
    classParticipationScore,
    coCurricularActivity,
    studyHoursPerWeek,
  };
}

function clusterFromPercent(percent) {
  if (percent >= 80) return 'High Performers';
  if (percent >= 65) return 'Steady Learners';
  if (percent >= 50) return 'Developing Skills';
  return 'Needs Support';
}

function computeOverallPercent(student) {
  if (typeof student.totalMark === 'number') {
    return student.totalMark <= 10 ? student.totalMark * 10 : student.totalMark;
  }

  const subjectScores = [student.bengali, student.english, student.math, student.science].filter(
    (v) => typeof v === 'number',
  );

  if (subjectScores.length === 0) return null;

  const avg = subjectScores.reduce((a, b) => a + b, 0) / subjectScores.length;
  return avg * 10;
}

function computeAnalysis(students, subjectFilter) {
  const normalized = students
    .map(normalizeRecord)
    .filter((s) => s.studentId || s.name);

  // Map subject filter values to student record keys
  const subjectKeyMap = {
    math: 'math',
    science: 'science',
    english: 'english',
    bengali: 'bengali',
  };

  const filterKey = subjectFilter ? subjectKeyMap[subjectFilter.toLowerCase()] : null;

  // When filtering by subject, use that subject's score instead of overall
  function getDisplayPercent(s) {
    if (filterKey) {
      const raw = s[filterKey];
      if (typeof raw !== 'number') return null;
      return raw <= 10 ? raw * 10 : raw;
    }
    return computeOverallPercent(s);
  }

  const withOverall = normalized.map((s) => {
    const overallPercent = getDisplayPercent(s);
    const overallCluster = overallPercent === null ? null : clusterFromPercent(overallPercent);
    return { ...s, overallPercent, overallCluster };
  });

  const clusterMeta = {
    'High Performers': {
      color: '#10b981',
      description: 'Consistently excellent performance across subjects',
    },
    'Steady Learners': {
      color: '#3b82f6',
      description: 'Good overall performance with room for improvement',
    },
    'Developing Skills': {
      color: '#f59e0b',
      description: 'Making progress, needs targeted support',
    },
    'Needs Support': {
      color: '#ef4444',
      description: 'Requires immediate intervention and additional resources',
    },
  };

  const clusterOrder = ['High Performers', 'Steady Learners', 'Developing Skills', 'Needs Support'];

  const clusters = clusterOrder.map((name) => {
    const members = withOverall.filter((s) => s.overallCluster === name && typeof s.overallPercent === 'number');
    const avgScore = members.length
      ? Math.round((members.reduce((a, b) => a + b.overallPercent, 0) / members.length) * 10) / 10
      : 0;

    return {
      name,
      count: members.length,
      avgScore,
      color: clusterMeta[name].color,
      description: clusterMeta[name].description,
    };
  });

  const scatterData = withOverall
    .filter((s) => typeof s.studyHoursPerWeek === 'number' && typeof s.overallPercent === 'number' && s.overallCluster)
    .slice(0, 500)
    .map((s) => ({
      studyHours: s.studyHoursPerWeek,
      score: Math.round(s.overallPercent),
      cluster: s.overallCluster,
      name: s.name ?? s.studentId ?? 'Student',
    }));

  const subjects = [
    { label: 'Bengali', key: 'bengali' },
    { label: 'English', key: 'english' },
    { label: 'Math', key: 'math' },
    { label: 'Science', key: 'science' },
  ];

  const subjectPerformance = subjects.map(({ label, key }) => {
    const counts = {
      'High Performers': 0,
      'Steady Learners': 0,
      'Developing Skills': 0,
      'Needs Support': 0,
    };

    for (const s of withOverall) {
      const raw = s[key];
      if (typeof raw !== 'number') continue;
      const subjectPct = raw <= 10 ? raw * 10 : raw;
      const c = clusterFromPercent(subjectPct);
      counts[c] += 1;
    }

    return {
      subject: label,
      highPerf: counts['High Performers'],
      steady: counts['Steady Learners'],
      developing: counts['Developing Skills'],
      needs: counts['Needs Support'],
    };
  });

  const atRiskCandidates = withOverall
    .filter((s) => typeof s.overallPercent === 'number')
    .sort((a, b) => a.overallPercent - b.overallPercent)
    .slice(0, 10);

  const atRiskStudents = atRiskCandidates.map((s) => {
    const weakSubjects = [];
    if (typeof s.bengali === 'number' && s.bengali < 5) weakSubjects.push('Bengali');
    if (typeof s.english === 'number' && s.english < 5) weakSubjects.push('English');
    if (typeof s.math === 'number' && s.math < 5) weakSubjects.push('Math');
    if (typeof s.science === 'number' && s.science < 5) weakSubjects.push('Science');

    return {
      name: s.name ?? 'Unknown',
      id: s.studentId ?? 'Unknown',
      avgScore: Math.round(s.overallPercent),
      subjects: weakSubjects.length ? weakSubjects : ['General'],
      lastActive: 'Unknown',
    };
  });

  const needsSupportCount = clusters.find((c) => c.name === 'Needs Support')?.count ?? 0;
  const highPerformersCount = clusters.find((c) => c.name === 'High Performers')?.count ?? 0;
  const totalStudents = withOverall.filter((s) => s.studentId || s.name).length;

  const lowAttendance = withOverall.filter((s) => typeof s.attendancePct === 'number' && s.attendancePct < 60).length;

  const subjectLabel = filterKey
    ? filterKey.charAt(0).toUpperCase() + filterKey.slice(1)
    : 'overall marks';

  const aiInsights = [
    {
      type: 'Alert',
      message: needsSupportCount
        ? `${needsSupportCount} students are in the 'Needs Support' cluster based on ${subjectLabel}.`
        : `No students currently fall into the Needs Support cluster for ${subjectLabel}.`,
      action: 'Review intervention plan',
      priority: needsSupportCount ? 'High' : 'Low',
    },
    {
      type: 'Insight',
      message: lowAttendance
        ? `${lowAttendance} students have attendance below 60%, which may correlate with lower performance.`
        : 'Attendance looks healthy overall (no students below 60%).',
      action: 'Monitor attendance trends',
      priority: lowAttendance ? 'Medium' : 'Low',
    },
    {
      type: 'Opportunity',
      message: highPerformersCount
        ? `${highPerformersCount} high performers identified. Consider providing enrichment materials to sustain growth.`
        : 'No high performers identified yet — verify that marks are entered correctly.',
      action: 'Share advanced resources',
      priority: highPerformersCount ? 'Medium' : 'Low',
    },
  ];

  const displaySubject = filterKey
    ? filterKey.charAt(0).toUpperCase() + filterKey.slice(1)
    : 'All Subjects';

  return {
    classInfo: {
      className: 'Class 10',
      totalStudents,
      subject: displaySubject,
      term: 'Current Term',
    },
    clusters,
    scatterData,
    subjectPerformance,
    atRiskStudents,
    aiInsights,
    generatedAt: new Date().toISOString(),
  };
}

function getFileKind(filename) {
  const lower = String(filename ?? '').toLowerCase();
  if (lower.endsWith('.csv')) return 'csv';
  if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) return 'xlsx';
  return 'unknown';
}

function parseUpload(file) {
  const kind = getFileKind(file.originalname);

  if (kind === 'csv') {
    const text = file.buffer.toString('utf8');
    return parseCsv(text, {
      columns: true,
      skip_empty_lines: true,
      trim: true,
    });
  }

  if (kind === 'xlsx') {
    const workbook = xlsx.read(file.buffer, { type: 'buffer' });
    const sheetName = workbook.SheetNames[0];
    const sheet = workbook.Sheets[sheetName];
    return xlsx.utils.sheet_to_json(sheet, { defval: '' });
  }

  throw new Error('Unsupported file type. Please upload a .csv or .xlsx file.');
}

async function runPythonAnalysisOnFile(filePath, algorithm = 'kmeans', nClusters = 3) {
  const scriptPath = path.join(process.cwd(), 'server', 'model', 'analyze.py');

  return await new Promise((resolve, reject) => {
    const child = spawn(pythonBin, [
      scriptPath,
      '--input', filePath,
      '--algorithm', algorithm,
      '--n-clusters', String(nClusters),
    ], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');

    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });

    child.on('error', (err) => reject(err));
    child.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(stderr || `Python analysis failed with code ${code}`));
        return;
      }

      try {
        const parsed = JSON.parse(stdout);
        resolve(parsed);
      } catch (e) {
        reject(new Error(`Failed to parse Python output as JSON. ${String(e?.message ?? e)}`));
      }
    });
  });
}

async function writeUploadToTempFile(file) {
  const kind = getFileKind(file.originalname);
  const ext = kind === 'csv' ? '.csv' : kind === 'xlsx' ? '.xlsx' : '';
  const name = `bct-upload-${crypto.randomUUID?.() ?? crypto.randomBytes(16).toString('hex')}${ext}`;
  const tempPath = path.join(os.tmpdir(), name);
  await fs.writeFile(tempPath, file.buffer);
  return tempPath;
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

// ─── Auth middleware ───────────────────────────────────────────────
function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;

  if (!token) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
    next();
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }
}

function requireRole(role) {
  return (req, res, next) => {
    if (req.user?.role !== role) {
      return res.status(403).json({ error: `Access denied. ${role} role required.` });
    }
    next();
  };
}

// ─── Teacher Registration ──────────────────────────────────────────
app.post('/api/auth/teacher/register', authLimiter, validateTeacherRegister, async (req, res) => {
  try {
    const { name, email, teacherId, instituteName, password } = req.body;

    if (!name || !email || !teacherId || !instituteName || !password) {
      return res.status(400).json({ error: 'All fields are required: name, email, teacherId, instituteName, password' });
    }

    const db = await getDb();
    const teachers = db.collection('teachers');

    const existing = await teachers.findOne({
      $or: [{ email: email.toLowerCase() }, { teacherId }],
    });

    if (existing) {
      const field = existing.email === email.toLowerCase() ? 'email' : 'teacher ID';
      return res.status(409).json({ error: `A teacher with this ${field} already exists` });
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    const teacher = {
      name: name.trim(),
      email: email.toLowerCase().trim(),
      teacherId: teacherId.trim(),
      instituteName: instituteName.trim(),
      password: hashedPassword,
      role: 'teacher',
      createdAt: new Date(),
    };

    await teachers.insertOne(teacher);

    // Also upsert the institute into the institutes collection
    await db.collection('institutes').updateOne(
      { name: instituteName.trim() },
      { $setOnInsert: { name: instituteName.trim(), createdAt: new Date() } },
      { upsert: true },
    );

    const token = jwt.sign(
      { id: teacher._id, email: teacher.email, role: 'teacher', name: teacher.name },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES_IN },
    );

    // Create refresh token
    const refreshToken = crypto.randomBytes(64).toString('hex');
    await db.collection('refresh_tokens').insertOne({
      token: refreshToken,
      userId: teacher._id,
      userEmail: teacher.email,
      userRole: 'teacher',
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      createdAt: new Date(),
    });

    await logAudit({ action: 'teacher_register', userId: teacher.email, userRole: 'teacher', ip: req.ip });

    res.status(201).json({
      token,
      refreshToken,
      user: { name: teacher.name, email: teacher.email, teacherId: teacher.teacherId, instituteName: teacher.instituteName, role: 'teacher' },
    });

    // Send welcome email (fire-and-forget, don't block response)
    sendEmail({
      to: teacher.email,
      subject: 'Welcome to EduCluster AI — Teacher Account Created',
      html: buildWelcomeEmail(teacher.name, 'teacher', `<p style="margin: 8px 0; color: #334155;"><strong>Teacher ID:</strong> ${teacher.teacherId}</p><p style="margin: 8px 0; color: #334155;"><strong>Institute:</strong> ${teacher.instituteName}</p>`),
    });
  } catch (err) {
    res.status(500).json({ error: String(err?.message ?? err) });
  }
});

// ─── Teacher Login ─────────────────────────────────────────────────
app.post('/api/auth/teacher/login', authLimiter, validateTeacherLogin, async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const db = await getDb();
    const teacher = await db.collection('teachers').findOne({ email: email.toLowerCase().trim() });

    if (!teacher) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const validPassword = await bcrypt.compare(password, teacher.password);
    if (!validPassword) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const token = jwt.sign(
      { id: teacher._id, email: teacher.email, role: 'teacher', name: teacher.name },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES_IN },
    );

    // Create refresh token
    const refreshToken = crypto.randomBytes(64).toString('hex');
    await db.collection('refresh_tokens').insertOne({
      token: refreshToken,
      userId: teacher._id,
      userEmail: teacher.email,
      userRole: 'teacher',
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      createdAt: new Date(),
    });

    await logAudit({ action: 'teacher_login', userId: teacher.email, userRole: 'teacher', ip: req.ip });

    res.json({
      token,
      refreshToken,
      user: { name: teacher.name, email: teacher.email, teacherId: teacher.teacherId, instituteName: teacher.instituteName, role: 'teacher' },
    });

    // Send login notification email
    sendEmail({
      to: teacher.email,
      subject: 'EduCluster AI — New Login Detected',
      html: buildLoginNotificationEmail(teacher.name, 'teacher'),
    });
  } catch (err) {
    res.status(500).json({ error: String(err?.message ?? err) });
  }
});

// ─── Student Registration ──────────────────────────────────────────
app.post('/api/auth/student/register', authLimiter, validateStudentRegister, async (req, res) => {
  try {
    const { name, email, studentId, instituteName, password } = req.body;

    if (!name || !email || !studentId || !instituteName || !password) {
      return res.status(400).json({ error: 'All fields are required: name, email, studentId, instituteName, password' });
    }

    const db = await getDb();

    // ── Student ID gate: only allow registration if the teacher has entered this studentId ──
    const dataRecord = await db.collection('students').findOne({ studentId: studentId.trim() });
    if (!dataRecord) {
      return res.status(403).json({
        error: 'This Student ID has not been registered by any teacher yet. Please ask your teacher to add your data first.',
      });
    }

    const studentsUsers = db.collection('students_users');

    const existing = await studentsUsers.findOne({
      $or: [{ email: email.toLowerCase() }, { studentId }],
    });

    if (existing) {
      const field = existing.email === email.toLowerCase() ? 'email' : 'student ID';
      return res.status(409).json({ error: `A student with this ${field} already exists` });
    }

    const hashedPassword = await bcrypt.hash(password, 12);

    const student = {
      name: name.trim(),
      email: email.toLowerCase().trim(),
      studentId: studentId.trim(),
      instituteName: instituteName.trim(),
      password: hashedPassword,
      role: 'student',
      createdAt: new Date(),
    };

    await studentsUsers.insertOne(student);

    const token = jwt.sign(
      { id: student._id, email: student.email, role: 'student', name: student.name },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES_IN },
    );

    // Create refresh token
    const refreshToken = crypto.randomBytes(64).toString('hex');
    await db.collection('refresh_tokens').insertOne({
      token: refreshToken,
      userId: student._id,
      userEmail: student.email,
      userRole: 'student',
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      createdAt: new Date(),
    });

    await logAudit({ action: 'student_register', userId: student.email, userRole: 'student', ip: req.ip });

    res.status(201).json({
      token,
      refreshToken,
      user: { name: student.name, email: student.email, studentId: student.studentId, instituteName: student.instituteName, role: 'student' },
    });

    // Send welcome email
    sendEmail({
      to: student.email,
      subject: 'Welcome to EduCluster AI — Student Account Created',
      html: buildWelcomeEmail(student.name, 'student', `<p style="margin: 8px 0; color: #334155;"><strong>Student ID:</strong> ${student.studentId}</p><p style="margin: 8px 0; color: #334155;"><strong>Institute:</strong> ${student.instituteName}</p>`),
    });
  } catch (err) {
    res.status(500).json({ error: String(err?.message ?? err) });
  }
});

// ─── Student Login ─────────────────────────────────────────────────
app.post('/api/auth/student/login', authLimiter, validateStudentLogin, async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    const db = await getDb();
    const student = await db.collection('students_users').findOne({ email: email.toLowerCase().trim() });

    if (!student) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const validPassword = await bcrypt.compare(password, student.password);
    if (!validPassword) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const token = jwt.sign(
      { id: student._id, email: student.email, role: 'student', name: student.name },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES_IN },
    );

    // Create refresh token
    const refreshToken = crypto.randomBytes(64).toString('hex');
    await db.collection('refresh_tokens').insertOne({
      token: refreshToken,
      userId: student._id,
      userEmail: student.email,
      userRole: 'student',
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      createdAt: new Date(),
    });

    await logAudit({ action: 'student_login', userId: student.email, userRole: 'student', ip: req.ip });

    res.json({
      token,
      refreshToken,
      user: { name: student.name, email: student.email, studentId: student.studentId, instituteName: student.instituteName, role: 'student' },
    });

    // Send login notification email
    sendEmail({
      to: student.email,
      subject: 'EduCluster AI — New Login Detected',
      html: buildLoginNotificationEmail(student.name, 'student'),
    });
  } catch (err) {
    res.status(500).json({ error: String(err?.message ?? err) });
  }
});

// ─── Get current user ──────────────────────────────────────────────
app.get('/api/auth/me', authenticateToken, async (req, res) => {
  try {
    const db = await getDb();
    const { role, email } = req.user;

    let user;
    if (role === 'teacher') {
      user = await db.collection('teachers').findOne(
        { email },
        { projection: { password: 0 } },
      );
    } else {
      user = await db.collection('students_users').findOne(
        { email },
        { projection: { password: 0 } },
      );
    }

    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json({ user: { ...user, role } });
  } catch (err) {
    res.status(500).json({ error: String(err?.message ?? err) });
  }
});

// ─── Get institutes for dropdown ───────────────────────────────────
app.get('/api/institutes', async (_req, res) => {
  try {
    const db = await getDb();
    const institutes = await db.collection('institutes')
      .find({}, { projection: { name: 1, _id: 0 } })
      .sort({ name: 1 })
      .toArray();

    res.json(institutes.map((i) => i.name));
  } catch (err) {
    res.status(500).json({ error: String(err?.message ?? err) });
  }
});

app.get('/api/teacher/analysis', authenticateToken, requireRole('teacher'), async (req, res) => {
  try {
    const subject = req.query.subject || 'all';
    const teacherId = req.user.email; // scope analysis per teacher
    const db = await getDb();

    // If no subject filter, return cached analysis for this teacher
    if (subject === 'all') {
      const analysis = await db.collection('analysis').findOne({ teacherId });

      if (analysis?.payload) {
        res.json(analysis.payload);
        return;
      }

      // No analysis yet — return null so frontend shows empty state
      return res.json(null);
    }

    // Subject-specific: recompute from stored students
    const students = await db.collection('students').find({ _teacherId: teacherId }).toArray();
    if (!students.length) {
      return res.json(null);
    }
    res.json(computeAnalysis(students, subject));
  } catch (err) {
    res.status(500).json({ error: String(err?.message ?? err) });
  }
});

// ─── Re-analyze with different algorithm/cluster count ─────────────
app.post('/api/teacher/reanalyze', authenticateToken, requireRole('teacher'), async (req, res) => {
  try {
    const algorithm = req.body.algorithm || 'kmeans';
    const nClusters = Math.min(10, Math.max(2, parseInt(req.body.nClusters) || 3));
    const teacherId = req.user.email;
    const db = await getDb();

    // Check if teacher has uploaded data
    const students = await db.collection('students').find({ _teacherId: teacherId }).toArray();
    if (!students.length) {
      return res.status(400).json({ error: 'No data to analyze. Please upload a file first.' });
    }

    // Check if we have the original file cached
    const cachedFile = await db.collection('uploads').findOne({ teacherId });

    let payload;
    if (cachedFile?.filePath) {
      try {
        await fs.access(cachedFile.filePath);
        payload = await runPythonAnalysisOnFile(cachedFile.filePath, algorithm, nClusters);
      } catch {
        // File gone — fallback to JS analysis
        payload = computeAnalysis(students);
      }
    } else {
      // No cached file — write students to temp CSV and re-analyze
      const tempPath = path.join(os.tmpdir(), `reanalyze_${Date.now()}.csv`);
      try {
        // Build CSV from stored student records
        const headers = Object.keys(students[0]).filter(k => !k.startsWith('_'));
        const csvLines = [headers.join(',')];
        for (const s of students) {
          csvLines.push(headers.map(h => {
            const v = s[h];
            return v == null ? '' : String(v).includes(',') ? `"${v}"` : String(v);
          }).join(','));
        }
        await fs.writeFile(tempPath, csvLines.join('\n'), 'utf-8');
        payload = await runPythonAnalysisOnFile(tempPath, algorithm, nClusters);
      } catch (e) {
        payload = computeAnalysis(students);
      } finally {
        try { await fs.unlink(tempPath); } catch {}
      }
    }

    // Save updated analysis
    await db.collection('analysis').updateOne(
      { teacherId },
      { $set: { payload, algorithm, nClusters, updatedAt: new Date() } },
      { upsert: true },
    );

    await logAudit({
      action: 'reanalyze',
      userId: teacherId,
      userRole: 'teacher',
      details: { algorithm, nClusters, studentCount: students.length },
      ip: req.ip,
    });

    res.json(payload);
  } catch (err) {
    res.status(500).json({ error: String(err?.message ?? err) });
  }
});

app.post('/api/teacher/upload', authenticateToken, requireRole('teacher'), upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'Missing file' });
      return;
    }

    const algorithm = req.body.algorithm || 'kmeans'; // 'kmeans', 'dbscan', 'hierarchical'
    const nClusters = Math.min(10, Math.max(2, parseInt(req.body.nClusters) || 3));
    const teacherId = req.user.email;

    const rawRows = parseUpload(req.file);
    const db = await getDb();

    const normalizedRows = rawRows.map(normalizeRecord);

    // Tag each student with the teacher who uploaded them
    const taggedRows = normalizedRows.map(r => ({ ...r, _teacherId: teacherId }));

    const studentsCol = db.collection('students');
    await studentsCol.deleteMany({ _teacherId: teacherId });
    if (taggedRows.length) {
      await studentsCol.insertMany(taggedRows);
    }

    let payload;
    let tempFilePath;

    try {
      tempFilePath = await writeUploadToTempFile(req.file);
      payload = await runPythonAnalysisOnFile(tempFilePath, algorithm, nClusters);
    } catch (e) {
      // Fallback to the basic JS analysis if Python model is not available.
      payload = computeAnalysis(normalizedRows);
    }

    // Cache the uploaded file path for later re-analysis
    if (tempFilePath) {
      // Copy file to a permanent cache location
      const cacheDir = path.join(__dirname, 'cache');
      try { await fs.mkdir(cacheDir, { recursive: true }); } catch {}
      const cachedPath = path.join(cacheDir, `upload_${teacherId.replace(/[^a-zA-Z0-9]/g, '_')}.csv`);
      try {
        await fs.copyFile(tempFilePath, cachedPath);
        await db.collection('uploads').updateOne(
          { teacherId },
          { $set: { teacherId, filePath: cachedPath, updatedAt: new Date() } },
          { upsert: true },
        );
      } catch {}
      try { await fs.unlink(tempFilePath); } catch {}
    }

    await db.collection('analysis').updateOne(
      { teacherId },
      { $set: { payload, algorithm, nClusters, updatedAt: new Date() } },
      { upsert: true },
    );

    await logAudit({
      action: 'data_upload',
      userId: teacherId,
      userRole: 'teacher',
      details: { algorithm, nClusters, studentCount: normalizedRows.length },
      ip: req.ip,
    });

    res.json(payload);
  } catch (err) {
    res.status(500).json({ error: String(err?.message ?? err) });
  }
});

// ─── Get student details by studentId ──────────────────────────────
app.get('/api/teacher/student/:studentId', authenticateToken, requireRole('teacher'), async (req, res) => {
  try {
    const db = await getDb();
    const student = await db.collection('students').findOne({ studentId: req.params.studentId });

    if (!student) {
      return res.status(404).json({ error: 'Student not found' });
    }

    // Remove MongoDB _id for clean response
    const { _id, ...data } = student;
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: String(err?.message ?? err) });
  }
});

// ─── Schedule meeting for a student ────────────────────────────────
app.post('/api/teacher/meetings', authenticateToken, requireRole('teacher'), validateMeeting, async (req, res) => {
  try {
    const { studentId, studentName, date, time, agenda, notes } = req.body;

    if (!studentId || !date || !time) {
      return res.status(400).json({ error: 'studentId, date, and time are required' });
    }

    const db = await getDb();
    const meeting = {
      teacherEmail: req.user.email,
      teacherName: req.user.name,
      studentId,
      studentName: studentName || '',
      date,
      time,
      agenda: agenda || '',
      notes: notes || '',
      status: 'scheduled',
      createdAt: new Date(),
    };

    await db.collection('meetings').insertOne(meeting);

    // Try to send email notification to teacher
    sendEmail({
      to: req.user.email,
      subject: `Meeting Scheduled — ${studentName || studentId}`,
      html: `
        <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 32px; background: #f8fafc; border-radius: 12px;">
          <h2 style="color: #1e293b; margin: 0 0 16px;">Meeting Scheduled</h2>
          <div style="background: white; border-radius: 8px; padding: 20px; border: 1px solid #e2e8f0;">
            <p style="margin: 0 0 8px; color: #334155;"><strong>Student:</strong> ${studentName || studentId}</p>
            <p style="margin: 0 0 8px; color: #334155;"><strong>Date:</strong> ${date}</p>
            <p style="margin: 0 0 8px; color: #334155;"><strong>Time:</strong> ${time}</p>
            ${agenda ? `<p style="margin: 0 0 8px; color: #334155;"><strong>Agenda:</strong> ${agenda}</p>` : ''}
            ${notes ? `<p style="margin: 0; color: #334155;"><strong>Notes:</strong> ${notes}</p>` : ''}
          </div>
          <p style="text-align: center; color: #94a3b8; font-size: 12px; margin-top: 24px;">&copy; 2026 EduCluster AI</p>
        </div>
      `,
    });

    res.status(201).json({ message: 'Meeting scheduled successfully', meeting });
  } catch (err) {
    res.status(500).json({ error: String(err?.message ?? err) });
  }
});

// ─── Send message to a student ─────────────────────────────────────
app.post('/api/teacher/messages', authenticateToken, requireRole('teacher'), validateMessage, async (req, res) => {
  try {
    const { studentId, studentName, subject, message } = req.body;

    if (!studentId || !message) {
      return res.status(400).json({ error: 'studentId and message are required' });
    }

    const db = await getDb();

    const msg = {
      teacherEmail: req.user.email,
      teacherName: req.user.name,
      studentId,
      studentName: studentName || '',
      subject: subject || 'No Subject',
      message,
      sentAt: new Date(),
    };

    await db.collection('messages').insertOne(msg);

    // Try to find student's email and send the message
    const studentUser = await db.collection('students_users').findOne({ studentId });
    if (studentUser?.email) {
      sendEmail({
        to: studentUser.email,
        subject: `Message from ${req.user.name}: ${subject || 'Important Notice'}`,
        html: `
          <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 32px; background: #f8fafc; border-radius: 12px;">
            <div style="text-align: center; margin-bottom: 24px;">
              <div style="display: inline-block; width: 48px; height: 48px; border-radius: 12px; background: linear-gradient(135deg, #3b82f6, #8b5cf6); line-height: 48px; color: white; font-size: 20px; font-weight: bold;">E</div>
            </div>
            <h2 style="text-align: center; color: #1e293b; margin: 0 0 8px;">Message from Your Teacher</h2>
            <p style="text-align: center; color: #64748b; margin: 0 0 24px;">From: ${req.user.name}</p>
            <div style="background: white; border-radius: 8px; padding: 20px; border: 1px solid #e2e8f0;">
              ${subject ? `<p style="margin: 0 0 12px; color: #334155; font-weight: bold; font-size: 16px;">${subject}</p>` : ''}
              <p style="margin: 0; color: #334155; white-space: pre-wrap;">${message}</p>
            </div>
            <p style="text-align: center; color: #94a3b8; font-size: 12px; margin-top: 24px;">&copy; 2026 EduCluster AI</p>
          </div>
        `,
      });
    }

    res.status(201).json({ message: 'Message sent successfully', emailSent: !!studentUser?.email });
  } catch (err) {
    res.status(500).json({ error: String(err?.message ?? err) });
  }
});

// ─── Student Profile (real-time from uploaded data) ────────────────
app.get('/api/student/profile', authenticateToken, requireRole('student'), async (req, res) => {
  try {
    const db = await getDb();
    const studentId = req.user.studentId || req.user.email;

    // Try to find this student in the uploaded dataset
    const studentUser = await db.collection('students_users').findOne({ email: req.user.email });
    const sid = studentUser?.studentId || studentId;

    // Match against uploaded CSV data
    const record = await db.collection('students').findOne({
      $or: [
        { studentId: sid },
        { name: { $regex: new RegExp(`^${(req.user.name || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') } },
      ],
    });

    if (!record) {
      return res.json({
        found: false,
        student: {
          name: req.user.name,
          studentId: sid,
          email: req.user.email,
          instituteName: studentUser?.instituteName || '',
        },
        message: 'Your data has not been uploaded by your teacher yet. Please check back later.',
      });
    }

    // Compute scores
    const subjects = {
      bengali: typeof record.bengali === 'number' ? (record.bengali <= 10 ? record.bengali * 10 : record.bengali) : null,
      english: typeof record.english === 'number' ? (record.english <= 10 ? record.english * 10 : record.english) : null,
      math: typeof record.math === 'number' ? (record.math <= 10 ? record.math * 10 : record.math) : null,
      science: typeof record.science === 'number' ? (record.science <= 10 ? record.science * 10 : record.science) : null,
    };

    const validScores = Object.values(subjects).filter(v => v !== null);
    const overallScore = validScores.length ? Math.round(validScores.reduce((a, b) => a + b, 0) / validScores.length) : 0;
    const cluster = clusterFromPercent(overallScore);

    // Get class averages for comparison
    const allStudents = await db.collection('students').find({}).toArray();
    const classAverages = {};
    for (const subj of ['bengali', 'english', 'math', 'science']) {
      const vals = allStudents
        .map(s => typeof s[subj] === 'number' ? (s[subj] <= 10 ? s[subj] * 10 : s[subj]) : null)
        .filter(v => v !== null);
      classAverages[subj] = vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : 0;
    }

    // Compute rank
    const allOveralls = allStudents.map(s => {
      const scores = [s.bengali, s.english, s.math, s.science]
        .filter(v => typeof v === 'number')
        .map(v => v <= 10 ? v * 10 : v);
      return scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : 0;
    }).sort((a, b) => b - a);
    const rank = allOveralls.findIndex(s => Math.round(s) <= overallScore) + 1;

    // Build subject-wise radar data
    const subjectScores = [
      { subject: 'Bengali', score: subjects.bengali ?? 0, average: classAverages.bengali },
      { subject: 'English', score: subjects.english ?? 0, average: classAverages.english },
      { subject: 'Math', score: subjects.math ?? 0, average: classAverages.math },
      { subject: 'Science', score: subjects.science ?? 0, average: classAverages.science },
    ];

    const radarData = subjectScores.map(s => ({
      subject: s.subject,
      score: s.score,
      fullMark: 100,
    }));

    res.json({
      found: true,
      student: {
        name: record.name || req.user.name,
        studentId: record.studentId || sid,
        email: req.user.email,
        instituteName: studentUser?.instituteName || '',
        overallScore,
        cluster,
        rank,
        totalStudents: allStudents.length,
        attendancePct: typeof record.attendancePct === 'number' ? record.attendancePct : null,
        studyHoursPerWeek: typeof record.studyHoursPerWeek === 'number' ? record.studyHoursPerWeek : null,
        assignmentScore: typeof record.assignmentScore === 'number' ? record.assignmentScore : null,
        classParticipation: typeof record.classParticipation === 'number' ? record.classParticipation : null,
        coCurricularActivity: record.coCurricularActivity,
      },
      subjects,
      subjectScores,
      radarData,
      classAverages,
    });
  } catch (err) {
    res.status(500).json({ error: String(err?.message ?? err) });
  }
});

// ─── AI Tutor Feedback (real-time personalized) ────────────────────
app.get('/api/student/feedback', authenticateToken, requireRole('student'), async (req, res) => {
  try {
    const db = await getDb();
    const studentUser = await db.collection('students_users').findOne({ email: req.user.email });
    const sid = studentUser?.studentId || req.user.email;

    const record = await db.collection('students').findOne({
      $or: [
        { studentId: sid },
        { name: { $regex: new RegExp(`^${(req.user.name || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') } },
      ],
    });

    if (!record) {
      return res.json({ feedback: [], studyPlan: [] });
    }

    const subjects = {
      Bengali: typeof record.bengali === 'number' ? (record.bengali <= 10 ? record.bengali * 10 : record.bengali) : null,
      English: typeof record.english === 'number' ? (record.english <= 10 ? record.english * 10 : record.english) : null,
      Math: typeof record.math === 'number' ? (record.math <= 10 ? record.math * 10 : record.math) : null,
      Science: typeof record.science === 'number' ? (record.science <= 10 ? record.science * 10 : record.science) : null,
    };

    // Get class averages for context
    const allStudents = await db.collection('students').find({}).toArray();
    const classAvg = {};
    for (const [label, key] of [['Bengali', 'bengali'], ['English', 'english'], ['Math', 'math'], ['Science', 'science']]) {
      const vals = allStudents.map(s => typeof s[key] === 'number' ? (s[key] <= 10 ? s[key] * 10 : s[key]) : null).filter(v => v !== null);
      classAvg[label] = vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : 50;
    }

    const attendance = typeof record.attendancePct === 'number' ? record.attendancePct : null;
    const studyHours = typeof record.studyHoursPerWeek === 'number' ? record.studyHoursPerWeek : null;
    const assignment = typeof record.assignmentScore === 'number' ? record.assignmentScore : null;

    // Generate real, personalized AI feedback
    const feedback = [];
    let feedbackId = 1;

    for (const [subj, score] of Object.entries(subjects)) {
      if (score === null) continue;
      const avg = classAvg[subj];
      const diff = score - avg;

      if (score >= 80) {
        feedback.push({
          id: feedbackId++,
          subject: subj,
          type: 'Strength',
          message: `Excellent work in ${subj}! Your score of ${score}% is ${diff > 0 ? diff + '% above' : 'at'} the class average. Keep up the momentum and consider helping classmates who struggle in this area.`,
          iconType: 'award',
          color: 'text-green-600',
          bgColor: 'bg-green-100',
        });
      } else if (score >= 65) {
        feedback.push({
          id: feedbackId++,
          subject: subj,
          type: 'Improvement',
          message: `Good performance in ${subj} with ${score}%. You're ${diff >= 0 ? diff + '% above' : Math.abs(diff) + '% below'} the class average (${avg}%). Focus on practice problems and revision to push into the high-performer range.`,
          iconType: 'trending-up',
          color: 'text-blue-600',
          bgColor: 'bg-blue-100',
        });
      } else if (score >= 50) {
        feedback.push({
          id: feedbackId++,
          subject: subj,
          type: 'Focus Area',
          message: `Your ${subj} score of ${score}% shows developing skills. The class average is ${avg}%. Dedicate extra study time to core concepts and consider seeking help from your teacher for topics you find challenging.`,
          iconType: 'target',
          color: 'text-orange-600',
          bgColor: 'bg-orange-100',
        });
      } else {
        feedback.push({
          id: feedbackId++,
          subject: subj,
          type: 'Critical',
          message: `${subj} requires immediate attention at ${score}% (class average: ${avg}%). Start with fundamental concepts, use visual aids and practice worksheets, and schedule regular meetings with your teacher for guided support.`,
          iconType: 'alert',
          color: 'text-red-600',
          bgColor: 'bg-red-100',
        });
      }
    }

    // Attendance feedback
    if (attendance !== null) {
      if (attendance < 60) {
        feedback.push({
          id: feedbackId++,
          subject: 'Attendance',
          type: 'Critical',
          message: `Your attendance is ${attendance}%, which is critically low. Research shows strong correlation between attendance and academic performance. Aim for at least 80% attendance to see improvement in your grades.`,
          iconType: 'alert',
          color: 'text-red-600',
          bgColor: 'bg-red-100',
        });
      } else if (attendance < 80) {
        feedback.push({
          id: feedbackId++,
          subject: 'Attendance',
          type: 'Focus Area',
          message: `Your attendance is ${attendance}%. Try to improve to at least 85% — consistent class participation helps reinforce learning and keeps you updated on assignments.`,
          iconType: 'target',
          color: 'text-orange-600',
          bgColor: 'bg-orange-100',
        });
      }
    }

    // Study hours feedback
    if (studyHours !== null) {
      if (studyHours < 5) {
        feedback.push({
          id: feedbackId++,
          subject: 'Study Habits',
          type: 'Improvement',
          message: `You're studying ${studyHours} hours/week. Increasing to at least 8-10 hours with focused study sessions can significantly improve your scores. Try the Pomodoro technique — 25 min study, 5 min break.`,
          iconType: 'book',
          color: 'text-blue-600',
          bgColor: 'bg-blue-100',
        });
      }
    }

    // Generate personalized study plan
    const studyPlan = [];
    const sortedSubjects = Object.entries(subjects)
      .filter(([, v]) => v !== null)
      .sort(([, a], [, b]) => a - b);

    for (const [subj, score] of sortedSubjects) {
      if (score < 50) {
        studyPlan.push({
          title: `Master ${subj} Fundamentals`,
          subject: subj,
          priority: 'High',
          estimatedTime: '3-4 hours/week',
          description: `Focus on core concepts, practice basic problems daily, and review previous test mistakes in ${subj}.`,
        });
      } else if (score < 65) {
        studyPlan.push({
          title: `Strengthen ${subj} Skills`,
          subject: subj,
          priority: 'Medium',
          estimatedTime: '2-3 hours/week',
          description: `Work on intermediate-level problems, practice time management for exams, and revise key formulas in ${subj}.`,
        });
      } else if (score < 80) {
        studyPlan.push({
          title: `Excel in ${subj}`,
          subject: subj,
          priority: 'Low',
          estimatedTime: '1-2 hours/week',
          description: `Challenge yourself with advanced problems and focus on areas where you lost marks to reach high-performer status in ${subj}.`,
        });
      }
    }

    if (attendance !== null && attendance < 75) {
      studyPlan.push({
        title: 'Improve Attendance Consistency',
        subject: 'General',
        priority: 'High',
        estimatedTime: 'Daily commitment',
        description: 'Set daily reminders, prepare for class the night before, and communicate with teachers about any challenges.',
      });
    }

    if (assignment !== null && assignment < 5) {
      studyPlan.push({
        title: 'Complete All Assignments On Time',
        subject: 'General',
        priority: 'High',
        estimatedTime: '1 hour/day',
        description: 'Use a planner to track deadlines, break large assignments into smaller tasks, and submit work before the deadline.',
      });
    }

    res.json({ feedback, studyPlan });
  } catch (err) {
    res.status(500).json({ error: String(err?.message ?? err) });
  }
});

// ─── Student Performance History (real-time) ───────────────────────
app.get('/api/student/history', authenticateToken, requireRole('student'), async (req, res) => {
  try {
    const db = await getDb();
    const studentUser = await db.collection('students_users').findOne({ email: req.user.email });
    const sid = studentUser?.studentId || req.user.email;

    // Check for uploaded data
    const record = await db.collection('students').findOne({
      $or: [
        { studentId: sid },
        { name: { $regex: new RegExp(`^${(req.user.name || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') } },
      ],
    });

    if (!record) {
      return res.json({ meetings: [], messages: [] });
    }

    // Pagination support
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit) || 10));
    const skip = (page - 1) * limit;

    // Fetch meetings and messages for this student
    const meetings = await db.collection('meetings')
      .find({ studentId: record.studentId })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .toArray();

    const messages = await db.collection('messages')
      .find({ studentId: record.studentId })
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .toArray();

    res.json({ meetings, messages });
  } catch (err) {
    res.status(500).json({ error: String(err?.message ?? err) });
  }
});

// ─── Manual Student Data Entry (teacher adds students one-by-one) ──
app.post('/api/teacher/students/manual', authenticateToken, requireRole('teacher'), async (req, res) => {
  try {
    const teacherId = req.user.email;
    const {
      name, studentId, attendancePct,
      bengali, english, math, science,
      totalMark, assignmentScore, classParticipation,
      classParticipationScore, studyHoursPerWeek, coCurricularActivity,
    } = req.body;

    if (!name || !studentId) {
      return res.status(400).json({ error: 'Student name and Student ID are required.' });
    }

    const record = normalizeRecord({
      name, studentId, 'Attendance (%)': attendancePct,
      Bengali: bengali, English: english, Math: math, Science: science,
      'Total Mark': totalMark, 'Assignment Score': assignmentScore,
      'class participation': classParticipation,
      'class participation score': classParticipationScore,
      'Study Hours per Week': studyHoursPerWeek,
      'Co-curricular Activity': coCurricularActivity,
    });

    const db = await getDb();

    // Upsert: if studentId already exists for this teacher, update it
    await db.collection('students').updateOne(
      { studentId: record.studentId, _teacherId: teacherId },
      { $set: { ...record, _teacherId: teacherId, _updatedAt: new Date() } },
      { upsert: true },
    );

    await logAudit({
      action: 'manual_student_entry',
      userId: teacherId,
      userRole: 'teacher',
      details: { studentId: record.studentId, name: record.name },
      ip: req.ip,
    });

    // Return count of total students for this teacher
    const total = await db.collection('students').countDocuments({ _teacherId: teacherId });

    res.status(201).json({ message: 'Student saved successfully', student: record, totalStudents: total });
  } catch (err) {
    res.status(500).json({ error: String(err?.message ?? err) });
  }
});

// ─── Bulk manual entry (add multiple students at once) ─────────────
app.post('/api/teacher/students/manual/bulk', authenticateToken, requireRole('teacher'), async (req, res) => {
  try {
    const teacherId = req.user.email;
    const { students } = req.body;

    if (!Array.isArray(students) || students.length === 0) {
      return res.status(400).json({ error: 'Provide an array of student records.' });
    }

    if (students.length > 200) {
      return res.status(400).json({ error: 'Maximum 200 students per bulk entry.' });
    }

    const db = await getDb();
    let added = 0;

    for (const s of students) {
      if (!s.name || !s.studentId) continue;

      const record = normalizeRecord({
        name: s.name, studentId: s.studentId, 'Attendance (%)': s.attendancePct,
        Bengali: s.bengali, English: s.english, Math: s.math, Science: s.science,
        'Total Mark': s.totalMark, 'Assignment Score': s.assignmentScore,
        'class participation': s.classParticipation,
        'class participation score': s.classParticipationScore,
        'Study Hours per Week': s.studyHoursPerWeek,
        'Co-curricular Activity': s.coCurricularActivity,
      });

      await db.collection('students').updateOne(
        { studentId: record.studentId, _teacherId: teacherId },
        { $set: { ...record, _teacherId: teacherId, _updatedAt: new Date() } },
        { upsert: true },
      );
      added++;
    }

    const total = await db.collection('students').countDocuments({ _teacherId: teacherId });

    await logAudit({
      action: 'bulk_manual_entry',
      userId: teacherId,
      userRole: 'teacher',
      details: { count: added },
      ip: req.ip,
    });

    res.status(201).json({ message: `${added} students saved`, totalStudents: total });
  } catch (err) {
    res.status(500).json({ error: String(err?.message ?? err) });
  }
});

// ─── Get all students for this teacher ─────────────────────────────
app.get('/api/teacher/students', authenticateToken, requireRole('teacher'), async (req, res) => {
  try {
    const teacherId = req.user.email;
    const db = await getDb();

    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(200, Math.max(1, parseInt(req.query.limit) || 100));
    const skip = (page - 1) * limit;

    const [students, total] = await Promise.all([
      db.collection('students')
        .find({ _teacherId: teacherId })
        .sort({ name: 1 })
        .skip(skip)
        .limit(limit)
        .project({ _id: 0, _teacherId: 0 })
        .toArray(),
      db.collection('students').countDocuments({ _teacherId: teacherId }),
    ]);

    res.json({ students, total, page, limit });
  } catch (err) {
    res.status(500).json({ error: String(err?.message ?? err) });
  }
});

// ─── Delete a student record ───────────────────────────────────────
app.delete('/api/teacher/students/:studentId', authenticateToken, requireRole('teacher'), async (req, res) => {
  try {
    const teacherId = req.user.email;
    const db = await getDb();
    const result = await db.collection('students').deleteOne({
      studentId: req.params.studentId,
      _teacherId: teacherId,
    });

    if (result.deletedCount === 0) {
      return res.status(404).json({ error: 'Student not found' });
    }

    res.json({ message: 'Student deleted' });
  } catch (err) {
    res.status(500).json({ error: String(err?.message ?? err) });
  }
});

// ─── Run analysis on manually entered data ─────────────────────────
app.post('/api/teacher/analyze-manual', authenticateToken, requireRole('teacher'), async (req, res) => {
  try {
    const teacherId = req.user.email;
    const algorithm = req.body.algorithm || 'kmeans';
    const nClusters = Math.min(10, Math.max(2, parseInt(req.body.nClusters) || 3));
    const db = await getDb();

    const students = await db.collection('students').find({ _teacherId: teacherId }).toArray();
    if (!students.length) {
      return res.status(400).json({ error: 'No students found. Add students first.' });
    }

    // Build CSV from stored data and run Python analysis
    const headers = ['Name', 'Student ID', 'Attendance (%)', 'Bengali', 'English', 'Math', 'Science',
      'Assignment Score', 'class participation', 'Study Hours per Week', 'Co-curricular Activity'];
    const fieldMap = {
      'Name': 'name', 'Student ID': 'studentId', 'Attendance (%)': 'attendancePct',
      'Bengali': 'bengali', 'English': 'english', 'Math': 'math', 'Science': 'science',
      'Assignment Score': 'assignmentScore', 'class participation': 'classParticipation',
      'Study Hours per Week': 'studyHoursPerWeek', 'Co-curricular Activity': 'coCurricularActivity',
    };

    const csvLines = [headers.join(',')];
    for (const s of students) {
      csvLines.push(headers.map(h => {
        let v = s[fieldMap[h]];
        if (v === true) v = 'Yes';
        if (v === false) v = 'No';
        if (v == null) v = '';
        return String(v).includes(',') ? `"${v}"` : String(v);
      }).join(','));
    }

    const tempPath = path.join(os.tmpdir(), `manual_${Date.now()}.csv`);
    let payload;
    try {
      await fs.writeFile(tempPath, csvLines.join('\n'), 'utf-8');
      payload = await runPythonAnalysisOnFile(tempPath, algorithm, nClusters);
    } catch (e) {
      payload = computeAnalysis(students);
    } finally {
      try { await fs.unlink(tempPath); } catch {}
    }

    // Also cache this CSV for re-analysis
    const cacheDir = path.join(__dirname, 'cache');
    try { await fs.mkdir(cacheDir, { recursive: true }); } catch {}
    const cachedPath = path.join(cacheDir, `upload_${teacherId.replace(/[^a-zA-Z0-9]/g, '_')}.csv`);
    try {
      await fs.writeFile(cachedPath, csvLines.join('\n'), 'utf-8');
      await db.collection('uploads').updateOne(
        { teacherId },
        { $set: { teacherId, filePath: cachedPath, updatedAt: new Date() } },
        { upsert: true },
      );
    } catch {}

    await db.collection('analysis').updateOne(
      { teacherId },
      { $set: { payload, algorithm, nClusters, updatedAt: new Date() } },
      { upsert: true },
    );

    await logAudit({
      action: 'analyze_manual',
      userId: teacherId,
      userRole: 'teacher',
      details: { algorithm, nClusters, studentCount: students.length },
      ip: req.ip,
    });

    res.json(payload);
  } catch (err) {
    res.status(500).json({ error: String(err?.message ?? err) });
  }
});

// ─── Export students data as Excel (.xlsx) ─────────────────────────
app.get('/api/teacher/export', authenticateToken, requireRole('teacher'), async (req, res) => {
  try {
    const teacherId = req.user.email;
    const db = await getDb();

    const students = await db.collection('students')
      .find({ _teacherId: teacherId })
      .project({ _id: 0, _teacherId: 0, _updatedAt: 0 })
      .toArray();

    if (!students.length) {
      return res.status(404).json({ error: 'No student data to export.' });
    }

    const headers = ['Name', 'Student ID', 'Attendance (%)', 'Bengali', 'English', 'Math', 'Science',
      'Total Mark', 'Assignment Score', 'Class Participation', 'Study Hours per Week', 'Co-curricular Activity'];

    const fieldMap = {
      'Name': 'name', 'Student ID': 'studentId', 'Attendance (%)': 'attendancePct',
      'Bengali': 'bengali', 'English': 'english', 'Math': 'math', 'Science': 'science',
      'Total Mark': 'totalMark', 'Assignment Score': 'assignmentScore',
      'Class Participation': 'classParticipation', 'Study Hours per Week': 'studyHoursPerWeek',
      'Co-curricular Activity': 'coCurricularActivity',
    };

    const rows = students.map(s => {
      const row = {};
      for (const [header, field] of Object.entries(fieldMap)) {
        let v = s[field];
        if (v === true) v = 'Yes';
        if (v === false) v = 'No';
        if (v == null) v = '';
        row[header] = v;
      }
      return row;
    });

    const wb = xlsx.utils.book_new();
    const ws = xlsx.utils.json_to_sheet(rows, { header: headers });

    // Set column widths
    ws['!cols'] = headers.map(h => ({ wch: Math.max(h.length + 2, 15) }));

    xlsx.utils.book_append_sheet(wb, ws, 'Students');
    const buf = xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' });

    const filename = `students_${teacherId.replace(/[^a-zA-Z0-9]/g, '_')}_${new Date().toISOString().slice(0, 10)}.xlsx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(Buffer.from(buf));
  } catch (err) {
    res.status(500).json({ error: String(err?.message ?? err) });
  }
});

// ─── Student Report Card Export (.xlsx) ────────────────────────────
app.get('/api/student/report-card', authenticateToken, requireRole('student'), async (req, res) => {
  try {
    const db = await getDb();
    const studentUser = await db.collection('students_users').findOne({ email: req.user.email });
    const sid = studentUser?.studentId || req.user.email;

    const record = await db.collection('students').findOne({
      $or: [
        { studentId: sid },
        { name: { $regex: new RegExp(`^${(req.user.name || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') } },
      ],
    });

    if (!record) {
      return res.status(404).json({ error: 'Your data has not been uploaded by your teacher yet.' });
    }

    // Build report card data
    const subjects = {
      Bengali: typeof record.bengali === 'number' ? (record.bengali <= 10 ? record.bengali * 10 : record.bengali) : '',
      English: typeof record.english === 'number' ? (record.english <= 10 ? record.english * 10 : record.english) : '',
      Math: typeof record.math === 'number' ? (record.math <= 10 ? record.math * 10 : record.math) : '',
      Science: typeof record.science === 'number' ? (record.science <= 10 ? record.science * 10 : record.science) : '',
    };

    const validScores = Object.values(subjects).filter(v => typeof v === 'number');
    const overallAvg = validScores.length ? Math.round(validScores.reduce((a, b) => a + b, 0) / validScores.length) : 0;
    const cluster = clusterFromPercent(overallAvg);

    function grade(score) {
      if (score >= 90) return 'A+';
      if (score >= 80) return 'A';
      if (score >= 70) return 'B+';
      if (score >= 60) return 'B';
      if (score >= 50) return 'C';
      if (score >= 40) return 'D';
      return 'F';
    }

    // Report card sheet
    const reportData = [
      { '': 'STUDENT REPORT CARD', ' ': '', '  ': '' },
      { '': '', ' ': '', '  ': '' },
      { '': 'Student Name', ' ': record.name || req.user.name, '  ': '' },
      { '': 'Student ID', ' ': record.studentId || sid, '  ': '' },
      { '': 'Institute', ' ': studentUser?.instituteName || '', '  ': '' },
      { '': 'Generated', ' ': new Date().toLocaleDateString('en-IN'), '  ': '' },
      { '': '', ' ': '', '  ': '' },
      { '': 'Subject', ' ': 'Score (%)', '  ': 'Grade' },
    ];

    for (const [subj, score] of Object.entries(subjects)) {
      reportData.push({
        '': subj,
        ' ': typeof score === 'number' ? Math.round(score) : 'N/A',
        '  ': typeof score === 'number' ? grade(score) : 'N/A',
      });
    }

    reportData.push({ '': '', ' ': '', '  ': '' });
    reportData.push({ '': 'Overall Average', ' ': overallAvg, '  ': grade(overallAvg) });
    reportData.push({ '': 'Performance Cluster', ' ': cluster, '  ': '' });

    if (typeof record.attendancePct === 'number') {
      reportData.push({ '': 'Attendance', ' ': `${record.attendancePct}%`, '  ': '' });
    }
    if (typeof record.studyHoursPerWeek === 'number') {
      reportData.push({ '': 'Study Hours/Week', ' ': record.studyHoursPerWeek, '  ': '' });
    }

    const wb = xlsx.utils.book_new();
    const ws = xlsx.utils.json_to_sheet(reportData, { skipHeader: true });
    ws['!cols'] = [{ wch: 25 }, { wch: 20 }, { wch: 10 }];
    xlsx.utils.book_append_sheet(wb, ws, 'Report Card');
    const buf = xlsx.write(wb, { type: 'buffer', bookType: 'xlsx' });

    const filename = `report_card_${(record.studentId || sid).replace(/[^a-zA-Z0-9]/g, '_')}.xlsx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(Buffer.from(buf));
  } catch (err) {
    res.status(500).json({ error: String(err?.message ?? err) });
  }
});

// ─── Performance Prediction (ML-powered) ───────────────────────────
app.get('/api/student/prediction', authenticateToken, requireRole('student'), async (req, res) => {
  try {
    const db = await getDb();
    const studentUser = await db.collection('students_users').findOne({ email: req.user.email });
    const sid = studentUser?.studentId || req.user.email;

    const record = await db.collection('students').findOne({
      $or: [
        { studentId: sid },
        { name: { $regex: new RegExp(`^${(req.user.name || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') } },
      ],
    });

    if (!record) {
      return res.json({ available: false, message: 'Your data has not been uploaded yet.' });
    }

    // Get all students for ML training
    const allStudents = await db.collection('students').find({}).toArray();

    // Try Python ML prediction first
    try {
      const tempDataPath = path.join(os.tmpdir(), `pred_data_${Date.now()}.csv`);

      // Build CSV for all students
      const headers = ['Name', 'Student ID', 'Attendance (%)', 'Bengali', 'English', 'Math', 'Science',
        'Assignment Score', 'class participation', 'Study Hours per Week', 'Co-curricular Activity'];
      const fieldMap = {
        'Name': 'name', 'Student ID': 'studentId', 'Attendance (%)': 'attendancePct',
        'Bengali': 'bengali', 'English': 'english', 'Math': 'math', 'Science': 'science',
        'Assignment Score': 'assignmentScore', 'class participation': 'classParticipation',
        'Study Hours per Week': 'studyHoursPerWeek', 'Co-curricular Activity': 'coCurricularActivity',
      };
      const csvLines = [headers.join(',')];
      for (const s of allStudents) {
        csvLines.push(headers.map(h => {
          let v = s[fieldMap[h]];
          if (v === true) v = 'Yes'; if (v === false) v = 'No'; if (v == null) v = '';
          return String(v).includes(',') ? `"${v}"` : String(v);
        }).join(','));
      }
      await fs.writeFile(tempDataPath, csvLines.join('\n'), 'utf-8');

      // Build student JSON
      const studentJson = JSON.stringify(record);
      const scriptPath = path.join(process.cwd(), 'server', 'model', 'predict.py');

      const result = await new Promise((resolve, reject) => {
        const child = spawn(pythonBin, [
          scriptPath,
          '--dataset', tempDataPath,
          '--student', studentJson,
        ], { stdio: ['ignore', 'pipe', 'pipe'] });

        let stdout = '';
        let stderr = '';
        child.stdout.setEncoding('utf8');
        child.stderr.setEncoding('utf8');
        child.stdout.on('data', c => stdout += c);
        child.stderr.on('data', c => stderr += c);
        child.on('error', reject);
        child.on('close', code => {
          if (code !== 0) reject(new Error(stderr || `Prediction failed (code ${code})`));
          else {
            try { resolve(JSON.parse(stdout)); }
            catch (e) { reject(new Error('Failed to parse prediction output')); }
          }
        });
      });

      try { await fs.unlink(tempDataPath); } catch {}

      res.json({ available: true, prediction: result });
    } catch (pyErr) {
      // Fallback: JS-based rule prediction
      logger.warn('Python prediction failed, using JS fallback: ' + pyErr.message);

      const bengali = typeof record.bengali === 'number' ? (record.bengali <= 10 ? record.bengali * 10 : record.bengali) : 50;
      const english = typeof record.english === 'number' ? (record.english <= 10 ? record.english * 10 : record.english) : 50;
      const math = typeof record.math === 'number' ? (record.math <= 10 ? record.math * 10 : record.math) : 50;
      const science = typeof record.science === 'number' ? (record.science <= 10 ? record.science * 10 : record.science) : 50;
      const attendance = typeof record.attendancePct === 'number' ? record.attendancePct : 70;
      const studyHours = typeof record.studyHoursPerWeek === 'number' ? record.studyHoursPerWeek : 5;
      const assignment = typeof record.assignmentScore === 'number' ? record.assignmentScore : 5;

      const avgScore = (bengali + english + math + science) / 4;
      const predicted = Math.min(100, Math.max(0, 0.50 * avgScore + 0.20 * attendance + 0.15 * (studyHours * 5) + 0.15 * (assignment * 10)));

      const subjects = { Bengali: bengali, English: english, Math: math, Science: science };
      const recommendations = [];

      for (const [subj, score] of Object.entries(subjects).sort(([,a],[,b]) => a - b)) {
        if (score >= 90) continue;
        const priority = score < 50 ? 'High' : score < 65 ? 'Medium' : 'Low';
        const potential = Math.min(score + 15, 100);
        const tips = score < 50
          ? [`Focus 1-2 hours daily on ${subj} fundamentals`, `Practice previous year questions for ${subj}`, `Ask your teacher for extra ${subj} worksheets`]
          : score < 65
            ? [`Revise ${subj} concepts weekly`, `Attempt challenging ${subj} problems`, `Join a study group for ${subj}`]
            : [`Challenge yourself with advanced ${subj} problems`, `Maintain consistency in ${subj}`];

        recommendations.push({ area: subj, currentScore: Math.round(score), potentialScore: Math.round(potential), improvement: Math.round(potential - score), priority, tips });
      }

      if (attendance < 75) {
        recommendations.push({ area: 'Attendance', currentScore: Math.round(attendance), potentialScore: Math.min(Math.round(attendance + 15), 95), improvement: Math.round(Math.min(attendance + 15, 95) - attendance), priority: 'High', tips: ['Attend every class — even 5% more attendance boosts scores', 'Set daily reminders for class timings'] });
      }

      const risk = predicted >= 75 ? 'Low' : predicted >= 55 ? 'Medium' : 'High';

      res.json({
        available: true,
        prediction: {
          predictedScore: Math.round(predicted * 10) / 10,
          currentAvg: Math.round(avgScore * 10) / 10,
          potentialImprovement: Math.round(Math.max(0, predicted * 1.15 - avgScore) * 10) / 10,
          riskLevel: risk,
          confidence: 0.65,
          modelUsed: 'rule-based',
          recommendations: recommendations.sort((a, b) => ({ High: 0, Medium: 1, Low: 2 }[a.priority] ?? 3) - ({ High: 0, Medium: 1, Low: 2 }[b.priority] ?? 3)),
        },
      });
    }
  } catch (err) {
    res.status(500).json({ error: String(err?.message ?? err) });
  }
});

// ─── Audit Log Helper ──────────────────────────────────────────────
async function logAudit({ action, userId, userRole, details, ip }) {
  try {
    const db = await getDb();
    await db.collection('audit_logs').insertOne({
      action,
      userId: userId || 'anonymous',
      userRole: userRole || 'unknown',
      details: details || {},
      ip: ip || 'unknown',
      timestamp: new Date(),
    });
  } catch (err) {
    logger.error('Audit log write failed: ' + err.message);
  }
}

// ─── Refresh Token Endpoints ───────────────────────────────────────
app.post('/api/auth/refresh', async (req, res) => {
  try {
    const { refreshToken } = req.body;
    if (!refreshToken) {
      return res.status(400).json({ error: 'Refresh token is required' });
    }

    const db = await getDb();
    const stored = await db.collection('refresh_tokens').findOne({ token: refreshToken });

    if (!stored) {
      return res.status(401).json({ error: 'Invalid refresh token' });
    }

    if (new Date(stored.expiresAt) < new Date()) {
      await db.collection('refresh_tokens').deleteOne({ token: refreshToken });
      return res.status(401).json({ error: 'Refresh token expired' });
    }

    // Look up user
    let user;
    if (stored.userRole === 'teacher') {
      user = await db.collection('teachers').findOne({ email: stored.userEmail });
    } else {
      user = await db.collection('students_users').findOne({ email: stored.userEmail });
    }

    if (!user) {
      return res.status(401).json({ error: 'User not found' });
    }

    // Rotate refresh token
    await db.collection('refresh_tokens').deleteOne({ token: refreshToken });

    const newAccessToken = jwt.sign(
      { id: user._id, email: user.email, role: stored.userRole, name: user.name },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES_IN },
    );

    const newRefreshToken = crypto.randomBytes(64).toString('hex');
    await db.collection('refresh_tokens').insertOne({
      token: newRefreshToken,
      userId: user._id,
      userEmail: user.email,
      userRole: stored.userRole,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000), // 7 days
      createdAt: new Date(),
    });

    await logAudit({ action: 'token_refresh', userId: user.email, userRole: stored.userRole, ip: req.ip });

    res.json({ token: newAccessToken, refreshToken: newRefreshToken });
  } catch (err) {
    res.status(500).json({ error: String(err?.message ?? err) });
  }
});

app.post('/api/auth/logout', authenticateToken, async (req, res) => {
  try {
    const { refreshToken } = req.body;
    if (refreshToken) {
      const db = await getDb();
      await db.collection('refresh_tokens').deleteMany({ userId: req.user.id });
    }
    await logAudit({ action: 'logout', userId: req.user.email, userRole: req.user.role, ip: req.ip });
    res.json({ message: 'Logged out successfully' });
  } catch (err) {
    res.status(500).json({ error: String(err?.message ?? err) });
  }
});

// ─── Password Reset ────────────────────────────────────────────────
app.post('/api/auth/forgot-password', authLimiter, async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) {
      return res.status(400).json({ error: 'Email is required' });
    }

    const db = await getDb();
    // Check both collections
    const teacher = await db.collection('teachers').findOne({ email: email.toLowerCase().trim() });
    const student = await db.collection('students_users').findOne({ email: email.toLowerCase().trim() });
    const user = teacher || student;
    const role = teacher ? 'teacher' : 'student';

    // Always return success to prevent email enumeration
    if (!user) {
      return res.json({ message: 'If an account with that email exists, a reset link has been sent.' });
    }

    // Generate reset token
    const resetToken = crypto.randomBytes(32).toString('hex');
    const hashedToken = crypto.createHash('sha256').update(resetToken).digest('hex');

    await db.collection('password_resets').insertOne({
      email: user.email,
      token: hashedToken,
      role,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000), // 1 hour
      createdAt: new Date(),
    });

    // Send reset email
    const resetUrl = `${allowedOrigins[0]}/reset-password?token=${resetToken}`;
    sendEmail({
      to: user.email,
      subject: 'EduCluster AI — Password Reset Request',
      html: `
        <div style="font-family: 'Segoe UI', Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 32px; background: #f8fafc; border-radius: 12px;">
          <div style="text-align: center; margin-bottom: 24px;">
            <div style="display: inline-block; width: 48px; height: 48px; border-radius: 12px; background: linear-gradient(135deg, #3b82f6, #8b5cf6); line-height: 48px; color: white; font-size: 20px; font-weight: bold;">E</div>
          </div>
          <h2 style="text-align: center; color: #1e293b; margin: 0 0 8px;">Password Reset</h2>
          <p style="text-align: center; color: #64748b; margin: 0 0 24px;">You requested a password reset for your ${role} account.</p>
          <div style="text-align: center; margin: 24px 0;">
            <a href="${resetUrl}" style="display: inline-block; padding: 12px 32px; background: linear-gradient(135deg, #3b82f6, #8b5cf6); color: white; text-decoration: none; border-radius: 8px; font-weight: bold;">Reset Password</a>
          </div>
          <p style="text-align: center; color: #ef4444; font-size: 13px;">This link expires in 1 hour. If you didn't request this, ignore this email.</p>
          <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 24px 0;" />
          <p style="text-align: center; color: #94a3b8; font-size: 12px; margin: 0;">&copy; 2026 EduCluster AI. All rights reserved.</p>
        </div>
      `,
    });

    await logAudit({ action: 'password_reset_requested', userId: user.email, userRole: role, ip: req.ip });
    res.json({ message: 'If an account with that email exists, a reset link has been sent.' });
  } catch (err) {
    res.status(500).json({ error: String(err?.message ?? err) });
  }
});

app.post('/api/auth/reset-password', authLimiter, async (req, res) => {
  try {
    const { token, password } = req.body;
    if (!token || !password) {
      return res.status(400).json({ error: 'Token and new password are required' });
    }

    if (password.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters' });
    }

    const hashedToken = crypto.createHash('sha256').update(token).digest('hex');
    const db = await getDb();

    const resetDoc = await db.collection('password_resets').findOne({
      token: hashedToken,
      expiresAt: { $gt: new Date() },
    });

    if (!resetDoc) {
      return res.status(400).json({ error: 'Invalid or expired reset token' });
    }

    const hashedPassword = await bcrypt.hash(password, 12);
    const collection = resetDoc.role === 'teacher' ? 'teachers' : 'students_users';

    await db.collection(collection).updateOne(
      { email: resetDoc.email },
      { $set: { password: hashedPassword, updatedAt: new Date() } },
    );

    // Delete all reset tokens for this email
    await db.collection('password_resets').deleteMany({ email: resetDoc.email });
    // Invalidate all refresh tokens for this user
    await db.collection('refresh_tokens').deleteMany({ userEmail: resetDoc.email });

    await logAudit({ action: 'password_reset_completed', userId: resetDoc.email, userRole: resetDoc.role, ip: req.ip });
    res.json({ message: 'Password reset successful. You can now log in with your new password.' });
  } catch (err) {
    res.status(500).json({ error: String(err?.message ?? err) });
  }
});

// ─── Audit Logs Endpoint (teacher only) ────────────────────────────
app.get('/api/teacher/audit-logs', authenticateToken, requireRole('teacher'), async (req, res) => {
  try {
    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));
    const skip = (page - 1) * limit;

    const db = await getDb();
    const [logs, total] = await Promise.all([
      db.collection('audit_logs')
        .find({})
        .sort({ timestamp: -1 })
        .skip(skip)
        .limit(limit)
        .toArray(),
      db.collection('audit_logs').countDocuments(),
    ]);

    res.json({
      logs,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (err) {
    res.status(500).json({ error: String(err?.message ?? err) });
  }
});

// ─── API 404 catch-all (must be after all API routes) ─────────────
app.all('/api/*', (req, res) => {
  res.status(404).json({ error: `Not found: ${req.method} ${req.originalUrl}` });
});

process.on('SIGINT', async () => {
  try {
    await mongoClient?.close();
  } finally {
    process.exit(0);
  }
});

const server = app.listen(port, async () => {
  logger.info(`API server listening on http://localhost:${port}`);
  logger.info(`MongoDB: ${mongoUri} (db: ${dbName})`);
  // Ensure database indexes on startup
  await ensureIndexes();
});

// Graceful shutdown
function gracefulShutdown(signal) {
  logger.info(`${signal} received. Shutting down gracefully...`);
  server.close(async () => {
    try {
      await mongoClient?.close();
      logger.info('MongoDB connection closed.');
    } catch (err) {
      logger.error('Error closing MongoDB: ' + err.message);
    }
    process.exit(0);
  });
  // Force shutdown after 10s
  setTimeout(() => {
    logger.error('Forced shutdown after timeout.');
    process.exit(1);
  }, 10000);
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
