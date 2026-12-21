"""Build the read-only dictionary from the bundled full ECDICT snapshot."""
import csv
import gzip
import sqlite3
import tempfile
from pathlib import Path

root = Path(__file__).resolve().parents[1] / 'resources'
source = root / 'ecdict.csv.gz'
target = root / 'dictionary.db'
if target.exists() and target.stat().st_mtime >= max(source.stat().st_mtime, Path(__file__).stat().st_mtime):
    raise SystemExit()

def rows():
    with gzip.open(source, 'rt', encoding='utf-8-sig', newline='') as stream:
        for item in csv.DictReader(stream):
            yield tuple(item[k].replace('\\n', '\n') for k in
                        ('word', 'phonetic', 'translation', 'definition', 'tag', 'exchange')) + (int(item['frq'] or 0) or 999999,)

def spelling_keys(db):
    # Match desktop/spelling.ts. Share deletion keys across long words with
    # the same prefix. Verify the complete spelling at query time.
    for rowid, word, common in db.execute("""
        SELECT rowid, word, frequency < 999999 OR tag <> '' FROM dictionary
        WHERE length(word) BETWEEN 2 AND 32 AND word NOT GLOB '*[^a-zA-Z]*'
          AND (translation <> '' OR definition <> '')
    """):
        prefix = word[:7].lower()
        keys = {prefix}
        for _ in range(2 if common and len(word) >= 4 else 1):
            keys.update({key[:i] + key[i+1:] for key in keys for i in range(len(key))})
        for key in keys:
            if len(key) >= 2:
                yield key, rowid

with tempfile.TemporaryDirectory(dir=root) as temp:
    path = Path(temp) / target.name
    db = sqlite3.connect(path)
    with db:
        db.execute('CREATE TABLE dictionary(word TEXT COLLATE NOCASE, phonetic TEXT, translation TEXT, definition TEXT, tag TEXT, exchange TEXT, frequency INTEGER)')
        db.executemany('INSERT INTO dictionary VALUES (?,?,?,?,?,?,?)', rows())
        db.execute('CREATE INDEX words_by_name ON dictionary(word)')
        db.execute('CREATE TABLE spelling(key TEXT, id INTEGER, PRIMARY KEY(key,id)) WITHOUT ROWID')
        db.executemany('INSERT INTO spelling VALUES (?,?)', spelling_keys(db))
        count, = db.execute('SELECT count(*) FROM dictionary').fetchone()
        if count < 770000:
            raise ValueError(f'Incomplete ECDICT data ({count} entries)')
    db.close()
    path.replace(target)
    print(f'ECDICT: {count:,} entries')
