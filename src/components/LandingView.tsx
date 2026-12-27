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
    <div className="min-h-screen bg-[#F7F8FA] flex flex-col">
      {/* Top Bar Contract: 1-line brand + clean links + 1 primary CTA */}
      <header className="sticky top-0 z-30 bg-white/90 backdrop-blur-md border-b border-[#E8EBF0]">
        <div className="max-w-6xl mx-auto px-5 h-16 flex items-center justify-between gap-8">
          <span className="inline-flex items-center gap-2 font-display text-xl font-bold tracking-tight text-[#111827] whitespace-nowrap shrink-0">
            <img
              src="/pwa-192x192.png"
              alt=""
              className="w-7 h-7 rounded-lg shrink-0"
            />
            Loopia
          </span>
          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#5B6472]">
            <a href="#features" className="hover:text-[#111827] transition-colors whitespace-nowrap shrink-0">
              Video Links
            </a>
            <a href="#features" className="hover:text-[#111827] transition-colors whitespace-nowrap shrink-0">
              Posters
            </a>
            <a href="#features" className="hover:text-[#111827] transition-colors whitespace-nowrap shrink-0">
              Groups &amp; Pages
            </a>
            <a href="#features" className="hover:text-[#111827] transition-colors whitespace-nowrap shrink-0">
              Chat
            </a>
          </nav>
          <button
            type="button"
            onClick={handleClick}
            disabled={signingIn}
            className="px-4 py-2 rounded-xl bg-[#2563EB] text-white text-sm font-medium hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            {signingIn ? 'Signing in...' : 'Sign In'}
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-5 py-10 lg:py-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center">
            <p className="text-xs font-medium text-[#2563EB] tracking-wide mb-3">
              Creator Social Network
            </p>
            <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-[#111827] leading-[1.1] text-balance mb-5">
              Share videos, promote channels, and build communities in one feed.
            </h1>
            <p className="text-base text-[#5B6472] leading-relaxed max-w-xl mb-8">
              Link your YouTube, TikTok, and Instagram videos without heavy uploads.
              Publish styled text posters, run public groups and pages, and chat
              directly with creators in real time.
            </p>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleClick}
                disabled={signingIn}
                className="inline-flex items-center gap-2.5 px-6 py-3.5 rounded-xl bg-[#111827] text-white text-sm font-semibold hover:bg-[#1F2937] active:scale-[0.98] transition-all cursor-pointer disabled:opacity-60"
              >
                {signingIn ? 'Connecting Google...' : 'Continue with Google'}
                <ArrowRight className="w-4 h-4" />
              </button>
              <PWAInstallButton variant="hero" />
            </div>

            {errorMessage && (
              <p className="mt-4 text-sm text-rose-600 font-medium">{errorMessage}</p>
            )}
          </div>

          <div className="lg:col-span-6">
            <div className="relative h-full min-h-[280px] sm:min-h-[380px] rounded-2xl overflow-hidden border border-[#E8EBF0] bg-slate-200">
              <img
                src={APP_IMAGES.heroStudio}
                alt="Creators reviewing short video content in a bright studio"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/15 to-transparent" />
              <div className="absolute bottom-5 left-5 right-5 text-white">
                <p className="font-display text-lg font-semibold leading-snug">
                  YouTube · TikTok · Instagram
                </p>
                <p className="text-sm text-white/85 mt-1">
                  Paste any video or profile link to share and grow your audience.
                </p>
              </div>
            </div>
          </div>
        </div>

        {/* 4-column feature strip below split */}
        <section
          id="features"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 mt-12 pt-10 border-t border-[#E8EBF0]"
        >
          <div className="space-y-2">
            <Play className="w-5 h-5 text-[#2563EB]" />
            <h2 className="font-display text-base font-semibold text-[#111827]">
              Video Link Reels
            </h2>
            <p className="text-sm text-[#5B6472] leading-relaxed">
              Play YouTube embeds inline and showcase TikTok or Instagram links in a vertical feed.
            </p>
          </div>
          <div className="space-y-2">
            <Layers className="w-5 h-5 text-[#2563EB]" />
            <h2 className="font-display text-base font-semibold text-[#111827]">
              Text Posters
            </h2>
            <p className="text-sm text-[#5B6472] leading-relaxed">
              Share announcements as gradient quote posters or paired with high-contrast cover photos.
            </p>
          </div>
          <div className="space-y-2">
            <Users className="w-5 h-5 text-[#2563EB]" />
            <h2 className="font-display text-base font-semibold text-[#111827]">
              Groups &amp; Pages
            </h2>
            <p className="text-sm text-[#5B6472] leading-relaxed">
              Create topic groups where members post together, or launch creator pages people follow.
            </p>
          </div>
          <div className="space-y-2">
            <MessageCircle className="w-5 h-5 text-[#2563EB]" />
            <h2 className="font-display text-base font-semibold text-[#111827]">
              Real-Time Chat
            </h2>
            <p className="text-sm text-[#5B6472] leading-relaxed">
              Message creators directly with instant syncing powered by live conversations.
            </p>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#E8EBF0] bg-white">
        <div className="max-w-6xl mx-auto px-5 py-5 flex items-center justify-between text-xs text-[#64748B]">
          <span>Loopia</span>
          <span>Public feed, reels, groups, pages, and direct chat.</span>
        </div>
      </footer>
    </div>
  );
}
