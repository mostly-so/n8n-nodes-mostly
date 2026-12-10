import { createHmac, timingSafeEqual } from 'crypto';
import type {
	IDataObject,
	IHookFunctions,
	INodeType,
	INodeTypeDescription,
	IWebhookFunctions,
	IWebhookResponseData,
} from 'n8n-workflow';
import { NodeConnectionTypes } from 'n8n-workflow';

import { mostlyApiRequest } from './GenericFunctions';

/** True when the signature header is the HMAC-SHA256 of the raw body, keyed with the webhook secret. */
function isSignedByMostly(rawBody: Buffer, header: string, secret: string): boolean {
	const expected = `sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`;
	return expected.length === header.length && timingSafeEqual(Buffer.from(expected), Buffer.from(header));
}

export class MostlyTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Mostly Trigger',
		name: 'mostlyTrigger',
		icon: { light: 'file:../../icons/mostly.svg', dark: 'file:../../icons/mostly.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["events"].join(", ")}}',
		description: 'Starts the workflow when a Mostly post goes live or fails to publish',
		defaults: {
			name: 'Mostly Trigger',
		},
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'mostlyApi',
				required: true,
			},
		],
		webhooks: [
			{
				name: 'default',
				httpMethod: 'POST',
				responseMode: 'onReceived',
				path: 'webhook',
			},
		],
		properties: [
			{
				displayName: 'Events',
				name: 'events',
				type: 'multiOptions',
				required: true,
				default: ['post.published'],
				options: [
					{
						name: 'Post Failed',
						value: 'post.failed',
						description: 'A post failed to publish on one or more accounts',
					},
					{
						name: 'Post Published',
						value: 'post.published',
						description: 'A post went live on at least one account',
					},
				],
			},
		],
	};

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				const staticData = this.getWorkflowStaticData('node');
				if (!staticData.webhookId) return false;

				const data = await mostlyApiRequest.call(this, 'GET', '/webhooks');
				const webhooks = (data.webhooks as IDataObject[] | undefined) ?? [];
				const webhookUrl = this.getNodeWebhookUrl('default');
				const exists = webhooks.some((w) => w.id === staticData.webhookId && w.url === webhookUrl);
				if (!exists) {
					delete staticData.webhookId;
					delete staticData.webhookSecret;
				}
				return exists;
			},

			async create(this: IHookFunctions): Promise<boolean> {
				const data = await mostlyApiRequest.call(this, 'POST', '/webhooks', {
					url: this.getNodeWebhookUrl('default') as string,
					events: this.getNodeParameter('events') as string[],
					description: `n8n: ${this.getWorkflow().name ?? this.getNode().name}`.slice(0, 200),
				});
				const webhook = data.webhook as IDataObject | undefined;
				if (!webhook?.id) return false;

				const staticData = this.getWorkflowStaticData('node');
				staticData.webhookId = webhook.id as string;
				staticData.webhookSecret = webhook.secret as string;
				return true;
			},

			async delete(this: IHookFunctions): Promise<boolean> {
				const staticData = this.getWorkflowStaticData('node');
				if (staticData.webhookId) {
					try {
						await mostlyApiRequest.call(
							this,
							'DELETE',
							`/webhooks/${encodeURIComponent(staticData.webhookId as string)}`,
						);
					} catch (error) {
						// Usually it was already removed in Mostly; nothing left to clean up.
						this.logger.debug('Mostly webhook could not be deleted', { error: (error as Error).message });
					}
				}
				delete staticData.webhookId;
				delete staticData.webhookSecret;
				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const req = this.getRequestObject();
		const secret = this.getWorkflowStaticData('node').webhookSecret as string | undefined;
		const signature = this.getHeaderData()['x-mostly-signature'] as string | undefined;

		if (secret) {
			const rawBody = (req as unknown as { rawBody?: Buffer }).rawBody;
			if (!rawBody || !signature || !isSignedByMostly(rawBody, signature, secret)) {
				const res = this.getResponseObject();
				res.status(401).json({ message: 'Invalid signature' });
				return { noWebhookResponse: true };
			}
		}

		const body = this.getBodyData() as IDataObject;
		const events = this.getNodeParameter('events') as string[];
		if (typeof body.event === 'string' && !events.includes(body.event)) {
			return { webhookResponse: { received: true } };
		}

		const post = ((body.data as IDataObject | undefined)?.post as IDataObject | undefined) ?? {};
		return {
			workflowData: [
				this.helpers.returnJsonArray({
					event: body.event,
					deliveryId: body.id,
					occurredAt: body.occurredAt,
					...post,
				}),
			],
		};
	}
}
