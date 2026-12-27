"""Path-scoped registry: one public HTTPS origin, many isolated App/MCP instances."""
import html
import json
import re
from pathlib import Path

from cloud_remote import CloudRemote, WebRemote, Store

ID = re.compile(r'[a-z][a-z0-9-]{0,47}')


def load_registry(path):
    with open(path, encoding='utf-8') as f:
        data = json.load(f)
    if not isinstance(data, dict) or set(data) != {'instances'} or not isinstance(data['instances'], list) or not 1 <= len(data['instances']) <= 64:
        raise ValueError('registry must contain 1–64 instances')
    seen = set()
    for app in data['instances']:
        if (not isinstance(app, dict) or set(app) != {'id','name','consent','origins'} or not isinstance(app['id'], str)
                or not ID.fullmatch(app['id']) or app['id'] in seen
                or not isinstance(app['name'], str) or not 1 <= len(app['name']) <= 100
                or not isinstance(app['consent'], str) or not 1 <= len(app['consent']) <= 2000
                or not isinstance(app['origins'], list) or not all(isinstance(x, str) for x in app['origins'])):
            raise ValueError('invalid or duplicate MCP instance')
        seen.add(app['id'])
    return data['instances']


def instance_stores(root, app_id):
    if not ID.fullmatch(app_id):
        raise ValueError('invalid MCP instance ID')
    parent = Path(root).resolve() / 'instances'
    child = parent / app_id
    if child.resolve() != child or parent.resolve() != parent:
        raise ValueError('instance storage path must not traverse symlinks')
    return Store(str(child)), Store(str(child), 'web-remote', WebRemote.KEY_LASTS)


class Router:
    """Every URL prefix has its own issuer, store, WebSocket, login codes and tokens."""
    def __init__(self, origin, root, registry, origins_validator):
        self.origin, self.host, self.instances = origin, origin.split('://',1)[1], {}
        for app in registry:
            if app['id'] in self.instances or not ID.fullmatch(app['id']):
                raise ValueError('invalid or duplicate MCP instance ID')
            base = origin + '/r/' + app['id']
            phone_store, web_store = instance_stores(root, app['id'])
            origins = origins_validator(','.join(app['origins']))
            web = WebRemote(base, web_store, origins=origins)
            phone = CloudRemote(base, phone_store, web=web)
            for relay in (phone, web):
                relay.NAME = app['name'] + (' 網頁／JavaScript' if relay is web else '')
                relay.CONSENT = app['consent']
                relay.scopes = ['mcp:tools', 'offline_access']
                relay.WHERE = ('<p>在 ' + html.escape(app['name']) + ' 的 MCP 連線設定完成配對，按「登入碼」，將新代碼輸入此頁。憑證只適用於此 MCP instance。</p>')
                relay.AWAY = f'{app["name"]} 目前連不到。請開啟 App 並保持前景，再試一次。'
            self.instances[app['id']] = phone

    def select(self, path):
        """Resolve regular prefixed routes and canonical RFC 8414/9728 discovery."""
        regular = re.fullmatch(r'/r/([a-z][a-z0-9-]{0,47})(/.*)', path)
        if regular:
            return self.instances.get(regular[1]), regular[2]
        metadata = re.fullmatch(r'/\.well-known/oauth-protected-resource/r/([a-z][a-z0-9-]{0,47})(/(?:web/)?mcp)', path)
        if metadata:
            return self.instances.get(metadata[1]), '/.well-known/oauth-protected-resource' + metadata[2]
        issuer = re.fullmatch(r'/\.well-known/oauth-authorization-server/r/([a-z][a-z0-9-]{0,47})', path)
        if issuer:
            return self.instances.get(issuer[1]), '/.well-known/oauth-authorization-server'
        return None, path

    def handles(self, http):
        original = http.path
        path, sep, query = original.partition('?')
        target, subpath = self.select(path)
        if target is None or (http.headers.get('Host') or '').lower() != self.host:
            return False
        try:
            http.path = subpath + (sep + query if sep else '')
            return target.handles(http)
        finally:
            http.path = original

    send = CloudRemote.send
