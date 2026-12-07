const loginView = document.getElementById("login-view");
const loginHeading = document.getElementById("login-heading");
const loginMessage = document.getElementById("login-message");
const loginForm = document.getElementById("login-form");
const loginPassword = document.getElementById("login-password");
const loginButton = document.getElementById("login-button");

let isConfigured = false;

loginForm.addEventListener("submit", async event => {
    event.preventDefault();
    loginMessage.textContent = "";
    loginButton.disabled = true;

    try {
        const endpoint = isConfigured ? "/api/auth/login" : "/api/auth/setup";
        await postJson(endpoint, {password: loginPassword.value});
        window.location.assign("/home");
    } catch (error) {
        loginMessage.textContent = error.message;
    } finally {
        loginButton.disabled = false;
    }
});

initialize();

async function initialize() {
    loginButton.disabled = true;
    try {
        const session = await getJson("/api/auth/session");
        isConfigured = session.configured;
        loginHeading.textContent = isConfigured ? "Log in" : "Set your password";
        loginButton.textContent = isConfigured ? "Log in" : "Set password";
        loginPassword.autocomplete = isConfigured ? "current-password" : "new-password";
        loginPassword.minLength = isConfigured ? 0 : 4;

        if (session.authenticated) {
            window.location.replace("/home");
        } else {
            loginView.hidden = false;
            loginButton.disabled = false;
        }
    } catch (error) {
        loginMessage.textContent = `Unable to load login status: ${error.message}`;
    }
}
