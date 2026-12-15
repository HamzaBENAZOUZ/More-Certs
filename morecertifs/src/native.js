import { Capacitor, registerPlugin } from '@capacitor/core';
import { Browser } from '@capacitor/browser';
import { App } from '@capacitor/app';

export const isNative = () => Capacitor.isNativePlatform();

// PDFs and videos open in an in-app browser tab on Android, a new tab on the web.
export async function openExternal(url) {
  if (isNative()) await Browser.open({ url, toolbarColor: '#0f172a' });
  else window.open(url, '_blank', 'noopener');
}

export function setupNative() {
  if (!isNative()) return;
  document.documentElement.classList.add('native');
  App.addListener('backButton', ({ canGoBack }) => {
    if (location.hash && location.hash !== '#/') history.back();
    else if (!canGoBack) App.exitApp();
  });
}

// ---------- LibreTube (https://github.com/HamzaBENAZOUZ/LibreTube) ----------

const LibreTubeNative = registerPlugin('LibreTube');
export const LIBRETUBE_FORK = 'https://github.com/HamzaBENAZOUZ/LibreTube';
export const LIBRETUBE_RELEASES = 'https://github.com/libre-tube/LibreTube/releases/latest';
const isAndroidWeb = () => !isNative() && /Android/i.test(navigator.userAgent);

/** 'app' (native, LibreTube installed), 'missing' (native, not installed), 'android-web', 'desktop' */
export async function libreTubeMode() {
  if (isNative()) {
    try { return (await LibreTubeNative.isInstalled()).installed ? 'app' : 'missing'; } catch { return 'missing'; }
  }
  return isAndroidWeb() ? 'android-web' : 'desktop';
}

// Chrome on Android: open the URL in LibreTube, fall back to YouTube if it is not installed.
const intentUrl = (url) => {
  const u = new URL(url);
  return `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=https;package=com.github.libretube;`
    + `S.browser_fallback_url=${encodeURIComponent(url)};end`;
};

export async function libreTubePlay(url) {
  if (isNative()) return LibreTubeNative.play({ url });
  if (isAndroidWeb()) { location.href = intentUrl(url); return; }
  window.open(url, '_blank', 'noopener');
}
export const libreTubeDownload = (url) => LibreTubeNative.download({ url });
export const libreTubeSettings = () => LibreTubeNative.openSettings();
export const captionStyleSettings = () => LibreTubeNative.openCaptionStyle();
