const SESSION_COOKIE = "professionalpuncher_session";
const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;
const PASSWORD_ITERATIONS = 310_000;
const MIN_PASSWORD_LENGTH = 4;
const MAX_PASSWORD_LENGTH = 1024;
const encoder = new TextEncoder();
const publicAssetPaths = new Set(["/", "/index.html", "/css/index.css", "/js/commons.js", "/js/index.js", "/favicon.ico"]);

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

            return handleApiRequest(request, env);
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

async function handleApiRequest() {
    return jsonResponse({error: "Not Found"}, 404);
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
