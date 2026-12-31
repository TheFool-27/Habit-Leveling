# Product Roadmap: Habit-Leveling

## Phase 0: Stability & Quality (P0 - Immediate)
*Goal: Ensure the foundation is solid before building new features.*
- **[TECH]** Remove unused dependencies (`framer-motion`, `lucide-react`, `zustand`).
- **[TECH]** Implement `Vitest` for domain logic testing (State, Quests, Streaks).
- **[TECH]** Add basic Error Boundaries/Toasts for storage failures.
- **[BUG]** Audit and fix minor UI glitches in the Quest creation form.

## Phase 1: Performance & PWA (P1 - High Priority)
*Goal: Move from prototype to production-grade PWA.*
- **[ARCH]** Migrate `activityLedger` to `IndexedDB` to solve the 5MB localStorage limit.
- **[PWA]** Upgrade `sw.js` to support full offline assets caching.
- **[UI]** Refactor `ui.js` into modular view files for better maintainability.

## Phase 2: RPG Completion (P1 - High Priority)
*Goal: Finish the gamification loop.*
- **[FEAT]** **Class Selection:** Implement Stat bonuses for each class (Warrior, Mage, etc.).
- **[FEAT]** **Skill Tree:** Implement passive and active skills that affect gameplay (e.g., "Double XP", "Raid Damage Boost").
- **[FEAT]** **Achievements:** Wire up the 20+ planned achievements with unlock notifications.

## Phase 3: Advanced Mechanics (P2 - Mid Priority)
*Goal: Deepen the user experience.*
- **[FEAT]** **Prestige System:** Reset level for permanent stat multipliers.
- **[FEAT]** **Shadow Collection:** Unique rewards for defeating high-level Boss Raids.
- **[FEAT]** **Shop Overhaul:** Add real-life reward integration (custom user goals).

## Phase 4: Insights & Ecosystem (P3 - Future)
*Goal: Long-term value and connectivity.*
- **[FEAT]** **Behavioral Insights:** AI-driven suggestions based on quest completion patterns.
- **[FEAT]** **Cloud Sync (Optional):** End-to-end encrypted backup/restore for multi-device support.
- **[FEAT]** **Habit Experiments:** Short-term focused challenges (e.g., "7 Days of Meditation").

---

## Risks & Dependencies
- **Data Migration Risk:** Moving from localStorage to IndexedDB must be handled carefully to avoid data loss.
- **Complexity Bloat:** Adding too many RPG systems might overwhelm the "habit tracking" core.
- **PWA Updates:** Ensuring users get the latest version without losing state is critical.
