// library.js -- the builder's props saved into the game's own library (the
// core pack, assets/pack.json, served as /app/assets/), so they can be committed to the
// repository (and offered as a pull request).
//
//   GET  /api/library        { canSave: true } for the owner (this machine) or the admin
//   POST /api/library/prop   { id, glb (data:model/gltf-binary;base64,...), w, h, d,
//                              sculta?, description?, tile? {url (PNG data URL), w, h, anchor},
//                              replace? } -> { ok, file, item }
//   POST /api/library/body   { id, glb, h, kind, gender, clips {idle, walk, ...: clip names}, replace? }
//                              -> { ok, file, body }: a character imported in the builder
//                              (assets/models/characters/made/<id>.glb, pack.json "bodies",
//                              bodies.js): every world can use it. A built-in body is never
//                              replaced; one made here only with replace.
//
// It writes assets/models/props/made/<id>.glb (and <id>.sculta, the Sculta
// program, to edit it later), the item in pack.json (tags ["made"], "made":
// {by, description, date}), and its map tile (assets/tiles/objects/<id>.png,
// tiles.json). A type of the game's own (not made here) is never replaced; one
// made here only with replace. The world agent's catalog lists the made props
// (worldgen-tools.js) after the server restarts. Not on the Worker (no disk).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { OBJECT_TYPES } from './worldgen-tools.js';
import { MODELS } from './worldgen-core.js';

// the game's own things outside pack.json (app.js makeObject, scenery.js, the catalog): never replaced
const BUILT_IN = new Set(['crate', 'barrel', 'mushroom', 'lamp', 'note', 'picture', 'wall', 'door', 'book', 'light', 'tile', 'player', 'rug']);

const ID = /^[a-z][a-z0-9_]{0,31}$/;

export function saveLibraryProp(root, b) {
  const id = String(b?.id || '');
  if (!ID.test(id)) return { status: 400, error: 'id: lowercase letters, digits and _ (up to 32)' };
  const m = String(b.glb || '').match(/^data:(?:model\/gltf-binary|application\/octet-stream);base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return { status: 400, error: 'glb: a data:model/gltf-binary;base64 URL' };
  const glb = Buffer.from(m[1], 'base64');
  if (glb.length > 20e6) return { status: 413, error: 'the model is over 20 MB' };
  if (glb.toString('latin1', 0, 4) !== 'glTF') return { status: 400, error: 'not a GLB file' };
  const packFile = join(root, 'assets', 'pack.json'), pack = JSON.parse(readFileSync(packFile, 'utf8'));
  const old = pack.items?.[id];
  if (!old?.made && (BUILT_IN.has(id) || OBJECT_TYPES.has(id))) return { status: 409, error: `"${id}" is one of the game's own things: choose another name` };
  if (old && !old.made) return { status: 409, error: `"${id}" is one of the game's own things: choose another name` };
  if (old && !b.replace) return { status: 409, error: `"${id}" is already in the library`, exists: true };
  const dir = join(root, 'assets', 'models', 'props', 'made');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, id + '.glb'), glb);
  if (b.sculta) writeFileSync(join(dir, id + '.sculta'), String(b.sculta).slice(0, 200000) + '\n');
  const num = (v, d) => Number.isFinite(+v) && +v > 0 ? Math.round(+v * 1000) / 1000 : d;
  const item = { file: `models/props/made/${id}.glb`, w: num(b.w, 1), h: num(b.h, 1), d: num(b.d, 1), static: true, fit: 'height', tags: ['made'],
    made: { by: b.sculta ? 'sculta' : 'glb', ...(b.description ? { description: String(b.description).slice(0, 300) } : {}), date: new Date().toISOString().slice(0, 10) } };
  pack.items[id] = item;
  writeFileSync(packFile, JSON.stringify(pack, null, 1) + '\n');
  // its map tile (the builder renders it: tfAssets.tileFromGlb)
  const t = b.tile, png = String(t?.url || '').match(/^data:image\/png;base64,([A-Za-z0-9+/=]+)$/);
  if (png) {
    const tdir = join(root, 'assets', 'tiles'), mf = join(tdir, 'tiles.json');
    mkdirSync(join(tdir, 'objects'), { recursive: true });
    writeFileSync(join(tdir, 'objects', id + '.png'), Buffer.from(png[1], 'base64'));
    const man = existsSync(mf) ? JSON.parse(readFileSync(mf, 'utf8')) : {};
    (man.objects ||= {})[id] = { file: `objects/${id}.png`, w: +t.w || 0, h: +t.h || 0, anchor: Array.isArray(t.anchor) ? t.anchor.map(Number) : [0, 0], ...(t.ppu && t.ppu !== 128 ? { ppu: +t.ppu } : {}) };
    writeFileSync(mf, JSON.stringify(man, null, 1) + '\n');
  }
  return { status: 200, ok: true, file: item.file, item, replaced: !!old };
}

// a character's body from the builder's "Import character (.glb)" into the core pack's "bodies"
const CLIPS = new Set(['idle', 'walk', 'run', 'attack', 'hit', 'death', 'sit', 'sleep', 'work', 'talk', 'cast', 'pickup']);
export function saveLibraryBody(root, b) {
  const id = String(b?.id || '');
  if (!ID.test(id)) return { status: 400, error: 'id: lowercase letters, digits and _ (up to 32)' };
  const m = String(b.glb || '').match(/^data:(?:model\/gltf-binary|application\/octet-stream);base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return { status: 400, error: 'glb: a data:model/gltf-binary;base64 URL' };
  const glb = Buffer.from(m[1], 'base64');
  if (glb.length > 20e6) return { status: 413, error: 'the model is over 20 MB' };
  if (glb.toString('latin1', 0, 4) !== 'glTF') return { status: 400, error: 'not a GLB file' };
  const packFile = join(root, 'assets', 'pack.json'), pack = JSON.parse(readFileSync(packFile, 'utf8'));
  const old = pack.bodies?.[id];
  if (!old?.made && (MODELS.has(id) || id === 'villager' || id === 'player')) return { status: 409, error: `"${id}" is one of the game's own bodies: choose another name` };
  if (old && !old.made) return { status: 409, error: `"${id}" is one of the game's own bodies: choose another name` };
  if (old && !b.replace) return { status: 409, error: `"${id}" is already in the library`, exists: true };
  const dir = join(root, 'assets', 'models', 'characters', 'made');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, id + '.glb'), glb);
  const h = Number.isFinite(+b.h) && +b.h > 0 ? Math.min(6, Math.round(+b.h * 100) / 100) : 1.3;
  const clips = Object.fromEntries(Object.entries(b.clips && typeof b.clips === 'object' ? b.clips : {}).filter(([k, v]) => CLIPS.has(k) && typeof v === 'string' && v).map(([k, v]) => [k, v.slice(0, 120)]));
  const date = new Date().toISOString();
  const body = { model: `models/characters/made/${id}.glb`, h, kind: ['person', 'monster', 'animal'].includes(b.kind) ? b.kind : 'person',
    gender: ['f', 'm', 'n'].includes(b.gender) ? b.gender : 'n', clips,
    version: date.replace(/\D/g, '').slice(0, 14),   // a replaced file is fetched again (bodies.js: ?v=)
    made: { by: 'glb', date: date.slice(0, 10) } };
  (pack.bodies ||= {})[id] = body;
  writeFileSync(packFile, JSON.stringify(pack, null, 1) + '\n');
  return { status: 200, ok: true, file: 'assets/' + body.model, body, replaced: !!old };
}
