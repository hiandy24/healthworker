#!/usr/bin/env python3
"""Build the distributable Gemini Skill package deterministically.

The package is intentionally small: one SKILL.md plus the two shared evidence
references. It must never contain scripts, credentials or private local files.
Run `python3 scripts/package_skill.py` from the repository root.
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import os
from pathlib import Path
import sys
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
SKILL_SOURCE = ROOT / 'skills' / 'healthworker-gemini'
SHARED_REFERENCES = ROOT / 'skills' / 'healthworker' / 'references'
DEFAULT_OUTPUT = ROOT / 'skills' / 'healthworker-gemini-skill.zip'
REFERENCE_FILES = ('scientific-training.md', 'scientific-evidence.md')
# Fixed timestamp and permissions keep repeated builds byte-identical.
EPOCH = (2026, 1, 1, 0, 0, 0)
FORBIDDEN = (
    'client.local.json',
    'clientSecret',
    'HEALTHWORKER_ACCESS_CLIENT_SECRET',
    'scripts/healthworker.py',
    'BEGIN PRIVATE KEY',
)


class PackageError(Exception):
    """Raised when the source cannot produce a safe, complete package."""


def _read_package_file(path: Path, forbidden: tuple[str, ...]) -> bytes:
    try:
        text = path.read_text(encoding='utf-8')
    except OSError as error:
        raise PackageError(f'cannot read {path.name}: {error.strerror}') from error
    except UnicodeDecodeError as error:
        raise PackageError(f'{path.name} is not valid UTF-8') from error
    lowered = text.lower()
    for marker in forbidden:
        if marker.lower() in lowered:
            raise PackageError(f'{path.name} contains forbidden content: {marker}')
    return text.encode('utf-8')


def _check_frontmatter(skill_text: str) -> None:
    lines = skill_text.splitlines()
    if len(lines) < 3 or lines[0].strip() != '---':
        raise PackageError('SKILL.md must start with YAML frontmatter')
    end = next((index for index in range(1, len(lines)) if lines[index].strip() == '---'), None)
    if end is None:
        raise PackageError('SKILL.md frontmatter is not closed')
    names = [line for line in lines[1:end] if line.startswith('name:')]
    if names != ['name: healthworker']:
        raise PackageError('SKILL.md frontmatter must declare exactly name: healthworker')


def _entry(name: str, timestamp: tuple[int, int, int, int, int, int]) -> zipfile.ZipInfo:
    info = zipfile.ZipInfo(name, date_time=timestamp)
    info.compress_type = zipfile.ZIP_DEFLATED
    info.create_system = 3
    info.external_attr = 0o644 << 16
    return info


def build_package(
    *,
    source: Path = SKILL_SOURCE,
    references: Path = SHARED_REFERENCES,
    output: Path = DEFAULT_OUTPUT,
    timestamp: tuple[int, int, int, int, int, int] = EPOCH,
) -> dict[str, object]:
    """Write the package and return its path, size, digest and entries."""
    source, references, output = Path(source), Path(references), Path(output)
    skill_path = source / 'SKILL.md'
    if not skill_path.is_file():
        raise PackageError(f'missing source file: {skill_path}')
    contents = [('SKILL.md', _read_package_file(skill_path, FORBIDDEN))]
    _check_frontmatter(contents[0][1].decode('utf-8'))
    for name in REFERENCE_FILES:
        path = references / name
        if not path.is_file():
            raise PackageError(f'missing shared reference: {path}')
        contents.append((f'references/{name}', _read_package_file(path, FORBIDDEN)))

    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        for name, payload in contents:
            archive.writestr(_entry(name, timestamp), payload)
    data = buffer.getvalue()

    output.parent.mkdir(parents=True, exist_ok=True)
    handle, temporary = tempfile.mkstemp(dir=output.parent, prefix='.package-', suffix='.zip')
    try:
        with os.fdopen(handle, 'wb') as file:
            file.write(data)
        os.replace(temporary, output)
    except BaseException:
        Path(temporary).unlink(missing_ok=True)
        raise

    return {
        'path': str(output),
        'bytes': len(data),
        'sha256': hashlib.sha256(data).hexdigest(),
        'entries': [name for name, _ in contents],
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--output', type=Path, default=DEFAULT_OUTPUT)
    parser.add_argument('--source', type=Path, default=SKILL_SOURCE)
    parser.add_argument('--references', type=Path, default=SHARED_REFERENCES)
    args = parser.parse_args(argv)
    try:
        result = build_package(source=args.source, references=args.references, output=args.output)
    except PackageError as error:
        print(f'package: {error}', file=sys.stderr)
        return 1
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
