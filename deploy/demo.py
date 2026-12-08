"""Deploy a real image, then measure persistence, isolation and recovery.

The host can be a workstation or an ephemeral CI runner. All orders are synthetic.
Private guest cookies remain in memory and are never included in the evidence.
"""
import argparse
import contextlib
import datetime
import fcntl
import http.cookiejar
import json
import os
from pathlib import Path
import subprocess
import time
import urllib.error
import urllib.request
import uuid

ROOT = Path(__file__).resolve().parents[1]


def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


class Client:
    def __init__(self, base):
        self.base = base.rstrip('/')
        self.cookies = http.cookiejar.CookieJar()
        self.open = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(self.cookies))
        self.csrf = None

    def request(self, path, method='GET', data=None):
        headers = {}
        if data is not None:
            headers['Content-Type'] = 'application/json'
        if self.csrf:
            headers['X-CSRF-Token'] = self.csrf
        req = urllib.request.Request(self.base+path, method=method, headers=headers,
                                     data=None if data is None else json.dumps(data).encode())
        try:
            with self.open.open(req, timeout=5) as response:
                raw = response.read()
                payload = json.loads(raw) if 'application/json' in response.headers.get('Content-Type','') else raw
                return response.status, payload
        except urllib.error.HTTPError as error:
            return error.code, json.loads(error.read())

    def order(self):
        code, session = self.request('/api/session')
        assert code == 200
        self.csrf = session['csrf_token']
        assert self.request('/api/cart', 'POST', {'product_id':1,'quantity':1})[0] == 200
        code, order = self.request('/api/checkout', 'POST', {
            'customer_name':'CI Demo Reader', 'email':'ci-reader@example.test',
            'address':'12 Fiction Lane', 'city':'Sample Town', 'postal_code':'12345',
            'idempotency_key':str(uuid.uuid4()), 'acknowledge_demo':True})
        assert code == 201
        assert order['total_cents'] == 1890
        return order['id']


def health(base, seconds=30):
    deadline = time.monotonic()+seconds
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(base+'/healthz', timeout=2) as response:
                data = json.loads(response.read())
                if response.status == 200 and data.get('status') == 'ok':
                    return data
        except (OSError,ValueError):
            pass
        time.sleep(.5)
    raise RuntimeError('Readiness timeout: '+base)


class Deployment:
    def __init__(self, image, project, port, out):
        self.image, self.project, self.port, self.out = image, project, port, out
        self.base = f'http://127.0.0.1:{port}'
        self.env = dict(os.environ, IMAGE_REF=image, HTTP_PORT=str(port))
        self.records = []

    def docker(self, *args, check=True):
        run = subprocess.run(['docker',*args], env=self.env, cwd=ROOT, text=True, capture_output=True)
        with (self.out/'docker.log').open('a') as log:
            log.write('$ docker '+' '.join(args)+'\n'+run.stdout+run.stderr+'\n')
        if check and run.returncode:
            raise RuntimeError('Docker command failed: '+' '.join(args))
        return run

    def compose(self, *args, fault=False, check=True):
        options = ['compose','-p',self.project,'-f','deploy/compose.yaml']
        if fault:
            options += ['-f','deploy/fault.yaml']
        return self.docker(*options,*args,check=check)

    def inspect(self):
        cid = self.compose('ps','-q','shop').stdout.strip()
        data = json.loads(self.docker('inspect',cid).stdout)[0]
        return {'container':cid, 'image_id':data['Image'], 'running':data['State']['Running'],
                'volumes':[m['Name'] for m in data['Mounts'] if m.get('Type')=='volume'],
                'uid':data['Config']['User']}

    def replace(self, fault=False):
        started = now()
        timer = time.monotonic()
        candidate_id = None
        if fault:
            fault_image = 'chapter-controlled-fault:'+os.environ.get('GITHUB_RUN_ID','local')
            self.docker('build','--build-arg','BASE_RELEASE='+self.image,'--tag',fault_image,
                        '--file','deploy/Dockerfile.fault','.')
            self.env['FAULT_IMAGE'] = fault_image
            candidate_id = self.docker('image','inspect',fault_image,'--format','{{.Id}}').stdout.strip()
        with (ROOT/'.deployment.lock').open('a') as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            self.compose('up','-d','--force-recreate',fault=fault)
            try:
                ready = health(self.base, seconds=6 if fault else 35)
            except RuntimeError:
                self.compose('logs','--no-color',check=False)
                if not fault:
                    raise
                self.compose('up','-d','--force-recreate')
                ready = health(self.base)
                result = 'candidate_rejected_previous_image_restored'
            else:
                if fault:
                    raise AssertionError('The controlled faulty candidate unexpectedly became ready')
                result = 'healthy'
            fcntl.flock(lock, fcntl.LOCK_UN)
        record = {'started_at':started,'finished_at':now(), 'elapsed_seconds':round(time.monotonic()-timer,3),
                  'result':result, 'health':ready, **self.inspect()}
        if candidate_id:
            record['rejected_candidate_image_id'] = candidate_id
            assert record['image_id'] != candidate_id
        self.records.append(record)
        return record


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--image',required=True)
    parser.add_argument('--environment', choices=['staging','production-demo'], required=True)
    parser.add_argument('--port',type=int,default=8081)
    parser.add_argument('--output',default='verification/devops/deployment')
    parser.add_argument('--exercise-recovery',action='store_true')
    args = parser.parse_args()
    out = Path(args.output);out.mkdir(parents=True,exist_ok=True)
    project = 'chapter-'+args.environment+'-'+os.environ.get('GITHUB_RUN_ID','local')
    deployment = Deployment(args.image,project,args.port,out)
    first = deployment.replace()
    report = {'environment':args.environment,'image_ref':args.image,'project':project,
              'workflow_run':os.environ.get('GITHUB_RUN_ID'), 'commit':os.environ.get('GITHUB_SHA'),
              'host_scope':'ephemeral GitHub-hosted runner' if os.environ.get('GITHUB_ACTIONS') else 'local host',
              'checks':{'readiness':'PASS','non_root_user': 'PASS' if first['uid']=='10001:10001' else 'FAIL'}}
    assert first['uid']=='10001:10001'
    if args.exercise_recovery:
        client = Client(deployment.base)
        order_id = client.order()
        backup = out/'synthetic-backup.sqlite3'
        cid = deployment.compose('ps','-q','shop').stdout.strip()
        # SQLite's backup API produces a consistent copy without copying a live file.
        deployment.docker('exec',cid,'python','-c',
            "import sqlite3; s=sqlite3.connect('/data/shop.sqlite3'); d=sqlite3.connect('/tmp/shop-backup.sqlite3'); s.backup(d); d.close(); s.close()")
        deployment.docker('cp',cid+':/tmp/shop-backup.sqlite3',str(backup.resolve()))
        # Do not publish even synthetic customer fields or session tokens in artifacts.
        import sqlite3
        with sqlite3.connect(backup) as db:
            assert db.execute('SELECT count(*) FROM orders').fetchone()[0] >= 1
        backup.unlink()
        report['checks']['consistent_backup_readable']='PASS'
        first_volume = first['volumes']
        replaced = deployment.replace()
        assert replaced['volumes']==first_volume
        assert client.request('/api/orders/'+order_id)[0]==200
        report['checks']['order_survives_container_replacement']='PASS'
        recovered = deployment.replace(fault=True)
        assert recovered['result']=='candidate_rejected_previous_image_restored'
        assert client.request('/api/orders/'+order_id)[0]==200
        report['checks']['failed_candidate_and_recovery']='PASS'
        other = Deployment(args.image,project+'-isolated',args.port+2,out)
        try:
            isolated = other.replace()
            assert not set(isolated['volumes']) & set(first_volume)
            assert Client(other.base).request('/api/orders/'+order_id)[0]==404
            report['checks']['independent_volumes_and_order_isolation']='PASS'
            report['isolation_probe']=isolated
        finally:
            other.compose('down','--volumes',check=False)
        report['synthetic_order_id']=order_id
    report['deployments']=deployment.records
    report['finished_at']=now()
    (out/'deployment-results.json').write_text(json.dumps(report,indent=2)+'\n')
    # This file contains no credentials and allows a later screenshot step to locate the target.
    (out/'target-url.txt').write_text(deployment.base+'\n')
    print(json.dumps(report,indent=2))


if __name__=='__main__':
    main()
