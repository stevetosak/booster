/**
 * booster's logo: a jellyfish of clear glass that swims, with a warm heart and
 * an arm in each of three colours: blue, amber and green. All its forms come
 * from this one drawing, and make.mjs writes them to their files.
 *
 * It is drawn upright. The middle of its bell's rim lies near 0 0, the bell
 * reaches up to -41 and the middle arm down to 64. We look at it a little from
 * below, so the far side of the rim shows inside the bell.
 */
import { blur, curve, disc, draw, fill, linear, radial, ribbon, round, smooth, soft, stroke, through } from "./shapes.mjs";

/** The forms: all of it; what can be seen of it in a small icon; and at 28 px on the glass of the window, where it is solid. */
const forms = {
  full: { fine: true, clear: true, lappets: 6, deep: 2.7, reach: 1, half: (t) => 2.35 - 1.25 * t + 2.15 * smooth(0.86, 1, t), end: 4.3, rim: 0.85, gleam: 2.1 },
  small: { fine: false, clear: true, lappets: 3, deep: 4, reach: 0.97, half: (t) => 2.9 - 0.6 * t + 1.55 * smooth(0.86, 1, t), end: 6.2, rim: 1.6, gleam: 2.8 },
  mark: { fine: false, clear: false, lappets: 3, deep: 4, reach: 0.97, half: (t) => 3.2 - 0.4 * t, end: 7.2, rim: 2.1, gleam: 2.8 },
};

/**
 * What differs between a dark ground, on which the glass is lit, and a light
 * one, on which it has a colour of its own. A warm light fades into blue over
 * rose and violet: straight between the two it would be grey.
 */
const grounds = {
  dark: {
    lights: ["#6fdcff", "#ffb02e", "#45e0bd"],
    inside: ["#5a5cc0", "#1f5aa6"],
    body: ({ clear }) => [[0, "#e2f8ff", clear ? 0.9 : 1], [0.32, "#7ccaf8", clear ? 0.56 : 0.96], [0.7, "#2a74d2", clear ? 0.56 : 0.96], [1, "#79cdfd", clear ? 0.8 : 1]],
    glass: { y: -9, stops: [[0, "#8fe0ff", 0], [0.5, "#64c0f6", 0.22], [0.82, "#9be2ff", 0.66], [1, "#f0fdff", 0.98]] },
    thread: "#d9f7ff",
    fold: [0.42, "#bfe4ff"],
    arm: { root: "#fff1d2", cool: ["#dff8ff", "#aee8fb"], warm: ["#ffe7b8", "#ffdc9a"] },
    core: ({ clear }) => (clear ? ["#fff", 0.3, 0.76] : ["#fff", 0.2, 0.62]),
  },
  light: {
    lights: ["#1b93dd", "#f29616", "#18b594"],
    inside: ["#5a78d0", "#1f74c0"],
    body: () => [[0, "#a5e0fb"], [0.55, "#45a8ea"], [1, "#2a8cdb"]],
    glass: { y: -8, stops: [[0, "#8fd6fa", 0.2], [0.65, "#3ba3e8", 0.45], [1, "#1277c9", 0.95]] },
    thread: "#5cb4e8",
    fold: [0.6, "#7cc4ee"],
    arm: { root: "#2b8fe0", cool: ["#2b8fe0", "#3a9fe6"], warm: ["#f7bd5a", "#f5a833"] },
    core: ({ clear }, light) => [clear ? "#fff" : light, 0.2, 0.66],
  },
};

const rim = { half: 31.5, y: 4, round: 7.4 };
/** One side of the rim, from its right end to its left one. It bends down by a part of the rim's roundness, and its lappets hang from it. */
const edge = (count, deep, bend, half = rim.half) =>
  Array.from({ length: count * 8 + 1 }, (_, i) => {
    const a = (i / (count * 8)) * Math.PI;
    return [half * Math.cos(a), rim.y + rim.round * bend * Math.sin(a) + deep * Math.abs(Math.sin(a * count)) ** 0.75 * Math.sin(a) ** 0.55];
  });
const inner = (points) => points.slice(1, -1);
/** The dome closes a little at its rim. */
const dome = [
  ...curve([[-rim.half, rim.y], [-39.5, -13], [-33, -41], [0, -41]], 14),
  ...curve([[0, -41], [33, -41], [39.5, -13], [rim.half, rim.y]], 14).slice(1),
];

/** What hangs in the water begins inside the bell, so the bell covers its root, and it swings to its side: [x, length, swing, phase, waves]. */
const arms = [[-15, 56, -8.5, 0.1, 4.6], [1, 69, -10, 0, 4.6], [16.5, 52, -8.5, 0.15, 4.6]];
const threads = [[-25, 39, -6.5, 0.1], [-10, 60, -8, 0.4], [-5, 43, -7, 0.05], [8, 54, -8.5, 0.5], [12, 69, -9, 0.15], [24, 45, -7, 0.3]];
const folds = [[-4, 39, -6, 0.3, 5], [5.5, 44, -6.5, 0.2, 5]];
const hang = ([x, length, swing, phase, waves = 4.4], from, reach = 1) =>
  through(Array.from({ length: 80 }, (_, i) => i / 79).map((t) => [x * (1 - 0.22 * t) + swing * t ** 0.9 * Math.sin(phase + t * waves), from + length * reach * t]));

/** The layers, from the back to the front. */
export const order = ["inside", "threads", "arms", "ends", "bell"];

/**
 * The jellyfish in a form on a ground: the paints and the shapes of each
 * layer, and where its three lights are and how large. Its ids begin with a
 * prefix, since several drawings can stand in one page.
 */
export function jellyfish(formName, groundName, prefix = "") {
  const form = forms[formName];
  const ground = grounds[groundName];
  const id = (name) => prefix + name;
  const of = (name) => `url(#${id(name)})`;

  const far = edge(form.lappets, form.deep * 0.8, 0.8, rim.half - 0.7);
  const mouth = soft([...edge(form.lappets, 0, -0.75, rim.half - 0.7), ...inner(far.toReversed())]);
  const lines = arms.map((a) => hang(a, rim.y - 9, form.reach));
  const ends = lines.map((line, i) => ({ at: line(1).map(round), radius: round(form.end * (i === 1 ? 1.14 : 1)), colour: ground.lights[i] }));

  const bell = `<use href="#${id("shape")}"`;
  const onBell = (paint) => `${bell} fill="${paint}"/>`;
  const roundBell = (paint, width, more = "") => `${bell} fill="none" stroke="${paint}" stroke-width="${width}"${more}/>`;
  const gleam = stroke(
    through(Array.from({ length: 34 }, (_, i) => Math.PI * (1.09 + 0.01 * i)).map((a) => [Math.cos(a) * 27, -7 + Math.sin(a) * 28.4])),
    (t) => 0.2 + form.gleam * Math.sin(Math.PI * t) ** 0.9,
    12,
  );
  const ribs = Array.from({ length: form.lappets - 1 }, (_, i) => ((i + 1) / form.lappets) * Math.PI).map((a) => {
    const [x, y] = [rim.half * Math.cos(a), rim.y - rim.round * 0.5 * Math.sin(a)];
    return `M${round(x * 0.1)} -39.5C${round(x * 0.86)} -36 ${round(x * 1.17)} -14 ${round(x)} ${round(y)}`;
  });
  const glint = stroke(through(curve([[9, -34.4], [12, -33.7], [14.2, -32.7], [16.2, -31.2]], 40)), (t) => 0.15 + 0.8 * Math.sin(Math.PI * t), 6);

  const layers = {
    inside: {
      paints: [radial(id("inside"), [0, 3], 31, [0, "#ffedc0"], [0.24, "#ffbf58"], [0.46, "#f28a5e"], [0.72, ground.inside[0]], [1, ground.inside[1]])],
      shapes: [fill(mouth, of("inside")), form.fine && draw(soft(far, false), "#bfeaff", 0.7, { opacity: 0.75 })],
    },
    threads: form.fine
      ? {
          paints: [
            linear(id("thread"), [0, -4], [0, 58], [0, ground.thread, 0], [0.12, ground.thread, 0.7], [0.6, ground.thread, 0.45], [1, ground.thread, 0]),
            linear(id("fold"), [0, 2], [0, 40], [0, "#fff0d0", 0.8], [0.3, "#ffe2b4", ground.fold[0]], [0.62, ground.fold[1], 0.24], [1, "#cfe6ff", 0]),
          ],
          shapes: [
            ...folds.map((f, i) => fill(ribbon(hang(f, rim.y - 5), (t) => 3 * (1 - t) ** 0.7 + 0.3, 24, i * 1.7, 34), of("fold"))),
            ...threads.map((t) => fill(stroke(hang(t, rim.y - 5), (part) => 0.5 * (1 - part) + 0.16, 10), of("thread"))),
          ],
        }
      : { paints: [], shapes: [] },
    arms: {
      paints: ends.map(({ at, colour }, i) => {
        const [upper, lower] = i === 1 ? ground.arm.warm : ground.arm.cool;
        return linear(id(`arm${i}`), [0, rim.y - 7], [0, at[1]], [0, ground.arm.root, 0], [0.1, ground.arm.root, 0.35], [0.24, upper], [0.5, lower], [0.84, colour], [1, colour]);
      }),
      shapes: lines.map((line, i) => fill(stroke(line, form.half, 16), of(`arm${i}`))),
    },
    ends: {
      paints: ends.map(({ at: [x, y], colour }, i) => {
        const [core, from, to] = ground.core(form, colour);
        return radial(id(`end${i}`), [x - form.end * 0.18, y - form.end * 0.22], form.end * 1.4, [0, core], [from, core], [to, colour], [1, colour]);
      }),
      shapes: ends.map(({ at, radius }, i) => disc(at, radius, of(`end${i}`))),
    },
    bell: {
      paints: [
        `<path id="${id("shape")}" d="${soft([...dome, ...inner(edge(form.lappets, form.deep, -0.5))])}"/>`,
        `<clipPath id="${id("within")}">${bell}/></clipPath>`,
        linear(id("body"), [0, -41], [0, 6], ...ground.body(form)),
        radial(id("glass"), [-2, ground.glass.y], 41, ...ground.glass.stops),
        radial(id("heart"), [0, -10], 29, [0, "#fff8e4"], [0.15, "#ffebbb"], [0.3, "#ffc65e", 0.97], [0.46, "#ff9c4e", 0.78], [0.64, "#f47a86", 0.46], [0.82, "#9c6cf0", 0.24], [1, "#6a66f0", 0]),
        linear(id("warm"), [0, -14], [0, 7], [0, "#ffa07a", 0], [1, "#ffc9a0", 0.6]),
        linear(id("rim"), [-28, -34], [28, 6], [0, "#fff", 0.98], [0.5, "#fff", 0.42], [1, "#c9f4ff", 0.95]),
        linear(id("cool"), [8, -34], [36, 0], [0, "#7ff0ff", 0], [0.55, "#8ff4ff", 0.4], [1, "#d4fcff", 1]),
        linear(id("gleam"), [-26, 0], [6, -36], [0, "#fff", 0.25], [0.45, "#fff"], [1, "#fff", 0.55]),
        blur(id("soft1"), 1),
        blur(id("soft2"), 1.8),
        blur(id("soft3"), 3.2),
      ],
      shapes: [
        onBell(of("body")),
        onBell(of("glass")),
        `<g clip-path="${of("within")}">`,
        form.fine && draw(ribs.join(""), "#fff", 0.55, { opacity: 0.3 }),
        disc([0, -10], 29, of("heart")),
        onBell(of("warm")),
        disc([0, -10], 5, "#fffdf6", { filter: of("soft2") }),
        form.clear && roundBell("#fff", 6.5, ` opacity="0.44" filter="${of("soft3")}"`),
        form.clear && draw("M9 -38C27 -33 35.5 -16 31.5 2", of("cool"), 4.4, { filter: of("soft1") }),
        "</g>",
        (form.clear || groundName === "dark") && roundBell(of("rim"), form.rim),
        form.fine && fill(gleam, "#fff", { opacity: 0.5, filter: of("soft2") }),
        fill(gleam, of("gleam")),
        form.fine && fill(glint, "#fff", { opacity: 0.8 }),
      ],
    },
  };
  return { ends, layers: Object.fromEntries(order.map((name) => [name, { paints: layers[name].paints.join(""), shapes: layers[name].shapes.filter(Boolean).join("") }])) };
}
