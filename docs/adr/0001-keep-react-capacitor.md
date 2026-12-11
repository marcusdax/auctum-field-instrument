# 0001. Keep React + Capacitor instead of rewriting in native Kotlin

Status: accepted (v0.1)

## Context
The Android engineering brief defaults to Kotlin, Jetpack Compose, Room and SQLCipher, unless a cross-platform choice is "rigorously justified". Fieldwright already ships as a React + Vite PWA wrapped by Capacitor 6 for Android, with a tested evidence chain, offline edge models and a GitHub Actions APK build.

## Decision
Keep React + Capacitor for v1.

## Why
- The evidence chain, Firestore rules and edge-model loading are the hard parts, and they already work and are shared by web and Android.
- Importers and auditors use laptops; farmers and collectors use low-cost Android phones. One codebase serves both.
- The weak point of a web stack, unencrypted local storage, is fixed by an encrypted SQLite plugin on Android (PLAN slice 3).

## Revisit when
Camera or GPS needs exceed what Capacitor plugins give (for example ARCore plot measurement, or background GPS walks longer than the OS allows a web view). The native client in `marcusdax/fieldwright` is the path then.
