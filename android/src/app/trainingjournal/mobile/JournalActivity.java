package app.trainingjournal.mobile;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.widget.Toast;

import androidx.browser.customtabs.CustomTabsClient;
import androidx.browser.customtabs.CustomTabsService;
import androidx.browser.customtabs.CustomTabsServiceConnection;
import androidx.browser.customtabs.CustomTabsSession;
import androidx.browser.trusted.TrustedWebActivityIntentBuilder;

public final class JournalActivity extends Activity {
    private static final Uri JOURNAL = Uri.parse("https://training-journal-3vk.pages.dev/");
    private static final String CHROME = "com.android.chrome";
    private final Handler handler = new Handler(Looper.getMainLooper());
    private boolean bound;
    private boolean opened;
    private Uri launchUri = JOURNAL;

    private final CustomTabsServiceConnection connection = new CustomTabsServiceConnection() {
        @Override
        public void onCustomTabsServiceConnected(ComponentName name, CustomTabsClient client) {
            if (opened || isFinishing()) return;
            handler.removeCallbacksAndMessages(null);
            CustomTabsSession session = client.newSession(null);
            if (session != null) {
                try {
                    new TrustedWebActivityIntentBuilder(launchUri).build(session)
                        .launchTrustedWebActivity(JournalActivity.this);
                    opened = true;
                    return;
                } catch (ActivityNotFoundException ignored) {
                    // The browser became unavailable between connecting and launching.
                }
            }
            openBrowser();
        }

        @Override
        public void onServiceDisconnected(ComponentName name) {
            if (!opened && !isFinishing()) openBrowser();
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (savedInstanceState != null && savedInstanceState.getBoolean("opened")) {
            finish();
            return;
        }
        launchUri = journalLaunchUri();
        String browser = findTrustedBrowser();
        bound = browser != null && CustomTabsClient.bindCustomTabsService(this, browser, connection);
        if (bound) handler.postDelayed(this::openBrowser, 2000);
        else openBrowser();
    }

    @SuppressWarnings("deprecation")
    private Uri journalLaunchUri() {
        try {
            int versionCode = getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
            return JOURNAL.buildUpon()
                .appendQueryParameter("androidVersion", Integer.toString(versionCode))
                .build();
        } catch (PackageManager.NameNotFoundException ignored) {
            return JOURNAL;
        }
    }

    private String findTrustedBrowser() {
        PackageManager packages = getPackageManager();
        Intent webPage = new Intent(Intent.ACTION_VIEW, Uri.parse("https://"))
            .addCategory(Intent.CATEGORY_BROWSABLE);
        ResolveInfo defaultBrowser = packages.resolveActivity(webPage, PackageManager.MATCH_DEFAULT_ONLY);
        if (defaultBrowser != null && defaultBrowser.activityInfo != null) {
            String packageName = defaultBrowser.activityInfo.packageName;
            if (supportsTrustedActivities(packages, packageName)) return packageName;
        }
        // A browser can support Custom Tabs without supporting fullscreen TWAs.
        return supportsTrustedActivities(packages, CHROME) ? CHROME : null;
    }

    private static boolean supportsTrustedActivities(PackageManager packages, String browser) {
        Intent service = new Intent(CustomTabsService.ACTION_CUSTOM_TABS_CONNECTION)
            .addCategory(CustomTabsService.TRUSTED_WEB_ACTIVITY_CATEGORY)
            .setPackage(browser);
        return packages.resolveService(service, 0) != null;
    }

    private void openBrowser() {
        if (opened || isFinishing()) return;
        handler.removeCallbacksAndMessages(null);
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, launchUri));
            opened = true;
        } catch (ActivityNotFoundException ignored) {
            Toast.makeText(this, "Для запуска журнала установите браузер.", Toast.LENGTH_LONG).show();
            finish();
        }
    }

    @Override
    protected void onRestart() {
        super.onRestart();
        if (opened) finish();
    }

    @Override
    protected void onSaveInstanceState(Bundle state) {
        state.putBoolean("opened", opened);
        super.onSaveInstanceState(state);
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        if (bound) unbindService(connection);
        super.onDestroy();
    }
}
