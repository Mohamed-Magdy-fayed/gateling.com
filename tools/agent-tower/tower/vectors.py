"""Free, download-free text vectors: hashed character n-grams and words (works for Arabic and English),
stored in Postgres+pgvector (TOWER_PG_URL) or SQLite. A multilingual embedding model would rank better."""
import hashlib, json, math, re, sqlite3, os, time
import numpy as np
from . import config
from .input_filter import fold

HASH_DIM = 512

def _feats(text):
    t = " " + re.sub(r"[^\w\s]", " ", fold(text)) + " "
    t = re.sub(r"\s+", " ", t)
    for n in (3, 4):
        for i in range(len(t) - n + 1):
            yield t[i:i + n], 1.0
    for w in t.split():
        if len(w) > 2:
            yield "w:" + w, 2.0

def hashed_embed(text):
    v = np.zeros(HASH_DIM, dtype=np.float32)
    for f, w in _feats(text):
        h = int(hashlib.md5(f.encode()).hexdigest(), 16)
        v[h % HASH_DIM] += w * (1 if (h >> 9) & 1 else -1)
    n = np.linalg.norm(v)
    return v / n if n else v

# TOWER_EMBED=fastembed (default) uses a free multilingual model run locally (downloads ~220 MB from
# Hugging Face once). If it can't load, the tower falls back to the hashed vectors above.
EMBED_MODEL = os.environ.get("TOWER_EMBED_MODEL", "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2")
_fe = None
EMBEDDER = "hashed-char-ngrams"
DIM = HASH_DIM
if os.environ.get("TOWER_EMBED", "fastembed") == "fastembed":
    try:
        from fastembed import TextEmbedding
        _fe = TextEmbedding(model_name=EMBED_MODEL)
        DIM = len(next(iter(_fe.embed(["probe"]))))
        EMBEDDER = "fastembed:" + EMBED_MODEL
    except Exception as e:  # no package or no download: use the hashed vectors
        _fe = None
        print(f"[tower] fastembed unavailable ({type(e).__name__}); using hashed vectors")

# Cache similarity needed for a hit depends on the vectors.
CACHE_MIN = float(os.environ.get("TOWER_CACHE_MIN_SCORE", "0.88" if _fe else "0.80"))
RAG_MIN = float(os.environ.get("TOWER_RAG_MIN_SCORE", "0.30" if _fe else "0.12"))

def embed(text):
    if _fe is not None:
        v = np.array(next(iter(_fe.embed([text]))), dtype=np.float32)
        n = np.linalg.norm(v)
        return v / n if n else v
    return hashed_embed(text)

DOCS = f"tower_docs_{DIM}"
CACHE = f"tower_cache_{DIM}"

class Store:
    """Two tables: docs (RAG) and cache (answers). Same API on pgvector and SQLite."""
    def __init__(self):
        self.pg = bool(config.PG_URL)
        if self.pg:
            import psycopg
            self.conn = psycopg.connect(config.PG_URL, autocommit=True)
            c = self.conn.cursor()
            c.execute("create extension if not exists vector")
            c.execute(f"create table if not exists {DOCS} (id text primary key, title text, audience text, body text, emb vector({DIM}))")
            c.execute(f"create table if not exists {CACHE} (id serial primary key, scope text, query text, answer text, emb vector({DIM}), created double precision, hits int default 0)")
        else:
            os.makedirs(os.path.dirname(config.SQLITE_PATH), exist_ok=True)
            self.conn = sqlite3.connect(config.SQLITE_PATH, check_same_thread=False)
            self.conn.execute(f"create table if not exists {DOCS} (id text primary key, title text, audience text, body text, emb text)")
            self.conn.execute(f"create table if not exists {CACHE} (id integer primary key, scope text, query text, answer text, emb text, created real, hits int default 0)")
            self.conn.commit()

    @property
    def kind(self):
        return "postgres+pgvector" if self.pg else "sqlite"

    def load_docs(self, docs):
        for d in docs:
            e = embed(d["title"] + "\n" + d["body"])
            if self.pg:
                self.conn.execute(f"insert into {DOCS} values (%s,%s,%s,%s,%s) on conflict (id) do update set body=excluded.body, emb=excluded.emb",
                                  (d["id"], d["title"], d["audience"], d["body"], str(e.tolist())))
            else:
                self.conn.execute(f"insert or replace into {DOCS} values (?,?,?,?,?)", (d["id"], d["title"], d["audience"], d["body"], json.dumps(e.tolist())))
        if not self.pg:
            self.conn.commit()

    def search_docs(self, text, audiences, k):
        q = embed(text)
        if self.pg:
            rows = self.conn.execute(f"select id,title,audience,body, 1-(emb <=> %s::vector) as score from {DOCS} where audience = any(%s) order by emb <=> %s::vector limit %s",
                                     (str(q.tolist()), list(audiences), str(q.tolist()), k)).fetchall()
            hidden = self.conn.execute(f"select count(*) from {DOCS} where audience <> all(%s) and 1-(emb <=> %s::vector) > %s",
                                       (list(audiences), str(q.tolist()), RAG_MIN)).fetchone()[0]
        else:
            all_rows = self.conn.execute(f"select id,title,audience,body,emb from {DOCS}").fetchall()
            scored = [(r[0], r[1], r[2], r[3], float(np.dot(q, np.array(json.loads(r[4]))))) for r in all_rows]
            hidden = sum(1 for r in scored if r[2] not in audiences and r[4] > RAG_MIN)
            rows = sorted([r for r in scored if r[2] in audiences], key=lambda r: -r[4])[:k]
        return [dict(id=r[0], title=r[1], audience=r[2], body=r[3], score=round(float(r[4]), 3)) for r in rows], hidden

    def cache_get(self, scope, text):
        q = embed(text)
        cutoff = time.time() - config.CACHE_TTL_S
        if self.pg:
            row = self.conn.execute(f"select id, query, answer, 1-(emb <=> %s::vector) as s from {CACHE} where scope=%s and created>%s order by emb <=> %s::vector limit 1",
                                    (str(q.tolist()), scope, cutoff, str(q.tolist()))).fetchone()
        else:
            rows = self.conn.execute(f"select id, query, answer, emb from {CACHE} where scope=? and created>?", (scope, cutoff)).fetchall()
            row = max(((r[0], r[1], r[2], float(np.dot(q, np.array(json.loads(r[3]))))) for r in rows), key=lambda r: r[3], default=None)
        if not row:
            return None, None
        if row[3] >= CACHE_MIN:
            self.conn.execute((f"update {CACHE} set hits=hits+1 where id=%s" if self.pg else f"update {CACHE} set hits=hits+1 where id=?"), (row[0],))
            if not self.pg:
                self.conn.commit()
            return {"query": row[1], "answer": row[2], "score": round(row[3], 3)}, round(row[3], 3)
        return None, round(row[3], 3)

    def cache_put(self, scope, text, answer):
        e = embed(text)
        if self.pg:
            self.conn.execute(f"insert into {CACHE} (scope,query,answer,emb,created) values (%s,%s,%s,%s,%s)", (scope, text, answer, str(e.tolist()), time.time()))
        else:
            self.conn.execute(f"insert into {CACHE} (scope,query,answer,emb,created) values (?,?,?,?,?)", (scope, text, answer, json.dumps(e.tolist()), time.time()))
            self.conn.commit()

    def reset_cache(self):
        self.conn.execute(f"delete from {CACHE}")
        if not self.pg:
            self.conn.commit()
