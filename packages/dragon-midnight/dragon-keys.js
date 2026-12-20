// dragon-keys.js -- walking or writing: the rule is the app's (app/sentence-keys.js), with the letters this game is played
// with: E does, T (held) lets time pass, J opens the notebook. No page in here (Node tests: core-test.mjs).
import { createRun as create } from '../../app/sentence-keys.js';
export { GAP, TAP } from '../../app/sentence-keys.js';
export const createRun = () => create({ game: /^[wasdetjq]$/ });
