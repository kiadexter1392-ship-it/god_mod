import { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="cursor-pointer min-h-[38px] rounded-xl bg-[#1d2735] hover:bg-[#273549] px-3 text-xs font-bold text-[#f4f0e8] border border-[#2f3d52] flex items-center gap-1.5 whitespace-nowrap"
      >
        <span>نصب روی گوشی</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="cursor-pointer min-h-[38px] rounded-xl bg-[#1d2735] hover:bg-[#273549] px-3 text-xs font-bold text-[#f4f0e8] border border-[#2f3d52] flex items-center gap-1.5 whitespace-nowrap"
        >
          <span>نصب در آیفون</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 pointer-events-auto"
            dir="rtl"
            style={{ background: 'rgba(12, 18, 26, 0.72)' }}
            role="dialog"
            aria-modal="true"
            aria-label="راهنمای نصب در آیفون"
          >
            <div className="w-full max-w-sm rounded-2xl bg-[#131a23] border border-[#2c3849] p-6 text-right text-[#f4f0e8]">
              <h3 className="text-lg font-bold">نصب بام‌شهر روی آیفون</h3>
              <p className="mt-3 text-sm leading-7 text-[#cfd8e3]">
                ۱. دکمه <strong>اشتراک‌گذاری (Share)</strong> را در نوار پایین Safari لمس کنید.
                <br />
                ۲. گزینه <strong>Add to Home Screen</strong> را انتخاب کرده و <strong>Add</strong> را بزنید.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-5 w-full cursor-pointer min-h-[42px] rounded-xl bg-[#e0a84b] text-sm font-bold text-[#141b24]"
              >
                متوجه شدم
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
