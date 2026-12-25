import type { SleepGapEvent } from '../core/engine';

export interface ToastItem {
  id: number;
  title: string;
  detail?: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface FeedbackLayerProps {
  toasts: ToastItem[];
  onDismissToast: (id: number) => void;
}

export function ToastRegion({ toasts, onDismissToast }: FeedbackLayerProps) {
  if (toasts.length === 0) return null;
  return (
    <div className="pm-toast-region" role="status" aria-live="polite" aria-atomic="false">
      {toasts.map((toast) => (
        <div key={toast.id} className="pm-toast">
          <div>
            <strong>{toast.title}</strong>
            {toast.detail ? <span style={{ opacity: 0.86 }}> · {toast.detail}</span> : null}
          </div>
          {toast.actionLabel && toast.onAction ? (
            <button
              type="button"
              className="pm-toast-action"
              onClick={() => {
                toast.onAction?.();
                onDismissToast(toast.id);
              }}
            >
              {toast.actionLabel}
            </button>
          ) : null}
        </div>
      ))}
    </div>
  );
}

interface RecoveryBannerProps {
  sleepGap: SleepGapEvent | null;
  onApplyCatchUp: () => void;
  onDismiss: () => void;
}

export function RecoveryBanner({ sleepGap, onApplyCatchUp, onDismiss }: RecoveryBannerProps) {
  if (!sleepGap) return null;
  const mins = Math.max(1, Math.round(sleepGap.gapMs / 60000));
  return (
    <div className="pm-recovery-banner" role="status" aria-live="polite">
      <span>
        检测到系统休眠或页面关闭约 <strong>{mins}</strong> 分钟，节拍已自动延续；中断期间的{' '}
        <strong>{sleepGap.skippedRounds}</strong> 轮未自动计入。
      </span>
      <div className="pm-recovery-actions">
        <button type="button" className="pm-recovery-btn" onClick={onApplyCatchUp}>
          补记 {sleepGap.skippedRounds} 轮
        </button>
        <button
          type="button"
          className="pm-recovery-btn pm-recovery-dismiss"
          onClick={onDismiss}
        >
          忽略
        </button>
      </div>
    </div>
  );
}
