"""Read-only integration check against a running server. No DB changes."""
import base64
import json
import os
import sys
from urllib.request import Request, urlopen
from urllib.error import HTTPError

base = (sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:5000').rstrip('/')
headers = {}
if os.getenv('DEMO_PASSWORD'):
    token = f"{os.getenv('DEMO_USERNAME', 'demo')}:{os.environ['DEMO_PASSWORD']}"
    headers['Authorization'] = 'Basic ' + base64.b64encode(token.encode()).decode()


def get(path, expected=200, parse=True):
    try:
        with urlopen(Request(base + path, headers=headers), timeout=25) as response:
            status, body = response.status, response.read()
    except HTTPError as exc:
        status, body = exc.code, exc.read()
    assert status == expected, f'{path}: HTTP {status}, expected {expected}: {body[:300]!r}'
    return json.loads(body) if parse else body


try:
    for path in ('/', '/app.js', '/styles.css'):
        assert get(path, parse=False)
        print('OK', path)
    assert get('/api/health')['ok']
    db = get('/api/data')
    assert len(db) == 12, f'Expected 12 tables, got {len(db)}'
    for table, rows in db.items():
        assert len(rows) >= 10, f'{table}: less than 10 rows'
        print(f'OK {table}: {len(rows)} rows')
    params = {7: '?year=2026', 12: '?year=2025',
              19: f"?team_id={db['teams'][0]['team_id']}",
              20: f"?tournament_id={next(t['tournament_id'] for t in db['tournaments'] if t['status']=='Completed')}"}
    for n in range(1, 21):
        result = get(f'/api/queries/{n}' + params.get(n, ''))
        assert result['query_id'] == n and isinstance(result['rows'], list)
        print(f"OK query {n}: {len(result['rows'])} rows")
    get('/api/queries/999', 404)
    get('/api/queries/7?year=abc', 400)
    get('/server.py', 404, False)
    get('/database/adventurers_guild.sql', 404, False)
    print('ALL READ-ONLY CHECKS PASSED')
except Exception as exc:
    print('FAILED:', exc)
    sys.exit(1)
