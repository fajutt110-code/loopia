import { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'hero' | 'menu' | 'pill';
  className?: string;
}

export function PWAInstallButton({
  variant = 'menu',
  className = '',
}: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
    } else if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  if (!isInstallable && !isIOS) {
    return null;
  }

  const buttonClasses =
    variant === 'hero'
      ? `inline-flex items-center gap-2 px-5 py-3.5 rounded-xl bg-white border border-[#E2E7EF] text-[#0B1220] text-sm font-semibold hover:bg-[#F8FAFC] hover:border-[#CFD6E2] active:scale-[0.98] shadow-xs transition-all cursor-pointer ${className}`
      : variant === 'pill'
        ? `inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#EEF4FF] text-[#2563EB] text-xs font-semibold hover:bg-blue-100/80 transition-colors cursor-pointer ${className}`
        : `w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-semibold text-[#2563EB] hover:bg-[#EEF4FF] transition-colors cursor-pointer ${className}`;

  return (
    <>
      <button type="button" onClick={handleClick} className={buttonClasses}>
        <Download className="w-4 h-4 shrink-0" />
        <span>{isIOS ? 'Install on iPhone' : 'Install App'}</span>
      </button>

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1220]/55 backdrop-blur-sm p-4 fade-in-soft"
          role="dialog"
          aria-modal="true"
          aria-label="Install Loopia on iPhone"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white border border-[#E5E9F0] p-5 shadow-2xl space-y-4 sheet-enter">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src="/pwa-192x192.png"
                  alt="Loopia"
                  className="w-11 h-11 rounded-xl ring-1 ring-black/5 shrink-0"
                />
                <div>
                  <h3 className="font-display text-base font-semibold text-[#0B1220]">
                    Install Loopia
                  </h3>
                  <p className="text-xs text-[#525E70]">Add to Home Screen</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                aria-label="Close"
                className="p-1.5 rounded-lg text-[#64748B] hover:bg-[#F3F5F8] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <ol className="text-sm text-[#334155] space-y-2.5 leading-relaxed">
              <li className="flex items-center gap-2">
                <span className="font-semibold text-[#0B1220]">1.</span>
                <span>Tap the</span>
                <Share className="w-4 h-4 text-[#2563EB] shrink-0" />
                <span className="font-medium">Share</span>
                <span>button in Safari.</span>
              </li>
              <li>
                <span className="font-semibold text-[#0B1220]">2.</span> Scroll
                down and tap <span className="font-medium">Add to Home Screen</span>.
              </li>
            </ol>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="btn-ink w-full py-2.5 text-sm cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}
