/**
 * 后台心跳器：优先使用内联 Blob Web Worker 降低浏览器后台标签页节流影响，
 * 不支持 Worker 时自动回退到 setInterval。
 */
export interface HeartbeatHandle {
  stop: () => void;
}

export function startHeartbeat(onTick: () => void, intervalMs: number = 1000): HeartbeatHandle {
  let stopped = false;
  let worker: Worker | null = null;
  let workerUrl: string | null = null;
  let fallbackTimer: number | null = null;

  try {
    if (typeof Worker !== 'undefined' && typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
      const code = `
        let timer = null;
        self.onmessage = function(e) {
          if (e.data && e.data.cmd === 'start') {
            if (timer !== null) clearInterval(timer);
            const ms = Number(e.data.intervalMs) || 1000;
            timer = setInterval(function() { self.postMessage('tick'); }, ms);
          } else if (e.data && e.data.cmd === 'stop') {
            if (timer !== null) { clearInterval(timer); timer = null; }
          }
        };
      `;
      const blob = new Blob([code], { type: 'application/javascript' });
      workerUrl = URL.createObjectURL(blob);
      worker = new Worker(workerUrl);
      worker.onmessage = () => {
        if (!stopped) onTick();
      };
      worker.onerror = () => {
        if (stopped || fallbackTimer !== null) return;
        fallbackTimer = window.setInterval(() => {
          if (!stopped) onTick();
        }, intervalMs);
      };
      worker.postMessage({ cmd: 'start', intervalMs });
    } else {
      throw new Error('Worker unavailable');
    }
  } catch {
    fallbackTimer = window.setInterval(() => {
      if (!stopped) onTick();
    }, intervalMs);
  }

  return {
    stop() {
      stopped = true;
      if (worker) {
        try {
          worker.postMessage({ cmd: 'stop' });
          worker.terminate();
        } catch {
          // 忽略销毁错误
        }
        worker = null;
      }
      if (workerUrl) {
        try {
          URL.revokeObjectURL(workerUrl);
        } catch {
          // 忽略回收错误
        }
        workerUrl = null;
      }
      if (fallbackTimer !== null) {
        window.clearInterval(fallbackTimer);
        fallbackTimer = null;
      }
    },
  };
}
