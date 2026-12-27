"""Loopback-only TLS fixture. Generates disposable pairing codes, not a production TLS server."""
import json
import ssl
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))
import server
from router import Router

root, cert, key = sys.argv[1:]
with server.Host(('127.0.0.1', 0), None) as host:
    origin = f'https://127.0.0.1:{host.server_port}'
    registry = [
        {'id': app, 'name': app, 'consent': 'Fixture read-only tools', 'origins': [f'https://{app}.example']}
        for app in ('yoga', 'notes')
    ]
    router = Router(origin, root, registry, server.configured_origins)
    pairs = {}
    for app, instance in router.instances.items():
        instance.web.store.turn(True)
        pairs[app] = instance.web.store.pair_code()
    host.RequestHandlerClass = server.handler(cloud=router)
    tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    tls.load_cert_chain(cert, key)
    host.socket = tls.wrap_socket(host.socket, server_side=True)
    print(json.dumps({'origin': origin, 'pairs': pairs}), flush=True)
    host.serve_forever()
