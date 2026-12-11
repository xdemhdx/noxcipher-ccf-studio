# NoxCipher CCF Studio

A browser-based visual builder for Microsoft Sentinel **Codeless Connector Framework (CCF)** REST API connectors (`RestApiPoller`). Design the ingestion workflow on a canvas, test the API, design the table schema, validate, and export deployment-ready ARM templates and a Content Hub package.

Target domain: `ccf.noxcipher.site` · License: MIT

## Features

| Area | What it does |
|---|---|
| Workflow canvas | Drag-and-drop components (React Flow). Typed connections block incompatible links; missing dependencies are highlighted with one-click fixes. Each node shows status, a config preview, docs, and duplicate/delete actions. |
| Capability registry | `src/registry/ccf.ts` holds every API version, enum, property name and component definition. Components are tagged **Native CCF**, **Azure resource**, **Conceptual** (mapped to a native setting) or **Not supported**. |
| Code generation | Live standalone ARM template + parameters file, Content Hub `mainTemplate.json` + `createUiDefinition.json`, connector definition, connector (polling config), DCR, table, KQL transformation, solution metadata, project file and README. Download as ZIP. |
| Validation | Errors, warnings and info for required fields, auth compatibility, undocumented CCF properties, JSONPath syntax, missing dependencies, table schemas, DCR stream mismatches, template parameter references, ARM structure (JSON Schema/Ajv), pagination rules, KQL transformation limits and credential exposure. |
| Import | ARM templates, Content Hub packages, Azure-Sentinel `*_ccp` files and bare RestApiPoller JSON are rebuilt as nodes. Unknown properties are preserved and merged back on export (round-trip). Literal credentials are removed on import. |
| API playground | Mock API that runs entirely in the browser, an optional self-hosted dev proxy, or direct browser calls. Status/headers/body inspection, event-array detection, pagination stepping, OAuth2/JWT token requests, local JWT decoding and schema generation. |
| OAuth tester | Test client credentials, authorization code (real sign-in popup, plus refresh) and username/password (JwtToken) token endpoints before building the connector. Checks the response against what CCF needs, detects whether the provider wants credentials in the body or a Basic header, and saves a working setup to the workflow as parameter names only. |
| Schema designer | Infer columns from sample events, rename, retype, flatten nested JSON, pick TimeGenerated, preview mapped rows, auto or custom KQL. |
| Project state | Undo/redo, IndexedDB autosave of non-sensitive configuration, project file save/load, six editable demonstration examples. |

### Secrets

- Nodes store only **parameter names** for credentials. Generated templates declare them as `securestring` without defaults and reference them as `[parameters('x')]` (standalone) or `[[parameters('x')]` (Content Hub connector template).
- Playground credentials live in component memory only; they are never written to the store, autosave, exports or templates.
- Autosave and project export run a credential scrubber; the validator raises an error for anything that looks like a credential in headers, query parameters, URLs or preserved properties.

## Documentation

[docs/CCF-Studio-Guide.pdf](docs/CCF-Studio-Guide.pdf) is the full user and deployment guide (source: `docs/guide.html`).

## Requirements

- Node.js 22+ and npm

## Development

```bash
npm install
npm run dev          # Vite dev server on 0.0.0.0:5173 (all interfaces)
npm run proxy        # optional API test proxy on 127.0.0.1:8787 (second terminal)
npm test             # unit tests (generation, validation, import, proxy guards)
npm run typecheck
```

Open `http://<server-ip>:5173`. The dev and preview servers forward `/api/*` to the proxy, so only one port has to be reachable.

### Production preview on a server

```bash
npm run build
npm run preview      # serves dist/ on 0.0.0.0:4173, /api -> proxy
```

`deploy/systemd/` contains units that run both as services:

```bash
npm run build
./deploy/install-services.sh
```

The script fills in the checkout path, the current user and the Node path, then enables both services.

## Deploy to Cloudflare (Workers with static assets)

`wrangler.jsonc` deploys `dist/` as static assets plus a small Worker (`worker/index.js`) that only handles `/api/*`. With Workers Builds connected to this repo:

| Setting | Value |
|---|---|
| Build command | `npm run build` |
| Deploy command | `npx wrangler deploy` |
| Node version | `22` (`.nvmrc`) |

`public/_headers` adds basic security headers. The custom domain `ccf.noxcipher.site` is set on the Worker.

### Playground proxy (optional)

The Worker gives the playground a **Proxy** mode for APIs that block browser calls (CORS). It is off until you add a secret:

```bash
npx wrangler secret put CCF_PROXY_TOKEN   # paste a long random value, e.g. from: openssl rand -hex 32
```

(or Worker > **Settings > Variables and Secrets** > add `CCF_PROXY_TOKEN` as a *Secret*). In the playground choose **Proxy** and paste the token; it stays in memory for the tab.

To give several people their own access, put comma-separated tokens in the secret (`tokenA,tokenB,tokenC`); removing one revokes only that one. Without a valid token every proxy call is refused, so the public site is not an open relay. The proxy blocks localhost, private and metadata addresses, does not follow redirects, strips cookies and never logs requests. **Direct** mode needs no proxy and works for any API that allows CORS.

## Optional dev proxy

`server/proxy.mjs` has no dependencies.

- Binds to `127.0.0.1` by default (`CCF_PROXY_HOST`, `CCF_PROXY_PORT`).
- Requires the `X-CCF-Studio: 1` header, accepts only GET/POST over http(s), and refuses URL-embedded credentials.
- Blocks loopback, private, link-local, CGNAT and metadata destinations (resolved by DNS before the request), and does not follow redirects. Set `CCF_PROXY_ALLOW_PRIVATE=1` to test internal APIs.
- Never logs headers or bodies; only method, origin, path and status.
- Optional `CCF_PROXY_TOKEN` (one token or a comma-separated list): when set, callers must send one of them in `X-CCF-Proxy-Token`.
- Run it only on hosts you control. Anyone who can reach the web server can use it to send requests.

## Using the exported package

`deploy/azuredeploy.json` deploys the custom table, DCR, optional DCE, connector definition and connector:

```bash
az deployment group create -g <resource-group> \
  --template-file deploy/azuredeploy.json \
  --parameters @deploy/azuredeploy.parameters.json
```

`Solutions/<name>/Package/mainTemplate.json` follows the Content Hub layout from the CCF documentation. After installing it, open **Microsoft Sentinel > Data connectors**, fill in the connector page and select **Connect**. The `Data Connectors/<name>_ccp` files match the Azure-Sentinel repository layout used by the packaging tool.

Generated templates have not been deployed by this tool. Validate with arm-ttk and test in a non-production workspace first.

## Architecture

```
src/
  registry/ccf.ts      CCF capability registry (API versions, enums, components, documented keys)
  model/types.ts       project, node and issue types
  engine/
    resolve.ts         graph -> resolved connector, schema + KQL computation
    generate.ts        artifacts (standalone ARM, Content Hub, CCF JSON, DCR, table, KQL)
    arm.ts             ARM expression markers and nested-template escaping ([[ ... ])
    validate.ts        validation engine (Ajv JSON Schema + rules)
    import.ts          ARM / CCF import with round-trip preservation (Zod project schema)
    jsonpath.ts        JSONPath subset: parse, evaluate, event-array detection
    schemaInfer.ts     Log Analytics schema inference
    secrets.ts         credential detection and scrubbing
    mockApi.ts, jwt.ts, layout.ts, zip.ts
  store/               Zustand store (undo/redo), IndexedDB autosave, derived generation
  ui/                  React components (canvas, palette, inspector, panels, playground, schema designer)
  examples/            demonstration templates
server/proxy.mjs       optional dev proxy (Node)
server/edgeProxy.js    same proxy for the Cloudflare Worker
worker/index.js        Worker entry: /api/* -> proxy, everything else -> static assets
tests/                 Vitest suites
```

To support a new CCF capability, add it to `src/registry/ccf.ts` (and `DOCUMENTED_KEYS`), then map it in `engine/generate.ts` and `engine/import.ts`.

## Sources

- [RestApiPoller data connector reference](https://learn.microsoft.com/azure/sentinel/data-connector-connection-rules-reference)
- [Create a codeless connector](https://learn.microsoft.com/azure/sentinel/create-codeless-connector)
- [Data connector definitions reference](https://learn.microsoft.com/azure/sentinel/data-connector-ui-definitions-reference)
- [Azure-Sentinel solutions](https://github.com/Azure/Azure-Sentinel/tree/master/Solutions)

All demo data is synthetic and uses `contoso.example` names and documentation IP ranges.

## Browser smoke test (optional)

`scripts/smoke-e2e.mjs` drives the running app with Playwright (canvas, undo/redo, drag-and-drop, examples, playground, pagination, JWT, schema designer, import, ZIP export, autosave). Playwright is not a project dependency; see the header of the script.
