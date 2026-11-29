#!/usr/bin/env python3
"""Inventaris field Prisma secara statis; tidak mengakses database/data pengguna."""
from pathlib import Path
import re
import sys


ROOT = Path(__file__).resolve().parents[2]
SCHEMA = ROOT / 'prisma' / 'schema.prisma'
OUTPUT = ROOT / 'rewrite' / 'docs' / 'migration-field-inventory.md'
SOURCE = SCHEMA.read_text(encoding='utf-8')
MODELS = set(re.findall(r'^model\s+(\w+)\s*\{', SOURCE, re.M))
BUILTINS = {'String', 'Boolean', 'Int', 'BigInt', 'Float', 'Decimal', 'DateTime', 'Json', 'Bytes'}
ENUMS = set(re.findall(r'^enum\s+(\w+)\s*\{', SOURCE, re.M))

rows = []
for name, body in re.findall(r'^model\s+(\w+)\s*\{(.*?)^\}', SOURCE, re.M | re.S):
    table_match = re.search(r'@@map\("([^"]+)"\)', body)
    table = table_match.group(1) if table_match else name
    fields = []
    for line in body.splitlines():
        line = line.split('//', 1)[0].strip()
        match = re.match(r'^(\w+)\s+([\w\[\]?]+)\b(.*)$', line)
        if not match or line.startswith('@@'):
            continue
        field, type_expr, attributes = match.groups()
        # The word boundary above may leave optional/list markers in attributes.
        match_type = re.match(r'^(\[\]|\?)', attributes)
        if match_type:
            type_expr += match_type.group(1)
            attributes = attributes[len(match_type.group(1)):]
        base_type = type_expr.replace('[]', '').replace('?', '')
        if base_type in MODELS:
            continue
        if base_type not in BUILTINS and base_type not in ENUMS:
            raise ValueError(f'Unknown type {base_type} in {name}.{field}')
        mapped = re.search(r'@map\("([^"]+)"\)', attributes)
        column = mapped.group(1) if mapped else field
        fields.append(f'{column} ({type_expr})')
    if not fields:
        raise ValueError(f'No scalar fields detected in {name}')
    rows.append((name, table, fields))

lines = [
    '# Inventaris field sumber migrasi',
    '',
    'Dihasilkan dari `prisma/schema.prisma` oleh `rewrite/migration/inventory_fields.py`; tidak membaca isi backup. Ini **inventaris sumber**, bukan pemetaan target per kolom atau bukti migrasi siap. Seluruh baris perlu dipetakan ke target/arsip, transformasi, validasi dan penerimaan sebelum migrasi final.',
    '',
    '| Model | Tabel sumber | Kolom scalar dan tipe Prisma |',
    '|---|---|---|',
]
for name, table, fields in rows:
    lines.append(f'| `{name}` | `{table}` | ' + ', '.join(f'`{f}`' for f in fields) + ' |')
lines.extend(['', f'Total: {len(rows)} model dan {sum(len(fields) for _, _, fields in rows)} field scalar. Relasi yang berbentuk objek Prisma tidak diulang sebagai kolom; kolom FK scalar tetap dicantumkan. Informasi tipe, enum, nullability dan kolom dalam dump harus divalidasi terhadap database aktual.', ''])
generated = '\n'.join(lines)
if '--check' in sys.argv:
    if not OUTPUT.exists() or OUTPUT.read_text(encoding='utf-8') != generated:
        print('Field inventory is missing or out of date', file=sys.stderr)
        raise SystemExit(1)
    print('Field inventory matches Prisma schema')
else:
    OUTPUT.write_text(generated, encoding='utf-8')
    print(f'Inventoried {len(rows)} models and {sum(len(fields) for _, _, fields in rows)} scalar fields')
