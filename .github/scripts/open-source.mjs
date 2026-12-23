// Refreshes the pull request list in the "Open source" section of README.md.
// Run by .github/workflows/open-source.yml.

import { readFile, writeFile } from "node:fs/promises";

const USER = process.env.GITHUB_REPOSITORY_OWNER;
const DAYS = 30; // how far back "Last month" goes
const MAX_ROWS = 6; // the "View all" button leads to the rest

// Public pull requests to other people's repositories.
const search = new URLSearchParams({
  q: `is:pr is:public author:${USER} -user:${USER}`,
  sort: "updated",
  per_page: "100",
});
const response = await fetch(`https://api.github.com/search/issues?${search}`, {
  headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` },
});
if (!response.ok) {
  throw new Error(`GitHub search failed: ${response.status} ${await response.text()}`);
}
const { items, incomplete_results: incomplete } = await response.json();

const pulls = items
  .filter((pull) => pull.state === "open" || pull.pull_request.merged_at) // skip the ones closed without merging
  .map((pull) => ({
    repo: pull.repository_url.replace("https://api.github.com/repos/", ""),
    number: pull.number,
    title: pull.title,
    date: Date.parse(pull.pull_request.merged_at ?? pull.created_at),
  }))
  .sort((a, b) => b.date - a.date);
if (incomplete || pulls.length === 0) {
  throw new Error("GitHub search came back incomplete, so README.md stays as it was");
}

// Opened or merged in the last month. After a quiet month, the latest ones.
const since = Date.now() - DAYS * 24 * 60 * 60 * 1000;
const lastMonth = pulls.filter((pull) => pull.date >= since);
const shown = (lastMonth.length > 0 ? lastMonth : pulls).slice(0, MAX_ROWS);

// Keeps `code` in a title as code and shows everything else as plain text.
const escapeMarkdown = (text) =>
  text
    .split(/(`[^`]+`)/)
    .map((part, i) => (i % 2 ? part : part.replace(/[\\`*_~<>&[\]]/g, "\\$&")))
    .join("")
    .replaceAll("|", "\\|");

const row = ({ repo, number, title }) => {
  const badge = `https://img.shields.io/github/pulls/detail/state/${repo}/${number}?label=%23${number}&style=flat-square`;
  return `| [**${escapeMarkdown(repo)}**](https://github.com/${repo}) | ${escapeMarkdown(title)} | [![#${number}](${badge})](https://github.com/${repo}/pull/${number}) |`;
};

// Keeps the PR column as wide as its badges, which shrink to a few pixels on phones otherwise.
const pad = "&nbsp;".repeat(11);

const section = [
  lastMonth.length > 0 ? "Last month" : "Latest",
  "",
  `| Repository | Contribution | ${pad}PR${pad} |`,
  "|:--|:--|:--:|",
  ...shown.map(row),
].join("\n");

const readme = await readFile("README.md", "utf8");
const markers = /(<!-- open-source:start.*?-->)[\s\S]*?(<!-- open-source:end -->)/;
if (!markers.test(readme)) {
  throw new Error("The open-source markers are missing from README.md");
}
await writeFile("README.md", readme.replace(markers, (_, start, end) => `${start}\n\n${section}\n\n${end}`));
