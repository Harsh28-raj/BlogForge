from __future__ import annotations

import uuid

import pytest

from app.core.rate_limit import RequestLimiter, client_ip
from tests.conftest import BASE, Api


def limited(response) -> str:
    assert response.status_code == 429, response.text
    assert response.json()["error"]["code"] == "rate_limited"
    assert int(response.headers["retry-after"]) > 0
    return response.json()["error"]["message"]


def post(api: Api, workspace: str | None = None, **headers: str):
    headers = {"X-Workspace-Id": workspace or api.workspace, **headers}
    return api.client.post(f"{BASE}/blogs", json={"topic": "A topic"}, headers=headers)


def test_active_run_limit(make_api, gated_api, gate):
    api = gated_api
    api.create()
    api.create()
    refused = post(api)
    assert (refused.status_code, refused.json()["error"]["code"]) == (429, "too_many_active")
    assert "in progress" in refused.json()["error"]["message"] and int(refused.headers["retry-after"]) > 0
    assert post(api, str(uuid.uuid4())).status_code == 202


def test_active_run_limit_applies_to_retry(gated_api, gate):
    api = gated_api
    first = api.create()
    api.request("POST", f"/blogs/{first['id']}/cancel")
    api.create()
    api.create()
    refused = api.request("POST", f"/blogs/{first['id']}/retry")
    assert (refused.status_code, refused.json()["error"]["code"]) == (429, "too_many_active")


def test_daily_limit_survives_deleting_blogs(make_api):
    api = make_api(blogs_per_day=2)
    for _ in range(2):
        blog = api.generate()
        api.request("DELETE", f"/blogs/{blog['id']}")
    response = post(api)
    assert "24 hours" in limited(response)
    assert 86_000 < int(response.headers["retry-after"]) <= 86_401


def test_ip_limit_applies_across_new_workspaces(make_api):
    api = make_api(blogs_per_day_per_ip=2)
    for _ in range(2):
        assert post(api, str(uuid.uuid4())).status_code == 202
    assert "network" in limited(post(api, str(uuid.uuid4())))


def test_forwarded_address_is_ignored_unless_trusted(make_api):
    api = make_api(blogs_per_day_per_ip=1)
    assert post(api, **{"X-Forwarded-For": "203.0.113.1"}).status_code == 202
    limited(post(api, **{"X-Forwarded-For": "203.0.113.2"}))


def test_trusted_proxy_separates_clients_and_resists_spoofing(make_api):
    api = make_api(blogs_per_day_per_ip=1, trusted_proxy_hops=1)
    assert post(api, **{"X-Forwarded-For": "203.0.113.1"}).status_code == 202
    limited(post(api, **{"X-Forwarded-For": "198.51.100.9, 203.0.113.1"}))
    assert post(api, **{"X-Forwarded-For": "203.0.113.2"}).status_code == 202


def test_global_limit(make_api):
    api = make_api(blogs_per_day_global=1, trusted_proxy_hops=1)
    assert post(api, str(uuid.uuid4()), **{"X-Forwarded-For": "203.0.113.1"}).status_code == 202
    limited(post(api, str(uuid.uuid4()), **{"X-Forwarded-For": "203.0.113.2"}))


def test_retry_spends_quota(make_api, gate):
    from app.pipeline.providers.base import LanguageModel
    from tests.conftest import GatedModel, demo_providers

    api = make_api(demo_providers(llm=LanguageModel([GatedModel(gate)], attempts=1)), blogs_per_day=1)
    blog = api.create()
    assert gate.reached.wait(10)
    api.request("POST", f"/blogs/{blog['id']}/cancel")
    limited(api.request("POST", f"/blogs/{blog['id']}/retry"))
    assert api.request("GET", f"/blogs/{blog['id']}").json()["status"] == "cancelled"


def test_refine_limit(make_api):
    api = make_api(refines_per_minute_per_ip=1)
    blog = api.generate()
    body = {"heading": "Where to start", "instruction": "Shorter"}
    assert api.request("POST", f"/blogs/{blog['id']}/refine", json=body).status_code == 200
    limited(api.request("POST", f"/blogs/{blog['id']}/refine", json=body))


def test_request_rate_limit_is_readable_by_browsers(make_api):
    api = make_api(requests_per_minute_per_ip=2)
    origin = {"Origin": "https://app.example"}
    for _ in range(2):
        assert api.client.get(f"{BASE}/config", headers=origin).status_code == 200
    response = api.client.get(f"{BASE}/config", headers=origin)
    limited(response)
    assert response.headers["access-control-allow-origin"] == "https://app.example"
    assert "Retry-After" in response.headers["access-control-expose-headers"]
    assert api.client.get(f"{BASE}/health").status_code == 200


def test_body_size_limit_covers_chunked_uploads(make_api):
    api = make_api(max_request_bytes=2048)

    def chunks():
        for _ in range(10):
            yield b"x" * 1024

    headers = {"X-Workspace-Id": api.workspace}
    for content in (b"x" * 4096, chunks()):
        response = api.client.post(f"{BASE}/blogs", content=content, headers=headers)
        assert response.status_code == 422
        assert "too large" in response.json()["error"]["message"]


def test_cors(make_api):
    api = make_api(cors_origin_regex=r"https://blogforge-[a-z0-9-]+\.vercel\.app")
    preflight = {"Access-Control-Request-Method": "PATCH", "Access-Control-Request-Headers": "x-workspace-id"}

    def allowed(origin: str) -> bool:
        response = api.client.options(f"{BASE}/blogs", headers={"Origin": origin, **preflight})
        return response.headers.get("access-control-allow-origin") == origin

    assert allowed("https://app.example")
    assert allowed("https://blogforge-git-main.vercel.app")
    assert not allowed("https://evil.example")
    assert not allowed("https://blogforge-x.vercel.app.evil.example")


def test_security_headers(api):
    headers = api.client.get(f"{BASE}/config").headers
    assert headers["x-content-type-options"] == "nosniff"
    assert headers["x-frame-options"] == "DENY"
    assert "default-src 'none'" in headers["content-security-policy"]
    assert "content-security-policy" not in api.client.get("/docs").headers


@pytest.mark.parametrize(
    ("headers", "hops", "ip_header", "expected"),
    [
        ([], 0, None, "10.0.0.1"),
        ([("x-forwarded-for", "1.2.3.4")], 0, None, "10.0.0.1"),
        ([("x-forwarded-for", "9.9.9.9, 1.2.3.4, 5.6.7.8")], 2, None, "1.2.3.4"),
        ([("x-forwarded-for", "garbage")], 1, None, "10.0.0.1"),
        ([("x-forwarded-for", "1.2.3.4")], 2, None, "10.0.0.1"),
        ([("cf-connecting-ip", "1.2.3.4")], 0, "CF-Connecting-IP", "1.2.3.4"),
        ([("x-forwarded-for", "2001:db8:1:2:3::4")], 1, None, "2001:db8:1:2::/64"),
        ([("x-forwarded-for", "::ffff:1.2.3.4")], 1, None, "1.2.3.4"),
    ],
)
def test_client_ip(headers, hops, ip_header, expected):
    scope = {
        "type": "http",
        "client": ("10.0.0.1", 1),
        "headers": [(name.encode(), value.encode()) for name, value in headers],
    }
    assert client_ip(scope, hops, ip_header) == expected


def test_request_limiter_forgets_old_keys():
    limiter = RequestLimiter(1, window=0.0, max_keys=3)
    for key in "abcdef":
        assert limiter.hit(key) is None
    assert len(limiter._hits) <= 3
