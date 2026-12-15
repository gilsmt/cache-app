const content = `# Cache
> Cache brings saved links, notes, and other content into one searchable library. Organize saves into collections, find them later, and use AI to turn them into useful work.

- Website: https://www.cachd.app
- Documentation: https://docs.cachd.app
- Source code: https://github.com/gilsmt/cache-app

## Pages

- [Home (English)](https://www.cachd.app/en-US.md): Overview of Cache App in Markdown.
- [Home (Español)](https://www.cachd.app/es-ES.md): Resumen de Cache App en Markdown.
- [Sitemap](https://www.cachd.app/sitemap.md): Public pages and agent-readable endpoints.

## Product

- **Library** — Save links and editable notes. An item can belong to more than one collection.
- **Collections** — Group items, set collection priority, write descriptions, and share a collection with a public link. Recipients do not need a Cache account.
- **Smart Collections** — When enabled, AI files new items into existing collections or creates a collection when needed. You can turn it off at any time.
- **Ask Cache** — Ask questions about saved content, search the library, change the current library view, use web search for research, and save or edit requested documents as notes.
- **Summaries** — Generate short or expanded summaries for groups of results and draft collection descriptions.
- **Automations** — Schedule recurring AI tasks for the whole library or a collection. Choose a template or write a custom prompt; results appear as assistant threads. Prompts can also request saved notes or updates to an identified note.
- **Library insights** — Review save activity, hosts, favorites, duplicate saves, and links that no longer respond.
- **Notion export** — Send Cache notes and collections to Notion.

## Bring content into Cache

- **Browser** — Import Chrome bookmarks and clip pages with the Cache browser extension. Editing or deleting a bookmark in Chrome leaves the saved link in Cache.
- **Saved items** — Import saved content from Instagram, TikTok, YouTube Watch Later, X/Twitter, GitHub stars, Pinterest, Reddit, and Google Photos.
- **RSS** — Add feeds and import new entries.
- **Markdown** — Import Markdown files, including exports from Obsidian, Bear, and Apple Notes.

## Hosted plan access

- Free accounts can save items without an item-count limit. The app's library view previews up to 12 items.
- Pro unlocks the full library view, scheduled automations, and public sharing for collections that include items beyond the free preview.
- AI features have usage quotas that vary by plan. Pro is available with monthly or yearly billing.

## MCP server

Cache exposes an MCP server so an authorized AI client can read and write the user's library.

- Endpoint: https://www.cachd.app/mcp
- In Cache, open **Integrations → MCP** and choose a read-only or read/write setup prompt.
- While signed in, \`POST https://www.cachd.app/mcp/prompt\` returns JSON with the \`endpoint\`, \`token\`, and \`prompt\` fields.
- For a restricted token, send JSON such as \`{"scopes":["library:read"]}\` or \`{"scopes":["library:write"]}\`. Without a body, the endpoint grants both scopes for compatibility.
- Send the token as \`Authorization: Bearer <token>\` on MCP requests. Treat it as a secret.
- An authenticated \`DELETE https://www.cachd.app/mcp/prompt\` revokes all MCP tokens for the account.

Example Claude Desktop configuration (\`claude_desktop_config.json\`):

\`\`\`json
{
  "mcpServers": {
    "cache": {
      "url": "https://www.cachd.app/mcp",
      "headers": {
        "Authorization": "Bearer <your-token>"
      }
    }
  }
}
\`\`\`

### MCP tools

| Tool | Purpose | Parameters |
|------|---------|------------|
| \`list_library_items\` | Search and paginate links and notes. Every search word must occur in the same item’s caption, URL, or note text, in any order and regardless of case. Note previews show up to 240 characters around the first match. | \`search?\`, \`collectionId?\`, \`limit?\` (1-50, default 20), \`offset?\` (default 0) |
| \`get_library_item\` | Read one item by ID, including full note Markdown, plain text, and its current \`updatedAt\` token. | \`itemId\` |
| \`add_library_item\` | Save a link or note. Returns the item ID and a short summary with read access. | Link with \`url\` and optional \`caption\`. Note with exactly one of \`contentMarkdown\` or \`contentText\`, plus \`idempotencyKey\`. |
| \`update_library_item\` | Replace an identified note in place. Read the full note first and preserve unrelated content. Returns the full updated note. | \`itemId\`, \`expectedUpdatedAt\` from the read, and exactly one of \`contentMarkdown\` or \`contentText\` |
| \`delete_library_item\` | Delete an item. Repeating a delete is safe. | \`itemId\` |
| \`list_collections\` | List collections with item counts. | None |

Link saves deduplicate by URL. Saving the same URL again reuses the item and can update its caption. Retry note creation with the same \`idempotencyKey\` and content. Reusing the key with different content returns a conflict. Use a new key for each new note. If an edit returns a conflict, read the note again before retrying. A retry cannot restore a note in Recently Deleted. After permanent deletion, reusing its creation key can create a new note.

Read tools require \`library:read\`. Adding or deleting items requires \`library:write\`. Updating a note requires both scopes. Write-only tokens receive only the item ID when adding an item.

Artifact responses include a host derived from the link hostname or the document kind. Documents have a null URL.

## Data model

- **Artifact** — A saved link or note. Links carry a URL. Notes carry editable document content. Humans and authorized agents use the same content operations. Artifacts hold current content without version history.
- **Collection** — A named group of library items. Items can be in multiple collections; collections can have a description, priority, and public share link.

Cache can import Chrome bookmarks, extension clips, Google Photos, GitHub stars, Instagram saves, Markdown files, Pinterest saves, Reddit saves, RSS feeds, TikTok favorites, X bookmarks, and YouTube Watch Later. You can also save artifacts in Cache or through MCP.
`;

export const GET = () =>
    new Response(content, {
        headers: {
            "Cache-Control": "public, max-age=86400, s-maxage=86400",
            "Content-Type": "text/markdown; charset=utf-8",
        },
    });
