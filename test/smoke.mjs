// Live smoke test against mostly.so, run from the package folder after `npm run build`:
//   MOSTLY_API_KEY=mst_live_... node test/smoke.mjs
// Creates a draft (scheduled for 2099 at most), a webhook to example.com, and deletes both.
import { createHmac } from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { Mostly } = require('../dist/nodes/Mostly/Mostly.node.js');
const { MostlyTrigger } = require('../dist/nodes/Mostly/MostlyTrigger.node.js');

const KEY = process.env.MOSTLY_API_KEY;
if (!KEY) throw new Error('Set MOSTLY_API_KEY');

async function httpRequestWithAuthentication(_cred, options, apiKey = KEY) {
	const url = new URL(options.url);
	for (const [k, v] of Object.entries(options.qs ?? {})) url.searchParams.set(k, String(v));
	const res = await fetch(url, {
		method: options.method,
		headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
		body: options.body === undefined ? undefined : JSON.stringify(options.body),
	});
	const body = await res.json().catch(() => ({}));
	if (!res.ok) {
		const err = new Error(`HTTP ${res.status}`);
		err.response = { body, status: res.status };
		err.httpCode = String(res.status);
		throw err;
	}
	return body;
}

function context(params, { apiKey } = {}) {
	return {
		getInputData: () => [{ json: {} }],
		getNodeParameter: (name, _i, fallback) => (name in params ? params[name] : fallback),
		getNode: () => ({ name: 'Mostly', type: 'n8n-nodes-mostly.mostly', typeVersion: 1, parameters: {} }),
		continueOnFail: () => false,
		logger: { debug() {} },
		helpers: {
			httpRequestWithAuthentication: (c, o) => httpRequestWithAuthentication(c, o, apiKey ?? KEY),
			returnJsonArray: (x) => (Array.isArray(x) ? x : [x]).map((json) => ({ json })),
			constructExecutionMetaData: (items, { itemData }) => items.map((it) => ({ ...it, pairedItem: itemData })),
		},
	};
}

const node = new Mostly();
const run = async (params) => (await node.execute.call(context(params)))[0].map((i) => i.json);
const ok = (cond, label) => {
	if (!cond) throw new Error(`FAIL: ${label}`);
	console.log(`ok  ${label}`);
};

// Dropdowns
const accounts = await node.methods.loadOptions.getAccounts.call(context({}));
ok(accounts.length > 0, `getAccounts (${accounts.length}, e.g. "${accounts[0]?.name}")`);
const decks = await node.methods.loadOptions.getSlideDecks.call(context({}));
ok(Array.isArray(decks), `getSlideDecks (${decks.length})`);

// Account: Get Many
const accts = await run({ resource: 'account', operation: 'getAll' });
ok(accts.length === accounts.length && accts[0].id, 'account getAll returns one item per account');

// Post: Create (draft)
const created = (
	await run({
		resource: 'post',
		operation: 'create',
		content: 'n8n node smoke test (safe to delete)',
		postTo: 'accounts',
		accountIds: [accounts.find((a) => a.name.startsWith('LinkedIn'))?.value ?? accounts[0].value],
		mode: 'draft',
		additionalFields: { title: 'n8n smoke test' },
	})
)[0];
ok(created.id && created.status === 'DRAFT', `create draft ${created.id}`);

const drafts = await node.methods.loadOptions.getDraftPosts.call(context({}));
ok(drafts.some((d) => d.value === created.id), 'getDraftPosts lists the new draft');

// Post: Get / Get Many
const got = (await run({ resource: 'post', operation: 'get', postId: created.id }))[0];
ok(got.id === created.id, 'get post');
const many = await run({
	resource: 'post',
	operation: 'getAll',
	returnAll: false,
	limit: 3,
	filters: { status: ['DRAFT'], search: 'n8n node smoke test' },
});
ok(many.length >= 1 && many.length <= 3 && many.every((p) => p.status === 'DRAFT'), `getAll with filters (${many.length})`);

// Post: Publish Draft (scheduled far ahead, never goes out)
const published = (
	await run({ resource: 'post', operation: 'publish', postId: created.id, when: 'saved', publishOptions: { scheduledFor: '2099-01-01T09:00:00' } })
)[0];
ok(published.status === 'SCHEDULED' && published.scheduledFor?.startsWith('2099'), `publish → ${published.status} ${published.scheduledFor}`);

// Post: Delete
const deleted = (await run({ resource: 'post', operation: 'delete', postId: created.id }))[0];
ok(deleted.deleted === true, 'delete post');

// Validation and API errors
try {
	await run({ resource: 'post', operation: 'create', content: 'x', postTo: 'platforms', platforms: [], mode: 'draft' });
	ok(false, 'empty targets should throw');
} catch (e) {
	ok(/at least one account or platform/.test(e.message), 'empty targets → clear error');
}
try {
	await run({ resource: 'post', operation: 'get', postId: '00000000-0000-0000-0000-000000000000' });
	ok(false, 'missing post should throw');
} catch (e) {
	ok(e.message && !/^HTTP/.test(e.message), `missing post → "${e.message}"`);
}
try {
	await node.execute.call(context({ resource: 'account', operation: 'getAll' }, { apiKey: 'mst_live_invalid' }));
	ok(false, 'bad key should throw');
} catch (e) {
	ok(Boolean(e.message), `bad key → "${e.message}"`);
}

// Trigger: subscribe, receive a signed delivery, unsubscribe
const trigger = new MostlyTrigger();
const staticData = {};
const webhookUrl = `https://example.com/n8n-smoke-${Date.now()}`;
const hookCtx = {
	...context({ events: ['post.published', 'post.failed'] }),
	getWorkflowStaticData: () => staticData,
	getNodeWebhookUrl: () => webhookUrl,
	getWorkflow: () => ({ name: 'Smoke test' }),
};
ok((await trigger.webhookMethods.default.checkExists.call(hookCtx)) === false, 'checkExists before create');
ok(await trigger.webhookMethods.default.create.call(hookCtx), `create webhook ${staticData.webhookId}`);
ok(Boolean(staticData.webhookSecret), 'secret stored');
ok(await trigger.webhookMethods.default.checkExists.call(hookCtx), 'checkExists after create');

const payload = {
	id: 'evt_test',
	event: 'post.published',
	occurredAt: new Date().toISOString(),
	data: { post: { id: 'post_1', status: 'COMPLETED', results: [] } },
};
const raw = Buffer.from(JSON.stringify(payload));
const sign = (body) => `sha256=${createHmac('sha256', staticData.webhookSecret).update(body).digest('hex')}`;
let status = 200;
const webhookCtx = (signature) => ({
	...hookCtx,
	getRequestObject: () => ({ rawBody: raw }),
	getHeaderData: () => (signature ? { 'x-mostly-signature': signature } : {}),
	getBodyData: () => payload,
	getResponseObject: () => ({ status: (s) => ((status = s), { json() {} }) }),
});
const good = await trigger.webhook.call(webhookCtx(sign(raw)));
const out = good.workflowData?.[0]?.[0]?.json;
ok(out?.event === 'post.published' && out?.id === 'post_1' && out?.deliveryId === 'evt_test', 'signed delivery → workflow item');
const bad = await trigger.webhook.call(webhookCtx('sha256=deadbeef'));
ok(bad.noWebhookResponse === true && status === 401, 'bad signature → 401, no run');

ok(await trigger.webhookMethods.default.delete.call(hookCtx), 'delete webhook');
ok(!staticData.webhookId, 'static data cleared');

console.log('\nAll checks passed.');
