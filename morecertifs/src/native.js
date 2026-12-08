import { Capacitor } from '@capacitor/core';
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
