"""Lock the public copy of the app behind one shared password.

  py tools/lock.py set     choose a password (in a small window, never stored), then lock the files
  py tools/lock.py seal    lock evidence.js and live.json again after a change, with the same password
  py tools/lock.py check   make sure the locked files match the readable ones

evidence.js and live.json stay on this computer. Only evidence.enc, live.enc and lock.json are posted.
A random key locks the files. lock.json holds that key, locked with the password. This computer keeps a copy
of the key in KEYFILE so that the daily update can post without the password.
"""
import base64, ctypes, hashlib, json, os, re, sys, unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
KEYFILE = Path(os.environ.get('SPERO_KEYFILE') or Path.home() / '.spero-farm-policy' / 'content-key')
FILES = {'evidence.enc': 'evidence.js', 'live.enc': 'live.json'}
ROUNDS = 1_000_000
b64, unb64 = lambda b: base64.b64encode(b).decode(), base64.b64decode


class _Info(ctypes.Structure):
    _fields_ = [('cbSize', ctypes.c_ulong), ('dwInfoVersion', ctypes.c_ulong), ('pbNonce', ctypes.c_void_p), ('cbNonce', ctypes.c_ulong),
                ('pbAuthData', ctypes.c_void_p), ('cbAuthData', ctypes.c_ulong), ('pbTag', ctypes.c_void_p), ('cbTag', ctypes.c_ulong),
                ('pbMacContext', ctypes.c_void_p), ('cbMacContext', ctypes.c_ulong), ('cbAAD', ctypes.c_ulong), ('cbData', ctypes.c_ulonglong), ('dwFlags', ctypes.c_ulong)]


def _gcm(key, nonce, data, label, tag=None):
    """AES-256-GCM from Windows itself. With a tag it unlocks, without one it locks"""
    bc = ctypes.WinDLL('bcrypt')
    def ok(status, what):
        if status & 0xffffffff:
            raise ValueError(f'{what} failed ({status & 0xffffffff:#x})')
    alg, k = ctypes.c_void_p(), ctypes.c_void_p()
    ok(bc.BCryptOpenAlgorithmProvider(ctypes.byref(alg), ctypes.c_wchar_p('AES'), None, 0), 'Opening AES')
    try:
        mode = ctypes.create_unicode_buffer('ChainingModeGCM')
        ok(bc.BCryptSetProperty(alg, ctypes.c_wchar_p('ChainingMode'), mode, ctypes.sizeof(mode), 0), 'Choosing GCM')
        ok(bc.BCryptGenerateSymmetricKey(alg, ctypes.byref(k), None, 0, key, len(key), 0), 'Loading the key')
        n, a = ctypes.create_string_buffer(nonce, len(nonce)), ctypes.create_string_buffer(label, len(label))
        t = ctypes.create_string_buffer(tag or bytes(16), 16)
        info = _Info(cbSize=ctypes.sizeof(_Info), dwInfoVersion=1, pbNonce=ctypes.cast(n, ctypes.c_void_p), cbNonce=len(nonce),
                     pbAuthData=ctypes.cast(a, ctypes.c_void_p), cbAuthData=len(label), pbTag=ctypes.cast(t, ctypes.c_void_p), cbTag=16)
        out, done = ctypes.create_string_buffer(len(data) or 1), ctypes.c_ulong()
        run = bc.BCryptDecrypt if tag else bc.BCryptEncrypt
        ok(run(k, data, len(data), ctypes.byref(info), None, 0, out, len(data), ctypes.byref(done), 0), 'Unlocking' if tag else 'Locking')
        return out.raw[:done.value], t.raw
    finally:
        if k: bc.BCryptDestroyKey(k)
        bc.BCryptCloseAlgorithmProvider(alg, 0)


def lock(key, label, data):
    nonce = os.urandom(12)
    body, tag = _gcm(key, nonce, data, label.encode())
    return nonce + body + tag


def unlock(key, label, blob):
    return _gcm(key, blob[:12], blob[12:-16], label.encode(), blob[-16:])[0]


def load_key():
    if not KEYFILE.exists():
        sys.exit('The key for the locked site is not on this computer. Nothing was posted. Ask the user.')
    return unb64(KEYFILE.read_text().strip())


def readable(name):
    return (ROOT / FILES[name]).read_bytes().replace(b'\r\n', b'\n')


def seal(key, names=FILES):
    for n in names:
        blob = lock(key, n, readable(n))
        assert unlock(key, n, blob) == readable(n)
        (ROOT / n).write_bytes(blob)


def matches(key, name):
    try:
        return unlock(key, name, (ROOT / name).read_bytes()) == readable(name)
    except (OSError, ValueError):
        return False


def tidy(p):
    """Spaces and capitals do not matter, so the password is easy to type on a phone. The web page does the same"""
    return ' '.join(unicodedata.normalize('NFKC', p).split()).lower()


TEAM = {'password', 'spero', 'debate', 'policy', 'family', 'farm', 'stoa', 'briefing'}
EXAMPLE = 'copper window marble giraffe'
PHRASE = set('the a an is was are of and so for my your our his her in on to with i we you he she it that this be not all lord god jesus christ love shepherd '
             'january february march april may june july august september october november december'.split())


def weak(p):
    """Why a password is too easy to guess, or '' if it is fine. Anyone can download the locked files and guess forever"""
    words = p.split()
    if len(words) < 4:
        return 'Use at least four words, with spaces between them.'
    if len(set(words)) < len(words) or min(map(len, words)) < 3 or len(''.join(words)) < 16:
        return 'Use four different words of at least three letters, and 16 letters or more in all.'
    if set(words) & PHRASE or re.search(r'\d{4}|abcd|qwer|asdf|zxcv', p):
        return 'That looks like a phrase, a verse, a date or keys in a row. Use unrelated words.'
    if set(words) & TEAM:
        return 'Leave out words about the family, the club or the app.'
    if set(words) & set(EXAMPLE.split()):
        return 'Choose your own words, not the ones in the example.'
    return ''


def key_id(key):
    """Shows that lock.json belongs to a key, without giving the key away"""
    return hashlib.sha256(b'spero key id' + key).hexdigest()[:16]


def check(key):
    """What is wrong with the locked files, or []"""
    try:
        bad = [] if json.loads((ROOT / 'lock.json').read_text(encoding='utf-8'))['id'] == key_id(key) else ['lock.json']
    except (OSError, ValueError, KeyError):
        bad = ['lock.json']
    return bad + [n for n in FILES if not matches(key, n)]


def set_password(p):
    """The key is saved first. If anything after that fails, check and seal both say to run set again"""
    key, salt, nonce = os.urandom(32), os.urandom(16), os.urandom(12)
    body, tag = _gcm(hashlib.pbkdf2_hmac('sha256', p.encode(), salt, ROUNDS), nonce, key, b'lock.json')
    KEYFILE.parent.mkdir(parents=True, exist_ok=True)
    KEYFILE.write_text(b64(key))
    seal(key)
    (ROOT / 'lock.json').write_text(json.dumps({'v': 1, 'id': key_id(key), 'rounds': ROUNDS, 'salt': b64(salt), 'key': b64(nonce + body + tag)}) + '\n', encoding='utf-8', newline='\n')
    if check(key):
        sys.exit('Locking did not finish. Run this again.')


def window():
    """A small window for choosing the password. Returns it with its box, button and message, for testing"""
    import tkinter as tk
    w = tk.Tk()
    w.title('Farm policy app password'); w.configure(padx=28, pady=22, bg='white'); w.resizable(False, False); w.done = False
    font = lambda size, *style: ('Segoe UI', size, *style)
    def line(text, size=11, *style, color='#222222'):
        t = tk.Label(w, text=text, font=font(size, *style), fg=color, bg='white', justify='left', anchor='w', wraplength=520)
        t.pack(fill='x', pady=(0, 10)); return t
    line('Choose the password for the farm policy app', 15, 'bold')
    line(f'Use four or more unrelated words, in the style of "{EXAMPLE}". Do not use names, birthdays or a Bible verse. Capitals and extra spaces do not matter.')
    line('Write it down first. It cannot be recovered. You can see the words as you type, so check that no one is looking.')
    box = tk.Entry(w, font=font(15), width=42, relief='solid', borderwidth=1); box.pack(fill='x', ipady=6, pady=(0, 10))
    hide = tk.BooleanVar(w)
    tk.Checkbutton(w, text='Hide the words', variable=hide, font=font(11), bg='white', command=lambda: box.config(show='\u2022' if hide.get() else '')).pack(anchor='w', pady=(0, 10))
    note = line('', color='#a11212')
    def save(_=None):
        if w.done: return w.destroy()
        p = tidy(box.get())
        if weak(p):
            note.config(text=weak(p), fg='#a11212'); box.focus_set(); return
        note.config(text='Locking the files...', fg='#222222'); w.update_idletasks()
        try:
            set_password(p)
        except (Exception, SystemExit):
            note.config(text='Locking did not finish. Press the button to try again, or tell Claude.', fg='#a11212'); return
        w.done = True
        box.delete(0, 'end'); box.config(state='disabled')
        note.config(text='Done. The files are locked on this computer, and nothing has been posted yet. Tell Claude the password is set, but not what it is.', fg='#17632f')
        button.config(text='Close')
    button = tk.Button(w, text='Set password', command=save, font=font(12, 'bold'), padx=16, pady=6); button.pack(anchor='e')
    w.bind('<Return>', save)
    w.attributes('-topmost', True); w.lift(); w.after(200, box.focus_force)
    return w, box, button, note


def main():
    job = sys.argv[1] if len(sys.argv) == 2 else ''
    if job == 'set':
        w = window()[0]; w.mainloop()
        print('The password is set and the files are locked. Nothing has been posted.' if w.done else 'Closed without setting a password.')
    elif job == 'seal':
        k = load_key()
        if 'lock.json' in check(k):
            sys.exit('lock.json does not belong to the key on this computer. Nothing was locked. Run set again, or ask the user.')
        seal(k); print('Locked evidence.enc and live.enc. They still have to be committed and posted.')
    elif job == 'check':
        bad = check(load_key())
        sys.exit('These do not match the key or the readable files: ' + ', '.join(bad)) if bad else print('The locked files match the readable ones.')
    else:
        sys.exit(__doc__)


if __name__ == '__main__':
    main()
