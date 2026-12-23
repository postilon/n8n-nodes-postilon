import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';

export class PostilonApi implements ICredentialType {
	name = 'postilonApi';

	displayName = 'Postilon API';

	icon: Icon = { light: 'file:../icons/postilon.svg', dark: 'file:../icons/postilon.dark.svg' };

	documentationUrl = 'https://postilon.com/docs/n8n';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			required: true,
			default: '',
			description:
				'From API Keys in the Postilon dashboard. A key with sending access can only use the Email operations; the others and the Postilon Trigger need full access. With a test key (ps_test_…) no email is delivered.',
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

	// The one request that keys of every scope may make.
	test: ICredentialTestRequest = {
		request: {
			baseURL: 'https://api.postilon.com',
			url: '/v1/emails?limit=1',
		},
	};
}
