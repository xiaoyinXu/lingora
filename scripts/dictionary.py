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

with tempfile.TemporaryDirectory(dir=root) as temp:
    path = Path(temp) / target.name
    db = sqlite3.connect(path)
    with db:
        db.execute('CREATE TABLE dictionary(word TEXT COLLATE NOCASE, phonetic TEXT, translation TEXT, definition TEXT, tag TEXT, exchange TEXT, frequency INTEGER)')
        db.executemany('INSERT INTO dictionary VALUES (?,?,?,?,?,?,?)', rows())
        db.execute('CREATE INDEX words_by_name ON dictionary(word)')
        count, = db.execute('SELECT count(*) FROM dictionary').fetchone()
        if count < 770000:
            raise ValueError(f'Incomplete ECDICT data ({count} entries)')
    db.close()
    path.replace(target)
    print(f'ECDICT: {count:,} entries')
