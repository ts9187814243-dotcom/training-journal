package app.trainingjournal.mobile;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

import androidx.core.content.FileProvider;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

import javax.net.ssl.HttpsURLConnection;

public final class UpdateActivity extends Activity {
    private static final String RELEASES = "https://training-journal-3vk.pages.dev/downloads/";
    private static final int INSTALL_PERMISSION = 1;
    private static final int INSTALL_PACKAGE = 2;
    private static final long MAX_APK_SIZE = 25L * 1024 * 1024;

    private TextView status;
    private ProgressBar progress;
    private Button action;
    private volatile boolean cancelled;
    private File downloadedApk;
    private boolean waitingForSystem;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (!Intent.ACTION_VIEW.equals(getIntent().getAction())
                || !Uri.parse("training-journal://update").equals(getIntent().getData())) {
            finish();
            return;
        }
        setTitle("Обновление Training");
        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER_VERTICAL);
        int padding = (int) (24 * getResources().getDisplayMetrics().density);
        content.setPadding(padding, padding, padding, padding);
        status = new TextView(this);
        status.setTextSize(18);
        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setMax(100);
        action = new Button(this);
        action.setOnClickListener(view -> {
            if (downloadedApk == null) download();
            else requestInstall();
        });
        content.addView(status);
        content.addView(progress);
        content.addView(action);
        setContentView(content);

        if (state != null && state.getString("apk") != null) {
            File saved = new File(updateDirectory(), state.getString("apk"));
            if (saved.isFile()) {
                downloadedApk = saved;
                waitingForSystem = state.getBoolean("waiting");
                showReady();
                return;
            }
        }
        download();
    }

    @Override
    protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        if (downloadedApk != null) state.putString("apk", downloadedApk.getName());
        state.putBoolean("waiting", waitingForSystem);
    }

    @Override
    protected void onDestroy() {
        cancelled = true;
        if (isFinishing() && !waitingForSystem && downloadedApk != null) downloadedApk.delete();
        super.onDestroy();
    }

    private File updateDirectory() {
        return new File(getCacheDir(), "updates");
    }

    private void setAction(String label) {
        action.setText(label);
        action.setEnabled(true);
    }

    private void download() {
        action.setText("Загрузка");
        action.setEnabled(false);
        status.setText("Проверяем версию Training…");
        progress.setIndeterminate(true);
        new Thread(this::downloadRelease, "Training update").start();
    }

    @SuppressWarnings("deprecation")
    private void downloadRelease() {
        File temp = null;
        boolean ready = false;
        try {
            PackageManager packages = getPackageManager();
            PackageInfo installed = packages.getPackageInfo(getPackageName(), PackageManager.GET_SIGNATURES);
            ByteArrayOutputStream metadata = new ByteArrayOutputStream();
            transfer("android.json", metadata, 4096, false);
            JSONObject release = new JSONObject(new String(metadata.toByteArray(), StandardCharsets.UTF_8));
            int versionCode = release.getInt("versionCode");
            String versionName = release.getString("versionName");
            if (versionCode < 1 || !versionName.matches("[0-9]+(\\.[0-9]+)+")) {
                throw new IOException("Invalid release metadata");
            }
            if (versionCode <= installed.versionCode) {
                updateUi(() -> {
                    status.setText("Установлена актуальная версия.");
                    progress.setIndeterminate(false);
                    progress.setProgress(0);
                    setAction("Проверить снова");
                });
                return;
            }
            updateUi(() -> status.setText("Загружаем Training " + versionName + "…"));
            File directory = updateDirectory();
            if (!directory.isDirectory() && !directory.mkdirs()) throw new IOException("No cache directory");
            temp = File.createTempFile("training-", ".apk", directory);
            try (FileOutputStream output = new FileOutputStream(temp)) {
                transfer("Training-Journal-" + versionName + ".apk", output, MAX_APK_SIZE, true);
            }
            PackageInfo archive = packages.getPackageArchiveInfo(temp.getPath(), PackageManager.GET_SIGNATURES);
            if (archive == null || !getPackageName().equals(archive.packageName)
                    || archive.versionCode != versionCode || !versionName.equals(archive.versionName)
                    || installed.signatures == null || installed.signatures.length == 0
                    || !Arrays.equals(installed.signatures, archive.signatures)) {
                throw new IOException("Invalid update package");
            }
            File apk = temp;
            runOnUiThread(() -> {
                if (cancelled || isFinishing()) {
                    apk.delete();
                    return;
                }
                downloadedApk = apk;
                showReady();
                requestInstall();
            });
            ready = true;
        } catch (Exception error) {
            updateUi(() -> {
                status.setText("Не удалось подготовить обновление. Проверь подключение и попробуй ещё раз.");
                progress.setIndeterminate(false);
                progress.setProgress(0);
                setAction("Повторить");
            });
        } finally {
            if (!ready && temp != null) temp.delete();
        }
    }

    private void updateUi(Runnable update) {
        runOnUiThread(() -> {
            if (!cancelled && !isFinishing()) update.run();
        });
    }

    private void transfer(String name, OutputStream output, long limit, boolean showProgress) throws IOException {
        HttpsURLConnection connection = (HttpsURLConnection) new URL(RELEASES + name).openConnection();
        connection.setConnectTimeout(10000);
        connection.setReadTimeout(15000);
        connection.setInstanceFollowRedirects(false);
        connection.setUseCaches(false);
        try {
            int response = connection.getResponseCode();
            long length = connection.getContentLength();
            if (response != 200 || length > limit) throw new IOException("Invalid download response");
            try (InputStream input = connection.getInputStream()) {
                byte[] buffer = new byte[16384];
                long total = 0;
                int previous = -1;
                int count;
                while ((count = input.read(buffer)) != -1) {
                    total += count;
                    if (total > limit || cancelled) throw new IOException("Download stopped");
                    output.write(buffer, 0, count);
                    if (showProgress && length > 0) {
                        int percent = (int) Math.min(100, total * 100 / length);
                        if (percent != previous) {
                            updateUi(() -> {
                                progress.setIndeterminate(false);
                                progress.setProgress(percent);
                            });
                            previous = percent;
                        }
                    }
                }
                if (length >= 0 && total != length) throw new IOException("Incomplete download");
            }
        } finally {
            connection.disconnect();
        }
    }

    private void showReady() {
        progress.setIndeterminate(false);
        progress.setProgress(100);
        status.setText("Обновление загружено. Подтверди установку в Android.");
        setAction("Открыть установщик");
        action.setEnabled(!waitingForSystem);
    }

    private void requestInstall() {
        if (waitingForSystem || downloadedApk == null) return;
        try {
            waitingForSystem = true;
            action.setEnabled(false);
            if (Build.VERSION.SDK_INT >= 26 && !getPackageManager().canRequestPackageInstalls()) {
                status.setText("Разреши установку из Training и вернись в приложение.");
                startActivityForResult(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.fromParts("package", getPackageName(), null)), INSTALL_PERMISSION);
                return;
            }
            Uri uri = FileProvider.getUriForFile(this, getPackageName() + ".updates", downloadedApk);
            Intent install = new Intent(Intent.ACTION_INSTALL_PACKAGE, uri)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                .putExtra(Intent.EXTRA_RETURN_RESULT, true);
            startActivityForResult(install, INSTALL_PACKAGE);
        } catch (ActivityNotFoundException | SecurityException error) {
            waitingForSystem = false;
            status.setText("Android не открыл установщик. Попробуй ещё раз или скачай APK на сайте.");
            action.setEnabled(true);
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        waitingForSystem = false;
        if (requestCode == INSTALL_PERMISSION) {
            if (Build.VERSION.SDK_INT >= 26 && getPackageManager().canRequestPackageInstalls()) {
                requestInstall();
            } else {
                status.setText("Установка ждёт разрешения Android.");
                action.setEnabled(true);
            }
        } else if (requestCode == INSTALL_PACKAGE) {
            if (resultCode == RESULT_OK) finish();
            else {
                status.setText("Обновление не установлено. Можно открыть установщик снова.");
                action.setEnabled(true);
            }
        }
    }
}
