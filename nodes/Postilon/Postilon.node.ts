import { createHash } from 'crypto';
import {
	NodeConnectionTypes,
	NodeOperationError,
	type IDataObject,
	type IExecuteFunctions,
	type INodeExecutionData,
	type INodeProperties,
	type INodeType,
	type INodeTypeDescription,
} from 'n8n-workflow';
import { p, postilonRequest } from './transport';

const PAGE_SIZE = 100;

const show = (resource: string, operation: string[]) => ({
	show: { resource: [resource], operation },
});

const emailFields: INodeProperties[] = [
	{
		displayName: 'From',
		name: 'from',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. Acme <hello@acme.com>',
		description: 'The sender, on a domain you verified in Postilon',
		displayOptions: show('email', ['send']),
	},
	{
		displayName: 'To',
		name: 'to',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. jane@example.com',
		description: 'One address, or several separated by commas',
		displayOptions: show('email', ['send']),
	},
	{
		displayName: 'Content',
		name: 'content',
		type: 'options',
		default: 'html',
		options: [
			{ name: 'HTML', value: 'html' },
			{ name: 'Template', value: 'template' },
			{ name: 'Text', value: 'text' },
		],
		displayOptions: show('email', ['send']),
	},
	{
		displayName: 'Subject',
		name: 'subject',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. Your order has shipped',
		displayOptions: {
			show: { resource: ['email'], operation: ['send'], content: ['html', 'text'] },
		},
	},
	{
		displayName: 'HTML',
		name: 'html',
		type: 'string',
		typeOptions: { rows: 5 },
		required: true,
		default: '',
		placeholder: 'e.g. <p>It is on its way.</p>',
		displayOptions: { show: { resource: ['email'], operation: ['send'], content: ['html'] } },
	},
	{
		displayName: 'Text',
		name: 'text',
		type: 'string',
		typeOptions: { rows: 5 },
		required: true,
		default: '',
		placeholder: 'e.g. It is on its way.',
		displayOptions: { show: { resource: ['email'], operation: ['send'], content: ['text'] } },
	},
	{
		displayName: 'Template ID or Alias',
		name: 'templateId',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. order-shipped',
		description: 'A published template from the Templates page in Postilon',
		displayOptions: { show: { resource: ['email'], operation: ['send'], content: ['template'] } },
	},
	{
		displayName: 'Variables',
		name: 'variables',
		type: 'json',
		default: '{}',
		description: "Values for the template's variables, as a JSON object",
		displayOptions: { show: { resource: ['email'], operation: ['send'], content: ['template'] } },
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add option',
		default: {},
		displayOptions: show('email', ['send']),
		options: [
			{
				displayName: 'Attachments',
				name: 'attachments',
				type: 'string',
				default: '',
				placeholder: 'e.g. data',
				description:
					"Names of the input item's binary fields to attach, separated by commas, such as data",
			},
			{
				displayName: 'BCC',
				name: 'bcc',
				type: 'string',
				default: '',
				description: 'One address, or several separated by commas',
			},
			{
				displayName: 'CC',
				name: 'cc',
				type: 'string',
				default: '',
				description: 'One address, or several separated by commas',
			},
			{
				displayName: 'Reply To',
				name: 'replyTo',
				type: 'string',
				default: '',
				description: 'One address, or several separated by commas',
			},
			{
				displayName: 'Send At',
				name: 'scheduledAt',
				type: 'string',
				default: '',
				placeholder: 'e.g. in 1 hour',
				description: 'A time such as 2026-11-01T09:00:00Z, or a phrase such as in 1 hour',
			},
			{
				displayName: 'Stream',
				name: 'stream',
				type: 'string',
				default: '',
				placeholder: 'e.g. receipts',
				description: 'The sending stream, if not the one of the API key',
			},
			{
				displayName: 'Subject',
				name: 'subject',
				type: 'string',
				default: '',
				description: "Replaces the template's subject",
				displayOptions: { show: { '/content': ['template'] } },
			},
			{
				displayName: 'Tags',
				name: 'tags',
				type: 'fixedCollection',
				typeOptions: { multipleValues: true },
				placeholder: 'Add Tag',
				default: {},
				options: [
					{
						displayName: 'Tag',
						name: 'tag',
						values: [
							{ displayName: 'Name', name: 'name', type: 'string', default: '' },
							{ displayName: 'Value', name: 'value', type: 'string', default: '' },
						],
					},
				],
			},
		],
	},
	{
		displayName: 'Email ID',
		name: 'emailId',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. msg_4kQ9wZ2xT7bLmN3pR8sV',
		displayOptions: show('email', ['get', 'cancel']),
	},
	{
		displayName: 'Email Address',
		name: 'address',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. jane@example.com',
		description: 'The address to look at. Nothing is sent; it costs 40 credits.',
		displayOptions: show('email', ['validate']),
	},
	...returnAllFields('email'),
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: show('email', ['getAll']),
		options: [
			{
				displayName: 'Search',
				name: 'q',
				type: 'string',
				default: '',
				description: 'Text in the subject, ID, sender or recipients',
			},
			{
				displayName: 'Status',
				name: 'status',
				type: 'options',
				default: 'delivered',
				options: [
					{ name: 'Bounced', value: 'bounced' },
					{ name: 'Canceled', value: 'canceled' },
					{ name: 'Clicked', value: 'clicked' },
					{ name: 'Complained', value: 'complained' },
					{ name: 'Delivered', value: 'delivered' },
					{ name: 'Failed', value: 'failed' },
					{ name: 'Opened', value: 'opened' },
					{ name: 'Queued', value: 'queued' },
					{ name: 'Scheduled', value: 'scheduled' },
					{ name: 'Sent', value: 'sent' },
					{ name: 'Suppressed', value: 'suppressed' },
				],
			},
		],
	},
];

const contactFields: INodeProperties[] = [
	{
		displayName: 'Email',
		name: 'email',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. jane@example.com',
		displayOptions: show('contact', ['upsert', 'get', 'delete']),
	},
	{
		displayName: 'Fields',
		name: 'fields',
		type: 'collection',
		placeholder: 'Add Field',
		default: {},
		displayOptions: show('contact', ['upsert']),
		options: [
			{ displayName: 'First Name', name: 'first_name', type: 'string', default: '' },
			{ displayName: 'Last Name', name: 'last_name', type: 'string', default: '' },
			{
				displayName: 'Properties',
				name: 'properties',
				type: 'json',
				default: '{}',
				description:
					'Values for the contact properties you defined in Postilon, as a JSON object, such as { "plan": "pro" }',
			},
			{
				displayName: 'Segment IDs',
				name: 'segments',
				type: 'string',
				default: '',
				description: 'Segments to add the contact to, separated by commas',
			},
			{
				displayName: 'Unsubscribed',
				name: 'unsubscribed',
				type: 'boolean',
				default: false,
				description: 'Whether the contact gets no broadcasts at all',
			},
		],
	},
	...returnAllFields('contact'),
];

const eventFields: INodeProperties[] = [
	{
		displayName: 'Event',
		name: 'event',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. order.shipped',
		description: 'The name of the custom event, which starts the automations that wait for it',
		displayOptions: show('event', ['send']),
	},
	{
		displayName: 'Contact Email',
		name: 'contactEmail',
		type: 'string',
		required: true,
		default: '',
		placeholder: 'e.g. jane@example.com',
		description: 'Whom the event is about; an address that is not a contact yet becomes one',
		displayOptions: show('event', ['send']),
	},
	{
		displayName: 'Payload',
		name: 'payload',
		type: 'json',
		default: '{}',
		description: 'Data the automation can use, as a JSON object',
		displayOptions: show('event', ['send']),
	},
];

function returnAllFields(resource: string): INodeProperties[] {
	return [
		{
			displayName: 'Return All',
			name: 'returnAll',
			type: 'boolean',
			default: false,
			description: 'Whether to return all results or only up to a given limit',
			displayOptions: show(resource, ['getAll']),
		},
		{
			displayName: 'Limit',
			name: 'limit',
			type: 'number',
			typeOptions: { minValue: 1 },
			default: 50,
			description: 'Max number of results to return',
			displayOptions: { show: { resource: [resource], operation: ['getAll'], returnAll: [false] } },
		},
	];
}

export class Postilon implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Postilon',
		name: 'postilon',
		icon: { light: 'file:../../icons/postilon.svg', dark: 'file:../../icons/postilon.dark.svg' },
		group: ['output'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Send email and manage contacts with Postilon',
		defaults: { name: 'Postilon' },
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'postilonApi', required: true }],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Contact', value: 'contact' },
					{ name: 'Email', value: 'email' },
					{ name: 'Event', value: 'event' },
				],
				default: 'email',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['email'] } },
				options: [
					{
						name: 'Cancel',
						value: 'cancel',
						description: 'Cancel an email that is not sent yet',
						action: 'Cancel an email',
					},
					{
						name: 'Get',
						value: 'get',
						description: 'Get an email with its status and content',
						action: 'Get an email',
					},
					{
						name: 'Get Many',
						value: 'getAll',
						description: 'Get many sent emails, newest first',
						action: 'Get many emails',
					},
					{ name: 'Send', value: 'send', description: 'Send an email', action: 'Send an email' },
					{
						name: 'Validate Address',
						value: 'validate',
						description: 'Tell whether mail to an address is likely to arrive',
						action: 'Validate an email address',
					},
				],
				default: 'send',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['contact'] } },
				options: [
					{
						name: 'Create or Update',
						value: 'upsert',
						description:
							'Create a new contact, or update the current one if it already exists (upsert)',
						action: 'Create or update a contact',
					},
					{
						name: 'Delete',
						value: 'delete',
						description: 'Delete a contact',
						action: 'Delete a contact',
					},
					{ name: 'Get', value: 'get', description: 'Get a contact', action: 'Get a contact' },
					{
						name: 'Get Many',
						value: 'getAll',
						description: 'Get many contacts',
						action: 'Get many contacts',
					},
				],
				default: 'upsert',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['event'] } },
				options: [
					{
						name: 'Send',
						value: 'send',
						description: 'Send a custom event to start automations',
						action: 'Send a custom event',
					},
				],
				default: 'send',
			},
			...emailFields,
			...contactFields,
			...eventFields,
		],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const out: INodeExecutionData[] = [];
		for (let i = 0; i < items.length; i++) {
			try {
				const result = await run.call(this, i);
				const list = Array.isArray(result) ? result : [result];
				out.push(...list.map((json) => ({ json, pairedItem: { item: i } })));
			} catch (error) {
				if (this.continueOnFail()) {
					out.push({ json: { error: (error as Error).message }, pairedItem: { item: i } });
					continue;
				}
				throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
			}
		}
		return [out];
	}
}

async function run(this: IExecuteFunctions, i: number): Promise<IDataObject | IDataObject[]> {
	const resource = this.getNodeParameter('resource', i) as string;
	const operation = this.getNodeParameter('operation', i) as string;
	const param = (name: string) => this.getNodeParameter(name, i) as string;

	switch (`${resource} ${operation}`) {
		case 'email send': {
			const body = await emailBody.call(this, i);
			return (await postilonRequest.call(this, {
				method: 'POST',
				path: '/v1/emails',
				body,
				headers: idempotencyKey.call(this, i, body),
			}))!;
		}
		case 'email get':
			return (await postilonRequest.call(this, {
				method: 'GET',
				path: `/v1/emails/${p(param('emailId'))}`,
			}))!;
		case 'email cancel':
			return (await postilonRequest.call(this, {
				method: 'POST',
				path: `/v1/emails/${p(param('emailId'))}/cancel`,
			}))!;
		case 'email validate':
			return (await postilonRequest.call(this, {
				method: 'POST',
				path: '/v1/emails/validate',
				body: { email: param('address') },
			}))!;
		case 'email getAll':
			return list.call(this, i, '/v1/emails', this.getNodeParameter('filters', i) as IDataObject);
		case 'contact upsert': {
			const fields = contactBody.call(this, i);
			const created = await postilonRequest.call(this, {
				method: 'POST',
				path: '/v1/contacts',
				body: { ...fields, email: param('email').trim() },
				allow: 409,
			});
			if (created) return created;
			const path = `/v1/contacts/${p(param('email'))}`;
			// With nothing to change, read the contact: n8n sends no body for an empty one.
			return (await postilonRequest.call(
				this,
				Object.keys(fields).length
					? { method: 'PATCH', path, body: fields }
					: { method: 'GET', path },
			))!;
		}
		case 'contact get':
			return (await postilonRequest.call(this, {
				method: 'GET',
				path: `/v1/contacts/${p(param('email'))}`,
			}))!;
		case 'contact delete':
			await postilonRequest.call(this, {
				method: 'DELETE',
				path: `/v1/contacts/${p(param('email'))}`,
			});
			return { deleted: true };
		case 'contact getAll':
			return list.call(this, i, '/v1/contacts', {});
		case 'event send': {
			const body = {
				event: param('event'),
				email: param('contactEmail').trim(),
				payload: jsonObject.call(this, i, 'Payload', param('payload')),
			};
			return (await postilonRequest.call(this, {
				method: 'POST',
				path: '/v1/events/send',
				body,
				headers: idempotencyKey.call(this, i, body),
			}))!;
		}
	}
	throw new NodeOperationError(this.getNode(), `Unsupported operation: ${resource} ${operation}`, {
		itemIndex: i,
	});
}

async function emailBody(this: IExecuteFunctions, i: number): Promise<IDataObject> {
	const param = (name: string) => this.getNodeParameter(name, i) as string;
	const content = param('content');
	const options = this.getNodeParameter('options', i, {}) as IDataObject;
	const body: IDataObject = { from: param('from'), to: splitList(param('to')) };
	if (content === 'template') {
		body.template_id = param('templateId');
		body.variables = jsonObject.call(this, i, 'Variables', param('variables'));
		if (options.subject) body.subject = options.subject;
	} else {
		body.subject = param('subject');
		body[content] = param(content);
	}
	if (options.cc) body.cc = splitList(options.cc as string);
	if (options.bcc) body.bcc = splitList(options.bcc as string);
	if (options.replyTo) body.reply_to = splitList(options.replyTo as string);
	if (options.scheduledAt) body.scheduled_at = options.scheduledAt;
	if (options.stream) body.stream = options.stream;
	const tags = (options.tags as IDataObject | undefined)?.tag as IDataObject[] | undefined;
	if (tags?.length) body.tags = tags;
	if (options.attachments) {
		const attachments: IDataObject[] = [];
		for (const name of splitList(options.attachments as string)) {
			const file = this.helpers.assertBinaryData(i, name);
			const data = await this.helpers.getBinaryDataBuffer(i, name);
			attachments.push({
				filename: file.fileName ?? name,
				content_type: file.mimeType,
				content: data.toString('base64'),
			});
		}
		body.attachments = attachments;
	}
	return body;
}

function contactBody(this: IExecuteFunctions, i: number): IDataObject {
	const { properties, segments, ...body } = this.getNodeParameter('fields', i, {}) as IDataObject;
	if (properties !== undefined)
		body.properties = jsonObject.call(this, i, 'Properties', properties);
	if (segments) body.segments = splitList(segments as string).map((id) => ({ id }));
	return body;
}

// Retry On Fail runs the node again in the same execution; the same key makes the API answer with
// the email it already accepted. The run and the content are in the key because a loop runs the
// node many times in one execution, each time with its first item.
function idempotencyKey(this: IExecuteFunctions, i: number, body: IDataObject): IDataObject {
	const execution = this.getExecutionId();
	if (!execution) return {};
	const run = this.evaluateExpression('{{ $runIndex }}', i) as number;
	const content = createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 16);
	return {
		'Idempotency-Key': `n8n-${execution}-${this.getNode().id}-${run}-${i}-${content}`,
	};
}

async function list(
	this: IExecuteFunctions,
	i: number,
	path: string,
	filters: IDataObject,
): Promise<IDataObject[]> {
	const returnAll = this.getNodeParameter('returnAll', i) as boolean;
	const limit = returnAll ? Infinity : (this.getNodeParameter('limit', i) as number);
	const all: IDataObject[] = [];
	for (;;) {
		const page = (await postilonRequest.call(this, {
			method: 'GET',
			path,
			qs: { ...filters, limit: Math.min(PAGE_SIZE, limit - all.length), offset: all.length },
		})) as { data: IDataObject[]; has_more: boolean };
		all.push(...page.data);
		if (!page.has_more || page.data.length === 0 || all.length >= limit) return all;
	}
}

/** A JSON field's value: n8n gives text, or the object itself when an expression made it. */
function jsonObject(this: IExecuteFunctions, i: number, name: string, value: unknown): IDataObject {
	let parsed = value;
	if (typeof value === 'string') {
		try {
			parsed = JSON.parse(value.trim() || '{}');
		} catch {
			parsed = undefined;
		}
	}
	if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
		throw new NodeOperationError(
			this.getNode(),
			`${name} must be a JSON object, such as { "name": "Jane" }`,
			{ itemIndex: i },
		);
	}
	return parsed as IDataObject;
}

// Commas inside a quoted name ("Doe, Jane" <jane@example.com>) do not separate addresses.
function splitList(value: string): string[] {
	return (value.match(/(?:"[^"]*"|[^,"])+/g) ?? []).map((v) => v.trim()).filter(Boolean);
}
