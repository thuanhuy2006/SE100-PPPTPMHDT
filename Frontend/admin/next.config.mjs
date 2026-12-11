import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function loadRootPublicEnv() {
  const publicEnv = {};
  try {
    const dir = path.dirname(fileURLToPath(import.meta.url));
    const rootEnvPath = path.resolve(dir, '../../.env');
    if (!fs.existsSync(rootEnvPath)) return publicEnv;

    const raw = fs.readFileSync(rootEnvPath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx <= 0) continue;

      const key = trimmed.slice(0, eqIdx).trim();
      if (!key.startsWith('NEXT_PUBLIC_')) continue;

      let value = trimmed.slice(eqIdx + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }

      if (process.env[key] === undefined) {
        publicEnv[key] = value;
      }
    }
  } catch {
    // Ignore missing/unreadable root .env
  }
  return publicEnv;
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  env: loadRootPublicEnv(),
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: '**',
      },
    ],
  },
};

export default nextConfig;
