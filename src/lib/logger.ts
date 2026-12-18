/**
 * Diagnostics: every console line, startup checkpoint and JS error goes to an on-device log
 * (Android: files via the crash-log module; elsewhere: an in-memory ring buffer), so a user can
 * share it when something goes wrong. Nothing is sent anywhere automatically.
 *
 * Installed from /index.js before expo-router loads any route, so even errors thrown while route
 * modules are being evaluated are recorded.
 */
import { Platform } from 'react-native';
import { CrashLog } from '../../modules/crash-log';

type Level = 'debug' | 'info' | 'warn' | 'error' | 'fatal';

const MEMORY_LINES = 2000;
const memory: string[] = [];
let pending: string[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let installed = false;

function format(v: unknown): string {
  if (v instanceof Error) return `${v.name}: ${v.message}${v.stack ? `\n${v.stack}` : ''}`;
  if (typeof v === 'string') return v;
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}

export function flushLog(): void {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (!pending.length) return;
  const text = pending.join('\n');
  pending = [];
  try {
    CrashLog?.append(text);
  } catch {
    // The log must never take the app down.
  }
}

export function log(level: Level, ...args: unknown[]): void {
  const line = `${new Date().toISOString()} ${level.toUpperCase()} ${args.map(format).join(' ')}`;
  memory.push(line);
  if (memory.length > MEMORY_LINES) memory.splice(0, memory.length - MEMORY_LINES);
  pending.push(line);
  if (level === 'error' || level === 'fatal') flushLog();
  else if (!timer) timer = setTimeout(flushLog, 500);
}

/** A named startup step, so a log shows how far the app got before a crash. */
export function checkpoint(step: string): void {
  log('info', `[boot] ${step}`);
}

export function installLogger(): void {
  if (installed) return;
  installed = true;

  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    const original = console[level].bind(console);
    console[level] = (...args: unknown[]) => {
      log(level === 'log' ? 'info' : level, ...args);
      original(...args);
    };
  }

  // Uncaught JS errors: record (and flush) before React Native's default handler runs, which in a
  // release build ends the process.
  const g = globalThis as unknown as {
    ErrorUtils?: { getGlobalHandler(): (e: unknown, fatal?: boolean) => void; setGlobalHandler(h: (e: unknown, fatal?: boolean) => void): void };
    HermesInternal?: { enablePromiseRejectionTracker?: (o: { allRejections: boolean; onUnhandled: (id: number, e: unknown) => void; onHandled: () => void }) => void };
  };
  const previous = g.ErrorUtils?.getGlobalHandler();
  g.ErrorUtils?.setGlobalHandler((error, isFatal) => {
    log(isFatal ? 'fatal' : 'error', isFatal ? 'Uncaught fatal JS error:' : 'Uncaught JS error:', error);
    flushLog();
    previous?.(error, isFatal);
  });
  g.HermesInternal?.enablePromiseRejectionTracker?.({
    allRejections: true,
    onUnhandled: (_id, e) => log('error', 'Unhandled promise rejection:', e),
    onHandled: () => {},
  });

  checkpoint(`logger installed (${Platform.OS} ${String(Platform.Version)})`);
}

/** Everything recorded: the native report on Android, the in-memory buffer elsewhere. */
export async function collectLogs(): Promise<string> {
  flushLog();
  if (CrashLog) {
    try {
      return await CrashLog.collect();
    } catch (e) {
      return `Native log unavailable (${format(e)}).\n\n${memory.join('\n')}`;
    }
  }
  return `Hisaab diagnostic log (${Platform.OS})\n\n${memory.join('\n')}`;
}

/** Saves a copy to Downloads/Hisaab on Android; returns where, or null. */
export async function exportLogsToDownloads(): Promise<string | null> {
  flushLog();
  try {
    return (await CrashLog?.exportToDownloads()) ?? null;
  } catch {
    return null;
  }
}

/** File name for a shared log, e.g. hisaab-logs-20261218-101500.txt. */
export function logFileName(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `hisaab-logs-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.txt`;
}
