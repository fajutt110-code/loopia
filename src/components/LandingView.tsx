import { useState } from 'react';
import { ArrowRight, Play, Layers, Users, MessageCircle } from 'lucide-react';
import { APP_IMAGES } from '../utils/assets';
import { PWAInstallButton } from './PWAInstallButton';

interface LandingViewProps {
  onSignIn: () => Promise<void>;
  errorMessage?: string;
}

export function LandingView({ onSignIn, errorMessage }: LandingViewProps) {
  const [signingIn, setSigningIn] = useState(false);

  const handleClick = async () => {
    setSigningIn(true);
    try {
      await onSignIn();
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F3F5F8] flex flex-col">
      {/* Top Bar Contract: 1-line brand + clean links + 1 primary CTA */}
      <header className="sticky top-0 z-30 bg-white/85 backdrop-blur-xl border-b border-[#E5E9F0]/90">
        <div className="max-w-6xl mx-auto px-5 h-16 flex items-center justify-between gap-8">
          <span className="inline-flex items-center gap-2.5 font-display text-[19px] font-bold tracking-[-0.025em] text-[#0B1220] whitespace-nowrap shrink-0">
            <img
              src="/pwa-192x192.png"
              alt=""
              className="w-8 h-8 rounded-[10px] shadow-xs ring-1 ring-black/5 shrink-0"
            />
            Loopia
          </span>
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-[#525E70]">
            <a href="#features" className="hover:text-[#0B1220] transition-colors whitespace-nowrap shrink-0">
              Video Links
            </a>
            <a href="#features" className="hover:text-[#0B1220] transition-colors whitespace-nowrap shrink-0">
              Posters
            </a>
            <a href="#features" className="hover:text-[#0B1220] transition-colors whitespace-nowrap shrink-0">
              Groups &amp; Pages
            </a>
            <a href="#features" className="hover:text-[#0B1220] transition-colors whitespace-nowrap shrink-0">
              Chat
            </a>
          </nav>
          <button
            type="button"
            onClick={handleClick}
            disabled={signingIn}
            className="btn-primary px-4 py-2 text-sm whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            {signingIn ? 'Signing in...' : 'Sign In'}
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-5 py-12 lg:py-20">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-center">
          <div className="lg:col-span-6 flex flex-col justify-center">
            <p className="text-xs font-semibold text-[#2563EB] tracking-[0.06em] uppercase mb-3.5">
              Creator Social Network
            </p>
            <h1 className="font-display text-4xl sm:text-[52px] font-bold tracking-[-0.035em] text-[#0B1220] leading-[1.06] text-balance mb-5">
              Share videos, promote channels, and build communities in one feed.
            </h1>
            <p className="text-[15px] sm:text-base text-[#525E70] leading-relaxed max-w-xl mb-8">
              Link your YouTube, TikTok, and Instagram videos without heavy uploads.
              Publish styled text posters, run public groups and pages, and chat
              directly with creators in real time.
            </p>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleClick}
                disabled={signingIn}
                className="btn-ink inline-flex items-center gap-2.5 px-6 py-3.5 text-sm cursor-pointer disabled:opacity-60"
              >
                {signingIn ? 'Connecting Google...' : 'Continue with Google'}
                <ArrowRight className="w-4 h-4" />
              </button>
              <PWAInstallButton variant="hero" />
            </div>

            <p className="mt-5 text-xs text-[#64748B] tracking-wide">
              Free to join · Inline video playback · Instant Google sign-in
            </p>

            {errorMessage && (
              <p className="mt-4 text-sm text-rose-600 font-medium">{errorMessage}</p>
            )}
          </div>

          <div className="lg:col-span-6">
            <div className="relative h-full min-h-[300px] sm:min-h-[420px] rounded-3xl overflow-hidden bg-[#0B1220] shadow-[0_24px_60px_-24px_rgba(11,18,32,0.38)] ring-1 ring-black/8">
              <img
                src={APP_IMAGES.heroStudio}
                alt="Creators reviewing short video content in a bright studio"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#070B14]/85 via-[#070B14]/20 to-transparent" />
              <div className="absolute bottom-6 left-6 right-6 text-white">
                <p className="font-display text-xl font-semibold tracking-[-0.015em] leading-snug">
                  YouTube · TikTok · Instagram
                </p>
                <p className="text-sm text-white/80 mt-1.5 max-w-md leading-relaxed">
                  Paste any video or profile link to showcase your work and grow your audience.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* 4-column feature strip below split */}
        <section
          id="features"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 mt-16 pt-12 border-t border-[#E2E7EF]"
        >
          <div className="surface-card p-5 space-y-3">
            <div className="w-9 h-9 rounded-xl bg-[#EEF4FF] text-[#2563EB] flex items-center justify-center">
              <Play className="w-4 h-4" />
            </div>
            <h2 className="font-display text-[15px] font-semibold text-[#0B1220] tracking-[-0.01em]">
              Video Link Reels
            </h2>
            <p className="text-sm text-[#525E70] leading-relaxed">
              Play YouTube, TikTok, and Instagram links inline inside a vertical swipeable Reels stage.
            </p>
          </div>
          <div className="surface-card p-5 space-y-3">
            <div className="w-9 h-9 rounded-xl bg-[#EEF4FF] text-[#2563EB] flex items-center justify-center">
              <Layers className="w-4 h-4" />
            </div>
            <h2 className="font-display text-[15px] font-semibold text-[#0B1220] tracking-[-0.01em]">
              Text Posters
            </h2>
            <p className="text-sm text-[#525E70] leading-relaxed">
              Share announcements as crisp quote posters or paired with high-contrast cover photos.
            </p>
          </div>
          <div className="surface-card p-5 space-y-3">
            <div className="w-9 h-9 rounded-xl bg-[#EEF4FF] text-[#2563EB] flex items-center justify-center">
              <Users className="w-4 h-4" />
            </div>
            <h2 className="font-display text-[15px] font-semibold text-[#0B1220] tracking-[-0.01em]">
              Groups &amp; Pages
            </h2>
            <p className="text-sm text-[#525E70] leading-relaxed">
              Create topic groups where members post together, or launch creator pages people follow.
            </p>
          </div>
          <div className="surface-card p-5 space-y-3">
            <div className="w-9 h-9 rounded-xl bg-[#EEF4FF] text-[#2563EB] flex items-center justify-center">
              <MessageCircle className="w-4 h-4" />
            </div>
            <h2 className="font-display text-[15px] font-semibold text-[#0B1220] tracking-[-0.01em]">
              Real-Time Chat
            </h2>
            <p className="text-sm text-[#525E70] leading-relaxed">
              Add friends and message creators directly with instant syncing powered by live conversations.
            </p>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#E5E9F0] bg-white">
        <div className="max-w-6xl mx-auto px-5 py-5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B]">
          <span className="font-display font-semibold text-[#0B1220]">Loopia</span>
          <span>Public feed, reels, groups, pages, friends, and direct chat.</span>
        </div>
      </footer>
    </div>
  );
}
