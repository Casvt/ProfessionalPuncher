const els = {
    error: document.getElementById("login-error"),
    form: document.getElementById("login-form"),
    password: document.getElementById("login-password"),
    submit: document.getElementById("login-button")
}

let isConfigured = false

async function login() {
    els.error.hidden = true
    els.error.innerText = ""
    els.submit.disabled = true

    try {
        const endpoint = isConfigured ? "/api/auth/login" : "/api/auth/setup"
        await postJson(endpoint, {password: els.password.value})
        window.location.href = "/timeline"
    } catch (error) {
        els.error.innerText = error.message
        els.error.hidden = false
    } finally {
        els.submit.disabled = false
    }
}

async function initialize() {
    const session = await getJson("/api/auth/session")
    isConfigured = session.configured

    if (!isConfigured) {
        els.password.placeholder = "Set your password"
        els.submit.innerText = "Set password"
        els.password.autocomplete = "new-password"
        els.password.minLength = "4"
    }

    if (session.authenticated)
        window.location.href = "/timeline"
}

els.form.onsubmit = async e => {
    e.preventDefault()
    login()
}
initialize()
