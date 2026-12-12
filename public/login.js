const message = document.getElementById("authMessage");

async function send(url, body) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });
  const data = await res.json();
  return { ok: res.ok, data: data };
}

document.getElementById("loginForm").addEventListener("submit", async (event) => {
  event.preventDefault();

  const result = await send("/login", {
    email: document.getElementById("loginEmail").value,
    password: document.getElementById("loginPassword").value
  });

  if (result.ok) {
    window.location.href = "/";
  } else {
    message.textContent = result.data.message;
  }
});

document.getElementById("registerForm").addEventListener("submit", async (event) => {
  event.preventDefault();

  const email = document.getElementById("regEmail").value;
  const password = document.getElementById("regPassword").value;

  const created = await send("/register", {
    name: document.getElementById("regName").value,
    email: email,
    password: password
  });

  if (!created.ok) {
    message.textContent = created.data.message;
    return;
  }

  const loggedIn = await send("/login", { email: email, password: password });
  if (loggedIn.ok) {
    window.location.href = "/";
  }
});