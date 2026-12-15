import React, { useEffect, useState } from 'react';
import { Download, Smartphone } from 'lucide-react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export const PWAInstallButton: React.FC = () => {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  useEffect(() => {
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const userAgent = window.navigator.userAgent.toLowerCase();
    const isIOSDevice = /iphone|ipad|ipod/.test(userAgent);
    setIsIOS(isIOSDevice);

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setIsInstalled(true);
      setDeferredPrompt(null);
    }
  };

  if (isInstalled) return null;

  if (deferredPrompt) {
    return (
      <button
        type="button"
        onClick={install}
        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold tracking-wide text-white bg-[#0F766E] rounded-xl hover:bg-[#115E59] transition-colors whitespace-nowrap shrink-0 shadow-sm cursor-pointer"
        title="Install IDEA BRIDGE Mobile App"
      >
        <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
        <span>Install App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold tracking-wide text-[#0F766E] border border-[#0F766E]/35 bg-[#EEF3F8] rounded-xl hover:bg-[#DCE3EE] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Install App</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B1320]/60 backdrop-blur-xs p-4">
            <div className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl border border-[#DCE3EE] space-y-4">
              <h3 className="font-display text-lg font-semibold text-[#0F172A]">
                Install IDEA BRIDGE on iOS
              </h3>
              <p className="text-sm text-[#475569] leading-relaxed">
                1. Tap the <strong className="text-[#0F172A]">Share</strong> button in Safari toolbar.<br />
                2. Scroll down and tap <strong className="text-[#0F172A]">Add to Home Screen</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full rounded-xl bg-[#0F766E] py-2.5 text-xs font-semibold text-white hover:bg-[#115E59] cursor-pointer"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  // Fallback direct prompt button for browsers where beforeinstallprompt hasn't fired yet
  return (
    <button
      type="button"
      onClick={() => {
        alert("To install IDEA BRIDGE as a mobile app, use your browser's menu (⋮ or Share) and select 'Install App' or 'Add to Home Screen'.");
      }}
      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold tracking-wide text-[#0F766E] border border-[#0F766E]/35 bg-[#EEF3F8] rounded-xl hover:bg-[#DCE3EE] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      title="Install Mobile App"
    >
      <Download className="w-3.5 h-3.5" aria-hidden="true" />
      <span>Install App</span>
    </button>
  );
};
