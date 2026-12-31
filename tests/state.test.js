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
            expect(state.wallet).toBeDefined();
            expect(state.quests).toEqual([]);
            expect(state.questPeriods).toEqual({});
            expect(state.shop).toBeDefined();
            expect(state.inventory).toBeDefined();
            expect(state.streaks).toBeDefined();
            expect(state.days).toEqual({});
            expect(state.activity).toEqual([]);
            expect(state.focus).toBeDefined();
            expect(state.focusSessions).toEqual([]);
            expect(state.journal).toEqual([]);
            expect(state.challenges).toEqual([]);
            expect(state.achievements).toEqual([]);
            expect(state.shadows).toEqual([]);
            expect(state.claims).toEqual({});
            expect(state.totals).toBeDefined();
            expect(state.settings).toBeDefined();
        });

        it('does NOT include prestige in profile', () => {
            const state = createDefaultState();
            expect(state.profile).not.toHaveProperty('prestige');
        });

        it('does NOT include skillPoints in profile', () => {
            const state = createDefaultState();
            expect(state.profile).not.toHaveProperty('skillPoints');
        });

        it('does NOT include unlockedSkills in profile', () => {
            const state = createDefaultState();
            expect(state.profile).not.toHaveProperty('unlockedSkills');
        });

        it('does NOT include crystals in wallet', () => {
            const state = createDefaultState();
            expect(state.wallet).not.toHaveProperty('crystals');
        });

        it('does NOT include raidsCleared in totals', () => {
            const state = createDefaultState();
            expect(state.totals).not.toHaveProperty('raidsCleared');
        });

        it('has correct profile stats', () => {
            const state = createDefaultState();
            expect(state.profile.stats).toEqual({
                str: 10, int: 10, agi: 10, wil: 10, vit: 10, cha: 10, cre: 10, dis: 10, lck: 10
            });
        });

        it('has gold and essence in wallet', () => {
            const state = createDefaultState();
            expect(state.wallet.gold).toBe(0);
            expect(state.wallet.essence).toBe(0);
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
            expect(() => validateState(state)).toThrow('Invalid number at profile.prestige');
        });

        it('rejects state with skillPoints in profile', () => {
            const state = createDefaultState();
            state.profile.skillPoints = 10;
            expect(() => validateState(state)).toThrow('Invalid number at profile.skillPoints');
        });

        it('rejects state with crystals in wallet', () => {
            const state = createDefaultState();
            state.wallet.crystals = 100;
            expect(() => validateState(state)).toThrow('Invalid number at wallet.crystals');
        });

        it('rejects state with raidsCleared in totals', () => {
            const state = createDefaultState();
            state.totals.raidsCleared = 5;
            expect(() => validateState(state)).toThrow('Invalid number at totals.raidsCleared');
        });

        it('rejects state with raids collection', () => {
            const state = createDefaultState();
            state.raids = [];
            expect(() => validateState(state)).toThrow('raids must be an array');
        });
    });

    describe('migrateState', () => {
        it('removes prestige from migrated state', () => {
            const oldState = createDefaultState();
            oldState.profile.prestige = 3;

            const migrated = migrateState(oldState);
            expect(migrated.profile).not.toHaveProperty('prestige');
        });

        it('preserves other profile fields during migration', () => {
            const oldState = createDefaultState();
            oldState.profile.prestige = 3;
            oldState.profile.name = 'Test Hunter';
            oldState.profile.level = 10;

            const migrated = migrateState(oldState);
            expect(migrated.profile.name).toBe('Test Hunter');
            expect(migrated.profile.level).toBe(10);
            expect(migrated.profile).not.toHaveProperty('prestige');
        });

        it('throws for future schema versions', () => {
            const state = createDefaultState();
            state.schemaVersion = SCHEMA_VERSION + 1;
            expect(() => migrateState(state)).toThrow('newer application version');
        });
    });
});