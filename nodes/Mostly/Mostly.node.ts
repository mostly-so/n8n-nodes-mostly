import type {
	IDataObject,
	IExecuteFunctions,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import { mostlyApiRequest, PLATFORM_NAMES, PLATFORM_OPTIONS } from './GenericFunctions';

const POST_STATUS_OPTIONS = [
	{ name: 'Cancelled', value: 'CANCELLED' },
	{ name: 'Completed', value: 'COMPLETED' },
	{ name: 'Draft', value: 'DRAFT' },
	{ name: 'Failed', value: 'FAILED' },
	{ name: 'Partially Failed', value: 'PARTIALLY_FAILED' },
	{ name: 'Publishing', value: 'PUBLISHING' },
	{ name: 'Scheduled', value: 'SCHEDULED' },
];

/** n8n date fields may come without an offset; the API wants ISO 8601 with one. */
function toIsoDate(value: unknown): string | null {
	if (value === undefined || value === null || value === '') return null;
	const date = new Date(String(value));
	return Number.isNaN(date.getTime()) ? String(value) : date.toISOString();
}

/** Accepts a list, or a comma/newline-separated string (handy with expressions). */
function toList(value: unknown): string[] {
	if (Array.isArray(value)) return value.map(String).map((v) => v.trim()).filter(Boolean);
	if (typeof value !== 'string') return [];
	return value
		.split(/[\n,]/)
		.map((v) => v.trim())
		.filter(Boolean);
}

export class Mostly implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Mostly',
		name: 'mostly',
		icon: { light: 'file:../../icons/mostly.svg', dark: 'file:../../icons/mostly.dark.svg' },
		group: ['output'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description:
			'Schedule and publish social posts to TikTok, Instagram, YouTube, LinkedIn, X, Facebook, Threads, Bluesky, Google Business, Discord, Mastodon, Telegram and Slack (beta) with Mostly',
		defaults: {
			name: 'Mostly',
		},
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		usableAsTool: true,
		credentials: [
			{
				name: 'mostlyApi',
				required: true,
			},
		],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Account', value: 'account' },
					{ name: 'Post', value: 'post' },
				],
				default: 'post',
			},

			// ----------------------------------------------------------------
			//         Account
			// ----------------------------------------------------------------
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['account'] } },
				options: [
					{
						name: 'Get Many',
						value: 'getAll',
						description: 'Get the social accounts connected in Mostly',
						action: 'Get many accounts',
					},
				],
				default: 'getAll',
			},

			// ----------------------------------------------------------------
			//         Post
			// ----------------------------------------------------------------
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['post'] } },
				options: [
					{
						name: 'Create',
						value: 'create',
						description: 'Post now, schedule a post, or save it as a draft to review in Mostly',
						action: 'Create a post',
					},
					{
						name: 'Delete',
						value: 'delete',
						description: 'Delete a draft or cancel a scheduled post',
						action: 'Delete a post',
					},
					{
						name: 'Get',
						value: 'get',
						description: 'Get a post, with its status and live links',
						action: 'Get a post',
					},
					{
						name: 'Get Many',
						value: 'getAll',
						description: 'Get posts, newest first',
						action: 'Get many posts',
					},
					{
						name: 'Publish Draft',
						value: 'publish',
						description: 'Publish or schedule a draft post',
						action: 'Publish a draft post',
					},
				],
				default: 'create',
			},

			// ---- post:create ----
			{
				displayName: 'Caption',
				name: 'content',
				type: 'string',
				typeOptions: { rows: 4 },
				required: true,
				default: '',
				displayOptions: { show: { resource: ['post'], operation: ['create'] } },
				description: 'The text of the post',
			},
			{
				displayName: 'Post To',
				name: 'postTo',
				type: 'options',
				required: true,
				default: 'accounts',
				displayOptions: { show: { resource: ['post'], operation: ['create'] } },
				options: [
					{
						name: 'Chosen Accounts',
						value: 'accounts',
						description: 'Post to the accounts you pick',
					},
					{
						name: 'Every Account on Platforms',
						value: 'platforms',
						description: 'Post to every connected account on the platforms you pick',
					},
				],
			},
			{
				displayName: 'Account Names or IDs',
				name: 'accountIds',
				type: 'multiOptions',
				typeOptions: { loadOptionsMethod: 'getAccounts' },
				required: true,
				default: [],
				displayOptions: { show: { resource: ['post'], operation: ['create'], postTo: ['accounts'] } },
				description:
					'Accounts connected in Mostly. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
			},
			{
				displayName: 'Platforms',
				name: 'platforms',
				type: 'multiOptions',
				options: PLATFORM_OPTIONS,
				required: true,
				default: [],
				displayOptions: { show: { resource: ['post'], operation: ['create'], postTo: ['platforms'] } },
				description: 'TikTok, Instagram and YouTube need media. Google Business takes text with at most one photo, no video.',
			},
			{
				displayName: 'Mode',
				name: 'mode',
				type: 'options',
				default: 'publish',
				displayOptions: { show: { resource: ['post'], operation: ['create'] } },
				options: [
					{
						name: 'Publish',
						value: 'publish',
						description: 'Publish at the scheduled time, or now if none is set',
					},
					{
						name: 'Save as Draft',
						value: 'draft',
						description: 'Save it in Mostly to review before it goes out',
					},
				],
			},
			{
				displayName: 'Additional Fields',
				name: 'additionalFields',
				type: 'collection',
				placeholder: 'Add Field',
				default: {},
				displayOptions: { show: { resource: ['post'], operation: ['create'] } },
				options: [
					{
						displayName: 'Media URLs',
						name: 'mediaUrls',
						type: 'string',
						default: '',
						description:
							'Public https links to images or a video, in post order. Separate with commas or new lines.',
					},
					{
						displayName: 'Scheduled For',
						name: 'scheduledFor',
						type: 'dateTime',
						default: '',
						description: 'When to publish. Leave empty to publish right away.',
					},
					{
						displayName: 'Slide Deck Name or ID',
						name: 'slideDeckId',
						type: 'options',
						typeOptions: { loadOptionsMethod: 'getSlideDecks' },
						default: '',
						description:
							'Post a carousel made in Mostly. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
					},
					{
						displayName: 'Title',
						name: 'title',
						type: 'string',
						default: '',
						description: 'Used by YouTube, and as the internal name in Mostly',
					},
				],
			},

			// ---- post:publish / get / delete ----
			{
				displayName: 'Post Name or ID',
				name: 'postId',
				type: 'options',
				typeOptions: { loadOptionsMethod: 'getDraftPosts' },
				required: true,
				default: '',
				displayOptions: { show: { resource: ['post'], operation: ['publish'] } },
				description:
					'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
			},
			{
				displayName: 'Post ID',
				name: 'postId',
				type: 'string',
				required: true,
				default: '',
				displayOptions: { show: { resource: ['post'], operation: ['get', 'delete'] } },
				description: 'The ID of the post',
			},
			{
				displayName: 'When',
				name: 'when',
				type: 'options',
				required: true,
				default: 'saved',
				displayOptions: { show: { resource: ['post'], operation: ['publish'] } },
				options: [
					{
						name: "At the Draft's Saved Time",
						value: 'saved',
						description: 'Use the time saved on the draft, or a new time from Options',
					},
					{ name: 'Now', value: 'now', description: 'Publish right away' },
				],
			},
			{
				displayName: 'Options',
				name: 'publishOptions',
				type: 'collection',
				placeholder: 'Add Option',
				default: {},
				displayOptions: { show: { resource: ['post'], operation: ['publish'], when: ['saved'] } },
				options: [
					{
						displayName: 'Scheduled For',
						name: 'scheduledFor',
						type: 'dateTime',
						default: '',
						description: "Overrides the draft's saved time",
					},
				],
			},

			// ---- post:getAll ----
			{
				displayName: 'Return All',
				name: 'returnAll',
				type: 'boolean',
				default: false,
				displayOptions: { show: { resource: ['post'], operation: ['getAll'] } },
				description: 'Whether to return all results or only up to a given limit',
			},
			{
				displayName: 'Limit',
				name: 'limit',
				type: 'number',
				typeOptions: { minValue: 1 },
				default: 50,
				displayOptions: { show: { resource: ['post'], operation: ['getAll'], returnAll: [false] } },
				description: 'Max number of results to return',
			},
			{
				displayName: 'Filters',
				name: 'filters',
				type: 'collection',
				placeholder: 'Add Filter',
				default: {},
				displayOptions: { show: { resource: ['post'], operation: ['getAll'] } },
				options: [
					{
						displayName: 'Platform',
						name: 'platform',
						type: 'options',
						options: PLATFORM_OPTIONS,
						default: 'INSTAGRAM',
						description: 'Only posts to this platform',
					},
					{
						displayName: 'Search',
						name: 'search',
						type: 'string',
						default: '',
						description: 'Only posts whose caption contains this text',
					},
					{
						displayName: 'Status',
						name: 'status',
						type: 'multiOptions',
						options: POST_STATUS_OPTIONS,
						default: [],
						description: 'Only posts with these statuses',
					},
				],
			},
		],
	};

	methods = {
		loadOptions: {
			async getAccounts(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const data = await mostlyApiRequest.call(this, 'GET', '/accounts');
				const accounts = (data.accounts as IDataObject[] | undefined) ?? [];
				return accounts.map((a) => ({
					name: `${PLATFORM_NAMES[a.platform as string] ?? String(a.platform)}: ${String(a.name)}`,
					value: a.id as string,
				}));
			},

			async getSlideDecks(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const data = await mostlyApiRequest.call(this, 'GET', '/slide-decks', undefined, {
					limit: 100,
				});
				const decks = (data.slideDecks as IDataObject[] | undefined) ?? [];
				return decks.map((d) => ({ name: String(d.name || d.id), value: d.id as string }));
			},

			async getDraftPosts(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const data: IDataObject = await mostlyApiRequest.call(this, 'GET', '/posts', undefined, {
					status: 'DRAFT',
					limit: 100,
				});
				const posts = (data.posts as IDataObject[] | undefined) ?? [];
				return posts.map((p) => {
					const label = String(p.title || p.content || p.id).slice(0, 80);
					return { name: label, value: p.id as string };
				});
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i) as string;
				const operation = this.getNodeParameter('operation', i) as string;
				let result: IDataObject | IDataObject[];

				if (resource === 'account' && operation === 'getAll') {
					const data = await mostlyApiRequest.call(this, 'GET', '/accounts');
					result = (data.accounts as IDataObject[] | undefined) ?? [];
				} else if (resource === 'post' && operation === 'create') {
					result = await createPost.call(this, i);
				} else if (resource === 'post' && operation === 'publish') {
					const id = encodeURIComponent(this.getNodeParameter('postId', i) as string);
					const when = this.getNodeParameter('when', i) as string;
					const body: IDataObject = {};
					if (when === 'now') {
						body.scheduledFor = null;
					} else {
						const options = this.getNodeParameter('publishOptions', i, {}) as IDataObject;
						const scheduledFor = toIsoDate(options.scheduledFor);
						if (scheduledFor) body.scheduledFor = scheduledFor;
					}
					await mostlyApiRequest.call(this, 'POST', `/posts/${id}/publish`, body);
					const data = await mostlyApiRequest.call(this, 'GET', `/posts/${id}`);
					result = data.post as IDataObject;
				} else if (resource === 'post' && operation === 'get') {
					const id = encodeURIComponent(this.getNodeParameter('postId', i) as string);
					const data = await mostlyApiRequest.call(this, 'GET', `/posts/${id}`);
					result = data.post as IDataObject;
				} else if (resource === 'post' && operation === 'delete') {
					const postId = this.getNodeParameter('postId', i) as string;
					await mostlyApiRequest.call(this, 'DELETE', `/posts/${encodeURIComponent(postId)}`);
					result = { id: postId, deleted: true };
				} else if (resource === 'post' && operation === 'getAll') {
					result = await getManyPosts.call(this, i);
				} else {
					throw new NodeOperationError(this.getNode(), `Unknown operation: ${resource}.${operation}`, {
						itemIndex: i,
					});
				}

				const executionData = this.helpers.constructExecutionMetaData(
					this.helpers.returnJsonArray(result),
					{ itemData: { item: i } },
				);
				returnData.push(...executionData);
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({ json: { error: (error as Error).message }, pairedItem: { item: i } });
					continue;
				}
				throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
			}
		}

		return [returnData];
	}
}

async function createPost(this: IExecuteFunctions, i: number): Promise<IDataObject> {
	const postTo = this.getNodeParameter('postTo', i) as string;
	const accountIds = postTo === 'accounts' ? toList(this.getNodeParameter('accountIds', i, [])) : [];
	const platforms = postTo === 'platforms' ? toList(this.getNodeParameter('platforms', i, [])) : [];
	if (!accountIds.length && !platforms.length) {
		throw new NodeOperationError(this.getNode(), 'Choose at least one account or platform to post to.', {
			itemIndex: i,
		});
	}

	const fields = this.getNodeParameter('additionalFields', i, {}) as IDataObject;
	const mediaUrls = toList(fields.mediaUrls);

	const data = await mostlyApiRequest.call(this, 'POST', '/posts', {
		content: this.getNodeParameter('content', i) as string,
		title: (fields.title as string) || null,
		accounts: accountIds.length ? accountIds.map((accountId) => ({ accountId })) : null,
		platforms: accountIds.length ? null : platforms,
		slideDeckId: (fields.slideDeckId as string) || null,
		mediaUrls: mediaUrls.length ? mediaUrls : null,
		scheduledFor: toIsoDate(fields.scheduledFor),
		draft: this.getNodeParameter('mode', i) === 'draft',
	});
	return { ...(data.post as IDataObject), issues: (data.issues as IDataObject[] | undefined) ?? [] };
}

async function getManyPosts(this: IExecuteFunctions, i: number): Promise<IDataObject[]> {
	const returnAll = this.getNodeParameter('returnAll', i) as boolean;
	const limit = returnAll ? Infinity : (this.getNodeParameter('limit', i) as number);
	const filters = this.getNodeParameter('filters', i, {}) as IDataObject;

	const qs: IDataObject = {};
	const statuses = toList(filters.status);
	if (statuses.length) qs.status = statuses.join(',');
	if (filters.search) qs.search = filters.search;
	if (filters.platform) qs.platform = filters.platform;

	const posts: IDataObject[] = [];
	let cursor: number | null = 0;
	while (cursor !== null && posts.length < limit) {
		const pageSize = Math.min(100, limit - posts.length);
		const data: IDataObject = await mostlyApiRequest.call(this, 'GET', '/posts', undefined, {
			...qs,
			limit: pageSize,
			cursor,
		});
		posts.push(...((data.posts as IDataObject[] | undefined) ?? []));
		cursor = (data.nextCursor as number | null | undefined) ?? null;
	}
	return posts.slice(0, limit);
}
