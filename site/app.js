(() => {
  const captions = {
    player: "libmpv D3D11 · capítulos e thumbnails em tempo real",
    home: "Catálogo local sincronizado · continuar assistindo e lançamentos",
    info: "Metadados AniList/TMDB/Fanart · escolha direta entre sources e torrents",
  };

  const shotTabs = document.querySelectorAll("[data-shot]");
  const shotImages = document.querySelectorAll("[data-shot-img]");
  const captionEl = document.getElementById("preview-caption");

  shotTabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const target = tab.getAttribute("data-shot");
      if (!target) return;
      shotTabs.forEach((t) => {
        const active = t === tab;
        t.classList.toggle("is-active", active);
        t.setAttribute("aria-selected", String(active));
      });
      shotImages.forEach((img) => {
        img.classList.toggle("is-active", img.getAttribute("data-shot-img") === target);
      });
      if (captionEl && captions[target]) {
        captionEl.textContent = captions[target];
      }
    });
  });

  const codeTabs = document.querySelectorAll("[data-code-tab]");
  const codePanels = document.querySelectorAll("[data-code-panel]");
  const copyBtn = document.getElementById("copy-code");

  codeTabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const target = tab.getAttribute("data-code-tab");
      if (!target) return;
      codeTabs.forEach((t) => {
        const active = t === tab;
        t.classList.toggle("is-active", active);
        t.setAttribute("aria-selected", String(active));
      });
      codePanels.forEach((panel) => {
        panel.classList.toggle("is-active", panel.getAttribute("data-code-panel") === target);
      });
    });
  });

  if (copyBtn) {
    let resetTimer = 0;
    copyBtn.addEventListener("click", async () => {
      const activePanel = document.querySelector(".code-block.is-active code");
      if (!activePanel) return;
      try {
        await navigator.clipboard.writeText(activePanel.textContent || "");
        copyBtn.textContent = "Copiado";
        window.clearTimeout(resetTimer);
        resetTimer = window.setTimeout(() => {
          copyBtn.textContent = "Copiar";
        }, 1600);
      } catch {
        copyBtn.textContent = "Falha";
      }
    });
  }

  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!reduced && "IntersectionObserver" in window) {
    const items = document.querySelectorAll(".reveal");
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.remove("is-hidden");
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08 }
    );
    items.forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.top > window.innerHeight * 0.92) {
        el.classList.add("is-hidden");
        observer.observe(el);
      }
    });
  }
})();
