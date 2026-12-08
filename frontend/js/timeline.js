const els = {
    logout: document.getElementById("logout-button"),
    tabs: [...document.querySelectorAll("[role='tab']")],
    panels: [...document.querySelectorAll("[role='tabpanel']")],
    rows: document.getElementById("timeline-rows"),
    message: document.getElementById("timeline-message"),
    newPunchForm: document.getElementById("new-punch-form"),
    newPunchMessage: document.getElementById("new-punch-message"),
    newPunchDate: document.getElementById("new-punch-date"),
    manualTimeFields: document.getElementById("manual-time-fields"),
    newPunchProject: document.getElementById("new-punch-project"),
    newPunchActivity: document.getElementById("new-punch-activity"),
    newPunchPerson: document.getElementById("new-punch-person"),
    newPunchDescription: document.getElementById("new-punch-description"),
    punchActionButton: document.getElementById("punch-action-button"),
    punchEntryGrid: document.querySelector(".punch-entry-grid"),
    activeTimersSection: document.getElementById("active-timers-section"),
    activeTimers: document.getElementById("active-timers"),
    dialog: document.getElementById("edit-punch-dialog"),
    editForm: document.getElementById("edit-punch-form"),
    editMessage: document.getElementById("edit-punch-message"),
    project: document.getElementById("edit-punch-project"),
    activity: document.getElementById("edit-punch-activity"),
    person: document.getElementById("edit-punch-person"),
    date: document.getElementById("edit-punch-date"),
    startTime: document.getElementById("edit-punch-start"),
    endTime: document.getElementById("edit-punch-end"),
    description: document.getElementById("edit-punch-description"),
    saveButton: document.getElementById("save-punch-button"),
    cancelButton: document.getElementById("cancel-punch-edit")
};

const dateFormatter = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "UTC"
});
const currencyFormatter = new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "EUR"
});
const startedAtFormatter = new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short"
});
const TIMERS_STORAGE_KEY = "professionalpuncher.activeTimers";
const TIMER_ID_STORAGE_KEY = "professionalpuncher.nextTimerId";
let punches = [];
let currentPunchId = null;
let activeTimers = [];
let nextTimerId = 1;
const savingTimerIds = new Set();

els.newPunchDate.value = getLocalDate();
loadStoredTimers();
renderActiveTimers();
setInterval(updateTimerClocks, 1000);

for (const [index, tab] of els.tabs.entries()) {
    tab.addEventListener("click", () => selectTab(index));
    tab.addEventListener("keydown", event => {
        let nextIndex = index;
        if (event.key === "ArrowRight") {
            nextIndex = (index + 1) % els.tabs.length;
        } else if (event.key === "ArrowLeft") {
            nextIndex = (index - 1 + els.tabs.length) % els.tabs.length;
        } else if (event.key === "Home") {
            nextIndex = 0;
        } else if (event.key === "End") {
            nextIndex = els.tabs.length - 1;
        } else {
            return;
        }
        event.preventDefault();
        selectTab(nextIndex);
        els.tabs[nextIndex].focus();
    });
}

function selectTab(selectedIndex) {
    els.tabs.forEach((tab, index) => {
        const selected = index === selectedIndex;
        tab.setAttribute("aria-selected", String(selected));
        tab.tabIndex = selected ? 0 : -1;
        els.panels[index].hidden = !selected;
    });
}

els.logout.addEventListener("click", async () => {
    els.logout.disabled = true;
    try {
        await postJson("/api/auth/logout", {});
        window.location.href = "/";
    } catch (error) {
        els.message.textContent = error.message;
        els.logout.disabled = false;
    }
});

for (const modeInput of document.querySelectorAll("input[name='entryMode']")) {
    modeInput.addEventListener("change", () => setEntryMode(modeInput.value));
}
setEntryMode("timer");

function setEntryMode(mode) {
    const manual = mode === "manual";
    els.manualTimeFields.disabled = !manual;
    els.manualTimeFields.hidden = !manual;
    els.punchEntryGrid.dataset.entryMode = mode;
    els.punchActionButton.textContent = manual ? "Add punch" : "Start punch";
}

async function loadPunches() {
    els.message.textContent = "";
    try {
        const [punchResult, projectResult, activityResult, personResult] = await Promise.all([
            getJson("/api/punches"),
            getJson("/api/projects"),
            getJson("/api/activities"),
            getJson("/api/persons")
        ]);
        punches = punchResult.punches;
        populateOptions(els.newPunchProject, projectResult.projects, "name", "Select a project");
        populateOptions(els.newPunchActivity, activityResult.activities, "name", "Select an activity");
        populateOptions(els.newPunchPerson, personResult.persons, "name");
        const self = personResult.persons.find(person => person.isSelf);
        if (self) {
            els.newPunchPerson.value = String(self.id);
        }
        populateOptions(els.project, projectResult.projects, "name");
        populateOptions(els.activity, activityResult.activities, "name");
        populateOptions(els.person, personResult.persons, "name");
        renderPunches();
        renderActiveTimers();
        return true;
    } catch (error) {
        els.message.textContent = `Unable to load the timeline: ${error.message}`;
        return false;
    }
}

function populateOptions(select, items, labelKey, placeholder = null) {
    select.replaceChildren();
    if (placeholder) {
        const option = document.createElement("option");
        option.value = "";
        option.textContent = placeholder;
        option.disabled = true;
        option.selected = true;
        select.append(option);
    }

    for (const item of items) {
        const option = document.createElement("option");
        option.value = item.id;
        option.textContent = item[labelKey];
        select.append(option);
    }
}

function startTimer() {
    els.newPunchMessage.textContent = "";
    if (!els.newPunchForm.reportValidity()) {
        return;
    }

    const timer = {
        id: nextTimerId++,
        startedAt: Date.now(),
        projectId: Number(els.newPunchProject.value),
        projectName: els.newPunchProject.selectedOptions[0].textContent,
        activityId: Number(els.newPunchActivity.value),
        activityName: els.newPunchActivity.selectedOptions[0].textContent,
        personId: Number(els.newPunchPerson.value),
        personName: els.newPunchPerson.selectedOptions[0].textContent,
        description: els.newPunchDescription.value.trim()
    };

    activeTimers.push(timer);
    persistTimers();
    renderActiveTimers();
    els.newPunchMessage.textContent = "Timer started.";
}

els.newPunchForm.addEventListener("submit", async event => {
    event.preventDefault();
    els.newPunchMessage.textContent = "";
    if (els.punchEntryGrid.dataset.entryMode === "timer") {
        startTimer();
        return;
    }

    els.punchActionButton.disabled = true;
    const formData = new FormData(els.newPunchForm);

    try {
        const startTime = formData.get("startTime");
        const endTime = formData.get("endTime");
        if (startTime >= endTime) {
            els.newPunchMessage.textContent = "End time must be later than start time.";
            return;
        }

        await postJson("/api/punches", {
            projectId: Number(formData.get("projectId")),
            activityId: Number(formData.get("activityId")),
            personId: Number(formData.get("personId")),
            date: formData.get("date"),
            startTime,
            endTime,
            description: formData.get("description")
        });
        notifyStatisticsChanged();

        els.newPunchForm.reset();
        setEntryMode("timer");
        els.newPunchDate.value = getLocalDate();
        if (await loadPunches()) {
            els.newPunchMessage.textContent = "Time punch added.";
        }
    } catch (error) {
        els.newPunchMessage.textContent = error.message;
    } finally {
        els.punchActionButton.disabled = false;
    }
});

function loadStoredTimers() {
    activeTimers = JSON.parse(localStorage.getItem(TIMERS_STORAGE_KEY) || "[]");
    nextTimerId = Number(localStorage.getItem(TIMER_ID_STORAGE_KEY) || "1");
    for (const timer of activeTimers) {
        if (typeof timer.id !== "number") {
            timer.id = nextTimerId++;
        }
    }
    persistTimers();
}

function persistTimers() {
    localStorage.setItem(TIMERS_STORAGE_KEY, JSON.stringify(activeTimers));
    localStorage.setItem(TIMER_ID_STORAGE_KEY, String(nextTimerId));
}

function renderActiveTimers() {
    els.activeTimers.replaceChildren();
    els.activeTimersSection.hidden = activeTimers.length === 0;

    for (const timer of activeTimers) {
        const entry = document.createElement("article");
        entry.className = "active-timer";

        const details = document.createElement("div");
        details.className = "active-timer-details";
        const selection = document.createElement("span");
        selection.className = "active-timer-selection";
        selection.textContent = `${timer.projectName} · ${timer.activityName} · ${timer.personName}`;
        const started = document.createElement("span");
        started.className = "active-timer-started";
        started.textContent = `Started ${startedAtFormatter.format(new Date(timer.startedAt))}`;
        const elapsed = document.createElement("span");
        elapsed.className = "active-timer-elapsed";
        elapsed.dataset.timerId = timer.id;
        details.append(selection, started, elapsed);

        const action = document.createElement("button");
        action.type = "button";
        action.className = "as-input confirm active-timer-stop";
        action.textContent = "Stop punch";
        action.disabled = savingTimerIds.has(timer.id);
        action.addEventListener("click", () => stopTimer(timer.id));
        entry.append(details, action);
        els.activeTimers.append(entry);
    }

    updateTimerClocks();
}

function updateTimerClocks() {
    const now = Date.now();
    for (const timer of activeTimers) {
        const clock = els.activeTimers.querySelector(`[data-timer-id="${timer.id}"]`);
        if (clock) {
            clock.textContent = formatLiveDuration(now - timer.startedAt);
        }
    }
}

function formatLiveDuration(milliseconds) {
    const totalSeconds = Math.floor(milliseconds / 1000);
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

async function stopTimer(timerId) {
    const timer = activeTimers.find(entry => entry.id === timerId);
    if (!timer || savingTimerIds.has(timerId)) {
        return;
    }

    const timerPunches = splitTimerIntoPunches(timer, Date.now());
    if (timerPunches.length === 0) {
        els.newPunchMessage.textContent = "A punch must last at least one minute to be recorded.";
        return;
    }

    savingTimerIds.add(timerId);
    renderActiveTimers();
    let didSavePunch = false;
    try {
        for (const punch of timerPunches) {
            await postJson("/api/punches", punch);
            didSavePunch = true;
        }
        activeTimers = activeTimers.filter(entry => entry.id !== timerId);
        persistTimers();
        renderActiveTimers();
        if (await loadPunches()) {
            els.newPunchMessage.textContent = "Punch completed.";
        }
    } finally {
        if (didSavePunch) {
            notifyStatisticsChanged();
        }
        savingTimerIds.delete(timerId);
        renderActiveTimers();
    }
}

function splitTimerIntoPunches(timer, stopAt) {
    const punches = [];
    let cursor = timer.startedAt;

    while (cursor < stopAt) {
        const start = new Date(cursor);
        const date = getLocalDate(start);
        const nextMidnight = new Date(
            start.getFullYear(),
            start.getMonth(),
            start.getDate() + 1
        ).getTime();
        const segmentEnd = Math.min(stopAt, nextMidnight);
        const endsAtMidnight = segmentEnd === nextMidnight;
        const startTime = getLocalTime(start);
        const endTime = endsAtMidnight ? "23:59" : getLocalTime(new Date(segmentEnd));

        if (timeToMinutes(endTime) > timeToMinutes(startTime)) {
            punches.push({
                projectId: timer.projectId,
                activityId: timer.activityId,
                personId: timer.personId,
                date,
                startTime,
                endTime,
                description: timer.description
            });
        }
        cursor = segmentEnd;
    }

    return punches;
}

function timeToMinutes(value) {
    const [hours, minutes] = value.split(":").map(Number);
    return hours * 60 + minutes;
}

function getLocalDate(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

function getLocalTime(date) {
    const hours = String(date.getHours()).padStart(2, "0");
    const minutes = String(date.getMinutes()).padStart(2, "0");
    return `${hours}:${minutes}`;
}

function renderPunches() {
    els.rows.replaceChildren();
    if (punches.length === 0) {
        const row = document.createElement("tr");
        const cell = document.createElement("td");
        cell.colSpan = 6;
        cell.textContent = "No time punches yet.";
        row.append(cell);
        els.rows.append(row);
        return;
    }

    let previousDate = null;
    for (const punch of punches) {
        if (punch.date !== previousDate) {
            const dateRow = document.createElement("tr");
            dateRow.className = "timeline-date-row";
            const dateCell = document.createElement("td");
            dateCell.colSpan = 6;
            dateCell.textContent = formatDate(punch.date);
            dateRow.append(dateCell);
            els.rows.append(dateRow);
            previousDate = punch.date;
            renderPunch(punch, true);
            continue;
        }
        renderPunch(punch, false);
    }
}

function renderPunch(punch, isFirstOfDay) {
    const row = document.createElement("tr");
    row.className = "timeline-punch-row";
    if (isFirstOfDay) {
        row.classList.add("first-punch-of-day");
    }

    const trackCell = document.createElement("td");
    trackCell.className = "timeline-track-cell";
    trackCell.setAttribute("aria-hidden", "true");

    const timeCell = document.createElement("td");
    const summary = document.createElement("button");
    summary.type = "button";
    summary.className = "punch-summary";
    summary.setAttribute("aria-expanded", "false");
    summary.setAttribute("aria-label", `${punch.startTime} to ${punch.endTime}, ${formatDuration(punch.durationSeconds)}. Show details.`);
    const timeRange = document.createElement("span");
    timeRange.textContent = `${punch.startTime} - ${punch.endTime}`;
    const duration = document.createElement("span");
    duration.className = "punch-duration";
    duration.textContent = `(${formatDuration(punch.durationSeconds)})`;
    summary.append(timeRange, duration);
    timeCell.append(summary);

    const projectCell = document.createElement("td");
    projectCell.textContent = punch.projectName;
    const activityCell = document.createElement("td");
    activityCell.textContent = punch.activityName;
    const costCell = document.createElement("td");
    costCell.className = "punch-cost";
    costCell.textContent = currencyFormatter.format(punch.costCents / 100);
    const actionsCell = document.createElement("td");
    const actions = document.createElement("div");
    actions.className = "punch-actions";

    const editButton = document.createElement("button");
    editButton.type = "button";
    editButton.title = "Edit time punch";
    editButton.setAttribute("aria-label", `Edit time punch from ${punch.startTime} to ${punch.endTime}`);
    editButton.append(createIcon("icon-edit"));
    editButton.addEventListener("click", () => openEditDialog(punch));

    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.title = "Delete time punch";
    deleteButton.setAttribute("aria-label", `Delete time punch from ${punch.startTime} to ${punch.endTime}`);
    deleteButton.append(createIcon("icon-delete"));
    deleteButton.addEventListener("click", () => removePunch(punch));

    actions.append(editButton, deleteButton);
    actionsCell.append(actions);
    row.append(trackCell, timeCell, projectCell, activityCell, costCell, actionsCell);

    const detailsRow = document.createElement("tr");
    detailsRow.className = "timeline-details-row";
    detailsRow.hidden = true;
    const detailsCell = document.createElement("td");
    detailsCell.colSpan = 6;
    const details = document.createElement("dl");
    details.className = "timeline-details";
    appendDetail(details, "Person", punch.personName);
    appendDetail(details, "Description", punch.description || "No description");
    detailsCell.append(details);
    detailsRow.append(detailsCell);

    summary.addEventListener("click", event => {
        event.stopPropagation();
        toggleDetails(row, detailsRow, summary);
    });
    row.addEventListener("click", event => {
        if (event.target.closest("button")) return;
        toggleDetails(row, detailsRow, summary);
    });
    row.addEventListener("keydown", event => {
        if (event.target !== row || (event.key !== "Enter" && event.key !== " ")) return;
        event.preventDefault();
        toggleDetails(row, detailsRow, summary);
    });
    row.tabIndex = 0;
    row.setAttribute("aria-label", `${punch.startTime} to ${punch.endTime}, ${punch.projectName}, ${punch.activityName}`);

    els.rows.append(row, detailsRow);
}

function appendDetail(list, label, value) {
    const term = document.createElement("dt");
    term.textContent = label;
    const description = document.createElement("dd");
    description.textContent = value;
    list.append(term, description);
}

function toggleDetails(row, detailsRow, summary) {
    const expanded = detailsRow.hidden;
    detailsRow.hidden = !expanded;
    row.setAttribute("aria-expanded", String(expanded));
    if (summary) {
        summary.setAttribute("aria-expanded", String(expanded));
        summary.setAttribute("aria-label", `${summary.textContent.replace(/\s+/g, " ").trim()}. ${expanded ? "Hide" : "Show"} details.`);
    }
}

function formatDuration(durationSeconds) {
    const hours = Math.floor(durationSeconds / 3600);
    const minutes = Math.floor((durationSeconds % 3600) / 60);
    if (hours === 0) return `${minutes}m`;
    if (minutes === 0) return `${hours}h`;
    return `${hours}h ${minutes}m`;
}

function formatDate(value) {
    return dateFormatter.format(new Date(`${value}T00:00:00Z`));
}

function openEditDialog(punch) {
    currentPunchId = punch.id;
    els.editMessage.textContent = "";
    els.project.value = String(punch.projectId);
    els.activity.value = String(punch.activityId);
    els.person.value = String(punch.personId);
    els.date.value = punch.date;
    els.startTime.value = punch.startTime;
    els.endTime.value = punch.endTime;
    els.description.value = punch.description || "";
    els.dialog.showModal();
}

els.cancelButton.addEventListener("click", () => els.dialog.close());

els.editForm.addEventListener("submit", async event => {
    event.preventDefault();
    els.editMessage.textContent = "";
    els.saveButton.disabled = true;
    const formData = new FormData(els.editForm);

    try {
        await putJson(`/api/punches/${currentPunchId}`, {
            projectId: Number(formData.get("projectId")),
            activityId: Number(formData.get("activityId")),
            personId: Number(formData.get("personId")),
            date: formData.get("date"),
            startTime: formData.get("startTime"),
            endTime: formData.get("endTime"),
            description: formData.get("description")
        });
        notifyStatisticsChanged();
        els.dialog.close();
        await loadPunches();
    } catch (error) {
        els.editMessage.textContent = error.message;
    } finally {
        els.saveButton.disabled = false;
    }
});

async function removePunch(punch) {
    if (!window.confirm(`Delete the time punch from ${punch.startTime} to ${punch.endTime} on ${formatDate(punch.date)}?`)) {
        return;
    }
    try {
        await deleteJson(`/api/punches/${punch.id}`);
        notifyStatisticsChanged();
        await loadPunches();
    } catch (error) {
        els.message.textContent = error.message;
    }
}

function notifyStatisticsChanged() {
    window.dispatchEvent(new Event("time-punches-changed"));
}

loadPunches();
