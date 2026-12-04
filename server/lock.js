// One server per data folder: <root>/server.lock holds the PID of the server that owns it.
// A lock is stale when its process is gone or is no longer a Node process: Windows hands old PIDs to other programs
// (svchost and the like), so "a process with that PID exists" alone would block the tracker after a crash or reboot.
import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

export async function acquireLock(root, { reuseProcess = false, processName = readProcessName } = {}) {
  await fs.mkdir(root, { recursive: true });
  const file = path.join(root, 'server.lock');
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const handle = await fs.open(file, 'wx');
      await handle.writeFile(String(process.pid));
      await handle.close();
      return async () => {
        try { if ((await fs.readFile(file, 'utf8')) === String(process.pid)) await fs.unlink(file); } catch { /* already gone */ }
      };
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      const pid = Number(await fs.readFile(file, 'utf8').catch(() => NaN));
      if (!Number.isInteger(pid) || pid <= 0) throw Error(`Invalid ${file}; inspect it before removing it`);
      if (reuseProcess && pid === process.pid) return async () => {};
      if (await isStale(pid, processName)) {
        await fs.unlink(file);
        continue;
      }
      throw Error(`The data folder is already served by PID ${pid}. Stop that server before starting another.`);
    }
  }
  throw Error('Cannot lock the data folder');
}

// True when the PID in the lock cannot be a tracker server.
async function isStale(pid, processName) {
  if (pid === process.pid) return false;
  try {
    process.kill(pid, 0);
  } catch (err) {
    if (err.code === 'ESRCH') return true; // the process is gone
    // EPERM: the process exists but belongs to another user or the system, so it is not a server we started.
    if (err.code === 'EPERM') return true;
    throw Error('Cannot check the server that holds the data folder');
  }
  const name = await processName(pid);
  if (name === null) return false; // cannot tell: keep the lock, the user checks it
  return !/^node(\.exe)?$/i.test(name);
}

// The executable name of a running process, or null when it cannot be read.
export async function readProcessName(pid) {
  try {
    if (process.platform === 'win32') {
      const { stdout } = await run('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { timeout: 5000, windowsHide: true });
      const match = stdout.match(/^"([^"]+)","(\d+)"/m);
      if (!match || Number(match[2]) !== pid) return null;
      return match[1];
    }
    const { stdout } = await run('ps', ['-p', String(pid), '-o', 'comm='], { timeout: 5000 });
    const name = path.basename(stdout.trim());
    return name || null;
  } catch {
    return null;
  }
}
