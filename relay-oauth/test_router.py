import http.client
import json
import tempfile
import threading
import unittest
from urllib.parse import parse_qs, urlencode, urlsplit

from router import Router
import server
from test_cloud_remote import BASE, HOST, SITE, CHALLENGE, CLAUDE, VERIFIER, Page

REGISTRY = [
    {'id':'yoga', 'name':'Yoga2', 'consent':'測試只讀狀態。', 'origins':[SITE]},
    {'id':'notes', 'name':'Notes <test>', 'consent':'測試筆記。', 'origins':[SITE]},
]


class MultiMcpTests(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.TemporaryDirectory()
        self.addCleanup(self.root.cleanup)
        self.router = Router(BASE, self.root.name, REGISTRY, server.configured_origins)
        for instance in self.router.instances.values():
            instance.store.turn(True)
            instance.web.store.turn(True)
        self.host = server.Host(('127.0.0.1', 0), server.handler(cloud=self.router))
        self.port = self.host.server_port
        threading.Thread(target=self.host.serve_forever, daemon=True).start()
        self.addCleanup(self.host.server_close)
        self.addCleanup(self.host.shutdown)

    def ask(self, method, path, body=None, headers=None):
        c = http.client.HTTPConnection('127.0.0.1', self.port, timeout=5)
        try:
            c.request(method, path, body if isinstance(body,str) else json.dumps(body) if body is not None else None, {'Host':HOST, **(headers or {})})
            r = c.getresponse()
            return r.status, dict(r.getheaders()), r.read().decode()
        finally:
            c.close()

    def query(self, app, **extra):
        return {'response_type':'code','client_id':'https://claude.ai/oauth/mcp-client','redirect_uri':CLAUDE,'code_challenge':CHALLENGE,'code_challenge_method':'S256','state':'test','resource':BASE+'/r/'+app+'/web/mcp','scope':'mcp:tools offline_access',**extra}

    def page(self, app, key=None):
        store=self.router.instances[app].web.store
        k=key or store.new_phone()
        p=Page(self.port,{'key':k},path='/r/'+app+'/api/remote/web')
        self.addCleanup(p.close)
        return p,k

    def token(self, app, code, **extra):
        form={'grant_type':'authorization_code','code':code,'code_verifier':VERIFIER,'client_id':self.query(app)['client_id'],'redirect_uri':CLAUDE,'resource':self.query(app)['resource'],**extra}
        status,_,body=self.ask('POST','/r/'+app+'/oauth/token',urlencode(form))
        return status,json.loads(body)

    def login_code(self, app, page):
        page.send({'do':'code'})
        shown=page.hears('code')
        st,headers,_=self.ask('POST','/r/'+app+'/oauth/authorize',urlencode({**self.query(app),'code':shown}))
        self.assertEqual(st,302)
        redirect=parse_qs(urlsplit(headers['Location']).query)
        self.assertEqual(redirect['iss'],[BASE+'/r/'+app])
        return redirect['code'][0]

    def test_canonical_discovery_and_scoped_login_form(self):
        resource=BASE+'/r/yoga/web/mcp'
        status,headers,_=self.ask('POST','/r/yoga/web/mcp',{})
        self.assertEqual(status,401)
        self.assertIn(BASE+'/.well-known/oauth-protected-resource/r/yoga/web/mcp',headers['WWW-Authenticate'])
        status,_,body=self.ask('GET','/.well-known/oauth-protected-resource/r/yoga/web/mcp')
        self.assertEqual(status,200)
        self.assertEqual(json.loads(body)['resource'],resource)
        status,_,body=self.ask('GET','/.well-known/oauth-authorization-server/r/yoga')
        self.assertEqual(status,200)
        meta=json.loads(body)
        self.assertEqual(meta['issuer'],BASE+'/r/yoga')
        self.assertEqual(meta['authorization_endpoint'],BASE+'/r/yoga/oauth/authorize')
        self.assertEqual(meta['scopes_supported'],['mcp:tools','offline_access'])
        status,_,body=self.ask('GET','/r/notes/oauth/authorize?'+urlencode(self.query('notes')))
        self.assertEqual(status,200)
        self.assertIn('action="'+BASE+'/r/notes/oauth/authorize"',body)
        self.assertIn('Notes &lt;test&gt;',body)
        self.assertNotIn('相機畫面',body)
        self.assertEqual(self.ask('POST','/mcp',{})[0],404)
        self.assertEqual(self.ask('GET','/.well-known/oauth-authorization-server/r/unknown')[0],404)

    def test_independent_apps_oauth_and_mcp(self):
        a,ka=self.page('yoga')
        self.assertEqual(a.hears('state')['url'],BASE+'/r/yoga/web/mcp')
        b,kb=self.page('notes')
        self.assertEqual(b.hears('state')['url'],BASE+'/r/notes/web/mcp')
        self.assertNotEqual(ka,kb)
        refused,_=self.page('notes',ka)
        self.assertEqual(refused.hears('refused'),'key')
        code_a=self.login_code('yoga',a)
        self.assertEqual(self.token('notes',code_a)[0],400)
        st,ta=self.token('yoga',code_a);self.assertEqual(st,200)
        code_b=self.login_code('notes',b)
        st,tb=self.token('notes',code_b);self.assertEqual(st,200)
        a.answering(lambda _: {'status':200,'type':'application/json','body':'{"from":"Yoga2"}'})
        b.answering(lambda _: {'status':200,'type':'application/json','body':'{"from":"Notes"}'})
        call={'jsonrpc':'2.0','id':2,'method':'tools/call','params':{'name':'get_state'}}
        def run(app,token):
            return self.ask('POST','/r/'+app+'/web/mcp',call,{'Authorization':'Bearer '+token})
        self.assertEqual(run('yoga',ta['access_token'])[::2],(200,'{"from":"Yoga2"}'))
        self.assertEqual(run('notes',tb['access_token'])[::2],(200,'{"from":"Notes"}'))
        self.assertEqual(run('notes',ta['access_token'])[0],401)
        self.assertEqual(run('yoga',tb['access_token'])[0],401)
        self.assertEqual(self.token('notes','',grant_type='refresh_token',refresh_token=ta['refresh_token'])[0],400)
        self.router.instances['yoga'].web.store.turn(False)
        self.assertEqual(run('yoga',ta['access_token'])[0],404)
        self.assertEqual(run('notes',tb['access_token'])[0],200)

    def test_pair_rotation_invalidates_outstanding_code(self):
        a,_=self.page('yoga')
        a.hears('state')
        grant=self.login_code('yoga',a)
        store=self.router.instances['yoga'].web.store
        pair=store.pair_code()
        response=self.ask('POST','/r/yoga/api/remote/web/pair',{'code':pair},{'Origin':SITE})
        self.assertEqual(response[0],200)
        self.assertEqual(self.token('yoga',grant)[0],400)

    def test_old_owner_cannot_dispatch_after_repair(self):
        from unittest.mock import patch
        a,_=self.page('yoga')
        a.hears('state')
        st,token=self.token('yoga',self.login_code('yoga',a))
        self.assertEqual(st,200)
        relay=self.router.instances['yoga'].web
        old_socket=relay.phone
        old_owner=relay.token('Bearer '+token['access_token'])['owner']
        pair=relay.store.pair_code()
        response=self.ask('POST','/r/yoga/api/remote/web/pair',{'code':pair},{'Origin':SITE})
        self.assertEqual(response[0],200)
        b,_=self.page('yoga',json.loads(response[2])['key'])
        b.hears('state')
        self.assertFalse(relay.phone_in(old_socket))
        self.assertIsNone(relay.ask({'body':'old owner'},old_owner))
        # Simulate a request that passed token validation immediately before
        # pairing was replaced. It cannot reach the new socket or use its cache.
        with patch.object(relay,'token',return_value={'client':'fixture','owner':old_owner}):
            response=self.ask('POST','/r/yoga/web/mcp',{'jsonrpc':'2.0','id':1,'method':'tools/list'},{'Authorization':'Bearer '+token['access_token']})
        self.assertEqual(response[0],401)
        self.assertNotEqual(relay.phone,old_socket)
