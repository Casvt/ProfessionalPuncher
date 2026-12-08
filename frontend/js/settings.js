const logoutButton = document.getElementById("logout-button");
const settingsTabs = document.getElementById("tab-container");
const tabButtons = [...document.querySelectorAll("[role='tab']")];
const panels = [...document.querySelectorAll("[role='tabpanel']")];
const addProjectButton = document.getElementById("add-project-button");
const projectDialog = document.getElementById("project-dialog");
const projectForm = document.getElementById("project-form");
const projectFormHeading = document.getElementById("project-form-heading");
const projectName = document.getElementById("project-name");
const financialImpact = document.getElementById("financial-impact");
const projectSubmit = document.getElementById("project-submit");
const projectCancel = document.getElementById("project-cancel");
const projectFormMessage = document.getElementById("project-form-message");
const projectRows = document.getElementById("project-rows");
const projectsMessage = document.getElementById("projects-message");
const addActivityButton = document.getElementById("add-activity-button");
const activityDialog = document.getElementById("activity-dialog");
const activityForm = document.getElementById("activity-form");
const activityFormHeading = document.getElementById("activity-form-heading");
const activityName = document.getElementById("activity-name");
const hourlyRate = document.getElementById("hourly-rate");
const activitySubmit = document.getElementById("activity-submit");
const activityCancel = document.getElementById("activity-cancel");
const activityFormMessage = document.getElementById("activity-form-message");
const activityRows = document.getElementById("activity-rows");
const activitiesMessage = document.getElementById("activities-message");
const addPersonButton = document.getElementById("add-person-button");
const personDialog = document.getElementById("person-dialog");
const personForm = document.getElementById("person-form");
const personFormHeading = document.getElementById("person-form-heading");
const personName = document.getElementById("person-name");
const personSubmit = document.getElementById("person-submit");
const personCancel = document.getElementById("person-cancel");
const personFormMessage = document.getElementById("person-form-message");
const personRows = document.getElementById("person-rows");
const personsMessage = document.getElementById("persons-message");
const passwordForm = document.getElementById("password-form");
const currentPassword = document.getElementById("current-password");
const newPassword = document.getElementById("new-password");
const passwordMessage = document.getElementById("password-message");
const passwordSubmit = passwordForm.querySelector("button[type='submit']");
let editingProjectId = null;
let editingActivityId = null;
let editingPersonId = null;
const tabsBreakpoint = window.matchMedia("(max-width: 36rem)");

function updateTabsOrientation() {
    settingsTabs.setAttribute("aria-orientation", tabsBreakpoint.matches ? "horizontal" : "vertical");
}

updateTabsOrientation();
tabsBreakpoint.addEventListener("change", updateTabsOrientation);

for (const [index, tab] of tabButtons.entries()) {
    tab.addEventListener("click", () => selectTab(index));
    tab.addEventListener("keydown", event => {
        let nextIndex = index;
        if (event.key === "ArrowRight" || event.key === "ArrowDown") {
            nextIndex = (index + 1) % tabButtons.length;
        } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
            nextIndex = (index - 1 + tabButtons.length) % tabButtons.length;
        } else if (event.key === "Home") {
            nextIndex = 0;
        } else if (event.key === "End") {
            nextIndex = tabButtons.length - 1;
        } else {
            return;
        }
        event.preventDefault();
        selectTab(nextIndex);
        tabButtons[nextIndex].focus();
    });
}

function selectTab(selectedIndex) {
    tabButtons.forEach((tab, index) => {
        const isSelected = index === selectedIndex;
        tab.setAttribute("aria-selected", String(isSelected));
        tab.tabIndex = isSelected ? 0 : -1;
        panels[index].hidden = !isSelected;
    });
}

addProjectButton.addEventListener("click", () => {
    resetProjectForm();
    projectDialog.showModal();
    projectName.focus();
});

projectForm.addEventListener("submit", async event => {
    event.preventDefault();
    projectsMessage.classList.remove("status-success");
    projectsMessage.textContent = "";
    projectFormMessage.textContent = "";
    projectSubmit.disabled = true;

    try {
        const isEditing = editingProjectId !== null;
        const body = {
            name: projectName.value,
            financialImpact: financialImpact.value
        };
        if (!isEditing) {
            await postJson("/api/projects", body);
        } else {
            await putJson(`/api/projects/${editingProjectId}`, body);
        }
        resetProjectForm();
        projectsMessage.classList.add("status-success");
        projectsMessage.textContent = isEditing ? "Project updated." : "Project added.";
        await loadProjects();
    } catch (error) {
        projectFormMessage.textContent = error.message;
    } finally {
        projectSubmit.disabled = false;
    }
});

projectCancel.addEventListener("click", resetProjectForm);

async function loadProjects() {
    try {
        const result = await getJson("/api/projects");
        renderProjects(result.projects);
    } catch (error) {
        console.log(error)
        projectsMessage.classList.remove("status-success");
        projectsMessage.textContent = `Unable to load projects: ${error.message}`;
    }
}

function renderProjects(projects) {
    projectRows.replaceChildren();

    for (const project of projects) {
        const row = document.createElement("tr");
        const nameCell = document.createElement("td");
        const impactCell = document.createElement("td");
        const actionsCell = document.createElement("td");

        nameCell.textContent = project.name;
        impactCell.textContent = formatFinancialImpact(project.financialImpact);

        const editButton = document.createElement("button");
        editButton.type = "button";
        editButton.appendChild(createIcon("icon-edit"))
        editButton.addEventListener("click", () => startProjectEdit(project));
        actionsCell.append(editButton);

        if (!project.isSystem) {
            const deleteButton = document.createElement("button");
            deleteButton.type = "button";
            deleteButton.appendChild(createIcon("icon-delete"))
            deleteButton.addEventListener("click", () => removeProject(project));
            actionsCell.append(deleteButton);
        }

        row.append(nameCell, impactCell, actionsCell);
        projectRows.append(row);
    }
}

function formatFinancialImpact(value) {
    return {
        positive: "Positive",
        neutral: "Neutral",
        negative: "Negative"
    }[value] || value;
}

function startProjectEdit(project) {
    editingProjectId = project.id;
    projectFormHeading.textContent = project.isSystem ? "Edit No project financial impact" : "Edit project";
    projectFormMessage.textContent = "";
    projectName.value = project.name;
    projectName.readOnly = Boolean(project.isSystem);
    financialImpact.value = project.financialImpact;
    projectSubmit.textContent = "Save changes";
    projectDialog.showModal();
    projectName.focus();
}

async function removeProject(project) {
    if (!window.confirm(`Delete the project “${project.name}”?`)) {
        return;
    }

    projectsMessage.classList.remove("status-success");
    projectsMessage.textContent = "";
    try {
        await deleteJson(`/api/projects/${project.id}`);
        if (editingProjectId === project.id) {
            resetProjectForm();
        }
        projectsMessage.classList.add("status-success");
        projectsMessage.textContent = "Project deleted.";
        await loadProjects();
    } catch (error) {
        projectsMessage.textContent = error.message;
    }
}

function resetProjectForm() {
    editingProjectId = null;
    projectForm.reset();
    projectName.readOnly = false;
    projectFormHeading.textContent = "Add a project";
    projectSubmit.textContent = "Add project";
    projectFormMessage.textContent = "";
    if (projectDialog.open) {
        projectDialog.close();
    }
}

addActivityButton.addEventListener("click", () => {
    resetActivityForm();
    activityDialog.showModal();
    activityName.focus();
});

activityForm.addEventListener("submit", async event => {
    event.preventDefault();
    activitiesMessage.classList.remove("status-success");
    activitiesMessage.textContent = "";
    activityFormMessage.textContent = "";
    activitySubmit.disabled = true;

    try {
        const isEditing = editingActivityId !== null;
        const body = {
            name: activityName.value,
            hourlyRate: Number(hourlyRate.value)
        };
        if (!isEditing) {
            await postJson("/api/activities", body);
        } else {
            await putJson(`/api/activities/${editingActivityId}`, body);
        }
        resetActivityForm();
        activitiesMessage.classList.add("status-success");
        activitiesMessage.textContent = isEditing ? "Activity updated." : "Activity added.";
        await loadActivities();
    } catch (error) {
        activityFormMessage.textContent = error.message;
    } finally {
        activitySubmit.disabled = false;
    }
});

activityCancel.addEventListener("click", resetActivityForm);

async function loadActivities() {
    try {
        const result = await getJson("/api/activities");
        renderActivities(result.activities);
    } catch (error) {
        activitiesMessage.classList.remove("status-success");
        activitiesMessage.textContent = `Unable to load activities: ${error.message}`;
    }
}

function renderActivities(activities) {
    activityRows.replaceChildren();

    for (const activity of activities) {
        const row = document.createElement("tr");
        const nameCell = document.createElement("td");
        const rateCell = document.createElement("td");
        const actionsCell = document.createElement("td");

        nameCell.textContent = activity.name;
        rateCell.textContent = `€${activity.hourlyRate.toFixed(2)} / hour`;

        const editButton = document.createElement("button");
        editButton.type = "button";
        editButton.appendChild(createIcon("icon-edit"))
        editButton.addEventListener("click", () => startActivityEdit(activity));
        actionsCell.append(editButton);

        if (!activity.isLostTime) {
            const deleteButton = document.createElement("button");
            deleteButton.type = "button";
            deleteButton.appendChild(createIcon("icon-delete"))
            deleteButton.addEventListener("click", () => removeActivity(activity));
            actionsCell.append(deleteButton);
        }

        row.append(nameCell, rateCell, actionsCell);
        activityRows.append(row);
    }
}

function startActivityEdit(activity) {
    editingActivityId = activity.id;
    activityFormHeading.textContent = activity.isLostTime ? "Edit Lost time activity" : "Edit activity";
    activityFormMessage.textContent = "";
    activityName.value = activity.name;
    hourlyRate.value = activity.hourlyRate.toFixed(2);
    activitySubmit.textContent = "Save changes";
    activityDialog.showModal();
    activityName.focus();
}

async function removeActivity(activity) {
    if (!window.confirm(`Delete activity "${activity.name}"?`)) {
        return;
    }

    activitiesMessage.classList.remove("status-success");
    activitiesMessage.textContent = "";
    try {
        await deleteJson(`/api/activities/${activity.id}`);
        if (editingActivityId === activity.id) {
            resetActivityForm();
        }
        activitiesMessage.classList.add("status-success");
        activitiesMessage.textContent = "Activity deleted.";
        await loadActivities();
    } catch (error) {
        activitiesMessage.textContent = error.message;
    }
}

function resetActivityForm() {
    editingActivityId = null;
    activityForm.reset();
    hourlyRate.value = "0.00";
    activityFormHeading.textContent = "Add an activity";
    activitySubmit.textContent = "Add activity";
    activityFormMessage.textContent = "";
    if (activityDialog.open) {
        activityDialog.close();
    }
}

addPersonButton.addEventListener("click", () => {
    resetPersonForm();
    personDialog.showModal();
    personName.focus();
});

personForm.addEventListener("submit", async event => {
    event.preventDefault();
    personsMessage.classList.remove("status-success");
    personsMessage.textContent = "";
    personFormMessage.textContent = "";
    personSubmit.disabled = true;

    try {
        const isEditing = editingPersonId !== null;
        const body = {name: personName.value};
        if (!isEditing) {
            await postJson("/api/persons", body);
        } else {
            await putJson(`/api/persons/${editingPersonId}`, body);
        }
        resetPersonForm();
        personsMessage.classList.add("status-success");
        personsMessage.textContent = isEditing ? "Person updated." : "Person added.";
        await loadPersons();
    } catch (error) {
        personFormMessage.textContent = error.message;
    } finally {
        personSubmit.disabled = false;
    }
});

personCancel.addEventListener("click", resetPersonForm);

async function loadPersons() {
    try {
        const result = await getJson("/api/persons");
        renderPersons(result.persons);
    } catch (error) {
        personsMessage.classList.remove("status-success");
        personsMessage.textContent = `Unable to load persons: ${error.message}`;
    }
}

function renderPersons(persons) {
    personRows.replaceChildren();

    for (const person of persons) {
        const row = document.createElement("tr");
        const nameCell = document.createElement("td");
        const actionsCell = document.createElement("td");
        const editButton = document.createElement("button");

        nameCell.textContent = person.name;
        if (person.isSelf)
            nameCell.textContent += " (You)"
        editButton.type = "button";
        editButton.appendChild(createIcon("icon-edit"))
        editButton.addEventListener("click", () => startPersonEdit(person));
        actionsCell.append(editButton);

        if (!person.isSelf) {
            const deleteButton = document.createElement("button");
            deleteButton.type = "button";
            deleteButton.appendChild(createIcon("icon-delete"))
            deleteButton.addEventListener("click", () => removePerson(person));
            actionsCell.append(deleteButton);
        }

        row.append(nameCell, actionsCell);
        personRows.append(row);
    }
}

function startPersonEdit(person) {
    editingPersonId = person.id;
    personFormHeading.textContent = person.isSelf ? "Edit your name" : "Edit person";
    personFormMessage.textContent = "";
    personName.value = person.name;
    personSubmit.textContent = "Save changes";
    personDialog.showModal();
    personName.focus();
}

async function removePerson(person) {
    if (!window.confirm(`Delete person "${person.name}"?`)) {
        return;
    }

    personsMessage.classList.remove("status-success");
    personsMessage.textContent = "";
    try {
        await deleteJson(`/api/persons/${person.id}`);
        if (editingPersonId === person.id) {
            resetPersonForm();
        }
        personsMessage.classList.add("status-success");
        personsMessage.textContent = "Person deleted.";
        await loadPersons();
    } catch (error) {
        personsMessage.textContent = error.message;
    }
}

function resetPersonForm() {
    editingPersonId = null;
    personForm.reset();
    personFormHeading.textContent = "Add a person";
    personSubmit.textContent = "Add person";
    personFormMessage.textContent = "";
    if (personDialog.open) {
        personDialog.close();
    }
}

passwordForm.addEventListener("submit", async event => {
    event.preventDefault();
    passwordMessage.classList.remove("status-success");
    passwordMessage.textContent = "";
    passwordSubmit.disabled = true;

    try {
        await postJson("/api/auth/password", {
            currentPassword: currentPassword.value,
            newPassword: newPassword.value
        });
        passwordForm.reset();
        passwordMessage.classList.add("status-success");
        passwordMessage.textContent = "Password updated.";
    } catch (error) {
        passwordMessage.textContent = error.message;
    } finally {
        passwordSubmit.disabled = false;
    }
});

logoutButton.onclick = async () => {
    await postJson("/api/auth/logout", {})
    window.location.href = "/"
}

loadProjects();
loadActivities();
loadPersons();
