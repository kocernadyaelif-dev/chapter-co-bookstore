"""Readiness must identify a release without creating a guest session."""
import io
import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from wsgiref.util import setup_testing_defaults

from app import create_app
from db import connect


class HealthTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.path = Path(self.tmp.name) / 'shop.sqlite3'
        self.application = create_app(self.path)

    def request(self, method='GET'):
        env = {}
        setup_testing_defaults(env)
        env.update(PATH_INFO='/healthz', REQUEST_METHOD=method, **{'wsgi.input': io.BytesIO()})
        result = {}
        def response(status, headers):
            result.update(status=int(status.split()[0]), headers=dict(headers))
        result['payload'] = json.loads(b''.join(self.application(env, response)))
        return result

    def test_readiness_does_not_create_guest_session(self):
        with connect(self.path) as db:
            before = db.execute('SELECT count(*) FROM sessions').fetchone()[0]
        response = self.request()
        self.assertEqual(response['status'], 200)
        self.assertEqual(response['payload']['status'], 'ok')
        self.assertNotIn('Set-Cookie', response['headers'])
        with connect(self.path) as db:
            self.assertEqual(db.execute('SELECT count(*) FROM sessions').fetchone()[0], before)

    def test_readiness_identifies_running_release(self):
        with patch.dict(os.environ, {'APP_REVISION': 'test-release-123'}):
            self.assertEqual(self.request()['payload']['revision'], 'test-release-123')

    def test_readiness_rejects_mutation(self):
        self.assertEqual(self.request('POST')['status'], 405)
