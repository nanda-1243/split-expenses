"""Trial only: compare freshly built files with the ones of an earlier release, entry by entry."""
import subprocess, sys, zipfile, glob, os, re
sdk = os.environ['ANDROID_HOME']
bt = sorted(glob.glob(sdk + '/build-tools/*/'), key=lambda p: [int(x) if x.isdigit() else 0 for x in re.split(r'[./-]', os.path.basename(p.rstrip('/')))])[-1]
def run(*a):
    r = subprocess.run(a, capture_output=True, text=True); return r.stdout + r.stderr
def entries(p):
    return {i.filename: (i.CRC, i.file_size) for i in zipfile.ZipFile(p).infolist()}
def facts(p):
    if p.endswith('.aab'):
        signer = re.findall(r'SHA256: ([0-9A-F:]+)', run('keytool', '-printcert', '-jarfile', p))[:1]
        return {'signer': signer, 'archs': sorted({e.split('/')[2] for e in entries(p) if e.startswith('base/lib/')})}
    b = run(bt + 'aapt2', 'dump', 'badging', p)
    return {
        'package': re.search(r"package: name='([^']+)' versionCode='(\d+)' versionName='([^']+)'", b).groups(),
        'sdk': re.findall(r"(?:minS|targetS|s)dkVersion:'(\d+)'", b),
        'archs': re.search(r"^native-code: (.*)$", b, re.M).group(1),
        'signer': re.findall(r'certificate SHA-256 digest: (\w+)', run(bt + 'apksigner', 'verify', '--print-certs', p))[:1],
        'permissions': sorted(set(re.findall(r"uses-permission[^:]*: name='([^']+)'", b))),
        'components': sorted(set(re.findall(r'"([\w.$]+)" \(Raw', run(bt + 'aapt2', 'dump', 'xmltree', '--file', 'AndroidManifest.xml', p)))),
    }
bad = 0
for old, new in zip(sys.argv[1::2], sys.argv[2::2]):
    print(f'\n=== {os.path.basename(old)} ({os.path.getsize(old)}) vs {os.path.basename(new)} ({os.path.getsize(new)})')
    a, b = facts(old), facts(new)
    for k in a:
        same = a[k] == b[k]; bad += not same
        show = b[k] if k not in ('permissions', 'components') else f'{len(b[k])} entries'
        print(f"  {'SAME' if same else 'DIFFERENT'} {k}: {show}" + ('' if same else f'\n     was {a[k]}\n     now {b[k]}'))
    ea, eb = entries(old), entries(new)
    print(f'  files inside: {len(ea)} then, {len(eb)} now; only then: {sorted(set(ea)-set(eb))[:10]}; only now: {sorted(set(eb)-set(ea))[:10]}')
    diff = [n for n in ea if n in eb and ea[n] != eb[n]]
    print(f'  {len(ea)-len(diff)} identical, {len(diff)} differ:')
    for n in diff[:60]: print(f'     {n}: {ea[n][1]} -> {eb[n][1]} bytes')
print('\nVERDICT:', 'package, versions, architectures, signer, permissions all the same' if not bad else f'{bad} facts differ')
sys.exit(1 if bad else 0)
