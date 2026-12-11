#!/usr/bin/env python3
"""Build the MoreCertifs catalog from the course folders of this repository.

Walks every top-level course folder, reads its README tables when there are
some (module titles, sections, slide counts, YouTube links), and falls back
to the file names otherwise. Writes:
  - morecertifs/public/catalog.json   (offline fallback for the apps)
  - morecertifs/supabase/seed.sql         (upsert into the mc_* tables)

Usage: python3 morecertifs/scripts/generate_catalog.py
"""
import hashlib
import json
import os
import re
import sys
import urllib.parse

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT_JSON = os.path.join(ROOT, "morecertifs", "public", "catalog.json")
OUT_SQL = os.path.join(ROOT, "morecertifs", "supabase", "seed.sql")
REPO = "HamzaBENAZOUZ/More-Certs"
BRANCH = "main"
SKIP_DIRS = {".git", ".vscode", "morecertifs", ".github", "node_modules"}
RESOURCE_EXT = {".pdf", ".py", ".sql", ".zip", ".md", ".html", ".xlsx", ".ipynb", ".js", ".json", ".yml", ".yaml", ".tf", ".txt", ".csv"}
SKIP_FILES = {".gitkeep", ".DS_Store"}

PROVIDERS = [
    ("Claude", "Anthropic"),
    ("AWS", "AWS"),
    ("Databricks", "Databricks"),
    ("Google Cloud", "Google Cloud"),
    ("Microsoft", "Microsoft"),
    ("HashiCorp", "HashiCorp"),
    ("Kubernetes", "CNCF"),
    ("PMI", "PMI"),
    ("SnowPro", "Snowflake"),
    ("Python", "Python Institute"),
    ("GitHub", "GitHub"),
    ("SQL", "Data & SQL"),
    ("Data Engineers", "Data & SQL"),
]


def slugify(s):
    s = s.lower()
    s = re.sub(r"[^a-z0-9]+", "-", s)
    return s.strip("-")


def provider_for(name):
    for key, prov in PROVIDERS:
        if key.lower() in name.lower():
            return prov
    return "Autres"


def parse_folder_name(name):
    hours = None
    m = re.search(r"\[(\d+(?:\.\d+)?)\+?\s*Hours?\]", name)
    if m:
        hours = float(m.group(1))
    title = re.sub(r"\s*\[[^\]]*\]", "", name)
    title = re.sub(r"\s*-\s*Pass on Your First Try", "", title, flags=re.I)
    title = re.sub(r"\s*Full Course\s*", " ", title, flags=re.I)
    title = re.sub(r"\s+", " ", title).strip(" -–")
    code = None
    for pat in [r"\(([A-Z0-9][A-Z0-9\-]+[0-9A-Z])\)", r"\b([A-Z]{2,5}-[A-Z]?\d{2,3}(?:-\d{2})?)\b", r"\((\d{3})\)"]:
        m = re.search(pat, name)
        if m:
            code = m.group(1)
            break
    if code and re.fullmatch(r"\d{3}", code):
        code = "TA-" + code  # Terraform Associate 004
    if "SnowPro" in name and not code:
        code = "COF-C03"
    lname = name.lower()
    if "hands-on" in lname:
        kind = "hands-on"
    elif code:
        kind = "certification"
    else:
        kind = "course"
    return title, code, hours, kind


def code_from_files(folder):
    counts = {}
    for f in os.listdir(folder):
        m = re.match(r"^([A-Za-z][A-Za-z0-9\-]*?)-\d{2}-", f)
        if m and f.endswith(".pdf"):
            counts[m.group(1)] = counts.get(m.group(1), 0) + 1
    if not counts:
        return None
    best = max(counts, key=counts.get)
    if len(best) > 12:  # long course names such as Advanced-SQL-for-Analytics
        return None
    return best


def find_readme(folder):
    cands = []
    for dirpath, dirnames, filenames in os.walk(folder):
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
        depth = os.path.relpath(dirpath, folder).count(os.sep)
        if depth > 1:
            continue
        for f in filenames:
            if f.lower().startswith("readme") and f.lower().endswith(".md"):
                cands.append(os.path.join(dirpath, f))
    # prefer one that has a Download table
    for c in cands:
        with open(c, encoding="utf-8", errors="replace") as fh:
            if "[Download](" in fh.read():
                return c
    return cands[0] if cands else None


LINK_RE = re.compile(r"\[[^\]]*\]\(([^)]+)\)")


def parse_readme(path):
    info = {"title": None, "youtube": [], "summary": None, "rows": {}, "sections": []}
    if not path:
        return info
    with open(path, encoding="utf-8", errors="replace") as fh:
        lines = fh.read().splitlines()
    section = None
    header = None
    for i, line in enumerate(lines):
        s = line.strip()
        if s.startswith("# ") and not info["title"]:
            info["title"] = re.sub(r"\s+—\s+Course (Slides|Materials)$", "", s[2:]).strip()
            continue
        if info["summary"] is None and s and not s.startswith("#") and not s.startswith("**") and not s.startswith("|") and i < 8:
            # first paragraph
            para = [s]
            j = i + 1
            while j < len(lines) and lines[j].strip() and not lines[j].strip().startswith(("#", "**", "|", "-")):
                para.append(lines[j].strip())
                j += 1
            info["summary"] = re.sub(r"\*\*|__|`", "", " ".join(para))
        for m in re.finditer(r"https://youtu\.be/[A-Za-z0-9_\-]+", s):
            if m.group(0) not in info["youtube"]:
                info["youtube"].append(m.group(0))
        if s.startswith("### "):
            section = s[4:].strip()
            if section not in info["sections"]:
                info["sections"].append(section)
            header = None
            continue
        if s.startswith("|"):
            cells = [c.strip() for c in s.strip("|").split("|")]
            if header is None:
                header = [c.lower() for c in cells]
                continue
            if all(set(c) <= set("-: ") for c in cells):
                continue
            row = dict(zip(header, cells))
            link = None
            for c in cells:
                m = LINK_RE.search(c)
                if m and (not m.group(1).startswith("http") or "/blob/" in m.group(1) or "/raw/" in m.group(1)):
                    link = urllib.parse.unquote(m.group(1))
            if not link:
                continue
            title = row.get("module") or row.get("exam") or row.get("paper") or row.get("set") or cells[1] if len(cells) > 1 else None
            title = LINK_RE.sub(lambda mm: "", title or "").strip(" _*")
            slides = row.get("slides")
            try:
                slides = int(slides) if slides else None
            except ValueError:
                slides = None
            num = row.get("#")
            info["rows"][os.path.basename(link)] = {
                "title": title or None,
                "section": section,
                "slides": slides,
                "number": None if num in (None, "—", "-", "") else num,
                "runs": row.get("runs"),
            }
        else:
            header = None if not s.startswith("|") and s else header
        m = re.match(r"\*\*\[Complete deck[^\]]*\]\(([^)]+)\)\*\*", s)
        if m:
            info["rows"][os.path.basename(urllib.parse.unquote(m.group(1)))] = {
                "title": "Deck complet (toutes les slides)", "section": "Deck complet", "slides": None, "number": None, "runs": None,
            }
    return info


def pretty_from_filename(fname, code):
    base = os.path.splitext(fname)[0]
    num = None
    prefix = code_prefix = None
    m = re.match(r"^(.*?-)(\d{2})-(.+)$", base)
    if code:
        # the code may itself contain "-NN" (PCEP-30-02): strip any prefix ending with the code
        idx = base.lower().find(code.lower() + "-")
        if idx >= 0:
            rest = base[idx + len(code) + 1:]
            m2 = re.match(r"^(\d{2})-(.+)$", rest)
            if m2:
                num, base = m2.group(1), m2.group(2)
                m = None
    if m:
        num, base = m.group(2), m.group(3)
    words = re.sub(r"[_\-]+", " ", base).strip()
    title = words[:1].upper() + words[1:] if words else fname
    return num, title


def file_type(fname):
    ext = os.path.splitext(fname)[1].lower().lstrip(".")
    return ext or "file"


def gh_urls(rel):
    q = urllib.parse.quote(rel)
    return (
        f"https://github.com/{REPO}/blob/{BRANCH}/{q}",
        f"https://raw.githubusercontent.com/{REPO}/{BRANCH}/{q}",
    )


def build():
    certs = []
    for name in sorted(os.listdir(ROOT)):
        folder = os.path.join(ROOT, name)
        if not os.path.isdir(folder) or name in SKIP_DIRS or name.startswith("."):
            continue
        title, code, hours, kind = parse_folder_name(name)
        if not code:
            code = code_from_files(folder)
            if code and kind == "course" and "exam" in name.lower() or (code and "certified" in name.lower()):
                kind = "certification"
        readme = find_readme(folder)
        info = parse_readme(readme)
        cert_id = slugify(code) if code else slugify(title)
        resources = []
        for dirpath, dirnames, filenames in os.walk(folder):
            dirnames[:] = sorted(d for d in dirnames if d not in SKIP_DIRS and not d.startswith("."))
            for f in sorted(filenames):
                if f in SKIP_FILES or os.path.splitext(f)[1].lower() not in RESOURCE_EXT:
                    continue
                full = os.path.join(dirpath, f)
                rel = os.path.relpath(full, ROOT).replace(os.sep, "/")
                sub = os.path.relpath(dirpath, folder).replace(os.sep, "/")
                row = info["rows"].get(f)
                num, auto_title = pretty_from_filename(f, code)
                is_deck = "complete-slide-deck" in f
                if f.lower().startswith("readme"):
                    section, rtitle = "Documentation", "README — " + (sub if sub != "." else "présentation")
                elif row:
                    section, rtitle = row["section"], row["title"] or auto_title
                    num = None if is_deck else (row["number"] or num)
                elif is_deck:
                    section, rtitle = "Deck complet", "Deck complet (toutes les slides)"
                elif f.endswith(".pdf"):
                    section, rtitle = "Modules", auto_title
                else:
                    section = "Fichiers" + ("" if sub == "." else f" · {sub}")
                    rtitle = f
                resources.append({
                    "id": hashlib.md5(rel.encode()).hexdigest()[:16],  # = left(md5(file_path), 16) in SQL
                    "certification_id": cert_id,
                    "number": num,
                    "title": rtitle,
                    "section": section,
                    "file_path": rel,
                    "file_type": file_type(f),
                    "slides": row["slides"] if row else None,
                    "size_bytes": os.path.getsize(full),
                    "is_complete_deck": is_deck,
                })
        # order: README sections order, then numbers, then the rest
        sec_order = {s: i for i, s in enumerate(["Documentation", "Deck complet"] + info["sections"] + ["Modules"])}
        def key(r):
            return (sec_order.get(r["section"], 999), r["section"], r["number"] or "99", r["title"])
        resources.sort(key=key)
        for i, r in enumerate(resources):
            r["position"] = i + 1
        studyable = [r for r in resources if r["file_type"] == "pdf" and not r["is_complete_deck"]]
        if not studyable:
            studyable = [r for r in resources if r["section"] != "Documentation"]
        slides_total = sum(r["slides"] or 0 for r in resources if not r["is_complete_deck"]) or None
        certs.append({
            "id": cert_id,
            "code": code,
            "title": info["title"] if info["title"] and kind == "certification" else title,
            "provider": provider_for(name),
            "kind": kind,
            "hours": hours,
            "folder": name,
            "summary": info["summary"],
            "youtube_urls": info["youtube"],
            "folder_url": f"https://github.com/{REPO}/tree/{BRANCH}/{urllib.parse.quote(name)}",
            "module_count": len(studyable),
            "slide_count": slides_total,
            "resources": resources,
        })
    order = {"certification": 0, "course": 1, "hands-on": 2}
    certs.sort(key=lambda c: (order[c["kind"]], c["provider"], c["title"]))
    for i, c in enumerate(certs):
        c["sort_order"] = i + 1
    return certs


def sql_lit(v):
    if v is None:
        return "null"
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (int, float)):
        return repr(v)
    if isinstance(v, list):
        return "array[" + ",".join(sql_lit(x) for x in v) + "]::text[]" if v else "'{}'::text[]"
    return "'" + str(v).replace("'", "''") + "'"


def write_sql(certs):
    """Compact, idempotent seed: resources travel as JSON and are expanded in SQL.

    Resource ids are left(md5(file_path), 16), the same as in catalog.json.
    """
    cert_cols = ["id", "code", "title", "provider", "kind", "hours", "folder", "summary", "youtube_urls", "folder_url", "module_count", "slide_count", "sort_order"]
    out = ["-- Generated by morecertifs/scripts/generate_catalog.py. Do not edit by hand.",
           "-- Each statement can be run on its own (they are separated by blank lines).", ""]
    out.append("insert into public.mc_certifications (" + ",".join(cert_cols) + ") values\n" +
               ",\n".join("(" + ",".join(sql_lit(c[k]) for k in cert_cols) + ")" for c in certs) +
               "\non conflict (id) do update set " + ", ".join(f"{k}=excluded.{k}" for k in cert_cols[1:]) + ", updated_at=now();")
    out.append("")
    chunk, size = [], 0
    chunks = []
    for c in certs:
        secs, rows = [], []
        for r in c["resources"]:
            if r["section"] not in secs:
                secs.append(r["section"])
            rows.append([r["number"], r["title"], secs.index(r["section"]), r["file_path"][len(c["folder"]) + 1:], r["slides"], r["size_bytes"]])
        item = {"c": c["id"], "s": secs, "r": rows}
        n = len(json.dumps(item, ensure_ascii=False))
        if chunk and size + n > 30000:
            chunks.append(chunk); chunk, size = [], 0
        chunk.append(item); size += n
    if chunk:
        chunks.append(chunk)
    for ch in chunks:
        payload = json.dumps(ch, ensure_ascii=False, separators=(",", ":")).replace("'", "''")
        out.append(f"""with d as (select '{payload}'::jsonb as j),
rows as (
  select m.id as certification_id, m.folder || '/' || (r.v->>3) as file_path, r.pos::int as position,
         r.v->>0 as number, r.v->>1 as title, c.v->'s'->>((r.v->>2)::int) as section,
         (r.v->>4)::int as slides, (r.v->>5)::bigint as size_bytes, r.v->>3 as rel
  from d, jsonb_array_elements(d.j) c(v)
  join public.mc_certifications m on m.id = c.v->>'c',
  jsonb_array_elements(c.v->'r') with ordinality r(v, pos)
),
gone as (  -- files removed from the repository
  delete from public.mc_resources x
  where x.certification_id in (select certification_id from rows)
    and x.id not in (select left(md5(file_path), 16) from rows)
)
insert into public.mc_resources (id, certification_id, position, number, title, section, file_path, file_type, slides, size_bytes, is_complete_deck)
select left(md5(file_path), 16), certification_id, position, number, title, section, file_path,
       lower(coalesce(substring(rel from '\\.([A-Za-z0-9]+)$'), 'file')), slides, size_bytes, rel like '%complete-slide-deck%'
from rows
on conflict (id) do update set certification_id=excluded.certification_id, position=excluded.position, number=excluded.number,
  title=excluded.title, section=excluded.section, file_path=excluded.file_path, file_type=excluded.file_type,
  slides=excluded.slides, size_bytes=excluded.size_bytes, is_complete_deck=excluded.is_complete_deck;""")
        out.append("")
    cids = ",".join(sql_lit(c["id"]) for c in certs)
    out.append(f"delete from public.mc_certifications where id not in ({cids});")
    os.makedirs(os.path.dirname(OUT_SQL), exist_ok=True)
    os.makedirs(os.path.dirname(OUT_SQL), exist_ok=True)
    with open(OUT_SQL, "w", encoding="utf-8") as fh:
        fh.write("\n".join(out) + "\n")


def main():
    certs = build()
    os.makedirs(os.path.dirname(OUT_JSON), exist_ok=True)
    with open(OUT_JSON, "w", encoding="utf-8") as fh:
        json.dump({"repo": REPO, "branch": BRANCH, "certifications": certs}, fh, ensure_ascii=False, separators=(",", ":"))
    write_sql(certs)
    n = sum(len(c["resources"]) for c in certs)
    print(f"{len(certs)} parcours, {n} ressources", file=sys.stderr)


if __name__ == "__main__":
    main()
