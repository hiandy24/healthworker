"""Synthetic-only tests for the deterministic Gemini skill package builder."""

from __future__ import annotations

import hashlib
import importlib.util
import tempfile
from pathlib import Path
import unittest
import zipfile

SCRIPT = Path(__file__).resolve().parents[2] / 'scripts' / 'package_skill.py'
spec = importlib.util.spec_from_file_location('package_skill', SCRIPT)
package = importlib.util.module_from_spec(spec)
spec.loader.exec_module(package)

EXPECTED = [
    'SKILL.md',
    'references/scientific-training.md',
    'references/scientific-evidence.md',
]


class PackageSkillTest(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.output = Path(self.directory.name) / 'dist' / 'skills.zip'

    def build(self, **kwargs):
        return package.build_package(output=self.output, **kwargs)

    def test_packages_exact_entries(self):
        result = self.build()
        self.assertEqual(result['entries'], EXPECTED)
        with zipfile.ZipFile(self.output) as archive:
            self.assertEqual(archive.namelist(), EXPECTED)
            original = package.SKILL_SOURCE / 'SKILL.md'
            self.assertEqual(archive.read('SKILL.md'), original.read_bytes())
            for name in package.REFERENCE_FILES:
                self.assertEqual(
                    archive.read(f'references/{name}'),
                    (package.SHARED_REFERENCES / name).read_bytes(),
                )

    def test_result_matches_written_file(self):
        result = self.build()
        data = self.output.read_bytes()
        self.assertEqual(result['bytes'], len(data))
        self.assertEqual(result['sha256'], hashlib.sha256(data).hexdigest())

    def test_contains_no_scripts_or_private_files(self):
        self.build()
        with zipfile.ZipFile(self.output) as archive:
            for name in archive.namelist():
                self.assertNotIn('scripts/', name)
                self.assertNotIn('client.local.json', name)
            for name in archive.namelist():
                text = archive.read(name).decode('utf-8')
                for marker in package.FORBIDDEN:
                    self.assertNotIn(marker.lower(), text.lower())

    def test_repeated_builds_are_byte_identical(self):
        first = self.build()
        first_bytes = self.output.read_bytes()
        second = self.build()
        self.assertEqual(first['sha256'], second['sha256'])
        self.assertEqual(first_bytes, self.output.read_bytes())

    def test_rejects_credentials_in_source(self):
        source = Path(self.directory.name) / 'source'
        source.mkdir()
        (source / 'SKILL.md').write_text(
            '---\nname: healthworker\ndescription: synthetic\n---\n\nRead client.local.json.\n',
            encoding='utf-8',
        )
        with self.assertRaises(package.PackageError):
            self.build(source=source)
        self.assertFalse(self.output.exists())

    def test_rejects_wrong_skill_name(self):
        source = Path(self.directory.name) / 'source'
        source.mkdir()
        (source / 'SKILL.md').write_text(
            '---\nname: something-else\ndescription: synthetic\n---\n',
            encoding='utf-8',
        )
        with self.assertRaises(package.PackageError):
            self.build(source=source)

    def test_rejects_missing_frontmatter(self):
        source = Path(self.directory.name) / 'source'
        source.mkdir()
        (source / 'SKILL.md').write_text('# HealthWorker\n', encoding='utf-8')
        with self.assertRaises(package.PackageError):
            self.build(source=source)

    def test_rejects_missing_reference(self):
        references = Path(self.directory.name) / 'references'
        references.mkdir()
        (references / package.REFERENCE_FILES[0]).write_text('# synthetic\n', encoding='utf-8')
        with self.assertRaises(package.PackageError):
            self.build(references=references)


if __name__ == '__main__':
    unittest.main()
