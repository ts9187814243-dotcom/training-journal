#!/usr/bin/env bash
set -euo pipefail

project=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
: "${ANDROID_SDK_ROOT:?Set ANDROID_SDK_ROOT to an Android SDK with platform 35 and build-tools 35.0.0}"
: "${TRAINING_KEYSTORE:?Set TRAINING_KEYSTORE to the signing keystore path}"
: "${TRAINING_KEYSTORE_PASSWORD:?Set TRAINING_KEYSTORE_PASSWORD for the signing keystore}"
export TRAINING_KEYSTORE_PASSWORD
output=${TRAINING_ANDROID_OUTPUT:-"$project/out"}
tools="$ANDROID_SDK_ROOT/build-tools/35.0.0"
platform="$ANDROID_SDK_ROOT/platforms/android-35/android.jar"
mkdir -p "$output"
output=$(cd "$output" && pwd)
build=$(mktemp -d "$output/build.XXXXXXXX")
trap 'rm -rf -- "$build"' EXIT
cd "$build"

google_maven=https://dl.google.com/dl/android/maven2
download() {
    curl --fail --silent --show-error --location --retry 2 "$1" -o "$2"
}
download "$google_maven/androidx/browser/browser/1.8.0/browser-1.8.0.aar" browser.aar
download "$google_maven/androidx/core/core/1.1.0/core-1.1.0.aar" core.aar
download "$google_maven/androidx/lifecycle/lifecycle-runtime/2.0.0/lifecycle-runtime-2.0.0.aar" lifecycle.aar
download "$google_maven/androidx/lifecycle/lifecycle-common/2.0.0/lifecycle-common-2.0.0.jar" lifecycle-common.jar
download "$google_maven/androidx/arch/core/core-common/2.0.0/core-common-2.0.0.jar" arch-common.jar
download "$google_maven/androidx/versionedparcelable/versionedparcelable/1.1.0/versionedparcelable-1.1.0.aar" parcelable.aar
download "$google_maven/androidx/collection/collection/1.1.0/collection-1.1.0.jar" collection.jar
download "$google_maven/androidx/concurrent/concurrent-futures/1.0.0/concurrent-futures-1.0.0.jar" futures.jar
download https://repo.maven.apache.org/maven2/com/google/guava/listenablefuture/1.0/listenablefuture-1.0.jar listenablefuture.jar
unzip -p browser.aar classes.jar > browser.jar
unzip -p core.aar classes.jar > core.jar
unzip -p lifecycle.aar classes.jar > lifecycle.jar
unzip -p parcelable.aar classes.jar > parcelable.jar

source_file="$project/src/app/trainingjournal/mobile/JournalActivity.java"
classpath="$platform:browser.jar:core.jar"
mkdir classes dex
if command -v javac >/dev/null; then
    javac --release 8 -classpath "$classpath" -d classes "$source_file"
else
    download https://repo.maven.apache.org/maven2/org/eclipse/jdt/ecj/3.38.0/ecj-3.38.0.jar ecj.jar
    java -jar ecj.jar -8 -proc:none -classpath "$classpath" -d classes "$source_file"
fi
# D8 expects each class file path to start at its Java package.
(cd classes && zip -qr ../launcher.jar app)
"$tools/d8" --release --min-api 23 --lib "$platform" --output dex \
    launcher.jar browser.jar core.jar collection.jar futures.jar listenablefuture.jar \
    lifecycle.jar lifecycle-common.jar arch-common.jar parcelable.jar

"$tools/aapt2" compile --dir "$project/res" -o resources.zip
"$tools/aapt2" link -I "$platform" --manifest "$project/AndroidManifest.xml" -o unsigned.apk resources.zip
(cd dex && zip -q -0 ../unsigned.apk classes*.dex)
"$tools/zipalign" -p -f 4 unsigned.apk aligned.apk
"$tools/apksigner" sign --ks "$TRAINING_KEYSTORE" --ks-key-alias training \
    --ks-pass env:TRAINING_KEYSTORE_PASSWORD --out "$output/Training-Journal.apk" aligned.apk
"$tools/apksigner" verify --print-certs "$output/Training-Journal.apk"
