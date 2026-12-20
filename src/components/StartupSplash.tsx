import React, { useEffect, useState } from 'react';

const SPLASH_GIF_SRC = '/assets/aistudio/IdeaBridge_Logo_Formation_Animation__1__2230d358.gif';
const SPLASH_DURATION_MS = 2160;
const FADE_DURATION_MS = 350;

export const StartupSplash: React.FC = () => {
  const [visible, setVisible] = useState(true);
  const [fading, setFading] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const img = new Image();
    img.onload = () => {
      if (!cancelled) setReady(true);
    };
    img.onerror = () => {
      if (!cancelled) setReady(true);
    };
    img.src = SPLASH_GIF_SRC;
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    const fadeTimer = window.setTimeout(() => setFading(true), SPLASH_DURATION_MS);
    const hideTimer = window.setTimeout(() => setVisible(false), SPLASH_DURATION_MS + FADE_DURATION_MS);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(hideTimer);
    };
  }, [ready]);

  if (!visible) return null;

  return (
    <div
      aria-label="IdeaBridge startup animation"
      className="fixed inset-0 z-[120] flex items-center justify-center bg-white"
      style={{
        opacity: fading ? 0 : 1,
        transition: `opacity ${FADE_DURATION_MS}ms ease`,
        pointerEvents: fading ? 'none' : 'auto',
      }}
    >
      {ready && (
        <img
          src={SPLASH_GIF_SRC}
          alt="IDEA BRIDGE startup animation"
          className="w-[72vw] max-w-[420px] sm:max-w-[520px] md:max-w-[620px] h-auto object-contain"
          draggable={false}
        />
      )}
    </div>
  );
};
