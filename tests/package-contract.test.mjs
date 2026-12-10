import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'

const rootPackage = JSON.parse(readFileSync('package.json', 'utf8'))
const tsconfigPackage = JSON.parse(readFileSync('packages/tsconfig/package.json', 'utf8'))
const biomePackage = JSON.parse(readFileSync('packages/biome-config/package.json', 'utf8'))
const manifestSchemaPackage = JSON.parse(
	readFileSync('packages/manifest-schema/package.json', 'utf8')
)
const manifestSchema = JSON.parse(
	readFileSync('packages/manifest-schema/sylphx-manifest-v2.schema.json', 'utf8')
)

assert.deepEqual(rootPackage.workspaces, ['packages/*'])
assert.equal(tsconfigPackage.name, '@sylphx/tsconfig')
assert.equal(biomePackage.name, '@sylphx/biome-config')
assert.equal(manifestSchemaPackage.name, '@sylphx/manifest-schema')
assert.ok(existsSync('packages/tsconfig/README.md'))
assert.ok(existsSync('packages/biome-config/README.md'))
assert.ok(existsSync('packages/manifest-schema/README.md'))

for (const target of Object.values(manifestSchemaPackage.exports)) {
	assert.ok(
		existsSync(`packages/manifest-schema/${target.replace(/^\.\//, '')}`),
		`missing export target ${target}`
	)
}

assert.equal(manifestSchema.$schema, 'https://json-schema.org/draft/2020-12/schema')
assert.equal(manifestSchema.additionalProperties, false)
assert.deepEqual(manifestSchema.required, ['version'])

// Verify every internal $ref resolves to an existing $defs entry.
function assertRefsResolve(node) {
	if (!node || typeof node !== 'object') return
	if (Array.isArray(node)) {
		for (const item of node) assertRefsResolve(item)
		return
	}
	if (typeof node.$ref === 'string') {
		assert.ok(node.$ref.startsWith('#/$defs/'), `unexpected ref ${node.$ref}`)
		const defName = node.$ref.slice('#/$defs/'.length)
		assert.ok(Object.hasOwn(manifestSchema.$defs, defName), `unresolved $ref ${node.$ref}`)
	}
	for (const value of Object.values(node)) {
		assertRefsResolve(value)
	}
}
assertRefsResolve(manifestSchema)

// Lightweight Draft 2020-12 evaluator for contract self-testing (zero external deps).
function matchesType(value, type) {
	if (Array.isArray(type)) return type.some((t) => matchesType(value, t))
	if (type === 'null') return value === null
	if (type === 'array') return Array.isArray(value)
	if (type === 'object') return value !== null && typeof value === 'object' && !Array.isArray(value)
	if (type === 'integer') return typeof value === 'number' && Number.isInteger(value)
	if (type === 'number') return typeof value === 'number' && Number.isFinite(value)
	return typeof value === type
}

function validate(schema, value, root = manifestSchema) {
	if (schema === true) return true
	if (schema === false) return false
	if (schema.$ref) {
		const defName = schema.$ref.slice('#/$defs/'.length)
		return validate(root.$defs[defName], value, root)
	}
	if (schema.type !== undefined && !matchesType(value, schema.type)) return false
	if (schema.const !== undefined && value !== schema.const) return false
	if (schema.enum !== undefined && !schema.enum.includes(value)) return false

	if (typeof value === 'string') {
		if (schema.minLength !== undefined && value.length < schema.minLength) return false
		if (schema.maxLength !== undefined && value.length > schema.maxLength) return false
		if (schema.pattern !== undefined && !new RegExp(schema.pattern).test(value)) return false
	}

	if (typeof value === 'number') {
		if (schema.minimum !== undefined && value < schema.minimum) return false
		if (schema.maximum !== undefined && value > schema.maximum) return false
		if (schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum) return false
	}

	if (Array.isArray(value)) {
		if (schema.minItems !== undefined && value.length < schema.minItems) return false
		if (schema.uniqueItems) {
			const serialized = value.map((item) => JSON.stringify(item))
			if (new Set(serialized).size !== serialized.length) return false
		}
		if (schema.items !== undefined) {
			for (const item of value) {
				if (!validate(schema.items, item, root)) return false
			}
		}
	}

	if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
		const keys = Object.keys(value)
		if (schema.minProperties !== undefined && keys.length < schema.minProperties) return false
		if (schema.required !== undefined) {
			for (const req of schema.required) {
				if (!Object.hasOwn(value, req)) return false
			}
		}
		if (schema.propertyNames !== undefined) {
			for (const key of keys) {
				if (!validate(schema.propertyNames, key, root)) return false
			}
		}
		const props = schema.properties ?? {}
		for (const [key, propSchema] of Object.entries(props)) {
			if (Object.hasOwn(value, key) && !validate(propSchema, value[key], root)) return false
		}
		if (schema.additionalProperties !== undefined) {
			for (const key of keys) {
				if (Object.hasOwn(props, key)) continue
				if (schema.additionalProperties === false) return false
				if (!validate(schema.additionalProperties, value[key], root)) return false
			}
		}
	}

	if (schema.allOf && !schema.allOf.every((sub) => validate(sub, value, root))) return false
	if (schema.anyOf && !schema.anyOf.some((sub) => validate(sub, value, root))) return false
	if (schema.oneOf && schema.oneOf.filter((sub) => validate(sub, value, root)).length !== 1) {
		return false
	}
	if (schema.not && validate(schema.not, value, root)) return false
	if (schema.if && validate(schema.if, value, root)) {
		if (schema.then && !validate(schema.then, value, root)) return false
	} else if (schema.if && schema.else) {
		if (!validate(schema.else, value, root)) return false
	}

	return true
}

// Valid V2 manifests must pass.
const validManifests = [
	{
		version: '2',
		services: {
			web: {
				port: 3000,
				min_instances: 0,
				max_instances: 4,
				env_isolation: 'strict',
				env: ['SYLPHX_API_KEY'],
			},
		},
		domains: [
			{
				hostname: 'app.example.test',
				aliases: ['www.app.example.test'],
				www_redirect: 'apex',
				strip_ad_query_paths: ['/', '/pricing'],
			},
		],
		routes: [{ prefix: '/', service: 'web' }],
	},
	{
		version: '2',
		network: { generated_host: 'disabled' },
		services: {
			gateway: {
				command: '/usr/local/bin/ai-server',
				port: 3000,
				instance_type: 'xlarge',
				min_instances: 2,
				max_instances: 40,
				delivery: 'direct',
				termination_grace_seconds: 660,
				cpu_limit: 2,
				scheduling: 'non-preempting',
				env_authority: 'exact',
				internal_endpoints: [{ name: 'metrics-internal', target_port: 9090 }],
			},
			worker: {
				port: 8080,
				instances: 1,
				connect: ['gateway'],
				cpu_limit: '500m',
			},
		},
		domains: [
			{
				hostname: 'api.example.test',
				cache: 'origin',
				trusted_proxy: 'cloudflare',
			},
			{
				hostname: 'cdn.example.test',
				trusted_proxy: {
					cidrs: ['10.0.0.0/8'],
					header: 'X-Forwarded-For',
					proxy_protocol: 'v2',
				},
			},
		],
		routes: [
			{ host: 'api.example.test', prefix: '/v1', rewrite_prefix: '/', service: 'gateway' },
			{ host: 'cdn.example.test', prefix: '/assets', bucket: 'public-assets' },
			{
				host: 'api.example.test',
				exact: '/old',
				redirect: { to: 'https://api.example.test/v1', status: 308, keep_path: false },
			},
		],
		protection: {
			scope: 'non_production',
			methods: ['org_member', 'allowlist_cidrs'],
			allowlist_cidrs: ['203.0.113.0/24'],
			trusted_sources: [
				{ type: 'self', from_env: 'staging', to_env: 'production' },
				{ type: 'org_project', project: 'console', from_env: 'production', to_env: 'staging' },
				{
					type: 'external_oidc',
					issuer: 'https://token.actions.githubusercontent.com',
					audience: 'sylphx',
					claims: { repository: 'SylphxAI/configs' },
				},
			],
		},
		environments: {
			development: {
				services: {
					gateway: { min_instances: 0, delivery: 'buffered' },
				},
				network: { generated_host: 'enabled' },
			},
		},
	},
]

for (const [idx, manifest] of validManifests.entries()) {
	assert.equal(validate(manifestSchema, manifest), true, `valid manifest #${idx} failed schema`)
}

// Legacy V1 and invalid V2 payloads must be rejected.
const invalidManifests = [
	['legacy version 1', { version: '1', services: {} }],
	['legacy services array', { version: '2', services: [{ name: 'api' }] }],
	['legacy public_networking', { version: '2', services: { api: { public_networking: true } } }],
	['legacy direct_ingress', { version: '2', services: { api: { direct_ingress: true } } }],
	['legacy protected_ingress', { version: '2', services: { api: { protected_ingress: true } } }],
	['legacy domain.service', { version: '2', domains: [{ hostname: 'a.test', service: 'api' }] }],
	['legacy storage_mounts', { version: '2', storage_mounts: [] }],
	[
		'direct delivery without warm floor',
		{ version: '2', services: { api: { delivery: 'direct', min_instances: 0 } } },
	],
	['strict env without env list', { version: '2', services: { api: { env_isolation: 'strict' } } }],
	[
		'route with both host and hosts',
		{ version: '2', routes: [{ host: 'a.test', hosts: ['b.test'], prefix: '/', service: 'api' }] },
	],
	['route without target', { version: '2', routes: [{ prefix: '/' }] }],
	['route without matcher', { version: '2', routes: [{ service: 'api' }] }],
	[
		'route rewrite_prefix on root',
		{ version: '2', routes: [{ prefix: '/', rewrite_prefix: '/v1', service: 'api' }] },
	],
	['bucket route without host', { version: '2', routes: [{ prefix: '/assets', bucket: 'media' }] }],
	[
		'invalid redirect status',
		{
			version: '2',
			routes: [{ prefix: '/old', redirect: { to: 'https://example.test', status: 303 } }],
		},
	],
	['unknown environment name', { version: '2', environments: { qa: {} } }],
]

for (const [label, payload] of invalidManifests) {
	assert.equal(
		validate(manifestSchema, payload),
		false,
		`invalid payload MUST be rejected: ${label}`
	)
}

console.log('shared config package contract ok')
