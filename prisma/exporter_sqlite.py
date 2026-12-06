"""
Transfert SQLite → Neon (1/2) : exporter l'ancienne base locale en JSON
======================================================================

Lit prisma/dev.db (l'ancienne base SQLite) et écrit prisma/export-sqlite.json.
Aucune installation nécessaire : sqlite3 et json font partie de Python.

Lancer (depuis la racine du projet) :  python prisma/exporter_sqlite.py
Puis :                                 node prisma/importer_vers_neon.mjs
"""

import json
import sqlite3
from pathlib import Path

DOSSIER = Path(__file__).parent
BASE = DOSSIER / "dev.db"
SORTIE = DOSSIER / "export-sqlite.json"

if not BASE.exists():
    raise SystemExit(f"❌ Base introuvable : {BASE}")

connexion = sqlite3.connect(BASE)
connexion.row_factory = sqlite3.Row
tables = [r["name"] for r in connexion.execute(
    "SELECT name FROM sqlite_master WHERE type = 'table' "
    "AND name NOT LIKE 'sqlite_%' AND name <> '_prisma_migrations' ORDER BY name")]

export = {}
for table in tables:
    lignes = [dict(r) for r in connexion.execute(f'SELECT * FROM "{table}"')]
    export[table] = lignes
    print(f"  {table:<24} {len(lignes):>5} ligne(s)")
connexion.close()

SORTIE.write_text(json.dumps(export, ensure_ascii=False, indent=1), encoding="utf-8")
print(f"\n✅ Export terminé → {SORTIE.relative_to(DOSSIER.parent)}")
