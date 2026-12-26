# DigiCloset

A digital closet for Android: every clothing item and pair of shoes with its photo, brand and colors. It works offline and has no internet permission.

![The closet, adding an item, checking its photo, and the To fix list](docs/screens.png)

The clothes, photos and brands here are made-up samples.

## What it does

- **Closet:** a photo grid with search, categories, and brand and color filters.
- **Add:** take a photo or pick one from the gallery, answer three questions about it (whole item in view, sharp, pressed or spotless), then fill in the details.
- **To fix:** items that need pressing, a photo or a brand.
- Light and dark mode. What you add stays on the phone and is left out of cloud backup.

## Use it with your own clothes

Replace `items.json` and `photos/` in `app/src/main/assets/web`, then build. Or install it as it is and add items on the phone.

## Build and test

- Build: `./gradlew assembleRelease` (Android SDK 35, Java 17 or newer). The app needs Android 10 or newer.
- Builds are signed with your machine's debug key. For updates that install over an older version, set up your own signing key in `app/build.gradle`.
- Test the screens: `npm i --no-save playwright && node test/screens.js`

## How it is built

The screens are plain HTML, CSS and JavaScript in `app/src/main/assets/web`, with no framework. `MainActivity.java` shows them and connects the camera, gallery and Back button. Items added on the phone are kept in IndexedDB (`store.js`).

Fonts: Karla and Rokkitt, SIL Open Font License.
