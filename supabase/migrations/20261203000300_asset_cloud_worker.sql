-- Durable cloud scheduling. No contact matching or operator-field rules change.
CREATE TABLE public.asset_worker_jobs (
  job text PRIMARY KEY CHECK (job IN ('muse','hbg','elite','tj','stowers')),
  token uuid, lease_until timestamptz, started_at timestamptz,
  last_success timestamptz, status text NOT NULL DEFAULT 'new',
  state jsonb NOT NULL DEFAULT '{}', report jsonb NOT NULL DEFAULT '{}'
);
CREATE TABLE public.asset_worker_runs (
  token uuid PRIMARY KEY, job text NOT NULL REFERENCES public.asset_worker_jobs(job),
  started_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz,
  status text NOT NULL DEFAULT 'running', report jsonb NOT NULL DEFAULT '{}'
);
CREATE TABLE public.asset_worker_snapshots (
  job text NOT NULL, url text NOT NULL, observed_on date NOT NULL,
  page_sha256 text NOT NULL, snapshot jsonb NOT NULL,
  PRIMARY KEY(job,url,observed_on,page_sha256)
);
ALTER TABLE public.asset_worker_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.asset_worker_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.asset_worker_snapshots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.asset_worker_jobs,public.asset_worker_runs,public.asset_worker_snapshots FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.asset_worker_jobs,public.asset_worker_runs,public.asset_worker_snapshots TO service_role;

CREATE FUNCTION public.asset_worker_claim(p_job text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE j public.asset_worker_jobs; t uuid := gen_random_uuid();
BEGIN
  INSERT INTO public.asset_worker_jobs(job) VALUES(p_job) ON CONFLICT DO NOTHING;
  SELECT * INTO j FROM public.asset_worker_jobs WHERE job=p_job FOR UPDATE;
  IF j.lease_until > now() THEN RETURN jsonb_build_object('busy',true); END IF;
  UPDATE public.asset_worker_runs SET status='expired',finished_at=now()
    WHERE token=j.token AND status='running';
  UPDATE public.asset_worker_jobs SET token=t,lease_until=now()+interval '10 minutes',
    started_at=now(),status='running' WHERE job=p_job;
  INSERT INTO public.asset_worker_runs(token,job) VALUES(t,p_job);
  RETURN jsonb_build_object('token',t,'state',j.state,'last_success',j.last_success);
END $$;

-- A fenced transaction commits the original CSV import and its receipt/history together.
-- A timed-out/replaced worker cannot acknowledge or overwrite a newer worker's state.
CREATE FUNCTION public.asset_worker_checkpoint(p_job text,p_token uuid,p_state jsonb,
  p_files jsonb DEFAULT '[]',p_snapshots jsonb DEFAULT '[]',p_report jsonb DEFAULT '{}',
  p_status text DEFAULT 'running') RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE j public.asset_worker_jobs; imported jsonb := '{}'::jsonb; s jsonb;
BEGIN
  SELECT * INTO j FROM public.asset_worker_jobs WHERE job=p_job FOR UPDATE;
  IF NOT FOUND OR j.token IS DISTINCT FROM p_token OR j.lease_until <= now() THEN
    RAISE EXCEPTION 'Worker lease expired or replaced';
  END IF;
  IF p_status NOT IN ('running','ok','partial','failed') THEN RAISE EXCEPTION 'Invalid worker status'; END IF;
  IF jsonb_typeof(p_state) <> 'object' THEN RAISE EXCEPTION 'Invalid worker state'; END IF;
  IF jsonb_array_length(p_files)>0 THEN
    imported := public.import_muse_batch(p_files,true);
  END IF;
  FOR s IN SELECT value FROM jsonb_array_elements(p_snapshots) LOOP
    INSERT INTO public.asset_worker_snapshots(job,url,observed_on,page_sha256,snapshot)
      VALUES(p_job,s->>0,(s->>1)::date,s->>2,(s->>3)::jsonb) ON CONFLICT DO NOTHING;
  END LOOP;
  UPDATE public.asset_worker_jobs SET state=p_state,report=p_report,status=p_status,
    lease_until=CASE WHEN p_status='running' THEN now()+interval '10 minutes' ELSE now() END,
    last_success=CASE WHEN p_status='ok' THEN now() ELSE last_success END WHERE job=p_job;
  UPDATE public.asset_worker_runs SET status=p_status,report=p_report,
    finished_at=CASE WHEN p_status='running' THEN NULL ELSE now() END WHERE token=p_token;
  RETURN imported;
END $$;
REVOKE ALL ON FUNCTION public.asset_worker_claim(text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.asset_worker_checkpoint(text,uuid,jsonb,jsonb,jsonb,jsonb,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.asset_worker_claim(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.asset_worker_checkpoint(text,uuid,jsonb,jsonb,jsonb,jsonb,text) TO service_role;

CREATE FUNCTION public.asset_worker_fail(p_job text,p_token uuid,p_code text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  -- Preserve the last committed state even when a response was lost after commit.
  UPDATE public.asset_worker_jobs SET status='failed',lease_until=now(),
    report=jsonb_build_object('error',left(p_code,100))
    WHERE job=p_job AND token=p_token AND lease_until>now();
  IF FOUND THEN
    UPDATE public.asset_worker_runs SET status='failed',finished_at=now(),
      report=jsonb_build_object('error',left(p_code,100)) WHERE token=p_token;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.asset_worker_fail(text,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.asset_worker_fail(text,uuid,text) TO service_role;
