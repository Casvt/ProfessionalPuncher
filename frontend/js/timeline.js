const els = {
    logout: document.getElementById("logout-button"),
}

els.logout.onclick = async () => {
    await postJson("/api/auth/logout", {})
    window.location.href = "/"
}
