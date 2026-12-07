const logoutButton = document.getElementById("logout-button");
const homeMessage = document.getElementById("home-message");

logoutButton.addEventListener("click", async () => {
    logoutButton.disabled = true;
    homeMessage.textContent = "";

    try {
        await postJson("/api/auth/logout", {});
        window.location.assign("/");
    } catch (error) {
        homeMessage.textContent = error.message;
        logoutButton.disabled = false;
    }
});
