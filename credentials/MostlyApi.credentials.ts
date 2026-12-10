import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class MostlyApi implements ICredentialType {
	name = 'mostlyApi';

	displayName = 'Mostly API';

	icon: Icon = { light: 'file:../icons/mostly.svg', dark: 'file:../icons/mostly.dark.svg' };

	documentationUrl = 'https://mostly.so/docs/api/overview';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			description:
				'Create a key in Mostly under Settings → API & MCP (https://mostly.so/chat?settings=api). It starts with mst_live_.',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: 'https://mostly.so/api/v1',
			url: '/credits',
			method: 'GET',
		},
	};
}
