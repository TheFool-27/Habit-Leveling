# Technical Assessment: Habit-Leveling

**What this repo does:** A local-first PWA for habit tracking with deep RPG mechanics.  
**Assumed Load:** Single user (local-only persistence).

---

## Must fix

1. **Unused Heavy Dependencies** (`package.json`)
   - **What this is:** `framer-motion`, `lucide-react`, and `zustand` are listed as dependencies.
   - **Problem:** These are heavy React-focused libraries. This project is vanilla JS. They bloat `node_modules` and potentially the build (if one existed).
   - **Fix:** Remove them from `package.json`. Use lightweight vanilla alternatives or native CSS/Web APIs.
   - **If we skip it:** Increased maintenance burden and confusion for future developers.

2. **LocalStorage Performance Wall** (`modules/state.js`)
   - **What this is:** The entire state (including history logs) is saved as one stringified JSON blob in `localStorage`.
   - **Problem:** `localStorage` is synchronous and limited (~5MB). As `activityLedger` grows (thousands of entries), every update will cause a noticeable UI jank as the browser blocks for I/O.
   - **Fix:** Migrate the ledger/records to `IndexedDB` (using a library like `idb-keyval` or native). Keep settings/metadata in `state.js`.
   - **If we skip it:** The app will eventually become unusable or crash when it hits the 5MB limit.

3. **Silent Failure in State Persistence** (`modules/state.js:L100-150`)
   - **What this is:** `localStorage.setItem` can throw `QuotaExceededError`.
   - **Problem:** The current `saveState` logic doesn't explicitly catch and handle this for the user.
   - **Fix:** Add a `try/catch` and show a "Storage Full" toast with instructions to clear history or export data.
   - **If we skip it:** Users will lose progress without knowing why.

---

## Should fix

4. **Zero Automated Tests** (Entire Repository)
   - **What this is:** No unit or integration tests for domain logic.
   - **Problem:** Logic for level calculations, streak protection, and raid damage is complex. A single change in `quests.js` could break the entire XP system.
   - **Fix:** Add `Vitest` and write unit tests for the domain modules (engines).
   - **If we skip it:** Regressions will be frequent and hard to catch.

5. **Massive God File: ui.js** (`modules/ui.js`)
   - **What this is:** 3,232 lines of code handling all UI concerns.
   - **Problem:** It mixes routing, form handling, SVG generation, and event listeners. It is extremely difficult to audit or refactor.
   - **Fix:** Split into sub-modules by view (e.g., `ui/quests.js`, `ui/raids.js`, `ui/analytics.js`).
   - **If we skip it:** Maintenance cost will grow exponentially.

6. **Minimal Service Worker** (`sw.js`)
   - **What this is:** A basic SW that doesn't cache assets.
   - **Problem:** It provides the PWA install button but no offline functionality. The app won't load without a network if it hasn't been cached by the browser's own heuristics.
   - **Fix:** Implement a "Cache First" or "Stale-While-Revalidate" strategy for assets.
   - **If we skip it:** The PWA promise of "offline-first" is broken.

7. **Disconnected Systems**
   - **What this is:** Class selection, Skill Tree, and Prestige are UI-only or disabled.
   - **Problem:** These are high-value gamification features that are currently non-functional.
   - **Fix:** Wire up Class Selection first, then the Skill Tree logic.
   - **If we skip it:** User engagement will drop once they reach the mid-game ceiling.

---

## Nice to have

8. **CSS Variable Duplication** (`style.css`)
   - **What this is:** Theme colors are redefined many times.
   - **Problem:** Small inconsistencies in themes (e.g., `Solo` vs `Dark`).
   - **Fix:** Consolidate into a more rigid design system tokens file.
   - **If we skip it:** Minor visual inconsistencies.

---

**Verdict:** The codebase is healthy but "brittle" due to lack of tests and a looming performance bottleneck in localStorage. Fix the storage and add tests first.

**Lean:** -3 major dependencies possible.

**Not checked:** I did not verify the actual audio output or haptic feedback on physical mobile devices.
