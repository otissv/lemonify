import os from 'node:os'
import path from 'node:path'

import { z } from 'zod'

import { REALTIME_PATH } from '@/features/realtime/realtime-events'
import { ValidationError } from '../errors.ts'
import { r2Config } from '../storage/r2-config.ts'
import type { R2Config } from '../storage/r2-config.ts'
import { DEFAULT_SITE_PORT } from './site-port.ts'

const MAX_DEFAULT_CPU_WORKERS = 4
/**
 * Cores left to the web server while every CPU worker is busy: its main thread
 * and its helper threads, which read files and check sign-ins. Taking them for
 * images made a request wait 100–230 ms behind a long render.
 */
export const CORES_KEPT_FOR_WEB_SERVER = 4
/** The longest socket path every system Lemonify runs on takes (macOS allows 104 bytes with the terminating null). */
const MAX_SOCKET_PATH_BYTES = 103
const MEGABYTE = 1024 * 1024
const GIGABYTE = 1024 * MEGABYTE

/** Where the ONNX tools can run (AI tools decision 2). */
export const ONNX_DEVICES = ['webgpu', 'cpu'] as const
export type OnnxDevice = (typeof ONNX_DEVICES)[number]

const positiveInteger = (max: number) => z.coerce.number().int().min(1).max(max)

/** How many worker processes of a pool the web server starts (decision 2, pool shape). */
const workerProcesses = (max: number) => {
  const error = `it is how many worker processes the web server starts: a whole number from 1 to ${max}`
  return z.coerce
    .number({ error })
    .int({ error })
    .min(1, { error })
    .max(max, { error })
}

/** A setting that is left blank in an env file counts as not set. */
const blankIsUnset = (schema: z.ZodString) =>
  z.preprocess(
    (value) => (typeof value === 'string' ? value.trim() || undefined : value),
    schema.optional(),
  )

const DatabaseEnvironmentSchema = z.object({
  POSTGRES_HOST: z.string().min(1),
  POSTGRES_PORT: positiveInteger(65_535),
  POSTGRES_USER: z.string().min(1),
  POSTGRES_PASSWORD: z.string().min(1),
  POSTGRES_DATABASE: z.string().min(1),
  POSTGRES_SCHEMA: z
    .string()
    .regex(
      /^[a-z_][a-z0-9_]*$/,
      'it must be a lower-case name of letters, digits and underscores',
    ),
  /** At least two: the daily cleanup holds one while its work uses another. */
  LEMONIFY_DATABASE_POOL_SIZE: positiveInteger(1000).min(2).default(10),
})

/** The variables the app reads; all but the POSTGRES_ settings, and the R2_ ones (`r2Config`), are optional. */
const THIS_MACHINE = new Set(['localhost', '127.0.0.1', '[::1]'])

function isHttpsOrThisMachine(address: string): boolean {
  if (!URL.canParse(address)) return false
  const { protocol, hostname } = new URL(address)
  return (
    protocol === 'https:' ||
    (protocol === 'http:' && THIS_MACHINE.has(hostname))
  )
}

const EnvironmentSchema = DatabaseEnvironmentSchema.extend({
  /** The port the website listens on; the addresses below follow it unless they are set. */
  PORT: z.preprocess(
    (value) => (typeof value === 'string' ? value.trim() || undefined : value),
    positiveInteger(65_535).default(DEFAULT_SITE_PORT),
  ),
  LEMONIFY_DATA_DIR: z.string().min(1).default('.data'),
  LEMONIFY_CPU_WORKERS: workerProcesses(64).optional(),
  LEMONIFY_GPU_WORKERS: workerProcesses(16).default(1),
  LEMONIFY_ONNX_DEVICE: z.enum(ONNX_DEVICES).default('webgpu'),
  LEMONIFY_GROUP_SHARE: positiveInteger(100).default(50),
  LEMONIFY_MAX_WAITING_JOBS_PER_USER: positiveInteger(100_000).default(200),
  LEMONIFY_MAX_UPLOAD_BYTES: positiveInteger(Number.MAX_SAFE_INTEGER).default(
    100 * MEGABYTE,
  ),
  LEMONIFY_MAX_BUNDLE_BYTES: positiveInteger(Number.MAX_SAFE_INTEGER).default(
    GIGABYTE,
  ),
  LEMONIFY_AI_BATCH_SIZE: positiveInteger(1000).default(8),
  LEMONIFY_JOB_RETENTION_DAYS: positiveInteger(3650).default(30),
  LEMONIFY_MAX_RESULT_BYTES_PER_USER: positiveInteger(
    Number.MAX_SAFE_INTEGER,
  ).default(20 * GIGABYTE),
  LEMONIFY_MAX_STROKE_BYTES_PER_USER: positiveInteger(
    Number.MAX_SAFE_INTEGER,
  ).default(GIGABYTE),
  LEMONIFY_MAX_DEPTH_BYTES_PER_USER: positiveInteger(
    Number.MAX_SAFE_INTEGER,
  ).default(GIGABYTE),
  LEMONIFY_RENDER_CACHE_BYTES: positiveInteger(Number.MAX_SAFE_INTEGER).default(
    2 * GIGABYTE,
  ),
  LEMONIFY_FILE_CACHE_BYTES: positiveInteger(Number.MAX_SAFE_INTEGER).default(
    20 * GIGABYTE,
  ),
  LEMONIFY_RATE_LIMIT_MULTIPLIER: positiveInteger(1000).default(1),
  LEMONIFY_AUTH_SECRET: z.string().min(32).optional(),
  LEMONIFY_BASE_URL: z
    .url()
    .refine(isHttpsOrThisMachine, {
      error:
        'a site other machines reach needs an https:// address: people and agents sign in there.',
    })
    .optional(),
  LEMONIFY_TRUSTED_ORIGINS: z.string().default(''),
  LEMONIFY_REALTIME_PORT: positiveInteger(65_535).optional(),
  LEMONIFY_REALTIME_HOST: z.string().min(1).default('127.0.0.1'),
  LEMONIFY_REALTIME_URL: z.url().optional(),
  LEMONIFY_RESEND_API_KEY: blankIsUnset(z.string().min(1)),
  LEMONIFY_EMAIL_FROM: blankIsUnset(z.string().min(3)),
  LEMONIFY_METRICS_TOKEN: blankIsUnset(
    z.string().min(32, 'it must be at least 32 characters, chosen at random'),
  ),
  LEMONIFY_ALERT_EMAIL: z.preprocess(
    (value) => (typeof value === 'string' ? value.trim() || undefined : value),
    z.email('it must be an email address').optional(),
  ),
  LEMONIFY_ALERT_ERROR_PERCENT: positiveInteger(100).default(5),
  LEMONIFY_ALERT_SLOW_MS: positiveInteger(600_000).default(2000),
  LEMONIFY_ALERT_SLOW_PERCENT: positiveInteger(100).default(10),
  LEMONIFY_ALERT_WAITING_MINUTES: positiveInteger(1440).default(10),
  LEMONIFY_ALERT_FAILED_JOB_PERCENT: positiveInteger(100).default(20),
  LEMONIFY_ACTIVITY_RETENTION_DAYS: positiveInteger(3650).default(365),
})

export type EmailConfig = {
  apiKey: string
  /** The sender shown to the recipient; its domain must be verified in Resend. */
  from: string
}

/** The limits that raise an alert when they are passed. */
export type AlertLimits = {
  /** The share of an endpoint's requests that may go wrong on our side. */
  errorPercent: number
  /** An answer that takes longer is slow. */
  slowMs: number
  /** The share of an endpoint's answers that may be slow. */
  slowPercent: number
  /** How long a job someone waits on may stay in the queue. */
  waitingMinutes: number
  /** The share of the jobs of a kind that may fail. */
  failedJobPercent: number
}

export type AlertConfig = AlertLimits & {
  /** Who is told by email; null when alerts are only in the log. */
  email: string | null
}

export type DatabaseConfig = {
  host: string
  port: number
  user: string
  password: string
  database: string
  /** The schema the tables live in. */
  schema: string
  /** The most connections each process keeps open. */
  poolSize: number
}

export type Config = {
  dataDir: string
  database: DatabaseConfig
  /** How many CPU worker processes the web server starts, each running one job at a time; a CLI command runs this many jobs at once. */
  cpuWorkers: number
  /** How many GPU worker processes the web server starts while there is AI work. */
  gpuWorkers: number
  /** Where the ONNX tools run: the GPU through WebGPU (AI tools decision 2), or the CPU, for a machine with no GPU. */
  onnxDevice: OnnxDevice
  groupSharePercent: number
  maxWaitingJobsPerUser: number
  maxUploadBytes: number
  maxBundleBytes: number
  aiBatchSize: number
  jobRetentionDays: number
  /** How long what each person did is kept. */
  activityRetentionDays: number
  /** What a program sends to read the metrics; null when nobody may. */
  metricsToken: string | null
  alerts: AlertConfig
  maxResultBytesPerUser: number
  /** The most bytes of painting strokes one User may keep, in all their documents. */
  maxStrokeBytesPerUser: number
  /** The most bytes of Portrait focus depths one User may keep, in all their documents (AI tools decision 40). */
  maxDepthBytesPerUser: number
  renderCacheBytes: number
  /** The bucket images, results, LUTs and renders are kept in. */
  r2: R2Config
  /** How much this server keeps of the images, results and LUTs in R2. */
  fileCacheBytes: number
  /** How many times looser than its usual limit each kind of request is allowed to be. */
  rateLimitMultiplier: number
  authSecret: string | undefined
  baseUrl: string
  trustedOrigins: string[]
  /** The server that tells open tabs when something changed. */
  realtime: RealtimeConfig
  /** Where email is sent from; null when no Resend key is set, and then no email is sent or required. */
  email: EmailConfig | null
}

export type RealtimeConfig = {
  /** The address it listens on. The default keeps it to this machine, for a proxy to forward to. */
  host: string
  port: number
  /** The websocket address a browser connects to. */
  url: string
}

/** One CPU worker per core the web server does not keep, at least 1 and at most 4. */
export function defaultCpuWorkers(cpuCount: number): number {
  return Math.min(
    Math.max(cpuCount - CORES_KEPT_FOR_WEB_SERVER, 1),
    MAX_DEFAULT_CPU_WORKERS,
  )
}

function parseOrigins(baseUrl: string, list: string): string[] {
  const origins = new Set<string>([new URL(baseUrl).origin])
  for (const entry of list.split(',')) {
    const trimmed = entry.trim()
    if (trimmed === '') continue
    origins.add(new URL(trimmed).origin)
  }
  return [...origins]
}

function emailConfig(
  env: z.output<typeof EnvironmentSchema>,
): EmailConfig | null {
  const apiKey = env.LEMONIFY_RESEND_API_KEY
  const from = env.LEMONIFY_EMAIL_FROM
  if (apiKey === undefined && from === undefined) return null
  if (apiKey === undefined || from === undefined) {
    throw new ValidationError(
      'The configuration is not valid. LEMONIFY_RESEND_API_KEY and LEMONIFY_EMAIL_FROM go together: set both to send email, or neither.',
    )
  }
  return { apiKey, from }
}

function alertConfig(env: z.output<typeof EnvironmentSchema>): AlertConfig {
  const email = env.LEMONIFY_ALERT_EMAIL ?? null
  if (email !== null && env.LEMONIFY_RESEND_API_KEY === undefined) {
    throw new ValidationError(
      'The configuration is not valid. LEMONIFY_ALERT_EMAIL: alerts are emailed through Resend, so set LEMONIFY_RESEND_API_KEY and LEMONIFY_EMAIL_FROM too.',
    )
  }
  return {
    email,
    errorPercent: env.LEMONIFY_ALERT_ERROR_PERCENT,
    slowMs: env.LEMONIFY_ALERT_SLOW_MS,
    slowPercent: env.LEMONIFY_ALERT_SLOW_PERCENT,
    waitingMinutes: env.LEMONIFY_ALERT_WAITING_MINUTES,
    failedJobPercent: env.LEMONIFY_ALERT_FAILED_JOB_PERCENT,
  }
}

/** The site's address: the one set, or this machine on the port the website listens on. */
function siteUrl(env: z.output<typeof EnvironmentSchema>): string {
  return env.LEMONIFY_BASE_URL ?? `http://localhost:${env.PORT}`
}

function realtimeConfig(
  env: z.output<typeof EnvironmentSchema>,
): RealtimeConfig {
  const site = new URL(siteUrl(env))
  const secure = site.protocol === 'https:'
  const realtimePort = env.LEMONIFY_REALTIME_PORT ?? env.PORT + 1
  const ownPorts = [String(env.PORT), site.port]
  if (ownPorts.includes(String(realtimePort))) {
    throw new ValidationError(
      'The configuration is not valid. LEMONIFY_REALTIME_PORT: it is the port the website listens on, so it needs a port of its own.',
    )
  }
  const url = env.LEMONIFY_REALTIME_URL
  if (url !== undefined) {
    const { protocol } = new URL(url)
    if (protocol !== 'ws:' && protocol !== 'wss:') {
      throw new ValidationError(
        'The configuration is not valid. LEMONIFY_REALTIME_URL: it must start with ws:// or wss://.',
      )
    }
    if (secure && protocol !== 'wss:') {
      throw new ValidationError(
        'The configuration is not valid. LEMONIFY_REALTIME_URL: a site served over https needs a wss:// address.',
      )
    }
  }
  return {
    host: env.LEMONIFY_REALTIME_HOST,
    port: realtimePort,
    url:
      url ??
      `${secure ? 'wss' : 'ws'}://${site.hostname}:${realtimePort}${REALTIME_PATH}`,
  }
}

function parseSettings<T>(
  schema: z.ZodType<T>,
  environment: NodeJS.ProcessEnv,
): T {
  const parsed = schema.safeParse(environment)
  if (parsed.success) return parsed.data
  const problems = parsed.error.issues.map(
    (issue) => `${issue.path.join('.')}: ${issue.message}`,
  )
  throw new ValidationError(
    `The configuration is not valid. ${problems.join('; ')}`,
  )
}

function databaseConfig(
  env: z.output<typeof DatabaseEnvironmentSchema>,
): DatabaseConfig {
  return {
    host: env.POSTGRES_HOST,
    port: env.POSTGRES_PORT,
    user: env.POSTGRES_USER,
    password: env.POSTGRES_PASSWORD,
    database: env.POSTGRES_DATABASE,
    schema: env.POSTGRES_SCHEMA,
    poolSize: env.LEMONIFY_DATABASE_POOL_SIZE,
  }
}

/** The database's settings alone, for a tool that needs nothing else, such as one that creates test databases. */
export function loadDatabaseConfig(
  environment: NodeJS.ProcessEnv,
): DatabaseConfig {
  return databaseConfig(parseSettings(DatabaseEnvironmentSchema, environment))
}

/**
 * Reads the configuration once, from `environment`. The values are checked by
 * one schema, so a bad value stops the app at startup with a message that
 * names the variable.
 */
export function loadConfig(
  environment: NodeJS.ProcessEnv,
  cpuCount: number = os.availableParallelism(),
  cwd: string = process.cwd(),
): Config {
  const env = parseSettings(EnvironmentSchema, environment)
  const dataDir = path.resolve(cwd, env.LEMONIFY_DATA_DIR)
  checkSocketPath(dataDir)
  return {
    dataDir,
    database: databaseConfig(env),
    cpuWorkers: env.LEMONIFY_CPU_WORKERS ?? defaultCpuWorkers(cpuCount),
    gpuWorkers: env.LEMONIFY_GPU_WORKERS,
    onnxDevice: env.LEMONIFY_ONNX_DEVICE,
    groupSharePercent: env.LEMONIFY_GROUP_SHARE,
    maxWaitingJobsPerUser: env.LEMONIFY_MAX_WAITING_JOBS_PER_USER,
    maxUploadBytes: env.LEMONIFY_MAX_UPLOAD_BYTES,
    maxBundleBytes: env.LEMONIFY_MAX_BUNDLE_BYTES,
    aiBatchSize: env.LEMONIFY_AI_BATCH_SIZE,
    jobRetentionDays: env.LEMONIFY_JOB_RETENTION_DAYS,
    activityRetentionDays: env.LEMONIFY_ACTIVITY_RETENTION_DAYS,
    metricsToken: env.LEMONIFY_METRICS_TOKEN ?? null,
    alerts: alertConfig(env),
    maxResultBytesPerUser: env.LEMONIFY_MAX_RESULT_BYTES_PER_USER,
    maxStrokeBytesPerUser: env.LEMONIFY_MAX_STROKE_BYTES_PER_USER,
    maxDepthBytesPerUser: env.LEMONIFY_MAX_DEPTH_BYTES_PER_USER,
    renderCacheBytes: env.LEMONIFY_RENDER_CACHE_BYTES,
    r2: r2Config(environment),
    fileCacheBytes: env.LEMONIFY_FILE_CACHE_BYTES,
    rateLimitMultiplier: env.LEMONIFY_RATE_LIMIT_MULTIPLIER,
    authSecret: env.LEMONIFY_AUTH_SECRET,
    baseUrl: siteUrl(env),
    trustedOrigins: parseOrigins(siteUrl(env), env.LEMONIFY_TRUSTED_ORIGINS),
    realtime: realtimeConfig(env),
    email: emailConfig(env),
  }
}

/** The settings that point another process (a worker, a CLI command, a test) at the database in `config`. */
export function databaseEnvironment(
  config: DatabaseConfig,
): Record<string, string> {
  return {
    POSTGRES_HOST: config.host,
    POSTGRES_PORT: String(config.port),
    POSTGRES_USER: config.user,
    POSTGRES_PASSWORD: config.password,
    POSTGRES_DATABASE: config.database,
    POSTGRES_SCHEMA: config.schema,
    LEMONIFY_DATABASE_POOL_SIZE: String(config.poolSize),
  }
}

/** Where the web server listens for changes from the other processes, in a folder only its user can enter. */
export function channelSocketPath(config: Pick<Config, 'dataDir'>): string {
  return path.join(config.dataDir, 'run', 'lemonify.sock')
}

function checkSocketPath(dataDir: string): void {
  const socketPath = channelSocketPath({ dataDir })
  if (Buffer.byteLength(socketPath) <= MAX_SOCKET_PATH_BYTES) return
  throw new ValidationError(
    `The configuration is not valid. LEMONIFY_DATA_DIR: the path is too long for the web server's socket (${socketPath}); choose a folder at most ${MAX_SOCKET_PATH_BYTES - (socketPath.length - dataDir.length)} characters long.`,
  )
}

export function sourcesDir(config: Pick<Config, 'dataDir'>): string {
  return path.join(config.dataDir, 'sources')
}

export function lutsDir(config: Pick<Config, 'dataDir'>): string {
  return path.join(config.dataDir, 'luts')
}

export function resultsDir(config: Pick<Config, 'dataDir'>): string {
  return path.join(config.dataDir, 'results')
}

/** Scratch space for Jobs; on the same disk as the stores so finished files move without a copy. */
export function workDir(config: Pick<Config, 'dataDir'>): string {
  return path.join(config.dataDir, 'work')
}

export function renderCacheDir(config: Pick<Config, 'dataDir'>): string {
  return path.join(config.dataDir, 'render-cache')
}
