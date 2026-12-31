# Feature Inventory: Habit-Leveling

This document classifies every existing feature by its implementation status.

## 1. Core Systems
| Feature | Status | Notes |
| :--- | :--- | :--- |
| State Management | **Working** | Robust `updateState` / subscriber pattern. |
| Persistence | **Working** | LocalStorage with versioning/migration support. |
| PWA Support | **Partial** | Manifest exists; SW is minimal (no caching strategy). |
| Routing | **Working** | Simple hash-based / page-visibility routing. |

## 2. Quest Engine
| Feature | Status | Notes |
| :--- | :--- | :--- |
| Quest CRUD | **Working** | Full support for creating/editing/deleting. |
| Scheduling | **Working** | Daily, Weekdays, Selected Days, Interval, Weekly, Monthly. |
| Quest Types | **Working** | Checkbox, Counter, Timer, Avoidance. |
| Rewards | **Working** | XP, Level, Stat gains, Gold, Crystals. |
| Undo System | **Working** | Reverses rewards and logs. |

## 3. RPG & Progression
| Feature | Status | Notes |
| :--- | :--- | :--- |
| Stats (STR/INT/...) | **Working** | Calculated from quest completions. |
| Levels & Ranks | **Working** | E-Rank to S-Rank progression. |
| Class Selection | **Disabled** | UI exists but selection logic is not wired. |
| Skill Tree | **Placeholder** | UI exists; no actual skill logic or effects. |
| Prestige System | **Disabled** | Framework exists but logic is inactive. |
| Achievements | **Partial** | Tracking exists; unlock rules/UI are disconnected. |

## 4. Special Engines
| Feature | Status | Notes |
| :--- | :--- | :--- |
| Boss Raids | **Working** | Multi-phase raids, task-linked damage. |
| Focus Timer | **Working** | Persistent Pomodoro timer; survives refresh. |
| Streak System | **Working** | Daily evaluation, protections (Freeze/Shield). |
| Recovery Quests | **Working** | 3-step recovery for broken streaks. |
| Shop & Currency | **Working** | Consumables, custom rewards, weekly rotation. |
| Journal | **Working** | Mood/Energy/Sleep tracking with prompts. |

## 5. Analytics & Visuals
| Feature | Status | Notes |
| :--- | :--- | :--- |
| Consistency Heatmap | **Working** | Github-style contribution graph. |
| Stat Gain Charts | **Working** | SVG-based trend lines. |
| CSV Export | **Working** | Basic export of state data. |
| Audio/SFX | **Working** | Web Audio API noise synthesis and samples. |
| Visual Effects | **Working** | Canvas particles and floating numbers. |
| Multi-theme | **Working** | 5 distinct themes (System, Dark, Light, Solo, High Contrast). |
