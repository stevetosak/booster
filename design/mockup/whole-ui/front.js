(() => {
  "use strict";

  const frames = [...document.querySelectorAll(".view iframe")];
  const keys = new Map([...document.querySelectorAll("[data-act]")].map((b) => [b.dataset.act, b]));
  const alone = document.querySelector(".alone");
  const places = ["room", "flow", "board", "overview"];
  const story = [
    ["open", 3200], ["start", 4400], ["ask", 4600], ["answer", 3600], ["finish", 4600],
    ["flow", 4800], ["start", 4400], ["finish", 4600], ["board", 4400], ["ask", 4400], ["answer", 4000], ["room", 3200], ["finish", 4400],
  ];
  let step = 0;
  let timer = 0;
  let off = 0;

  const light = (act) => {
    if (places.includes(act)) for (const id of places) keys.get(id).classList.toggle("on", id === act);
    else {
      clearTimeout(off);
      for (const [id, key] of keys) if (!places.includes(id)) key.classList.toggle("on", id === act);
      off = setTimeout(() => keys.get(act).classList.remove("on"), 2400);
    }
  };
  const send = (act) => {
    for (const f of frames) f.contentWindow.postMessage(act, "*");
    light(act);
  };
  const play = () => {
    const [act, hold] = story[step];
    step = (step + 1) % story.length;
    send(act);
    timer = setTimeout(play, hold);
  };
  const run = (on) => {
    clearTimeout(timer);
    alone.setAttribute("aria-pressed", String(on));
    if (on) timer = setTimeout(play, 300);
  };

  for (const [act, key] of keys) key.addEventListener("click", () => {
    run(false);
    send(act);
  });
  alone.addEventListener("click", () => run(alone.getAttribute("aria-pressed") !== "true"));
  document.addEventListener("visibilitychange", () => {
    if (alone.getAttribute("aria-pressed") !== "true") return;
    clearTimeout(timer);
    if (!document.hidden) timer = setTimeout(play, 600);
  });

  const fit = new ResizeObserver((seen) => {
    for (const { target, contentRect } of seen) target.style.setProperty("--k", contentRect.width / 1240);
  });
  document.querySelectorAll(".view").forEach((view) => fit.observe(view));

  light("room");
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (calm) alone.setAttribute("aria-pressed", "false");
  addEventListener("load", () => {
    if (!calm && !new URLSearchParams(location.search).has("still")) timer = setTimeout(play, 500);
  });
})();
