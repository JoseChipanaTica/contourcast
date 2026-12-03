import type { CueKind } from "./types";

// Languages the captions and narration can be written in. Claude writes the text; the narration voice
// (ElevenLabs Flash v2.5 through AI Gateway) speaks all of them. The UI itself stays in English.

export const LANGUAGES = [
  { code: "en", label: "English", name: "English", speech: "en-US" },
  { code: "es", label: "Español", name: "Spanish", speech: "es-ES" },
  { code: "fr", label: "Français", name: "French", speech: "fr-FR" },
  { code: "de", label: "Deutsch", name: "German", speech: "de-DE" },
  { code: "it", label: "Italiano", name: "Italian", speech: "it-IT" },
  { code: "pt", label: "Português", name: "Portuguese", speech: "pt-PT" },
  { code: "ja", label: "日本語", name: "Japanese", speech: "ja-JP" },
  { code: "zh", label: "中文", name: "Simplified Chinese", speech: "zh-CN" },
] as const;

export type LanguageCode = (typeof LANGUAGES)[number]["code"];
export type Language = (typeof LANGUAGES)[number];

export const DEFAULT_LANGUAGE: LanguageCode = "en";
export const LANGUAGE_CODES = LANGUAGES.map((l) => l.code) as [LanguageCode, ...LanguageCode[]];

export const isLanguage = (code: unknown): code is LanguageCode => LANGUAGES.some((l) => l.code === code);

export const language = (code: LanguageCode): Language => LANGUAGES.find((l) => l.code === code) ?? LANGUAGES[0];

/** The first of the browser's preferred languages we support ("es-MX" → "es"), else English. */
export function preferredLanguage(browser: readonly string[]): LanguageCode {
  for (const tag of browser) {
    const code = tag.toLowerCase().split("-")[0];
    if (isLanguage(code)) return code;
  }
  return DEFAULT_LANGUAGE;
}

/** The small label over each caption ("Water", "False summit"), in the caption's language. */
const CUE_LABELS: Record<Exclude<LanguageCode, "en">, Record<CueKind, string>> = {
  es: { start: "Resumen", climb: "Subida", descent: "Bajada", "false-summit": "Falsa cumbre", water: "Agua", exposure: "Expuesto", summit: "Cumbre", finish: "Final", note: "Tu nota", photo: "Tu foto" },
  fr: { start: "Briefing", climb: "Montée", descent: "Descente", "false-summit": "Faux sommet", water: "Eau", exposure: "Exposé", summit: "Sommet", finish: "Arrivée", note: "Ta note", photo: "Ta photo" },
  de: { start: "Briefing", climb: "Anstieg", descent: "Abstieg", "false-summit": "Vorgipfel", water: "Wasser", exposure: "Ausgesetzt", summit: "Gipfel", finish: "Ziel", note: "Deine Notiz", photo: "Dein Foto" },
  it: { start: "Briefing", climb: "Salita", descent: "Discesa", "false-summit": "Falsa vetta", water: "Acqua", exposure: "Esposto", summit: "Vetta", finish: "Arrivo", note: "La tua nota", photo: "La tua foto" },
  pt: { start: "Resumo", climb: "Subida", descent: "Descida", "false-summit": "Falso cume", water: "Água", exposure: "Exposto", summit: "Cume", finish: "Chegada", note: "A tua nota", photo: "A tua foto" },
  ja: { start: "概要", climb: "登り", descent: "下り", "false-summit": "偽ピーク", water: "水場", exposure: "危険箇所", summit: "山頂", finish: "ゴール", note: "メモ", photo: "写真" },
  zh: { start: "概览", climb: "爬升", descent: "下降", "false-summit": "假山顶", water: "水源", exposure: "暴露路段", summit: "山顶", finish: "终点", note: "你的笔记", photo: "你的照片" },
};

/** The label in `lang`, or null for English (the caller keeps its own English label). */
export function cueLabel(kind: CueKind, lang: LanguageCode): string | null {
  return lang === "en" ? null : CUE_LABELS[lang][kind];
}

/** A photo's default title: next to a named place, or just where it is. `{p}` is the place, `{d}` the distance. */
const PHOTO_TITLES: Record<LanguageCode, { near: string; at: string }> = {
  en: { near: "Near {p}", at: "At {d}" },
  es: { near: "Cerca de {p}", at: "A los {d}" },
  fr: { near: "Près de {p}", at: "À {d}" },
  de: { near: "Bei {p}", at: "Bei {d}" },
  it: { near: "Vicino a {p}", at: "A {d}" },
  pt: { near: "Perto de {p}", at: "Aos {d}" },
  ja: { near: "{p}付近", at: "{d}地点" },
  zh: { near: "{p}附近", at: "{d}处" },
};

export function photoTitleIn(lang: LanguageCode, place: string | null, distance: string): string {
  const t = PHOTO_TITLES[lang];
  return place ? t.near.replace("{p}", place) : t.at.replace("{d}", distance);
}
