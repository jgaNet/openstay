# 134. ChatGPT is handed the photo tools as its scan reads them, and a deployment is checked as ChatGPT discovers it

## Context

On 8 December 2026 the owner reported, from a real ChatGPT conversation, that ChatGPT offered `add_listing_photo` with a public
https address only, and no `upload_listing_photos`: a host could not add the photos attached to the conversation (ADR 130,
ADR 132). The owner asked to check OpenAI's documentation, find why the tool was missing, and make the upload work from
ChatGPT without leaving the conversation.

What was found:

- **The server publishes both tools.** `tools/list` on the production endpoint, anonymous as ChatGPT first reads it, answers
  166 tools, `upload_listing_photos` among them, and `add_listing_photo` with its `file` input, each with
  `_meta["openai/fileParams"]`. What ChatGPT showed was not what the server published: it was ChatGPT's own copy of an earlier
  catalogue, from before ADR 130.
- **OpenAI's mechanism is the one ADR 130 and ADR 132 use.** The Apps SDK reference: `openai/fileParams` is a "list of
  top-level input fields that represent files. Each field receives `{ download_url, file_id, mime_type?, file_name? }`";
  "to accept more than one file, define the top-level field as an array and use the same file object schema in `items`";
  "ChatGPT always includes `download_url` and `file_id`; it may omit `mime_type` and `file_name`". It is OpenAI's extension:
  the MCP specification has no file input. No size limit, type list or lifetime of the address is documented.
- **`add_listing_photo` broke the scan's rule.** The reference: the scan "rejects a file schema that omits any of the four
  properties, does not require `download_url` and `file_id`, marks either optional property as required, or requires a
  property other than `download_url` or `file_id`". ADR 130's `file` required nothing. A published app's tools are reviewed
  continuously: a tool whose definition fails stays as it was reviewed last.
- **ChatGPT keeps its copy until it is refreshed.** The documentation: after changing "tool names, descriptions, schemas,
  annotations, authentication, or UI resources", deploy, open the connection at ChatGPT Plugins, select **Refresh**, confirm
  the metadata changed, and start a new conversation.
- **A file past ten megabytes was answered as an address that failed** (`PhotoUnreachable`, `send_again`): ChatGPT would ask
  the host to send the same file again, which fails the same way.

## Decision

- **One file schema, the documented one.** Both tools take OpenAI's file as one schema, `OpenAIFile` under `$defs`: the four
  properties, `download_url` and `file_id` required, no other. `upload_listing_photos` takes an array of them at the top level,
  `add_listing_photo` one. The shape of what ChatGPT sends does not change.
- **The scan's rule is held by the suites.** `fileParamProblems` states the rule; the package's suite holds every tool of the
  published contract to it, and shows that it refuses ADR 130's schema.
- **Past ten megabytes is the size rule.** The guarded fetcher stops reading one byte past the limit, declared or read, and
  answers `InvalidPhotoSize`, the listing's own rule, which the import answers `choose_another_file`; `PhotoUnreachable` is
  kept for an address that cannot be reached or answers nothing in time.
- **A deployment is checked as ChatGPT discovers it.** `yarn plugin:discover <https://host/mcp>` reads `initialize` and
  `tools/list` anonymously over Streamable HTTP and compares them with `plugins/openstay/tools.json`: a tool missing, one more,
  one in another form, a file the scan would refuse. It proves what the server publishes; what ChatGPT shows is then refreshed
  from ChatGPT, as the package's README says.
- **The request is proved over the transport ChatGPT uses.** A suite posts JSON-RPC to `POST /mcp` with a token the
  authorization server delegated to the host, the files as OpenAI documents them: discovery, one photo, several, too large, a
  GIF, another host's listing, past twenty, a retry, an anonymous call; each photo kept is read back and fetched at its address.
- **No widget.** A `ui://` gallery with `window.openai.uploadFile` is the documented alternative when a client passes no
  files; ChatGPT passes them, so it is not built. It stays the fallback if the real conversation shows otherwise.

## Consequences

- After this is deployed, `yarn plugin:discover` against production must say the server publishes this contract; then the
  connection is refreshed in ChatGPT (developer mode: **Refresh**; a published app: the tools pass the continuous review), and a
  new conversation sees both tools.
- Whether ChatGPT's runtime passes the files as documented is proved only in a real conversation, which no suite can hold: the
  test is listed in the package's README.
- A file of another size limit, type or lifetime than OpenStay's is answered by name, file by file; none is assumed of OpenAI.
