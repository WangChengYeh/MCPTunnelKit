"""Standalone MCPTunnelKit HTTP adapter for the existing Yoga2 OAuth/MCP core.

No report server, GitHub credential, Google Drive or macOS dependency.
Run behind an HTTPS reverse proxy; default listener is loopback.
"""
import argparse
import ipaddress
import os
import sys
from http.server import BaseHTTPRequestHandler
from urllib.parse import urlsplit

from cloud_remote import CloudRemote, WebRemote, Store, HOME, public_address
from host_limits import Host as GuardedHost
from router import Router, load_registry


def client_ip(headers, peer, mode='direct', trusted=()):
    """Ignore all forwarding headers unless the operator configured a trusted immediate proxy."""
    try:
        ip = ipaddress.ip_address(peer)
        if mode == 'direct' or not any(ip in net for net in trusted):
            return peer
        if mode == 'cloudflare':
            candidate = headers.get('CF-Connecting-IP', '').strip()
        elif mode in ('ngrok', 'forwarded'):
            values = headers.get_all('X-Forwarded-For') if hasattr(headers, 'get_all') else [headers.get('X-Forwarded-For')]
            candidate = ','.join(v for v in values or [] if v).split(',')[-1].strip()
        else:
            return peer
        return str(ipaddress.ip_address(candidate))
    except ValueError:
        return peer


class Host(GuardedHost):
    def __init__(self, *args, proxy_mode='direct', proxy_peers=(), **kwargs):
        self.proxy_mode = proxy_mode
        self.proxy_peers = tuple(ipaddress.ip_network(net, strict=True) for net in proxy_peers)
        if proxy_mode not in ('direct', 'cloudflare', 'ngrok', 'forwarded') or (proxy_mode != 'direct' and not self.proxy_peers):
            raise ValueError('explicit trusted proxy CIDR(s) required')
        super().__init__(*args, **kwargs)

    def client_ip(self, headers, peer):
        return client_ip(headers, peer, self.proxy_mode, self.proxy_peers)


def handler(reports=None, *, cloud):
    """Same handler interface used in the upstream regression suite; no report routes."""
    class Handler(BaseHTTPRequestHandler):
        timeout = 60

        def parse_request(self):
            if not super().parse_request():
                return False
            if not self.server.heard(self.connection, self.server.client_ip(self.headers, self.client_address[0])):
                self.send_error(503)
                return False
            return True

        def log_request(self, code='-', size='-'):
            # Never log OAuth query parameters, headers, request bodies or response payloads.
            raw = self.path.split('?', 1)[0] if hasattr(self, 'path') else ''
            known = CloudRemote.ROUTES.fullmatch(raw) or WebRemote.ROUTES.fullmatch(raw)
            path = raw if known else '[other]'
            sys.stderr.write(f'{self.command or "UNKNOWN"} {path} {code}\n')

        def log_message(self, *_args):
            # BaseHTTPRequestHandler errors can include untrusted raw request text.
            pass

        def route(self):
            if cloud.handles(self):
                return
            cloud.send(self, 404, {'error': 'not found'})

        do_GET = do_POST = do_DELETE = do_HEAD = route

        def do_OPTIONS(self):
            path = self.path.split('?', 1)[0]
            target, path = cloud.select(path) if isinstance(cloud, Router) else (cloud, path)
            web = target.web if target else None
            origin = self.headers.get('Origin')
            if (not web or not web.store.on or (self.headers.get('Host') or '').lower() != cloud.host
                    or path not in ('/api/remote/web', '/api/remote/web/pair') or origin not in web.origins):
                return cloud.send(self, 403, {'error': 'not from here'})
            web.send(self, 204, b'', headers=[
                ('Access-Control-Allow-Methods', 'GET, POST, OPTIONS'),
                ('Access-Control-Allow-Headers', 'Content-Type, ngrok-skip-browser-warning'),
                ('Access-Control-Max-Age', '600'),
            ])
    return Handler


def configured_origins(value):
    result = []
    for origin in (x.strip() for x in value.split(',')):
        if not origin:
            continue
        p = urlsplit(origin)
        if (p.username or p.password or p.path or p.query or p.fragment or not p.hostname
                or (p.scheme != 'https' and not (p.scheme == 'http' and p.hostname in ('localhost', '127.0.0.1', '::1')))
                or p.port is not None and not 1 <= p.port <= 65535
                or origin != f'{p.scheme}://{p.netloc}'):
            raise ValueError('web origins must be exact HTTPS origins or exact HTTP loopback origin')
        result.append(origin)
    return tuple(result)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--registry', default=os.environ.get('MCPTUNNEL_REGISTRY'), help='JSON instance registry; omit for legacy single-owner routes')
    parser.add_argument('--bind', default=os.environ.get('MCPTUNNEL_BIND', '127.0.0.1'))
    parser.add_argument('--port', type=int, default=int(os.environ.get('MCPTUNNEL_PORT', '8080')))
    args = parser.parse_args()
    base = public_address()
    if not base:
        parser.error('MCPTUNNEL_PUBLIC_ORIGIN must be one stable HTTPS origin')
    try:
        origins = configured_origins(os.environ.get('MCPTUNNEL_WEB_ORIGINS', ''))
        proxy_mode = os.environ.get('MCPTUNNEL_PROXY_MODE', 'direct')
        proxy_peers = tuple(x.strip() for x in os.environ.get('MCPTUNNEL_PROXY_PEERS', '').split(',') if x.strip())
        if args.registry:
            cloud = Router(base, HOME, load_registry(args.registry), configured_origins)
        else:
            web = WebRemote(base, Store(HOME, 'web-remote', WebRemote.KEY_LASTS), origins=origins)
            cloud = CloudRemote(base, Store(HOME), web=web)
        with Host((args.bind, args.port), handler(cloud=cloud), proxy_mode=proxy_mode, proxy_peers=proxy_peers) as host:
            print(f'MCPTunnelKit OAuth relay listening on {args.bind}:{args.port}; TLS required at ingress', flush=True)
            host.serve_forever()
    except ValueError as e:
        parser.error(str(e))


if __name__ == '__main__':
    main()
