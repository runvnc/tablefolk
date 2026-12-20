// meshopt.js: unpacks the meshes of .glb files (EXT_meshopt_compression: nearly every body) on the page itself.
//
// Babylon (9.35) does it in a worker, which it closes one second after the last ANSWER, without counting what is still
// asked: "close" with 11 asked and 0 answered, and those promises never settle. The world then waited for ever for its
// second character, with no error (about one load in four on a rented RTX 3060, 2026-12-19; the start-up hang nobody could
// explain). Unpacking a body takes a few milliseconds, so no worker, nothing to lose, and no file from Babylon's CDN.
// Test: tools/browser-test/load-loop-test.mjs
(() => {
  const M = window.MeshoptDecoder, C = window.BABYLON?.MeshoptCompression;
  if (!M?.supported || !C) return;   // (then Babylon's own way)
  C._Default = {
    dispose() {},
    async decodeGltfBufferAsync(source, count, stride, mode, filter) {
      await M.ready;
      const out = new Uint8Array(count * stride); M.decodeGltfBuffer(out, count, stride, source, mode, filter); return out;
    },
  };
})();
