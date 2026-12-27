"""Local admin commands for each MCP instance; never expose as public HTTP routes."""
import argparse
import os
from cloud_remote import HOME, PAIR_LASTS, public_address
from router import load_registry, instance_stores

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--registry', default=os.environ.get('MCPTUNNEL_REGISTRY'), required=not os.environ.get('MCPTUNNEL_REGISTRY'))
    p.add_argument('--instance', required=True)
    p.add_argument('--side', choices=('native','javascript'), default='javascript')
    p.add_argument('command', choices=('on','off','pair','status'))
    a = p.parse_args()
    base = public_address()
    if not base:
        p.error('MCPTUNNEL_PUBLIC_ORIGIN required')
    entries = load_registry(a.registry)
    if a.instance not in {e['id'] for e in entries}:
        p.error('unknown instance')
    phone, web = instance_stores(HOME, a.instance)
    store = web if a.side == 'javascript' else phone
    if a.command in ('on','off'):
        store.turn(a.command == 'on')
    elif a.command == 'pair':
        if not store.on:
            p.error('enable this instance side first')
        code = store.pair_code()
        print(f'配對碼（{PAIR_LASTS // 60} 分鐘內使用一次）：{code[:4]}-{code[4:]}')
        return
    endpoint = base + '/r/' + a.instance + ('/web/mcp' if store is web else '/mcp')
    print(f'{a.instance} {a.side}: {"開啟" if store.on else "關閉"}; {"已配對" if store.read()["phone"] else "未配對"}; MCP endpoint: {endpoint}')

if __name__ == '__main__':
    main()
