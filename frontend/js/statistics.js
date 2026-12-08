const statisticsEls = {
    message: document.getElementById("statistics-message"),
    projects: document.getElementById("project-statistics"),
    periodRows: document.getElementById("period-statistics-rows")
};

const statisticsCurrencyFormatter = new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: "EUR"
});

let statisticsRequestId = 0;

window.addEventListener("time-punches-changed", loadStatistics);
loadStatistics();

async function loadStatistics() {
    const requestId = ++statisticsRequestId;
    statisticsEls.message.textContent = "";
    const params = new URLSearchParams({
        today: getLocalDate()
    });

    try {
        const result = await getJson(`/api/statistics?${params}`);
        if (requestId !== statisticsRequestId) {
            return;
        }
        renderProjectStatistics(result.projects);
        renderPeriodStatistics(result.periods);
    } catch (error) {
        if (requestId === statisticsRequestId) {
            statisticsEls.message.textContent = `Unable to load statistics: ${error.message}`;
        }
    }
}

function renderProjectStatistics(projects) {
    statisticsEls.projects.replaceChildren();

    if (projects.length === 0) {
        const emptyMessage = document.createElement("p");
        emptyMessage.textContent = "No projects.";
        statisticsEls.projects.append(emptyMessage);
        return;
    }

    for (const project of projects) {
        const section = document.createElement("section");
        section.className = "project-statistics-group";
        const heading = document.createElement("h3");
        heading.textContent = project.projectName;
        const punchRange = document.createElement("p");
        punchRange.className = "project-statistics-range";
        punchRange.textContent = `Minimum punch: ${formatOptionalDuration(project.minDurationSeconds)} · Maximum punch: ${formatOptionalDuration(project.maxDurationSeconds)}`;

        const tableContainer = document.createElement("div");
        tableContainer.className = "table-container";
        const table = document.createElement("table");
        table.className = "entry-table statistics-table";
        const head = document.createElement("thead");
        const headerRow = document.createElement("tr");
        for (const title of ["Type", "Total time", "Total costs"]) {
            const cell = document.createElement("th");
            cell.scope = "col";
            cell.textContent = title;
            headerRow.append(cell);
        }
        head.append(headerRow);
        const body = document.createElement("tbody");
        const totalRow = document.createElement("tr");
        totalRow.className = "statistics-total-row";
        appendCell(totalRow, "Total");
        appendCell(totalRow, formatDuration(project.totalDurationSeconds));
        appendCell(totalRow, formatCost(project.totalCostCents));
        body.append(totalRow);
        for (const activity of project.activities) {
            const activityRow = document.createElement("tr");
            appendCell(activityRow, activity.activityName);
            appendCell(activityRow, formatDuration(activity.totalDurationSeconds));
            appendCell(activityRow, formatCost(activity.totalCostCents));
            body.append(activityRow);
        }
        table.append(head, body);
        tableContainer.append(table);
        section.append(heading, punchRange, tableContainer);
        statisticsEls.projects.append(section);
    }
}

function renderPeriodStatistics(periods) {
    const labels = {
        day: "Today",
        week: "Last 7 days",
        month: "Last 30 days"
    };
    const rows = periods.map(period => {
        const row = document.createElement("tr");
        appendCell(row, labels[period.name]);
        appendCell(row, formatDuration(period.totalDurationSeconds));
        appendCell(row, formatCost(period.totalCostCents));
        return row;
    });
    statisticsEls.periodRows.replaceChildren(...rows);
}

function appendCell(row, text) {
    const cell = document.createElement("td");
    cell.textContent = text;
    row.append(cell);
}

function formatDuration(seconds) {
    const totalMinutes = Math.floor(seconds / 60);
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
}

function formatOptionalDuration(seconds) {
    return seconds === null ? "—" : formatDuration(seconds);
}

function formatCost(costCents) {
    return statisticsCurrencyFormatter.format(costCents / 100);
}

function getLocalDate(date = new Date()) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}
