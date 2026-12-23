import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';

import { Postilon } from '../dist/nodes/Postilon/Postilon.node.js';
import {
	PostilonTrigger,
	validSignature,
} from '../dist/nodes/PostilonTrigger/PostilonTrigger.node.js';

// fakeContext is enough of n8n's node context: parameters, and an HTTP helper that records each
// request and answers with the next response, [status, body].
function fakeContext({ params = {}, responses = [], run = 0, binary = {} } = {}) {
	const calls = [];
	const staticData = {};
	return {
		calls,
		staticData,
		getInputData: () => [{ json: {} }],
		getNodeParameter: (name, _i, fallback) => (name in params ? params[name] : fallback),
		getNode: () => ({ id: 'node-1', name: 'Postilon' }),
		getExecutionId: () => 'exec-1',
		evaluateExpression: () => run,
		continueOnFail: () => false,
		getWorkflow: () => ({ name: 'Bounces' }),
		getNodeWebhookUrl: () => ours,
		getWorkflowStaticData: () => staticData,
		helpers: {
			assertBinaryData: (_i, name) => binary[name],
			getBinaryDataBuffer: async (_i, name) => Buffer.from(binary[name].data),
			httpRequestWithAuthentication: async (credentialType, options) => {
				assert.equal(credentialType, 'postilonApi');
				calls.push(options);
				const [statusCode, body] = responses.shift() ?? [200, {}];
				return { statusCode, body };
			},
		},
	};
}

const ours = 'https://n8n.example.com/webhook/abc/webhook';

const send = {
	resource: 'email',
	operation: 'send',
	from: 'Acme <hello@acme.com>',
	to: 'jane@example.com',
	content: 'html',
	subject: 'Shipped',
	html: '<p>Hi</p>',
};

test('send builds the email, with options and attachments', async () => {
	const ctx = fakeContext({
		params: {
			...send,
			to: '"Doe, Jane" <jane@example.com>, bob@example.com',
			options: {
				replyTo: 'help@acme.com',
				scheduledAt: 'in 1 hour',
				tags: { tag: [{ name: 'category', value: 'shipping' }] },
				attachments: 'data',
			},
		},
		binary: { data: { fileName: 'label.pdf', mimeType: 'application/pdf', data: 'pdf' } },
		responses: [[202, { id: 'msg_1', status: 'scheduled' }]],
	});
	const [[item]] = await new Postilon().execute.call(ctx);
	assert.deepEqual(item, {
		json: { id: 'msg_1', status: 'scheduled' },
		pairedItem: { item: 0 },
	});
	const [call] = ctx.calls;
	assert.equal(call.method, 'POST');
	assert.equal(call.url, 'https://api.postilon.com/v1/emails');
	assert.deepEqual(call.body, {
		from: 'Acme <hello@acme.com>',
		to: ['"Doe, Jane" <jane@example.com>', 'bob@example.com'],
		subject: 'Shipped',
		html: '<p>Hi</p>',
		reply_to: ['help@acme.com'],
		scheduled_at: 'in 1 hour',
		tags: [{ name: 'category', value: 'shipping' }],
		attachments: [{ filename: 'label.pdf', content_type: 'application/pdf', content: 'cGRm' }],
	});
});

test('a retry has the same idempotency key; another run of a loop or other content does not', async () => {
	const key = async (options) => {
		const ctx = fakeContext(options);
		await new Postilon().execute.call(ctx);
		return ctx.calls[0].headers['Idempotency-Key'];
	};
	const first = await key({ params: send });
	assert.match(first, /^n8n-exec-1-node-1-0-0-[0-9a-f]{16}$/);
	assert.equal(await key({ params: send }), first);
	assert.notEqual(await key({ params: send, run: 1 }), first);
	assert.notEqual(await key({ params: { ...send, to: 'bob@example.com' } }), first);
});

test('a template takes its variables as JSON text or as an object', async () => {
	const template = { ...send, content: 'template', templateId: 'order-shipped' };
	for (const variables of ['{ "name": "Jane" }', { name: 'Jane' }]) {
		const ctx = fakeContext({ params: { ...template, variables } });
		await new Postilon().execute.call(ctx);
		assert.deepEqual(ctx.calls[0].body, {
			from: 'Acme <hello@acme.com>',
			to: ['jane@example.com'],
			template_id: 'order-shipped',
			variables: { name: 'Jane' },
		});
	}
	const wrong = fakeContext({ params: { ...template, variables: '{ name' } });
	await assert.rejects(new Postilon().execute.call(wrong), /Variables must be a JSON object/);
	assert.equal(wrong.calls.length, 0);
});

test('create or update changes a contact that already exists', async () => {
	const params = {
		resource: 'contact',
		operation: 'upsert',
		email: 'jane+news@example.com',
		fields: { first_name: 'Jane', properties: '{ "plan": "pro" }', segments: 'seg_1, seg_2' },
	};
	const fields = {
		first_name: 'Jane',
		properties: { plan: 'pro' },
		segments: [{ id: 'seg_1' }, { id: 'seg_2' }],
	};
	const created = fakeContext({ params, responses: [[201, { id: 'con_1' }]] });
	await new Postilon().execute.call(created);
	assert.equal(created.calls.length, 1);
	assert.deepEqual(created.calls[0].body, { ...fields, email: 'jane+news@example.com' });

	const updated = fakeContext({
		params,
		responses: [
			[409, { error: { code: 'already_exists' } }],
			[200, { id: 'con_1' }],
		],
	});
	const [[item]] = await new Postilon().execute.call(updated);
	assert.equal(item.json.id, 'con_1');
	assert.equal(updated.calls[1].method, 'PATCH');
	assert.equal(
		updated.calls[1].url,
		'https://api.postilon.com/v1/contacts/jane%2Bnews%40example.com',
	);
	assert.deepEqual(updated.calls[1].body, fields);

	// n8n sends no body for an empty one, which the API refuses.
	const unchanged = fakeContext({
		params: { ...params, fields: {} },
		responses: [
			[409, { error: { code: 'already_exists' } }],
			[200, { id: 'con_1' }],
		],
	});
	const [[same]] = await new Postilon().execute.call(unchanged);
	assert.equal(same.json.id, 'con_1');
	assert.equal(unchanged.calls[1].method, 'GET');
});

test('get many reads page after page, up to the limit', async () => {
	const page = (from, n, has_more) => [
		200,
		{ data: Array.from({ length: n }, (_, k) => ({ id: `msg_${from + k}` })), has_more },
	];
	const params = { resource: 'email', operation: 'getAll', filters: { status: 'bounced' } };
	const all = fakeContext({
		params: { ...params, returnAll: true },
		responses: [page(0, 100, true), page(100, 3, false)],
	});
	assert.equal((await new Postilon().execute.call(all))[0].length, 103);
	assert.deepEqual(all.calls[1].qs, { status: 'bounced', limit: 100, offset: 100 });

	const some = fakeContext({
		params: { ...params, returnAll: false, limit: 2 },
		responses: [page(0, 2, true)],
	});
	assert.equal((await new Postilon().execute.call(some))[0].length, 2);
	assert.equal(some.calls[0].qs.limit, 2);
});

test("an error shows the API's message, and continues when the node is set to", async () => {
	const refusal = [403, { error: { code: 'domain_not_verified', message: 'Verify acme.com.' } }];
	const ctx = fakeContext({ params: send, responses: [refusal] });
	await assert.rejects(new Postilon().execute.call(ctx), /Verify acme\.com\./);

	const goesOn = fakeContext({ params: send, responses: [refusal] });
	goesOn.continueOnFail = () => true;
	const [[item]] = await new Postilon().execute.call(goesOn);
	assert.equal(item.json.error, 'Verify acme.com.');
});

const { checkExists, create, delete: remove } = new PostilonTrigger().webhookMethods.default;

test('the trigger makes its webhook, notices a changed one, and deletes it', async () => {
	const params = { events: ['email.bounced', 'email.complained'] };
	const ctx = fakeContext({ params });
	const answer = async (method, ...responses) => {
		const step = fakeContext({ params, responses });
		step.getWorkflowStaticData = () => ctx.staticData;
		return [await method.call(step), step.calls];
	};

	assert.deepEqual(await answer(checkExists), [false, []]);

	let [ok, calls] = await answer(create, [201, { id: 'wh_1', signing_secret: 'whsec_1' }]);
	assert.equal(ok, true);
	assert.deepEqual(calls[0].body, {
		url: ours,
		description: 'n8n: Bounces',
		subscribed_events: params.events,
	});
	assert.deepEqual(ctx.staticData.webhooks, { [ours]: { id: 'wh_1', secret: 'whsec_1' } });

	const now = (is_active, subscribed_events) => [200, { is_active, subscribed_events }];
	[ok] = await answer(checkExists, now(true, ['email.complained', 'email.bounced']));
	assert.equal(ok, true);
	for (const response of [
		now(true, ['email.bounced']),
		now(false, params.events),
		[404, { error: {} }],
	]) {
		[ok] = await answer(checkExists, response);
		assert.equal(ok, false);
	}

	[, calls] = await answer(create, [200, {}], [201, { id: 'wh_2', signing_secret: 'whsec_2' }]);
	assert.deepEqual(
		calls.map((c) => [c.method, c.url]),
		[
			['DELETE', 'https://api.postilon.com/v1/webhooks/wh_1'],
			['POST', 'https://api.postilon.com/v1/webhooks'],
		],
	);

	[, calls] = await answer(remove, [404, { error: {} }]);
	assert.equal(calls[0].url, 'https://api.postilon.com/v1/webhooks/wh_2');
	assert.deepEqual(ctx.staticData.webhooks, {});
});

test('the trigger passes signed events on and refuses others', async () => {
	const event = { id: 'evt_1', type: 'email.bounced', data: {} };
	const raw = JSON.stringify(event);
	const t = Math.floor(Date.now() / 1000);
	const sign = (secret, at = t) =>
		`t=${at},v1=${createHmac('sha256', secret).update(`${at}.${raw}`).digest('hex')}`;
	const receive = async (signature) => {
		let status = 200;
		const result = await new PostilonTrigger().webhook.call({
			getRequestObject: () => ({
				rawBody: Buffer.from(raw),
				headers: { 'x-postilon-signature': signature },
			}),
			getResponseObject: () => ({ status: (s) => ((status = s), { json: () => {} }) }),
			getWorkflowStaticData: () => ({
				webhooks: {
					test: { id: 'wh_1', secret: 'whsec_1' },
					production: { id: 'wh_2', secret: 'whsec_2' },
				},
			}),
			getBodyData: () => event,
			helpers: { returnJsonArray: (json) => [{ json }] },
		});
		return [status, result];
	};
	assert.deepEqual(await receive(sign('whsec_2')), [200, { workflowData: [[{ json: event }]] }]);
	assert.equal((await receive(sign('whsec_other')))[0], 401);
	assert.equal((await receive(undefined))[0], 401);
	assert.equal(validSignature(raw, sign('whsec_1', t - 600), 'whsec_1'), false);
	assert.equal(validSignature(`${raw} `, sign('whsec_1'), 'whsec_1'), false);
	assert.equal(validSignature(raw, 't=abc,v1=00', 'whsec_1'), false);
});
