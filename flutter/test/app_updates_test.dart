import 'package:flutter_test/flutter_test.dart';
import 'package:training_native/app_updates.dart';

void main() {
  test('only a valid release newer than the installed build is offered', () {
    const release = {'versionCode': 42, 'versionName': '1.0.42'};
    expect(AndroidRelease.newerThan(release, 41)?.name, '1.0.42');
    expect(AndroidRelease.newerThan(release, 42), isNull);
    expect(AndroidRelease.newerThan(release, 43), isNull);
    expect(
      AndroidRelease.newerThan({
        'versionCode': '42',
        'versionName': '1.0.42',
      }, 41),
      isNull,
    );
    expect(
      AndroidRelease.newerThan({
        'versionCode': 42,
        'versionName': 'invalid',
      }, 41),
      isNull,
    );
  });
}
