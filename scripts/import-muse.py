"""Import Agent Muse snapshots. Preview is the default; --apply commits each file atomically.

Example: python scripts/import-muse.py C:/imports --workdir C:/code/falco-site
Requires the linked Supabase CLI. No email, SMS, enrichment or workflow actions.
"""
import argparse
import csv
import hashlib
import io
import json
import re
import subprocess
import tempfile
from datetime import date
from decimal import Decimal, InvalidOperation
from pathlib import Path
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit
from uuid import uuid4

HEADERS = 'date_seen first_seen_date asset_class year make_model identifier location_city location_state price previous_price days_on_market days_basis source_site post_url seller_name seller_type seller_company seller_phone seller_email contact_source registry_owner_name registry_owner_address signals score out_of_region draft_message notes'.split()


def canonical_url(value):
    url = urlsplit(value.strip())
    if url.scheme not in ('http', 'https') or not url.hostname or url.username or url.password:
        raise ValueError('post_url must be an absolute HTTP(S) URL without credentials')
    host = url.hostname.lower().removeprefix('www.')
    query = sorted((k, v) for k, v in parse_qsl(url.query, keep_blank_values=True)
                   if not k.lower().startswith('utm_') and k.lower() not in ('fbclid', 'gclid'))
    return urlunsplit(('https', host + (f':{url.port}' if url.port else ''), url.path.rstrip('/') or '/', urlencode(query), ''))


def normalize_phone(value):
    digits = re.sub(r'\D', '', value)
    if len(digits) == 11 and digits.startswith('1'):
        digits = digits[1:]
    return '+1' + digits if len(digits) == 10 else ''


def prepare_row(raw, number):
    observed = date.fromisoformat(raw['date_seen'].strip()).isoformat()
    url = canonical_url(raw['post_url'])
    issues = ['Source listing and seller authority need verification; no outreach authorized by import.']
    email = raw['seller_email'].strip().lower()
    if email and not re.fullmatch(r'[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+', email):
        issues.append('Invalid source email; retained only in original observation.')
        email = ''
    phone = normalize_phone(raw['seller_phone'])
    if raw['seller_phone'] and not phone:
        issues.append('Phone is not a single US number; retained only in original observation.')
    if raw['days_basis'] != 'site_listed_date':
        issues.append('Days on market is based on discovery, not a verified listing date.')
    if raw['notes']:
        issues.append(raw['notes'])
    price = None
    for field in ('price', 'previous_price'):
        value = raw[field].strip().replace(',', '').replace('$', '')
        if value:
            try:
                amount = Decimal(value)
                if not amount.is_finite() or amount < 0:
                    raise InvalidOperation()
                if field == 'price':
                    price = format(amount, ',.2f')
            except InvalidOperation:
                raise ValueError(f'invalid {field}: {raw[field]!r}') from None
    aliases = ['url:' + url]
    identifier = raw['identifier'].strip().upper()
    # Model numbers, boat names, partial registrations and prose are not identities.
    if raw['asset_class'] in ('aircraft_fixed', 'helicopter') and re.fullmatch(r'N[1-9][0-9]{0,4}[A-HJ-NP-Z]{0,2}', identifier) and len(identifier) <= 6:
        aliases.append('aircraft:' + identifier)
    if re.fullmatch(r'[A-HJ-NP-Z]{3}[A-Z0-9]{5}[A-L][0-9]{3}', identifier):
        aliases.append('hin:' + identifier)
    title = ' '.join(x.strip() for x in (raw['year'], raw['make_model']) if x.strip()) or raw['asset_class']
    location = ', '.join(x for x in (raw['location_city'], raw['location_state']) if x)
    category = 'aircraft' if raw['asset_class'] in ('aircraft_fixed', 'helicopter') else raw['asset_class']
    seller = ' / '.join(x for x in (raw['seller_name'], raw['seller_company'], raw['seller_type'], email, phone) if x)
    auction_source = any(x in (url + ' ' + raw['seller_company']).lower()
                         for x in ('ironplanet', 'ritchiebros', 'rbauction.com', 'ritchie bros'))
    if auction_source:
        issues.append('Already an auction-channel source; held from opportunity creation.')
    return {'number': number, 'observed_on': observed, 'row': raw, 'url': url, 'aliases': aliases,
            'title': title + (' — ' + location if location else ''), 'email': email or None,
            'phone': phone or None, 'org': raw['seller_company'].strip() or None,
            'person': raw['seller_name'].strip() or None, 'issues': issues, 'hold': auction_source,
            'projection': {'lane': 'owner_asset', 'categories': [category], 'grade': None,
                           'routable': False, 'prospect': False, 'qualification': 'research',
                           'not_routable_reason': 'Verify current listing, representative and auction authority.',
                           'primary_contact': seller or 'No source contact; research required.',
                           'signals': [f'Muse listing observed {observed}',
                                       f'Asking price ${price}; not a valuation.' if price else 'No asking price supplied.',
                                       raw['signals'],
                                       'Listing representative (unverified): ' + (raw['seller_name'] or raw['seller_company'] or 'Unknown'),
                                       'Source email: ' + (email or 'Not supplied'),
                                       'Source phone: ' + (phone or 'Not supplied'),
                                       'Source notes: ' + raw['notes']], 'caveats': issues,
                           'next_action': 'Verify availability and seller authority before outreach.'}}


def prepare_files(paths):
    files = []
    for path in paths:
        data = path.read_bytes()
        original = data.decode('utf-8-sig')
        reader = csv.DictReader(io.StringIO(original, newline=''), strict=True)
        if reader.fieldnames != HEADERS:
            raise ValueError(f'{path.name}: headers differ from the Muse 27-column schema')
        rows = []
        for number, row in enumerate(reader, 1):
            if None in row or any(v is None for v in row.values()):
                raise ValueError(f'{path.name} row {number}: wrong number of fields')
            try:
                rows.append(prepare_row(row, number))
            except ValueError as exc:
                raise ValueError(f'{path.name} row {number}: {exc}') from exc
        if not rows:
            raise ValueError(f'{path.name}: empty CSV')
        files.append({'hash': hashlib.sha256(data).hexdigest(), 'filename': path.name,
                      'original_csv': data.decode('utf-8'), 'rows': rows})
    # Initial CRM projection comes from the newest observation, regardless of file order.
    return sorted(files, key=lambda f: max(r['observed_on'] for r in f['rows']), reverse=True)


def query_sql(files, apply):
    payload = json.dumps(files, ensure_ascii=False, allow_nan=False)
    delimiter = '$muse_' + uuid4().hex + '$'
    return f'SELECT public.import_muse_batch({delimiter}{payload}{delimiter}::jsonb, {str(apply).lower()}) AS report;'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('files', nargs='+', type=Path)
    parser.add_argument('--workdir', type=Path, required=True, help='Existing linked Supabase project')
    parser.add_argument('--apply', action='store_true', help='Commit each file atomically (default: rollback preview)')
    parser.add_argument('--output', type=Path, help='Write query receipt, including per-file counts')
    args = parser.parse_args()
    paths = []
    for path in args.files:
        paths.extend(sorted(path.glob('falco-assets-*.csv')) if path.is_dir() else [path])
    if not paths:
        parser.error('No CSV files found')
    files = prepare_files(paths)
    receipt = {'mode': 'apply' if args.apply else 'independent_file_previews', 'reports': []}
    with tempfile.TemporaryDirectory(prefix='falco-muse-') as temp:
        sql_path = Path(temp) / 'import.sql'
        for file in files:
            # The management API rejects the combined historical export (>5 MB).
            # Parse every file first; commit newest-first in independently replayable transactions.
            sql_path.write_text(query_sql([file], args.apply), encoding='utf-8')
            result = subprocess.run(['supabase', 'db', 'query', '--linked', '--workdir', str(args.workdir),
                                     '--file', str(sql_path)], capture_output=True, text=True, encoding='utf-8')
            if result.returncode:
                # CLI errors can echo SQL containing contacts; never dump the payload.
                receipt['failed_file'] = file['filename']
                if args.output:
                    args.output.write_text(json.dumps(receipt, indent=2), encoding='utf-8')
                raise SystemExit(f"Query failed for {file['filename']}. Earlier successful files are in the receipt; rerunning is safe.")
            report = json.loads(result.stdout)['rows'][0]['report']
            receipt['reports'].append(report)
            if args.output:
                args.output.write_text(json.dumps(receipt, indent=2), encoding='utf-8')
            print(json.dumps(report, indent=2), flush=True)


if __name__ == '__main__':
    main()
