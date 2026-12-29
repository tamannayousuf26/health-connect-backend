import { execSync } from 'node:child_process';

// apply the migrations to the test database before the tests start
export default function setup({ config }) {
  const { DATABASE_URL, DIRECT_URL } = config.env;
  execSync('npx prisma migrate deploy', {
    env: { ...process.env, DATABASE_URL, DIRECT_URL },
    stdio: 'pipe',
  });
}
