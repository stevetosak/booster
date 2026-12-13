/* booster, the Board of cards: a Project's mark, two letters on a colour. A Project gets its mark once, when it is
   added, and keeps it: a new order of the list, or a new Project, changes no mark that is there. The core would keep
   it beside the Project's name; here data.js has the marks of the invented Projects, and real-data.mjs keeps those
   of the real ones. Both give a new Project its mark with this rule. */
(() => {
  "use strict";

  // Hues at least 25° from what a state that works or waits and the current place have, in each theme: amber, cyan and
  // magenta. Each comes in two tones, so twelve Projects have a colour of their own; after that a colour comes again,
  // with other letters.
  const hues = [[255, 0.125], [48, 0.12], [180, 0.088], [295, 0.15], [116, 0.11], [320, 0.14]];
  const colours = ["plain", "deep"].flatMap((tone) => hues.map(([h, c]) => ({ tone, h, c })));

  /** The letters a name can have, the best first: the first of its two first words, else its first two, then its first with each later one. */
  function* lettersOf(name) {
    const words = name.replace(/(\p{Ll})(\p{Lu})/gu, "$1 $2").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? ["?"];
    const [all, first] = [words.join(""), words[0][0]];
    if (words.length > 1) yield first + words[1][0];
    for (const letter of all.slice(1)) yield first + letter;
    for (let n = 2; ; n++) yield first + n;
  }

  /** The marks of the Projects: those in `kept` as they are, and a free one for each other, in the order of the list. */
  window.cardsMarks = (projects, kept = {}) => {
    const marks = { ...kept };
    const used = (is) => Object.values(marks).filter(is).length;
    for (const name of projects) {
      if (marks[name]) continue;
      const letters = lettersOf(name).find((two) => !used((m) => m.letters === two));
      const uses = colours.map((_, i) => used((m) => m.colour === i));
      marks[name] = { letters, colour: uses.indexOf(Math.min(...uses)) };
    }
    return marks;
  };
  window.cardsColours = colours;
})();
