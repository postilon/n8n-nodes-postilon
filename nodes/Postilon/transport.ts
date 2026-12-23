import {
	NodeApiError,
	type IDataObject,
	type IExecuteFunctions,
	type IHookFunctions,
	type IHttpRequestMethods,
	type JsonObject,
} from 'n8n-workflow';

export interface PostilonRequest {
	method: IHttpRequestMethods;
	path: string;
	body?: IDataObject;
	qs?: IDataObject;
	headers?: IDataObject;
	/** Answers with undefined instead of an error for this status. */
	allow?: number;
}

/** Calls the Postilon API. An error carries the API's own message, which says what to change. */
export async function postilonRequest(
	this: IExecuteFunctions | IHookFunctions,
	req: PostilonRequest,
): Promise<IDataObject | undefined> {
	const res = (await this.helpers.httpRequestWithAuthentication.call(this, 'postilonApi', {
		method: req.method,
		url: `https://api.postilon.com${req.path}`,
		qs: req.qs,
		body: req.body,
		headers: req.headers,
		json: true,
		returnFullResponse: true,
		ignoreHttpStatusErrors: true,
	})) as { statusCode: number; body?: IDataObject };
	if (res.statusCode === req.allow) return undefined;
	if (res.statusCode >= 400) {
		const error = (res.body?.error ?? {}) as IDataObject;
		throw new NodeApiError(this.getNode(), (res.body ?? {}) as JsonObject, {
			message: String(error.message ?? `Postilon answered with status ${res.statusCode}`),
			httpCode: String(res.statusCode),
		});
	}
	return res.body;
}

/** A path parameter, escaped. */
export function p(value: string): string {
	return encodeURIComponent(value.trim());
}
