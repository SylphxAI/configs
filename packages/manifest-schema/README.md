# @sylphx/manifest-schema

Canonical JSON Schema (Draft 2020-12) for `sylphx.toml` Hosting Manifest V2 (`version = "2"`), matching `SylphxAI/sylphx` `crates/sylphx-manifest` (`ManifestV2`).

## Editor / Taplo Usage

Add a schema directive at the top of `sylphx.toml`:

```toml
#:schema https://raw.githubusercontent.com/SylphxAI/configs/main/packages/manifest-schema/sylphx-manifest-v2.schema.json

version = "2"

[services.web]
port = 3000
min_instances = 0
max_instances = 4

[[routes]]
prefix = "/"
service = "web"
```

## Package Usage

```bash
bun add -D @sylphx/manifest-schema
```

```ts
import schema from '@sylphx/manifest-schema'
```

## Five Orthogonal V2 Primitives

1. `[services.<name>]` — Internal-by-default compute/static workloads + pure transport `delivery` (`"buffered"` | `"direct"`).
2. `[[domains]]` — Unique per-hostname edge policy + `trusted_proxy` (never `*.sylphx.app`).
3. `[[routes]]` — Sole public HTTP exposure and routing truth (`service` | `bucket` | `redirect`).
4. `[network]` — Generated `*.sylphx.app` host policy (`enabled` | `disabled`).
5. `[protection]` — Orthogonal Deployment Protection (`scope` × `methods` × `trusted_sources`).
