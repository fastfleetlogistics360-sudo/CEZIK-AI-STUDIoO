# CEZIK Android / Play Store workflow

The Android app uses Capacitor and packages the web build inside a native Android shell.

## Before opening Android Studio

1. In Supabase Authentication URL Configuration, add `https://localhost` to the additional redirect URLs. This permits password-reset links to return to the Android app.
2. Keep production API values (`VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`) available to the build environment. They are compiled into the Android web bundle.
3. Do not use the existing PayPal credit checkout as an Android production payment method. Digital credits and Premium sold in a Google Play app need Google Play Billing. The current checkout is suitable only for the website while native billing is implemented.

## Everyday development

After changing the web app, synchronize it into Android:

```bash
npm run android:sync
```

Open the native project in Android Studio:

```bash
npm run android:open
```

Run the `app` configuration on an Android device or emulator for local testing.

## Creating the Play bundle

In Android Studio:

1. Open the `android` folder.
2. Set up a release signing key in **Build > Generate Signed Bundle / APK**. Store its password and keystore safely; losing it prevents future updates under this package ID.
3. Select **Android App Bundle** and create a signed release build.
4. Upload the generated `.aab` to Play Console **Internal testing**.

The package ID is `com.cezikai.studio`, version `1.0` / version code `1`. Increase the version code for every later Play upload.

## What to test before publishing

- Sign in and password reset return path.
- Image and video uploads, local video preview, and source download.
- Hugging Face image generation with a funded provider account.
- Navigation, light/dark theme, and responsive layouts.
- Privacy policy, account/deletion flow, and Google Play Billing once native purchases are added.
