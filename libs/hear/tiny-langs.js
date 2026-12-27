// Which of TinyASR's language packs hears a language (30 to 40 MB each).
//   tinyLanguage('en-GB') -> { code: 'en', pack: 'en-ru-uk', mb: 33 }, or null when TinyASR has none
// One recognition hears one language: `code` is what the model calls it.
const PACKS = {   // pack: [size in MB, its languages as the model names them]
  'en-ru-uk': [33, 'en ru uk'], 'en-es-it-pt': [32, 'es it pt'], 'fr-de': [32, 'fr de'], 'pl-cs-sk': [32, 'pl cs sk'],
  'nl-sv-no-da-is-af': [38, 'nl sv no-Bokmål no-Nynorsk da is af'], 'bg-sr-hr-bs-sl-mk': [37, 'bg sr hr bs sl mk'],
  'hu-fi-et': [38, 'hu fi et'], 'ro-sq': [37, 'ro sq'], 'lt-lv': [37, 'lt lv'], el: [36, 'el'], be: [37, 'be'],
  'tr-az': [31, 'tr az'], ar: [31, 'ar'], he: [38, 'he'], fa: [36, 'fa'], ku: [37, 'ku-Kurmanji ku-Sorani'],
  'hi-mr-ur': [32, 'hi mr ur'], bn: [36, 'bn'], 'gu-bn-pa-si-or-as': [38, 'gu pa si or as'], 'ta-te-kn-ml': [39, 'ta te kn ml'],
  zh: [37, 'zh-Hans zh-Hant'], yue: [40, 'yue'], ja: [39, 'ja'], ko: [38, 'ko'], vi: [37, 'vi'], 'id-ms': [31, 'id ms'],
  'th-lo': [37, 'th lo'], my: [36, 'my'], 'en-km': [30, 'km'], 'ka-hy': [37, 'ka hy'], 'kk-ky': [38, 'kk ky'],
  'tt-ba': [38, 'tt ba'], uz: [34, 'uz'], mn: [37, 'mn'], tg: [37, 'tg'], tk: [37, 'tk'], am: [37, 'am'],
};
const OF = {}; for (const [pack, [mb, codes]] of Object.entries(PACKS)) for (const code of codes.split(' ')) OF[code] = { code, pack, mb };
// what browsers call a language, where the model has another name for it
const ALSO = { nb: 'no-Bokmål', no: 'no-Bokmål', nn: 'no-Nynorsk', ku: 'ku-Kurmanji', kmr: 'ku-Kurmanji', ckb: 'ku-Sorani', iw: 'he', in: 'id' };
export function tinyLanguage(tag) {
  const t = String(tag || 'en').toLowerCase(), base = t.split(/[-_]/)[0];
  if (/^zh[-_](.*[-_])?hk|^zh[-_]yue/.test(t)) return OF.yue;
  if (base === 'zh') return OF[/hant|tw|mo/.test(t) ? 'zh-Hant' : 'zh-Hans'];
  return OF[ALSO[base] ?? base] || null;
}
