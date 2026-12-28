import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const scriptPath = fileURLToPath(new URL('../scripts/prepare-release-artifact.mjs', import.meta.url));
const fixturePaths = [];

afterEach(() => {
  for (const fixturePath of fixturePaths.splice(0)) {
    rmSync(fixturePath, { recursive: true, force: true });
  }
});

describe('release artifact preparation', () => {
  it.each(['annotated', 'lightweight'])('reuses an existing %s tag on the release commit', (tagType) => {
    const fixture = createFixture(tagType);
    const result = fixture.run();

    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('should_release=true');
    expect(result.stdout).toContain('create_tag=false');
    expect(result.stdout).toContain('will be reused');
  });

  it.each(['annotated', 'lightweight'])('rejects an existing %s tag on a different commit', (tagType) => {
    const fixture = createFixture(tagType, true);
    const result = fixture.run();

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('already points to');
    expect(result.stdout).not.toContain('should_release=true');
  });

  it('creates a tag when the release version has no remote tag', () => {
    const result = createFixture().run();

    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('should_release=true');
    expect(result.stdout).toContain('create_tag=true');
  });

  it('does not release an unchanged version', () => {
    const fixture = createFixture();
    const result = fixture.run({ before: fixture.currentSha });

    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('should_release=false');
    expect(result.stdout).toContain('create_tag=false');
  });

  it('keeps tag-triggered releases enabled', () => {
    const result = createFixture('annotated').run({ eventName: 'push', refType: 'tag', refName: 'v0.2.1' });

    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain('should_release=true');
    expect(result.stdout).toContain('create_tag=false');
  });

  it('fails closed when the remote cannot be queried', () => {
    const fixture = createFixture();
    fixture.git('remote', 'set-url', 'origin', join(fixture.path, 'missing-remote'));
    const result = fixture.run();

    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('Could not check whether release tag');
    expect(result.stdout).not.toContain('should_release=true');
  });
});

function createFixture(tagType, tagPreviousCommit = false) {
  const path = mkdtempSync(join(tmpdir(), 'tabcat-release-test-'));
  fixturePaths.push(path);
  const git = (...args) => execFileSync('git', args, { cwd: path, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  git('init');
  git('config', 'user.name', 'Release test');
  git('config', 'user.email', 'release-test@example.invalid');
  git('config', 'commit.gpgsign', 'false');
  git('config', 'tag.gpgsign', 'false');
  git('remote', 'add', 'origin', path);
  writeFileSync(join(path, 'package.json'), JSON.stringify({ version: '0.2.0' }));
  git('add', 'package.json');
  git('commit', '-m', 'previous version');
  const beforeSha = git('rev-parse', 'HEAD');
  writeFileSync(join(path, 'package.json'), JSON.stringify({ version: '0.2.1' }));
  git('commit', '-am', 'release version');
  const currentSha = git('rev-parse', 'HEAD');

  if (tagType) {
    const targetSha = tagPreviousCommit ? beforeSha : currentSha;
    if (tagType === 'annotated') {
      git('tag', '-a', 'v0.2.1', '-m', 'release', targetSha);
    } else {
      git('tag', 'v0.2.1', targetSha);
    }
  }

  return {
    currentSha,
    git,
    path,
    run({ before = beforeSha, eventName = 'push', refType = 'branch', refName = 'main' } = {}) {
      const eventPath = join(path, 'event.json');
      writeFileSync(eventPath, JSON.stringify({ before }));
      return spawnSync(process.execPath, [scriptPath], {
        cwd: path,
        encoding: 'utf8',
        env: {
          ...process.env,
          GITHUB_EVENT_NAME: eventName,
          GITHUB_EVENT_PATH: eventPath,
          GITHUB_REF_TYPE: refType,
          GITHUB_REF_NAME: refName,
          GITHUB_SHA: currentSha,
          GITHUB_OUTPUT: '',
        },
      });
    },
  };
}
