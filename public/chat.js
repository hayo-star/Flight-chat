const chatBox = document.getElementById("chatBox");
const chatForm = document.getElementById("chatForm");
const chatInput = document.getElementById("chatInput");
const chatError = document.getElementById("chatError");

function addMessage(role, text) {
  const div = document.createElement("div");
  div.className = "message " + role;
  div.textContent = text;
  chatBox.appendChild(div);
  chatBox.scrollTop = chatBox.scrollHeight;
}

async function loadHistory() {
  const res = await fetch("/chat");
  if (!res.ok) {
    chatError.textContent = "Please log in to use the assistant.";
    return;
  }
  const messages = await res.json();
  for (const m of messages) {
    addMessage(m.role, m.text);
  }
}

chatForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  chatError.textContent = "";

  const text = chatInput.value.trim();
  if (!text) {
    return;
  }

  const res = await fetch("/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: text })
  });
  const data = await res.json();

  if (!res.ok) {
    chatError.textContent = data.message;
    return;
  }

  addMessage("user", text);
  addMessage("assistant", data.reply);
  chatInput.value = "";
});

loadHistory();