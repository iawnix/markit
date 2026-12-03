import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { generateNotices } from '../scripts/notices.mjs';

let root;
beforeEach(async () => { root = await mkdtemp(path.join(tmpdir(), 'markit-notices-test-')); });
afterEach(async () => {
  const relative = path.relative(tmpdir(), root);
  if (relative.startsWith('..') || path.isAbsolute(relative) || !path.basename(root).startsWith('markit-notices-test-')) {
    throw new Error('Unsafe notices test cleanup path.');
  }
  await rm(root, { recursive: true, force: true });
});

async function fixtureFile(relative, text) {
  const filename = path.join(root, relative);
  await mkdir(path.dirname(filename), { recursive: true });
  await writeFile(filename, text, 'utf8');
}

describe('third-party notices generator', () => {
  it('keeps conflicting license declarations distinct and verifies bundled component source', async () => {
    const hash = text => createHash('sha256').update(text).digest('hex');
    await fixtureFile('package.json', JSON.stringify({ name: 'markit', version: '1.0.0' }));
    await fixtureFile('package-lock.json', JSON.stringify({ packages: { 'node_modules/component': { version: '2.0.0' } } }));
    await fixtureFile('node_modules/component/package.json', JSON.stringify({ name: 'component', version: '2.0.0', license: 'CPAL-1.0 OR AGPL-1.0' }));
    await fixtureFile('node_modules/component/index.js', 'original runtime');
    await fixtureFile('resources/native-licenses/component-LICENSE.txt', 'original full license');
    await fixtureFile('resources/source-archives/component.tar.gz', 'original source archive');
    await fixtureFile('resources/native-licenses/component-provenance.json', JSON.stringify({
      schemaVersion: 1,
      package: 'component',
      packageVersion: '2.0.0',
      sourceLicenseDeclaration: 'CPAL 1 or later OR AGPL 3 or later',
      selectedLicense: 'CPAL-1.0',
      licenseMetadataNote: 'Package metadata differs from source license.',
      files: [{ file: 'component-LICENSE.txt', sha256: hash('original full license') }],
      sourceArchive: { path: 'resources/source-archives/component.tar.gz', sha256: hash('original source archive') },
      installedFiles: [{ file: 'index.js', sha256: hash('original runtime') }],
    }));
    await generateNotices(root);
    const manifest = JSON.parse(await readFile(path.join(root, 'resources/THIRD_PARTY_DEPENDENCIES.json'), 'utf8'));
    const component = manifest.packages.find(item => item.name === 'component');
    expect(component.license).toBe('CPAL-1.0 OR AGPL-1.0');
    expect(component.sourceLicenseDeclaration).toBe('CPAL 1 or later OR AGPL 3 or later');
    expect(component.distributionLicense).toBe('CPAL-1.0');
    expect(component.warnings).toContain('Package metadata differs from source license.');
    await fixtureFile('resources/source-archives/component.tar.gz', 'changed source archive');
    await expect(generateNotices(root)).rejects.toThrow('Supplemental source archive differs');
    await fixtureFile('resources/source-archives/component.tar.gz', 'original source archive');
    await fixtureFile('node_modules/component/index.js', 'changed runtime');
    await expect(generateNotices(root)).rejects.toThrow('Installed file differs');
  });

  it('collects installed production license texts and flags undeclared licenses without substituting defaults', async () => {
    await fixtureFile('package.json', JSON.stringify({ name: 'markit', productName: 'Markit', version: '0.4.29' }));
    await fixtureFile('package-lock.json', JSON.stringify({
      packages: {
        '': { version: '0.4.29' },
        'node_modules/runtime-a': { version: '1.0.0' },
        'node_modules/unlicensed': { version: '2.0.0' },
        'node_modules/optional-other-platform': { version: '3.0.0', optional: true },
        'node_modules/dev-only': { version: '4.0.0', dev: true },
      },
    }));
    await fixtureFile('node_modules/runtime-a/package.json', JSON.stringify({ name: 'runtime-a', version: '1.0.0', license: 'MIT', repository: { url: 'https://example.invalid/runtime-a' } }));
    await fixtureFile('node_modules/runtime-a/LICENSE', 'Original runtime-a copyright and permission text.\n');
    await fixtureFile('node_modules/unlicensed/package.json', JSON.stringify({ name: 'unlicensed', version: '2.0.0' }));
    await fixtureFile('node_modules/dev-only/package.json', JSON.stringify({ name: 'dev-only', version: '4.0.0', license: 'MIT' }));
    await fixtureFile('node_modules/dev-only/LICENSE', 'Development-only text that must not appear.');
    await fixtureFile('resources/ThirdPartyNotices.md', 'Authored source notice must stay unchanged.');
    const result = await generateNotices(root);
    expect(result.packages).toBe(2);
    expect(result.licenseFiles).toBe(1);
    const output = await readFile(path.join(root, 'resources', 'THIRD_PARTY_LICENSES.txt'), 'utf8');
    expect(output).toContain('Original runtime-a copyright and permission text.\n');
    expect(output).not.toContain('Development-only text');
    const manifest = JSON.parse(await readFile(path.join(root, 'resources', 'THIRD_PARTY_DEPENDENCIES.json'), 'utf8'));
    expect(manifest.packages.find(item => item.name === 'unlicensed').license).toBe('UNDECLARED');
    expect(manifest.omittedOptionalPackages).toHaveLength(1);
    expect(await readFile(path.join(root, 'resources', 'ThirdPartyNotices.md'), 'utf8')).toBe('Authored source notice must stay unchanged.');
  });
});
