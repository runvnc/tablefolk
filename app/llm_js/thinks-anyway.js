// thinks-anyway.js: a player's own server may run a model that reasons whatever it is told (Muse Glimmer 1.5, 2026-12-19).
// Its hidden thinking used up the few tokens of a short answer: every menu pick and sorting question came back empty,
// while acting()'s check, which allows more, called the model strong. So: asked not to think, a model that did so anyway
// is asked to think little and given room for it from then on, and the answer that came back empty is asked for once more.
// Learned per server and model, for this page. Tests: tools/thinks-anyway-test.mjs
export const ROOM = 1500;
const learned = new Set();
export const thinksAnyway = key => learned.has(key);
export function withRoom(body, { openRouter = false, strict = false } = {}) {
  const b = { ...body, max_tokens: (body.max_tokens ?? 256) + ROOM };
  if (openRouter) b.reasoning = { effort: 'low' };
  else if (!strict) b.chat_template_kwargs = { ...(body.chat_template_kwargs || {}), reasoning_effort: 'low' };
  return b;
}
// send(body) -> { text, thought (characters of hidden thinking), ... }
export async function askWithRoom(send, body, { key, wantsThinking = false, ...kind }) {
  if (wantsThinking) return send(body);
  if (learned.has(key)) return send(withRoom(body, kind));
  const out = await send(body);
  if (!out.thought) return out;
  learned.add(key); console.info('[endpoint] this model thinks even when asked not to: giving it room for that', key);
  return String(out.text || '').trim() && out.finish_reason !== 'length' ? out : send(withRoom(body, kind));
}
