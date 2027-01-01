/* ==========================================================
   Habit Leveling — Simple streak tracking
   Dependencies: state.js and quests.js
========================================================== */

import {
    getState,
    updateState,
    clone,
    nowISO,
    createId,
    isDateKey,
    parseDateKey,
    shiftDateKey,
    dayDifference,
    getTrackingDate,
    getPeriodKey,
    ensureDay,
    appendActivity
} from "./state.js";

import {
    isQuestScheduled,
    getQuestPeriod
} from "./quests.js";

/* -------------------- UTILITIES -------------------- */

function assert(condition, message) {
    if (!condition) throw new Error(message);
}

function today(state = getState()) {
    return getTrackingDate(new Date(), state.settings.dayStart);
}

function firstTrackingDate(state) {
    return getTrackingDate(
        new Date(state.meta.createdAt),
        state.settings.dayStart
    );
}

function sortedDayKeys(state) {
    return Object.keys(state.days).sort();
}

function assertOpenDay(day) {
    assert(
        !day.evaluatedAt,
        "This day has already been evaluated."
    );
}

function assertEditableDate(state, key) {
    assert(isDateKey(key), "Choose a valid date.");

    const age = dayDifference(key, today(state));

    assert(age >= 0, "That activity date is in the future.");

    assert(
        age <= state.settings.backfillDays,
        "That date is outside your backfill allowance."
    );
}

/* -------------------- PERIOD DEADLINES -------------------- */

function isPeriodDeadline(quest, key) {
    if (quest.endDate === key) return true;

    const date = parseDateKey(key);

    if (quest.frequency === "weekly") {
        return date.getDay() === 0;
    }

    if (quest.frequency === "monthly") {
        return shiftDateKey(key, 1).slice(0, 7) !== key.slice(0, 7);
    }

    return true;
}

function isEvaluationObligation(quest, key, state) {
    if (!isQuestScheduled(quest, key)) return false;

    if (["weekly", "monthly"].includes(quest.frequency)) {
        return isPeriodDeadline(quest, key);
    }

    if (quest.frequency === "once") {
        const period = getQuestPeriod(quest, key, state);

        if (period?.completedAt) {
            return period.completedDate === key;
        }

        return key === (quest.endDate || quest.startDate);
    }

    return true;
}

/* -------------------- DAY SNAPSHOTS -------------------- */

function snapshotDay(draft, key) {
    const day = ensureDay(draft, key);

    if (day.evaluatedAt) return day;

    const obligations = draft.quests.filter(quest =>
        isEvaluationObligation(quest, key, draft)
    );

    day.obligations = obligations.map(quest => ({
        questId: quest.id,
        title: quest.title,
        mandatory: quest.mandatory,
        periodKey: getPeriodKey(quest.frequency, key)
    }));

    day.scheduledQuestIds = obligations.map(quest => quest.id);

    day.scheduleSnapshotAt = nowISO();

    return day;
}

export function captureTodaySchedule() {
    updateState("streak:snapshot-today", draft => {
        snapshotDay(draft, today(draft));
    });
}

function getObligationStatus(state, day) {
    const obligations = day.obligations || [];

    return obligations.map(item => {
        const period =
            state.questPeriods[item.questId]?.[item.periodKey];

        return {
            ...clone(item),
            completed: Boolean(period?.completedAt)
        };
    });
}

/* -------------------- QUALIFICATION -------------------- */

function qualification(state, day) {
    const obligations = getObligationStatus(state, day);

    const completed = obligations.filter(item => item.completed);

    const allCompleted =
        obligations.length > 0 &&
        completed.length === obligations.length;

    let qualifies = false;

    if (obligations.length) {
        qualifies = completed.length > 0;
    }

    return {
        obligations,
        completed,
        qualifies,
        perfect: qualifies && allCompleted,

        neutral: obligations.length === 0
    };
}

/* -------------------- STREAK REBUILD -------------------- */

function rebuildStreaks(draft) {
    let current = 0;
    let best = 0;
    let lastQualifiedDate = null;
    let lastProcessedDate = null;

    for (const key of sortedDayKeys(draft)) {
        const day = draft.days[key];

        if (!day.evaluatedAt) continue;

        lastProcessedDate = key;

        if (day.status === "complete") {
            current += 1;
            best = Math.max(best, current);
            lastQualifiedDate = key;
            continue;
        }

        if (day.status === "neutral") {
            continue;
        }

        if (day.status === "missed") {
            current = 0;
        }
    }

    draft.streaks.current = current;
    draft.streaks.best = Math.max(draft.streaks.best, best);
    draft.streaks.lastQualifiedDate = lastQualifiedDate;
    draft.streaks.lastProcessedDate = lastProcessedDate;
}

/* -------------------- EVALUATION -------------------- */

function evaluateInDraft(draft, key) {
    const existing = ensureDay(draft, key);

    if (existing.evaluatedAt) {
        return clone(existing);
    }

    if (!Array.isArray(existing.obligations)) {
        snapshotDay(draft, key);
        existing.scheduleReconstructed = true;
    }

    const day = draft.days[key];
    const result = qualification(draft, day);

    let status;

    if (result.neutral) {
        status = "neutral";
    } else if (result.qualifies) {
        status = "complete";
    } else {
        status = "missed";
    }

    day.status = status;
    day.evaluatedAt = nowISO();

    day.completedQuestIds = result.completed.map(
        item => item.questId
    );

    day.evaluation = {
        scheduled: result.obligations.length,
        completed: result.completed.length,
        perfect: status === "complete" && result.perfect
    };

    if (
        day.evaluation.perfect &&
        !day.perfectDayClaimed
    ) {
        draft.totals.perfectDays += 1;
        day.perfectDayClaimed = true;
    }

    appendActivity(draft, {
        type: "day.evaluated",
        trackingDate: key,
        payload: {
            status,
            scheduled: result.obligations.length,
            completed: result.completed.length,
            perfect: day.evaluation.perfect
        }
    });

    return clone(day);
}

function reconcileInDraft(draft, throughDate) {
    const first = firstTrackingDate(draft);

    let key = first;
    let processed = 0;

    while (key < throughDate) {
        evaluateInDraft(draft, key);
        key = shiftDateKey(key, 1);
        processed += 1;

        assert(
            processed <= 36500,
            "Tracking history is too large to reconcile safely."
        );
    }

    rebuildStreaks(draft);
}

export function reconcileElapsedDays() {
    return updateState("streak:reconcile", draft => {
        const key = today(draft);

        reconcileInDraft(draft, key);
        snapshotDay(draft, key);

        return {
            current: draft.streaks.current,
            best: draft.streaks.best
        };
    });
}

export function evaluateToday({ confirmed = false } = {}) {
    assert(
        confirmed,
        "Confirm that you want to finish and lock today's evaluation."
    );

    return updateState("streak:evaluate-today", draft => {
        const key = today(draft);

        reconcileInDraft(draft, key);

        snapshotDay(draft, key);

        const result = evaluateInDraft(draft, key);

        rebuildStreaks(draft);

        return result;
    });
}

export function getDayReview(key = today()) {
    const state = getState();

    assert(isDateKey(key), "Invalid review date.");

    const preview = clone(state);

    if (!preview.days[key]?.evaluatedAt) {
        snapshotDay(preview, key);
    }

    const day = ensureDay(preview, key);
    const result = qualification(preview, day);

    return {
        date: key,
        evaluated: Boolean(day.evaluatedAt),
        status: day.status,

        ...result
    };
}

/* -------------------- SELECTORS -------------------- */

export function getStreakSummary() {
    const state = getState();

    return {
        current: state.streaks.current,
        best: state.streaks.best,
        lastQualifiedDate: state.streaks.lastQualifiedDate
    };
}

export function getCalendarDays() {
    const state = getState();

    return sortedDayKeys(state).map(key => ({
        date: key,
        status: state.days[key].status,
        completed: state.days[key].completedQuestIds.length,
        evaluated: Boolean(state.days[key].evaluatedAt)
    }));
}