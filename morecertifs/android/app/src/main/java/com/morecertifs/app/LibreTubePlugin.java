package com.morecertifs.app;

import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Bridge to LibreTube (https://github.com/HamzaBENAZOUZ/LibreTube).
 * Uses only the activities LibreTube already exports:
 *  - RouterActivity  : ACTION_VIEW on a YouTube URL -> plays the video
 *  - DownloadActivity: ACTION_SEND text/plain       -> download dialog (quality, audio, subtitles)
 *  - SettingsActivity: settings, where Player -> default subtitle language turns captions on
 * Caption colours: LibreTube uses Android's system caption style
 * (Accessibility -> Caption preferences), opened by openCaptionStyle().
 */
@CapacitorPlugin(name = "LibreTube")
public class LibreTubePlugin extends Plugin {

    // Release build first, then the debug build of a self-compiled fork.
    private static final String[] PACKAGES = { "com.github.libretube", "com.github.libretube.debug" };
    private static final String ACTIVITIES = "com.github.libretube.ui.activities.";

    private String installedPackage() {
        PackageManager pm = getContext().getPackageManager();
        for (String p : PACKAGES) {
            try {
                pm.getPackageInfo(p, 0);
                return p;
            } catch (PackageManager.NameNotFoundException ignored) {
                // try next
            }
        }
        return null;
    }

    @PluginMethod
    public void isInstalled(PluginCall call) {
        String p = installedPackage();
        JSObject ret = new JSObject();
        ret.put("installed", p != null);
        ret.put("package", p);
        call.resolve(ret);
    }

    @PluginMethod
    public void play(PluginCall call) {
        String url = call.getString("url");
        if (url == null) { call.reject("url manquante"); return; }
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
        launch(call, i, null);
    }

    @PluginMethod
    public void download(PluginCall call) {
        String url = call.getString("url");
        if (url == null) { call.reject("url manquante"); return; }
        Intent i = new Intent(Intent.ACTION_SEND);
        i.setType("text/plain");
        i.putExtra(Intent.EXTRA_TEXT, url);
        launch(call, i, "DownloadActivity");
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        launch(call, new Intent(Intent.ACTION_MAIN), "SettingsActivity");
    }

    /** Android caption preferences: text and background colour used by LibreTube's subtitles. */
    @PluginMethod
    public void openCaptionStyle(PluginCall call) {
        Intent i = new Intent(Settings.ACTION_CAPTIONING_SETTINGS);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getActivity().startActivity(i);
            call.resolve();
        } catch (ActivityNotFoundException e) {
            call.reject("Réglages des sous-titres introuvables sur ce téléphone", "LAUNCH_FAILED");
        }
    }

    private void launch(PluginCall call, Intent intent, String activity) {
        String p = installedPackage();
        if (p == null) { call.reject("LibreTube n'est pas installé", "NOT_INSTALLED"); return; }
        if (activity != null) intent.setComponent(new ComponentName(p, ACTIVITIES + activity));
        else intent.setPackage(p);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getActivity().startActivity(intent);
            call.resolve();
        } catch (ActivityNotFoundException | SecurityException e) {
            call.reject("Impossible d'ouvrir LibreTube : " + e.getMessage(), "LAUNCH_FAILED");
        }
    }
}
