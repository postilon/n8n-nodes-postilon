# n8n-nodes-postilon

The [n8n](https://n8n.io) nodes for [Postilon](https://postilon.com), the email API, send email and manage contacts from a workflow, and start workflows when something happens to an email, such as a bounce or a reply. There are two:

- **Postilon** does something: send an email, look one up, add a contact, start an [automation](https://postilon.com/docs/automations).
- **Postilon Trigger** starts a workflow on [webhook events](https://postilon.com/docs/webhooks).

The Postilon node also works as a tool of n8n's AI Agent.

## Installation

In n8n, open **Settings → Community nodes → Install** and enter `n8n-nodes-postilon`. Only an owner or admin of the n8n instance can do this. If there is no **Install** button, your n8n allows only packages that n8n has verified: set `N8N_UNVERIFIED_PACKAGES_ENABLED=true` and restart it.

## Credentials

Create an [API key](https://app.postilon.com/api-keys) in Postilon, then a **Postilon API** credential in n8n with that key.

| What you use | The API key needs |
| --- | --- |
| The Email operations | Sending access |
| Contacts and events | Full access, or custom permissions with **Audience: write** and **Automations: write**; always a live key |
| Postilon Trigger | Full access, or custom permissions with **Webhooks: write** |

n8n tests the credential by listing an email, so a key with custom permissions also needs **Emails: read**. With a test key (`ps_test_…`) emails are accepted and shown in the dashboard but never delivered, which is handy while you build a workflow.

## Postilon node

| Resource | Operation | What it does |
| --- | --- | --- |
| Email | Send | Sends HTML, text or a [template](https://postilon.com/docs/sending#templates) with variables. Under **Options**: CC, BCC, reply-to, attachments, tags, the stream, and a time to send at. |
| Email | Get, Get Many | Reads an email with its status, or lists them by status or search. |
| Email | Cancel | Cancels an email that is scheduled. |
| Email | Validate Address | Tells [whether mail to an address is likely to arrive](https://postilon.com/docs/sending#validate-an-address), for 40 credits. |
| Contact | Create or Update | Adds a contact, or changes the one with that address. It can add it to segments. |
| Contact | Get, Get Many, Delete | Reads, lists or deletes contacts. |
| Event | Send | Sends a [custom event](https://postilon.com/docs/automations#custom-events), which starts the automations that wait for it. |

To attach files, put the names of the item's binary fields in **Options → Attachments**, such as `data` for a file from an HTTP Request or Google Drive node.

With **Retry On Fail** on, a retry never sends an email twice: the node gives each email an [idempotency key](https://postilon.com/docs/sending#idempotency). Running the workflow again does send it again.

## Postilon Trigger

Choose the events. When you activate the workflow, the trigger adds a webhook to your Postilon workspace; when you deactivate it, the webhook is deleted. It shows under **Webhooks** in the dashboard with the name of the workflow. The trigger checks every request's signature and refuses others.

Your n8n must be reachable from the internet over HTTPS: n8n Cloud is, and so is your own server with `N8N_WEBHOOK_URL` (`WEBHOOK_URL` in older versions) set to its public address. An n8n on `localhost` can use the Postilon node, not the trigger.

Each item is one event, in the form [Webhooks](https://postilon.com/docs/webhooks#payload) describes. For example, `{{ $json.data.recipient }}` is the address that bounced.

## Ideas

- **Tell the team about bounces:** Postilon Trigger (Email Bounced) → Slack.
- **Welcome people who fill in a form:** n8n Form Trigger → Postilon (Contact, Create or Update) → Postilon (Email, Send).
- **Answer email with AI:** Postilon Trigger (Inbox Email Received) → AI Agent → your help desk.

## Compatibility

For n8n 1.x and later. No runtime dependencies.

## Resources

- [Postilon docs](https://postilon.com/docs) and [API reference](https://postilon.com/docs/api)
- [n8n community nodes](https://docs.n8n.io/integrations/#community-nodes)

## Development

`npm install`, then `npm run dev` starts n8n with these nodes loaded. `npm run lint`, `npm run build` and `npm test` must pass. Pushing a `v*` tag stages the version on npm from GitHub Actions with provenance; a maintainer approves it with 2FA.

## License

[MIT](LICENSE)
