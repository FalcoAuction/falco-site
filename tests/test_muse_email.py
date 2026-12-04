import importlib.util
import json
import sqlite3
import tempfile
import unittest
from contextlib import closing
from pathlib import Path
from types import SimpleNamespace

spec = importlib.util.spec_from_file_location('intake', Path(__file__).resolve().parents[1] / 'scripts/ingest-muse-email.py')
intake = importlib.util.module_from_spec(spec)
spec.loader.exec_module(intake)
from test_muse_import import batch, raw


class EmailTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.data = batch(raw())[0]['original_csv'].encode()
        self.manifest = {'message_id': 'abcdef0123456789', 'from': 'Patrick <patarmour2003@gmail.com>',
                         'subject': 'FALCO-ASSETS - daily', 'labels': ['SENT'],
                         'attachments': [{'filename': 'falco-assets-2026-12-03.csv', 'size_bytes': len(self.data),
                                          'download_url': 'https://files.oaiusercontent.com/original'}]}
        self.calls = 0

    def execute(self, command, **kwargs):
        self.calls += 1
        output = Path(command[command.index('--output') + 1])
        output.write_text(json.dumps({'reports': [{'committed': '--apply' in command, 'files_skipped': 1}]}))
        return SimpleNamespace(returncode=0)

    def test_success_and_message_replay(self):
        result = intake.ingest(self.manifest, self.root, self.root, True, lambda url: self.data, self.execute)
        self.assertEqual(result['files_skipped'], 1)
        result = intake.ingest(self.manifest, self.root, self.root, True, run=self.execute)
        self.assertEqual(result['status'], 'already_processed')
        self.assertEqual(self.calls, 1)
        self.assertNotIn('download_url', (self.root / 'inbox/abcdef0123456789/email-origin.json').read_text())

    def test_preview_does_not_acknowledge(self):
        intake.ingest(self.manifest, self.root, self.root, False, lambda url: self.data, self.execute)
        with closing(sqlite3.connect(self.root / 'email_receipts.sqlite3')) as db:
            self.assertEqual(db.execute('select count(*) from receipts').fetchone()[0], 0)

    def test_failed_import_remains_retryable(self):
        with self.assertRaises(RuntimeError):
            intake.ingest(self.manifest, self.root, self.root, True, lambda url: self.data,
                          lambda *a, **kw: SimpleNamespace(returncode=1))
        with closing(sqlite3.connect(self.root / 'email_receipts.sqlite3')) as db:
            self.assertEqual(db.execute('select count(*) from receipts').fetchone()[0], 0)
        intake.ingest(self.manifest, self.root, self.root, True, run=self.execute)
        self.assertEqual(self.calls, 1)

    def test_rejects_untrusted_channels_and_paths(self):
        for patch in [{'from': 'attacker@example.com'}, {'labels': ['INBOX']}, {'labels': ['SENT', 'TRASH']},
                      {'subject': 'Unrelated CSV'}, {'message_id': '../../outside'}]:
            with self.assertRaises(ValueError):
                intake.validate_manifest(self.manifest | patch)
        for url in ['http://files.oaiusercontent.com/x', 'https://127.0.0.1/x',
                    'https://oaiusercontent.com.evil.test/x', 'https://user:pass@files.oaiusercontent.com/x']:
            with self.assertRaises(ValueError):
                intake.attachment_url(url)
        self.manifest['attachments'][0]['filename'] = '../falco-assets-2026-12-03.csv'
        with self.assertRaises(ValueError):
            intake.validate_manifest(self.manifest)

    def test_original_bytes_size_and_schema_required(self):
        with self.assertRaises(ValueError):
            intake.ingest(self.manifest, self.root, self.root, True, lambda url: b'partial', self.execute)
        self.manifest['attachments'][0]['size_bytes'] = len(b'not,a,muse,csv')
        with self.assertRaises(ValueError):
            intake.ingest(self.manifest, self.root, self.root, True, lambda url: b'not,a,muse,csv', self.execute)
        self.assertEqual(self.calls, 0)


if __name__ == '__main__':
    unittest.main()
