import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock localStorage
const localStorageMock = {
    store: {},
    getItem(key) {
        return this.store[key] || null;
    },
    setItem(key, value) {
        this.store[key] = value;
    },
    removeItem(key) {
        delete this.store[key];
    },
    clear() {
        this.store = {};
    }
};
globalThis.localStorage = localStorageMock;

// Mock crypto.randomUUID
Object.defineProperty(globalThis, 'crypto', {
    value: {
        randomUUID: () => 'test-uuid-' + Math.random().toString(36).slice(2)
    },
    writable: true,
    configurable: true
});

import { createDefaultState, validateState, migrateState, SCHEMA_VERSION } from '../modules/state.js';

describe('state.js', () => {
    beforeEach(() => {
        localStorageMock.clear();
    });

    describe('createDefaultState', () => {
        it('creates valid default state with all required fields', () => {
            const state = createDefaultState();

            expect(state.schemaVersion).toBe(SCHEMA_VERSION);
            expect(state.meta).toBeDefined();
            expect(state.profile).toBeDefined();
            expect(state.quests).toEqual([]);
            expect(state.questPeriods).toEqual({});
            expect(state.focus).toBeDefined();
            expect(state.focusSessions).toEqual([]);
            expect(state.journal).toEqual([]);
            expect(state.days).toEqual({});
            expect(state.activity).toEqual([]);
            expect(state.claims).toEqual({});
            expect(state.totals).toBeDefined();
            expect(state.settings).toBeDefined();
        });

        it('does NOT include legacy RPG fields in profile', () => {
            const state = createDefaultState();
            expect(state.profile).not.toHaveProperty('prestige');
            expect(state.profile).not.toHaveProperty('skillPoints');
            expect(state.profile).not.toHaveProperty('unlockedSkills');
            expect(state.profile).not.toHaveProperty('level');
            expect(state.profile).not.toHaveProperty('xp');
            expect(state.profile).not.toHaveProperty('hp');
            expect(state.profile).not.toHaveProperty('maxHp');
            expect(state.profile).not.toHaveProperty('energy');
            expect(state.profile).not.toHaveProperty('maxEnergy');
            expect(state.profile).not.toHaveProperty('statPoints');
            expect(state.profile).not.toHaveProperty('stats');
            expect(state.profile).not.toHaveProperty('classId');
            expect(state.profile).not.toHaveProperty('title');
            expect(state.profile).not.toHaveProperty('frame');
        });

        it('does NOT include wallet, shop, inventory, challenges, achievements, shadows', () => {
            const state = createDefaultState();
            expect(state).not.toHaveProperty('wallet');
            expect(state).not.toHaveProperty('customCurrencies');
            expect(state).not.toHaveProperty('shop');
            expect(state).not.toHaveProperty('inventory');
            expect(state).not.toHaveProperty('challenges');
            expect(state).not.toHaveProperty('achievements');
            expect(state).not.toHaveProperty('shadows');
            expect(state).not.toHaveProperty('raids');
        });

        it('does NOT include legacy totals fields', () => {
            const state = createDefaultState();
            expect(state.totals).not.toHaveProperty('xpEarned');
            expect(state.totals).not.toHaveProperty('goldEarned');
            expect(state.totals).not.toHaveProperty('raidsCleared');
        });

        it('has correct profile fields', () => {
            const state = createDefaultState();
            expect(state.profile.name).toBe('');
            expect(state.profile.avatar).toBe('initials');
            expect(state.profile.mainGoal).toBe('');
        });

        it('has correct totals fields', () => {
            const state = createDefaultState();
            expect(state.totals.questsCompleted).toBe(0);
            expect(state.totals.focusMinutes).toBe(0);
            expect(state.totals.perfectDays).toBe(0);
        });
    });

    describe('validateState', () => {
        it('accepts valid default state', () => {
            const state = createDefaultState();
            expect(() => validateState(state)).not.toThrow();
        });

        it('rejects state with missing schemaVersion', () => {
            const state = createDefaultState();
            delete state.schemaVersion;
            expect(() => validateState(state)).toThrow('Unsupported state schema');
        });

        it('rejects state with wrong schemaVersion', () => {
            const state = createDefaultState();
            state.schemaVersion = 999;
            expect(() => validateState(state)).toThrow('Unsupported state schema');
        });

        it('rejects state with prestige in profile', () => {
            const state = createDefaultState();
            state.profile.prestige = 5;
            expect(() => validateState(state)).toThrow('Invalid field at profile.prestige');
        });

        it('rejects state with skillPoints in profile', () => {
            const state = createDefaultState();
            state.profile.skillPoints = 10;
            expect(() => validateState(state)).toThrow('Invalid field at profile.skillPoints');
        });

        it('rejects state with legacy wallet field', () => {
            const state = createDefaultState();
            state.wallet = { gold: 0, essence: 0, crystals: 100 };
            expect(() => validateState(state)).toThrow('wallet is not supported');
        });

        it('rejects state with legacy totals fields', () => {
            const state = createDefaultState();
            state.totals.raidsCleared = 5;
            expect(() => validateState(state)).toThrow('Invalid number at totals.raidsCleared');
        });

        it('rejects state with raids collection', () => {
            const state = createDefaultState();
            state.raids = [];
            expect(() => validateState(state)).toThrow('raids is not supported');
        });

        it('rejects state with challenges collection', () => {
            const state = createDefaultState();
            state.challenges = [];
            expect(() => validateState(state)).toThrow('challenges is not supported');
        });

        it('rejects state with achievements collection', () => {
            const state = createDefaultState();
            state.achievements = [];
            expect(() => validateState(state)).toThrow('achievements is not supported');
        });

        it('rejects state with shadows collection', () => {
            const state = createDefaultState();
            state.shadows = [];
            expect(() => validateState(state)).toThrow('shadows is not supported');
        });

        it('rejects state with shop collection', () => {
            const state = createDefaultState();
            state.shop = { customRewards: [], purchases: [] };
            expect(() => validateState(state)).toThrow('shop is not supported');
        });

        it('rejects state with inventory collection', () => {
            const state = createDefaultState();
            state.inventory = { items: [], buffs: [] };
            expect(() => validateState(state)).toThrow('inventory is not supported');
        });

        it('accepts state with valid streaks collection', () => {
            const state = createDefaultState();
            expect(() => validateState(state)).not.toThrow();
        });
    });

    describe('migrateState', () => {
        it('removes prestige from migrated state', () => {
            const oldState = createDefaultState();
            oldState.profile.prestige = 3;

            const migrated = migrateState(oldState);
            expect(migrated.profile).not.toHaveProperty('prestige');
        });

        it('removes all legacy RPG fields from profile', () => {
            const oldState = createDefaultState();
            oldState.profile.level = 10;
            oldState.profile.xp = 500;
            oldState.profile.hp = 80;
            oldState.profile.maxHp = 100;
            oldState.profile.energy = 50;
            oldState.profile.maxEnergy = 100;
            oldState.profile.statPoints = 5;
            oldState.profile.stats = { str: 15, int: 12 };
            oldState.profile.classId = 'warrior';
            oldState.profile.prestige = 3;
            oldState.profile.skillPoints = 10;
            oldState.profile.unlockedSkills = ['skill1'];
            oldState.profile.title = 'master';
            oldState.profile.frame = 'gold';

            const migrated = migrateState(oldState);
            expect(migrated.profile).not.toHaveProperty('level');
            expect(migrated.profile).not.toHaveProperty('xp');
            expect(migrated.profile).not.toHaveProperty('hp');
            expect(migrated.profile).not.toHaveProperty('maxHp');
            expect(migrated.profile).not.toHaveProperty('energy');
            expect(migrated.profile).not.toHaveProperty('maxEnergy');
            expect(migrated.profile).not.toHaveProperty('statPoints');
            expect(migrated.profile).not.toHaveProperty('stats');
            expect(migrated.profile).not.toHaveProperty('classId');
            expect(migrated.profile).not.toHaveProperty('prestige');
            expect(migrated.profile).not.toHaveProperty('skillPoints');
            expect(migrated.profile).not.toHaveProperty('unlockedSkills');
            expect(migrated.profile).not.toHaveProperty('title');
            expect(migrated.profile).not.toHaveProperty('frame');
        });

        it('removes legacy collections entirely', () => {
            const oldState = createDefaultState();
            oldState.wallet = { gold: 100, essence: 50, crystals: 10 };
            oldState.customCurrencies = [{ id: 'c1', name: 'Test' }];
            oldState.shop = { customRewards: [], purchases: [] };
            oldState.inventory = { items: [], buffs: [] };
            oldState.streaks = { current: 5, best: 10, freezes: 1, shields: 0, protectedDates: [], recoveries: [] };
            oldState.challenges = [{ id: 'c1' }];
            oldState.achievements = [{ id: 'a1' }];
            oldState.shadows = [{ id: 's1' }];
            oldState.raids = [{ id: 'r1' }];

            const migrated = migrateState(oldState);
            expect(migrated).not.toHaveProperty('wallet');
            expect(migrated).not.toHaveProperty('customCurrencies');
            expect(migrated).not.toHaveProperty('shop');
            expect(migrated).not.toHaveProperty('inventory');
            // streaks is now a valid field - should be migrated to new format (preserves current/best)
            expect(migrated.streaks).toEqual({ current: 5, best: 10, lastQualifiedDate: null, lastProcessedDate: null });
            expect(migrated).not.toHaveProperty('challenges');
            expect(migrated).not.toHaveProperty('achievements');
            expect(migrated).not.toHaveProperty('shadows');
            expect(migrated).not.toHaveProperty('raids');
        });

        it('removes legacy totals fields', () => {
            const oldState = createDefaultState();
            oldState.totals.xpEarned = 1000;
            oldState.totals.goldEarned = 500;
            oldState.totals.raidsCleared = 3;

            const migrated = migrateState(oldState);
            expect(migrated.totals).not.toHaveProperty('xpEarned');
            expect(migrated.totals).not.toHaveProperty('goldEarned');
            expect(migrated.totals).not.toHaveProperty('raidsCleared');
        });

        it('preserves valid profile fields during migration', () => {
            const oldState = createDefaultState();
            oldState.profile.name = 'Test Hunter';
            oldState.profile.avatar = 'custom';
            oldState.profile.mainGoal = 'focus';
            oldState.profile.prestige = 3;

            const migrated = migrateState(oldState);
            expect(migrated.profile.name).toBe('Test Hunter');
            expect(migrated.profile.avatar).toBe('custom');
            expect(migrated.profile.mainGoal).toBe('focus');
            expect(migrated.profile).not.toHaveProperty('prestige');
        });

        it('ensures required totals fields exist', () => {
            const oldState = createDefaultState();
            delete oldState.totals;

            const migrated = migrateState(oldState);
            expect(migrated.totals.questsCompleted).toBe(0);
            expect(migrated.totals.focusMinutes).toBe(0);
            expect(migrated.totals.perfectDays).toBe(0);
        });

        it('ensures required profile fields exist', () => {
            const oldState = createDefaultState();
            delete oldState.profile;

            const migrated = migrateState(oldState);
            expect(migrated.profile.name).toBe('');
            expect(migrated.profile.avatar).toBe('initials');
            expect(migrated.profile.mainGoal).toBe('');
        });

        it('throws for future schema versions', () => {
            const state = createDefaultState();
            state.schemaVersion = SCHEMA_VERSION + 1;
            expect(() => migrateState(state)).toThrow('newer application version');
        });
    });
});