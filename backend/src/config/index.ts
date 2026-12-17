import dotenv from 'dotenv';

// Load environment variables from .env file
dotenv.config();

interface FileUploadConfig {
  uploadPath: string;
  maxFileSize: number;
  tempPath: string;
  quarantinePath: string;
  allowedMimeTypes: string[];
  allowedExtensions: string[];
  malwareScanningEnabled: boolean;
  malwareScanEndpoint?: string;
  ocrLanguage: string;
  ocrEnhancement: boolean;
  maxParsingTime: number;
  cleanupTempFiles: boolean;
}

interface Config {
  nodeEnv: string;
  port: number;
  host: string;
  
  jwtSecret: string;
  jwtRefreshSecret: string;
  jwtExpiresIn: string;
  jwtRefreshExpiresIn: string;
  bcryptRounds: number;
  
  openRouterApiKeys: string[];
  openRouterModel: string;
  openRouterFallbackModels: string[];
  openRouterMaxTokens: number;

  /** Dedicated direct Google Gemini credentials for exam generation fallback (Option A priority 1). */
  geminiExamKeys: string[];
  geminiExamModels: string[];

  /** Credentials used by the OCR vision pipeline (and emergency exam fallback if no dedicated exam Gemini key is set). */
  geminiOcrKeys: string[];
  geminiOcrModels: string[];
  maxOcrPdfPages: number;
  
  rateLimitWindowMs: number;
  rateLimitMaxRequests: number;
  redisUrl: string;
  redisEnabled: boolean;
  queueMaxConcurrent: number;
  queueMaxQueueSize: number;
  
  corsOrigins: string[];
  corsCredentials: boolean;
  
  logLevel: string;
  logFilePath: string;
  logMaxSize: string;
  logMaxFiles: number;
  
  dbHost: string;
  dbPort: number;
  dbName: string;
  dbUser: string;
  dbPassword: string;
  dbSsl: boolean;
  
  helmetEnabled: boolean;
  hstsMaxAge: number;
  
  healthCheckInterval: number;
  metricsEnabled: boolean;
  performanceMonitoring: boolean;
  
  supabaseUrl: string;
  supabaseAnonKey: string;
  supabaseServiceKey: string;

  mockExternalApis: boolean;

  automationEnabled: boolean;
  automationMaxConcurrentWorkflows: number;
  automationWorkflowTimeout: number;
  automationHealthCheckInterval: number;
  automationMetricsRetention: number;
  automationCircuitBreakerEnabled: boolean;
  automationRetryMaxAttempts: number;
  automationMonitoringEnabled: boolean;
  
  geminiApiKey?: string;

  fileUpload: FileUploadConfig;
}

const getRequiredEnvVar = (name: string): string => {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Required environment variable ${name} is not set`);
  }
  return value;
};

const getOptionalEnvVar = (name: string, defaultValue: string): string => {
  return process.env[name] || defaultValue;
};

const getOptionalEnvVarAsNumber = (name: string, defaultValue: number): number => {
  const value = process.env[name];
  return value ? parseInt(value, 10) : defaultValue;
};

const getOptionalEnvVarAsBoolean = (name: string, defaultValue: boolean): boolean => {
  const value = process.env[name];
  return value ? value.toLowerCase() === 'true' : defaultValue;
};

const getEnvVarAsArray = (name: string): string[] => {
  const value = process.env[name];
  return value ? value.split(',').map(v => v.trim()).filter(v => v) : [];
};

export const config: Config = {
  nodeEnv: getOptionalEnvVar('NODE_ENV', 'development'),
  port: getOptionalEnvVarAsNumber('PORT', 3000),
  host: getOptionalEnvVar('HOST', 'localhost'),
  
  jwtSecret: getRequiredEnvVar('JWT_SECRET'),
  jwtRefreshSecret: getRequiredEnvVar('JWT_REFRESH_SECRET'),
  jwtExpiresIn: getOptionalEnvVar('JWT_EXPIRES_IN', '15m'),
  jwtRefreshExpiresIn: getOptionalEnvVar('JWT_REFRESH_EXPIRES_IN', '7d'),
  bcryptRounds: getOptionalEnvVarAsNumber('BCRYPT_ROUNDS', 12),
  
  openRouterApiKeys: getEnvVarAsArray('OPENROUTER_API_KEYS'),
  openRouterModel: getOptionalEnvVar('OPENROUTER_MODEL', 'google/gemini-2.5-flash-lite'),
  openRouterFallbackModels: (() => {
    const configured = getEnvVarAsArray('OPENROUTER_FALLBACK_MODELS');
    return configured.length > 0
      ? configured
      : [
          'google/gemini-2.5-flash-lite',
          'google/gemini-3.1-flash-lite',
          'google/gemma-4-26b-a4b-it:free',
          'google/gemma-4-31b-it:free',
          'openrouter/free',
        ];
  })(),
  openRouterMaxTokens: getOptionalEnvVarAsNumber('OPENROUTER_MAX_TOKENS', 4096),

  geminiExamKeys: (() => {
    const dedicated = getEnvVarAsArray('GEMINI_EXAM_KEYS');
    if (dedicated.length > 0) return dedicated;
    const single = getOptionalEnvVar('GEMINI_API_KEY', '');
    return single ? [single] : [];
  })(),
  geminiExamModels: (() => {
    const configured = getEnvVarAsArray('GEMINI_EXAM_MODELS');
    return configured.length > 0
      ? configured
      : [
          'gemini-2.5-flash-lite',
          'gemini-2.5-flash',
          'gemini-flash-lite-latest',
        ];
  })(),

  geminiOcrKeys: getEnvVarAsArray('GEMINI_OCR_KEYS'),
  geminiOcrModels: (() => {
    const configured = getEnvVarAsArray('GEMINI_OCR_MODELS');
    return configured.length > 0
      ? configured
      : [
          'gemini-3.5-flash-lite',
          'gemini-flash-lite-latest',
          'gemini-3.5-flash',
          'gemini-3.1-flash-lite',
        ];
  })(),
  maxOcrPdfPages: getOptionalEnvVarAsNumber('MAX_OCR_PDF_PAGES', 10),
  
  rateLimitWindowMs: getOptionalEnvVarAsNumber('RATE_LIMIT_WINDOW_MS', 900000),
  rateLimitMaxRequests: getOptionalEnvVarAsNumber('RATE_LIMIT_MAX_REQUESTS', 100),
  redisUrl: getOptionalEnvVar('REDIS_URL', 'redis://localhost:6379'),
  redisEnabled: getOptionalEnvVarAsBoolean('REDIS_ENABLED', true),
  queueMaxConcurrent: getOptionalEnvVarAsNumber('QUEUE_MAX_CONCURRENT', 5),
  queueMaxQueueSize: getOptionalEnvVarAsNumber('QUEUE_MAX_QUEUE_SIZE', 100),
  
  corsOrigins: getEnvVarAsArray('CORS_ORIGIN'),
  corsCredentials: getOptionalEnvVarAsBoolean('CORS_CREDENTIALS', true),
  
  logLevel: getOptionalEnvVar('LOG_LEVEL', 'info'),
  logFilePath: getOptionalEnvVar('LOG_FILE_PATH', 'logs/app.log'),
  logMaxSize: getOptionalEnvVar('LOG_MAX_SIZE', '10m'),
  logMaxFiles: getOptionalEnvVarAsNumber('LOG_MAX_FILES', 5),
  
  dbHost: getOptionalEnvVar('DB_HOST', 'localhost'),
  dbPort: getOptionalEnvVarAsNumber('DB_PORT', 5432),
  dbName: getOptionalEnvVar('DB_NAME', 'smart_examination'),
  dbUser: getOptionalEnvVar('DB_USER', 'postgres'),
  dbPassword: getOptionalEnvVar('DB_PASSWORD', ''),
  dbSsl: getOptionalEnvVarAsBoolean('DB_SSL', false),
  
  helmetEnabled: getOptionalEnvVarAsBoolean('HELMET_ENABLED', true),
  hstsMaxAge: getOptionalEnvVarAsNumber('HSTS_MAX_AGE', 31536000),
  
  healthCheckInterval: getOptionalEnvVarAsNumber('HEALTH_CHECK_INTERVAL', 30000),
  metricsEnabled: getOptionalEnvVarAsBoolean('METRICS_ENABLED', true),
  performanceMonitoring: getOptionalEnvVarAsBoolean('PERFORMANCE_MONITORING', true),
  
  supabaseUrl: getOptionalEnvVar('SUPABASE_URL', ''),
  supabaseAnonKey: getOptionalEnvVar('SUPABASE_ANON_KEY', ''),
  supabaseServiceKey:
    getOptionalEnvVar('SUPABASE_SERVICE_KEY', '') ||
    getOptionalEnvVar('SUPABASE_SERVICE_ROLE_KEY', ''),

  mockExternalApis: getOptionalEnvVarAsBoolean('MOCK_EXTERNAL_APIS', false),

  automationEnabled: getOptionalEnvVarAsBoolean('AUTOMATION_ENABLED', true),
  automationMaxConcurrentWorkflows: getOptionalEnvVarAsNumber('AUTOMATION_MAX_CONCURRENT_WORKFLOWS', 10),
  automationWorkflowTimeout: getOptionalEnvVarAsNumber('AUTOMATION_WORKFLOW_TIMEOUT', 300000),
  automationHealthCheckInterval: getOptionalEnvVarAsNumber('AUTOMATION_HEALTH_CHECK_INTERVAL', 60000),
  automationMetricsRetention: getOptionalEnvVarAsNumber('AUTOMATION_METRICS_RETENTION', 86400000),
  automationCircuitBreakerEnabled: getOptionalEnvVarAsBoolean('AUTOMATION_CIRCUIT_BREAKER_ENABLED', true),
  automationRetryMaxAttempts: getOptionalEnvVarAsNumber('AUTOMATION_RETRY_MAX_ATTEMPTS', 3),
  automationMonitoringEnabled: getOptionalEnvVarAsBoolean('AUTOMATION_MONITORING_ENABLED', true),

  geminiApiKey: getOptionalEnvVar('GEMINI_API_KEY', ''),

  // File upload configuration — see src/middleware/upload.ts
  fileUpload: {
    uploadPath: getOptionalEnvVar('UPLOAD_PATH', './uploads'),
    maxFileSize: getOptionalEnvVarAsNumber('MAX_FILE_SIZE', 10485760),
    tempPath: getOptionalEnvVar('TEMP_PATH', './temp'),
    quarantinePath: getOptionalEnvVar('QUARANTINE_PATH', './quarantine'),
    allowedMimeTypes: [
      'application/pdf',
      'image/png',
      'image/jpeg',
      'image/webp',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'application/vnd.ms-powerpoint',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/msword',
      'text/plain',
      'text/markdown',
    ],
    allowedExtensions: [
      '.pdf',
      '.png',
      '.jpg',
      '.jpeg',
      '.webp',
      '.pptx',
      '.ppt',
      '.docx',
      '.doc',
      '.txt',
      '.md',
    ],
    malwareScanningEnabled: getOptionalEnvVarAsBoolean('MALWARE_SCANNING_ENABLED', true),
    malwareScanEndpoint: getOptionalEnvVar('MALWARE_SCAN_ENDPOINT', ''),
    ocrLanguage: getOptionalEnvVar('OCR_LANGUAGE', 'eng'),
    ocrEnhancement: getOptionalEnvVarAsBoolean('OCR_ENHANCEMENT', true),
    maxParsingTime: getOptionalEnvVarAsNumber('MAX_PARSING_TIME', 120000),
    cleanupTempFiles: getOptionalEnvVarAsBoolean('CLEANUP_TEMP_FILES', true),
  },
};

export const normalizeOrigin = (value: string): string => value.trim().replace(/\/+$/, '');

/**
 * M-03: In production, only explicitly configured origins from CORS_ORIGIN / FRONTEND_URL
 * are permitted (unless ALLOW_LOCALHOST_CORS=true is explicitly set). Localhost defaults
 * are strictly limited to non-production environments.
 */
export const buildAllowedCorsOrigins = (
  env: NodeJS.ProcessEnv = process.env
): string[] => {
  const configuredCorsOrigins = (env.CORS_ORIGIN || '')
    .split(',')
    .map(normalizeOrigin)
    .filter(Boolean);

  const frontendUrls = (env.FRONTEND_URL || '')
    .split(',')
    .map(normalizeOrigin)
    .filter(Boolean);

  const nodeEnv = (env.NODE_ENV || 'development').trim();
  const includeLocalDefaults = nodeEnv !== 'production' || env.ALLOW_LOCALHOST_CORS === 'true';
  const localDefaults = includeLocalDefaults
    ? [
        'http://localhost:5173',
        'http://localhost:3000',
        'http://127.0.0.1:5173',
        'http://127.0.0.1:3000',
      ]
    : [];

  return Array.from(new Set([...localDefaults, ...frontendUrls, ...configuredCorsOrigins]));
};

export const getActiveMalwareScanEngine = (
  env: NodeJS.ProcessEnv = process.env
): 'cloud-endpoint' | 'clamav' | 'signature-heuristics' => {
  if ((env.MALWARE_SCAN_ENDPOINT || '').trim()) return 'cloud-endpoint';
  if (env.STRICT_CLAMAV_SCAN === 'true') return 'clamav';
  return 'signature-heuristics';
};

export const validateConfig = (): void => {
  const errors: string[] = [];
  
  if (!config.openRouterApiKeys.length) {
    errors.push('At least one OpenRouter API key is required');
  }
  
  const isSupabaseConfigured = 
    config.supabaseUrl && 
    config.supabaseUrl !== 'your_supabase_url_here' && 
    (() => {
      try {
        const url = new URL(config.supabaseUrl);
        return url.protocol === 'http:' || url.protocol === 'https:';
      } catch {
        return false;
      }
    })() &&
    config.supabaseAnonKey && 
    config.supabaseAnonKey !== 'your_supabase_anon_key_here';

  if (!isSupabaseConfigured && !config.mockExternalApis && config.nodeEnv === 'production') {
    errors.push('Supabase URL and anon key are required');
  }

  const scanEndpoint = (process.env.MALWARE_SCAN_ENDPOINT || config.fileUpload.malwareScanEndpoint || '').trim();
  if (scanEndpoint) {
    try {
      const parsed = new URL(scanEndpoint);
      const host = parsed.hostname.toLowerCase();
      if (host === '169.254.169.254' || host.startsWith('169.254.') || host === 'metadata.google.internal') {
        errors.push('MALWARE_SCAN_ENDPOINT cannot target cloud metadata addresses');
      }
      if (config.nodeEnv === 'production' && parsed.protocol !== 'https:' && process.env.ALLOW_INSECURE_SCANNER_ENDPOINT !== 'true') {
        errors.push('MALWARE_SCAN_ENDPOINT must use HTTPS in production');
      }
    } catch {
      errors.push('MALWARE_SCAN_ENDPOINT must be a valid URL');
    }
  }

  if (process.env.REQUIRE_FULL_MALWARE_SCAN === 'true') {
    const engine = getActiveMalwareScanEngine();
    if (engine === 'signature-heuristics') {
      errors.push('REQUIRE_FULL_MALWARE_SCAN=true requires MALWARE_SCAN_ENDPOINT or STRICT_CLAMAV_SCAN=true');
    }
  }

  if (process.env.REQUIRE_DISTRIBUTED_RATE_LIMIT === 'true') {
    const redisEnabled = process.env.REDIS_ENABLED?.toLowerCase() === 'true' || config.redisEnabled;
    if (!redisEnabled || !(process.env.REDIS_URL || '').trim()) {
      errors.push('REQUIRE_DISTRIBUTED_RATE_LIMIT=true requires REDIS_ENABLED=true and REDIS_URL');
    }
  }
  
  if (config.nodeEnv === 'production') {
    if (!config.supabaseServiceKey) {
      errors.push('Supabase service key is required in production');
    }
    
    if (config.jwtSecret.length < 32) {
      errors.push('JWT secret must be at least 32 characters in production');
    }

    if (process.env.CLERK_REQUIRE_AUDIENCE === 'true' && !(process.env.CLERK_AUDIENCE || '').trim()) {
      errors.push('CLERK_AUDIENCE is required when CLERK_REQUIRE_AUDIENCE=true');
    }
  }
  
  if (errors.length > 0) {
    throw new Error(`Configuration validation failed:\n${errors.join('\n')}`);
  }
};

export default config;
