package app.trainingjournal.training_native

import android.content.Intent
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "training_journal/updates")
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "installedVersion" -> {
                        @Suppress("DEPRECATION")
                        val version = packageManager.getPackageInfo(packageName, 0).versionCode
                        result.success(version)
                    }
                    "installUpdate" -> {
                        startActivity(Intent(this, UpdateActivity::class.java))
                        result.success(null)
                    }
                    else -> result.notImplemented()
                }
            }
    }
}
