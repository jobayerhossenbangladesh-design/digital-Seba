import { useEffect, useRef, useState } from 'react';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform?: string }>;
}

export type BrowserInstallHint = 'ios' | 'inapp' | 'browser';

export function detectInstalledAppMode(): boolean {
  if (typeof window === 'undefined') return false;
  const isStandaloneMedia =
    Boolean(window.matchMedia) &&
    (window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches ||
      window.matchMedia('(display-mode: minimal-ui)').matches);
  const isIosStandalone =
    (window.navigator as Navigator & { standalone?: boolean }).standalone ===
    true;
  const isAndroidReferrer =
    typeof document !== 'undefined' &&
    document.referrer.includes('android-app://');

  return isStandaloneMedia || isIosStandalone || isAndroidReferrer;
}

export function detectBrowserHint(): BrowserInstallHint {
  if (typeof window === 'undefined') return 'browser';
  const ua = window.navigator.userAgent || '';
  const lower = ua.toLowerCase();

  if (
    /fban|fbav|fb_iab|instagram|whatsapp|messenger|line\/|micromessenger|\bwv\)/i.test(
      ua
    )
  ) {
    return 'inapp';
  }

  if (
    /iphone|ipad|ipod/.test(lower) ||
    (window.navigator.platform === 'MacIntel' &&
      window.navigator.maxTouchPoints > 1)
  ) {
    return 'ios';
  }

  return 'browser';
}

// Module-level capture so early beforeinstallprompt events fired before React mounts are never lost
let globalDeferredPrompt: BeforeInstallPromptEvent | null = null;
let globalIsInstalled: boolean =
  typeof window !== 'undefined' ? detectInstalledAppMode() : false;
let globalJustInstalled = false;
const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach((cb) => cb());
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    globalDeferredPrompt = e as BeforeInstallPromptEvent;
    notifyListeners();
  });

  window.addEventListener('appinstalled', () => {
    globalIsInstalled = true;
    globalJustInstalled = true;
    globalDeferredPrompt = null;
    notifyListeners();
  });
}

export function useAppInstall() {
  const [isInstalledMode, setIsInstalledMode] = useState<boolean>(
    () => globalIsInstalled || detectInstalledAppMode()
  );
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(() => globalDeferredPrompt);
  const [isInstalling, setIsInstalling] = useState(false);
  const [installSuccess, setInstallSuccess] = useState<boolean>(
    () => globalJustInstalled
  );
  const [installUnsupported, setInstallUnsupported] = useState(false);
  const [browserHint] = useState<BrowserInstallHint>(() =>
    detectBrowserHint()
  );
  const noticeTimerRef = useRef<number | null>(null);
  const successTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const syncState = () => {
      const installedNow = globalIsInstalled || detectInstalledAppMode();
      setIsInstalledMode(installedNow);
      setDeferredPrompt(globalDeferredPrompt);

      if (globalJustInstalled) {
        setInstallSuccess(true);
        setInstallUnsupported(false);
        if (successTimerRef.current !== null) {
          window.clearTimeout(successTimerRef.current);
        }
        successTimerRef.current = window.setTimeout(() => {
          globalJustInstalled = false;
          setInstallSuccess(false);
        }, 8000);
      }

      if (globalDeferredPrompt) {
        setInstallUnsupported(false);
      }
    };

    listeners.add(syncState);
    syncState();

    const mediaQuery =
      window.matchMedia && window.matchMedia('(display-mode: standalone)');
    const handleMediaChange = (e: MediaQueryListEvent) => {
      if (e.matches) {
        globalIsInstalled = true;
        globalDeferredPrompt = null;
        syncState();
      }
    };

    if (mediaQuery && mediaQuery.addEventListener) {
      mediaQuery.addEventListener('change', handleMediaChange);
    }

    return () => {
      listeners.delete(syncState);
      if (mediaQuery && mediaQuery.removeEventListener) {
        mediaQuery.removeEventListener('change', handleMediaChange);
      }
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
      if (successTimerRef.current !== null) {
        window.clearTimeout(successTimerRef.current);
      }
    };
  }, []);

  const showUnsupportedGuidance = () => {
    setInstallUnsupported(true);
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setInstallUnsupported(false);
    }, 8000);
  };

  const dismissInstallNotices = () => {
    setInstallUnsupported(false);
    globalJustInstalled = false;
    setInstallSuccess(false);
  };

  const installApp = async (): Promise<boolean> => {
    if (isInstalledMode) return false;
    const promptEvent = globalDeferredPrompt || deferredPrompt;

    if (!promptEvent) {
      showUnsupportedGuidance();
      return false;
    }

    setInstallUnsupported(false);
    globalDeferredPrompt = null;
    setDeferredPrompt(null);
    try {
      setIsInstalling(true);
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice.outcome === 'accepted') {
        globalIsInstalled = true;
        globalJustInstalled = true;
        setIsInstalledMode(true);
        setInstallSuccess(true);
      }
      notifyListeners();
      return choice.outcome === 'accepted';
    } catch {
      notifyListeners();
      showUnsupportedGuidance();
      return false;
    } finally {
      setIsInstalling(false);
    }
  };

  return {
    isInstalledMode,
    hasNativePrompt: Boolean(deferredPrompt),
    isInstalling,
    installSuccess,
    installUnsupported,
    browserHint,
    installApp,
    dismissInstallNotices,
  };
}
