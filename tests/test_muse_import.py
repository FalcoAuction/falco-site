"""Parser + real PostgreSQL transaction/concurrency tests, on a disposable local cluster.

python -m unittest discover -s tests -p test_muse_import.py -v
MUSE_TEST_PG_BIN may override the installed local PostgreSQL binaries.
"""
import csv
import hashlib
import importlib.util
import io
import json
import os
import subprocess
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('muse', ROOT / 'scripts/import-muse.py')
muse = importlib.util.module_from_spec(spec)
spec.loader.exec_module(muse)


def raw(**changes):
    row = dict.fromkeys(muse.HEADERS, '')
    row.update(date_seen='2026-12-03', first_seen_date='2026-11-17', asset_class='equipment',
               make_model='Excavator', post_url='https://example.com/one', seller_company='Dealer LLC',
               seller_name='Pat', seller_phone='(865) 555-0101', seller_email='pat@example.com',
               price='145000', notes='Source note', days_basis='first_seen')
    row.update(changes)
    return row


def batch(*rows):
    output = io.StringIO(newline='')
    writer = csv.DictWriter(output, fieldnames=muse.HEADERS)
    writer.writeheader()
    writer.writerows(rows)
    original = output.getvalue()
    return [{'hash': hashlib.sha256(original.encode()).hexdigest(), 'filename': 'test.csv',
             'original_csv': original, 'rows': [muse.prepare_row(r, i + 1) for i, r in enumerate(rows)]}]


class ParserTests(unittest.TestCase):
    def test_csv_quoted_multiline_and_bom(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / 'source.csv'
            data = batch(raw(notes='Quoted "note", with\nnewline'))[0]['original_csv']
            path.write_bytes(b'\xef\xbb\xbf' + data.encode())
            prepared = muse.prepare_files([path])[0]
            self.assertEqual(prepared['hash'], hashlib.sha256(path.read_bytes()).hexdigest())
            self.assertEqual(prepared['rows'][0]['row']['notes'], 'Quoted "note", with\nnewline')

    def test_malformed_csv_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / 'bad.csv'
            for data in [','.join(muse.HEADERS) + '\nonly,three,fields', 'wrong,header\nx,y',
                         ','.join(muse.HEADERS) + '\n"unterminated']:
                path.write_text(data)
                with self.assertRaises((ValueError, csv.Error)):
                    muse.prepare_files([path])

    def test_invalid_values(self):
        for change in [dict(price='NaN'), dict(price='-1'), dict(date_seen='yesterday'),
                       dict(post_url='javascript:bad')]:
            with self.assertRaises(ValueError):
                batch(raw(**change))

    def test_url_and_identity(self):
        self.assertEqual(muse.canonical_url('http://www.example.com/a/?id=2&utm_source=x#top'),
                         'https://example.com/a?id=2')
        for identifier in ['22RZX', 'N24 (partial)', 'Pocket Change']:
            self.assertEqual(len(batch(raw(identifier=identifier))[0]['rows'][0]['aliases']), 1)
        self.assertEqual(batch(raw(asset_class='aircraft_fixed', identifier='N651BZ'))[0]['rows'][0]['aliases'][1], 'aircraft:N651BZ')


class DatabaseTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pg = Path(os.environ.get('MUSE_TEST_PG_BIN', 'C:/code/_share/falco-system-audit-runtime/pg17/pgsql/bin'))
        cls.root = Path(tempfile.mkdtemp(prefix='muse-import-test-'))
        cls.data = cls.root / 'data'
        cls.port = '55443'
        cls.run_pg('initdb', '-D', str(cls.data), '-U', 'postgres', '-A', 'trust', '--no-locale', '-E', 'UTF8', '--no-sync')
        cls.run_pg('pg_ctl', '-D', str(cls.data), '-l', str(cls.root / 'server.log'),
                   '-o', f'-h 127.0.0.1 -p {cls.port}', '-w', 'start')
        cls.addClassCleanup(cls.stop)
        cls.query("""
          CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
          CREATE TABLE outreach_contacts(id uuid primary key default gen_random_uuid(), kind text not null,
            org_name text,person_name text,email text unique,phone text,source text,source_ref text,
            meta jsonb default '{}',created_at timestamptz default now(),updated_at timestamptz default now(),unique(source,source_ref));
          CREATE TABLE homeowner_requests_staging(id uuid primary key default gen_random_uuid(), bot_source text not null,
            pipeline_lead_key text,property_address text,distress_type text,source_url text,raw_payload jsonb,
            admin_notes text,staging_status text default 'pending',rejection_reason text,phone_metadata jsonb,
            phone text,email text);
        """)
        for filename in ['20261128000100_staging_suppression.sql', '20261128000300_pretrace_invalidation.sql',
                         '20261203000100_muse_csv_import.sql', '20261203000200_muse_unnamed_contact_guard.sql',
                         '20261203000300_asset_cloud_worker.sql', '20261203000400_owner_collector_jobs.sql',
                         '20261204000100_direct_owner_closure_job.sql',
                         '20261204000200_liquidation_discovery_job.sql']:
            cls.query((ROOT / 'supabase/migrations' / filename).read_text())

    @classmethod
    def run_pg(cls, name, *args):
        # PostgreSQL children inherit Windows pipe handles; use files so pg_ctl can return.
        with tempfile.TemporaryFile(mode='w+b') as stdout, tempfile.TemporaryFile(mode='w+b') as stderr:
            result = subprocess.run([str(cls.pg / (name + '.exe')), *args], stdout=stdout, stderr=stderr,
                                    creationflags=subprocess.CREATE_NO_WINDOW)
            stdout.seek(0)
            stderr.seek(0)
            output, error = stdout.read().decode('utf-8'), stderr.read().decode('utf-8')
        if result.returncode:
            raise RuntimeError(error)
        return output.strip()

    @classmethod
    def query(cls, sql):
        with tempfile.NamedTemporaryFile(mode='w', suffix='.sql', encoding='utf-8', delete=False, dir=cls.root) as f:
            f.write(sql)
        return cls.run_pg('psql', '-X', '-qAt', '-h', '127.0.0.1', '-p', cls.port, '-U', 'postgres',
                          '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-f', f.name)

    @classmethod
    def stop(cls):
        cls.run_pg('pg_ctl', '-D', str(cls.data), '-m', 'fast', '-w', 'stop')
        print(f'Local test artifacts retained: {cls.root}')

    def setUp(self):
        self.query('TRUNCATE muse_observations,muse_asset_aliases,muse_assets,muse_import_files,homeowner_requests_staging,outreach_contacts,staging_source_suppressions;')

    def import_batch(self, files, apply=True):
        return json.loads(self.query(muse.query_sql(files, apply)))

    def count(self, table):
        return int(self.query('select count(*) from ' + table))

    def test_preview_and_replay(self):
        files = batch(raw(), raw(post_url='https://example.com/two'))
        preview = self.import_batch(files, False)
        self.assertEqual((preview['contacts_created'], preview['assets_created']), (1, 2))
        self.assertEqual(self.count('outreach_contacts'), 0)
        self.assertEqual(self.count('homeowner_requests_staging'), 0)
        self.assertEqual(self.count('muse_import_files'), 0)
        self.assertEqual(self.import_batch(files)['observations'], 2)
        files[0]['filename'] = 'renamed.csv'
        self.assertEqual(self.import_batch(files)['files_skipped'], 1)
        self.assertEqual(self.count('outreach_contacts'), 1)

    def test_existing_contact_notes_and_lead_state_preserved(self):
        self.query("insert into outreach_contacts(kind,person_name,email,meta) values('broker','Patrick','PAT@example.com','{\"notes\":\"DO NOT TOUCH\",\"manual\":true}')")
        contact = self.query('select row_to_json(c) from outreach_contacts c')
        self.import_batch(batch(raw()))
        self.query("update homeowner_requests_staging set admin_notes='Operator notes',staging_status='rejected',raw_payload=raw_payload || '{\"manual\":{\"keep\":true}}'")
        before = json.loads(self.query("select jsonb_build_object('notes',admin_notes,'status',staging_status,'pp',raw_payload->'personal_property','manual',raw_payload->'manual') from homeowner_requests_staging"))
        self.import_batch(batch(raw(date_seen='2026-12-04', notes='New CSV note', seller_email='PAT@example.com', price='120000')))
        after = json.loads(self.query("select jsonb_build_object('notes',admin_notes,'status',staging_status,'pp',raw_payload->'personal_property','manual',raw_payload->'manual') from homeowner_requests_staging"))
        self.assertEqual(before, after)
        self.assertEqual(contact, self.query('select row_to_json(c) from outreach_contacts c'))
        self.assertEqual(self.query("select raw_payload->'muse'->'latest'->>'price' from homeowner_requests_staging"), '120000')
        self.import_batch(batch(raw(date_seen='2026-11-01', price='999999')))
        self.assertEqual(self.query("select raw_payload->'muse'->>'observed_on' from homeowner_requests_staging"), '2026-12-04')

    def test_ambiguous_shared_phone_is_held(self):
        self.query("insert into outreach_contacts(kind,person_name,phone) values('broker','Alice','8655550101'),('broker','Bob','8655550101')")
        result = self.import_batch(batch(raw()))
        self.assertEqual(result['contacts_created'], 0)
        self.assertEqual(result['contact_observations_held'], 1)
        self.assertEqual(self.count('outreach_contacts'), 2)

    def test_name_conflict_not_merged(self):
        self.import_batch(batch(raw()))
        result = self.import_batch(batch(raw(seller_name='Someone else', seller_email='else@example.com', post_url='https://example.com/two')))
        self.assertEqual(result['contact_observations_held'], 1)
        self.assertEqual(self.count('outreach_contacts'), 1)

    def test_changed_email_same_person_reuses_contact(self):
        self.import_batch(batch(raw()))
        result = self.import_batch(batch(raw(seller_email='new@example.com')))
        self.assertEqual(result['contacts_created'], 0)
        self.assertEqual(self.query('select email from outreach_contacts'), 'pat@example.com')

    def test_email_only_company_contact_is_held_beside_named_person(self):
        self.query("insert into outreach_contacts(kind,org_name,person_name,phone,meta) values('broker','Dealer LLC','Pat','8655550101','{\"notes\":\"Keep these\"}')")
        before = self.query('select row_to_json(c) from outreach_contacts c')
        result = self.import_batch(batch(raw(seller_name='', seller_phone='')))
        self.assertEqual(result['contacts_created'], 0)
        self.assertEqual(result['contact_observations_held'], 1)
        self.assertEqual(before, self.query('select row_to_json(c) from outreach_contacts c'))

    def test_email_only_company_contact_with_multiple_people_is_held(self):
        self.query("insert into outreach_contacts(kind,org_name,person_name) values('broker','Dealer LLC','Pat'),('broker','Dealer LLC','Alex')")
        result = self.import_batch(batch(raw(seller_name='', seller_phone='')))
        self.assertEqual(result['contacts_created'], 0)
        self.assertEqual(result['contact_observations_held'], 1)

    def test_named_person_does_not_duplicate_generic_company_contact(self):
        self.query("insert into outreach_contacts(kind,org_name,email) values('broker','Dealer LLC','office@example.com')")
        result = self.import_batch(batch(raw(seller_phone='')))
        self.assertEqual(result['contacts_created'], 0)
        self.assertEqual(result['contact_observations_held'], 1)

    def test_two_files_concurrent(self):
        files = [batch(raw()), batch(raw(post_url='https://example.com/two'))]
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(self.import_batch, files))
        self.assertEqual(sum(r['contacts_created'] for r in results), 1)
        self.assertEqual(self.count('outreach_contacts'), 1)
        with ThreadPoolExecutor(max_workers=2) as pool:
            results = list(pool.map(self.import_batch, [files[0], files[0]]))
        self.assertEqual(sum(r['files_skipped'] for r in results), 2)

    def test_bad_second_row_rolls_back_everything(self):
        files = batch(raw(), raw(post_url='https://example.com/two'))
        files[0]['rows'][1]['observed_on'] = 'invalid'
        with self.assertRaises(RuntimeError):
            self.import_batch(files)
        for table in ['muse_import_files', 'outreach_contacts', 'homeowner_requests_staging', 'muse_observations']:
            self.assertEqual(self.count(table), 0)

    def test_strong_alias_and_source_hold(self):
        self.import_batch(batch(raw(asset_class='aircraft_fixed', identifier='N651BZ')))
        result = self.import_batch(batch(raw(asset_class='aircraft_fixed', identifier='N651BZ', post_url='https://else.example/plane')))
        self.assertEqual(result['assets_created'], 0)
        self.assertEqual(self.count('muse_asset_aliases'), 3)
        result = self.import_batch(batch(raw(post_url='https://www.ironplanet.com/auction')))
        self.assertEqual(result['assets_created'], 0)
        self.assertEqual(result['asset_observations_held'], 1)

    def test_non_muse_existing_lead_is_not_duplicated(self):
        self.query("insert into homeowner_requests_staging(bot_source,source_url,admin_notes) values('other','https://example.com/one','Preserve')")
        result = self.import_batch(batch(raw()))
        self.assertEqual(result['assets_created'], 0)
        self.assertEqual(self.count('homeowner_requests_staging'), 1)
        self.assertEqual(self.query('select admin_notes from homeowner_requests_staging'), 'Preserve')

    def test_permissions(self):
        for role in ['anon', 'authenticated']:
            for sql in ['select * from muse_observations', muse.query_sql(batch(raw()), True)]:
                with self.assertRaises(RuntimeError):
                    self.query(f'set role {role};' + sql)
        self.assertEqual(json.loads(self.query('set role service_role;' + muse.query_sql(batch(raw()), True)))['contacts_created'], 1)
        with self.assertRaises(RuntimeError):
            self.query('set role service_role;delete from muse_observations')

    def test_cloud_lease_fences_expired_worker(self):
        self.query('truncate asset_worker_jobs cascade')
        first = json.loads(self.query("select asset_worker_claim('hbg')"))
        self.assertTrue(json.loads(self.query("select asset_worker_claim('hbg')"))['busy'])
        self.query("update asset_worker_jobs set lease_until=now()-interval '1 minute'")
        second = json.loads(self.query("select asset_worker_claim('hbg')"))
        with self.assertRaises(RuntimeError):
            self.query(f"select asset_worker_checkpoint('hbg','{first['token']}','{{}}')")
        self.query(f"select asset_worker_checkpoint('hbg','{second['token']}','{{\"preserved\":true}}',p_status=>'ok')")
        self.assertEqual(self.query("select status from asset_worker_runs where token='" + first['token'] + "'"), 'expired')
        for role in ('anon','authenticated'):
            with self.assertRaises(RuntimeError):
                self.query(f"set role {role};select asset_worker_claim('muse')")

    def test_cloud_import_and_receipt_are_atomic(self):
        self.query('truncate asset_worker_jobs cascade')
        claim = json.loads(self.query("select asset_worker_claim('muse')"))
        payload = json.dumps(batch(raw()))
        sql = f"select asset_worker_checkpoint('muse','{claim['token']}', '{{\"receipt\":true}}', $data${payload}$data$,"
        with self.assertRaises(RuntimeError):
            self.query(sql + "'[[\"url\",\"invalid-date\",\"hash\",\"{}\"]]')")
        self.assertEqual(self.count('muse_import_files'), 0)
        self.assertEqual(self.query("select state from asset_worker_jobs where job='muse'"), '{}')
        self.query(sql + "'[]')")
        self.query(sql + "'[]')")
        self.assertEqual(self.count('outreach_contacts'), 1)
        self.assertEqual(self.count('muse_import_files'), 1)
        self.query(f"select asset_worker_fail('muse','{claim['token']}','test_failure')")
        self.assertEqual(json.loads(self.query("select state from asset_worker_jobs where job='muse'")), {'receipt': True})

    def test_owner_source_jobs_use_same_protected_transaction(self):
        self.query('truncate asset_worker_jobs cascade')
        for job in ('tworld', 'loch', 'levys', 'closures', 'liquidations'):
            claim = json.loads(self.query(f"select asset_worker_claim('{job}')"))
            payload = json.dumps(batch(raw(source_site='FALCO direct: ' + job, asset_class='business_equipment')))
            result = json.loads(self.query(f"select asset_worker_checkpoint('{job}','{claim['token']}', '{{}}', $data${payload}$data$, p_status=>'ok')"))
        self.assertEqual(self.count('outreach_contacts'), 1)
        self.assertEqual(self.count('muse_assets'), 1)
        self.assertEqual(self.count('muse_observations'), 5)
        with self.assertRaises(RuntimeError):
            self.query("select asset_worker_claim('wsr')")

    def test_liquidation_multiple_executives_preserve_owner_and_operator_notes(self):
        self.import_batch(batch(raw(seller_phone='', seller_type='owner')))
        self.query("update outreach_contacts set meta='{\"notes\":\"Keep owner notes\"}'")
        self.query("update homeowner_requests_staging set admin_notes='Keep liquidation notes', staging_status='rejected'")
        before = self.query('select row_to_json(c) from outreach_contacts c')
        rows = batch(raw(seller_name='Alex Smith', seller_email='alex@example.com', seller_phone='', seller_type='owner'),
                     raw(seller_name='Pat', seller_email='pat@example.com', seller_phone='', seller_type='owner'))
        claim = json.loads(self.query("select asset_worker_claim('liquidations')"))
        payload = json.dumps(rows)
        result = json.loads(self.query(f"select asset_worker_checkpoint('liquidations','{claim['token']}', '{{\"candidates\":{{\"one\":\"verified\"}}}}', $data${payload}$data$, p_status=>'ok')"))
        self.assertEqual(result['contacts_created'], 1)
        self.assertEqual(self.count('outreach_contacts'), 2)
        self.assertEqual(self.count('muse_assets'), 1)
        self.assertEqual(before, self.query("select row_to_json(c) from outreach_contacts c where email='pat@example.com'"))
        self.assertEqual(self.query('select admin_notes from homeowner_requests_staging'), 'Keep liquidation notes')
        self.assertEqual(self.query('select staging_status from homeowner_requests_staging'), 'rejected')
        self.assertEqual(self.import_batch(rows)['files_skipped'], 1)


if __name__ == '__main__':
    unittest.main()
