"""Validate a connected-Gmail manifest, download original CSV bytes, and reuse the CRM importer.

The scheduler supplies Gmail metadata and original attachment download URLs, never extracted CSV text.
Default is preview. --apply records receipts only after the database import succeeds.
"""
import argparse
import hashlib
import importlib.util
import json
import re
import sqlite3
import subprocess
import sys
from contextlib import closing
from datetime import datetime, timezone
from email.utils import parseaddr
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, build_opener

IMPORTER = Path(__file__).with_name('import-muse.py')
ALLOWED_SENDERS = {'patarmour2003@gmail.com'}
MAX_BYTES = 4 * 1024 * 1024


def attachment_url(url):
    parsed = urlsplit(url)
    if (parsed.scheme != 'https' or not (parsed.hostname or '').endswith('.oaiusercontent.com')
            or parsed.username or parsed.password or parsed.port not in (None, 443)):
        raise ValueError('Attachment URL is not an original file URL from the connected Gmail tool')
    return url


class FileRedirects(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return super().redirect_request(req, fp, code, msg, headers, attachment_url(newurl))


def validate_manifest(manifest):
    if parseaddr(manifest.get('from', ''))[1].lower() not in ALLOWED_SENDERS:
        raise ValueError('Sender is not on the Muse ingestion allowlist')
    if not re.fullmatch(r'[a-f0-9]{8,64}', manifest.get('message_id', '')):
        raise ValueError('Expected an immutable Gmail message ID')
    if not re.match(r'^(?:(?:Re|Fwd):\s*)?FALCO-ASSETS\b', manifest.get('subject', ''), re.I):
        raise ValueError('Subject does not identify the FALCO-ASSETS feed')
    if set(manifest.get('labels', [])) & {'SPAM', 'TRASH', 'DRAFT'}:
        raise ValueError('Spam, trash and draft messages cannot be ingested')
    # Current feed is authored in Patrick's connected Gmail account, including SENT.
    # Inbound-only senders need an explicit allowlist/authentication change, not a subject match.
    if 'SENT' not in manifest.get('labels', []):
        raise ValueError('Feed message is not from the verified sent-mail channel')
    attachments = manifest.get('attachments', [])
    if not 1 <= len(attachments) <= 50:
        raise ValueError('Expected 1-50 CSV attachments')
    names = set()
    for item in attachments:
        name = item.get('filename', '')
        if not re.fullmatch(r'falco-assets-\d{4}-\d{2}-\d{2}\.csv', name, re.I) or name in names:
            raise ValueError('Unexpected or duplicate attachment filename')
        names.add(name)
        if not isinstance(item.get('size_bytes'), int) or not 0 < item['size_bytes'] <= MAX_BYTES:
            raise ValueError('Attachment size is missing or exceeds the intake limit')
        if item.get('download_url'):
            attachment_url(item['download_url'])
    return attachments


def atomic_json(path, value):
    temporary = path.with_suffix('.tmp')
    temporary.write_text(json.dumps(value, indent=2), encoding='utf-8')
    temporary.replace(path)


def ingest(manifest, state_dir, workdir, apply=False, download=None, run=subprocess.run):
    attachments = validate_manifest(manifest)
    state_dir.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(state_dir / 'email_receipts.sqlite3', timeout=30)) as journal, journal:
        journal.execute('CREATE TABLE IF NOT EXISTS receipts(message_id TEXT, filename TEXT, sha256 TEXT, imported_at TEXT, PRIMARY KEY(message_id,filename))')
        known = dict(journal.execute('SELECT filename,sha256 FROM receipts WHERE message_id=?', (manifest['message_id'],)))
    if all(a['filename'] in known for a in attachments):
        return {'status': 'already_processed', 'message_id': manifest['message_id'], 'files': len(attachments)}
    folder = state_dir / 'inbox' / manifest['message_id']
    folder.mkdir(parents=True, exist_ok=True)
    paths = []
    hashes = {}
    for item in attachments:
        path = folder / item['filename']
        if path.exists():
            data = path.read_bytes()
        elif item.get('download_url'):
            if download:
                data = download(item['download_url'])
            else:
                with build_opener(FileRedirects()).open(attachment_url(item['download_url']), timeout=45) as response:
                    data = response.read(MAX_BYTES + 1)
            if len(data) != item['size_bytes']:
                raise ValueError('Downloaded attachment size does not match Gmail metadata')
            temporary = path.with_suffix('.part')
            temporary.write_bytes(data)
            temporary.replace(path)
        else:
            raise ValueError('Original attachment is not cached; read it with the Gmail attachment tool')
        if len(data) != item['size_bytes'] or len(data) > MAX_BYTES:
            raise ValueError('Cached attachment size does not match Gmail metadata')
        hashes[item['filename']] = hashlib.sha256(data).hexdigest()
        if item['filename'] in known and hashes[item['filename']] != known[item['filename']]:
            raise ValueError('Previously imported attachment bytes changed')
        paths.append(path)
    # Validate all original files before any database call. No attachment code is executed.
    spec = importlib.util.spec_from_file_location('muse_import', IMPORTER)
    importer = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(importer)
    importer.prepare_files(paths)
    receipt_path = folder / ('import-receipt.json' if apply else 'preview-receipt.json')
    command = [sys.executable, str(IMPORTER), *map(str, paths), '--workdir', str(workdir), '--output', str(receipt_path)]
    if apply:
        command.append('--apply')
    result = run(command, capture_output=True, text=True, encoding='utf-8')
    if result.returncode:
        raise RuntimeError('CRM import failed; message remains retryable. Earlier committed files are hash-deduplicated on retry.')
    receipt = json.loads(receipt_path.read_text(encoding='utf-8'))
    if len(receipt.get('reports', [])) != len(paths) or any(r.get('committed') != apply for r in receipt['reports']):
        raise RuntimeError('Incomplete CRM receipt; message remains retryable')
    if apply:
        stamp = datetime.now(timezone.utc).isoformat()
        with closing(sqlite3.connect(state_dir / 'email_receipts.sqlite3', timeout=30)) as journal, journal:
            journal.executemany('INSERT OR IGNORE INTO receipts VALUES(?,?,?,?)',
                                [(manifest['message_id'], name, digest, stamp) for name, digest in hashes.items()])
        # Provenance without expiring signed URLs or email body instructions.
        atomic_json(folder / 'email-origin.json', {k: manifest[k] for k in ('message_id', 'from', 'subject', 'labels')} | {'sha256': hashes})
    summary = {'status': 'imported' if apply else 'preview', 'message_id': manifest['message_id'],
               **{key: sum(r.get(key, 0) for r in receipt['reports']) for key in
                  ('files_imported', 'files_skipped', 'assets_created', 'contacts_created', 'observations', 'contact_observations_held')}}
    atomic_json(state_dir / 'last-run.json', summary)
    return summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--manifest', required=True, type=Path)
    parser.add_argument('--state-dir', required=True, type=Path)
    parser.add_argument('--workdir', required=True, type=Path)
    parser.add_argument('--apply', action='store_true')
    args = parser.parse_args()
    manifest = json.loads(args.manifest.read_text(encoding='utf-8-sig'))
    print(json.dumps(ingest(manifest, args.state_dir, args.workdir, args.apply), indent=2))


if __name__ == '__main__':
    main()
