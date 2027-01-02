"""Check live.json, then post it (and nothing else) to the public site.

  py tools/post_update.py --check    check only
  py tools/post_update.py            check, lock it as live.enc, commit that, push, confirm it is online

The public site is locked with a password, so live.json itself stays on this computer. See lock.py.
"""
import datetime, json, re, subprocess, sys, time, urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import lock

ROOT = Path(__file__).resolve().parent.parent
SITE = 'https://spero-debate.github.io/farm-policy/live.enc'
REMOTE = 'https://github.com/Spero-Debate/farm-policy.git'
DAY = re.compile(r'^20\d\d-\d\d-\d\d$')
NEWS = {'id', 'day', 'date', 'added', 'title', 'gist', 'why', 'source', 'url', 'status'}
CARD = {'day', 'side', 'tag', 'para', 'read', 'plain', 'use', 'note', 'checked', 'source', 'status', 'statusNote'}
SRC = ['authors', 'quals', 'title', 'pub', 'date', 'url', 'accessed']


KEY = lock.load_key()


def git(*a, ok=True):
    r = subprocess.run(['git', *a], cwd=ROOT, capture_output=True, text=True, encoding='utf-8')
    if ok and r.returncode:
        sys.exit(f'git {a[0]} failed: {r.stderr.strip()}')
    return r.stdout


def posted():
    """live.json as last posted"""
    r = subprocess.run(['git', 'show', 'HEAD:live.enc'], cwd=ROOT, capture_output=True)
    try:
        return json.loads(lock.unlock(KEY, 'live.enc', r.stdout))
    except ValueError:
        sys.exit('The posted update could not be unlocked with the key on this computer. Nothing was posted. Ask the user.')


def text(v):
    return isinstance(v, str) and v.strip() != ''


def problems(new, old, known, today):
    bad = []
    need = lambda ok, msg: ok or bad.append(msg)
    if not isinstance(new, dict) or set(new) != {'checked', 'news', 'cards', 'words'}:
        return ['live.json must have exactly: checked, news, cards, words']
    if not (isinstance(new['news'], list) and isinstance(new['cards'], dict) and isinstance(new['words'], list)):
        return ['news and words must be lists, and cards must be an object']
    need(DAY.match(str(new['checked'])) and old['checked'] <= new['checked'] <= today, 'checked must be a date no later than today and no earlier than before')
    ids = []
    for n in new['news']:
        w = f"news {n.get('id') if isinstance(n, dict) else n}: "
        if not isinstance(n, dict):
            bad.append(w + 'not an object'); continue
        ids.append(n.get('id'))
        need(set(n) <= NEWS, w + f'unknown fields {set(n) - NEWS}')
        need(all(text(n.get(k)) for k in ('id', 'title', 'gist', 'why', 'source', 'url')), w + 'a text field is missing')
        need(n.get('day') in range(1, 12), w + 'day must be 1 to 11')
        need(all(DAY.match(str(n.get(k))) and n[k] <= today for k in ('date', 'added')), w + 'bad date')
        need(str(n.get('url')).startswith('https://'), w + 'url must start with https')
        need(len(str(n.get('title'))) <= 90 and len(str(n.get('gist'))) <= 600 and len(str(n.get('why'))) <= 500, w + 'too long')
    need(len(ids) == len(set(ids)), 'two news items share an id')
    before = {n['id'] for n in old['news']}
    need(before <= set(ids), f'news items disappeared: {before - set(ids)}')
    need(sum(1 for i in ids if i not in before) <= 9, 'more than 9 new items at once')
    need(set(old['cards']) <= set(new['cards']), 'card changes disappeared')
    for i, c in new['cards'].items():
        w = f'card {i}: '
        if not isinstance(c, dict):
            bad.append(w + 'not an object'); continue
        need(set(c) <= CARD, w + f'unknown fields {set(c) - CARD}')
        need(c.get('status') in (None, 'outdated'), w + 'status can only be outdated')
        need(c.get('status') != 'outdated' or text(c.get('statusNote')), w + 'an outdated card needs a statusNote')
        if i in known:
            need(not {'para', 'read', 'source'} & set(c), w + 'the quote or source of an existing card cannot be changed here')
            continue
        s = c.get('source') if isinstance(c.get('source'), dict) else {}
        need(re.match(r'^n\d{8}[a-z]$', i), w + 'a new card id must look like n20270104a')
        need(all(text(c.get(k)) for k in ('tag', 'para', 'read', 'plain', 'use', 'checked')), w + 'a text field is missing')
        need(text(c.get('read')) and c['read'] in str(c.get('para')), w + 'read must be copied exactly from para')
        need(c.get('side') in ('aff', 'neg', 'both') and c.get('day') in range(1, 12), w + 'bad side or day')
        need(all(text(s.get(k)) for k in SRC), w + 'the citation is incomplete')
        need(re.match(r'^https://([\w-]+\.)*[\w-]+\.gov/', str(s.get('url'))), w + 'word-for-word quotes must link to a .gov page')
    for x in new['words']:
        ok = isinstance(x, dict) and set(x) <= {'term', 'also', 'def', 'group'} and text(x.get('term')) and text(x.get('def')) and isinstance(x.get('also', []), list) and all(text(a) for a in x.get('also', []))
        need(ok, f'word {x}: needs a term and a def, and also must be a list')
        need(not ok or len(x['def'].split()) <= 45, f'word {x}: explanation is too long')
    raw = json.dumps(new, ensure_ascii=False)
    need(not re.search(r'[\w.+-]+@[\w-]+\.\w+|[A-Z]:\\\\|/Users/|<[a-z/!]', raw, re.I), 'found an email address, a computer path or HTML')
    return bad


def main():
    new = json.loads((ROOT / 'live.json').read_text(encoding='utf-8'))
    check = '--check' in sys.argv
    if not check:
        if git('remote', 'get-url', 'origin').strip() != REMOTE or git('branch', '--show-current').strip() != 'main':
            sys.exit('Not the farm-policy main branch. Nothing was posted.')
        git('fetch', '-q', 'origin', 'main')
        if git('rev-parse', 'HEAD') != git('rev-parse', 'origin/main'):
            sys.exit('The local copy and the public site have different history. Nothing was posted. Ask the user.')
    if git('ls-files', 'live.json', 'evidence.js').strip():
        sys.exit('A readable file is set to be posted to the public site. Nothing was posted. Ask the user.')
    old = posted()
    known = {c['id'] for c in json.loads(re.search(r'window\.BRIEFING = (.*);\s*$', (ROOT / 'evidence.js').read_text(encoding='utf-8'), re.S).group(1))['cards']}
    bad = problems(new, old, known, datetime.date.today().isoformat())
    if bad:
        sys.exit('Nothing was posted. Fix these first:\n- ' + '\n- '.join(bad))
    print('live.json passed every check.')
    if check:
        return
    if new == old:
        print('Nothing changed, so there was nothing to post.')
        return
    if {'lock.json', 'evidence.enc'} & set(lock.check(KEY)):
        sys.exit('The locked files do not match the key on this computer. Nothing was posted. Ask the user.')
    lock.seal(KEY, ['live.enc'])
    git('commit', '-q', '-m', f"Daily update {new['checked']}\n\nCo-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>", '--only', '--', 'live.enc')
    git('push', '-q', 'origin', 'main')
    for _ in range(11):
        try:
            with urllib.request.urlopen(f'{SITE}?t={time.time()}', timeout=10) as r:
                if json.loads(lock.unlock(KEY, 'live.enc', r.read())) == new:
                    print('Posted. The public site shows the update.')
                    return
        except Exception:
            pass
        time.sleep(5)
    print('Pushed, but the public site had not refreshed after a minute. Check it again in a few minutes.')


main()
