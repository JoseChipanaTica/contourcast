// Turns caption text into something a speech engine reads naturally: units spelled out, symbols
// dropped. Pure so it can be tested; the Web Speech call lives in the component.

const RULES: [RegExp, string | ((match: string, ...groups: string[]) => string)][] = [
  [/\s*[·•|]\s*/g, ", "],
  [/\s+[—–]\s+/g, ", "],
  [/\bavg\b\.?/gi, "average"],
  [/\bmax\b\.?/gi, "maximum"],
  [/\bmin\b\.?/gi, "minimum"],
  [/(^|\s)\+(?=\d)/g, "$1"],
  [/(\d)\s*km\/h\b/g, "$1 kilometres per hour"],
  [/(\d)\s*km\b/g, "$1 kilometres"],
  [/\bkm (?=\d)/g, "kilometre "],
  [/(\d)\s*m\b/g, "$1 metres"],
  [/(\d)\s*%/g, "$1 percent"],
  [/(\d)\s*°/g, "$1 degrees"],
  [/\b1 (kilometres|metres|degrees)\b/g, (_, unit) => `1 ${unit.slice(0, -1)}`],
];

export function speakable(text: string): string {
  let out = text;
  for (const [re, to] of RULES) out = typeof to === "string" ? out.replace(re, to) : out.replace(re, to);
  return out.replace(/\s+/g, " ").trim();
}

const sentence = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);

/** What gets read aloud for one caption: the headline, then its detail line. */
export function narrationFor(cue: { text: string; detail?: string }): string {
  const head = sentence(speakable(cue.text));
  return cue.detail ? `${head} ${sentence(speakable(cue.detail))}` : head;
}
