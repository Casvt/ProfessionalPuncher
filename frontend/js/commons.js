function createIcon(iconId) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg")
    const use = document.createElementNS("http://www.w3.org/2000/svg", "use")
    use.setAttribute("href", `#${iconId}`)
    svg.appendChild(use)
    return svg
}

async function getJson(url) {
    return requestJson(url, "GET");
}

async function postJson(url, body) {
    return requestJson(url, "POST", body);
}

async function putJson(url, body) {
    return requestJson(url, "PUT", body);
}

async function deleteJson(url) {
    return requestJson(url, "DELETE");
}

async function requestJson(url, method, body) {
    const headers = {"Accept": "application/json"};
    const options = {method, headers};
    if (body !== undefined) {
        headers["Content-Type"] = "application/json";
        options.body = JSON.stringify(body);
    }

    const response = await fetch(url, options);
    const result = await response.json();
    if (!response.ok) {
        throw new Error(result.error || "Request failed.");
    }
    return result;
}
