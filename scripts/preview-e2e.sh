#!/bin/bash
# Run preview server for e2e tests
# Environment variables should be set by Playwright webServer env option

echo "Starting preview with test environment..."
echo "DATABASE_URL: $DATABASE_URL"
echo "ADMIN_USER: $ADMIN_USER"
echo "E2E_TEST: $E2E_TEST"

# Apply database migrations (non-interactive; `drizzle-kit push` requires a TTY
# for its confirmation prompt, which fails under Playwright's webServer)
echo "Running database migrations..."
bunx drizzle-kit migrate

# Run preview
exec bun run preview