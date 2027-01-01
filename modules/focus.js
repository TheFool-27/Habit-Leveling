/* ==========================================================
   Habit Leveling — Simple focus timer
   Dependencies: state.js
========================================================== */

import {
    getState,
    updateState,
    createId,
    clone,
    nowISO,
    getTrackingDate,
    ensureDay,
    appendActivity
} from "./state.js";

const MINUTE = 60 * 1000;

const PRESETS = {
    "25-5": {
        focusMinutes: 25,
        breakMinutes: 5
    },

    "50-10": {
        focusMinutes: 50,
        breakMinutes: 10
    }
};

const AMBIENT_OPTIONS = [
    "off",
    "rain",
    "brown-noise",
    "system-hum"
];

let tickerId = null;

/* -------------------- UTILITIES -------------------- */

function assert(condition, message) {
    if (!condition) throw new Error(message);
}

function integer(value, min, max, label) {
    const parsed = Number(value);

    assert(
        Number.isInteger(parsed) &&
        parsed >= min &&
        parsed <= max,
        `${label} must be between ${min} and ${max}.`
    );

    return parsed;
}

function timestampISO(timestamp) {
    return new Date(timestamp).toISOString();
}

function getRemainingMs(session, timestamp = Date.now()) {
    if (!session) return 0;

    if (session.status !== "running") {
        return Math.max(0, session.remainingMs);
    }

    return Math.max(
        0,
        Date.parse(session.deadlineAt) - timestamp
    );
}

function getElapsedMs(session, timestamp = Date.now()) {
    return Math.max(
        0,
        Math.min(
            session.durationMs,
            session.durationMs - getRemainingMs(session, timestamp)
        )
    );
}

function makeSession({
    phase,
    minutes,
    startRunning = true,
    parentSessionId = null,
    breakMinutes,
    autoBreak
}) {
    const startedAt = nowISO();
    const durationMs = minutes * MINUTE;

    return {
        id: createId("focus"),

        phase,
        status: startRunning ? "running" : "ready",

        durationMs,
        remainingMs: durationMs,

        startedAt,
        deadlineAt: startRunning
            ? timestampISO(Date.parse(startedAt) + durationMs)
            : null,

        pausedAt: null,

        parentSessionId,

        breakMinutes,
        autoBreak
    };
}

/* -------------------- SETTINGS -------------------- */

export function configureFocus(input = {}) {
    return updateState("focus:configure", draft => {
        const current = draft.focus;

        const preset = input.preset ?? current.preset;

        assert(
            preset === "custom" || Object.hasOwn(PRESETS, preset),
            "Unknown focus preset."
        );

        const durations = preset === "custom"
            ? {
                focusMinutes: integer(
                    input.focusMinutes ?? current.focusMinutes,
                    1,
                    240,
                    "Focus duration"
                ),

                breakMinutes: integer(
                    input.breakMinutes ?? current.breakMinutes,
                    1,
                    60,
                    "Break duration"
                )
            }
            : PRESETS[preset];

        const ambient = input.ambient ?? current.ambient;

        assert(
            AMBIENT_OPTIONS.includes(ambient),
            "Unknown ambient sound."
        );

        current.preset = preset;
        current.focusMinutes = durations.focusMinutes;
        current.breakMinutes = durations.breakMinutes;

        current.ambient = ambient;
        current.volume = integer(
            input.volume ?? current.volume,
            0,
            100,
            "Volume"
        );

        if (input.autoBreak !== undefined) {
            current.autoBreak = Boolean(input.autoBreak);
        }

        return clone(current);
    });
}

/* -------------------- START / PAUSE / RESUME -------------------- */

export function startFocus() {
    return updateState("focus:start", draft => {
        assert(
            !draft.focus.activeSession,
            "Finish or reset the current timer first."
        );

        const session = makeSession({
            phase: "focus",
            minutes: draft.focus.focusMinutes,
            breakMinutes: draft.focus.breakMinutes,
            autoBreak: draft.focus.autoBreak
        });

        draft.focus.activeSession = session;

        appendActivity(draft, {
            type: "focus.started",
            entityId: session.id,

            payload: {
                durationMinutes: session.durationMs / MINUTE
            }
        });

        return session.id;
    });
}

export function pauseFocus() {
    reconcileFocus();

    updateState("focus:pause", draft => {
        const session = draft.focus.activeSession;

        assert(session, "No timer is active.");

        assert(
            session.status === "running",
            "This timer is not running."
        );

        session.remainingMs = getRemainingMs(session);
        session.status = "paused";
        session.pausedAt = nowISO();
        session.deadlineAt = null;
    });
}

export function resumeFocus() {
    updateState("focus:resume", draft => {
        const session = draft.focus.activeSession;

        assert(session, "No timer is active.");

        assert(
            ["paused", "ready"].includes(session.status),
            "This timer cannot be resumed."
        );

        session.deadlineAt = timestampISO(
            Date.now() + session.remainingMs
        );

        session.status = "running";
        session.pausedAt = null;
    });
}

/* -------------------- SESSION HISTORY -------------------- */

function createHistoryRecord(
    session,
    {
        status,
        finishedAt,
        elapsedMs,
        trackingDate
    }
) {
    return {
        id: session.id,

        status,
        phase: session.phase,

        startedAt: session.startedAt,
        finishedAt,
        trackingDate,

        plannedMinutes: session.durationMs / MINUTE,
        elapsedMinutes: Math.round(elapsedMs / 600) / 100
    };
}

/* -------------------- COMPLETE / RECONCILE -------------------- */

export function reconcileFocus() {
    const state = getState();
    const session = state.focus.activeSession;

    if (
        !session ||
        session.status !== "running" ||
        getRemainingMs(session) > 0
    ) {
        return null;
    }

    return updateState("focus:phase-complete", draft => {
        const active = draft.focus.activeSession;

        if (
            !active ||
            active.status !== "running" ||
            getRemainingMs(active) > 0
        ) {
            return null;
        }

        if (active.phase === "break") {
            draft.focus.activeSession = null;

            appendActivity(draft, {
                type: "focus.break-completed",
                entityId: active.id,

                payload: {
                    parentSessionId: active.parentSessionId
                }
            });

            return { phase: "break", completed: true };
        }

        const finishedAt = active.deadlineAt;

        const trackingDate = getTrackingDate(
            new Date(finishedAt),
            draft.settings.dayStart
        );

        const existing = draft.focusSessions.find(
            item => item.id === active.id
        );

        assert(!existing, "This session has already been recorded.");

        const record = createHistoryRecord(active, {
            status: "completed",
            finishedAt,
            elapsedMs: active.durationMs,
            trackingDate
        });

        draft.focusSessions.push(record);

        const minutes = active.durationMs / MINUTE;

        draft.totals.focusMinutes += minutes;

        const day = ensureDay(draft, trackingDate);
        day.focusMinutes += minutes;

        appendActivity(draft, {
            type: "focus.completed",
            entityId: active.id,
            trackingDate,

            payload: {
                minutes,
                scheduledFinishAt: finishedAt
            }
        });

        draft.focus.activeSession = makeSession({
            phase: "break",
            minutes: active.breakMinutes,

            startRunning: active.autoBreak,
            parentSessionId: active.id,

            breakMinutes: active.breakMinutes,
            autoBreak: false
        });

        return {
            phase: "focus",
            completed: true,
            sessionId: record.id,
            minutes
        };
    });
}

/* -------------------- RESET / SKIP BREAK -------------------- */

export function resetFocus({ confirmed = false } = {}) {
    const current = getState().focus.activeSession;

    if (!current) return;

    reconcileFocus();

    const active = getState().focus.activeSession;

    if (!active) return;

    if (
        active.phase === "focus" &&
        getElapsedMs(active) > 0
    ) {
        assert(
            confirmed,
            "Confirm cancellation of the unfinished focus session."
        );
    }

    updateState("focus:reset", draft => {
        const session = draft.focus.activeSession;

        if (!session) return;

        if (session.phase === "focus") {
            const finishedAt = nowISO();

            const trackingDate = getTrackingDate(
                new Date(finishedAt),
                draft.settings.dayStart
            );

            const record = createHistoryRecord(session, {
                status: "cancelled",
                finishedAt,
                elapsedMs: getElapsedMs(session),
                trackingDate
            });

            draft.focusSessions.push(record);

            appendActivity(draft, {
                type: "focus.cancelled",
                entityId: session.id,
                trackingDate,

                payload: {
                    elapsedMinutes: record.elapsedMinutes,
                    plannedMinutes: record.plannedMinutes
                }
            });
        }

        draft.focus.activeSession = null;
    });
}

export function skipBreak() {
    updateState("focus:skip-break", draft => {
        const session = draft.focus.activeSession;

        assert(
            session?.phase === "break",
            "No break is active."
        );

        draft.focus.activeSession = null;

        appendActivity(draft, {
            type: "focus.break-skipped",
            entityId: session.id,

            payload: {
                parentSessionId: session.parentSessionId
            }
        });
    });
}

/* -------------------- DISPLAY SELECTORS -------------------- */

export function getFocusView(timestamp = Date.now()) {
    const state = getState();
    const session = state.focus.activeSession;

    const remainingMs = session
        ? getRemainingMs(session, timestamp)
        : state.focus.focusMinutes * MINUTE;

    const seconds = Math.ceil(remainingMs / 1000);
    const minutesPart = Math.floor(seconds / 60);
    const secondsPart = seconds % 60;

    return {
        session: session ? clone(session) : null,

        phase: session?.phase || "focus",
        status: session?.status || "idle",

        remainingMs,

        display: [
            String(minutesPart).padStart(2, "0"),
            String(secondsPart).padStart(2, "0")
        ].join(":"),

        canStart: !session,
        canPause: session?.status === "running",

        canResume:
            session?.status === "paused" ||
            session?.status === "ready",

        canSkipBreak: session?.phase === "break",

        settings: {
            preset: state.focus.preset,
            focusMinutes: state.focus.focusMinutes,
            breakMinutes: state.focus.breakMinutes,

            ambient: state.focus.ambient,
            volume: state.focus.volume,
            autoBreak: state.focus.autoBreak
        }
    };
}

export function getFocusHistory() {
    return clone(getState().focusSessions)
        .sort((a, b) =>
            b.finishedAt.localeCompare(a.finishedAt)
        );
}

export function getFocusSummary(
    date = getTrackingDate()
) {
    const records = getState().focusSessions.filter(
        record =>
            record.status === "completed" &&
            record.trackingDate === date
    );

    return {
        date,
        sessions: records.length,

        minutes: records.reduce(
            (sum, record) => sum + record.plannedMinutes,
            0
        )
    };
}

/* -------------------- OPTIONAL UI TICKER -------------------- */

export function startFocusTicker(onTick, onError = console.error) {
    assert(
        typeof onTick === "function",
        "A timer-render callback is required."
    );

    stopFocusTicker();

    const tick = () => {
        try {
            reconcileFocus();
            onTick(getFocusView());
        } catch (error) {
            onError(error);
        }
    };

    tick();

    tickerId = setInterval(tick, 1000);

    return stopFocusTicker;
}

export function stopFocusTicker() {
    if (tickerId !== null) {
        clearInterval(tickerId);
        tickerId = null;
    }
}