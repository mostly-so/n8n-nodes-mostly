import type {
	IDataObject,
	IExecuteFunctions,
	IHookFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';

export const BASE_URL = 'https://mostly.so/api/v1';

export const PLATFORM_OPTIONS = [
	{ name: 'Facebook', value: 'FACEBOOK' },
	{ name: 'Instagram', value: 'INSTAGRAM' },
	{ name: 'LinkedIn', value: 'LINKEDIN' },
	{ name: 'TikTok', value: 'TIKTOK' },
	{ name: 'X (Twitter)', value: 'TWITTER' },
	{ name: 'YouTube', value: 'YOUTUBE' },
];

export const PLATFORM_NAMES: Record<string, string> = Object.fromEntries(
	PLATFORM_OPTIONS.map((o) => [o.value, o.name]),
);

type Context = IExecuteFunctions | ILoadOptionsFunctions | IHookFunctions;

/** Calls the Mostly REST API with the node's Mostly API credential. */
export async function mostlyApiRequest(
	this: Context,
	method: IHttpRequestMethods,
	path: string,
	body?: IDataObject,
	qs?: IDataObject,
): Promise<IDataObject> {
	const options: IHttpRequestOptions = {
		method,
		url: `${BASE_URL}${path}`,
		json: true,
	};
	if (body !== undefined) options.body = body;
	if (qs !== undefined) options.qs = qs;

	try {
		return (await this.helpers.httpRequestWithAuthentication.call(
			this,
			'mostlyApi',
			options,
		)) as IDataObject;
	} catch (error) {
		throw new NodeApiError(this.getNode(), error as JsonObject, {
			message: apiErrorMessage(error),
		});
	}
}

interface MostlyErrorBody {
	error?: string;
	message?: string;
	issues?: Array<{ path?: Array<string | number>; message?: string }>;
}

/** Mostly answers errors as { error: CODE, message, issues? }; surface the message and issues. */
function apiErrorMessage(error: unknown): string | undefined {
	const response = (error as { response?: { body?: unknown; data?: unknown } }).response;
	const body = (response?.body ?? response?.data) as MostlyErrorBody | undefined;
	if (!body || typeof body !== 'object') return undefined;
	let message = body.message ?? body.error;
	if (message && body.issues?.length) {
		const details = body.issues.map((i) => `${(i.path ?? []).join('.')}: ${i.message ?? ''}`).join('; ');
		message += ` (${details})`;
	}
	return message;
}
