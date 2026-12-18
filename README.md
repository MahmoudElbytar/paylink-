# PayLink

Classroom backend for paying bills using a simulated EGP wallet. The Phase 2 stack runs the NestJS API, PostgreSQL, a background worker, and separate ElectroCo, AquaCo and TopUpNet mock services. Do not use real bill references, card data, credentials or money.

## Run locally

From a clone of the private team repository, install Docker with Compose v2, then run:

```sh
docker compose up --build -d --wait
curl --fail http://127.0.0.1:3000/health
```

A healthy result reports the database as `up`. Stop containers with `docker compose down` (no `-v`).
This uses a new default Compose project, `paylink2`, to avoid modifying the older Phase 1 volume.
The backend applies migrations on startup. The OpenAPI document is at
`http://127.0.0.1:3000/openapi.json`. See [deployment and rollback](docs/deployment.md).

## Demo paths

Use OpenAPI to check request and response bodies before calling an endpoint. Register a
synthetic customer with `POST /accounts`, sign in with `POST /auth/login`, and simulate a
top-up with `POST /wallet/topups`. Find a biller with `GET /billers`, check a bill with
`POST /bills/inquiry`, and pay with `POST /payments`. Supply an `Idempotency-Key`
header and reuse it only when retrying the same payment. Follow the payment status with
`GET /payments/{ref}`. TopUpNet sends its callback without a user action.

Compose enables classroom demo mode by default. If you need the local demo admin, sign
in as `demo-admin` with password `paylink-demo-password`. This is a known synthetic
credential, not a personal password. Disable demo login with `DEMO_MODE=0` and never
expose this demo instance to a real payment network or the public internet.

## Checks and hand-in

With Node 22, run `npm ci`, `npm run lint`, `npm run build` and `npm run test:cov -- --runInBand`.
For Postgres-backed tests use a disposable test database, not your demo or Phase 1 data.
The [GitHub handoff](docs/deployment.md#github-and-course-hand-in) explains pull requests, the `final` tag and the PDF.
The [deployment comparison](docs/deployment-comparison.md) distinguishes the classroom setup from hosting options.

Run the local CLI demo with `npm run demo` after the stack is healthy.
It prints the ElectroCo quote and completion, AquaCo refund history, asynchronous TopUpNet
completion, and the resulting wallet balance. See the [eight-minute recording plan](docs/phase2/demo-script.md).

If you received the patch series with this project, start from your existing private clone and use
`git am --3way /path/to/PayLink-Phase2.mbox` on a new branch based on the supplied Phase 1 snapshot.
That imports the real test-first commits. Do not copy the entire ZIP on top and squash it if
you intend to preserve this history. If it conflicts, run `git am --abort` and review the
team's newer changes before trying again. Details and verification results are in [release evidence](docs/phase2/release-evidence.md).
