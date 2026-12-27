// tiny-thread.js -- one more thread for TinyASR (tiny-worker.js, startThreads): the same module on
// the shared memory, with its own stack and thread-local storage. Sleeps between steps.
onmessage = async e => {
  const { mod, memory, ctl, spin, stack, tls } = e.data;
  const x = (await WebAssembly.instantiate(mod, { env: { memory, now: () => performance.now() / 1000, parallel_for() { throw new Error('nested parallel step'); } } })).exports;
  x.__stack_pointer.value = stack; x.__wasm_init_tls(tls);
  let seen = Atomics.load(ctl, 0);
  postMessage('up');
  for (;;) {
    for (let k = 0; Atomics.load(ctl, 0) === seen; k++) if (k > spin) Atomics.wait(ctl, 0, seen);
    seen = Atomics.load(ctl, 0);
    const n = ctl[1], task = ctl[4], ctx = ctl[5];
    for (let i; (i = Atomics.add(ctl, 2, 1)) < n;) x.tinyasr_web_task(task, ctx, i);
    Atomics.add(ctl, 3, 1); Atomics.notify(ctl, 3);
  }
};
