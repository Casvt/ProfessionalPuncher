const passwordForm = document.getElementById("password-form");
const passwordMessage = document.getElementById("password-message");
const submitButton = passwordForm.querySelector("button[type='submit']");
const logoutButton = document.getElementById("logout-button");

passwordForm.addEventListener("submit", async event => {
    event.preventDefault();
    passwordMessage.classList.remove("status-success");
    passwordMessage.textContent = "";
    submitButton.disabled = true;
    const formData = new FormData(passwordForm);

    try {
        await postJson("/api/auth/password", {
            currentPassword: formData.get("currentPassword"),
            newPassword: formData.get("newPassword")
        });
        passwordForm.reset();
        passwordMessage.classList.add("status-success");
        passwordMessage.textContent = "Password updated.";
    } catch (error) {
        passwordMessage.textContent = error.message;
    } finally {
        submitButton.disabled = false;
    }
});

logoutButton.addEventListener("click", async () => {
    logoutButton.disabled = true;
    passwordMessage.classList.remove("status-success");
    passwordMessage.textContent = "";

    try {
        await postJson("/api/auth/logout", {});
        window.location.assign("/");
    } catch (error) {
        passwordMessage.textContent = error.message;
        logoutButton.disabled = false;
    }
});
