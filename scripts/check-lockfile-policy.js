'use strict';

const fs = require('node:fs');
const path = require('node:path');

const lockPath = path.join(__dirname, '..', 'package-lock.json');
const registryHost = 'registry.npmjs.org';
const lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));

if (lock.lockfileVersion !== 3 || !lock.packages || typeof lock.packages !== 'object') {
  throw new Error('Expected an npm package-lock v3 file with a packages map');
}

const packages = Object.entries(lock.packages).filter(([packagePath]) => packagePath !== '');
const failures = [];

for (const [packagePath, metadata] of packages) {
  if (metadata.link === true) {
    failures.push(packagePath + ': linked/workspace package is not permitted by the CI lockfile policy');
  }

  if (typeof metadata.resolved !== 'string') {
    failures.push(packagePath + ': missing resolved tarball URL');
  } else {
    try {
      const resolved = new URL(metadata.resolved);
      if (
        resolved.protocol !== 'https:' ||
        resolved.hostname !== registryHost ||
        resolved.username !== '' ||
        resolved.password !== ''
      ) {
        failures.push(packagePath + ': tarball must come from https://' + registryHost);
      }
    } catch {
      failures.push(packagePath + ': invalid resolved tarball URL');
    }
  }

  if (typeof metadata.integrity !== 'string' || !metadata.integrity.startsWith('sha512-')) {
    failures.push(packagePath + ': missing SHA-512 integrity hash');
  }

  if (metadata.hasInstallScript === true) {
    failures.push(packagePath + ': install lifecycle script requires explicit security review');
  }
}

if (packages.length === 0) {
  failures.push('package-lock contains no locked dependencies');
}

if (failures.length > 0) {
  console.error('Lockfile security policy failed:');
  for (const failure of failures) console.error(' - ' + failure);
  process.exitCode = 1;
} else {
  console.log(
    'Lockfile security policy passed: ' +
    packages.length +
    ' packages use HTTPS npm registry tarballs with SHA-512 integrity and no install lifecycle scripts.'
  );
}
