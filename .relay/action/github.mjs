// The few GitHub REST calls Relay's gate makes, over Node's own fetch: no packages to install in the workflow.
export function makeClient({ token, repo, api = "https://api.github.com" }) {
  const headers = {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${token}`,
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": "relay-gate",
  };

  async function request(method, url, body) {
    const res = await fetch(url.startsWith("https://") ? url : `${api}${url}`, {
      method,
      headers: body ? { ...headers, "Content-Type": "application/json" } : headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new Error(`GitHub answered ${res.status} to ${method} ${url}: ${(await res.text()).slice(0, 600)}`);
    const next = res.headers.get("link")?.match(/<([^>]+)>;\s*rel="next"/)?.[1] ?? null;
    return { data: res.status === 204 ? null : await res.json(), next };
  }
  const one = async (method, url, body) => (await request(method, url, body)).data;
  async function all(url) {
    const items = [];
    for (let next = url; next; ) {
      const page = await request("GET", next);
      items.push(...page.data);
      next = page.next;
    }
    return items;
  }

  const r = `/repos/${repo}`;
  return {
    pull: (n) => one("GET", `${r}/pulls/${n}`),
    pullsFrom: (head) => one("GET", `${r}/pulls?state=open&head=${encodeURIComponent(head)}&per_page=5`),
    comments: (n) => all(`${r}/issues/${n}/comments?per_page=100`),
    comment: (n, body) => one("POST", `${r}/issues/${n}/comments`, { body }),
    editComment: (id, body) => one("PATCH", `${r}/issues/comments/${id}`, { body }),
    react: (id, content) => one("POST", `${r}/issues/comments/${id}/reactions`, { content }),
    checkRuns: async (sha) => (await one("GET", `${r}/commits/${sha}/check-runs?check_name=Relay&filter=latest&per_page=20`)).check_runs,
    createCheck: (body) => one("POST", `${r}/check-runs`, body),
    updateCheck: (id, body) => one("PATCH", `${r}/check-runs/${id}`, body),
  };
}
