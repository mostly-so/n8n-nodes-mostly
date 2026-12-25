# n8n-nodes-mostly

This is an n8n community node. It lets you use [Mostly](https://mostly.so) in your n8n workflows.

Mostly researches, makes and publishes social content. With this node you can schedule and publish posts to TikTok, Instagram, YouTube, LinkedIn, X, Facebook, Threads, Bluesky, Google Business, Discord, Mastodon, Telegram and Slack (beta), and start a workflow when a post goes live or fails.

[n8n](https://n8n.io/) is a [fair-code licensed](https://docs.n8n.io/n8n-community-license/) workflow automation platform.

[Installation](#installation)
[Operations](#operations)
[Credentials](#credentials)
[Compatibility](#compatibility)
[Usage](#usage)
[Resources](#resources)
[Version history](#version-history)

## Installation

Follow the [installation guide](https://docs.n8n.io/integrations/community-nodes/installation/) in the n8n community nodes documentation. The package name is `n8n-nodes-mostly`.

## Operations

**Mostly** node:

- **Post**
  - **Create**: post now, schedule it, or save it as a draft to review in Mostly. Post to chosen accounts or to every connected account on chosen platforms, with media URLs or a Mostly slide deck.
  - **Publish Draft**: publish a draft now, at its saved time, or at a new time.
  - **Get**: get a post with its status and live links.
  - **Get Many**: list posts, newest first, filtered by status, platform or caption text.
  - **Delete**: delete a draft or cancel a scheduled post. Posts that are already live stay on the platforms.
- **Account**
  - **Get Many**: list the social accounts connected in Mostly.

**Mostly Trigger** node:

- **Post Published**: a post went live on at least one account. Includes each account's live link.
- **Post Failed**: a post failed on one or more accounts. Includes the platform's reason.

The trigger registers a webhook in Mostly when the workflow is activated and removes it when it's deactivated. Every delivery is checked against Mostly's HMAC-SHA256 signature; unsigned or wrongly signed requests are rejected.

## Credentials

You need a Mostly account (the free plan works) and an API key:

1. Sign up at [mostly.so](https://mostly.so) and connect your social accounts under **Publish**.
2. Open **Settings → API & MCP** and create a key. It starts with `mst_live_` and is shown once.
3. In n8n, create a **Mostly API** credential and paste the key.

## Compatibility

Built and tested with n8n 1.x using `@n8n/node-cli` 1.5. No runtime dependencies.

## Usage

- **Content calendar in a sheet**: a Google Sheets trigger feeds new rows into **Post → Create** with the caption, accounts and time from each row.
- **Review before publishing**: create posts with **Mode: Save as Draft**, then run **Post → Publish Draft** after an approval step.
- **Live links and alerts**: a **Mostly Trigger** on Post Published writes the links back to your sheet; one on Post Failed sends the reason to Slack.

Dates without a time zone are read in your n8n instance's time zone.

## Resources

- [n8n community nodes documentation](https://docs.n8n.io/integrations/#community-nodes)
- [Mostly for n8n](https://mostly.so/integrations/n8n)
- [Mostly API documentation](https://mostly.so/docs/api/overview)
- [Webhooks and signatures](https://mostly.so/docs/api/webhooks)

## Version history

### 0.1.4

- Threads, Discord, Mastodon, Telegram and Slack (beta) are now platform choices when creating and filtering posts.

### 0.1.3

Bluesky and Google Business are now platform choices.

### 0.1.2

Errors show Mostly's own message instead of n8n's generic one.

### 0.1.1

Post To and When are required fields, and Publish Draft's Scheduled For sits under Options.

### 0.1.0

First release: Post (Create, Publish Draft, Get, Get Many, Delete), Account (Get Many), and the Mostly Trigger for Post Published and Post Failed.
