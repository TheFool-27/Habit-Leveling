/* ==========================================================
   AWAKENED — Quest engine
   Depends only on ./state.js
========================================================== */

import {
    getState,
    updateState,
    createId,
    clone,
    nowISO,
    dateKey,
    isDateKey,
    parseDateKey,
    dayDifference,
    shiftDateKey,
    getTrackingDate,
    getPeriodKey,
    ensureDay,
    appendActivity,
    markActivityReversed
} from "./state.js";

const TYPES = ["checkbox", "counter", "timer", "avoidance"];

const FREQUENCIES = [
    "daily",
    "weekdays",
    "selected-days",
    "interval",
    "weekly",
    "monthly",
    "once"
];

const TIME_BLOCKS = [
    "anytime",
    "morning",
    "afternoon",
    "evening",
    "night",
    "custom"
];

const UNSAFE_KEYS = ["__proto__", "prototype", "constructor"];

/* -------------------- UTILITIES -------------------- */

function assert(condition, message) {
    if (!condition) throw new Error(message);
}

function text(value, maxLength = 2000) {
    return String(value ?? "").trim().slice(0, maxLength);
}

function number(value, fallback, min, max) {
    const parsed = value === "" || value == null
        ? fallback
        : Number(value);

    assert(
        Number.isFinite(parsed) && parsed >= min && parsed <= max,
        `Enter a number between ${min} and ${max}.`
    );

    return parsed;
}

function round(value) {
    return Math.round((value + Number.EPSILON) * 100) / 100;
}

function today(state = getState()) {
    return getTrackingDate(new Date(), state.settings.dayStart);
}

function findQuest(state, id) {
    const quest = state.quests.find(item => item.id === id);
    assert(quest, "Quest not found.");
    return quest;
}

function assertQuestId(id) {
    assert(
        typeof id === "string" &&
        id.length > 0 &&
        !UNSAFE_KEYS.includes(id),
        "Invalid quest ID."
    );
}

function periodSnapshot(quest) {
    return {
        title: quest.title,
        type: quest.type,
        target: quest.target,
        unit: quest.unit
    };
}

/* -------------------- VALIDATION -------------------- */

const SIMPLE_FREQUENCIES = ["daily", "weekdays", "weekly", "monthly"];

function normalizeQuest(input, state) {
    const type = input.type || "checkbox";
    const frequency = input.frequency || "daily";

    assert(["checkbox", "counter", "timer", "avoidance"].includes(type), "Unknown tracking type.");
    assert(SIMPLE_FREQUENCIES.includes(frequency), "Unknown schedule.");

    const title = text(input.title, 60);
    assert(title.length > 0, "Habit name is required.");

    const startDate = today(state);
    const endDate = "";

    const reminder = input.reminder || "";

    assert(
        !reminder || /^([01]\d|2[0-3]):[0-5]\d$/.test(reminder),
        "Invalid reminder time."
    );

    return {
        title,
        description: text(input.description, 200),
        type,

        target: ["checkbox", "avoidance"].includes(type)
            ? 1
            : number(input.target, 1, 1, 10000),

        unit: type === "timer"
            ? "minutes"
            : text(input.unit, 20),

        frequency,
        startDate,
        endDate,
        weekdays: [],
        interval: 1,

        timeBlock: "anytime",
        customBlock: "",
        tags: [],
        icon: "☑",
        reminder,

        cue: "",

        mandatory: false,
        priority: Boolean(input.priority)
    };
}

function assertNoDependencyCycle(state, questId, dependencyId) {
    const visited = new Set([questId]);
    let nextId = dependencyId;

    while (nextId) {
        assert(!visited.has(nextId), "Quest dependencies cannot form a cycle.");

        visited.add(nextId);
        nextId = findQuest(state, nextId).dependency;
    }
}

function assertPriorityLimit(state, questId, wantsPriority) {
    if (!wantsPriority) return;

    const pinned = state.quests.filter(quest =>
        quest.id !== questId &&
        quest.priority &&
        !quest.archived &&
        !quest.paused
    );

    assert(pinned.length < 3, "Only three active quests can be pinned.");
}

/* -------------------- DEFINITIONS -------------------- */

export function createQuest(input) {
    return updateState("quest:create", draft => {
        const data = normalizeQuest(input, draft);
        const id = createId("quest");

        assertPriorityLimit(draft, id, data.priority);

        const quest = {
            id,
            ...data,
            order: draft.quests.length,
            paused: false,
            archived: false,
            createdAt: nowISO(),
            updatedAt: nowISO()
        };

        draft.quests.push(quest);

        appendActivity(draft, {
            type: "quest.created",
            entityId: id,
            payload: { title: quest.title }
        });

        return id;
    });
}

export function editQuest(id, input) {
    return updateState("quest:edit", draft => {
        const quest = findQuest(draft, id);
        const data = normalizeQuest({ ...quest, ...input }, draft);

        Object.assign(quest, data, { updatedAt: nowISO() });

        appendActivity(draft, {
            type: "quest.edited",
            entityId: id,
            payload: { title: quest.title }
        });
    });
}

export function setQuestPaused(id, paused) {
    updateState("quest:pause", draft => {
        const quest = findQuest(draft, id);

        quest.paused = Boolean(paused);
        if (quest.paused) quest.priority = false;

        quest.updatedAt = nowISO();
    });
}

export function setQuestArchived(id, archived) {
    updateState("quest:archive", draft => {
        const quest = findQuest(draft, id);

        quest.archived = Boolean(archived);
        if (quest.archived) quest.priority = false;

        quest.updatedAt = nowISO();
    });
}

export function setQuestPriority(id, priority) {
    updateState("quest:priority", draft => {
        const quest = findQuest(draft, id);

        assert(!quest.archived && !quest.paused, "Activate the quest before pinning it.");
        assertPriorityLimit(draft, id, priority);

        quest.priority = Boolean(priority);
    });
}

export function deleteQuest(id) {
    updateState("quest:delete", draft => {
        const quest = findQuest(draft, id);

        draft.quests = draft.quests.filter(item => item.id !== id);

        appendActivity(draft, {
            type: "quest.deleted",
            entityId: id,
            payload: { title: quest.title }
        });
    });
}

export function moveQuest(id, direction) {
    assert(
        direction === "up" || direction === "down",
        "Choose up or down."
    );

    updateState("quest:reorder", draft => {
        const ordered = [...draft.quests].sort((a, b) => a.order - b.order);
        const index = ordered.findIndex(quest => quest.id === id);

        assert(index >= 0, "Quest not found.");

        const next = index + (direction === "up" ? -1 : 1);
        if (next < 0 || next >= ordered.length) return;

        [ordered[index], ordered[next]] = [ordered[next], ordered[index]];

        ordered.forEach((quest, order) => {
            quest.order = order;
        });
    });
}

/* -------------------- SCHEDULES -------------------- */

export function isQuestScheduled(quest, key = today()) {
    assert(isDateKey(key), "Invalid schedule date.");

    if (quest.archived || quest.paused) return false;
    if (key < quest.startDate) return false;
    if (quest.endDate && key > quest.endDate) return false;

    const weekday = parseDateKey(key).getDay();

    switch (quest.frequency) {
        case "weekdays":
            return weekday >= 1 && weekday <= 5;

        case "selected-days":
            return quest.weekdays.includes(weekday);

        case "interval":
            return dayDifference(quest.startDate, key) % quest.interval === 0;

        /*
          Weekly/monthly targets can be progressed on any day
          within the active period.
        */
        default:
            return true;
    }
}

export function getQuestPeriod(
    quest,
    key = today(),
    state = getState()
) {
    const periodKey = getPeriodKey(quest.frequency, key);

    return state.questPeriods[quest.id]?.[periodKey] || null;
}

function ensureQuestPeriod(draft, quest, key) {
    assertQuestId(quest.id);

    const periodKey = getPeriodKey(quest.frequency, key);

    if (!Object.hasOwn(draft.questPeriods, quest.id)) {
        draft.questPeriods[quest.id] = {};
    }

    if (!draft.questPeriods[quest.id][periodKey]) {
        draft.questPeriods[quest.id][periodKey] = {
            id: `${quest.id}:${periodKey}`,
            periodKey,
            snapshot: periodSnapshot(quest),

            progress: 0,
            completedAt: null,
            completedDate: null,

            checklistDone: [],
            createdAt: nowISO()
        };
    }

    return draft.questPeriods[quest.id][periodKey];
}

function assertLoggingAllowed(state, quest, key) {
    assert(isDateKey(key), "Choose a valid activity date.");
    assert(isQuestScheduled(quest, key), "This quest is not scheduled on that date.");

    const currentDate = today(state);
    const age = dayDifference(key, currentDate);

    assert(age >= 0, "Future progress cannot be logged.");
    assert(
        age <= state.settings.backfillDays,
        "That date is outside your backfill allowance."
    );

    assert(
        !state.days[key]?.evaluatedAt,
        "This day has been evaluated. Reopening evaluated days is not implemented yet."
    );
}

/* -------------------- PROGRESS -------------------- */

export function logQuestProgress(
    id,
    amount = 1,
    { date, note = "", sourceId = null } = {}
) {
    return updateState("quest:progress", draft => {
        if (sourceId) {
            assert(
                typeof sourceId === "string" && sourceId.length <= 200,
                "Invalid progress source."
            );

            const existing = draft.activity.find(event =>
                event.payload?.progressSourceId === sourceId &&
                ["quest.progress", "quest.completed"].includes(event.type)
            );

            if (existing) {
                return {
                    eventId: existing.id,
                    questId: existing.entityId,
                    duplicate: true,
                    completed: existing.type === "quest.completed"
                };
            }
        }
        const quest = findQuest(draft, id);
        const key = date || today(draft);

        assertLoggingAllowed(draft, quest, key);

        const period = ensureQuestPeriod(draft, quest, key);

        assert(!period.completedAt, "This quest period is already completed.");

        const increment = number(amount, 1, 0.01, 1000000);

        const before = period.progress;
        const after = Math.min(
            period.snapshot.target,
            round(before + increment)
        );

        const delta = round(after - before);

        assert(delta > 0, "No progress remains to log.");

        period.progress = after;

        const completed = after >= period.snapshot.target;

        const day = ensureDay(draft, key);

        if (!day.scheduledQuestIds.includes(id)) {
            day.scheduledQuestIds.push(id);
        }

        const event = appendActivity(draft, {
            type: completed ? "quest.completed" : "quest.progress",
            entityId: id,
            trackingDate: key,
            periodKey: period.periodKey,
            progressSourceId: sourceId,
            payload: {
                title: period.snapshot.title,
                amount: delta,
                unit: period.snapshot.unit,
                previousProgress: before,
                nextProgress: after,
                note: text(note, 1000)
            }
        });

        if (completed) {
            period.completedAt = nowISO();
            period.completedDate = key;
            draft.totals.questsCompleted += 1;

            if (!day.completedQuestIds.includes(quest.id)) {
                day.completedQuestIds.push(quest.id);
            }
        }

        return {
            eventId: event.id,
            questId: id,
            completed,
            progress: after,
            target: period.snapshot.target
        };
    });
}

export function completeQuest(id, options = {}) {
    const state = getState();
    const quest = findQuest(state, id);
    const key = options.date || today(state);
    const period = getQuestPeriod(quest, key, state);

    const remaining =
        (period?.snapshot.target ?? quest.target) -
        (period?.progress ?? 0);

    assert(remaining > 0, "This quest period is already completed.");

    return logQuestProgress(id, remaining, options);
}

export function setChecklistStep(
    id,
    stepId,
    checked,
    key = today()
) {
    updateState("quest:checklist", draft => {
        const quest = findQuest(draft, id);

        assertLoggingAllowed(draft, quest, key);

        const period = ensureQuestPeriod(draft, quest, key);

        assert(!period.completedAt, "Undo completion before changing its checklist.");

        assert(
            period.snapshot.checklist.some(step => step.id === stepId),
            "Checklist step not found."
        );

        period.checklistDone = period.checklistDone.filter(id => id !== stepId);

        if (checked) {
            period.checklistDone.push(stepId);
        }
    });
}

/* -------------------- UNDO -------------------- */

export function undoLastQuestLog(id) {
    return updateState("quest:undo", draft => {
        findQuest(draft, id);

        const event = [...draft.activity].reverse().find(item =>
            item.entityId === id &&
            ["quest.progress", "quest.completed"].includes(item.type) &&
            !item.reversedBy
        );

        assert(event, "No progress log is available to undo.");

        assert(
            !draft.days[event.trackingDate]?.evaluatedAt,
            "Evaluated days cannot be changed yet."
        );

        const period = draft.questPeriods[id]?.[event.periodKey];

        assert(period, "Progress period not found.");

        assert(
            period.progress === event.payload.nextProgress,
            "Later progress changed this period. Undo the latest log first."
        );

        const dependentEffect = draft.activity.some(item =>
            item.payload?.sourceEventId === event.id &&
            !item.reversedBy
        );

        assert(
            !dependentEffect,
            "This log has linked effects that must be reversed together."
        );

        if (event.type === "quest.completed") {
            draft.totals.questsCompleted -= 1;

            const day = ensureDay(draft, event.trackingDate);

            day.completedQuestIds = day.completedQuestIds.filter(
                questId => questId !== id
            );

            period.completedAt = null;
            period.completedDate = null;
        }

        period.progress = event.payload.previousProgress;

        const reversal = appendActivity(draft, {
            type: "quest.log-reversed",
            entityId: id,
            trackingDate: event.trackingDate,
            periodKey: event.periodKey,
            payload: {
                title: event.payload.title,
                originalEventId: event.id,
                amount: event.payload.amount
            }
        });

        markActivityReversed(draft, event.id, reversal.id);

        return {
            originalEventId: event.id,
            reversalEventId: reversal.id
        };
    });
}

/* -------------------- SELECTORS -------------------- */

export function getQuestView(
    quest,
    key = today(),
    state = getState()
) {
    const period = getQuestPeriod(quest, key, state);
    const snapshot = period?.snapshot || periodSnapshot(quest);

    return {
        ...clone(quest),

        periodKey: getPeriodKey(quest.frequency, key),
        progress: period?.progress || 0,
        target: snapshot.target,
        unit: snapshot.unit,

        completed: Boolean(period?.completedAt),
        completedAt: period?.completedAt || null,

        scheduled: isQuestScheduled(quest, key),
        checklist: [],
        checklistDone: [...(period?.checklistDone || [])]
    };
}

export function selectQuests({
    search = "",
    status = "today",
    sort = "manual",
    date = today()
} = {}) {
    const state = getState();
    const query = search.trim().toLowerCase();

    let results = state.quests.map(quest =>
        getQuestView(quest, date, state)
    );

    results = results.filter(quest => {
        if (status === "archived") return quest.archived;
        if (status === "paused") return quest.paused && !quest.archived;

        if (quest.archived || quest.paused) return false;

        if (status === "today" && !quest.scheduled) return false;

        if (status === "pending" && (!quest.scheduled || quest.completed)) {
            return false;
        }

        if (status === "completed" && !quest.completed) return false;

        return true;
    });

    results = results.filter(quest => {
        if (!query) return true;

        return [
            quest.title,
            quest.description,
            quest.cue,
            ...quest.tags
        ].join(" ").toLowerCase().includes(query);
    });

    results.sort((a, b) => {
        if (sort === "name") {
            return a.title.localeCompare(b.title);
        }

        if (sort === "priority") {
            return Number(b.priority) - Number(a.priority) || a.order - b.order;
        }

        if (sort === "time") {
            return (
                TIME_BLOCKS.indexOf(a.timeBlock) -
                TIME_BLOCKS.indexOf(b.timeBlock)
            ) || a.order - b.order;
        }

        return a.order - b.order;
    });

    return results;
}

export function getTodayQuestSummary() {
    const quests = selectQuests({ status: "today" });

    return {
        total: quests.length,
        completed: quests.filter(quest => quest.completed).length,
        mandatoryRemaining: quests.filter(
            quest => quest.mandatory && !quest.completed
        ).length,
        priorities: quests.filter(quest => quest.priority).slice(0, 3)
    };
}