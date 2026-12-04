"""Synthetic Agent signals only, no live requests."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from test_healthworker import ENV, ID, hw, metadata, response


class MeasurementTests(unittest.TestCase):
    def setUp(self):
        self.meta = metadata()
        self.meta['data']['capabilities'] += ['body-measurements', 'body-measurements:create']
        self.input = {'localDate': '2024-04-12', 'weightKg': 81, 'notes': 'synthetic note'}
        self.row = {**dict.fromkeys(hw.MEASUREMENT_FIELDS), **self.input, 'id': ID,
                    'createdAt': '2024-04-12T00:00:00Z', 'updatedAt': '2024-04-12T00:00:00Z', 'version': 1}
        self.calls = []
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.file = Path(self.tmp.name) / 'body.json'
        self.file.touch(mode=0o600)
        self.file.write_text(json.dumps(self.input))
        self.create = ['create-body-measurement', '--input', str(self.file), '--key', ID]

    def transport(self, url, headers, timeout, body=None):
        self.calls.append((url, body, headers))
        if url.endswith('/metadata'):
            return response(self.meta)
        self.assertIn('/api/agent/v1/body-measurements', url)
        if body is not None:
            return response({'data': self.row, 'meta': {'requestId': 'test', 'replayed': False}}, 201)
        return response({'data': [self.row], 'meta': {'requestId': 'test', 'from': '2024-04-01', 'to': '2024-05-01'}})

    def cli(self, args):
        return hw.execute(hw.parser().parse_args(args), ENV, self.transport)

    def test_notes_require_opt_in_and_dates_must_match(self):
        args = ['body-measurements', '--from', '2024-04-01', '--to', '2024-05-01']
        self.assertIsNone(self.cli(args)['data'][0]['notes'])
        self.assertIn('includeNotes=false', self.calls[-1][0])
        self.assertEqual(self.cli(args + ['--include-notes'])['data'][0]['notes'], 'synthetic note')
        self.assertIn('includeNotes=true', self.calls[-1][0])
        with self.assertRaises(hw.ClientError):
            self.cli(args[:-1] + ['2024-04-30'])

    def test_approved_input_posts_notes_and_retries_with_same_key(self):
        preview = self.cli(self.create)
        self.assertNotIn('synthetic note', json.dumps(preview))
        self.assertEqual(len(self.calls), 1)
        args = self.create + ['--confirm', preview['data']['confirmation']]
        for _ in range(2):
            self.assertIsNone(self.cli(args)['data']['notes'])
            _, body, headers = self.calls[-1]
            self.assertEqual(json.loads(body), self.input)
            self.assertEqual(headers['Idempotency-Key'], ID)

    def test_changed_notes_expired_approval_or_read_only_identity_never_posts(self):
        code = self.cli(self.create)['data']['confirmation']
        args = self.create + ['--confirm', code]
        with patch.object(hw.time, 'time', return_value=int(code.split('.')[0]) + 82800):
            with self.assertRaises(hw.ClientError):
                self.cli(args)
        self.file.write_text(json.dumps({**self.input, 'notes': 'different note'}))
        with self.assertRaises(hw.ClientError):
            self.cli(args)
        self.file.write_text(json.dumps(self.input))
        self.meta['data']['capabilities'].remove('body-measurements:create')
        with self.assertRaises(hw.ClientError):
            self.cli(args)
        self.assertTrue(all(body is None for _, body, _ in self.calls))

    def test_unsafe_or_invalid_inputs_do_not_access_api(self):
        for patch_data in [{'weightKg': None}, {'bodyFatPercent': 100}, {'localTime': '24:00'},
                           {'notes': ENV['HEALTHWORKER_ACCESS_CLIENT_SECRET']}, {'version': 1}]:
            self.file.write_text(json.dumps({**self.input, **patch_data}))
            with self.assertRaises(hw.ClientError):
                self.cli(self.create)
        if hw.os.name == 'posix':
            self.file.write_text(json.dumps(self.input))
            self.file.chmod(0o644)
            with self.assertRaises(hw.ClientError):
                self.cli(self.create)
        self.assertFalse(self.calls)
