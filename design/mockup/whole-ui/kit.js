(() => {
  "use strict";

  const B = (window.B = {});
  const NS = "http://www.w3.org/2000/svg";

  const fill = (node, kids) => {
    for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false && kid !== "") node.append(kid.nodeType ? kid : String(kid));
    return node;
  };

  const dress = (node, props) => {
    for (const [name, value] of Object.entries(props ?? {})) {
      if (value == null || value === false) continue;
      if (name === "vars") for (const [k, v] of Object.entries(value)) node.style.setProperty(`--${k}`, v);
      else if (name === "html") node.innerHTML = value;
      else if (name.startsWith("on")) node.addEventListener(name.slice(2), value);
      else node.setAttribute(name, value === true ? "" : value);
    }
    return node;
  };

  B.h = (tag, props, ...kids) => fill(dress(document.createElement(tag), props), kids);
  B.s = (tag, props, ...kids) => fill(dress(document.createElementNS(NS, tag), props), kids);
  B.icon = (name, cls = "") => B.s("svg", { class: `ic ${cls}`, viewBox: "0 0 24 24", "aria-hidden": "true", html: window.BOOSTER_ICONS[name] ?? "" });
  B.$ = (query, root = document) => root.querySelector(query);
  B.$$ = (query, root = document) => [...root.querySelectorAll(query)];
  B.clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  B.calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  B.small = new URLSearchParams(location.search).has("small");

  const springCurve = (bounce) => {
    const points = [];
    const zeta = 1 - bounce;
    const omega = 9.2;
    for (let i = 0; i <= 40; i++) {
      const t = (i / 40) * 1.0;
      const damped = omega * Math.sqrt(Math.max(1e-6, 1 - zeta * zeta));
      const envelope = Math.exp(-zeta * omega * t);
      points.push((1 - envelope * (Math.cos(damped * t) + ((zeta * omega) / damped) * Math.sin(damped * t))).toFixed(4));
    }
    points[0] = "0";
    points[40] = "1";
    return `linear(${points.join(", ")})`;
  };
  const canSpring = CSS.supports("transition-timing-function", "linear(0, 0.5, 1)");
  B.ease = {
    out: "cubic-bezier(0.16, 1, 0.3, 1)",
    both: "cubic-bezier(0.65, 0, 0.35, 1)",
    spring: canSpring ? springCurve(0.22) : "cubic-bezier(0.2, 1.2, 0.3, 1)",
    glide: canSpring ? springCurve(0.06) : "cubic-bezier(0.16, 1, 0.3, 1)",
  };
  document.documentElement.style.setProperty("--spring", B.ease.spring);
  document.documentElement.style.setProperty("--glide", B.ease.glide);

  B.play = (node, frames, options) => {
    if (B.calm) return { finished: Promise.resolve(), cancel() {} };
    const anim = node.animate(frames, { easing: B.ease.out, duration: 300, ...options });
    anim.finished.catch(() => {});
    return anim;
  };

  B.grow = (node, { ms = 340, from = 0 } = {}) => {
    const height = node.offsetHeight;
    if (!height || B.calm) return;
    node.style.overflow = "clip";
    B.play(node, [{ height: `${from}px`, opacity: 0 }, { height: `${height}px`, opacity: 1 }], { duration: ms }).finished.then(() => (node.style.overflow = ""), () => {});
  };

  B.shrink = (node, done, { ms = 280 } = {}) => {
    const height = node.offsetHeight;
    if (!height || B.calm) return done();
    node.style.overflow = "clip";
    node.style.pointerEvents = "none";
    B.play(node, [{ height: `${height}px`, opacity: 1 }, { height: "0px", opacity: 0, minHeight: "0px", paddingBlock: "0px", marginBlock: "0px" }], { duration: ms, fill: "forwards" }).finished.then(done, done);
  };

  B.list = (parent, items, { key = (x) => x.id, make, update, enter, leave }) => {
    const first = !parent.kept;
    const kept = (parent.kept ??= new Map());
    const wanted = new Set(items.map(key));
    for (const [k, node] of kept) {
      if (wanted.has(k)) continue;
      kept.delete(k);
      if (leave && !B.calm) {
        node.dataset.leaving = "";
        leave(node, () => node.remove());
      } else node.remove();
    }
    let place = parent.firstChild;
    const pass = () => {
      while (place && place.dataset?.leaving != null) place = place.nextSibling;
    };
    for (const item of items) {
      const k = key(item);
      let node = kept.get(k);
      const fresh = !node;
      if (fresh) {
        node = make(item);
        kept.set(k, node);
      }
      pass();
      if (node === place) place = place.nextSibling;
      else parent.insertBefore(node, place);
      update?.(node, item);
      if (fresh && !first && enter) enter(node, item);
    }
  };

  B.flip = (nodes, change, { ms = 460, ease = B.ease.glide } = {}) => {
    const before = new Map(nodes().map((n) => [n, n.getBoundingClientRect()]));
    change();
    if (B.calm) return;
    for (const node of nodes()) {
      const was = before.get(node);
      if (!was) continue;
      const is = node.getBoundingClientRect();
      const dx = was.left - is.left;
      const dy = was.top - is.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
      B.play(node, [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: ms, easing: ease });
    }
  };

  B.text = (node, text) => {
    if (node.textContent !== text) node.textContent = text;
  };

  B.swap = (node, text) => {
    if (node.dataset.text === text) return;
    const had = node.dataset.text != null;
    node.dataset.text = text;
    node.textContent = text;
    if (had) B.play(node, [{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "none" }], { duration: 260 });
  };

  B.count = (node, n) => {
    const was = node.dataset.n;
    if (was === String(n)) return;
    node.dataset.n = n;
    const up = was != null && Number(was) < n;
    node.textContent = n;
    if (was != null) B.play(node, [{ opacity: 0, transform: `translateY(${up ? 7 : -7}px)` }, { opacity: 1, transform: "none" }], { duration: 300 });
  };

  B.springTo = (now, target, frame, { stiffness = 320, damping = 34 } = {}) => {
    const speed = (now.speed ??= {});
    now.goal = { ...target };
    if (B.calm || B.still) {
      for (const k in target) now[k] = target[k];
      return frame(now);
    }
    if (now.live) return;
    now.live = true;
    let last = performance.now();
    const step = (at) => {
      let left = Math.min(0.05, (at - last) / 1000);
      last = at;
      let moving = false;
      while (left > 0) {
        const dt = Math.min(left, 1 / 240);
        left -= dt;
        for (const k in now.goal) {
          const v = speed[k] ?? 0;
          const a = -stiffness * (now[k] - now.goal[k]) - damping * v;
          speed[k] = v + a * dt;
          now[k] += speed[k] * dt;
        }
      }
      for (const k in now.goal) if (Math.abs(now[k] - now.goal[k]) > 0.2 || Math.abs(speed[k]) > 4) moving = true;
      if (!moving) {
        for (const k in now.goal) {
          now[k] = now.goal[k];
          speed[k] = 0;
        }
        now.live = false;
      }
      frame(now);
      if (moving) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };

  B.oneBreath = (root = document.body) => {
    for (const anim of root.getAnimations({ subtree: true })) if (anim.animationName?.startsWith("breath")) anim.startTime = 0;
  };

  const heard = new Map();
  B.on = (name, fn) => {
    for (const one of name.split(" ")) heard.set(one, [...(heard.get(one) ?? []), fn]);
  };
  B.tell = (name, detail) => {
    for (const fn of heard.get(name) ?? []) fn(detail);
  };
})();
