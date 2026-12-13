const buttons = [...document.querySelectorAll("button[data-action]")];
const errorNotice = document.querySelector(".tray-error");
let pending = false;

async function run(action) {
  if (pending) return;
  pending = true;
  errorNotice.hidden = true;
  try {
    await window.__TAURI__.core.invoke("waluna_tray_action", { action });
  } catch {
    pending = false;
    errorNotice.hidden = false;
  }
}

for (const button of buttons) {
  button.addEventListener("click", () => void run(button.dataset.action));
}

document.addEventListener("keydown", (event) => {
  if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;

  const current = buttons.indexOf(document.activeElement);
  const key = event.key;
  let next;
  if (key === "Escape") {
    event.preventDefault();
    void run("dismiss");
    return;
  }
  if (key === "ArrowDown") next = (current + 1) % buttons.length;
  if (key === "ArrowUp") next = current > 0 ? current - 1 : buttons.length - 1;
  if (key === "Home") next = 0;
  if (key === "End") next = buttons.length - 1;
  if (next !== undefined) {
    event.preventDefault();
    buttons[next].focus();
    return;
  }

  if (key === "Enter" && current === -1) {
    event.preventDefault();
    buttons[0].click();
  }
});

document.addEventListener("contextmenu", (event) => event.preventDefault());
