# expo-audio: on iOS, `remove()` and `release()` do not free a player; it stays alive (with two threads) until a JavaScript garbage collection

Minimal reproduction (no other code). The app creates 11 players with `createAudioPlayer()`. Each time it leaves the
foreground it pauses every player, calls `remove()` and then `release()`, and drops its references; each time it
returns it creates 11 new players. The screen shows how many were created and how many were disposed of.

## Versions

- expo 57.0.27, expo-audio 57.0.5, expo-modules-core 57.0.21, react-native 0.86.3, react 19.2.3
- Xcode 27.0, iOS 27.0 simulator (iPhone 17 Pro Max); Release configuration
- `plugins/withSceneLifecycle.js` only adopts the UIScene lifecycle that iOS 27 requires (Apple TN3187); without it
  the app stops at launch in `_UIApplicationEvaluateRuntimeIssueForNoSceneLifecycleAdoption`.

## Steps

```sh
npm install
npx expo prebuild --platform ios
npx expo run:ios --configuration Release     # or build the Release scheme in Xcode
```

Then switch to another app and back 5 or 15 times, and count the native objects of the app's process on the Mac:

```sh
PID=$(xcrun simctl spawn booted launchctl list | grep dev.repro.audiorelease | awk '{print $1}')
heap $PID | grep -E " AudioPlayer +Swift| AVPlayerInternal +ObjC"
ps -M -p $PID | tail -n +2 | wc -l      # threads
```

## Expected

After `release()`, the native player is freed at once: 11 `AudioPlayer` / `AVPlayer` objects alive at any time; the
thread count stays flat.

## Actual (measured)

| Returns to the foreground | Created | Disposed with `remove()` + `release()` | `AudioPlayer` alive | `AVPlayer` alive | Threads |
|---|---|---|---|---|---|
| 0 | 11 | 0 | 11 | 11 | 31 |
| 1 | 22 | 11 | 22 | 22 | 51 |
| 5 | 66 | 55 | 66 | 66 | 139–140 |
| 15 | 176 | 165 | 176 | 176 | 358 |
| 15, then 60 s idle | 176 | 165 | 176 | 176 | 359 |

**Longer run (correction, 2026-11-28):** the players are not leaked for ever. They stay alive until a JavaScript
garbage collection collects their JS objects, which here took between 30 and 45 cycles (`evidence/counts-45-cycles.tsv`):

| Returns to the foreground | `AudioPlayer` alive | `AVPlayer` alive | Threads | Footprint |
|---|---|---|---|---|
| 0 | 11 | 11 | 30 | 32 MB |
| 5 | 66 | 66 | 139 | 50 MB |
| 15 | 176 | 176 | 359 | 90 MB |
| 30 | 341 | 341 | 690 | 149 MB |
| 45 | 77 | 77 | 160 | 77 MB |
| 45, then 60 s idle | 77 | 77 | 161 | 77 MB |

So `release()` (documented as detaching the native object "to let the native object deallocate before the JS object
gets deallocated by the JS garbage collector") and `remove()` do not free the player; only the garbage collector does,
late, and meanwhile each player keeps its `AVPlayer` and two threads (690 threads at 30 cycles here).

Each leaked `AVPlayer` keeps two media threads alive (`faq_enqueueSourceDataThread`, `audioMentorThread`, from
`sample`: 22 and 23 such threads with 22 players alive). `release()` returns normally: the disposal counter is updated
only after the loop has called it on every player. `leaks --traceTree=<AudioPlayer address>` on a disposed
player shows it held as `AudioPlayer` ← `SharedObjectNativeState` ← `std::__shared_ptr_emplace<expo::SharedObject::NativeState>`
← a block in the JavaScript runtime's heap, with and without the `release()` call.

## Notes

- On iOS, `remove()` only removes the player from expo-audio's registry (`AudioModule.swift`, `Function("remove")`),
  while its type documentation says "Remove the player from memory to free up resources."
- Reusing a fixed set of players avoids the growth; disposing of them does not.

## Files

- `App.tsx`: the whole reproduction.
- `assets/beep.wav`: a generated 0.2 s tone.
- `evidence/`: the counts measured above (`heap`/`ps`), the `leaks --traceTree` output for a disposed player, and the
  screen after 5 cycles (created 66, disposed 55, while `heap` reported 66 `AudioPlayer` objects alive).
