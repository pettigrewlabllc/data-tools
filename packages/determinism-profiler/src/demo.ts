import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { profile } from './profile.js';
import { renderTerminal } from './report/terminal.js';
import { headline } from './report/words.js';

/**
 * --demo: a small SQL analysis with a tie in a ranking, profiled, then fixed with one line and profiled
 * again. Needs no Python and no data of your own. Copy for the frames lives here so it ships with the CLI.
 */
const LOAD = `CREATE TABLE players AS
SELECT i AS player_id, i % 4 AS team, (i % 3) * 10 AS score
FROM range(4000) t(i);
`;
const ARRIVE = `-- Rows arrive in a different order each run, like a parallel scan or a paged API.
CREATE TABLE arrivals AS
SELECT * FROM players ORDER BY random();
`;
const top = (orderBy: string) => `-- The best player on each team. Lots of players share the top score.
CREATE TABLE top_per_team AS
SELECT team, player_id, score
FROM (
  SELECT team, player_id, score,
         ROW_NUMBER() OVER (PARTITION BY team ORDER BY ${orderBy}) AS rn
  FROM arrivals
)
WHERE rn = 1;
`;
const REPORT = `SELECT team, player_id FROM top_per_team ORDER BY team;
`;

function write(dir: string, orderBy: string) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, '01_players.sql'), LOAD);
  writeFileSync(join(dir, '02_arrivals.sql'), ARRIVE);
  writeFileSync(join(dir, '03_top_per_team.sql'), top(orderBy));
  writeFileSync(join(dir, '04_report.sql'), REPORT);
}

export async function runDemo(color: boolean): Promise<string> {
  const root = mkdtempSync(join(tmpdir(), 'determinism-profiler-demo-'));
  const before = join(root, 'demo');
  const after = join(root, 'demo-fixed');
  const c = (code: string, s: string) => (color ? `\u001b[${code}m${s}\u001b[0m` : s);
  try {
    write(before, 'score DESC');
    const first = await profile(before, { runs: 3 });
    write(after, 'score DESC, player_id');
    const second = await profile(after, { runs: 3 });
    return [
      '',
      'A four-step SQL analysis: load 4,000 players, take them in the order they arrive, pick the best player on each team, report it. Lots of players share the top score.',
      renderTerminal(first.report, color),
      'The fix is one line in 03_top_per_team.sql, a tiebreaker:',
      '',
      c('31', '-         ROW_NUMBER() OVER (PARTITION BY team ORDER BY score DESC) AS rn'),
      c('32', '+         ROW_NUMBER() OVER (PARTITION BY team ORDER BY score DESC, player_id) AS rn'),
      '',
      `Run it again: ${c('1', headline(second.report))}`,
      '',
      'Now try it on your own: determinism-profiler analysis.ipynb (or a folder of .sql files, or a dbt project).',
      '',
    ].join('\n');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
