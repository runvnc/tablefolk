# compare.py: the answers of run.py side by side, and where they go wrong.  python3 tools/decider-eval/compare.py <folder> [names...]
import json, sys, glob, os, collections
D = sys.argv[1]; N = sys.argv[2:] or sorted(os.path.basename(f)[8:-6] for f in glob.glob(D + '/answers-*.jsonl')); R = {n: [json.loads(l) for l in open(f'{D}/answers-{n}.jsonl')] for n in N}
def pct(s): return f"{100 * sum(r['ok'] for r in s) / len(s):3.0f}%" if s else '  - '
for kind in ('act', 'move', 'look'):
    print(f'\n{kind:22}' + ''.join(f'{n:>11}' for n in N))
    for mode in ('words', 'map', 'view', 'map+view', 'words+map'):
        row = [[r for r in R[n] if r['kind'] == kind and r['mode'] == mode] for n in N]
        if any(row): print(f'  {mode:20}' + ''.join(f'{pct(s):>11}' for s in row))
for kind, mode in (('act', 'map'), ('move', 'words'), ('move', 'map'), ('look', 'view')):
    tags = sorted({r['tag'].split('/')[0] for n in N for r in R[n] if r['kind'] == kind}); print(f'\n{kind} by {mode}' + ' ' * (13 - len(mode)) + ''.join(f'{n:>11}' for n in N))
    for t in tags: print(f'  {t:20}' + ''.join(f"{pct([r for r in R[n] if r['kind'] == kind and r['mode'] == mode and r['tag'].split('/')[0] == t]):>11}" for n in N))
    c = collections.Counter(r['choice'] for r in R[N[0]] if r['kind'] == kind and r['mode'] == mode and not r['ok']); print('   wrong answers of', N[0], dict(c))
