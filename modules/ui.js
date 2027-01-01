/* ==========================================================
   AWAKENED — Application UI
   Rendering, forms, routing, dialogs, and user interactions.

   Domain rules remain in their engine modules.
========================================================== */

import {
    getState,
    updateState,
    subscribe,
    subscribePersistence,
    clone,
    getTrackingDate,
    serializeBackup,
    validateBackup,
    restoreBackup,
    resetStore,
    reloadFromStorage
} from "./state.js";

import {
    createQuest,
    editQuest,
    deleteQuest,
    setQuestPaused,
    setQuestArchived,
    setQuestPriority,
    moveQuest,
    logQuestProgress,
    completeQuest,
    undoLastQuestLog,
    setChecklistStep,
    selectQuests,
    getTodayQuestSummary
} from "./quests.js";

import {
    captureTodaySchedule,
    getDayReview,
    evaluateToday,
    reconcileElapsedDays,
    getStreakSummary,
    getCalendarDays
} from "./streaks.js";

import {
    configureFocus,
    startFocus,
    pauseFocus,
    resumeFocus,
    resetFocus,
    skipBreak,
    reconcileFocus,
    getFocusView,
    getFocusHistory,
    getFocusSummary
} from "./focus.js";

import {
    saveJournalEntry,
    deleteJournalEntry,
    getJournalEntry,
    getJournalEntryForDate,
    selectJournalEntries
} from "./journal.js";

import {
    getAnalyticsReport,
    getConsistencyCalendar,
    createAnalyticsCsv
} from "./analytics.js";

import {
    unlockAudio,
    playSound,
    startAmbient,
    stopAmbient,
    flashCompletion,
    celebrate,
    haptic,
    speakSystem
} from "./effects.js";

/* -------------------- UI STATE -------------------- */

const ROUTES = new Set([
    "dashboard",
    "quests",
    "focus",
    "journal",
    "analytics",
    "settings"
]);

let initialized = false;
let controller = null;
let unsubscribeStore = null;
let unsubscribePersistence = null;
let renderFrame = null;

let currentRoute = "dashboard";
let pendingInstallPrompt = null;
let confirmationResolver = null;

const $ = id => document.getElementById(id);

/* -------------------- SAFE DOM HELPERS -------------------- */

function element(tag, text = "", className = "") {
    const node = document.createElement(tag);

    if (text !== "") node.textContent = String(text);
    if (className) node.className = className;

    return node;
}

function replace(id, children = []) {
    const parent = $(id);

    if (parent) {
        parent.replaceChildren(...children.filter(Boolean));
    }
}

function setText(id, value) {
    const node = $(id);

    if (node) node.textContent = String(value ?? "");
}

function show(id, visible = true) {
    const node = $(id);

    if (node) node.hidden = !visible;
}

function slot(root, name, value) {
    const node = root.querySelector(`[data-slot="${name}"]`);

    if (node && value !== undefined) {
        node.textContent = String(value ?? "");
    }

    return node;
}

function template(id) {
    const source = $(id);

    if (!source?.content?.firstElementChild) {
        throw new Error(`Missing HTML template: ${id}`);
    }

    return source.content.firstElementChild.cloneNode(true);
}

function actionButton(label, action, id = "", className = "button button-ghost") {
    const button = element("button", label, className);

    button.type = "button";
    button.dataset.action = action;

    if (id) button.dataset.id = id;

    return button;
}

function badge(text, className = "") {
    return element("span", text, `badge ${className}`.trim());
}

function number(value) {
    return new Intl.NumberFormat(undefined, {
        maximumFractionDigits: 2
    }).format(value || 0);
}

function trackingDate() {
    return getTrackingDate();
}

function readableDate(key) {
    if (!key) return "—";

    const parsed = new Date(
        `${key}T12:00:00`
    );

    if (!Number.isFinite(parsed.getTime())) return key;

    return new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium"
    }).format(parsed);
}

function setMeter(id, value, max) {
    const meter = $(id);

    if (!meter) return;

    meter.max = Math.max(1, max);
    meter.value = Math.max(0, value);
    meter.textContent = `${Math.round(
        (Math.max(0, value) / Math.max(1, max)) * 100
    )}%`;
}

function fillOptions(select, options, selected = "") {
    if (!select) return;

    select.replaceChildren(
        ...options.map(item => {
            const option = element("option", item.name);

            option.value = String(item.value ?? "");
            return option;
        })
    );

    select.value = String(selected ?? "");
}

function formObject(form) {
    return Object.fromEntries(new FormData(form).entries());
}

function disableAction(root, action, disabled, label) {
    const button = root.querySelector(`[data-action="${action}"]`);

    if (!button) return;

    button.disabled = Boolean(disabled);

    if (label) button.textContent = label;
}

/* -------------------- TOASTS -------------------- */

export function toast(message, {
    type = "",
    undo = null
} = {}) {
    const region = $("toastRegion");

    if (!region) return;

    const node = template("toastTemplate");

    if (type) node.classList.add(`is-${type}`);

    slot(node, "message", message);

    const undoButton = node.querySelector(
        '[data-action="toast-undo"]'
    );

    const dismissButton = node.querySelector(
        '[data-action="dismiss-toast"]'
    );

    undoButton.hidden = typeof undo !== "function";

    undoButton.addEventListener("click", async event => {
        event.stopPropagation();
        undoButton.disabled = true;

        try {
            await undo();
            node.remove();
        } catch (error) {
            undoButton.disabled = false;
            toast(error.message, { type: "danger" });
        }
    });

    dismissButton.addEventListener("click", event => {
        event.stopPropagation();
        node.remove();
    });

    region.appendChild(node);

    while (region.children.length > 5) {
        region.firstElementChild.remove();
    }

    /*
      Undo notifications stay longer than ordinary notifications.
    */
    setTimeout(() => node.remove(), undo ? 12000 : 6000);
}

/* -------------------- DIALOGS -------------------- */

export function openDialog(id) {
    const dialog = $(id);

    if (!(dialog instanceof HTMLDialogElement)) {
        throw new Error(`Dialog not found: ${id}`);
    }

    prepareDialog(id);

    if (!dialog.open) dialog.showModal();
}

function closeDialog(dialog) {
    if (dialog instanceof HTMLDialogElement && dialog.open) {
        dialog.close();
    }
}

function closeAllDialogs() {
    document.querySelectorAll("dialog[open]").forEach(closeDialog);
}

function confirmAction({
    title = "Confirm action",
    message,
    details = "",
    typed = null,
    submitLabel = "Confirm"
}) {
    if (confirmationResolver) {
        throw new Error("Another confirmation is already open.");
    }

    setText("confirmHeading", title);
    setText("confirmMessage", message);
    setText("confirmDetails", details);
    setText("confirmSubmitButton", submitLabel);

    $("confirmText").value = "";
    $("confirmText").placeholder = typed || "";

    $("confirmText").dataset.expected = typed || "";

    show("confirmTextField", Boolean(typed));
    show("confirmError", false);

    $("confirmDialog").showModal();

    return new Promise(resolve => {
        confirmationResolver = resolve;
    });
}

function settleConfirmation(result) {
    const resolve = confirmationResolver;

    confirmationResolver = null;
    closeDialog($("confirmDialog"));

    resolve?.(result);
}

function celebrateDialog({
    title,
    message,
    rewards = [],
    symbol = "✦"
}) {
    /*
      Avoid stacking celebrations above an editor.
      The durable activity feed still records the outcome.
    */
    if (
        document.querySelector(
            "dialog[open]:not(#celebrationDialog)"
        )
    ) {
        toast(`${title}: ${message}`, { type: "success" });
        return;
    }

    setText("celebrationHeading", title);
    setText("celebrationMessage", message);
    setText("celebrationSymbol", symbol);

    replace(
        "celebrationRewards",
        rewards.map(item => element("li", item))
    );

    openDialog("celebrationDialog");

    celebrate({ host: $("celebrationDialog") });
}

/* -------------------- ROUTING -------------------- */

export function navigate(route, { updateHash = true } = {}) {
    currentRoute = ROUTES.has(route) ? route : "dashboard";

    document.querySelectorAll("[data-page]").forEach(page => {
        page.hidden = page.dataset.page !== currentRoute;
    });

    document.querySelectorAll("[data-route]").forEach(link => {
        if (link.dataset.route === currentRoute) {
            link.setAttribute("aria-current", "page");
        } else {
            link.removeAttribute("aria-current");
        }
    });

    closeDialog($("navigationDialog"));

    if (currentRoute !== "focus") {
        document.body.classList.remove("deep-work");
        stopAmbient();
    }

    if (updateHash && location.hash !== `#${currentRoute}`) {
        location.hash = currentRoute;
    }

    renderCurrentPage();
}

function routeFromHash() {
    return location.hash.slice(1) || "dashboard";
}

/* -------------------- APPEARANCE -------------------- */

function applyAppearance() {
    const state = getState();
    const settings = state.settings;
    const root = document.documentElement;

    root.dataset.theme =
        settings.theme;

    root.dataset.density = settings.density;
    root.dataset.font = settings.font;
    root.dataset.cardStyle = settings.cardStyle;

    /*
      The custom accent currently applies to System Blue only.
      Named themes retain their own accent tokens.
    */
    if (root.dataset.theme === "system-blue") {
        const hex = settings.accent;

        root.style.setProperty("--accent", hex);

        const channels = [
            hex.slice(1, 3),
            hex.slice(3, 5),
            hex.slice(5, 7)
        ].map(value => parseInt(value, 16));

        root.style.setProperty(
            "--accent-rgb",
            channels.join(", ")
        );
    } else {
        root.style.removeProperty("--accent");
        root.style.removeProperty("--accent-rgb");
    }

    const soundButton = document.querySelector(
        '[data-action="toggle-sound"]'
    );

    soundButton?.setAttribute(
        "aria-pressed",
        String(settings.sfx)
    );
}

/* -------------------- GLOBAL HEADER -------------------- */

function renderHeader() {
    const state = getState();

    setText("sidebarPlayerName", state.profile.name);

    const summary = getTodayQuestSummary();

    setText(
        "questNavCount",
        summary.total - summary.completed
    );
}

function initials(name) {
    return name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map(part => part[0] || "")
        .join("")
        .toUpperCase();
}

/* -------------------- DASHBOARD -------------------- */

function renderDashboard() {
    const state = getState();

    const summary = getTodayQuestSummary();
    const streak = getStreakSummary();
    const focus = getFocusSummary();

    const date = trackingDate();

    setText("todayDate", readableDate(date));

    setText(
        "dashboardHeading",
        `Welcome back, ${state.profile.name}.`
    );

    setText(
        "mandatorySummary",
        summary.mandatoryRemaining
            ? `${summary.mandatoryRemaining} mandatory objective(s) remain.`
            : "No mandatory objectives remain."
    );

    setText(
        "dailyCompletionText",
        `${summary.completed} of ${summary.total} quests completed`
    );

    setMeter(
        "dailyCompletionProgress",
        summary.completed,
        Math.max(1, summary.total)
    );

    setText("dashboardStreak", `${streak.current} days`);
    setText("dashboardBestStreak", `Best: ${streak.best} days`);

    setText("dashboardFocus", `${focus.minutes} min`);
    setText("dashboardFocusSessions", `${focus.sessions} sessions`);

    replace(
        "priorityQuestList",
        summary.priorities.map(renderQuestCard)
    );

    show("priorityEmpty", summary.priorities.length === 0);

    const recent = [...state.activity]
        .reverse()
        .slice(0, 8);

    replace("recentActivityList", recent.map(event => {
        const item = element("li");

        item.append(
            element("span", event.type.replaceAll(".", " · ")),
            element("time", readableDate(event.trackingDate))
        );

        return item;
    }));

    show("recentActivityEmpty", recent.length === 0);
}

/* -------------------- QUEST CARDS -------------------- */

function renderQuestCard(quest) {
    const card = template("questCardTemplate");

    card.dataset.id = quest.id;
    card.dataset.status = quest.completed ? "completed" : "pending";

    card.classList.toggle("is-mandatory", quest.mandatory);
    card.classList.toggle("is-paused", quest.paused);
    card.classList.toggle("is-archived", quest.archived);

    slot(card, "icon", quest.icon);
    slot(card, "title", quest.title);
    slot(card, "description", quest.description);
    slot(card, "cue", quest.cue);

    const badges = [
        badge(quest.frequency),
        badge(quest.timeBlock)
    ];

    if (quest.mandatory) {
        badges.push(badge("Mandatory", "badge-danger"));
    }

    if (quest.completed) {
        badges.push(badge("Completed", "badge-success"));
    }

    slot(card, "badges").replaceChildren(...badges);

    const priority = card.querySelector(
        '[data-action="toggle-priority"]'
    );

    priority.setAttribute(
        "aria-pressed",
        String(quest.priority)
    );

    priority.textContent = quest.priority ? "★" : "☆";

    const checklist = slot(card, "checklist");

    checklist.replaceChildren(
        ...quest.checklist.map(step => {
            const label = element("label");
            const input = element("input");

            input.type = "checkbox";
            input.checked = quest.checklistDone.includes(step.id);
            input.disabled = quest.completed;

            input.dataset.action = "checklist-step";
            input.dataset.stepId = step.id;

            label.append(input, element("span", step.title));

            return label;
        })
    );

    slot(
        card,
        "progressText",
        `${number(quest.progress)} / ${number(quest.target)} ${quest.unit}`
    );

    const progress = slot(card, "progress");

    progress.max = quest.target;
    progress.value = quest.progress;

    const blocked =
        quest.completed ||
        quest.archived ||
        quest.paused ||
        !quest.scheduled;

    disableAction(
        card,
        "complete-quest",
        blocked,
        quest.completed ? "Completed" : "Complete"
    );

    disableAction(card, "log-progress", blocked);

    const focusButton = card.querySelector(
        '[data-action="start-quest-focus"]'
    );

    focusButton.hidden = quest.type !== "timer";
    focusButton.disabled = blocked;

    const pause = card.querySelector('[data-action="pause-quest"]');
    const archive = card.querySelector('[data-action="archive-quest"]');

    pause.textContent = quest.paused ? "Resume" : "Pause";
    archive.textContent = quest.archived ? "Restore" : "Archive";

    return card;
}

function renderQuests() {
    const quests = selectQuests({
        search: $("questSearch").value,
        status: $("questStatusFilter").value,
        sort: $("questSort").value
    });

    replace("questList", quests.map(renderQuestCard));

    setText("questResultsCount", `${quests.length} quests`);
    show("questsEmpty", quests.length === 0);
}

/* -------------------- FOCUS -------------------- */

export function renderFocusTimer(view = getFocusView()) {
    setText("focusTimer", view.display);

    $("focusTimer").setAttribute(
        "aria-label",
        `${view.display} remaining`
    );

    setText(
        "focusPhase",
        view.status === "idle"
            ? "Ready to focus"
            : `${view.phase} · ${view.status}`
    );

    const root = $("page-focus");

    const start = root.querySelector('[data-action="focus-start"]');
    const pause = root.querySelector('[data-action="focus-pause"]');
    const skip = root.querySelector('[data-action="focus-skip-break"]');

    start.textContent = view.canResume ? "Resume" : "Start";
    start.disabled = !(view.canStart || view.canResume);

    pause.disabled = !view.canPause;
    skip.hidden = !view.canSkipBreak;

    root.querySelector(".focus-panel")
        .classList.toggle("is-break", view.phase === "break");
}

function renderFocus() {
    renderFocusTimer();

    const history = getFocusHistory().slice(0, 30);

    replace("focusHistoryList", history.map(session => {
        const row = element("li");

        row.append(
            element(
                "span",
                `${session.status} · ${session.elapsedMinutes} min · ` +
                readableDate(session.trackingDate)
            )
        );

        if (session.questCredit?.status === "blocked") {
            row.append(
                element(
                    "p",
                    session.questCredit.message,
                    "helper-text"
                ),
                actionButton(
                    "Retry quest credit",
                    "retry-focus-credit",
                    session.id
                )
            );
        }

        return row;
    }));

    show("focusHistoryEmpty", history.length === 0);
}

/* -------------------- JOURNAL -------------------- */

function renderJournal() {
    const entries = selectJournalEntries({
        search: $("journalSearch").value,
        month: $("journalMonth").value
    });

    replace("journalList", entries.map(entry => {
        const card = template("journalCardTemplate");

        card.dataset.id = entry.id;

        const date = slot(card, "date", readableDate(entry.date));
        date.dateTime = entry.date;

        slot(
            card,
            "mood",
            `${entry.moodLabel} · Energy: ${entry.energy ?? "—"}/5`
        );

        const reflections = slot(card, "reflection");

        const fields = [
            ["Sleep", entry.sleep === null ? "" : `${entry.sleep} hours`],
            ["Win", entry.win],
            ["Blocker", entry.blocker],
            ["Gratitude", entry.gratitude],
            ["Next step", entry.nextStep]
        ];

        for (const [label, value] of fields) {
            if (!value) continue;

            const group = element("div");

            group.append(
                element("dt", label),
                element("dd", value)
            );

            reflections.appendChild(group);
        }

        return card;
    }));

    show("journalEmpty", entries.length === 0);
}

/* -------------------- ANALYTICS / SVG CHARTS -------------------- */

function metric(label, value, detail = "") {
    const card = element("article", "", "metric-card");

    card.append(
        element("p", label),
        element("h2", value),
        element("span", detail)
    );

    return card;
}

function svgNode(tag, attributes = {}) {
    const node = document.createElementNS(
        "http://www.w3.org/2000/svg",
        tag
    );

    for (const [name, value] of Object.entries(attributes)) {
        node.setAttribute(name, String(value));
    }

    return node;
}

function drawBars(container, values) {
    if (!container) return;

    container.replaceChildren();

    if (!values.length) return;

    const width = 520;
    const rowHeight = 32;
    const height = values.length * rowHeight + 12;

    const max = Math.max(
        1,
        ...values.map(item => Number(item.value) || 0)
    );

    const svg = svgNode("svg", {
        viewBox: `0 0 ${width} ${height}`,
        role: "img",
        "aria-label": values.map(
            item => `${item.label}: ${item.value}`
        ).join("; ")
    });

    values.forEach((item, index) => {
        const y = index * rowHeight + 8;

        const label = svgNode("text", {
            x: 0,
            y: y + 13,
            class: "chart-axis-label"
        });

        label.textContent = item.label;

        const bar = svgNode("rect", {
            x: 90,
            y,
            width: Math.max(0, (item.value / max) * 340),
            height: 17,
            rx: 4,
            class: "chart-bar"
        });

        const amount = svgNode("text", {
            x: 442,
            y: y + 13,
            class: "chart-axis-label"
        });

        amount.textContent = number(item.value);

        svg.append(label, bar, amount);
    });

    container.appendChild(svg);
}

function renderAnalytics() {
    const selection = $("analyticsRange").value;
    const report = getAnalyticsReport(selection);
    const data = report.metrics;

    replace("analyticsMetrics", [
        metric("Quest completions", data.questCompletions),
        metric("Focus", `${number(data.focusMinutes)} min`),
        metric("Perfect days", data.perfectDays),
        metric("Best streak", data.lifetimeBestStreak, "Lifetime")
    ]);

    const calendar = getConsistencyCalendar();

    replace("heatmap", calendar.cells.map(cell => {
        const node = element("span", "", "heat-cell");

        if (cell.placeholder) {
            node.classList.add("is-placeholder");
            node.setAttribute("aria-hidden", "true");
            return node;
        }

        node.classList.add(`level-${cell.level}`);

        const statusClasses = {
            rest: "is-rest",
            frozen: "is-frozen",
            shielded: "is-frozen",
            recovered: "is-rest",
            missed: "is-missed"
        };

        if (statusClasses[cell.status]) {
            node.classList.add(statusClasses[cell.status]);
        }

        const label =
            `${cell.date}: ${cell.completed} completion(s), ${cell.status}`;

        node.title = label;
        node.setAttribute("aria-label", label);
        node.setAttribute("role", "img");

        if (cell.isToday) node.setAttribute("aria-current", "date");

        return node;
    }));

    setText(
        "heatmapSummary",
        `${calendar.activeDays} days with recorded quest completions.`
    );

    /*
      Aggregate daily XP into at most 12 chart buckets.
      The full-resolution data remains in CSV.
    */
    const bucketSize = Math.max(
        1,
        Math.ceil(report.daily.length / 12)
    );

    const xpBuckets = [];

    for (let index = 0; index < report.daily.length; index += bucketSize) {
        const rows = report.daily.slice(index, index + bucketSize);

        xpBuckets.push({
            label: rows[0].date.slice(5),
            value: rows.reduce((sum, row) => sum + row.xp, 0)
        });
    }

    drawBars($("xpTrendChart"), xpBuckets);

    setText(
        "xpTrendSummary",
        `${number(data.xpEarned)} XP earned in the selected period.`
    );

    drawBars(
        $("statGrowthChart"),
        report.statGains.map(item => ({
            label: item.stat.toUpperCase(),
            value: item.gain
        }))
    );

    setText(
        "statGrowthHeading",
        "Recorded quest stat gains"
    );

    setText(
        "statGrowthSummary",
        "Includes quest-awarded stat gains, not a full history of manual allocations."
    );

    replace("habitPerformanceBody", report.quests.map(quest => {
        const row = element("tr");

        row.append(
            element("td", quest.title),
            element("td", quest.completed),
            element("td", quest.scheduled),
            element("td", `${quest.completionRate}%`)
        );

        return row;
    }));

    replace(
        "insightList",
        report.insights.map(insight =>
            element("li", insight.message)
        )
    );

    show("insightsEmpty", report.insights.length === 0);
}

/* -------------------- DIALOG PREPARATION -------------------- */

function prepareDialog(id) {
    if (id === "settingsDialog") fillSettings();
    if (id === "dayReviewDialog") renderDayReview();
}

function openQuestEditor(id = null) {
    const quest = id
        ? getState().quests.find(item => item.id === id)
        : null;

    if (id && !quest) throw new Error("Quest not found.");

    $("questForm").reset();

    const values = quest || {
        id: "",
        title: "",
        description: "",
        type: "checkbox",
        target: 1,
        unit: "",
        frequency: "daily",
        startDate: trackingDate(),
        endDate: "",
        interval: 2,
        timeBlock: "anytime",
        customBlock: "",
        tags: [],
        icon: "☑",
        reminder: "",
        cue: "",
        mandatory: false,
        priority: false
    };

    const mappings = {
        questId: "id",
        questTitle: "title",
        questDescription: "description",
        questType: "type",
        questTarget: "target",
        questUnit: "unit",
        questFrequency: "frequency",
        questStartDate: "startDate",
        questEndDate: "endDate",
        questInterval: "interval",
        questTimeBlock: "timeBlock",
        questCustomBlock: "customBlock",
        questIcon: "icon",
        questReminder: "reminder",
        questHabitCue: "cue"
    };

    for (const [inputId, key] of Object.entries(mappings)) {
        $(inputId).value = values[key] ?? "";
    }

    $("questTags").value = values.tags.join(", ");

    $("questMandatory").checked = values.mandatory;
    $("questPriority").checked = values.priority;

    $("questForm").querySelectorAll('[name="weekdays"]').forEach(input => {
        input.checked = (values.weekdays || []).includes(Number(input.value));
    });

    setText("questDialogHeading", id ? "Edit quest" : "Create quest");
    show("questFormError", false);

    openDialog("questDialog");
}

function fillProfile() {
    const profile = getState().profile;

    $("profileName").value = profile.name;
}

function fillSettings() {
    const settings = getState().settings;
    const form = $("settingsForm");

    for (const [key, value] of Object.entries(settings)) {
        const input = form.elements.namedItem(key);

        if (!input || !("value" in input)) continue;

        if (input.type === "checkbox") {
            input.checked = value;
        } else {
            input.value = value;
        }
    }

    setText(
        "storageDetails",
        `${new Blob([JSON.stringify(getState())]).size.toLocaleString()} bytes of serialized progress. Backups include journal text.`
    );
}

function renderDayReview() {
    const review = getDayReview();

    setText(
        "dayReviewSummary",
        `${review.completed.length}/${review.required.length} due obligations completed.`
    );

    replace(
        "dayReviewIncompleteList",
        review.incompleteMandatory.map(item =>
            element("li", item.title)
        )
    );

    setText(
        "dayReviewOutcome",
        review.evaluated
            ? `Today is already evaluated: ${review.status}.`
            : "Evaluation locks further logging for today."
    );

    const button = document.querySelector(
        '[data-action="evaluate-day"]'
    );

    button.disabled = review.evaluated;
}

/* -------------------- POST-ACTION ENGINE SYNC -------------------- */

/*
  This is an explicit action pipeline, not a store subscriber.
  Subscribers only schedule rendering.
*/

export function synchronizeAfterAction() {
    captureTodaySchedule();

    return {};
}

/* -------------------- FORM HANDLERS -------------------- */

async function handleFormSubmit(event) {
    const form = event.target;

    if (!(form instanceof HTMLFormElement)) return;

    const knownForms = new Set([
        "questForm",
        "progressForm",
        "journalForm",
        "profileForm",
        "settingsForm",
        "onboardingForm",
        "confirmForm"
    ]);

    if (!knownForms.has(form.getAttribute("id"))) return;

    event.preventDefault();

    try {
        if (form.getAttribute("id") === "confirmForm") {
            const expected = $("confirmText").dataset.expected;

            if (expected && $("confirmText").value !== expected) {
                setText("confirmError", `Type ${expected} exactly.`);
                show("confirmError");
                return;
            }

            settleConfirmation(true);
            return;
        }

        const data = formObject(form);

        if (form.getAttribute("id") === "questForm") {
            show("questFormError", false);

            data.weekdays = new FormData(form).getAll("weekdays");
            data.mandatory = $("questMandatory").checked;
            data.priority = $("questPriority").checked;

            const editing = Boolean(data.id);

            let savedId;

            if (editing) {
                editQuest(data.id, data);
                savedId = data.id;
            } else {
                savedId = createQuest(data);
            }

            const savedQuest = getState().quests.find(
                quest => quest.id === savedId
            );

            if (!savedQuest) {
                throw new Error(
                    "The save finished without returning a stored quest."
                );
            }

            try {
                captureTodaySchedule();
            } catch (error) {
                console.error(
                    "[AWAKENED] Quest saved, but schedule refresh failed:",
                    error
                );

                toast(
                    "Quest saved, but today's schedule could not refresh.",
                    { type: "danger" }
                );
            }

            closeDialog($("questDialog"));

            $("questSearch").value = "";
            $("questStatusFilter").value = "all";
            $("questSort").value = "manual";

            navigate("quests");
            renderQuests();

            toast(
                `${editing ? "Updated" : "Created"}: ${savedQuest.title}`,
                { type: "success" }
            );
        }

        if (form.getAttribute("id") === "progressForm") {
            const result = logQuestProgress(
                data.questId,
                Number(data.amount),
                { date: data.date, note: data.note }
            );

            closeDialog($("progressDialog"));
            handleQuestResult(result, null);
        }

        if (form.getAttribute("id") === "journalForm") {
            saveJournalEntry(data);
            closeDialog($("journalDialog"));
            toast("Reflection saved.", { type: "success" });
        }

        if (form.getAttribute("id") === "profileForm") {
            updateState("profile:update", draft => {
                draft.profile.name = data.name.trim();
            });

            closeDialog($("profileDialog"));
            toast("Identity updated.");
        }

        if (form.getAttribute("id") === "settingsForm") {
            const changes = {};

            for (const [key, current] of Object.entries(getState().settings)) {
                const input = form.elements.namedItem(key);

                if (!input || !("value" in input)) continue;

                changes[key] =
                    typeof current === "boolean"
                        ? input.checked
                        : typeof current === "number"
                            ? Number(input.value)
                            : input.value;
            }

            /*
              A boundary change needs a migration policy.
              Do not allow an unsafe live change yet.
            */
            if (changes.dayStart !== getState().settings.dayStart) {
                throw new Error(
                    "Changing the tracking-day boundary is not enabled yet; it needs period migration."
                );
            }

            updateState("settings:update", draft => {
                Object.assign(draft.settings, changes);
            });

            closeDialog($("settingsDialog"));
            toast("Settings saved.");
        }

        if (form.getAttribute("id") === "onboardingForm") {
            updateState("onboarding:complete", draft => {
                draft.profile.name = data.name.trim();
                draft.meta.onboardingComplete = true;
            });

            captureTodaySchedule();

            closeDialog($("onboardingDialog"));
            toast("Welcome! Start tracking your first habit.", {
                type: "success"
            });
        }

        scheduleRender();
    } catch (error) {
        console.error(
            `[AWAKENED] Form submission failed: ${form.getAttribute("id")}`,
            error
        );

        const errorIds = {
            questForm: "questFormError",
            progressForm: "progressFormError",
            settingsForm: "settingsFormError",
            onboardingForm: "onboardingError"
        };

        const errorId = errorIds[form.getAttribute("id")];

        if (errorId) {
            setText(errorId, error.message);
            show(errorId);
        }

        toast(error.message, { type: "danger" });
    }
}

/* -------------------- QUEST RESULT FEEDBACK -------------------- */

function handleQuestResult(result, card) {
    if (result.completed) {
        playSound("complete");
        haptic("success");
        speakSystem("complete");

        if (card) {
            flashCompletion(card);
        }

        toast("Quest completed.", {
            type: "success",

            undo: () => {
                undoLastQuestLog(result.questId);
                synchronizeAfterAction();
            }
        });
    } else {
        playSound("progress");
        toast("Progress recorded.");
    }

    synchronizeAfterAction();
}

/* -------------------- ACTION HANDLERS -------------------- */

async function handleAction(event) {
    const opener = event.target.closest("[data-open-dialog]");

    if (opener) {
        event.preventDefault();

        try {
            openDialog(opener.dataset.openDialog);
        } catch (error) {
            toast(error.message, { type: "danger" });
        }

        return;
    }

    const closer = event.target.closest("[data-close-dialog]");

    if (closer) {
        closeDialog(closer.closest("dialog"));
        return;
    }

    const routeLink = event.target.closest("a[data-route]");

    if (routeLink) {
        event.preventDefault();
        navigate(routeLink.dataset.route);
        return;
    }

    const button = event.target.closest("[data-action]");

    if (!button || button.disabled) return;

    const action = button.dataset.action;

    if ([
        "checklist-step",
        "recovery-step",
        "toast-undo",
        "dismiss-toast"
    ].includes(action)) {
        return;
    }

    const owner = button.closest("[data-id]");
    const id = button.dataset.id || owner?.dataset.id;

    try {
        /*
          Do not delay the business action while waiting for audio.
        */
        void unlockAudio();

        switch (action) {
            case "new-quest":
                openQuestEditor();
                break;

            case "edit-quest":
                openQuestEditor(id);
                break;

            case "complete-quest": {
                const result = completeQuest(id);
                handleQuestResult(result, button.closest(".quest-card"));
                break;
            }

            case "log-progress":
                $("progressForm").reset();
                $("progressQuestId").value = id;
                $("progressDate").value = trackingDate();

                setText(
                    "progressQuestTitle",
                    getState().quests.find(item => item.id === id)?.title
                );

                show("progressFormError", false);
                openDialog("progressDialog");
                break;

            case "undo-quest":
                undoLastQuestLog(id);
                synchronizeAfterAction();
                toast("Last quest log reversed.");
                break;

            case "toggle-priority": {
                const quest = getState().quests.find(item => item.id === id);
                setQuestPriority(id, !quest.priority);
                break;
            }

            case "pause-quest": {
                const quest = getState().quests.find(item => item.id === id);
                setQuestPaused(id, !quest.paused);
                captureTodaySchedule();
                break;
            }

            case "archive-quest": {
                const quest = getState().quests.find(item => item.id === id);
                setQuestArchived(id, !quest.archived);
                captureTodaySchedule();
                break;
            }

            case "delete-quest":
                if (await confirmAction({
                    title: "Delete quest?",
                    message: "Remove this quest definition? Historical activity remains.",
                    submitLabel: "Delete quest"
                })) {
                    deleteQuest(id);
                    captureTodaySchedule();
                }
                break;

            case "move-quest-up":
                moveQuest(id, "up");
                break;

            case "move-quest-down":
                moveQuest(id, "down");
                break;

            case "skip-quest":
                openDialog("restDialog");
                $("restQuestId").value = id;
                break;

            case "generate-bonus-quest":
                createBonusQuest();
                captureTodaySchedule();
                toast("Side quest created.");
                break;

            
            case "new-journal-entry":
                openJournalEditor();
                break;

            case "edit-journal-entry":
                openJournalEditor(id);
                break;

            case "delete-journal-entry":
                if (await confirmAction({
                    title: "Delete reflection?",
                    message: "This removes the journal entry from this application.",
                    submitLabel: "Delete entry"
                })) {
                    deleteJournalEntry(id);
                }
                break;

            case "start-quest-focus":
                navigate("focus");
                startFocus({ linkedQuestId: id });
                break;

            case "focus-start": {
                const view = getFocusView();

                if (view.canResume) {
                    resumeFocus();
                } else {
                    saveFocusControls();
                    startFocus({
                        linkedQuestId: $("focusLinkedQuest").value || null
                    });
                }

                if (getState().focus.ambient !== "off") {
                    await startAmbient();
                }
                break;
            }

            case "focus-pause":
                pauseFocus();
                stopAmbient();
                break;

            case "focus-reset":
                if (await confirmAction({
                    title: "Reset timer?",
                    message: "Unfinished focus time is recorded as cancelled and receives no completion credit.",
                    submitLabel: "Reset"
                })) {
                    resetFocus({ confirmed: true });
                    stopAmbient();
                }
                break;

            case "focus-skip-break":
                skipBreak();
                stopAmbient();
                break;

            case "toggle-deep-work": {
                const enabled = document.body.classList.toggle("deep-work");

                button.setAttribute("aria-pressed", String(enabled));
                button.textContent = enabled ? "Exit deep work" : "Deep work view";
                break;
            }

            case "evaluate-day":
                if (await confirmAction({
                    title: "Finish and lock today?",
                    message: "Further habit logging for this tracking day will be locked.",
                    submitLabel: "Evaluate"
                })) {
                    reconcileFocus();

                    const result = evaluateToday({ confirmed: true });

                    renderDayReview();

                    toast(`Day evaluated: ${result.status}.`);
                }
                break;

            case "toggle-sound":
                updateState("settings:toggle-sound", draft => {
                    draft.settings.sfx = !draft.settings.sfx;
                });
                playSound("progress");
                break;

            case "export-json":
                download(
                    serializeBackup(),
                    `awakened-backup-${trackingDate()}.json`,
                    "application/json"
                );
                break;

            case "export-csv":
                download(
                    "\uFEFF" + createAnalyticsCsv("365"),
                    `awakened-report-${trackingDate()}.csv`,
                    "text/csv;charset=utf-8"
                );
                break;

            case "choose-import":
                $("backupFileInput").click();
                break;

            case "request-reset":
                if (await confirmAction({
                    title: "Delete local progress?",
                    message: "This resets the application. Export a backup first.",
                    typed: "RESET AWAKENED",
                    submitLabel: "Reset local data"
                })) {
                    resetStore("RESET AWAKENED");
                    closeAllDialogs();
                    showOnboarding();
                }
                break;

            case "reload-stored-state":
                reloadFromStorage();
                toast("Latest stored progress loaded.");
                break;

            case "request-notifications":
                await checkNotifications();
                break;

            case "install-app":
                if (pendingInstallPrompt) {
                    await pendingInstallPrompt.prompt();
                    pendingInstallPrompt = null;
                    show("installAppButton", false);
                }
                break;

            default:
                return;
        }

        scheduleRender();
    } catch (error) {
        toast(error.message, { type: "danger" });
    }
}

/* -------------------- CHANGE HANDLERS -------------------- */

function saveFocusControls() {
    configureFocus({
        preset: $("focusPreset").value,
        focusMinutes: $("focusMinutes").value,
        breakMinutes: $("breakMinutes").value,
        ambient: $("focusAmbient").value,
        volume: $("ambientVolume").value,
        autoBreak: $("focusAutoBreak").checked
    });
}

function handleChange(event) {
    const input = event.target;

    try {
        if (input.dataset.action === "checklist-step") {
            const questId = input.closest("[data-id]").dataset.id;

            setChecklistStep(
                questId,
                input.dataset.stepId,
                input.checked
            );
        }

        if (input.dataset.action === "recovery-step") {
            setRecoveryStep(
                input.dataset.id,
                input.dataset.stepId,
                input.checked
            );
        }

        if ([
            "questStatusFilter",
            "questSort"
        ].includes(input.id)) {
            renderQuests();
        }

        if (input.id === "journalMonth") renderJournal();
        if (input.id === "analyticsRange") renderAnalytics();

        if ([
            "focusPreset",
            "focusMinutes",
            "breakMinutes",
            "focusAmbient",
            "ambientVolume",
            "focusAutoBreak"
        ].includes(input.id)) {
            show(
                "customFocusFields",
                $("focusPreset").value === "custom"
            );

            saveFocusControls();

            if (input.id === "focusAmbient") {
                stopAmbient();
            }
        }
    } catch (error) {
        toast(error.message, { type: "danger" });
    }
}

/* -------------------- FILES / INSTALL / NOTIFICATIONS -------------------- */

function download(content, filename, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const link = element("a");

    link.href = url;
    link.download = filename;

    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function importFile(event) {
    const file = event.target.files?.[0];

    event.target.value = "";

    if (!file) return;

    try {
        if (file.size > 20000000) {
            throw new Error("Backup is too large for this importer.");
        }

        const content = await file.text();
        const preview = validateBackup(content);

        if (await confirmAction({
            title: "Replace current progress?",
            message:
                `Import ${preview.profile.name}'s backup: ` +
                `${preview.quests.length} quests, ` +
                `${preview.journal.length} journal entries.`,

            details: "Existing local state will be replaced. Export it first if needed.",
            submitLabel: "Import backup"
        })) {
            restoreBackup(content);
            closeAllDialogs();
            toast("Backup imported.", { type: "success" });
        }
    } catch (error) {
        toast(error.message, { type: "danger" });
    }
}

async function checkNotifications() {
    if (!("Notification" in window)) {
        setText(
            "notificationSupportStatus",
            "Browser notifications are unavailable in this environment."
        );
        return;
    }

    const permission = await Notification.requestPermission();

    setText(
        "notificationSupportStatus",
        `Permission: ${permission}. Scheduled and closed-app delivery are not configured yet.`
    );
}

/* -------------------- ONBOARDING -------------------- */

function showOnboarding() {
    $("onboardingForm").reset();
    $("onboardingName").value = getState().profile.name;
    show("onboardingError", false);
    openDialog("onboardingDialog");
}

/* -------------------- RENDER PIPELINE -------------------- */

function renderCurrentPage() {
    switch (currentRoute) {
        case "dashboard": renderDashboard(); break;
        case "quests": renderQuests(); break;
        case "focus": renderFocus(); break;
        case "journal": renderJournal(); break;
        case "analytics": renderAnalytics(); break;
    }
}

export function renderApp() {
    applyAppearance();
    renderHeader();
    renderCurrentPage();
}

function scheduleRender() {
    if (renderFrame !== null) return;

    renderFrame = requestAnimationFrame(() => {
        renderFrame = null;
        renderApp();
    });
}

/* -------------------- INITIALIZATION -------------------- */

export function initUI() {
    if (initialized) return destroyUI;

    initialized = true;
    controller = new AbortController();

    const options = { signal: controller.signal };
    $("questForm").addEventListener(
        "invalid",
        event => {
            const input = event.target;

            const label =
                input.labels?.[0]?.textContent?.trim() ||
                input.name ||
                "Quest field";

            setText(
                "questFormError",
                `${label}: ${input.validationMessage}`
            );

            show("questFormError", true);
        },
        {
            capture: true,
            signal: controller.signal
        }
    );

    document.addEventListener("click", handleAction, options);
    document.addEventListener("submit", handleFormSubmit, options);
    document.addEventListener("change", handleChange, options);

    $("backupFileInput").addEventListener("change", importFile, options);

    $("questSearch").addEventListener("input", renderQuests, options);
    $("journalSearch").addEventListener("input", renderJournal, options);

    $("questFilters").addEventListener("reset", () => {
        setTimeout(renderQuests, 0);
    }, options);

    window.addEventListener("hashchange", () => {
        navigate(routeFromHash(), { updateHash: false });
    }, options);

    $("confirmDialog").addEventListener("cancel", event => {
        event.preventDefault();
        settleConfirmation(false);
    }, options);

    $("confirmDialog").addEventListener("close", () => {
        if (confirmationResolver) settleConfirmation(false);
    }, options);

    document.addEventListener("keydown", event => {
        const target = event.target;

        const typing =
            target instanceof Element &&
            (
                target.matches("input, textarea, select") ||
                target.isContentEditable
            );

        if (
            typing ||
            event.ctrlKey ||
            event.metaKey ||
            event.altKey ||
            document.querySelector("dialog[open]")
        ) {
            return;
        }

        if (event.key.toLowerCase() === "n") {
            event.preventDefault();
            openQuestEditor();
        }

        if (event.key === "/") {
            event.preventDefault();
            navigate("quests");
            $("questSearch").focus();
        }
    }, options);

    window.addEventListener("beforeinstallprompt", event => {
        event.preventDefault();
        pendingInstallPrompt = event;
        show("installAppButton");
    }, options);

    window.addEventListener("appinstalled", () => {
        pendingInstallPrompt = null;
        show("installAppButton", false);

        setText("installStatus", "Application installed.");
    }, options);

    unsubscribeStore = subscribe(scheduleRender);

    unsubscribePersistence = subscribePersistence(status => {
        setText("saveStatus", status.message);

        if (status.mode === "conflict") {
            toast(
                `${status.message} Reload this page before editing.`,
                { type: "danger" }
            );
        }
    }, { immediate: true });

    const focus = getState().focus;

    $("focusPreset").value = focus.preset;
    $("focusMinutes").value = focus.focusMinutes;
    $("breakMinutes").value = focus.breakMinutes;
    $("focusAmbient").value = focus.ambient;
    $("ambientVolume").value = focus.volume;
    $("focusAutoBreak").checked = focus.autoBreak;

    show("customFocusFields", focus.preset === "custom");

    navigate(routeFromHash(), { updateHash: false });
    renderApp();

    if (!getState().meta.onboardingComplete) {
        showOnboarding();
    }

    return destroyUI;
}

export function destroyUI() {
    controller?.abort();
    controller = null;

    unsubscribeStore?.();
    unsubscribePersistence?.();

    unsubscribeStore = null;
    unsubscribePersistence = null;

    if (renderFrame !== null) {
        cancelAnimationFrame(renderFrame);
        renderFrame = null;
    }

    if (confirmationResolver) {
        settleConfirmation(false);
    }

    stopAmbient();

    initialized = false;
}