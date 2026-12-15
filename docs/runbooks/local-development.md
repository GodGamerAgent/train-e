# Local development runbook

## Setup and configuration

Install Node.js and npm using the versions in the [README](../../README.md), then run `npm ci` in the repository root. Run `npm run dev` and visit the [component preview](http://localhost:3000/dev/components). The preview uses source-controlled fixtures and needs no credentials. For account workflows, follow the [local authentication runbook](local-auth.md).

| Setting | Purpose |
| --- | --- |
| `NODE_ENV` | Set by Next.js for its commands. Development exposes the local preview. `npm run build` and `npm start` use production behavior. |
| `NEXT_TELEMETRY_DISABLED` | Set to `1` if you want to opt out of [Next.js telemetry](https://nextjs.org/telemetry). |
| `PLAYWRIGHT_BROWSERS_PATH` | Optional custom browser cache. If set, use the same value for browser installation and test commands. See [Playwright browser management](https://playwright.dev/docs/browsers#managing-browser-binaries). |

## Build and verify

- Run `npm run lint`, `npm run typecheck`, and `npm run build` from the repository root.
- Run `npx playwright install chromium --only-shell` once, then `npm test`. Playwright uses this checkout’s Next.js development server on port `3000` or starts one when needed. See the [manual check](../features/component-preview.md#manual-verification) for interaction details.
- To smoke-test the production build, run `npm start -- --port 3001`. Open [the home route](http://localhost:3001/) and expect HTTP 200. Open [the preview route](http://localhost:3001/dev/components) and expect HTTP 404.

## Troubleshooting

- If installation cannot reach the public npm registry, restore registry access and rerun `npm ci`. If Playwright reports a missing browser executable, rerun the browser install using the same browser cache as the test command.
- If port `3000` is occupied by a different app, release the port before running the browser checks or using the local authentication links.
- If the component preview returns 404, check that you are using the development server. If generated types are stale, stop the development server, run `npm run typecheck`, and restart it.

The pilot deployment and its backup and restore procedures are planned for Step 17. Local auth data is described in the [local authentication runbook](local-auth.md).
