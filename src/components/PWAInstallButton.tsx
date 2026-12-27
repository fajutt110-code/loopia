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
      ? `inline-flex items-center gap-2 px-5 py-3.5 rounded-xl bg-white border border-[#E8EBF0] text-[#111827] text-sm font-semibold hover:bg-[#F3F4F6] active:scale-[0.98] transition-all cursor-pointer ${className}`
      : variant === 'pill'
        ? `inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-50 text-[#2563EB] text-xs font-semibold hover:bg-blue-100 transition-colors cursor-pointer ${className}`
        : `w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-sm font-semibold text-[#2563EB] hover:bg-blue-50 transition-colors cursor-pointer ${className}`;

  return (
    <>
      <button type="button" onClick={handleClick} className={buttonClasses}>
        <Download className="w-4 h-4 shrink-0" />
        <span>{isIOS ? 'Install on iPhone' : 'Install App'}</span>
      </button>

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Install Loopia on iPhone"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white border border-[#E8EBF0] p-5 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <img
                  src="/pwa-192x192.png"
                  alt="Loopia"
                  className="w-11 h-11 rounded-xl shrink-0"
                />
                <div>
                  <h3 className="font-display text-base font-semibold text-[#111827]">
                    Install Loopia
                  </h3>
                  <p className="text-xs text-[#5B6472]">Add to Home Screen</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                aria-label="Close"
                className="p-1.5 rounded-lg text-[#64748B] hover:bg-[#F3F4F6] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <ol className="text-sm text-[#374151] space-y-2 leading-relaxed">
              <li className="flex items-center gap-2">
                <span className="font-semibold text-[#111827]">1.</span>
                <span>Tap the</span>
                <Share className="w-4 h-4 text-[#2563EB] shrink-0" />
                <span className="font-medium">Share</span>
                <span>button in Safari.</span>
              </li>
              <li>
                <span className="font-semibold text-[#111827]">2.</span> Scroll
                down and tap <span className="font-medium">Add to Home Screen</span>.
              </li>
            </ol>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full py-2.5 rounded-xl bg-[#111827] text-white text-sm font-medium hover:bg-slate-800 cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}
