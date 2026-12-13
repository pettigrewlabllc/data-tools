import type { ChildProcess } from 'node:child_process';
import { rmSync } from 'node:fs';

/**
 * Temp folders and child processes a run has open. A notebook run's temp folder holds the executed
 * notebook (with full outputs) and, under --show-changed-rows, real values, so Ctrl-C must never leave it
 * behind, or leave Jupyter running.
 */
const dirs = new Set<string>();
const children = new Set<ChildProcess>();

export const trackDir = (d: string) => { dirs.add(d); };
export const releaseDir = (d: string) => { dirs.delete(d); rmSync(d, { recursive: true, force: true }); };
export const trackChild = (c: ChildProcess) => { children.add(c); c.once('exit', () => children.delete(c)); };

export function cleanUpNow(): void {
  for (const c of children) {
    // Jupyter starts a kernel of its own; the child runs in its own process group, so stop the whole group.
    try { if (c.pid) process.kill(-c.pid, 'SIGTERM'); } catch { try { c.kill('SIGTERM'); } catch { /* gone */ } }
  }
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
  dirs.clear();
}

let installed = false;
/** On Ctrl-C (or a kill), stop children and delete temp folders before exiting. */
export function cleanUpOnInterrupt(): void {
  if (installed) return;
  installed = true;
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.on(sig, () => {
      cleanUpNow();
      process.stderr.write('\nStopped. Temp files removed.\n');
      process.exit(sig === 'SIGINT' ? 130 : 143);
    });
  }
}
