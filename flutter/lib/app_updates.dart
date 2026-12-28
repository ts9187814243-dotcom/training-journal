import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';

class AndroidRelease {
  const AndroidRelease(this.code, this.name);

  final int code;
  final String name;

  static AndroidRelease? newerThan(Object? data, int installedCode) {
    if (data is! Map<String, dynamic>) return null;
    final code = data['versionCode'];
    final name = data['versionName'];
    if (code is! int ||
        code <= installedCode ||
        name is! String ||
        !RegExp(r'^\d+\.\d+\.\d+$').hasMatch(name)) {
      return null;
    }
    return AndroidRelease(code, name);
  }
}

class AppUpdates {
  static const _platform = MethodChannel('training_journal/updates');
  static final _index = Uri.parse(
    'https://github.com/ts9187814243-dotcom/training-journal/releases/download/flutter-android/flutter-update.json',
  );

  static bool get supported => !kIsWeb && Platform.isAndroid;

  static Future<AndroidRelease?> check() async {
    if (!supported) return null;
    final installed = await _platform.invokeMethod<int>('installedVersion');
    if (installed == null) return null;

    const timeout = Duration(seconds: 8);
    final client = HttpClient()..connectionTimeout = timeout;
    try {
      final request = await client.getUrl(_index).timeout(timeout);
      request.headers.set(HttpHeaders.cacheControlHeader, 'no-cache');
      final response = await request.close().timeout(timeout);
      if (response.statusCode != HttpStatus.ok) return null;
      final body = await response
          .transform(utf8.decoder)
          .join()
          .timeout(timeout);
      return AndroidRelease.newerThan(jsonDecode(body), installed);
    } finally {
      client.close(force: true);
    }
  }

  static Future<void> install() =>
      _platform.invokeMethod<void>('installUpdate');
}
