import process from 'node:process';

const wallMilliseconds = performance.now.bind(performance);
let readAt = Number.NEGATIVE_INFINITY;
let cpuMilliseconds = 0;

/**
 * As `performance.now`, the time limits of the interpreters still catch slow algorithms but do not stop programs that
 * wait for a CPU on a busy machine.
 */
performance.now = threadCpuMilliseconds;

export function threadCpuMilliseconds(): number {
  const wall = wallMilliseconds();
  // Reading the CPU time is slow enough to dominate a run that checks its limit often.
  if (wall - readAt >= 1) {
    const { user, system } = process.threadCpuUsage();
    cpuMilliseconds = (user + system) / 1000;
    readAt = wall;
  }
  return cpuMilliseconds;
}
