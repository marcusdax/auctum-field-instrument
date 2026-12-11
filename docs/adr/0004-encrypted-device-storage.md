# 0004. Envelope encryption with a Keystore-held key, not an encrypted SQLite database

Status: accepted (supersedes the "encrypted SQLite plugin" line in ADR 0001)

## Context
Plot walks and sealed plots must not be readable if a phone is lost, copied or backed up. The plan named an encrypted SQLite plugin.

## Decision
Encrypt each saved value with AES-256-GCM in WebCrypto, keep the ciphertext in ordinary app storage, and keep only the 256-bit key in the Android Keystore through `@aparajita/capacitor-secure-storage` (Capacitor 6). In the browser, use a non-extractable key in IndexedDB.

## Why
- The data is small (plots, not photos), so a database adds a native engine and a WebAssembly fallback for no gain.
- The same encryption code runs on Android, in the browser and in node tests (`src/auctum/vault.test.ts`).
- The secret that matters, the key, is still hardware-backed on Android.

## Revisit when
Photos and audio arrive (Intake QC, Origin Audit). Large binaries belong in the filesystem or IndexedDB, encrypted with the same key; if queries over many records are needed, reconsider SQLite with SQLCipher.
