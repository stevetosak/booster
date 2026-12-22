(() => {
  "use strict";

  const views = [...document.querySelectorAll(".view")];
  const keys = new Map([...document.querySelectorAll("[data-act]")].map((b) => [b.dataset.act, b]));
  const pics = [...document.querySelectorAll("[data-desk]")];
  const alone = document.querySelector(".alone");
  const places = ["room", "flow", "board", "overview"];
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const story = [
    ["start", 4200], ["agent", 3200], ["agent", 3200], ["ask", 4600], ["answer", 3600], ["agent", 3200], ["finish", 4400],
    ["flow", 4600], ["start", 4200], ["finish", 4400], ["board", 4400], ["ask", 4200], ["answer", 3800], ["agent", 3200], ["open", 4600],
  ];
  let step = 0;
  let timer = 0;
  let off = 0;

  const frames = views.map((view) => {
    const frame = document.createElement("iframe");
    frame.src = `whole-ui/island.html?small&still&scheme=${view.dataset.scheme}`;
    frame.title = `booster in the scheme ${view.dataset.scheme}`;
    frame.tabIndex = -1;
    view.append(frame);
    return frame;
  });
  const tell = (act) => {
    for (const f of frames) f.contentWindow.postMessage(act, "*");
  };
  const desk = (id) => {
    for (const b of pics) {
      b.style.backgroundImage = `url("whole-ui/desk/${b.dataset.desk}.jpg")`;
      b.setAttribute("aria-pressed", String(b.dataset.desk === id));
    }
    for (const view of views) view.href = `whole-ui/island.html?scheme=${view.dataset.scheme}&desk=${id}`;
    tell(`desk ${id}`);
  };
  const light = (act) => {
    const place = act === "agent" ? "room" : act;
    if (places.includes(place)) for (const id of places) keys.get(id).classList.toggle("on", id === place);
    if (places.includes(act)) return;
    clearTimeout(off);
    for (const [id, key] of keys) if (!places.includes(id)) key.classList.toggle("on", id === act);
    off = setTimeout(() => keys.get(act).classList.remove("on"), 2200);
  };
  const send = (act) => {
    tell(act);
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
  for (const b of pics) b.addEventListener("click", () => desk(b.dataset.desk));
  alone.addEventListener("click", () => run(alone.getAttribute("aria-pressed") !== "true"));
  document.addEventListener("visibilitychange", () => {
    if (alone.getAttribute("aria-pressed") !== "true") return;
    clearTimeout(timer);
    if (!document.hidden) timer = setTimeout(play, 600);
  });

  const fit = new ResizeObserver((seen) => {
    for (const { target, contentRect } of seen) target.style.setProperty("--k", contentRect.width / 1240);
  });
  for (const view of views) fit.observe(view);

  desk("hills");
  light("room");
  if (calm || new URLSearchParams(location.search).has("still")) alone.setAttribute("aria-pressed", "false");
  else addEventListener("load", () => (timer = setTimeout(play, 900)));
})();
