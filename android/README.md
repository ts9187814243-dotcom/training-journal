# Training Journal for Android

The launcher opens the existing journal through a Trusted Web Activity. It uses
the installed browser and the same web origin, Supabase login, and journal code
as the website. Android 6.0 or later and an HTTPS-capable browser are required.
If the browser provides no Custom Tabs session, the launcher opens the journal
in a regular browser tab.

Install Android SDK Platform 35 and Build Tools 35.0.0. Set
`ANDROID_SDK_ROOT` to the SDK, `TRAINING_KEYSTORE` to the absolute path to the
release keystore, and supply `TRAINING_KEYSTORE_PASSWORD` securely in the
environment. The keystore uses the alias `training`. Run `./android/build.sh`
from the repository root. The output is `android/out/Training-Journal.apk`
unless `TRAINING_ANDROID_OUTPUT` is set.

Keep the release keystore outside the repository and back it up securely.
Updates must use the same application ID and signing key, and increment
`versionCode` in the manifest. The production site's
`/.well-known/assetlinks.json` must list the APK signing certificate's SHA-256
fingerprint for verified full-screen launches. If distributing through Google
Play App Signing, also list the Play app signing certificate's fingerprint.
