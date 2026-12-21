const tray = document.querySelector(".tray");
const hoverPill = document.querySelector(".tray-hover-pill");
const buttons = [...document.querySelectorAll("button[data-action]")];
const errorNotice = document.querySelector(".tray-error");

let pending = false;
let revealed = false;

function reveal() {
  if (revealed || !tray) return;
  revealed = true;
  requestAnimationFrame(() => {
    tray.classList.add("is-open");
  });
}

// Start the GPU entrance cleanly when WebView2 reveals and focuses the popup,
// with a short fallback so the panel never stays hidden even without focus.
window.addEventListener("focus", reveal, { once: true });
requestAnimationFrame(() => {
  window.setTimeout(reveal, 45);
});

function movePillTo(button) {
  if (!tray || !hoverPill || !button) return;
  if (button.classList.contains("tray-open")) {
    hidePill();
    return;
  }
  const y = button.offsetTop;
  hoverPill.style.transform = `translate3d(0, ${y}px, 0)`;
  hoverPill.classList.toggle("is-danger", button.dataset.danger === "true");
  hoverPill.classList.add("is-visible");
}

function hidePill() {
  if (!hoverPill) return;
  hoverPill.classList.remove("is-visible", "is-danger");
}

async function run(action) {
  if (pending) return;
  pending = true;
  if (errorNotice) errorNotice.hidden = true;
  try {
    await window.__TAURI__.core.invoke("waluna_tray_action", { action });
  } catch {
    pending = false;
    if (errorNotice) errorNotice.hidden = false;
  }
}

for (const button of buttons) {
  button.addEventListener("click", () => void run(button.dataset.action));
  button.addEventListener("pointerenter", () => movePillTo(button));
  button.addEventListener("focus", () => movePillTo(button));
}

if (tray) {
  tray.addEventListener("pointerleave", () => {
    const active = document.activeElement;
    if (active instanceof HTMLButtonElement && buttons.includes(active)) {
      movePillTo(active);
    } else {
      hidePill();
    }
  });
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
