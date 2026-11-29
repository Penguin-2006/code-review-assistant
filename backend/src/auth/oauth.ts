export interface GitHubOAuth {
  authorizeUrl(state: string, redirectUri: string): string;
  exchangeCode(code: string, redirectUri: string): Promise<string>;
  getUser(token: string): Promise<{ id: number; login: string; avatar_url: string | null }>;
  listInstallationIds(token: string): Promise<number[]>;
}

const GITHUB_HEADERS = {
  Accept: "application/vnd.github+json",
  "User-Agent": "code-review-assistant",
  "X-GitHub-Api-Version": "2022-11-28"
};

export const createGitHubOAuth = (options: { clientId: string; clientSecret: string }): GitHubOAuth => {
  const api = async <T>(token: string, path: string): Promise<T> => {
    const response = await fetch(`https://api.github.com${path}`, {
      headers: { ...GITHUB_HEADERS, Authorization: `Bearer ${token}` }
    });
    if (!response.ok) throw new Error(`GitHub ${path} returned ${response.status}`);
    return (await response.json()) as T;
  };

  return {
    authorizeUrl: (state, redirectUri) => {
      const url = new URL("https://github.com/login/oauth/authorize");
      url.searchParams.set("client_id", options.clientId);
      url.searchParams.set("redirect_uri", redirectUri);
      url.searchParams.set("state", state);
      return url.toString();
    },

    exchangeCode: async (code, redirectUri) => {
      const response = await fetch("https://github.com/login/oauth/access_token", {
        method: "POST",
        headers: { Accept: "application/json", "Content-Type": "application/json", "User-Agent": "code-review-assistant" },
        body: JSON.stringify({
          client_id: options.clientId,
          client_secret: options.clientSecret,
          code,
          redirect_uri: redirectUri
        })
      });
      const data = (await response.json()) as { access_token?: string; error_description?: string };
      if (!data.access_token) throw new Error(data.error_description ?? "GitHub did not return an access token");
      return data.access_token;
    },

    getUser: async (token) => {
      const user = await api<{ id: number; login: string; avatar_url?: string }>(token, "/user");
      return { id: user.id, login: user.login, avatar_url: user.avatar_url ?? null };
    },

    listInstallationIds: async (token) => {
      const ids: number[] = [];
      for (let page = 1; page <= 10; page += 1) {
        const data = await api<{ installations: { id: number }[] }>(token, `/user/installations?per_page=100&page=${page}`);
        ids.push(...data.installations.map((installation) => installation.id));
        if (data.installations.length < 100) break;
      }
      return ids;
    }
  };
};
