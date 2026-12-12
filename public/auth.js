const authText = document.getElementById("authText");
const loginLink = document.getElementById("loginLink");
const logoutBtn = document.getElementById("logoutBtn");

async function showWhoIsLoggedIn() {
  const res = await fetch("/me");

  if (res.ok) {
    const user = await res.json();
    authText.textContent = "Hello, " + user.name;
    logoutBtn.hidden = false;
    loginLink.hidden = true;
  } else {
    authText.textContent = "You are browsing as a guest.";
    loginLink.hidden = false;
    logoutBtn.hidden = true;
  }
}

logoutBtn.addEventListener("click", async () => {
  await fetch("/logout", { method: "POST" });
  window.location.reload();
});

showWhoIsLoggedIn();