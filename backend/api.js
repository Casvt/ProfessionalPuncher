const SESSION_COOKIE = "professionalpuncher_session";
const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;
const PASSWORD_ITERATIONS = 100_000;
const MIN_PASSWORD_LENGTH = 4;
const MAX_PASSWORD_LENGTH = 1024;
const MAX_PROJECT_NAME_LENGTH = 100;
const MAX_ACTIVITY_NAME_LENGTH = 100;
const MAX_PERSON_NAME_LENGTH = 100;
const MAX_PUNCH_DESCRIPTION_LENGTH = 2000;
const FINANCIAL_IMPACTS = new Set(["positive", "neutral", "negative"]);
const encoder = new TextEncoder();
const publicAssetPaths = new Set([
    "/",
    "/index.html",
    "/css/commons.css", "/css/index.css",
    "/js/commons.js", "/js/index.js",
    "/favicon.ico"
]);

export default {
    async fetch(request, env) {
        const url = new URL(request.url);

        if (url.pathname.startsWith("/api/auth/")) {
            return handleAuthRequest(request, env, url.pathname);
        }

        if (url.pathname.startsWith("/api/")) {
            if (!await getSession(request, env)) {
                return jsonResponse({error: "Authentication required."}, 401);
            }

            return handleApiRequest(request, env, url);
        }

        if (publicAssetPaths.has(url.pathname) && ["GET", "HEAD"].includes(request.method)) {
            return env.ASSETS.fetch(request);
        }

        if (!await getSession(request, env)) {
            return new Response("Authentication required.", {status: 401});
        }

        return env.ASSETS.fetch(request);
    }
};

async function handleAuthRequest(request, env, pathname) {
    if (pathname === "/api/auth/session" && request.method === "GET") {
        const config = await getAuthConfig(env);
        const session = await getSession(request, env);
        return jsonResponse({configured: Boolean(config), authenticated: Boolean(session)});
    }

    if (pathname === "/api/auth/setup" && request.method === "POST") {
        return setupPassword(request, env);
    }

    if (pathname === "/api/auth/login" && request.method === "POST") {
        return login(request, env);
    }

    if (pathname === "/api/auth/logout" && request.method === "POST") {
        return logout(request, env);
    }

    if (pathname === "/api/auth/password" && request.method === "POST") {
        return changePassword(request, env);
    }

    if (pathname.startsWith("/api/auth/")) {
        return jsonResponse({error: "Not Found"}, 404);
    }

    return jsonResponse({error: "Method Not Allowed"}, 405);
}

async function setupPassword(request, env) {
    const body = await readJsonBody(request);
    if (!body || !isValidNewPassword(body.password)) {
        return jsonResponse({error: `Password must be between ${MIN_PASSWORD_LENGTH} and ${MAX_PASSWORD_LENGTH} characters.`}, 400);
    }

    const salt = randomBytes(16);
    const passwordHash = await hashPassword(body.password, salt);
    const result = await env.DB.prepare(
        "INSERT OR IGNORE INTO auth_config (id, password_salt, password_hash, password_iterations) VALUES (1, ?, ?, ?)"
    ).bind(encodeBase64Url(salt), passwordHash, PASSWORD_ITERATIONS).run();

    if (result.meta.changes !== 1) {
        return jsonResponse({error: "A password has already been set. Please log in."}, 409);
    }

    return createSession(request, env);
}

async function login(request, env) {
    const body = await readJsonBody(request);
    if (!body || typeof body.password !== "string" || body.password.length > MAX_PASSWORD_LENGTH) {
        return jsonResponse({error: "Enter a valid password."}, 400);
    }

    const config = await getAuthConfig(env);
    if (!config) {
        return jsonResponse({error: "Set up a password before logging in."}, 409);
    }

    const candidateHash = await hashPassword(body.password, decodeBase64Url(config.password_salt), config.password_iterations);
    if (!constantTimeEqual(candidateHash, config.password_hash)) {
        return jsonResponse({error: "Incorrect password."}, 401);
    }

    return createSession(request, env);
}

async function logout(request, env) {
    const token = getSessionToken(request);
    if (token) {
        await env.DB.prepare("DELETE FROM auth_sessions WHERE token_hash = ?")
            .bind(await hashToken(token))
            .run();
    }

    return jsonResponse({ok: true}, 200, {
        "Set-Cookie": `${SESSION_COOKIE}=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Strict`
    });
}

async function changePassword(request, env) {
    const session = await getSession(request, env);
    if (!session) {
        return jsonResponse({error: "Authentication required."}, 401);
    }

    const body = await readJsonBody(request);
    if (!body || typeof body.currentPassword !== "string" || !isValidNewPassword(body.newPassword)) {
        return jsonResponse({error: `Enter your current password and a new password of ${MIN_PASSWORD_LENGTH} to ${MAX_PASSWORD_LENGTH} characters.`}, 400);
    }

    const config = await getAuthConfig(env);
    if (!config) {
        return jsonResponse({error: "Password configuration is unavailable."}, 500);
    }

    const currentHash = await hashPassword(body.currentPassword, decodeBase64Url(config.password_salt), config.password_iterations);
    if (!constantTimeEqual(currentHash, config.password_hash)) {
        return jsonResponse({error: "Current password is incorrect."}, 401);
    }

    const salt = randomBytes(16);
    const newHash = await hashPassword(body.newPassword, salt);
    await env.DB.batch([
        env.DB.prepare(
            "UPDATE auth_config SET password_salt = ?, password_hash = ?, password_iterations = ?, updated_at = datetime('now') WHERE id = 1"
        ).bind(encodeBase64Url(salt), newHash, PASSWORD_ITERATIONS),
        env.DB.prepare("DELETE FROM auth_sessions WHERE token_hash != ?").bind(session.tokenHash)
    ]);

    return jsonResponse({ok: true});
}

async function createSession(request, env) {
    const token = encodeBase64Url(randomBytes(32));
    const now = Math.floor(Date.now() / 1000);
    const expiresAt = now + SESSION_MAX_AGE_SECONDS;
    await env.DB.prepare("DELETE FROM auth_sessions WHERE expires_at <= ?").bind(now).run();
    await env.DB.prepare("INSERT INTO auth_sessions (token_hash, expires_at) VALUES (?, ?)")
        .bind(await hashToken(token), expiresAt)
        .run();

    return jsonResponse({ok: true}, 200, {
        "Set-Cookie": `${SESSION_COOKIE}=${token}; Max-Age=${SESSION_MAX_AGE_SECONDS}; Path=/; HttpOnly; SameSite=Strict`
    });
}

async function getSession(request, env) {
    const token = getSessionToken(request);
    if (!token) {
        return null;
    }

    const tokenHash = await hashToken(token);
    const now = Math.floor(Date.now() / 1000);
    const session = await env.DB.prepare(
        "SELECT token_hash FROM auth_sessions WHERE token_hash = ? AND expires_at > ?"
    ).bind(tokenHash, now).first();

    return session ? {tokenHash: session.token_hash} : null;
}

async function getAuthConfig(env) {
    return env.DB.prepare(
        "SELECT password_salt, password_hash, password_iterations FROM auth_config WHERE id = 1"
    ).first();
}

async function handleApiRequest(request, env, url) {
    if (url.pathname === "/api/punches") {
        if (request.method === "GET") {
            const result = await env.DB.prepare(
                `SELECT
                    p.id,
                    p.project_id AS projectId,
                    pr.name AS projectName,
                    p.activity_id AS activityId,
                    a.name AS activityName,
                    a.hourly_rate_cents AS hourlyRateCents,
                    p.person_id AS personId,
                    pe.name AS personName,
                    p.punch_date AS date,
                    p.start_time AS startTime,
                    p.end_time AS endTime,
                    p.description
                FROM time_punches p
                JOIN projects pr ON pr.id = p.project_id
                JOIN activities a ON a.id = p.activity_id
                JOIN persons pe ON pe.id = p.person_id
                ORDER BY p.punch_date DESC, p.start_time DESC, p.id DESC`
            ).all();

            return jsonResponse({
                punches: result.results.map(punch => {
                    const durationSeconds = timeToSeconds(punch.endTime) - timeToSeconds(punch.startTime);
                    return {
                        ...punch,
                        hourlyRate: punch.hourlyRateCents / 100,
                        durationSeconds,
                        costCents: Math.round(punch.hourlyRateCents * durationSeconds / 3600)
                    };
                })
            });
        }

        if (request.method === "POST") {
            return createTimePunch(request, env);
        }

        return jsonResponse({error: "Method Not Allowed"}, 405);
    }

    if (url.pathname === "/api/statistics") {
        if (request.method !== "GET") {
            return jsonResponse({error: "Method Not Allowed"}, 405);
        }

        const today = url.searchParams.get("today");
        if (!isValidDate(today)) {
            return jsonResponse({error: "Select a valid statistics date."}, 400);
        }

        return getStatistics(env, today);
    }

    const punchMatch = url.pathname.match(/^\/api\/punches\/([1-9]\d*)$/);
    if (punchMatch) {
        const punchId = Number(punchMatch[1]);
        if (!Number.isSafeInteger(punchId)) {
            return jsonResponse({error: "Invalid time punch ID."}, 400);
        }

        if (request.method === "PUT") {
            return updateTimePunch(request, env, punchId);
        }

        if (request.method === "DELETE") {
            return deleteTimePunch(env, punchId);
        }

        return jsonResponse({error: "Method Not Allowed"}, 405);
    }

    if (url.pathname === "/api/projects") {
        if (request.method === "GET") {
            const result = await env.DB.prepare(
                "SELECT id, name, financial_impact AS financialImpact, is_system AS isSystem FROM projects ORDER BY is_system DESC, name COLLATE NOCASE"
            ).all();
            return jsonResponse({projects: result.results});
        }

        if (request.method === "POST") {
            return createProject(request, env);
        }

        return jsonResponse({error: "Method Not Allowed"}, 405);
    }

    if (url.pathname === "/api/activities") {
        if (request.method === "GET") {
            const result = await env.DB.prepare(
                "SELECT id, name, hourly_rate_cents AS hourlyRateCents, is_lost_time AS isLostTime FROM activities ORDER BY is_lost_time DESC, name COLLATE NOCASE"
            ).all();
            return jsonResponse({
                activities: result.results.map(activity => ({
                    id: activity.id,
                    name: activity.name,
                    hourlyRate: activity.hourlyRateCents / 100,
                    isLostTime: activity.isLostTime
                }))
            });
        }

        if (request.method === "POST") {
            return createActivity(request, env);
        }

        return jsonResponse({error: "Method Not Allowed"}, 405);
    }

    if (url.pathname === "/api/persons") {
        if (request.method === "GET") {
            const result = await env.DB.prepare(
                "SELECT id, name, is_self AS isSelf FROM persons ORDER BY is_self DESC, name COLLATE NOCASE"
            ).all();
            return jsonResponse({persons: result.results});
        }

        if (request.method === "POST") {
            return createPerson(request, env);
        }

        return jsonResponse({error: "Method Not Allowed"}, 405);
    }

    const projectMatch = url.pathname.match(/^\/api\/projects\/([1-9]\d*)$/);
    if (projectMatch) {
        const projectId = Number(projectMatch[1]);
        if (!Number.isSafeInteger(projectId)) {
            return jsonResponse({error: "Invalid project ID."}, 400);
        }

        if (request.method === "PUT") {
            return updateProject(request, env, projectId);
        }

        if (request.method === "DELETE") {
            return deleteProject(env, projectId);
        }

        return jsonResponse({error: "Method Not Allowed"}, 405);
    }

    const activityMatch = url.pathname.match(/^\/api\/activities\/([1-9]\d*)$/);
    if (activityMatch) {
        const activityId = Number(activityMatch[1]);
        if (!Number.isSafeInteger(activityId)) {
            return jsonResponse({error: "Invalid activity ID."}, 400);
        }

        if (request.method === "PUT") {
            return updateActivity(request, env, activityId);
        }

        if (request.method === "DELETE") {
            return deleteActivity(env, activityId);
        }

        return jsonResponse({error: "Method Not Allowed"}, 405);
    }

    const personMatch = url.pathname.match(/^\/api\/persons\/([1-9]\d*)$/);
    if (personMatch) {
        const personId = Number(personMatch[1]);
        if (!Number.isSafeInteger(personId)) {
            return jsonResponse({error: "Invalid person ID."}, 400);
        }

        if (request.method === "PUT") {
            return updatePerson(request, env, personId);
        }

        if (request.method === "DELETE") {
            return deletePerson(env, personId);
        }

        return jsonResponse({error: "Method Not Allowed"}, 405);
    }

    return jsonResponse({error: "Not Found"}, 404);
}

async function getStatistics(env, today) {
    const punchTotals = `WITH punch_durations AS (
        SELECT
            p.project_id,
            p.activity_id,
            p.person_id,
            p.punch_date,
            ((CAST(substr(p.end_time, 1, 2) AS INTEGER) * 60 +
                CAST(substr(p.end_time, 4, 2) AS INTEGER)) -
                (CAST(substr(p.start_time, 1, 2) AS INTEGER) * 60 +
                CAST(substr(p.start_time, 4, 2) AS INTEGER))) * 60 AS duration_seconds
        FROM time_punches p
    ), punch_totals AS (
        SELECT
            pd.project_id,
            pd.activity_id,
            pd.person_id,
            a.name AS activity_name,
            pd.punch_date,
            pd.duration_seconds,
            CAST(ROUND(a.hourly_rate_cents * pd.duration_seconds / 3600.0) AS INTEGER) AS cost_cents
        FROM punch_durations pd
        JOIN activities a ON a.id = pd.activity_id
    )`;
    const [projectResult, activityResult, periodResult] = await Promise.all([
        env.DB.prepare(
            `${punchTotals}
            SELECT
                pr.id AS projectId,
                pr.name AS projectName,
                COALESCE(SUM(pt.duration_seconds), 0) AS totalDurationSeconds,
                COALESCE(SUM(pt.cost_cents), 0) AS totalCostCents,
                MIN(pt.duration_seconds) AS minDurationSeconds,
                MAX(pt.duration_seconds) AS maxDurationSeconds
            FROM projects pr
            LEFT JOIN punch_totals pt ON pt.project_id = pr.id
            GROUP BY pr.id
            ORDER BY pr.is_system DESC, pr.name COLLATE NOCASE`
        ).all(),
        env.DB.prepare(
            `${punchTotals}
            SELECT
                pt.project_id AS projectId,
                pt.activity_id AS activityId,
                pt.activity_name AS activityName,
                SUM(pt.duration_seconds) AS totalDurationSeconds,
                SUM(pt.cost_cents) AS totalCostCents
            FROM punch_totals pt
            GROUP BY pt.project_id, pt.activity_id
            ORDER BY pt.project_id, pt.activity_name COLLATE NOCASE`
        ).all(),
        env.DB.prepare(
            `${punchTotals},
            period_ranges(name, start_modifier, sort_order) AS (
                VALUES ('day', '0 days', 1), ('week', '-6 days', 2), ('month', '-29 days', 3)
            )
            SELECT
                ranges.name,
                COALESCE(SUM(pt.duration_seconds), 0) AS totalDurationSeconds,
                COALESCE(SUM(pt.cost_cents), 0) AS totalCostCents
            FROM period_ranges ranges
            LEFT JOIN punch_totals pt
                ON pt.punch_date BETWEEN date(?, ranges.start_modifier) AND date(?)
                AND pt.person_id IN (SELECT id FROM persons WHERE is_self = 1)
            GROUP BY ranges.name, ranges.sort_order
            ORDER BY ranges.sort_order`
        ).bind(today, today).all()
    ]);

    const activityByProject = new Map();
    for (const activity of activityResult.results) {
        const activities = activityByProject.get(activity.projectId) || [];
        activities.push({
            activityId: activity.activityId,
            activityName: activity.activityName,
            totalDurationSeconds: activity.totalDurationSeconds,
            totalCostCents: activity.totalCostCents
        });
        activityByProject.set(activity.projectId, activities);
    }

    return jsonResponse({
        projects: projectResult.results.map(project => ({
            ...project,
            activities: activityByProject.get(project.projectId) || []
        })),
        periods: periodResult.results
    });
}

async function createProject(request, env) {
    const project = await readProjectBody(request);
    if (!project) {
        return jsonResponse({error: `Enter a project name of 1 to ${MAX_PROJECT_NAME_LENGTH} characters and select a financial impact.`}, 400);
    }

    try {
        await env.DB.prepare(
            "INSERT INTO projects (name, financial_impact) VALUES (?, ?)"
        ).bind(project.name, project.financialImpact).run();
    } catch (error) {
        if (isProjectNameConflict(error)) {
            return jsonResponse({error: "A project with that name already exists."}, 409);
        }
        throw error;
    }

    return jsonResponse({ok: true}, 201);
}

async function updateProject(request, env, projectId) {
    const project = await readProjectBody(request);
    if (!project) {
        return jsonResponse({error: `Enter a project name of 1 to ${MAX_PROJECT_NAME_LENGTH} characters and select a financial impact.`}, 400);
    }

    const existing = await env.DB.prepare(
        "SELECT name, is_system FROM projects WHERE id = ?"
    ).bind(projectId).first();
    if (!existing) {
        return jsonResponse({error: "Project not found."}, 404);
    }
    if (existing.is_system && project.name !== existing.name) {
        return jsonResponse({error: "The No project entry name cannot be changed."}, 409);
    }

    try {
        await env.DB.prepare(
            "UPDATE projects SET name = ?, financial_impact = ?, updated_at = datetime('now') WHERE id = ?"
        ).bind(project.name, project.financialImpact, projectId).run();
    } catch (error) {
        if (isProjectNameConflict(error)) {
            return jsonResponse({error: "A project with that name already exists."}, 409);
        }
        throw error;
    }

    return jsonResponse({ok: true});
}

async function createActivity(request, env) {
    const activity = await readActivityBody(request);
    if (!activity) {
        return jsonResponse({error: `Enter an activity name of 1 to ${MAX_ACTIVITY_NAME_LENGTH} characters and a valid non-negative internal hourly rate.`}, 400);
    }

    try {
        await env.DB.prepare(
            "INSERT INTO activities (name, hourly_rate_cents) VALUES (?, ?)"
        ).bind(activity.name, activity.hourlyRateCents).run();
    } catch (error) {
        if (isActivityNameConflict(error)) {
            return jsonResponse({error: "An activity with that name already exists."}, 409);
        }
        throw error;
    }

    return jsonResponse({ok: true}, 201);
}

async function createTimePunch(request, env) {
    const punch = await readTimePunchBody(request);
    if (!punch) {
        return jsonResponse({error: "Enter valid project, activity, person, date, and same-day start and end times. The description must be 2000 characters or fewer."}, 400);
    }

    const missingReference = await getMissingPunchReference(env, punch);
    if (missingReference) {
        return jsonResponse({error: `${missingReference} not found.`}, 400);
    }

    await env.DB.prepare(
        `INSERT INTO time_punches
            (project_id, activity_id, person_id, punch_date, start_time, end_time, description)
        VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind(
        punch.projectId,
        punch.activityId,
        punch.personId,
        punch.date,
        punch.startTime,
        punch.endTime,
        punch.description
    ).run();

    return jsonResponse({ok: true}, 201);
}

async function updateTimePunch(request, env, punchId) {
    const punch = await readTimePunchBody(request);
    if (!punch) {
        return jsonResponse({error: "Enter valid project, activity, person, date, and same-day start and end times. The description must be 2000 characters or fewer."}, 400);
    }

    const missingReference = await getMissingPunchReference(env, punch);
    if (missingReference) {
        return jsonResponse({error: `${missingReference} not found.`}, 400);
    }

    const result = await env.DB.prepare(
        `UPDATE time_punches
        SET project_id = ?, activity_id = ?, person_id = ?, punch_date = ?,
            start_time = ?, end_time = ?, description = ?, updated_at = datetime('now')
        WHERE id = ?`
    ).bind(
        punch.projectId,
        punch.activityId,
        punch.personId,
        punch.date,
        punch.startTime,
        punch.endTime,
        punch.description,
        punchId
    ).run();

    if (result.meta.changes === 0) {
        return jsonResponse({error: "Time punch not found."}, 404);
    }

    return jsonResponse({ok: true});
}

async function deleteTimePunch(env, punchId) {
    const result = await env.DB.prepare("DELETE FROM time_punches WHERE id = ?").bind(punchId).run();
    if (result.meta.changes === 0) {
        return jsonResponse({error: "Time punch not found."}, 404);
    }
    return jsonResponse({ok: true});
}

async function getMissingPunchReference(env, punch) {
    const result = await env.DB.prepare(
        `SELECT
            EXISTS(SELECT 1 FROM projects WHERE id = ?) AS hasProject,
            EXISTS(SELECT 1 FROM activities WHERE id = ?) AS hasActivity,
            EXISTS(SELECT 1 FROM persons WHERE id = ?) AS hasPerson`
    ).bind(punch.projectId, punch.activityId, punch.personId).first();

    if (!result.hasProject) return "Project";
    if (!result.hasActivity) return "Activity";
    if (!result.hasPerson) return "Person";
    return null;
}

async function readTimePunchBody(request) {
    const body = await readJsonBody(request);
    return normalizeTimePunch(body);
}

function normalizeTimePunch(body) {
    if (!body || typeof body !== "object" || Array.isArray(body) ||
        !Number.isSafeInteger(body.projectId) || body.projectId < 1 ||
        !Number.isSafeInteger(body.activityId) || body.activityId < 1 ||
        !Number.isSafeInteger(body.personId) || body.personId < 1 ||
        typeof body.date !== "string" || !isValidDate(body.date) ||
        typeof body.startTime !== "string" || !isValidTime(body.startTime) ||
        typeof body.endTime !== "string" || !isValidTime(body.endTime) ||
        body.startTime >= body.endTime ||
        (body.description !== null && body.description !== undefined &&
            (typeof body.description !== "string" || body.description.length > MAX_PUNCH_DESCRIPTION_LENGTH))) {
        return null;
    }

    return {
        projectId: body.projectId,
        activityId: body.activityId,
        personId: body.personId,
        date: body.date,
        startTime: body.startTime,
        endTime: body.endTime,
        description: body.description?.trim() || null
    };
}

function isValidDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return false;
    }
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function isValidTime(value) {
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function timeToSeconds(value) {
    const [hours, minutes] = value.split(":").map(Number);
    return hours * 3600 + minutes * 60;
}

async function createPerson(request, env) {
    const person = await readPersonBody(request);
    if (!person) {
        return jsonResponse({error: `Enter a person name of 1 to ${MAX_PERSON_NAME_LENGTH} characters.`}, 400);
    }

    try {
        await env.DB.prepare(
            "INSERT INTO persons (name) VALUES (?)"
        ).bind(person.name).run();
    } catch (error) {
        if (isPersonNameConflict(error)) {
            return jsonResponse({error: "A person with that name already exists."}, 409);
        }
        throw error;
    }

    return jsonResponse({ok: true}, 201);
}

async function updatePerson(request, env, personId) {
    const person = await readPersonBody(request);
    if (!person) {
        return jsonResponse({error: `Enter a person name of 1 to ${MAX_PERSON_NAME_LENGTH} characters.`}, 400);
    }

    const existing = await env.DB.prepare(
        "SELECT id FROM persons WHERE id = ?"
    ).bind(personId).first();
    if (!existing) {
        return jsonResponse({error: "Person not found."}, 404);
    }

    try {
        await env.DB.prepare(
            "UPDATE persons SET name = ?, updated_at = datetime('now') WHERE id = ?"
        ).bind(person.name, personId).run();
    } catch (error) {
        if (isPersonNameConflict(error)) {
            return jsonResponse({error: "A person with that name already exists."}, 409);
        }
        throw error;
    }

    return jsonResponse({ok: true});
}

async function deletePerson(env, personId) {
    const existing = await env.DB.prepare(
        "SELECT is_self FROM persons WHERE id = ?"
    ).bind(personId).first();
    if (!existing) {
        return jsonResponse({error: "Person not found."}, 404);
    }
    if (existing.is_self) {
        return jsonResponse({error: "Your person entry cannot be deleted."}, 409);
    }

    try {
        await env.DB.prepare("DELETE FROM persons WHERE id = ?").bind(personId).run();
    } catch (error) {
        if (isForeignKeyConflict(error)) {
            return jsonResponse({error: "This person is used by time punches and cannot be deleted."}, 409);
        }
        throw error;
    }
    return jsonResponse({ok: true});
}

async function updateActivity(request, env, activityId) {
    const activity = await readActivityBody(request);
    if (!activity) {
        return jsonResponse({error: `Enter an activity name of 1 to ${MAX_ACTIVITY_NAME_LENGTH} characters and a valid non-negative internal hourly rate.`}, 400);
    }

    const existing = await env.DB.prepare(
        "SELECT is_lost_time FROM activities WHERE id = ?"
    ).bind(activityId).first();
    if (!existing) {
        return jsonResponse({error: "Activity not found."}, 404);
    }

    try {
        await env.DB.prepare(
            "UPDATE activities SET name = ?, hourly_rate_cents = ?, updated_at = datetime('now') WHERE id = ?"
        ).bind(activity.name, activity.hourlyRateCents, activityId).run();
    } catch (error) {
        if (isActivityNameConflict(error)) {
            return jsonResponse({error: "An activity with that name already exists."}, 409);
        }
        throw error;
    }

    return jsonResponse({ok: true});
}

async function deleteActivity(env, activityId) {
    const existing = await env.DB.prepare(
        "SELECT is_lost_time FROM activities WHERE id = ?"
    ).bind(activityId).first();
    if (!existing) {
        return jsonResponse({error: "Activity not found."}, 404);
    }
    if (existing.is_lost_time) {
        return jsonResponse({error: "The Lost time activity cannot be deleted."}, 409);
    }

    try {
        await env.DB.prepare("DELETE FROM activities WHERE id = ?").bind(activityId).run();
    } catch (error) {
        if (isForeignKeyConflict(error)) {
            return jsonResponse({error: "This activity is used by time punches and cannot be deleted."}, 409);
        }
        throw error;
    }
    return jsonResponse({ok: true});
}

async function deleteProject(env, projectId) {
    const existing = await env.DB.prepare(
        "SELECT is_system FROM projects WHERE id = ?"
    ).bind(projectId).first();
    if (!existing) {
        return jsonResponse({error: "Project not found."}, 404);
    }
    if (existing.is_system) {
        return jsonResponse({error: "The No project entry cannot be deleted."}, 409);
    }

    try {
        await env.DB.prepare("DELETE FROM projects WHERE id = ?").bind(projectId).run();
    } catch (error) {
        if (isForeignKeyConflict(error)) {
            return jsonResponse({error: "This project is used by time punches and cannot be deleted."}, 409);
        }
        throw error;
    }
    return jsonResponse({ok: true});
}

async function readProjectBody(request) {
    const body = await readJsonBody(request);
    if (!body || typeof body !== "object" || Array.isArray(body) ||
        typeof body.name !== "string" ||
        typeof body.financialImpact !== "string" ||
        !FINANCIAL_IMPACTS.has(body.financialImpact)) {
        return null;
    }

    const name = body.name.trim();
    if (name.length === 0 || name.length > MAX_PROJECT_NAME_LENGTH) {
        return null;
    }

    return {name, financialImpact: body.financialImpact};
}

async function readActivityBody(request) {
    const body = await readJsonBody(request);
    if (!body || typeof body !== "object" || Array.isArray(body) ||
        typeof body.name !== "string" ||
        typeof body.hourlyRate !== "number" ||
        !Number.isFinite(body.hourlyRate) ||
        body.hourlyRate < 0) {
        return null;
    }

    const name = body.name.trim();
    const hourlyRateCents = Math.round(body.hourlyRate * 100);
    if (name.length === 0 || name.length > MAX_ACTIVITY_NAME_LENGTH ||
        !Number.isSafeInteger(hourlyRateCents) ||
        Math.abs(body.hourlyRate - hourlyRateCents / 100) >= 1e-9) {
        return null;
    }

    return {name, hourlyRateCents};
}

async function readPersonBody(request) {
    const body = await readJsonBody(request);
    if (!body || typeof body !== "object" || Array.isArray(body) ||
        typeof body.name !== "string") {
        return null;
    }

    const name = body.name.trim();
    if (name.length === 0 || name.length > MAX_PERSON_NAME_LENGTH) {
        return null;
    }

    return {name};
}

function isProjectNameConflict(error) {
    const message = error instanceof Error ? error.message.toLowerCase() : "";
    return message.includes("unique constraint failed: projects.name");
}

function isActivityNameConflict(error) {
    const message = error instanceof Error ? error.message.toLowerCase() : "";
    return message.includes("unique constraint failed: activities.name");
}

function isPersonNameConflict(error) {
    const message = error instanceof Error ? error.message.toLowerCase() : "";
    return message.includes("unique constraint failed: persons.name");
}

function isForeignKeyConflict(error) {
    const message = error instanceof Error ? error.message.toLowerCase() : "";
    return message.includes("foreign key constraint failed");
}

async function readJsonBody(request) {
    const contentLength = Number(request.headers.get("Content-Length"));
    if (contentLength > 8192) {
        return null;
    }

    try {
        return await request.json();
    } catch {
        return null;
    }
}

function isValidNewPassword(password) {
    return typeof password === "string" &&
        password.length >= MIN_PASSWORD_LENGTH &&
        password.length <= MAX_PASSWORD_LENGTH;
}

function getSessionToken(request) {
    const cookieHeader = request.headers.get("Cookie");
    if (!cookieHeader) {
        return null;
    }

    const cookie = cookieHeader.split(";").map(value => value.trim())
        .find(value => value.startsWith(`${SESSION_COOKIE}=`));
    return cookie ? cookie.slice(SESSION_COOKIE.length + 1) || null : null;
}

async function hashPassword(password, salt, iterations = PASSWORD_ITERATIONS) {
    const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
    const hash = await crypto.subtle.deriveBits(
        {name: "PBKDF2", hash: "SHA-256", salt, iterations},
        key,
        256
    );
    return encodeBase64Url(new Uint8Array(hash));
}

async function hashToken(token) {
    const digest = await crypto.subtle.digest("SHA-256", encoder.encode(token));
    return encodeBase64Url(new Uint8Array(digest));
}

function randomBytes(length) {
    return crypto.getRandomValues(new Uint8Array(length));
}

function encodeBase64Url(bytes) {
    let binary = "";
    for (const byte of bytes) {
        binary += String.fromCharCode(byte);
    }
    return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function decodeBase64Url(value) {
    const base64 = value.replaceAll("-", "+").replaceAll("_", "/");
    const binary = atob(base64 + "=".repeat((4 - base64.length % 4) % 4));
    return Uint8Array.from(binary, character => character.charCodeAt(0));
}

function constantTimeEqual(left, right) {
    const length = Math.max(left.length, right.length);
    let difference = left.length ^ right.length;
    for (let index = 0; index < length; index++) {
        difference |= (left.charCodeAt(index) || 0) ^ (right.charCodeAt(index) || 0);
    }
    return difference === 0;
}

function jsonResponse(body, status = 200, headers = {}) {
    return new Response(JSON.stringify(body), {
        status,
        headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
            ...headers
        }
    });
}
