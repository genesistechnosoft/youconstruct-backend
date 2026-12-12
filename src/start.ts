/**
 * Production entry point (`npm start` on the server runs `node dist/src/start.js`).
 *
 * The host supervises a single process, so this file supervises two children:
 *  - API    (dist/src/main.js)   with QUEUE_WORKERS_ENABLED=false: HTTP only.
 *  - worker (dist/src/worker.js) with QUEUE_WORKERS_ENABLED=true: BullMQ jobs only.
 *
 * Image processing and other jobs then cannot slow down or crash the API.
 *
 * Rules:
 *  - API exits (crash, or the deploy killing port 3000): stop the worker and
 *    exit too, so the host restarts everything on the new build.
 *  - Worker exits: restart it with backoff (1s doubling to 60s); the API keeps serving.
 *  - SIGTERM / SIGINT: pass to both children, wait up to 15s, then exit.
 *
 * Set QUEUE_WORKER_MODE=inline to run only the API with the processors inside it
 * (the old single-process behaviour), e.g. if the server is short on memory.
 *
 * Plain Node on purpose: it must not depend on Nest or the database to keep running.
 */
import { ChildProcess, fork } from 'node:child_process';
import { join } from 'node:path';

const API_ENTRY = join(__dirname, 'main.js');
const WORKER_ENTRY = join(__dirname, 'worker.js');
const SHUTDOWN_GRACE_MS = 15_000;
const WORKER_MIN_BACKOFF_MS = 1_000;
const WORKER_MAX_BACKOFF_MS = 60_000;
/** A worker that ran this long is considered healthy; backoff resets. */
const WORKER_HEALTHY_AFTER_MS = 60_000;

const isInline = process.env.QUEUE_WORKER_MODE?.toLowerCase() === 'inline';

let api: ChildProcess | null = null;
let worker: ChildProcess | null = null;
let workerStartedAt = 0;
let workerBackoffMs = WORKER_MIN_BACKOFF_MS;
let workerRestartTimer: NodeJS.Timeout | null = null;
let isShuttingDown = false;

function log(message: string) {
  console.log(`[supervisor ${process.pid}] ${message}`);
}

function startApi() {
  api = fork(API_ENTRY, {
    env: { ...process.env, QUEUE_WORKERS_ENABLED: isInline ? 'true' : 'false' },
  });
  log(
    `API started (pid ${api.pid})${isInline ? ' with in-process queue workers' : ''}`,
  );

  api.on('exit', (code, signal) => {
    api = null;
    if (isShuttingDown) return;
    log(
      `API exited (code ${code}, signal ${signal}); stopping so the host restarts the app`,
    );
    void shutdown(typeof code === 'number' && code !== 0 ? code : 1);
  });
}

function startWorker() {
  workerRestartTimer = null;
  worker = fork(WORKER_ENTRY, {
    env: { ...process.env, QUEUE_WORKERS_ENABLED: 'true' },
  });
  workerStartedAt = Date.now();
  log(`Queue worker started (pid ${worker.pid})`);

  worker.on('exit', (code, signal) => {
    worker = null;
    if (isShuttingDown) return;

    if (Date.now() - workerStartedAt >= WORKER_HEALTHY_AFTER_MS) {
      workerBackoffMs = WORKER_MIN_BACKOFF_MS;
    }
    log(
      `Queue worker exited (code ${code}, signal ${signal}); restarting in ${workerBackoffMs / 1000}s`,
    );
    workerRestartTimer = setTimeout(startWorker, workerBackoffMs);
    workerBackoffMs = Math.min(workerBackoffMs * 2, WORKER_MAX_BACKOFF_MS);
  });
}

function stopChild(child: ChildProcess | null) {
  return new Promise<void>((resolve) => {
    if (!child || child.exitCode !== null || child.signalCode !== null) {
      resolve();
      return;
    }
    const killTimer = setTimeout(
      () => child.kill('SIGKILL'),
      SHUTDOWN_GRACE_MS,
    );
    child.once('exit', () => {
      clearTimeout(killTimer);
      resolve();
    });
    child.kill('SIGTERM');
  });
}

async function shutdown(exitCode: number) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  if (workerRestartTimer) clearTimeout(workerRestartTimer);
  await Promise.all([stopChild(api), stopChild(worker)]);
  log(`Stopped (exit ${exitCode})`);
  process.exit(exitCode);
}

process.on('SIGTERM', () => void shutdown(0));
process.on('SIGINT', () => void shutdown(0));

startApi();
if (!isInline) {
  startWorker();
}
