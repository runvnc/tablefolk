// sheet.mjs: one picture of frames from a clip, to look at: node sheet.mjs clip.mp4 out.png [--at=2.5 --span=1 --n=8 --cols=4 --width=480]
import { strip, seconds, positional, arg } from './lib.mjs';
const [f, out] = positional(), d = seconds(f), at = +arg('at', d / 2), span = +arg('span', arg('at') ? 1 : d - .1);
strip(f, out, at, { span, n: +arg('n', 8), cols: +arg('cols', 4), width: +arg('width', 480) }); console.log(out);
