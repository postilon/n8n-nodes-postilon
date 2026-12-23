import { createHmac, timingSafeEqual } from 'crypto';
import {
	NodeConnectionTypes,
	type IDataObject,
	type IHookFunctions,
	type INodeType,
	type INodeTypeDescription,
	type IWebhookFunctions,
	type IWebhookResponseData,
} from 'n8n-workflow';
import { p, postilonRequest } from '../Postilon/transport';

const EVENTS: Array<[string, string]> = [
	['contact.created', 'Contact Created'],
	['contact.deleted', 'Contact Deleted'],
	['contact.updated', 'Contact Updated'],
	['email.bounced', 'Email Bounced'],
	['email.clicked', 'Email Clicked'],
	['email.complained', 'Email Complained'],
	['email.delivered', 'Email Delivered'],
	['email.delivery_delayed', 'Email Delivery Delayed'],
	['email.failed', 'Email Failed'],
	['email.opened', 'Email Opened'],
	['email.received', 'Email Received'],
	['email.sent', 'Email Sent'],
	['inbox.email.received', 'Inbox Email Received'],
	['inbox.email.sent', 'Inbox Email Sent'],
	['inbox.thread.assigned', 'Inbox Thread Assigned'],
	['inbox.thread.created', 'Inbox Thread Created'],
	['suppression.added', 'Suppression Added'],
	['suppression.removed', 'Suppression Removed'],
];

// The webhooks this node made, by URL: n8n's test URL and the production URL each have one.
interface StaticData {
	webhooks?: Record<string, { id: string; secret: string }>;
}

// Signatures older than this are refused, which stops replays.
const TOLERANCE_SECONDS = 300;

export class PostilonTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Postilon Trigger',
		name: 'postilonTrigger',
		icon: { light: 'file:../../icons/postilon.svg', dark: 'file:../../icons/postilon.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["events"].join(", ")}}',
		description: 'Starts the workflow when something happens to an email, a contact or an inbox',
		defaults: { name: 'Postilon Trigger' },
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'postilonApi', required: true }],
		webhooks: [
			{ name: 'default', httpMethod: 'POST', responseMode: 'onReceived', path: 'webhook' },
		],
		properties: [
			{
				displayName:
					'Needs an API key that may change webhooks: full access, or custom permissions with Webhooks: write',
				name: 'notice',
				type: 'notice',
				default: '',
			},
			{
				displayName: 'Events',
				name: 'events',
				type: 'multiOptions',
				required: true,
				default: ['email.bounced'],
				options: EVENTS.map(([value, name]) => ({ name, value })),
			},
		],
	};

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				const url = this.getNodeWebhookUrl('default') as string;
				const ours = (this.getWorkflowStaticData('node') as StaticData).webhooks?.[url];
				if (!ours) return false;
				const current = await postilonRequest.call(this, {
					method: 'GET',
					path: `/v1/webhooks/${p(ours.id)}`,
					allow: 404,
				});
				const events = this.getNodeParameter('events') as string[];
				return (
					current?.is_active === true && sameSet(current.subscribed_events as string[], events)
				);
			},
			async create(this: IHookFunctions): Promise<boolean> {
				const url = this.getNodeWebhookUrl('default') as string;
				// One left behind with other events, or turned off after failed deliveries.
				await remove.call(this, url);
				const created = (await postilonRequest.call(this, {
					method: 'POST',
					path: '/v1/webhooks',
					body: {
						url,
						description: `n8n: ${this.getWorkflow().name ?? 'workflow'}`,
						subscribed_events: this.getNodeParameter('events') as string[],
					},
				})) as IDataObject;
				const data = this.getWorkflowStaticData('node') as StaticData;
				data.webhooks = {
					...data.webhooks,
					[url]: { id: String(created.id), secret: String(created.signing_secret) },
				};
				return true;
			},
			async delete(this: IHookFunctions): Promise<boolean> {
				await remove.call(this, this.getNodeWebhookUrl('default') as string);
				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const req = this.getRequestObject();
		const raw =
			(req as unknown as { rawBody?: Buffer }).rawBody?.toString('utf8') ??
			JSON.stringify(req.body);
		const header = req.headers['x-postilon-signature'] as string | undefined;
		const { webhooks = {} } = this.getWorkflowStaticData('node') as StaticData;
		if (!Object.values(webhooks).some(({ secret }) => validSignature(raw, header, secret))) {
			this.getResponseObject().status(401).json({ error: 'invalid signature' });
			return { noWebhookResponse: true };
		}
		return { workflowData: [this.helpers.returnJsonArray(this.getBodyData())] };
	}
}

/** Deletes the webhook this node made for a URL, if there is one. */
async function remove(this: IHookFunctions, url: string): Promise<void> {
	const data = this.getWorkflowStaticData('node') as StaticData;
	const { [url]: ours, ...others } = data.webhooks ?? {};
	if (!ours) return;
	await postilonRequest.call(this, {
		method: 'DELETE',
		path: `/v1/webhooks/${p(ours.id)}`,
		allow: 404,
	});
	data.webhooks = others;
}

function sameSet(a: string[], b: string[]): boolean {
	return a.length === b.length && a.every((v) => b.includes(v));
}

/** Checks X-Postilon-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256 of "<t>.<body>">. */
export function validSignature(
	body: string,
	header: string | undefined,
	secret: string,
	now = Date.now(),
): boolean {
	if (!header || !secret) return false;
	const parts = Object.fromEntries(header.split(',').map((kv) => kv.trim().split('=')));
	if (!/^\d+$/.test(parts.t ?? '')) return false;
	if (Math.abs(now / 1000 - Number(parts.t)) > TOLERANCE_SECONDS) return false;
	const expected = createHmac('sha256', secret).update(`${parts.t}.${body}`).digest();
	const given = Buffer.from(parts.v1 ?? '', 'hex');
	return given.length === expected.length && timingSafeEqual(given, expected);
}
