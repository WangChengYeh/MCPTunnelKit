import email.message
import ipaddress
import os
import tempfile
import threading
import http.client
import unittest
from unittest.mock import patch

import server
from cloud_remote import CloudRemote, WebRemote, Store, public_address


class DeploymentTests(unittest.TestCase):
    def test_stable_https_origin_only(self):
        with patch.dict(os.environ, {'MCPTUNNEL_PUBLIC_ORIGIN': 'https://relay.example.dev:8443/'}):
            self.assertEqual(public_address(), 'https://relay.example.dev:8443')
        for origin in ('http://relay.example', 'https://a@relay.example', 'https://relay.example/path', 'https://relay.example?secret=1', 'https://relay.example:99999'):
            with patch.dict(os.environ, {'MCPTUNNEL_PUBLIC_ORIGIN': origin}):
                self.assertIsNone(public_address())

    def test_forwarding_headers_are_only_trusted_from_explicit_proxy(self):
        h = email.message.Message()
        h['CF-Connecting-IP'] = '192.0.2.6'
        h['X-Forwarded-For'] = 'spoof, 192.0.2.7'
        trusted = [ipaddress.ip_network('127.0.0.1/32')]
        self.assertEqual(server.client_ip(h, '127.0.0.1'), '127.0.0.1')
        self.assertEqual(server.client_ip(h, '198.51.100.1', 'cloudflare', trusted), '198.51.100.1')
        self.assertEqual(server.client_ip(h, '127.0.0.1', 'cloudflare', trusted), '192.0.2.6')
        self.assertEqual(server.client_ip(h, '127.0.0.1', 'ngrok', trusted), '192.0.2.7')
        with self.assertRaises(ValueError):
            server.Host(('127.0.0.1', 0), None, proxy_mode='ngrok')

    def test_web_origins_scope_and_no_report_routes(self):
        origin = 'https://app.example'
        self.assertEqual(server.configured_origins(origin+',http://127.0.0.1:48100'), (origin,'http://127.0.0.1:48100'))
        for bad in ('*', 'null', 'http://evil.example', 'https://app.example/path', 'https://me@app.example'):
            with self.assertRaises(ValueError):
                server.configured_origins(bad)
        with tempfile.TemporaryDirectory() as root:
            web = WebRemote('https://relay.example', Store(root, 'web-remote'), origins=(origin,))
            cloud = CloudRemote('https://relay.example', Store(root), web=web)
            web.store.turn(True)
            host = server.Host(('127.0.0.1', 0), server.handler(cloud=cloud))
            t = threading.Thread(target=host.serve_forever, daemon=True); t.start()
            def request(method, path, origin):
                c = http.client.HTTPConnection('127.0.0.1', host.server_port, timeout=5)
                try:
                    c.request(method, path, headers={'Host':'relay.example','Origin':origin})
                    r = c.getresponse()
                    return r.status, r.getheader('Access-Control-Allow-Origin'), r.read()
                finally:
                    c.close()
            try:
                self.assertEqual(request('OPTIONS','/api/remote/web/pair',origin)[:2],(204, origin))
                self.assertEqual(request('OPTIONS','/api/remote/web/pair','https://evil.example')[:2],(403,None))
                self.assertEqual(request('OPTIONS','/oauth/token',origin)[:2],(403,None))
                self.assertEqual(request('GET','/api/status',origin)[0],404)
            finally:
                host.shutdown();host.server_close();t.join(timeout=5)
